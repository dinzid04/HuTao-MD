function getLoadedPluginsSafe() {
    const pluginsMod = require('../core/plugins');
    return typeof pluginsMod.getLoadedPlugins === 'function' ? pluginsMod.getLoadedPlugins() : [];
}

const CATEGORY_LABELS = {
    ai: 'Menu AI',
    anime: 'Menu Anime',
    am: 'Menu Alight Motion',
    audio: 'Menu Audio Studio',
    broadcast: 'Menu Broadcast',
    call: 'Menu Call',
    channel: 'Menu Channel',
    clan: 'Menu Clan',
    cloner: 'Menu Cloner',
    cpanel: 'Menu Cpanel',
    digiflazz: 'Menu Toko PPOB',
    setupppob: 'Menu Setup PPOB & Nokos',
    digiflazzowner: 'Menu Setup PPOB & Nokos',
    nokos: 'Menu Nokos OTP',
    gachanokos: 'Menu Gacha Nokos',
    nokosowner: 'Menu Setup PPOB & Nokos',
    update: 'Menu Update Baru',
    downloader: 'Menu Download',
    ephoto: 'Menu Ephoto',
    extras: 'Menu Extras',
    fun: 'Menu Fun',
    game: 'Menu Game',
    group: 'Menu Group',
    inspector: 'Menu Inspector',
    islami: 'Menu Islami',
    jadibot: 'Menu Jadibot',
    maker: 'Menu Maker',
    menu: 'Menu Menu',
    obfuscator: 'Menu Obfuscator',
    owner: 'Menu Owner',
    ppob: 'Menu Wiboostore',
    primbon: 'Menu Primbon',
    richgame: 'Menu Richgame',
    roleplay: 'Menu Roleplay',
    rpg: 'Menu RPG',
    search: 'Menu Search',
    setup: 'Menu Setup',
    stalk: 'Menu Stalk',
    sticker: 'Menu Stiker',
    store: 'Menu Store',
    tools: 'Menu Tools',
    vercel: 'Menu Vercel',
};

const CATEGORY_ORDER = [
    'ai', 'anime', 'am', 'audio', 'broadcast', 'call', 'channel', 'clan', 'cloner',
    'cpanel', 'digiflazz', 'nokos', 'gachanokos', 'setupppob', 'update', 'downloader', 'ephoto', 'extras', 'fun', 'game', 'group', 'inspector',
    'islami', 'jadibot', 'maker', 'menu', 'obfuscator', 'owner', 'ppob', 'primbon', 'richgame',
    'roleplay', 'rpg', 'search', 'setup', 'stalk', 'sticker', 'store', 'tools', 'vercel'
];

function sortCommandsStaircase(list) {
    return [...new Set(list.map((s) => String(s || '').trim()).filter(Boolean))].sort((a, b) => {
        const lenDiff = [...a].length - [...b].length;
        if (lenDiff !== 0) return lenDiff;
        return a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });
    });
}

function buildMenuBlock(title, items) {
    const sorted = sortCommandsStaircase(items);
    return `\`⌜ ${title} ⌟\`\n${sorted.map((item) => `> ◦ ${item}`).join('\n')}`;
}

function getRoleBadge(plugin) {
    if (plugin.isOwner) return ' 🅞';
    if (plugin.isPremium) return ' 🅟';
    if (plugin.isAdmin) return ' 🅐';
    return '';
}

function getPluginRoleBadge(entry) {
    if (entry?.isOwner) return ' 🅞';
    if (entry?.isPremium) return ' 🅟';
    if (entry?.isAdmin) return ' 🅐';
    if (!entry?.filePath || !/\.(js|cjs)$/i.test(entry.filePath)) return '';
    try {
        const plugin = require(entry.filePath);
        if (plugin?.isOwner) return ' 🅞';
        if (plugin?.isPremium) return ' 🅟';
        if (plugin?.isAdmin) return ' 🅐';
    } catch (_) {}
    return '';
}

