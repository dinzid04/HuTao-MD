const path = require('path');
const crypto = require('crypto');
const mongo = require('../core/mongo');
const botCtx = require('../core/context');

// =========================================================================
// PRIVATE ANTIGRAVITY <-> WHATSAPP BRIDGE SERVICE (KHUSUS OWNER - PRIVATE)
// Jangan pernah di-push ke repository GitHub publik!
// =========================================================================
const AGY_BRIDGE_SECRET = 'agy_hutao_priv_8f3c91d4a7e20b56c4e91f83a2d7b60e5c19a4f8';
const ALLOWED_OWNER_NUMBERS = new Set(['628990936282']);
const PRIMARY_OWNER_JID = '628990936282@s.whatsapp.net';

const JOBS_COLLECTION = 'agy_bridge_jobs';
const STATUS_COLLECTION = 'agy_bridge_status';
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB
const AUTO_FIX_COOLDOWN_MS = 10 * 60 * 1000; // 10 menit anti-spam per error signature

const RECENT_ERROR_MAP = new Map();
const ACTIVE_CMD_CONTEXT = new Map();
const INFLIGHT_DELIVERIES = new Set();

let pollerTimer = null;
let pollerRunning = false;
let boundSocket = null;
let ttlIndexEnsured = false;

const AGY_SELF_COMMANDS = new Set([
    'agy', 'antigravity', 'agyauto', 'agyfix', 'agystatus', 'agyreset', 'agymode'
]);

// Pola pesan normal/validasi user yang BUKAN error kode (jangan pernah memicu auto-fix)
const NON_BUG_PATTERNS = [
    /khusus\s+(owner|admin|grup|group|premium|bot utama)/i,
    /fitur\s+(dinonaktifkan|khusus|hanya)/i,
    /akses\s+diblokir/i,
    /limit\s+(kamu\s+)?(habis|tercapai|harian)/i,
    /contoh\s+penggunaan/i,
    /format\s+(salah|tidak\s+valid|penggunaan)/i,
    /masukkan\s+(nomor|teks|link|url|nama|judul|query|prompt|angka|jumlah)/i,
    /silakan\s+(kirim|reply|balas|masukkan|ketik|pilih|tunggu)/i,
    /reply\s+(foto|video|pesan|media|audio|stiker|dokumen)/i,
    /belum\s+terdaftar\s+sewa/i,
    /diblokir\s+di\s+level\s+server\s+whatsapp/i,
    /sedang\s+cooldown/i,
    /bot\s+harus\s+(jadi\s+)?admin/i,
    /jadikan\s+bot\s+(sebagai\s+)?admin/i,
    /tidak\s+boleh\s+kosong/i,
    /saldo|uang|koin|exp\s+(tidak\s+cukup|kurang)/i,
    /sudah\s+(terdaftar|aktif|nonaktif|diklaim|claim|join|ada)/i,
    /antigravity/i,
    /agy\s+bridge/i
];

// Pola kuat yang menandakan error teknis / bug plugin / API rusak
const TECHNICAL_ERROR_PATTERNS = [
    /\b(TypeError|ReferenceError|SyntaxError|RangeError|URIError|EvalError)\b/i,
    /Cannot\s+(read|set|destructure)\s+propert/i,
    /is\s+not\s+a\s+(function|constructor|iterable)/i,
    /is\s+not\s+defined/i,
    /\b(ENOENT|EACCES|EISDIR|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ERR_[A-Z0-9_]+)\b/,
    /Unexpected\s+token|JSON\.parse|Unterminated\s+string/i,
    /Request\s+failed\s+with\s+status\s+code\s+[45]\d\d/i,
    /❌[^\n]*(Gagal\s+(memproses|mengunduh|download|mengambil|membaca|menjalankan|membuat|konversi|render|mencari|kirim|eksekusi)|Terjadi\s+(kesalahan|error)|Error\s*:|Exception)/i,
    /⚠️[^\n]*(Error\s*:|Terjadi\s+kesalahan\s+sistem|Gagal\s+memproses)/i
];

function normalizeDigits(raw) {
    if (!raw) return '';
    let num = String(raw).split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
    if (num.startsWith('08')) num = '62' + num.slice(1);
    return num;
}

