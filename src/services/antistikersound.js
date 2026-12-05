/**
 * Anti Sticker Sound (.antistikersound / .ass)
 * - Simpan daftar hash (fileSha256) stiker / stiker sound yang di-blacklist per grup di data/antistikersound.json
 * - Saat anggota mengirim stiker yang ada di blacklist & bot adalah Admin grup -> otomatis hapus pesan stiker!
 */

const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(process.cwd(), 'data', 'antistikersound.json');
let cache = null;

function loadDb() {
    if (cache) return cache;
    try {
        if (fs.existsSync(DB_PATH)) {
            const parsed = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
            if (parsed && typeof parsed === 'object') {
                cache = { groups: parsed.groups && typeof parsed.groups === 'object' ? parsed.groups : {} };
                return cache;
            }
        }
    } catch (_) {}
    cache = { groups: {} };
    return cache;
}

function saveDb() {
    const db = loadDb();
    try {
        fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
        fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2), 'utf8');
    } catch (_) {}
}

function getGroupConfig(groupJid) {
    const db = loadDb();
    if (!db.groups[groupJid]) {
        db.groups[groupJid] = { enabled: false, blacklist: [] };
    }
    return db.groups[groupJid];
}

function toHashBase64(val) {
    if (!val) return '';
    if (typeof val === 'string') return val.trim();
    if (Buffer.isBuffer(val)) return val.toString('base64');
    if (val instanceof Uint8Array) return Buffer.from(val).toString('base64');
    if (Array.isArray(val)) return Buffer.from(val).toString('base64');
    if (typeof val === 'object' && Array.isArray(val.data)) return Buffer.from(val.data).toString('base64');
    return '';
}

function extractStickerHash(target) {
    if (!target || typeof target !== 'object') return '';
    const candidates = [
        target.msg,
        target.message?.stickerMessage,
        target.message?.audioStickerMessage,
        target.message?.ephemeralMessage?.message?.stickerMessage,
        target.message?.ephemeralMessage?.message?.audioStickerMessage,
        target.message?.viewOnceMessage?.message?.stickerMessage,
        target
    ].filter(Boolean);

    for (const obj of candidates) {
        const sha = toHashBase64(obj.fileSha256);
        if (sha) return sha;
    }
    for (const obj of candidates) {
        const encSha = toHashBase64(obj.fileEncSha256);
        if (encSha) return `enc:${encSha}`;
    }
    return '';
}

function isStickerLikeMessage(target) {
    if (!target) return false;
    const t = String(target.type || '').toLowerCase();
    const mime = String((target.msg || target)?.mimetype || '').toLowerCase();
    if (['stickermessage', 'audiostickermessage'].includes(t)) return true;
    if (mime.includes('webp')) return true;
    if (target.message?.stickerMessage || target.message?.audioStickerMessage) return true;
    return false;
}

function setEnabled(groupJid, enabled) {
    const cfg = getGroupConfig(groupJid);
    cfg.enabled = Boolean(enabled);
    saveDb();
    return cfg;
}

function addBlacklistSticker(groupJid, hash, { label = '', addedBy = '' } = {}) {
    const cfg = getGroupConfig(groupJid);
    const cleanHash = String(hash || '').trim();
    if (!cleanHash) throw new Error('Hash stiker tidak ditemukan.');
    const exists = cfg.blacklist.find((x) => x.hash === cleanHash);
    if (exists) return { added: false, item: exists, total: cfg.blacklist.length };

    const item = {
        hash: cleanHash,
        label: String(label || `Sticker Sound #${cfg.blacklist.length + 1}`).trim().slice(0, 50),
        addedBy: String(addedBy || '').split('@')[0],
        addedAt: Date.now()
    };
    cfg.blacklist.push(item);
    cfg.enabled = true; // otomatis aktif saat menambah stiker blacklist
    saveDb();
    return { added: true, item, total: cfg.blacklist.length };
}

function removeBlacklistSticker(groupJid, indexOrHash) {
    const cfg = getGroupConfig(groupJid);
    const raw = String(indexOrHash || '').trim();
    if (!raw) return { removed: false };

    let idx = -1;
    if (/^\d+$/.test(raw)) {
        const n = parseInt(raw, 10) - 1;
        if (n >= 0 && n < cfg.blacklist.length) idx = n;
    }
    if (idx === -1) {
        idx = cfg.blacklist.findIndex((x) => x.hash === raw || x.hash.startsWith(raw));
    }
    if (idx === -1) return { removed: false };

    const [removedItem] = cfg.blacklist.splice(idx, 1);
    saveDb();
    return { removed: true, item: removedItem, total: cfg.blacklist.length };
}

function clearBlacklist(groupJid) {
    const cfg = getGroupConfig(groupJid);
    const count = cfg.blacklist.length;
    cfg.blacklist = [];
    saveDb();
    return count;
}

async function isBotGroupAdmin(Dinz, groupJid) {
    try {
        const meta = typeof Dinz.safeGroupMetadata === 'function'
            ? await Dinz.safeGroupMetadata(groupJid)
            : await Dinz.groupMetadata(groupJid);
        const participants = Array.isArray(meta?.participants) ? meta.participants : [];
        const botPn = String(Dinz.user?.id || '').split(':')[0].split('@')[0].replace(/[^0-9]/g, '');
        const botLid = String(Dinz.user?.lid || '').split(':')[0].split('@')[0].replace(/[^0-9]/g, '');
        return participants.some((p) => {
            if (!p || !p.admin) return false;
            const pid = String(p.id || '').split(':')[0].split('@')[0].replace(/[^0-9]/g, '');
            const plid = String(p.lid || '').split(':')[0].split('@')[0].replace(/[^0-9]/g, '');
            return (botPn && (pid === botPn || plid === botPn)) || (botLid && (pid === botLid || plid === botLid));
        });
    } catch (_) {
        return false;
    }
}

async function handleIncomingStickerSound(Dinz, m) {
    try {
        if (!m || !m.chat || !String(m.chat).endsWith('@g.us') || m.fromMe || m.isBaileys) return false;
        if (!isStickerLikeMessage(m)) return false;

        const cfg = getGroupConfig(m.chat);
        if (!cfg.enabled || !cfg.blacklist.length) return false;

        const hash = extractStickerHash(m);
        if (!hash) return false;

        const hit = cfg.blacklist.find((x) => x.hash === hash);
        if (!hit) return false;

        const botAdmin = await isBotGroupAdmin(Dinz, m.chat);
        if (!botAdmin) return false;

        await Dinz.sendMessage(m.chat, { delete: m.key }).catch(() => {});
        return true;
    } catch (_) {
        return false;
    }
}

module.exports = {
    getGroupConfig,
    extractStickerHash,
    isStickerLikeMessage,
    setEnabled,
    addBlacklistSticker,
    removeBlacklistSticker,
    clearBlacklist,
    isBotGroupAdmin,
    handleIncomingStickerSound
};
