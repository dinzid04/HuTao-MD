const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { proto, downloadContentFromMessage, downloadMediaMessage, normalizeMessageContent } = require('@whiskeysockets/baileys');

const CACHE_PATH = path.join(process.cwd(), 'data', 'viewonce-cache.json');
const MEDIA_CACHE_DIR = path.join(process.cwd(), 'data', 'vo-media');
const META_TTL_MS = 72 * 60 * 60 * 1000; // 72 jam
const META_CAP = 350;
const BUF_TTL_MS = 3 * 60 * 60 * 1000; // 3 jam buffer terdekripsi di RAM & disk
const BUF_CAP = 50;
const MAX_EAGER_DL_BYTES = 18 * 1024 * 1024; // maksimal 18 MB untuk auto-decrypt instan
const RECENT_TTL_MS = 30 * 60 * 1000; // 30 menit riwayat per-chat (adapter Android RVO listener)
const RECENT_CAP = 600;
const RECENT_FALLBACK_WINDOW_MS = 5 * 60 * 1000; // 5 menit window fallback saat reply ID tidak cocok

const VO_BY_ID = (global._VO_STORE_BY_ID = global._VO_STORE_BY_ID || new Map());
const VO_BY_SHA = (global._VO_STORE_BY_SHA = global._VO_STORE_BY_SHA || new Map());
const VO_BY_THUMB = (global._VO_STORE_BY_THUMB = global._VO_STORE_BY_THUMB || new Map());
const VO_RAW_MSG = (global._VO_STORE_RAW_MSG = global._VO_STORE_RAW_MSG || new Map());
const VO_DECRYPTED_BUF = (global._VO_STORE_DECRYPTED = global._VO_STORE_DECRYPTED || new Map());
const VO_STUB_IDS = (global._VO_STORE_STUB_IDS = global._VO_STORE_STUB_IDS || new Map());
const VO_RECENT_BY_CHAT = (global._VO_STORE_RECENT_LIST = global._VO_STORE_RECENT_LIST || []);
const VO_BOUND_SOCKETS = (global._VO_BOUND_SOCKETS = global._VO_BOUND_SOCKETS || new WeakSet());
const EAGER_INFLIGHT = new Map();

function hashBufferSha1(buf) {
    const b = toBuf(buf);
    if (!b || !b.length) return '';
    return crypto.createHash('sha1').update(b).digest('hex');
}

function cloneProtoSafe(val, depth = 0) {
    if (!val || typeof val !== 'object' || depth > 12) return val;
    if (Buffer.isBuffer(val)) return Buffer.from(val);
    if (val instanceof Uint8Array) return Buffer.from(val);
    if (Array.isArray(val)) return val.map((v) => cloneProtoSafe(v, depth + 1));
    const out = {};
    for (const k of Object.keys(val)) {
        if (k.startsWith('$') || k === '__rvoRaw') continue;
        out[k] = cloneProtoSafe(val[k], depth + 1);
    }
    return out;
}

let loaded = false;
let saveTimer = null;

const WRAPPER_KEYS = [
    'deviceSentMessage',
    'ephemeralMessage',
    'viewOnceMessage',
    'viewOnceMessageV2',
    'viewOnceMessageV2Extension',
    'spoilerMessage',
    'documentWithCaptionMessage',
    'editedMessage',
    'groupStatusMessage',
    'groupStatusMessageV2',
    'associatedChildMessage'
];

const MEDIA_KEYS = [
    'imageMessage',
    'videoMessage',
    'ptvMessage',
    'audioMessage',
    'documentMessage',
    'stickerMessage'
];

/**
 * Konversi segala bentuk binary dari ProtobufJS / Baileys / JSON ke Buffer:
 * Buffer, Uint8Array, Array<number>, { type:'Buffer', data:[...] }, plain object { "0": n, "1": n, ... }, base64 string.
 */
function toBuf(val) {
    if (!val) return null;
    if (Buffer.isBuffer(val)) return val.length ? val : null;
    if (val instanceof Uint8Array) return val.length ? Buffer.from(val) : null;
    if (Array.isArray(val)) return val.length ? Buffer.from(val) : null;
    if (typeof val === 'object') {
        if (val.type === 'Buffer' && Array.isArray(val.data)) {
            return val.data.length ? Buffer.from(val.data) : null;
        }
        // ProtobufJS / JSON plain object { "0": 123, "1": 45, ... }
        const keys = Object.keys(val);
        if (keys.length > 0 && keys.every((k) => /^\d+$/.test(k))) {
            const arr = new Uint8Array(keys.length);
            for (let i = 0; i < keys.length; i++) {
                arr[i] = Number(val[String(i)]) & 0xff;
            }
            return Buffer.from(arr);
        }
    }
    if (typeof val === 'string' && val.length > 0) {
        try {
            const b = Buffer.from(val, 'base64');
            return b.length ? b : null;
        } catch (_) {
            return null;
        }
    }
    return null;
}

function toNum(val, fallback = 0) {
    if (val === null || val === undefined) return fallback;
    if (typeof val === 'number') return val;
    if (typeof val === 'object') {
        if (typeof val.toNumber === 'function') return val.toNumber();
        if (typeof val.low === 'number') return val.low;
    }
    const n = Number(val);
    return Number.isFinite(n) ? n : fallback;
}

function safeFileId(msgId) {
    return String(msgId || '').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80);
}

function getDiskMediaPath(msgId) {
    return path.join(MEDIA_CACHE_DIR, `${safeFileId(msgId)}.bin`);
}

function pruneDiskMediaCache() {
    try {
        if (!fs.existsSync(MEDIA_CACHE_DIR)) return;
        const now = Date.now();
        const files = fs.readdirSync(MEDIA_CACHE_DIR)
            .filter((f) => f.endsWith('.bin'))
            .map((f) => {
                const fp = path.join(MEDIA_CACHE_DIR, f);
                const st = fs.statSync(fp);
                return { fp, mtimeMs: st.mtimeMs };
            })
            .sort((a, b) => a.mtimeMs - b.mtimeMs);
        for (const f of files) {
            if ((now - f.mtimeMs) > BUF_TTL_MS) {
                try { fs.unlinkSync(f.fp); } catch (_) {}
            }
        }
        const remaining = files.filter((f) => fs.existsSync(f.fp));
        if (remaining.length > BUF_CAP) {
            for (const old of remaining.slice(0, remaining.length - BUF_CAP)) {
                try { fs.unlinkSync(old.fp); } catch (_) {}
            }
        }
    } catch (_) {}
}

function saveDecryptedToMemoryAndDisk(msgId, resultObj) {
    if (!msgId || !resultObj) return;
    VO_DECRYPTED_BUF.set(msgId, { ...resultObj, ts: Date.now() });
    if (VO_DECRYPTED_BUF.size > BUF_CAP) {
        VO_DECRYPTED_BUF.delete(VO_DECRYPTED_BUF.keys().next().value);
    }
    if (!resultObj.isText && Buffer.isBuffer(resultObj.buffer) && resultObj.buffer.length > 0 && resultObj.buffer.length <= MAX_EAGER_DL_BYTES) {
        try {
            fs.mkdirSync(MEDIA_CACHE_DIR, { recursive: true });
            fs.promises.writeFile(getDiskMediaPath(msgId), resultObj.buffer).then(() => {
                pruneDiskMediaCache();
            }).catch(() => {});
        } catch (_) {}
    }
}