function generateAllMenus() {
    const plugins = getLoadedPluginsSafe();
    const categoryMap = new Map();

    for (const entry of plugins) {
        let mod = null;
        try {
            if (entry.filePath && /\.(js|cjs)$/i.test(entry.filePath)) {
                mod = require(entry.filePath);
            }
        } catch (_) {}
        const declaredCat = String(mod?.category || entry.category || '').toLowerCase();
        const folderCat = String(entry.folder || '').toLowerCase();
        let cat = folderCat || declaredCat || 'tools';
        if (['gachanokos', 'setupppob'].includes(declaredCat)) {
            cat = declaredCat;
        } else if (folderCat === 'digiflazzowner' || folderCat === 'nokosowner') {
            cat = 'setupppob';
        }
        if (!categoryMap.has(cat)) categoryMap.set(cat, []);
        const badge = getPluginRoleBadge(entry);
        const listToDisplay =
            (Array.isArray(mod?.menuCommands) && mod.menuCommands.length && mod.menuCommands) ||
            (Array.isArray(entry.menuCommands) && entry.menuCommands.length && entry.menuCommands) ||
            entry.commands;
        for (const cmd of listToDisplay) {
            const hasBadge = /[🅐🅞🅟]/.test(String(cmd));
            categoryMap.get(cat).push(hasBadge ? String(cmd) : `${cmd}${badge}`);
        }
    }

    const updateCmds = [
        'splay', 'tiktoksticker', 'ttstiker', 'virustotal', 'vt', 'autoanya 🅐',
        'label 🅞', 'createadmin 🅞', 'cadp 🅞', 'setallmenu 🅞', 'setquoted 🅞', 'setmenu 🅞',
        'wrapped', 'lirikcard', 'lirikvid', 'lirikcode', 'bioskop', 'ass 🅐',
        'rvo', 'toko', 'todo', 'nokos', 'pulsa', 'autoai', 'saudio',
        'ewallet', 'settema', 'tokenpln', 'pomodoro', 'belinokos',
        'mediadown', 'paketdata', 'topupgame', 'gachanokos', 'statzelapi',
        'buatvps 🅞', 'listvps 🅞', 'gantifile 🅞', 'paneltoko 🅞',
        'panelnokos 🅞', 'kelolaproduk 🅞', 'paymentgateway 🅞'
    ];
    categoryMap.set('update', updateCmds);

    const menus = {};
    for (const cat of CATEGORY_ORDER) {
        if (categoryMap.has(cat)) {
            const label = CATEGORY_LABELS[cat] || `Menu ${cat.charAt(0).toUpperCase() + cat.slice(1)}`;
            const block = buildMenuBlock(label, categoryMap.get(cat));
            menus[`menu${cat.charAt(0).toUpperCase() + cat.slice(1)}`] = block;
            menus[`menu${cat.toLowerCase()}`] = block;
        }
    }
    if (menus.menusetupppob) {
        menus.menudigiflazzowner = menus.menusetupppob;
        menus.menunokosowner = menus.menusetupppob;
    }
    if (menus.menustore && !menus.menulist) menus.menulist = menus.menustore;
    if (menus.menuextras && !menus.menuextra) menus.menuextra = menus.menuextras;
    if (menus.menudownloader && !menus.menudownload) menus.menudownload = menus.menudownloader;
    if (menus.menuobfuscator && !menus.menuenc) menus.menuenc = menus.menuobfuscator;
    if (menus.menurichgame && !menus.menurich) menus.menurich = menus.menurichgame;
    if (menus.menubroadcast && !menus.menujpm) menus.menujpm = menus.menubroadcast;

    const allMenuBlocks = [];
    for (const cat of CATEGORY_ORDER) {
        const key = `menu${cat.charAt(0).toUpperCase() + cat.slice(1)}`;
        if (menus[key]) allMenuBlocks.push(menus[key]);
    }

    const mainMenuItems = [
        'allmenu',
        ...CATEGORY_ORDER.map(cat => `menu ${cat}`),
        'menu jadibot', 'menu premium', 'menu cloner'
    ].filter(item => {
        if (item === 'allmenu') return true;
        const cat = item.replace('menu ', '');
        return categoryMap.has(cat) || ['jadibot', 'premium', 'cloner'].includes(cat);
    });

    menus.mainmenu = buildMenuBlock('Daftar Menu', mainMenuItems);
    menus.allmenu = allMenuBlocks.join('\n\n');

    return menus;
}

function generateCategoryMenu(category) {
    const plugins = getLoadedPluginsSafe();
    const commands = [];
    for (const entry of plugins) {
        if ((entry.folder || entry.category) === category) {
            for (const cmd of entry.commands) {
                commands.push(`${cmd}${getPluginRoleBadge(entry)}`);
            }
        }
    }
    const label = CATEGORY_LABELS[category] || `Menu ${category.charAt(0).toUpperCase() + category.slice(1)}`;
    return buildMenuBlock(label, commands);
}

module.exports = {
    generateAllMenus,
    generateCategoryMenu,
    CATEGORY_LABELS,
    CATEGORY_ORDER,
    sortCommandsStaircase,
    buildMenuBlock
};