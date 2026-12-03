/**
 * Sticker Reaction Pro (.sreact)
 * Mendukung:
 * - Sticker reaction manual + custom jumlah (.sreact [jumlah])
 * - Set stiker custom (.sreact set) & reset (.sreact reset)
 * - Auto Sticker Reaction ke banyak nomor target (.sreact add/del/list/clear)
 * - Custom jumlah react per pesan (.sreact jumlah <1-10>)
 * - Toggle auto-react ON/OFF (.sreact auto on/off)
 */

const fs = require('fs');
const path = require('path');
const { prepareWAMessageMedia } = require('@whiskeysockets/baileys');

const CONFIG_PATH = path.join(process.cwd(), 'data', 'sreact-auto.json');
const MAX_REACT_COUNT = 10;

const DEFAULT_LOTTIE_STICKER = {
    url: 'https://mmg.whatsapp.net/v/t62.15575-24/818766779_1129097639778153_6590267083545743956_n.enc?ccb=11-4&oh=01_Q5Aa5gHNe2HdbLE-cWkJXND2kbQ-dPCK_OUE8yMZftwYLe7BsQ&oe=6ADAC196&_nc_sid=5e03e0&mms3=true',
    fileSha256: 'Uoa2mnXeustnlPHuKU4SBDRzKn/Tfi7Yn8zDAbYCnos=',
    fileEncSha256: 'L2lSGKLAk7SXkVhBHuNwy2gyET1OhAcR8O7hTmFx0Ss=',
    mediaKey: 'rsI+FYArjYdzSdlGH4R6G5OUviYNZmBrFvoAitAlI7U=',
    mimetype: 'application/was',
    directPath: '/v/t62.15575-24/818766779_1129097639778153_6590267083545743956_n.enc?ccb=11-4&oh=01_Q5Aa5gHNe2HdbLE-cWkJXND2kbQ-dPCK_OUE8yMZftwYLe7BsQ&oe=6ADAC196&_nc_sid=5e03e0',
    isLottie: true
};

let autoCfgCache = null;

function loadAutoConfig() {
    if (autoCfgCache) return autoCfgCache;
    const base = {
        enabled: false,
        count: 1,
        targets: [], // array of normalized phone digits (e.g. "6281234567890")
        sticker: null
    };
    try {
        if (fs.existsSync(CONFIG_PATH)) {
            const parsed = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
            autoCfgCache = {
                enabled: Boolean(parsed?.enabled),
                count: Math.max(1, Math.min(MAX_REACT_COUNT, Number(parsed?.count) || 1)),
                targets: Array.isArray(parsed?.targets) ? [...new Set(parsed.targets.map(normalizeDigits).filter(Boolean))] : [],
                sticker: parsed?.sticker && (parsed.sticker.url || parsed.sticker.directPath) ? parsed.sticker : null
            };
            return autoCfgCache;
        }
    } catch (_) {}
    autoCfgCache = base;
    return autoCfgCache;
}

function saveAutoConfig() {
    const cfg = loadAutoConfig();
    try {
        fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
        fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), 'utf8');
    } catch (_) {}
}

function normalizeDigits(input) {
    let raw = String(input || '').trim();
    if (!raw) return '';
    // Jika format JID/LID, ambil bagian sebelum @ dan :
    raw = raw.split('@')[0].split(':')[0];
    let digits = raw.replace(/[^0-9]/g, '');
    if (!digits || digits.length < 7) return '';
    // Resolve LID ke nomor PN jika ada di global.lidMap
    if (global.lidMap && global.lidMap[digits]) {
        digits = String(global.lidMap[digits]).replace(/[^0-9]/g, '');
    }
    if (digits.startsWith('08')) digits = '62' + digits.slice(1);
    return digits;
}

function toBase64IfBuf(val) {
    if (!val) return undefined;
    if (Buffer.isBuffer(val) || val instanceof Uint8Array) return Buffer.from(val).toString('base64');
    if (typeof val === 'string') return val;
    if (typeof val === 'object' && Array.isArray(val.data)) return Buffer.from(val.data).toString('base64');
    return undefined;
}

function extractStickerPayload(rawMsg) {
    if (!rawMsg || typeof rawMsg !== 'object') return null;
    const s = rawMsg.stickerMessage || rawMsg;
    if (!s || (!s.url && !s.directPath)) return null;
    const out = {
        url: s.url,
        fileSha256: toBase64IfBuf(s.fileSha256),
        fileEncSha256: toBase64IfBuf(s.fileEncSha256),
        mediaKey: toBase64IfBuf(s.mediaKey),
        mimetype: s.mimetype || 'image/webp',
        directPath: s.directPath
    };
    if (s.isLottie) out.isLottie = true;
    if (s.isAnimated) out.isAnimated = true;
    return out;
}