function loadDecryptedFromDisk(msgId) {
    if (!msgId) return null;
    try {
        const fp = getDiskMediaPath(msgId);
        if (!fs.existsSync(fp)) return null;
        const st = fs.statSync(fp);
        if ((Date.now() - st.mtimeMs) > BUF_TTL_MS || st.size === 0) {
            try { fs.unlinkSync(fp); } catch (_) {}
            return null;
        }
        return fs.readFileSync(fp);
    } catch (_) {
        return null;
    }
}

/**
 * Unwrap berlapis semua container WA (termasuk WA Business, deviceSentMessage, ephemeral,
 * viewOnceMessage / V2 / V2Extension, spoilerMessage, ExtendedTextMessage.viewOnce, ptvMessage).
 */
function deepExtractMedia(rawMessage, depth = 0) {
    if (!rawMessage || typeof rawMessage !== 'object' || depth > 8) return null;

    let isViewOnceOrSpoiler = false;
    let wrapperType = '';
    let cur = rawMessage;

    for (let i = 0; i < 8 && cur && typeof cur === 'object'; i++) {
        // Cek langsung apakah ada media key di level ini
        for (const mk of MEDIA_KEYS) {
            const node = cur[mk];
            if (node && typeof node === 'object') {
                const flaggedVo = Boolean(node.viewOnce || node.contextInfo?.isSpoiler);
                return {
                    mediaKeyName: mk,
                    mediaType: mk === 'ptvMessage' ? 'video' : mk.replace('Message', '').toLowerCase(),
                    node,
                    isViewOnceOrSpoiler: isViewOnceOrSpoiler || flaggedVo,
                    wrapperType: wrapperType || (flaggedVo ? (node.contextInfo?.isSpoiler ? 'spoiler' : 'viewOnce') : 'media'),
                    caption: node.caption || '',
                    mimetype: node.mimetype || '',
                    ptt: Boolean(node.ptt),
                    fileName: node.fileName || ''
                };
            }
        }

        // Cek teks view-once (Beta iOS/Android) atau teks spoiler — ABAIKAN teks kosong (shell quoted WA!)
        const extTextVal = typeof cur.extendedTextMessage?.text === 'string' ? cur.extendedTextMessage.text.trim() : '';
        const convVal = typeof cur.conversation === 'string' ? cur.conversation.trim() : '';
        const textVal = extTextVal || convVal;
        const isTextVoOrSpoiler = isViewOnceOrSpoiler || Boolean(cur.extendedTextMessage?.viewOnce || cur.extendedTextMessage?.contextInfo?.isSpoiler);
        if (isTextVoOrSpoiler && textVal.length > 0) {
            return {
                mediaKeyName: 'text',
                mediaType: 'text',
                node: cur.extendedTextMessage || { text: textVal },
                isViewOnceOrSpoiler: true,
                wrapperType: wrapperType || (cur.extendedTextMessage?.viewOnce ? 'viewOnceText' : 'spoiler'),
                caption: textVal,
                mimetype: 'text/plain'
            };
        }

        // Lanjut unwrap container (termasuk wrapper ViewOnce masa depan / V3)
        let unwrapped = null;
        for (const wk of WRAPPER_KEYS) {
            if (cur[wk] && typeof cur[wk] === 'object') {
                if (/viewOnce|spoiler/i.test(wk)) {
                    isViewOnceOrSpoiler = true;
                    wrapperType = wk;
                }
                if (cur[wk].message && typeof cur[wk].message === 'object') {
                    unwrapped = cur[wk].message;
                    break;
                }
            }
        }
        if (!unwrapped) {
            for (const dynKey of Object.keys(cur)) {
                if (/viewOnce|spoiler|ephemeral|futureProof/i.test(dynKey) && cur[dynKey]?.message && typeof cur[dynKey].message === 'object') {
                    if (/viewOnce|spoiler/i.test(dynKey)) {
                        isViewOnceOrSpoiler = true;
                        wrapperType = dynKey;
                    }
                    unwrapped = cur[dynKey].message;
                    break;
                }
            }
        }
        if (!unwrapped && cur.protocolMessage?.editedMessage) {
            unwrapped = cur.protocolMessage.editedMessage;
        }
        if (!unwrapped) break;
        cur = unwrapped;
    }

    // Fallback normalizeMessageContent
    try {
        const norm = typeof normalizeMessageContent === 'function' ? normalizeMessageContent(rawMessage) : null;
        if (norm && norm !== rawMessage) {
            for (const mk of MEDIA_KEYS) {
                if (norm[mk] && typeof norm[mk] === 'object') {
                    const node = norm[mk];
                    return {
                        mediaKeyName: mk,
                        mediaType: mk === 'ptvMessage' ? 'video' : mk.replace('Message', '').toLowerCase(),
                        node,
                        isViewOnceOrSpoiler: Boolean(isViewOnceOrSpoiler || node.viewOnce || node.contextInfo?.isSpoiler),
                        wrapperType: wrapperType || 'media',
                        caption: node.caption || '',
                        mimetype: node.mimetype || '',
                        ptt: Boolean(node.ptt),
                        fileName: node.fileName || ''
                    };
                }
            }
            const normText = String(norm.extendedTextMessage?.text || norm.conversation || '').trim();
            if ((isViewOnceOrSpoiler || norm.extendedTextMessage?.viewOnce || norm.extendedTextMessage?.contextInfo?.isSpoiler) && normText.length > 0) {
                return {
                    mediaKeyName: 'text',
                    mediaType: 'text',
                    node: norm.extendedTextMessage || { text: normText },
                    isViewOnceOrSpoiler: true,
                    wrapperType: wrapperType || 'viewOnceText',
                    caption: normText,
                    mimetype: 'text/plain'
                };
            }
        }
    } catch (_) {}

    return null;
}

function serializeMediaNode(extracted, webMsg) {
    const n = extracted?.node;
    if (!n || typeof n !== 'object') return null;
    const msgId = webMsg?.key?.id || webMsg?.id || '';
    const chatJid = webMsg?.key?.remoteJidAlt || webMsg?.key?.remoteJid || webMsg?.chat || '';
    const sender = webMsg?.key?.participantAlt || webMsg?.participantPn || webMsg?.key?.participant || webMsg?.sender || webMsg?.key?.remoteJid || '';

    if (extracted.mediaType === 'text') {
        const cleanTxt = String(extracted.caption || n.text || '').trim();
        if (!cleanTxt) return null;
        return {
            msgId,
            chatJid,
            sender,
            mediaKeyName: 'text',
            mediaType: 'text',
            caption: cleanTxt,
            mimetype: 'text/plain',
            wrapperType: extracted.wrapperType || 'viewOnceText',
            ts: Date.now()
        };
    }

    const mkBuf = toBuf(n.mediaKey);
    if (!mkBuf || !mkBuf.length) return null;
    if (!n.url && !n.directPath) return null;
    return {
        msgId,
        chatJid,
        sender,
        mediaKeyName: extracted.mediaKeyName,
        mediaType: extracted.mediaType,
        wrapperType: extracted.wrapperType || 'viewOnce',
        url: n.url || '',
        directPath: n.directPath || '',
        mediaKey: mkBuf.toString('base64'),
        fileSha256: toBuf(n.fileSha256)?.toString('base64') || '',
        fileEncSha256: toBuf(n.fileEncSha256)?.toString('base64') || '',
        fileLength: toNum(n.fileLength, 0),
        mimetype: n.mimetype || '',
        caption: n.caption || '',
        ptt: Boolean(n.ptt),
        seconds: toNum(n.seconds, 0),
        fileName: n.fileName || '',
        ts: Date.now()
    };
}

