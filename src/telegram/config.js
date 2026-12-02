/**
 * Konfigurasi & Filter Fitur Kompatibel Telegram vs WhatsApp-Only
 * Fitur yang khusus WhatsApp (grup WA, saluran WA, jadibot WA, call WA, RVO WA, SW WA, dll)
 * otomatis disembunyikan & diblokir di Telegram agar bot Telegram 100% bersih dan bebas error.
 */

const TG_ALLOWED_CATEGORIES = [
    'ai',
    'anime',
    'audio',
    'digiflazz',
    'downloader',
    'ephoto',
    'extras',
    'fun',
    'game',
    'islami',
    'maker',
    'obfuscator',
    'ppob',
    'primbon',
    'roleplay',
    'rpg',
    'search',
    'stalk',
    'sticker',
    'store',
    'tools',
    'vercel'
];

const TG_CATEGORY_META = {
    ai: { title: 'Menu AI', emoji: '🤖' },
    anime: { title: 'Menu Anime', emoji: '🍥' },
    audio: { title: 'Menu Audio Studio', emoji: '🎧' },
    digiflazz: { title: 'Menu Digiflazz', emoji: '⚡' },
    downloader: { title: 'Menu Download', emoji: '📥' },
    ephoto: { title: 'Menu Ephoto360', emoji: '✨' },
    extras: { title: 'Menu Extra', emoji: '🌟' },
    fun: { title: 'Menu Fun', emoji: '🎲' },
    game: { title: 'Menu Game', emoji: '🎯' },
    islami: { title: 'Menu Islami', emoji: '🕌' },
    maker: { title: 'Menu Maker', emoji: '🎨' },
    obfuscator: { title: 'Menu Enc', emoji: '🔐' },
    ppob: { title: 'Menu Wiboostore', emoji: '🛒' },
    primbon: { title: 'Menu Primbon', emoji: '🔮' },
    roleplay: { title: 'Menu Roleplay', emoji: '🎭' },
    rpg: { title: 'Menu RPG', emoji: '🗡️' },
    search: { title: 'Menu Search', emoji: '🔍' },
    stalk: { title: 'Menu Stalk', emoji: '🕵️' },
    sticker: { title: 'Menu Stiker', emoji: '🖼️' },
    store: { title: 'Menu Store', emoji: '🏪' },
    tools: { title: 'Menu Tools', emoji: '🛠️' },
    vercel: { title: 'Menu Vercel', emoji: '▲' }
};

// Kategori khusus WhatsApp yang TIDAK ditampilkan di Telegram
const WA_ONLY_CATEGORIES = new Set([
    'broadcast',
    'call',
    'channel',
    'clan',
    'cloner',
    'cpanel',
    'group',
    'inspector',
    'jadibot',
    'menu',
    'owner',
    'richgame',
    'setup'
]);

// Command tertentu di dalam kategori umum yang khusus fitur WA (tidak relevan di Telegram)
const WA_ONLY_COMMANDS = new Set([
    // ViewOnce / Spoiler / Status WA
    'rvo', 'rvo2', 'vv', 'vo', 'readviewonce', 'readvo', 'buka', 'reveal',
    'viewonce', 'vov2', 'vov2ext', 'votext', 'spoiler', 'getsw', 'listsw', 'readsw', 'swgc',
    // Sticker Audio / WA-specific media
    'saudio', 'stickeraudio', 'stikeraudio', 'sa', 'getsaudio', 'ambilsound', 'soundstiker', 'stikertoaudio', 'stikertomp3', 'toptv',
    // WA Stalk / LID / Profile WA / ClearChat WA / Session WA
    'wastalk', 'cekwa', 'cekbio', 'getpp', 'lid', 'jid', 'ceklid', 'listlid', 'inspect',
    'clearchat', 'clearc', 'hapuschat',
    'jadibot', 'savesessionjadibot', 'repairjadibot', 'backupsesi', 'restoresesi', 'syncsesi',
    'antidelete', 'anticall', 'autoread', 'autoreactsw', 'customreact',
    // Rich HTML WA-only
    'splay', 'splayer', 'spotifyplayer', 'spotifyplay',
    // Group store list WA-only
    'addlist', 'dellist', 'setlist', 'clearlist', 'resetlist', 'updatelist', 'list', 'proses', 'done', 'batal', 'rekap'
]);

function getTelegramConfig() {
    const cfg = global.telegram || {};
    const token = String(cfg.token || '').trim();
    const enabled = cfg.enabled !== false && Boolean(token);
    const ownerIds = Array.isArray(cfg.ownerIds)
        ? cfg.ownerIds.map((x) => Number(x)).filter((n) => Number.isFinite(n))
        : [];
    return { enabled, token, ownerIds };
}

function isTelegramOwner(userId) {
    const { ownerIds } = getTelegramConfig();
    return ownerIds.includes(Number(userId));
}

function isCommandAllowedOnTelegram(cmd, category = '') {
    const c = String(cmd || '').toLowerCase().trim();
    const cat = String(category || '').toLowerCase().trim();
    if (!c) return false;
    if (WA_ONLY_COMMANDS.has(c)) return false;
    if (cat && WA_ONLY_CATEGORIES.has(cat)) return false;
    return true;
}

module.exports = {
    TG_ALLOWED_CATEGORIES,
    TG_CATEGORY_META,
    WA_ONLY_CATEGORIES,
    WA_ONLY_COMMANDS,
    getTelegramConfig,
    isTelegramOwner,
    isCommandAllowedOnTelegram
};