function buildParentKey(m, useSelf = false) {
    if (!useSelf && m.quoted) {
        const qKey = m.quoted.key || {};
        const key = {
            remoteJid: qKey.remoteJid || m.chat,
            id: qKey.id || m.quoted.id,
            fromMe: Boolean(qKey.fromMe || m.quoted.fromMe)
        };
        if (m.isGroup) {
            const part = qKey.participant || m.quoted.sender;
            if (part) key.participant = part;
        }
        return key;
    }
    return m.key;
}

function getActiveSticker(Dinz, botCtx) {
    const cfg = loadAutoConfig();
    if (cfg.sticker && (cfg.sticker.url || cfg.sticker.directPath)) return cfg.sticker;
    try {
        const saved = botCtx?.getSection ? botCtx.getSection('sreact_custom', Dinz) : null;
        if (saved && (saved.url || saved.directPath)) return saved;
    } catch (_) {}
    return DEFAULT_LOTTIE_STICKER;
}

async function sendStickerReactions(Dinz, chatJid, parentMessageKey, stickerPayload, count = 1) {
    const times = Math.max(1, Math.min(MAX_REACT_COUNT, Number(count) || 1));
    for (let i = 0; i < times; i++) {
        await Dinz.relayMessage(
            chatJid,
            {
                messageContextInfo: {
                    messageAssociation: {
                        associationType: 11,
                        parentMessageKey
                    }
                },
                stickerMessage: stickerPayload
            },
            {}
        );
        if (times > 1 && i < times - 1) {
            await new Promise((r) => setTimeout(r, 320));
        }
    }
}

/**
 * Auto Sticker Reaction Hook: dipanggil pada setiap pesan masuk di command.js.
 * Jika auto-react aktif & pengirim ada di daftar nomor target -> langsung react otomatis!
 */