function deserializeMediaNode(entry) {
    if (!entry) return null;
    if (entry.mediaType === 'text') {
        const cleanTxt = String(entry.caption || '').trim();
        if (!cleanTxt) return null;
        return {
            mediaKeyName: 'text',
            mediaType: 'text',
            node: { text: cleanTxt },
            caption: cleanTxt,
            mimetype: 'text/plain',
            wrapperType: entry.wrapperType || 'viewOnceText',
            sender: entry.sender || ''
        };
    }
    return {
        mediaKeyName: entry.mediaKeyName,
        mediaType: entry.mediaType,
        wrapperType: entry.wrapperType || 'viewOnce',
        caption: entry.caption || '',
        mimetype: entry.mimetype || '',
        ptt: Boolean(entry.ptt),
        fileName: entry.fileName || '',
        sender: entry.sender || '',
        node: {
            url: entry.url || (entry.directPath ? `https://mmg.whatsapp.net${entry.directPath.startsWith('/') ? '' : '/'}${entry.directPath}` : ''),
            directPath: entry.directPath || '',
            mediaKey: entry.mediaKey ? Buffer.from(entry.mediaKey, 'base64') : undefined,
            fileSha256: entry.fileSha256 ? Buffer.from(entry.fileSha256, 'base64') : undefined,
            fileEncSha256: entry.fileEncSha256 ? Buffer.from(entry.fileEncSha256, 'base64') : undefined,
            fileLength: entry.fileLength || 0,
            mimetype: entry.mimetype || '',
            caption: entry.caption || '',
            ptt: Boolean(entry.ptt),
            seconds: entry.seconds || 0,
            fileName: entry.fileName || ''
        }
    };
}

function normalizeChatVariants(chatJid) {
    const out = new Set();
    const raw = String(chatJid || '').trim();
    if (!raw) return out;
    out.add(raw);
    if (!raw.endsWith('@g.us')) {
        const digits = raw.split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
        if (digits) {
            out.add(`${digits}@s.whatsapp.net`);
            out.add(`${digits}@lid`);
            if (global.lidMap?.[digits]) out.add(`${global.lidMap[digits]}@s.whatsapp.net`);
            if (global.phoneToLidMap?.[digits]) out.add(`${global.phoneToLidMap[digits]}@lid`);
        }
    }
    return out;
}

function pushRecentViewOnce(entry, rawWebMsg = null) {
    try {
        if (!entry || !entry.msgId) return;
        const now = Date.now();
        // Hapus entri lama dengan msgId sama agar posisi terbaru di akhir
        for (let i = VO_RECENT_BY_CHAT.length - 1; i >= 0; i--) {
            if (VO_RECENT_BY_CHAT[i].msgId === entry.msgId || (now - VO_RECENT_BY_CHAT[i].ts) >= RECENT_TTL_MS) {
                VO_RECENT_BY_CHAT.splice(i, 1);
            }
        }
        VO_RECENT_BY_CHAT.push({
            msgId: entry.msgId,
            chatJid: entry.chatJid || rawWebMsg?.key?.remoteJid || '',
            sender: entry.sender || '',
            ts: now,
            entry,
            rawWebMsg
        });
        if (VO_RECENT_BY_CHAT.length > RECENT_CAP) {
            VO_RECENT_BY_CHAT.splice(0, VO_RECENT_BY_CHAT.length - RECENT_CAP);
        }
    } catch (_) {}
}

function findRecentViewOnceInChat(chatJids, maxAgeMs = RECENT_FALLBACK_WINDOW_MS) {
    const now = Date.now();
    const targetSet = new Set();
    for (const j of chatJids || []) {
        for (const v of normalizeChatVariants(j)) targetSet.add(v);
    }
    if (!targetSet.size) return null;
    for (let i = VO_RECENT_BY_CHAT.length - 1; i >= 0; i--) {
        const item = VO_RECENT_BY_CHAT[i];
        if (!item || (now - item.ts) > maxAgeMs) continue;
        const itemSet = normalizeChatVariants(item.chatJid);
        for (const v of itemSet) {
            if (targetSet.has(v)) return item;
        }
    }
    return null;
}

function isLikelyViewOnceReply(rawQuotedProto, quotedObj) {
    if (quotedObj?.key?.isViewOnce) return true;
    if (quotedObj?.viewOnce || quotedObj?.msg?.viewOnce) return true;
    if (!rawQuotedProto || typeof rawQuotedProto !== 'object') return false;
    const keys = Object.keys(rawQuotedProto);
    if (keys.some((k) => /viewOnce/i.test(k))) return true;
    for (const k of MEDIA_KEYS) {
        if (rawQuotedProto[k]?.viewOnce === true) return true;
    }
    return false;
}

function loadCacheOnce() {
    if (loaded) return;
    loaded = true;
    try {
        if (!fs.existsSync(CACHE_PATH)) return;
        const arr = JSON.parse(fs.readFileSync(CACHE_PATH, 'utf8'));
        const now = Date.now();
        if (Array.isArray(arr)) {
            for (const entry of arr) {
                if (!entry || (now - (entry.ts || 0)) > META_TTL_MS) continue;
                if (entry.msgId) VO_BY_ID.set(entry.msgId, entry);
                if (entry.fileSha256) VO_BY_SHA.set(entry.fileSha256, entry);
            }
        }
    } catch (_) {}
}

function scheduleSave() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
        saveTimer = null;
        try {
            const now = Date.now();
            const out = [];
            for (const [k, v] of VO_BY_ID.entries()) {
                if ((now - (v.ts || 0)) > META_TTL_MS) {
                    VO_BY_ID.delete(k);
                    continue;
                }
                out.push(v);
            }
            const trimmed = out.slice(-META_CAP);
            fs.mkdirSync(path.dirname(CACHE_PATH), { recursive: true });
            fs.promises.writeFile(CACHE_PATH, JSON.stringify(trimmed), 'utf8').catch(() => {});
        } catch (_) {}
    }, 1500);
    if (typeof saveTimer.unref === 'function') saveTimer.unref();
}

async function streamToBuf(stream) {
    const chunks = [];
    for await (const c of stream) chunks.push(c);
    return Buffer.concat(chunks);
}