function resolveOwnerDigits(rawJid, m = null) {
    const clean = normalizeDigits(rawJid);
    if (!clean) return '';
    if (ALLOWED_OWNER_NUMBERS.has(clean)) return clean;
    if (global.lidMap && global.lidMap[clean]) {
        const mapped = normalizeDigits(global.lidMap[clean]);
        if (mapped) return mapped;
    }
    if (m?.metadata?.participants) {
        for (const p of m.metadata.participants) {
            const fields = [p.id, p.jid, p.lid, p.phoneNumber].filter(Boolean).map(normalizeDigits);
            if (fields.includes(clean)) {
                for (const f of [p.jid, p.phoneNumber, p.id].filter(Boolean)) {
                    if (String(f).includes('@s.whatsapp.net')) {
                        const pn = normalizeDigits(f);
                        if (pn) return pn;
                    }
                }
            }
        }
    }
    return clean;
}

function isAuthorizedOwner(Dinz, m, { allowSelfCmd = false } = {}) {
    if (!Dinz || Dinz.isJadibot) return false;
    if (!m) return false;
    const senderDigits = resolveOwnerDigits(m.sender || m.key?.participant || m.chat, m);
    if (ALLOWED_OWNER_NUMBERS.has(senderDigits)) return true;

    const rawSenderDigits = resolveOwnerDigits(m.rawSender || '', m);
    if (ALLOWED_OWNER_NUMBERS.has(rawSenderDigits)) return true;

    if (allowSelfCmd && (m.fromMe || m.key?.fromMe)) {
        const botDigits = normalizeDigits(Dinz?.user?.id || '');
        if (botDigits && senderDigits === botDigits) return true;
    }
    return false;
}

function getAgySettings() {
    if (!global.db) global.db = { settings: {} };
    if (!global.db.settings) global.db.settings = {};
    const cur = global.db.settings.agyBridge;
    if (!cur || typeof cur !== 'object') {
        global.db.settings.agyBridge = {
            autoChat: true,
            autoFix: true,
            autoChatScope: 'private', // 'private' (DM saja) | 'all' (DM + Grup)
            conversationId: ''
        };
    } else {
        if (typeof cur.autoChat !== 'boolean') cur.autoChat = true;
        if (typeof cur.autoFix !== 'boolean') cur.autoFix = true;
        if (cur.autoChatScope !== 'private' && cur.autoChatScope !== 'all') cur.autoChatScope = 'private';
        if (typeof cur.conversationId !== 'string') cur.conversationId = '';
    }
    return global.db.settings.agyBridge;
}

function updateAgySettings(patch = {}) {
    const s = getAgySettings();
    Object.assign(s, patch);
    try {
        if (typeof botCtx.saveSettingsNow === 'function') {
            botCtx.saveSettingsNow().catch(() => {});
        } else if (typeof botCtx.saveRootDb === 'function') {
            botCtx.saveRootDb();
        }
    } catch (_) {}
    return s;
}

function isAutoChatEnabled() {
    return getAgySettings().autoChat === true;
}

function isAutoFixEnabled() {
    return getAgySettings().autoFix === true;
}

async function getBridgeDb() {
    const db = await mongo.getDb();
    if (!db) return null;
    if (!ttlIndexEnsured) {
        ttlIndexEnsured = true;
        db.collection(JOBS_COLLECTION)
            .createIndex({ createdAt: 1 }, { expireAfterSeconds: 24 * 60 * 60 })
            .catch(() => {});
    }
    return db;
}

function guessExtFromMime(mime = '', fallbackName = '') {
    if (fallbackName && fallbackName.includes('.')) {
        const ext = path.extname(fallbackName).toLowerCase();
        if (ext && ext.length <= 8) return ext;
    }
    const m = String(mime || '').toLowerCase();
    if (m.includes('jpeg') || m.includes('jpg')) return '.jpg';
    if (m.includes('png')) return '.png';
    if (m.includes('webp')) return '.webp';
    if (m.includes('gif')) return '.gif';
    if (m.includes('pdf')) return '.pdf';
    if (m.includes('mp4')) return '.mp4';
    if (m.includes('ogg') || m.includes('opus')) return '.ogg';
    if (m.includes('mpeg') || m.includes('mp3')) return '.mp3';
    if (m.includes('wav')) return '.wav';
    if (m.includes('json')) return '.json';
    if (m.includes('javascript')) return '.js';
    if (m.includes('plain') || m.includes('text')) return '.txt';
    if (m.includes('zip')) return '.zip';
    return '.bin';
}