async function handleAutoStickerReact(Dinz, m, botCtx) {
    try {
        if (!m || !m.chat || m.isBaileys || m.fromMe) return false;
        const cfg = loadAutoConfig();
        if (!cfg.enabled || !cfg.targets.length) return false;

        const candidates = new Set();
        const addCand = (val) => {
            const d = normalizeDigits(val);
            if (d) candidates.add(d);
            const rawDigits = String(val || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
            if (rawDigits) candidates.add(rawDigits);
        };
        addCand(m.sender);
        addCand(m.key?.participant);
        addCand(m.key?.remoteJid);

        const matched = cfg.targets.some((t) => candidates.has(t));
        if (!matched) return false;

        const stickerPayload = getActiveSticker(Dinz, botCtx);
        const parentKey = buildParentKey(m, true);
        if (!parentKey?.id) return false;

        // Jalankan di background agar tidak memperlambat command lain
        sendStickerReactions(Dinz, m.chat, parentKey, stickerPayload, cfg.count).catch(() => {});
        return true;
    } catch (_) {
        return false;
    }
}

function collectNumbersFromArgsAndMsg(m, args) {
    const found = new Set();
    if (Array.isArray(m.mentionedJid)) {
        for (const j of m.mentionedJid) {
            const d = normalizeDigits(j);
            if (d) found.add(d);
        }
    }
    for (const a of args) {
        const parts = String(a || '').split(/[,;\s]+/).filter(Boolean);
        for (const p of parts) {
            const d = normalizeDigits(p);
            if (d) found.add(d);
        }
    }
    if (found.size === 0 && m.quoted?.sender) {
        const d = normalizeDigits(m.quoted.sender);
        if (d) found.add(d);
    }
    return [...found];
}

module.exports = {
    name: 'sreact',
    category: 'sticker',
    commands: ['sreact', 'stickerreact', 'reactsticker'],
    handleAutoStickerReact,

    async execute(ctx) {
        const { Dinz, m, args, quoted, mime, qmsg, isCreator, Reply, botCtx, checkLimit, addLimit, usedPrefix = '.' } = ctx;

        if (checkLimit(m.sender, isCreator)) return Reply(global.mess.limit);

        const sub = String(args[0] || '').toLowerCase();
        const cfg = loadAutoConfig();

        if (sub === 'help' || sub === 'info') {
            return Reply(
                `\`⌜ Sticker Reaction Custom & Auto ⌟\`\n\n` +
                `*Manual:*\n` +
                `> ◦ \`${usedPrefix}sreact [jumlah]\` *(reply pesan)* : kirim react stiker (1-10x)\n` +
                `> ◦ \`${usedPrefix}sreact default\` *(reply pesan)* : pakai stiker Lottie bawaan\n\n` +
                `*Pengaturan Owner (Auto Sticker React):*\n` +
                `> ◦ \`${usedPrefix}sreact set\` *(reply stiker)* : ganti stiker custom\n` +
                `> ◦ \`${usedPrefix}sreact reset\` : kembalikan ke stiker bawaan\n` +
                `> ◦ \`${usedPrefix}sreact jumlah <1-10>\` : atur jumlah react per pesan\n` +
                `> ◦ \`${usedPrefix}sreact auto on/off\` : nyalakan/matikan auto react\n` +
                `> ◦ \`${usedPrefix}sreact add <no1> [no2] ...\` *(atau tag/reply)* : tambah target nomor\n` +
                `> ◦ \`${usedPrefix}sreact del <no1> [no2] ...\` : hapus target nomor\n` +
                `> ◦ \`${usedPrefix}sreact list\` : cek status & daftar nomor target\n` +
                `> ◦ \`${usedPrefix}sreact clear\` : hapus semua target`
            );
        }

        if (sub === 'list' || sub === 'status') {
            const targetLines = cfg.targets.length
                ? cfg.targets.map((n, i) => `> ${i + 1}. \`${n}\``).join('\n')
                : '> (Belum ada nomor target)';
            const isCustom = Boolean(cfg.sticker || (botCtx.getSection('sreact_custom', Dinz)?.url));
            return Reply(
                `\`🎯 STATUS AUTO STICKER REACTION\`\n\n` +
                `> ◦ *Auto-React :* ${cfg.enabled ? '🟢 AKTIF' : '🔴 NONAKTIF'}\n` +
                `> ◦ *Jumlah React :* *${cfg.count}x* per pesan\n` +
                `> ◦ *Stiker :* ${isCustom ? '✨ Custom' : '🎬 Default Lottie'}\n` +
                `> ◦ *Total Target :* ${cfg.targets.length} nomor\n\n` +
                `*Daftar Nomor Target:*\n${targetLines}`
            );
        }

        if (sub === 'auto') {
            if (!isCreator) return Reply(global.mess.owner);
            const val = String(args[1] || '').toLowerCase();
            if (['on', 'aktif', '1'].includes(val)) {
                cfg.enabled = true;
                saveAutoConfig();
                return Reply(
                    `✅ *Auto Sticker Reaction AKTIF!*\n` +
                    `> ◦ Jumlah React: *${cfg.count}x*\n` +
                    `> ◦ Target Terdaftar: *${cfg.targets.length}* nomor\n` +
                    `${!cfg.targets.length ? `> 💡 Tambah nomor target: \`${usedPrefix}sreact add 628xxx 628yyy\`` : ''}`
                );
            }
            if (['off', 'mati', '0'].includes(val)) {
                cfg.enabled = false;
                saveAutoConfig();
                return Reply('✅ *Auto Sticker Reaction DIMATIKAN.*');
            }
            return Reply(`⚙️ Format: \`${usedPrefix}sreact auto on\` atau \`${usedPrefix}sreact auto off\``);
        }

        if (sub === 'jumlah' || sub === 'count' || sub === 'qty') {
            if (!isCreator) return Reply(global.mess.owner);
            const n = parseInt(args[1], 10);
            if (!Number.isFinite(n) || n < 1 || n > MAX_REACT_COUNT) {
                return Reply(`🔢 Masukkan angka antara *1* sampai *${MAX_REACT_COUNT}*.\n> Contoh: \`${usedPrefix}sreact jumlah 3\``);
            }
            cfg.count = n;
            saveAutoConfig();
            return Reply(`✅ Jumlah Sticker Reaction diatur ke *${n}x* per pesan!`);
        }

        if (sub === 'add' || sub === 'tambah') {
            if (!isCreator) return Reply(global.mess.owner);
            const nums = collectNumbersFromArgsAndMsg(m, args.slice(1));
            if (!nums.length) {
                return Reply(
                    `➕ *Tambah Nomor Target Auto-SReact*\n` +
                    `> Format: \`${usedPrefix}sreact add 628123456789 628987654321\`\n` +
                    `> Bisa juga dengan *tag @user* atau *reply pesan* target!`
                );
            }
            const set = new Set(cfg.targets);
            for (const n of nums) set.add(n);
            cfg.targets = [...set];
            // Otomatis aktifkan jika user baru saja menambahkan target
            cfg.enabled = true;
            saveAutoConfig();
            return Reply(
                `✅ *Berhasil Menambah ${nums.length} Target Auto-SReact!*\n` +
                `> ◦ Ditambahkan: ${nums.map((n) => `\`${n}\``).join(', ')}\n` +
                `> ◦ Total Target: *${cfg.targets.length}* nomor\n` +
                `> ◦ Status: 🟢 AKTIF (*${cfg.count}x* react)`
            );
        }

        if (sub === 'del' || sub === 'hapus' || sub === 'remove') {
            if (!isCreator) return Reply(global.mess.owner);
            const nums = collectNumbersFromArgsAndMsg(m, args.slice(1));
            if (!nums.length) {
                return Reply(`➖ Format: \`${usedPrefix}sreact del 628123456789\` (atau tag/reply target).`);
            }
            const rmSet = new Set(nums);
            const before = cfg.targets.length;
            cfg.targets = cfg.targets.filter((t) => !rmSet.has(t));
            saveAutoConfig();
            return Reply(`✅ *${before - cfg.targets.length}* nomor dihapus dari target Auto-SReact (sisa ${cfg.targets.length} nomor).`);
        }

        if (sub === 'clear') {
            if (!isCreator) return Reply(global.mess.owner);
            cfg.targets = [];
            saveAutoConfig();
            return Reply('🗑️ Semua daftar nomor target Auto-SReact dikosongkan.');
        }

        if (sub === 'reset') {
            if (!isCreator) return Reply(global.mess.owner);
            cfg.sticker = null;
            saveAutoConfig();
            botCtx.setSection('sreact_custom', {}, Dinz);
            return Reply('✅ Sticker reaction dikembalikan ke stiker Lottie bawaan.');
        }

        if (sub === 'set') {
            if (!isCreator) return Reply(global.mess.owner);
            const rawSticker = m.quoted?.msg?.stickerMessage || (m.quoted?.type === 'stickerMessage' ? m.quoted.msg : null) || quoted?.stickerMessage;
            let stickerPayload = extractStickerPayload(rawSticker);

            if (!stickerPayload && /webp|sticker/i.test(mime)) {
                try {
                    const buf = typeof qmsg?.download === 'function'
                        ? await qmsg.download()
                        : await Dinz.downloadMediaMessage(quoted || m);
                    if (buf && buf.length && typeof prepareWAMessageMedia === 'function' && Dinz.waUploadToServer) {
                        const uploaded = await prepareWAMessageMedia({ sticker: buf }, { upload: Dinz.waUploadToServer });
                        stickerPayload = extractStickerPayload(uploaded);
                    }
                } catch (_) {}
            }

            if (!stickerPayload) {
                return Reply(`❌ Reply sebuah *stiker* lalu ketik \`${usedPrefix}sreact set\` untuk menyimpannya sebagai sticker reaction.`);
            }

            cfg.sticker = stickerPayload;
            saveAutoConfig();
            botCtx.setSection('sreact_custom', stickerPayload, Dinz);
            return Reply('✅ Stiker custom untuk *Sticker Reaction* berhasil disimpan!');
        }

        // Mode manual: .sreact [jumlah] (reply pesan)
        let manualCount = cfg.count;
        if (/^\d+$/.test(sub)) {
            manualCount = Math.max(1, Math.min(MAX_REACT_COUNT, parseInt(sub, 10)));
        }

        let stickerPayload = DEFAULT_LOTTIE_STICKER;
        if (sub !== 'default') {
            if (sub === 'self' && m.quoted?.type === 'stickerMessage') {
                const selfSt = extractStickerPayload(m.quoted.msg);
                if (selfSt) stickerPayload = selfSt;
            } else {
                stickerPayload = getActiveSticker(Dinz, botCtx);
            }
        }

        const parentMessageKey = buildParentKey(m, false);
        if (!parentMessageKey || !parentMessageKey.id) {
            return Reply(`❌ Reply pesan yang ingin diberi sticker reaction lalu ketik \`${usedPrefix}sreact\` (atau \`${usedPrefix}sreact help\` untuk pengaturan auto-react).`);
        }

        try {
            await sendStickerReactions(Dinz, m.chat, parentMessageKey, stickerPayload, manualCount);
            addLimit(m.sender, isCreator);
        } catch (err) {
            console.error('[sreact error]:', err?.message || err);
            return Reply(`❌ Gagal mengirim sticker reaction: ${err?.message || err}`);
        }
        return true;
    }
};