function normalizeDownloadableNode(node) {
    if (!node || typeof node !== 'object') return null;
    const mk = toBuf(node.mediaKey);
    const directPath = node.directPath || '';
    const url = node.url || (directPath ? `https://mmg.whatsapp.net${directPath.startsWith('/') ? '' : '/'}${directPath}` : '');
    if (!mk || !mk.length || (!url && !directPath)) return null;
    return {
        ...node,
        url,
        directPath,
        mediaKey: mk,
        fileSha256: toBuf(node.fileSha256) || node.fileSha256,
        fileEncSha256: toBuf(node.fileEncSha256) || node.fileEncSha256
    };
}

/**
 * EAGER AUTO-DECRYPT ON ARRIVAL:
 * Segera unduh & dekripsi media View-Once saat pesan PERTAMA KALI masuk (sebelum dibuka di HP / expired di CDN / di-strip WA Business saat reply).
 */
function triggerEagerDecrypt(serialized, rawWebMsg = null) {
    try {
        if (!serialized || !serialized.msgId || serialized.mediaType === 'text') return;
        if (VO_DECRYPTED_BUF.has(serialized.msgId) || EAGER_INFLIGHT.has(serialized.msgId)) return;
        if (serialized.fileLength && serialized.fileLength > MAX_EAGER_DL_BYTES) return;

        const deser = deserializeMediaNode(serialized);
        if (!deser) return;

        const task = (async () => {
            try {
                const res = await tryDownloadMedia(null, deser, rawWebMsg, null);
                if (res && Buffer.isBuffer(res.buffer) && res.buffer.length > 0) {
                    saveDecryptedToMemoryAndDisk(serialized.msgId, {
                        buffer: res.buffer,
                        isText: false,
                        mediaType: serialized.mediaType,
                        mediaKeyName: serialized.mediaKeyName,
                        mimetype: serialized.mimetype || '',
                        caption: serialized.caption || '',
                        ptt: Boolean(serialized.ptt),
                        fileName: serialized.fileName || '',
                        wrapperType: serialized.wrapperType || 'viewOnce',
                        sender: serialized.sender || '',
                        method: `eager-${res.method || 'direct'}`
                    });
                }
            } catch (_) {}
        })();

        EAGER_INFLIGHT.set(serialized.msgId, task);
        task.finally(() => EAGER_INFLIGHT.delete(serialized.msgId));
    } catch (_) {}
}

/**
 * Catat pesan View-Once/Spoiler yang dikirim langsung oleh bot (.votext, .viewonce, .vov2, .vov2ext, .spoiler)
 * agar ketika direply .rvo 100% langsung tembus tanpa tergantung quotedMessage WhatsApp!
 */
function recordSentViewOnce({ msgId, chatJid = '', sender = '', mediaType = 'image', mediaKeyName = '', buffer = null, caption = '', mimetype = '', ptt = false, fileName = '', wrapperType = 'viewOnce', rawMessage = null } = {}) {
    try {
        if (!msgId) return false;
        loadCacheOnce();

        const isText = mediaType === 'text';
        const cleanCap = String(caption || '').trim();
        if (isText && !cleanCap) return false;

        const entry = {
            msgId,
            chatJid,
            sender,
            mediaKeyName: mediaKeyName || (isText ? 'text' : `${mediaType}Message`),
            mediaType,
            wrapperType: wrapperType || (isText ? 'viewOnceText' : 'viewOnce'),
            caption: cleanCap,
            mimetype: mimetype || (isText ? 'text/plain' : ''),
            ptt: Boolean(ptt),
            fileName: fileName || '',
            ts: Date.now()
        };

        if (rawMessage && !isText) {
            const ext = deepExtractMedia(rawMessage);
            const ser = ext ? serializeMediaNode(ext, { key: { id: msgId, remoteJid: chatJid, participant: sender } }) : null;
            if (ser) Object.assign(entry, ser);
        }

        VO_BY_ID.set(msgId, entry);
        if (VO_BY_ID.size > META_CAP) VO_BY_ID.delete(VO_BY_ID.keys().next().value);
        if (entry.fileSha256) VO_BY_SHA.set(entry.fileSha256, entry);
        pushRecentViewOnce(entry, rawMessage ? { key: { id: msgId, remoteJid: chatJid, participant: sender }, message: rawMessage } : null);

        if (isText || (Buffer.isBuffer(buffer) && buffer.length > 0)) {
            saveDecryptedToMemoryAndDisk(msgId, {
                buffer: isText ? null : buffer,
                isText,
                mediaType: entry.mediaType,
                mediaKeyName: entry.mediaKeyName,
                mimetype: entry.mimetype,
                caption: entry.caption,
                ptt: entry.ptt,
                fileName: entry.fileName,
                wrapperType: entry.wrapperType,
                sender: entry.sender,
                method: 'sent-capture'
            });
        }
        scheduleSave();
        return true;
    } catch (_) {
        return false;
    }
}

/**
 * Dipanggil otomatis untuk SETIAP pesan masuk/keluar (SEBELUM filter sentKeys!) agar ViewOnce / V2 / V2Ext / Spoiler / ViewOnce Text
 * langsung terrekam & media langsung didekripsi otomatis sebelum di-strip atau expired.
 */
function recordViewOnceMessage(webMsg) {
    try {
        if (!webMsg) return false;
        const msgId = webMsg?.key?.id || webMsg?.id || '';

        // Catat jika server WhatsApp hanya mengirim stub ("Message absent from node") ke perangkat tertaut
        if (!webMsg.message) {
            const stubParams = Array.isArray(webMsg.messageStubParameters) ? webMsg.messageStubParameters.join(' ') : '';
            if (msgId && (/absent|view.?once|unavailable/i.test(stubParams) || webMsg.key?.isViewOnce)) {
                VO_STUB_IDS.set(msgId, {
                    key: webMsg.key,
                    reason: stubParams || 'stub',
                    ts: Date.now()
                });
                if (VO_STUB_IDS.size > 150) VO_STUB_IDS.delete(VO_STUB_IDS.keys().next().value);
            }
            return false;
        }

        const extracted = deepExtractMedia(webMsg.message);
        if (!extracted || !extracted.isViewOnceOrSpoiler) return false;
        loadCacheOnce();

        const serialized = serializeMediaNode(extracted, webMsg);
        if (!serialized) return false;

        if (serialized.msgId) {
            VO_STUB_IDS.delete(serialized.msgId);
            VO_BY_ID.set(serialized.msgId, serialized);
            if (VO_BY_ID.size > META_CAP) {
                VO_BY_ID.delete(VO_BY_ID.keys().next().value);
            }
            VO_RAW_MSG.set(serialized.msgId, { key: webMsg.key, message: webMsg.message, ts: Date.now() });
            if (VO_RAW_MSG.size > 120) {
                VO_RAW_MSG.delete(VO_RAW_MSG.keys().next().value);
            }
            pushRecentViewOnce(serialized, { key: webMsg.key, message: webMsg.message });
            if (serialized.mediaType === 'text' && serialized.caption) {
                saveDecryptedToMemoryAndDisk(serialized.msgId, {
                    buffer: null,
                    isText: true,
                    mediaType: 'text',
                    mediaKeyName: 'text',
                    mimetype: 'text/plain',
                    caption: serialized.caption,
                    ptt: false,
                    fileName: '',
                    wrapperType: serialized.wrapperType || 'viewOnceText',
                    sender: serialized.sender || '',
                    method: 'incoming-capture'
                });
            } else {
                // Eager auto-download & decrypt langsung di background!
                triggerEagerDecrypt(serialized, { key: webMsg.key, message: webMsg.message });
            }
        }
        if (serialized.fileSha256) {
            VO_BY_SHA.set(serialized.fileSha256, serialized);
            if (VO_BY_SHA.size > META_CAP) {
                VO_BY_SHA.delete(VO_BY_SHA.keys().next().value);
            }
        }
        const thumbHash = hashBufferSha1(extracted?.node?.jpegThumbnail);
        if (thumbHash) {
            VO_BY_THUMB.set(thumbHash, serialized);
            if (VO_BY_THUMB.size > META_CAP) {
                VO_BY_THUMB.delete(VO_BY_THUMB.keys().next().value);
            }
        }
        scheduleSave();
        return true;
    } catch (_) {
        return false;
    }
}