function hasSupportedMedia(msgObj) {
    if (!msgObj) return false;
    const t = String(msgObj.type || '');
    if (['imageMessage', 'videoMessage', 'audioMessage', 'documentMessage', 'documentWithCaptionMessage', 'stickerMessage'].includes(t)) {
        return true;
    }
    return Boolean(msgObj.isMedia || msgObj.msg?.mimetype);
}

async function extractAttachmentForAgy(Dinz, m) {
    const target = hasSupportedMedia(m) ? m : (hasSupportedMedia(m?.quoted) ? m.quoted : null);
    if (!target) return null;

    try {
        let buf = null;
        if (typeof target.download === 'function') {
            buf = await target.download().catch(() => null);
        }
        if ((!buf || !Buffer.isBuffer(buf) || !buf.length) && typeof Dinz.downloadMediaMessage === 'function') {
            buf = await Dinz.downloadMediaMessage(target).catch(() => null);
        }
        if (!buf || !Buffer.isBuffer(buf) || buf.length === 0) return null;

        const mime = target.mime || target.msg?.mimetype || 'application/octet-stream';
        const rawName = target.msg?.fileName || '';
        const ext = guessExtFromMime(mime, rawName);
        const safeName = (rawName || `wa_media_${Date.now()}${ext}`).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 90);

        if (buf.length > MAX_ATTACHMENT_BYTES) {
            return {
                tooLarge: true,
                fileName: safeName,
                mimetype: mime,
                sizeBytes: buf.length
            };
        }

        return {
            fileName: safeName,
            mimetype: mime,
            sizeBytes: buf.length,
            dataBase64: buf.toString('base64')
        };
    } catch (err) {
        console.warn('[AGY Bridge] Gagal unduh lampiran:', err?.message || err);
        return null;
    }
}

async function getBridgeHeartbeat() {
    try {
        const db = await getBridgeDb();
        if (!db) return { online: false, reason: 'MongoDB belum terhubung' };
        const st = await db.collection(STATUS_COLLECTION).findOne({ _id: 'termux_agy_bridge' });
        if (!st || !st.lastHeartbeat) return { online: false, reason: 'Bridge Termux belum pernah dijalankan' };
        const ageMs = Date.now() - new Date(st.lastHeartbeat).getTime();
        return {
            online: ageMs < 45000,
            ageSec: Math.round(ageMs / 1000),
            host: st.host || 'Termux',
            startedAt: st.startedAt || null,
            conversationId: st.conversationId || '',
            jobsCompleted: st.jobsCompleted || 0,
            jobsFailed: st.jobsFailed || 0,
            busy: Boolean(st.busy)
        };
    } catch (e) {
        return { online: false, reason: e.message };
    }
}