async function tryDownloadMedia(Dinz, candidate, rawWebMsg = null, quotedObj = null) {
    if (candidate.mediaType === 'text') {
        const txt = String(candidate.caption || candidate.node?.text || '').trim();
        if (!txt) return null; // JANGAN pernah terima teks kosong!
        return { buffer: null, isText: true, method: 'text-extract' };
    }

    const dlType = candidate.mediaType === 'ptv' ? 'video' : (candidate.mediaType || 'image');
    const cleanNode = normalizeDownloadableNode(candidate.node);

    // Metode 1: downloadContentFromMessage langsung dengan URL asli
    if (cleanNode) {
        try {
            const stream = await downloadContentFromMessage(cleanNode, dlType);
            const buf = await streamToBuf(stream);
            if (buf && buf.length > 0) return { buffer: buf, method: 'direct' };
        } catch (_) {}

        // Metode 2: paksa rekonstruksi URL CDN dari directPath
        if (cleanNode.directPath) {
            try {
                const reconstructed = {
                    ...cleanNode,
                    url: `https://mmg.whatsapp.net${cleanNode.directPath.startsWith('/') ? '' : '/'}${cleanNode.directPath}`
                };
                const stream = await downloadContentFromMessage(reconstructed, dlType);
                const buf = await streamToBuf(stream);
                if (buf && buf.length > 0) return { buffer: buf, method: 'directPath-reconstruct' };
            } catch (_) {}
        }

        // Metode 2B: Baileys downloadMediaMessage dengan reuploadRequest otomatis
        if (typeof downloadMediaMessage === 'function') {
            try {
                const mediaKeyField = candidate.mediaKeyName && MEDIA_KEYS.includes(candidate.mediaKeyName)
                    ? candidate.mediaKeyName
                    : `${dlType}Message`;
                const syntheticMsg = {
                    key: rawWebMsg?.key || quotedObj?.key || { id: `rvo_${Date.now()}` },
                    message: { [mediaKeyField]: cleanNode }
                };
                const dlOpts = Dinz && typeof Dinz.updateMediaMessage === 'function'
                    ? { reuploadRequest: Dinz.updateMediaMessage.bind(Dinz) }
                    : {};
                const buf = await downloadMediaMessage(syntheticMsg, 'buffer', {}, dlOpts);
                if (Buffer.isBuffer(buf) && buf.length > 0) return { buffer: buf, method: 'baileys-dl-reupload' };
            } catch (_) {}
        }
    }

    // Metode 3: minta WhatsApp re-upload media jika link CDN 404/410 expired (updateMediaMessage)
    if (rawWebMsg && Dinz && typeof Dinz.updateMediaMessage === 'function') {
        try {
            const refreshed = await Dinz.updateMediaMessage(rawWebMsg);
            const refreshedExt = deepExtractMedia(refreshed?.message || rawWebMsg.message);
            const refreshedNode = normalizeDownloadableNode(refreshedExt?.node);
            if (refreshedNode) {
                const stream = await downloadContentFromMessage(refreshedNode, dlType);
                const buf = await streamToBuf(stream);
                if (buf && buf.length > 0) return { buffer: buf, method: 'media-reupload' };
            }
        } catch (_) {}
    }

    // Metode 4: fallback download() bawaan serializer quoted
    if (quotedObj && typeof quotedObj.download === 'function' && cleanNode) {
        try {
            const buf = await quotedObj.download();
            if (Buffer.isBuffer(buf) && buf.length > 0) return { buffer: buf, method: 'quoted-download' };
        } catch (_) {}
    }

    // Metode 5: fallback Dinz.downloadMediaMessage
    if (Dinz && typeof Dinz.downloadMediaMessage === 'function' && cleanNode) {
        for (const target of [rawWebMsg, quotedObj].filter(Boolean)) {
            try {
                const buf = await Dinz.downloadMediaMessage(target, 'buffer');
                if (Buffer.isBuffer(buf) && buf.length > 0) return { buffer: buf, method: 'sock-download' };
            } catch (_) {}
        }
    }

    return null;
}

/**
 * Auto-fallback multi-lapis untuk RVO:
 * Layer 0: RAM Decrypted Buffer Cache + Disk Pre-Decrypted Media (instan & tembus 100% meski sudah dibuka / WA Business!)
 * Layer 1: Persistent viewonce-store by msgId (pesan asli sebelum di-strip WhatsApp saat reply!)
 * Layer 2: Baileys sentMessageCache / _baileysSentCache + store.loadMessage (plus LID/PN altJids)
 * Layer 3: Raw contextInfo.quotedMessage (belum dimutasi!) & m.quoted.message + lookup VO_BY_SHA
 * Layer 4: Multi-method downloader + WA Placeholder Resend (PDO) fallback jika WhatsApp mengirim stub kosong
 */