async function enqueueJob({ type = 'chat', prompt = '', chatJid = PRIMARY_OWNER_JID, replyToKey = null, ownerNumber = '628990936282', quotedText = '', attachment = null, errorMeta = null, resetConversation = false }) {
    const db = await getBridgeDb();
    if (!db) {
        return { ok: false, error: 'MongoDB tidak terhubung, tidak bisa menghubungi Antigravity Bridge.' };
    }

    const jobId = `agy_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const doc = {
        _id: jobId,
        secret: AGY_BRIDGE_SECRET,
        type, // 'chat' | 'auto_fix' | 'reset'
        status: 'pending',
        delivered: false,
        ownerNumber: normalizeDigits(ownerNumber) || '628990936282',
        chatJid: chatJid || PRIMARY_OWNER_JID,
        replyToKey: replyToKey ? {
            remoteJid: replyToKey.remoteJid,
            fromMe: Boolean(replyToKey.fromMe),
            id: replyToKey.id,
            ...(replyToKey.participant ? { participant: replyToKey.participant } : {})
        } : null,
        prompt: String(prompt || '').trim(),
        quotedText: String(quotedText || '').slice(0, 2000),
        attachment: attachment && !attachment.tooLarge ? attachment : null,
        attachmentNote: attachment?.tooLarge
            ? `Lampiran ${attachment.fileName} terlalu besar (${(attachment.sizeBytes / 1024 / 1024).toFixed(1)} MB > batas 10 MB)`
            : '',
        errorMeta: errorMeta || null,
        resetConversation: Boolean(resetConversation),
        response: '',
        error: '',
        createdAt: new Date(),
        updatedAt: new Date()
    };

    await db.collection(JOBS_COLLECTION).insertOne(doc);
    return { ok: true, jobId };
}

function splitForWhatsApp(text, maxLen = 3700) {
    const str = String(text || '').trim();
    if (!str) return ['(Tidak ada respons)'];
    if (str.length <= maxLen) return [str];
    const parts = [];
    let rest = str;
    while (rest.length > maxLen) {
        let cut = rest.lastIndexOf('\n', maxLen);
        if (cut < maxLen * 0.5) cut = rest.lastIndexOf(' ', maxLen);
        if (cut < maxLen * 0.4) cut = maxLen;
        parts.push(rest.slice(0, cut).trim());
        rest = rest.slice(cut).trim();
    }
    if (rest) parts.push(rest);
    return parts;
}

async function deliverCompletedJob(sock, job) {
    if (!sock || !job || !job._id) return;
    if (INFLIGHT_DELIVERIES.has(job._id)) return;
    INFLIGHT_DELIVERIES.add(job._id);

    try {
        const db = await getBridgeDb();
        if (!db) return;

        // Claim atomik agar tidak pernah terkirim 2x
        const claim = await db.collection(JOBS_COLLECTION).findOneAndUpdate(
            { _id: job._id, delivered: false, status: { $in: ['done', 'error'] } },
            { $set: { delivered: true, deliveredAt: new Date() } }
        );
        if (!claim) return;

        const targetJid = job.chatJid || PRIMARY_OWNER_JID;
        const header = job.type === 'auto_fix'
            ? `🛠️ *Antigravity Auto-Fix (${job.errorMeta?.command ? '.' + job.errorMeta.command : 'Runtime'})*\n\n`
            : '';

        const rawOut = job.status === 'error'
            ? `❌ *Antigravity Error:*\n${job.error || 'Terjadi kesalahan saat memproses perintah.'}`
            : (job.response || '✅ Selesai.');

        const fullMsg = `${header}${rawOut}`.trim();
        const chunks = splitForWhatsApp(fullMsg);

        for (let i = 0; i < chunks.length; i++) {
            const prefix = chunks.length > 1 ? `_[Bagian ${i + 1}/${chunks.length}]_\n` : '';
            const opts = (i === 0 && job.replyToKey?.id)
                ? { quoted: { key: job.replyToKey, message: { conversation: job.prompt || '' } } }
                : {};
            await sock.sendMessage(targetJid, { text: prefix + chunks[i] }, opts).catch(async () => {
                await sock.sendMessage(targetJid, { text: prefix + chunks[i] }).catch(() => {});
            });
        }

        // Kirim lampiran balik jika Antigravity menyertakan file hasil (base64)
        if (Array.isArray(job.replyFiles) && job.replyFiles.length > 0) {
            for (const rf of job.replyFiles.slice(0, 3)) {
                if (!rf?.dataBase64) continue;
                try {
                    const fBuf = Buffer.from(rf.dataBase64, 'base64');
                    const mime = rf.mimetype || 'application/octet-stream';
                    if (/^image\//i.test(mime)) {
                        await sock.sendMessage(targetJid, { image: fBuf, caption: rf.caption || rf.fileName || '' }).catch(() => {});
                    } else {
                        await sock.sendMessage(targetJid, { document: fBuf, mimetype: mime, fileName: rf.fileName || 'file.bin', caption: rf.caption || '' }).catch(() => {});
                    }
                } catch (_) {}
            }
        }

        if (job.replyToKey?.id) {
            await sock.sendMessage(targetJid, {
                react: { text: job.status === 'error' ? '❌' : '✅', key: job.replyToKey }
            }).catch(() => {});
        }
    } catch (err) {
        console.warn('[AGY Bridge] Gagal kirim hasil ke WA:', err?.message || err);
    } finally {
        INFLIGHT_DELIVERIES.delete(job._id);
    }
}

function startResultPoller(sock) {
    if (!sock || sock.isJadibot) return;
    boundSocket = sock;
    if (pollerTimer) return;

    const tick = async () => {
        if (pollerRunning || !boundSocket) return;
        pollerRunning = true;
        try {
            const db = await getBridgeDb();
            if (db) {
                const readyJobs = await db.collection(JOBS_COLLECTION)
                    .find({
                        secret: AGY_BRIDGE_SECRET,
                        delivered: false,
                        status: { $in: ['done', 'error'] }
                    })
                    .sort({ updatedAt: 1 })
                    .limit(5)
                    .toArray();

                for (const job of readyJobs) {
                    await deliverCompletedJob(boundSocket, job);
                }
            }
        } catch (_) {}
        finally {
            pollerRunning = false;
        }
    };

    pollerTimer = setInterval(tick, 2000);
    if (typeof pollerTimer.unref === 'function') pollerTimer.unref();
}

async function submitOwnerPrompt(Dinz, m, promptText, { explicit = false } = {}) {
    if (!isAuthorizedOwner(Dinz, m, { allowSelfCmd: explicit })) return false;
    startResultPoller(Dinz);

    const attachment = await extractAttachmentForAgy(Dinz, m);
    const quotedText = String(m?.quoted?.body || m?.quoted?.text || '').trim();
    const cleanPrompt = String(promptText || '').trim() || (
        attachment
            ? `Tolong baca dan analisis lampiran (${attachment.fileName}) yang saya kirim ini.`
            : (quotedText ? 'Tolong analisis pesan yang saya reply ini.' : '')
    );

    if (!cleanPrompt && !attachment) return false;

    await Dinz.sendMessage(m.chat, { react: { text: '🧠', key: m.key } }).catch(() => {});

    const hb = await getBridgeHeartbeat();
    const ownerDigits = resolveOwnerDigits(m.sender || m.key?.participant || m.chat, m);

    const enq = await enqueueJob({
        type: 'chat',
        prompt: cleanPrompt,
        chatJid: m.chat,
        replyToKey: m.key,
        ownerNumber: ALLOWED_OWNER_NUMBERS.has(ownerDigits) ? ownerDigits : '628990936282',
        quotedText,
        attachment
    });

    if (!enq.ok) {
        await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
        await Dinz.sendMessage(m.chat, { text: `❌ *Antigravity Bridge:* ${enq.error}` }, { quoted: m }).catch(() => {});
        return true;
    }

    if (!hb.online) {
        await Dinz.sendMessage(m.chat, {
            text: `⏳ *Antigravity sedang antre*\n> ◦ Bridge Termux saat ini terdeteksi *OFFLINE* (${hb.reason || `terakhir aktif ${hb.ageSec}d lalu`}).\n> ◦ Pesan & lampiran kamu sudah tersimpan aman di antrean dan akan langsung diproses begitu Termux bridge aktif kembali.`
        }, { quoted: m }).catch(() => {});
    }

    return true;
}

/**
 * Mode Auto-Chat Tanpa Perlu .agy:
 * Aktif KHUSUS untuk nomor Owner Utama saat pesan BUKAN command bot!
 */
async function handleOwnerAutoChat(Dinz, m, body, isCmd) {
    try {
        if (isCmd) return false;
        if (!Dinz || Dinz.isJadibot) return false;
        if (!m || m.isBaileys || m.fromMe || m.key?.fromMe) return false;
        if (!isAutoChatEnabled()) return false;
        if (!isAuthorizedOwner(Dinz, m, { allowSelfCmd: false })) return false;

        const cfg = getAgySettings();
        if (cfg.autoChatScope === 'private' && m.isGroup) return false;

        const trimmed = String(body || '').trim();
        const mediaPresent = hasSupportedMedia(m);
        if (!trimmed && !mediaPresent) return false;

        // Abaikan reaksi emoji kosong atau protokol internal
        if (m.type === 'reactionMessage' || m.type === 'protocolMessage' || m.type === 'senderKeyDistributionMessage') {
            return false;
        }

        return await submitOwnerPrompt(Dinz, m, trimmed, { explicit: false });
    } catch (err) {
        console.warn('[AGY AutoChat Error]:', err?.message || err);
        return false;
    }
}

function recordActiveCommandContext(Dinz, m, { command, args, body, pluginFile, senderNumber }) {
    if (!Dinz || Dinz.isJadibot || !m?.chat || !command) return;
    if (AGY_SELF_COMMANDS.has(String(command).toLowerCase())) return;
    ACTIVE_CMD_CONTEXT.set(m.chat, {
        command: String(command).toLowerCase(),
        args: Array.isArray(args) ? args.slice(0, 15) : [],
        body: String(body || '').slice(0, 500),
        pluginFile: pluginFile || '',
        senderNumber: normalizeDigits(senderNumber || m.sender || ''),
        isOwnerTrigger: isAuthorizedOwner(Dinz, m, { allowSelfCmd: true }),
        chatJid: m.chat,
        msgKey: m.key || null,
        ts: Date.now()
    });
    if (ACTIVE_CMD_CONTEXT.size > 150) {
        const oldest = ACTIVE_CMD_CONTEXT.keys().next().value;
        ACTIVE_CMD_CONTEXT.delete(oldest);
    }
}

function isLikelyCodeErrorReply(text) {
    const str = String(text || '').trim();
    if (str.length < 8) return false;
    for (const ignoreRe of NON_BUG_PATTERNS) {
        if (ignoreRe.test(str)) return false;
    }
    for (const errRe of TECHNICAL_ERROR_PATTERNS) {
        if (errRe.test(str)) return true;
    }
    return false;
}

function checkAndMarkErrorCooldown(sigKey) {
    const now = Date.now();
    for (const [k, ts] of RECENT_ERROR_MAP.entries()) {
        if ((now - ts) > AUTO_FIX_COOLDOWN_MS) RECENT_ERROR_MAP.delete(k);
    }
    if (RECENT_ERROR_MAP.has(sigKey)) return false;
    RECENT_ERROR_MAP.set(sigKey, now);
    return true;
}

async function reportCommandError(Dinz, { command = '', args = [], body = '', pluginFile = '', errorMessage = '', errorStack = '', replyText = '', chatJid = '', isOwnerTrigger = false, msgKey = null, kind = 'exception' } = {}) {
    try {
        if (!Dinz || Dinz.isJadibot) return false;
        if (!isAutoFixEnabled()) return false;
        const cmdLower = String(command || '').toLowerCase();
        if (AGY_SELF_COMMANDS.has(cmdLower)) return false;

        const cleanErr = String(errorMessage || replyText || '').trim();
        if (!cleanErr) return false;

        const sigLine = cleanErr.split('\n')[0].slice(0, 100);
        const sigKey = `${cmdLower || 'runtime'}::${pluginFile || ''}::${sigLine}`;
        if (!checkAndMarkErrorCooldown(sigKey)) return false;

        startResultPoller(Dinz);

        // Jika owner sendiri yang menjalankan cmd di chat tsb -> balas di chat tsb; kalau user lain di grup -> lapor privat ke DM Owner!
        const notifyJid = (isOwnerTrigger && chatJid) ? chatJid : PRIMARY_OWNER_JID;
        const hb = await getBridgeHeartbeat();

        const enq = await enqueueJob({
            type: 'auto_fix',
            prompt: `AUTO-FIX ERROR BOT: Command .${cmdLower || 'unknown'} mengalami error (${kind}). Tolong periksa file plugin/service terkait, perbaiki akar masalahnya, tes node -c, lalu deploy ke panel.`,
            chatJid: notifyJid,
            replyToKey: isOwnerTrigger ? msgKey : null,
            ownerNumber: '628990936282',
            errorMeta: {
                kind,
                command: cmdLower,
                args: Array.isArray(args) ? args : [],
                body: String(body || '').slice(0, 500),
                pluginFile: pluginFile || '',
                errorMessage: cleanErr.slice(0, 1500),
                errorStack: String(errorStack || '').slice(0, 3000),
                replyText: String(replyText || '').slice(0, 1500),
                sourceChat: chatJid || ''
            }
        });

        if (enq.ok) {
            const snippet = cleanErr.replace(/\s+/g, ' ').slice(0, 180);
            const offlineNote = hb.online ? '' : '\n> ⚠️ _Bridge Termux sedang offline — masuk antrean otomatis._';
            await Dinz.sendMessage(notifyJid, {
                text:
                    `🛠️ *Antigravity Auto-Fix Terpicu*\n` +
                    `> ◦ *Command :* \`.${cmdLower || 'runtime'}\`\n` +
                    `${pluginFile ? `> ◦ *Plugin :* \`${pluginFile}\`\n` : ''}` +
                    `> ◦ *Error :* ${snippet}\n` +
                    `> ◦ *Status :* Sedang dianalisis & diperbaiki otomatis oleh Antigravity...${offlineNote}`
            }).catch(() => {});
        }
        return true;
    } catch (e) {
        console.warn('[AGY AutoFix Report Error]:', e?.message || e);
        return false;
    }
}

function inspectOutgoingErrorText(Dinz, targetJid, text) {
    try {
        if (!Dinz || Dinz.isJadibot || !targetJid || !text) return;
        if (!isAutoFixEnabled()) return;
        const ctx = ACTIVE_CMD_CONTEXT.get(targetJid);
        if (!ctx || (Date.now() - ctx.ts) > 35000) return;
        if (!isLikelyCodeErrorReply(text)) return;

        // Cegah loop jika pesan berasal dari notifikasi auto-fix itu sendiri
        if (String(text).includes('Antigravity Auto-Fix') || String(text).includes('Antigravity Bridge')) return;

        reportCommandError(Dinz, {
            kind: 'error_reply',
            command: ctx.command,
            args: ctx.args,
            body: ctx.body,
            pluginFile: ctx.pluginFile,
            replyText: String(text),
            errorMessage: String(text),
            chatJid: targetJid,
            isOwnerTrigger: ctx.isOwnerTrigger,
            msgKey: ctx.msgKey
        }).catch(() => {});
    } catch (_) {}
}

function reportRuntimeError(Dinz, err, sourceLabel = 'uncaughtException') {
    try {
        if (!Dinz || Dinz.isJadibot || !err) return;
        if (!isAutoFixEnabled()) return;
        const msg = String(err?.message || err || '');
        const stack = String(err?.stack || '');
        // Abaikan noise jaringan sementara / disconnect Baileys yang normal
        if (/Timed Out|Connection Closed|Stream Errored|rate-overlimit|Bad MAC|No matching sessions|ETIMEDOUT|EAI_AGAIN|socket hang up/i.test(msg)) {
            return;
        }
        // Hanya tangkap error yang stack-nya berasal dari kode src/ bot kita
        if (!stack.includes('/src/') && !stack.includes('\\src\\')) return;
        reportCommandError(Dinz, {
            kind: sourceLabel,
            command: sourceLabel,
            errorMessage: msg,
            errorStack: stack,
            chatJid: PRIMARY_OWNER_JID,
            isOwnerTrigger: false
        }).catch(() => {});
    } catch (_) {}
}

module.exports = {
    AGY_BRIDGE_SECRET,
    ALLOWED_OWNER_NUMBERS,
    PRIMARY_OWNER_JID,
    JOBS_COLLECTION,
    STATUS_COLLECTION,
    AGY_SELF_COMMANDS,
    isAuthorizedOwner,
    getAgySettings,
    updateAgySettings,
    isAutoChatEnabled,
    isAutoFixEnabled,
    getBridgeHeartbeat,
    enqueueJob,
    startResultPoller,
    submitOwnerPrompt,
    handleOwnerAutoChat,
    recordActiveCommandContext,
    reportCommandError,
    inspectOutgoingErrorText,
    reportRuntimeError,
    isLikelyCodeErrorReply
};