async function extractAndDownloadViewOnce(Dinz, m, store = null) {
    loadCacheOnce();
    const quoted = m?.quoted;
    const quotedId = quoted?.id || quoted?.key?.id || m?.msg?.contextInfo?.stanzaId || '';
    const now = Date.now();

    // Tunggu sebentar jika auto-decrypt background untuk pesan ini sedang berjalan!
    if (quotedId && EAGER_INFLIGHT.has(quotedId)) {
        try {
            await Promise.race([
                EAGER_INFLIGHT.get(quotedId),
                new Promise((r) => setTimeout(r, 4000))
            ]);
        } catch (_) {}
    }

    // Layer 0A: Cache buffer/teks terdekripsi di RAM (instan untuk buka 1x, 2x, 3x, dst!)
    if (quotedId && VO_DECRYPTED_BUF.has(quotedId)) {
        const hit = VO_DECRYPTED_BUF.get(quotedId);
        if (hit && (now - hit.ts) < BUF_TTL_MS && ((hit.isText && String(hit.caption || '').trim()) || (Buffer.isBuffer(hit.buffer) && hit.buffer.length > 0))) {
            return { ...hit, fromCache: true };
        }
        VO_DECRYPTED_BUF.delete(quotedId);
    }

    // Layer 0B: Pre-decrypted file di disk (bertahan meski bot baru restart!)
    const storedById = quotedId ? VO_BY_ID.get(quotedId) : null;
    if (quotedId && storedById && storedById.mediaType !== 'text') {
        const diskBuf = loadDecryptedFromDisk(quotedId);
        if (diskBuf && diskBuf.length > 0) {
            const diskResult = {
                buffer: diskBuf,
                isText: false,
                mediaType: storedById.mediaType,
                mediaKeyName: storedById.mediaKeyName,
                mimetype: storedById.mimetype || '',
                caption: storedById.caption || '',
                ptt: Boolean(storedById.ptt),
                fileName: storedById.fileName || '',
                wrapperType: storedById.wrapperType || 'viewOnce',
                sender: quoted?.sender || storedById.sender || '',
                method: 'disk-predecrypt',
                fromCache: true,
                ts: Date.now()
            };
            VO_DECRYPTED_BUF.set(quotedId, diskResult);
            return diskResult;
        }
    }

    const candidates = [];
    const rawMsgFromCache = quotedId ? VO_RAW_MSG.get(quotedId) : null;

    // Layer 1 (PRIORITAS TERTINGGI): Lookup viewonce-store by quotedId (pesan asli UTUH sebelum reply stripping!)
    if (storedById) {
        const deser = deserializeMediaNode(storedById);
        if (deser) candidates.push({ ext: deser, rawWebMsg: rawMsgFromCache });
    }

    // Layer 2A: Cache pesan terkirim bot (_baileysSentCache) — menyelamatkan .votext / .viewonce dari bot!
    if (quotedId && global._baileysSentCache instanceof Map && global._baileysSentCache.has(quotedId)) {
        const sentEntry = global._baileysSentCache.get(quotedId);
        if (sentEntry?.msg) {
            const fromSent = deepExtractMedia(sentEntry.msg);
            if (fromSent) {
                candidates.push({ ext: fromSent, rawWebMsg: { key: quoted?.key || { id: quotedId, remoteJid: m.chat }, message: sentEntry.msg } });
            }
        }
    }

    // Layer 2B: Lookup Baileys in-memory store.loadMessage (plus LID/PN altJids)
    if (store && typeof store.loadMessage === 'function' && quotedId && m?.chat) {
        const jidsToTry = [m.chat, m.rawChat, quoted?.chat].filter(Boolean);
        const digits = String(m.chat || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
        if (digits) {
            if (global.lidMap?.[digits]) jidsToTry.push(`${global.lidMap[digits]}@s.whatsapp.net`);
            if (global.phoneToLidMap?.[digits]) jidsToTry.push(`${global.phoneToLidMap[digits]}@lid`);
        }
        for (const jidTry of [...new Set(jidsToTry)]) {
            try {
                const orig = await store.loadMessage(jidTry, quotedId);
                if (orig?.message) {
                    const fromStore = deepExtractMedia(orig.message);
                    if (fromStore) {
                        candidates.push({ ext: fromStore, rawWebMsg: orig });
                        break;
                    }
                }
            } catch (_) {}
        }
    }

    // Layer 3: Unwrap langsung dari __rvoRaw snapshot & rawQuotedProto (sebelum dimutasi!) & lookup VO_BY_SHA / VO_BY_THUMB
    const rawQuotedProto = quoted?.rawMessage || m?.msg?.contextInfo?.quotedMessage || quoted?.message || null;
    const rawQuotedSnap = rawQuotedProto?.__rvoRaw || quoted?.message?.__rvoRaw || m?.msg?.contextInfo?.quotedMessage?.__rvoRaw || null;
    for (const qSrc of [rawQuotedSnap, rawQuotedProto].filter(Boolean)) {
        const directExt = deepExtractMedia(qSrc);
        if (directExt) {
            candidates.push({ ext: directExt, rawWebMsg: rawMsgFromCache || (quoted?.key ? { key: quoted.key, message: qSrc } : null) });
            const directSha = directExt?.node?.fileSha256 ? toBuf(directExt.node.fileSha256)?.toString('base64') : '';
            if (directSha && VO_BY_SHA.has(directSha)) {
                const deserSha = deserializeMediaNode(VO_BY_SHA.get(directSha));
                if (deserSha) candidates.push({ ext: deserSha, rawWebMsg: rawMsgFromCache });
            }
            const directThumbHash = hashBufferSha1(directExt?.node?.jpegThumbnail);
            if (directThumbHash && VO_BY_THUMB.has(directThumbHash)) {
                const deserThumb = deserializeMediaNode(VO_BY_THUMB.get(directThumbHash));
                if (deserThumb) candidates.push({ ext: deserThumb, rawWebMsg: rawMsgFromCache });
            }
        }
    }

    // Layer 4: Fallback m.quoted.msg bila belum ada kandidat (hanya jika media valid atau teks tidak kosong!)
    if (candidates.length === 0 && quoted?.msg && typeof quoted.msg === 'object') {
        const isTxtQuoted = quoted.type === 'extendedTextMessage' || quoted.type === 'conversation';
        const qTxt = String(quoted.msg?.text || quoted.body || quoted.text || '').trim();
        if (isTxtQuoted && qTxt) {
            candidates.push({
                ext: {
                    mediaKeyName: 'text',
                    mediaType: 'text',
                    node: { text: qTxt },
                    caption: qTxt,
                    mimetype: 'text/plain',
                    wrapperType: 'quotedText'
                },
                rawWebMsg: rawMsgFromCache
            });
        } else if (!isTxtQuoted && (quoted.msg.mediaKey || quoted.msg.url || quoted.msg.directPath)) {
            const fallbackType = String(quoted.type || '').replace('Message', '').toLowerCase() || 'image';
            candidates.push({
                ext: {
                    mediaKeyName: quoted.type || 'imageMessage',
                    mediaType: fallbackType === 'ptv' ? 'video' : fallbackType,
                    node: quoted.msg,
                    caption: quoted.msg.caption || '',
                    mimetype: quoted.msg.mimetype || '',
                    ptt: Boolean(quoted.msg.ptt),
                    fileName: quoted.msg.fileName || '',
                    wrapperType: 'quoted'
                },
                rawWebMsg: rawMsgFromCache
            });
        }
    }

    let lastErr = null;
    for (const c of candidates) {
        try {
            const res = await tryDownloadMedia(Dinz, c.ext, c.rawWebMsg, quoted);
            if (res && ((res.isText && String(c.ext.caption || '').trim()) || (Buffer.isBuffer(res.buffer) && res.buffer.length > 0))) {
                const result = {
                    buffer: res.buffer,
                    isText: Boolean(res.isText),
                    mediaType: c.ext.mediaType,
                    mediaKeyName: c.ext.mediaKeyName,
                    mimetype: c.ext.mimetype || '',
                    caption: c.ext.caption || '',
                    ptt: Boolean(c.ext.ptt),
                    fileName: c.ext.fileName || '',
                    wrapperType: c.ext.wrapperType || 'viewOnce',
                    sender: quoted?.sender || c.ext.sender || '',
                    method: res.method || 'direct',
                    ts: Date.now()
                };
                if (quotedId) saveDecryptedToMemoryAndDisk(quotedId, result);
                return result;
            }
        } catch (e) {
            lastErr = e;
        }
    }

    // Layer 5: Jika pesan tiba sebagai stub WhatsApp ("Message absent from node" / <unavailable>) di perangkat tertaut,
    // minta resend langsung dari HP utama via PLACEHOLDER_MESSAGE_RESEND (enum = 4) dan tangkap hasilnya dari messages.update!
    if (quotedId && Dinz && typeof Dinz.sendPeerDataOperationMessage === 'function') {
        const stubInfo = VO_STUB_IDS.get(quotedId);
        const baseKey = stubInfo?.key || quoted?.key;
        if (baseKey && baseKey.id && baseKey.remoteJid) {
            try {
                const reqItems = [{ messageKey: baseKey }];
                const part = baseKey.participant || '';
                if (part) {
                    const pDigits = part.split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
                    if (part.endsWith('@s.whatsapp.net') && pDigits && global.phoneToLidMap?.[pDigits]) {
                        reqItems.push({ messageKey: { ...baseKey, participant: `${global.phoneToLidMap[pDigits]}@lid` } });
                    } else if (part.endsWith('@lid') && pDigits && global.lidMap?.[pDigits]) {
                        reqItems.push({ messageKey: { ...baseKey, participant: `${global.lidMap[pDigits]}@s.whatsapp.net` } });
                    }
                }
                await Dinz.sendPeerDataOperationMessage({
                    placeholderMessageResendRequest: reqItems,
                    peerDataOperationRequestType: 4 // WAProto.Message.PeerDataOperationRequestType.PLACEHOLDER_MESSAGE_RESEND
                }).catch(() => {});

                const deadline = Date.now() + 5500;
                while (Date.now() < deadline) {
                    await new Promise((r) => setTimeout(r, 250));
                    if (EAGER_INFLIGHT.has(quotedId)) {
                        await Promise.race([EAGER_INFLIGHT.get(quotedId), new Promise((r) => setTimeout(r, 3000))]).catch(() => {});
                    }
                    if (VO_DECRYPTED_BUF.has(quotedId)) {
                        const hit = VO_DECRYPTED_BUF.get(quotedId);
                        if (hit && ((hit.isText && String(hit.caption || '').trim()) || (Buffer.isBuffer(hit.buffer) && hit.buffer.length > 0))) {
                            return { ...hit, method: 'pdo-resend' };
                        }
                    }
                    if (VO_BY_ID.has(quotedId)) {
                        const freshDeser = deserializeMediaNode(VO_BY_ID.get(quotedId));
                        if (freshDeser) {
                            const dlRes = await tryDownloadMedia(Dinz, freshDeser, VO_RAW_MSG.get(quotedId) || null, quoted);
                            if (dlRes && ((dlRes.isText && String(freshDeser.caption || '').trim()) || (Buffer.isBuffer(dlRes.buffer) && dlRes.buffer.length > 0))) {
                                const outRes = {
                                    buffer: dlRes.buffer,
                                    isText: Boolean(dlRes.isText),
                                    mediaType: freshDeser.mediaType,
                                    mediaKeyName: freshDeser.mediaKeyName,
                                    mimetype: freshDeser.mimetype || '',
                                    caption: freshDeser.caption || '',
                                    ptt: Boolean(freshDeser.ptt),
                                    fileName: freshDeser.fileName || '',
                                    wrapperType: freshDeser.wrapperType || 'viewOnce',
                                    sender: quoted?.sender || freshDeser.sender || '',
                                    method: `pdo-${dlRes.method || 'direct'}`,
                                    ts: Date.now()
                                };
                                saveDecryptedToMemoryAndDisk(quotedId, outRes);
                                return outRes;
                            }
                        }
                        break;
                    }
                }
            } catch (_) {}
        }
    }

    // Layer 6: Fallback riwayat View-Once 5 menit terakhir di chat yang sama (mengatasi ID mismatch / stripped shell)
    if (isLikelyViewOnceReply(rawQuotedProto, quoted) || (quotedId && VO_STUB_IDS.has(quotedId))) {
        const recentHit = findRecentViewOnceInChat([m?.chat, m?.rawChat, quoted?.chat].filter(Boolean), RECENT_FALLBACK_WINDOW_MS);
        if (recentHit && recentHit.msgId && recentHit.msgId !== quotedId) {
            try {
                if (VO_DECRYPTED_BUF.has(recentHit.msgId)) {
                    const hitBuf = VO_DECRYPTED_BUF.get(recentHit.msgId);
                    if (hitBuf && ((hitBuf.isText && String(hitBuf.caption || '').trim()) || (Buffer.isBuffer(hitBuf.buffer) && hitBuf.buffer.length > 0))) {
                        return { ...hitBuf, method: 'recent-chat-cache', fromCache: true };
                    }
                }
                const diskRecent = recentHit.entry?.mediaType !== 'text' ? loadDecryptedFromDisk(recentHit.msgId) : null;
                if (diskRecent && diskRecent.length > 0) {
                    const outRecent = {
                        buffer: diskRecent,
                        isText: false,
                        mediaType: recentHit.entry.mediaType,
                        mediaKeyName: recentHit.entry.mediaKeyName,
                        mimetype: recentHit.entry.mimetype || '',
                        caption: recentHit.entry.caption || '',
                        ptt: Boolean(recentHit.entry.ptt),
                        fileName: recentHit.entry.fileName || '',
                        wrapperType: recentHit.entry.wrapperType || 'viewOnce',
                        sender: quoted?.sender || recentHit.entry.sender || '',
                        method: 'recent-chat-disk',
                        fromCache: true,
                        ts: Date.now()
                    };
                    VO_DECRYPTED_BUF.set(recentHit.msgId, outRecent);
                    return outRecent;
                }
                const recentDeser = deserializeMediaNode(recentHit.entry);
                if (recentDeser) {
                    const dlRec = await tryDownloadMedia(Dinz, recentDeser, recentHit.rawWebMsg || null, quoted);
                    if (dlRec && ((dlRec.isText && String(recentDeser.caption || '').trim()) || (Buffer.isBuffer(dlRec.buffer) && dlRec.buffer.length > 0))) {
                        const outRec = {
                            buffer: dlRec.buffer,
                            isText: Boolean(dlRec.isText),
                            mediaType: recentDeser.mediaType,
                            mediaKeyName: recentDeser.mediaKeyName,
                            mimetype: recentDeser.mimetype || '',
                            caption: recentDeser.caption || '',
                            ptt: Boolean(recentDeser.ptt),
                            fileName: recentDeser.fileName || '',
                            wrapperType: recentDeser.wrapperType || 'viewOnce',
                            sender: quoted?.sender || recentDeser.sender || '',
                            method: `recent-chat-${dlRec.method || 'direct'}`,
                            ts: Date.now()
                        };
                        saveDecryptedToMemoryAndDisk(recentHit.msgId, outRec);
                        return outRec;
                    }
                }
            } catch (_) {}
        }
    }

    // Layer 7: Thumbnail fallback bila full mediaKey benar-benar ditahan WA tapi jpegThumbnail tersedia
    if (rawQuotedProto) {
        const inner = rawQuotedProto.__rvoRaw || rawQuotedProto.viewOnceMessageV2?.message || rawQuotedProto.viewOnceMessage?.message || rawQuotedProto.viewOnceMessageV2Extension?.message || rawQuotedProto;
        const mNode = inner?.imageMessage || inner?.videoMessage || inner?.audioMessage;
        const thumbBuf = toBuf(mNode?.jpegThumbnail);
        if (thumbBuf && thumbBuf.length > 200) {
            return {
                buffer: thumbBuf,
                isText: false,
                isThumbnailFallback: true,
                mediaType: 'image',
                mediaKeyName: 'imageMessage',
                mimetype: 'image/jpeg',
                caption: mNode?.caption || '',
                ptt: false,
                fileName: '',
                wrapperType: 'thumbnailFallback',
                sender: quoted?.sender || '',
                method: 'thumbnail-fallback',
                ts: Date.now()
            };
        }
    }

    // Kembalikan info diagnostik akurat bila WhatsApp server memang menahan mediaKey di perangkat tertaut
    if (quotedId && VO_STUB_IDS.has(quotedId)) {
        return { stubBlocked: true, reason: VO_STUB_IDS.get(quotedId).reason || 'Message absent from node' };
    }
    if (rawQuotedProto) {
        const qKeys = Object.keys(rawQuotedProto);
        const inner = rawQuotedProto.viewOnceMessageV2?.message || rawQuotedProto.viewOnceMessage?.message || rawQuotedProto.viewOnceMessageV2Extension?.message || rawQuotedProto;
        const mNode = inner?.imageMessage || inner?.videoMessage || inner?.audioMessage;
        if (mNode && !toBuf(mNode.mediaKey)) {
            return { stubBlocked: true, reason: 'WhatsApp menghapus mediaKey pada pesan sekali lihat yang di-reply/dikirim ke perangkat tertaut' };
        }
        if (qKeys.some((k) => /viewOnce/i.test(k)) && !mNode && !inner?.extendedTextMessage?.text) {
            return { stubBlocked: true, reason: 'Pesan View Once ini dikirim sebelum fitur auto-capture aktif atau HP utama bot belum merespons sinkronisasi' };
        }
    }

    if (lastErr) throw lastErr;
    return null;
}

/**
 * Tangkap View-Once yang baru masuk belakangan lewat event `messages.update`
 * (misal hasil `PEER_DATA_OPERATION_REQUEST_RESPONSE_MESSAGE` / `placeholderMessageResendResponse` dari HP utama!).
 */
function handleMessagesUpdateForViewOnce(updates) {
    try {
        if (!Array.isArray(updates)) return;
        for (const u of updates) {
            const msgContent = u?.update?.message || u?.message;
            if (msgContent && u?.key) {
                recordViewOnceMessage({ key: u.key, message: msgContent });
            }
        }
    } catch (_) {}
}

/**
 * Tangkap View-Once dari `messaging-history.set` (sinkronisasi riwayat terbaru dari HP utama).
 */
function handleHistorySetForViewOnce(historyData) {
    try {
        const msgs = historyData?.messages;
        if (!Array.isArray(msgs)) return;
        for (const msg of msgs) {
            if (msg?.message && msg?.key) {
                recordViewOnceMessage(msg);
            }
        }
    } catch (_) {}
}

/**
 * Patch global Protobuf (V5 Raw Proto Snapshot + Android ClientPayload Patch):
 * 1. proto.ClientPayload.encode -> Ubah platform koneksi login menjadi ANDROID & hapus webInfo (tanpa menyentuh devicePairingData saat Pairing Code!)
 * 2. proto.Message.decode -> Tangkap snapshot raw __rvoRaw sebelum dimutasi Baileys/serializer, lalu simpan indeks fileSha256 & jpegThumbnail hash!
 */
function installGlobalRvoProtoPatches() {
    try {
        const CP = proto?.ClientPayload;
        if (CP && !CP.__rvoV5Patched && typeof CP.encode === 'function') {
            const origEncode = CP.encode;
            CP.encode = function (message, writer) {
                try {
                    // Opt-in only: spoofing ANDROID platform on Web MD causes WA servers to drop with 408
                    if (global.enableAndroidClientSpoof === true && message && message.userAgent && !message.devicePairingData) {
                        const androidPlatform = proto?.ClientPayload?.UserAgent?.Platform?.ANDROID ?? 0;
                        message.userAgent.platform = androidPlatform;
                        message.userAgent.osVersion = message.userAgent.osVersion || '13';
                        if ('webInfo' in message) {
                            delete message.webInfo;
                        }
                    }
                } catch (_) {}
                return origEncode.call(this, message, writer);
            };
            CP.__rvoV5Patched = true;
        }
    } catch (_) {}

    try {
        const M = proto?.Message;
        if (M && !M.__rvoV5DecodePatched && typeof M.decode === 'function') {
            const origDecode = M.decode;
            M.decode = function (...args) {
                const decoded = origDecode.apply(this, args);
                try {
                    if (decoded && typeof decoded === 'object') {
                        const ext = deepExtractMedia(decoded);
                        if (ext && (ext.isViewOnceOrSpoiler || (ext.node && toBuf(ext.node.mediaKey)))) {
                            const snap = cloneProtoSafe(decoded);
                            try {
                                Object.defineProperty(decoded, '__rvoRaw', {
                                    value: snap,
                                    enumerable: false,
                                    configurable: true
                                });
                            } catch (_) {}
                            if (ext.isViewOnceOrSpoiler) {
                                const ser = serializeMediaNode(ext, { key: { id: '' } });
                                if (ser) {
                                    if (ser.fileSha256) VO_BY_SHA.set(ser.fileSha256, ser);
                                    const th = hashBufferSha1(ext.node?.jpegThumbnail);
                                    if (th) VO_BY_THUMB.set(th, ser);
                                }
                            }
                        }
                    }
                } catch (_) {}
                return decoded;
            };
            M.__rvoV5DecodePatched = true;
        }
    } catch (_) {}
}

/**
 * Pasang listener prioritas paling awal (prependListener) pada socket Baileys agar pesan View-Once
 * langsung direkam & didekripsi SEBELUM handler lain memodifikasinya.
 */
function attachSocketRvoHooks(sock) {
    installGlobalRvoProtoPatches();
    if (!sock || !sock.ev || VO_BOUND_SOCKETS.has(sock)) return;
    VO_BOUND_SOCKETS.add(sock);
    const onUpsert = (payload) => {
        const msgs = payload?.messages;
        if (!Array.isArray(msgs)) return;
        for (const msg of msgs) {
            if (msg) recordViewOnceMessage(msg);
        }
    };
    const onUpdate = (updates) => handleMessagesUpdateForViewOnce(updates);
    if (typeof sock.ev.prependListener === 'function') {
        sock.ev.prependListener('messages.upsert', onUpsert);
        sock.ev.prependListener('messages.update', onUpdate);
    } else {
        sock.ev.on('messages.upsert', onUpsert);
        sock.ev.on('messages.update', onUpdate);
    }
}

// Pasang patch global segera saat modul di-require
installGlobalRvoProtoPatches();

module.exports = {
    deepExtractMedia,
    recordViewOnceMessage,
    recordSentViewOnce,
    extractAndDownloadViewOnce,
    handleMessagesUpdateForViewOnce,
    handleHistorySetForViewOnce,
    installGlobalRvoProtoPatches,
    attachSocketRvoHooks
};
