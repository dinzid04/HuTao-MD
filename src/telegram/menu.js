/**
 * HuTao - MD Telegram Rich Menu Renderer
 * Tampilan clean, rapi, modern dengan Inline Keyboard Grid, Paginasi Kategori,
 * Contoh Pemakaian, & Klik Langsung Command (/command)!
 */

const fs = require('fs');
const path = require('path');
const moment = require('moment-timezone');
const { getLoadedPlugins } = require('../core/plugins');
const { escHtml } = require('./api');
const {
    TG_ALLOWED_CATEGORIES,
    TG_CATEGORY_META,
    isCommandAllowedOnTelegram,
    isTelegramOwner
} = require('./config');

const CATEGORY_EXAMPLES = {
    ai: '/ai jelaskan cara kerja nodejs',
    digiflazz: '/dg  •  /dgcari ml 86  •  /dgtest',
    downloader: '/tiktok <link_video>  •  /amplay <judul>',
    maker: '/windah halo dunia  •  /balogo HuTao & MD',
    ppob: '/wb  •  /wbsaldo  •  /wbriwayat',
    search: '/play <judul lagu>  •  /pinterest <query>',
    tools: '/hdvid 1080p (reply video)  •  /tourl (reply foto)',
    stalk: '/igstalk <user>  •  /tiktokstalk <user>',
    anime: '/anilist naruto  •  /topanime',
    audio: '/bassboost (reply audio)  •  /nightcore',
    sticker: '/brat halo dunia  •  /brat2s halo',
    fun: '/cekkhodam <nama>  •  /faktaunik',
    islami: '/jadwalsholat jakarta  •  /quran 1',
    primbon: '/zodiak aries  •  /artimimpi ular',
    rpg: '/profile  •  /daily  •  /mining',
    ephoto: '/glitchtext HuTao  •  /luxurygold DinzID',
    obfuscator: '/encmini <kode js>',
    extras: '/cuaca jakarta  •  /tempmail',
    game: '/tebakkata  •  /caklontong',
    roleplay: '/hug  •  /pat',
    store: '/viuprem',
    vercel: '/vlist'
};

function formatUptime(seconds) {
    const s = Math.max(0, Math.floor(Number(seconds) || 0));
    const d = Math.floor(s / 86400);
    const h = Math.floor((s % 86400) / 3600);
    const m = Math.floor((s % 3600) / 60);
    const parts = [];
    if (d > 0) parts.push(`${d}h`);
    if (h > 0 || d > 0) parts.push(`${h}j`);
    parts.push(`${m}m`);
    return parts.join(' ');
}

function getGreetingWib() {
    const hr = moment().tz(global.timezone || 'Asia/Jakarta').hour();
    if (hr >= 4 && hr < 11) return 'Selamat Pagi 🌅';
    if (hr >= 11 && hr < 15) return 'Selamat Siang ☀️';
    if (hr >= 15 && hr < 18) return 'Selamat Sore 🌇';
    return 'Selamat Malam 🌙';
}

function resolveMenuPhoto() {
    const mediaDir = path.join(process.cwd(), 'assets', 'media');
    for (const f of ['menu.jpg', 'menu.png', 'menu.jpeg']) {
        const p = path.join(mediaDir, f);
        if (fs.existsSync(p)) return p;
    }
    return global.image?.menu || '';
}

function collectTelegramMenus(customTgPlugins = []) {
    const plugins = getLoadedPlugins();
    const catMap = new Map();

    for (const entry of plugins) {
        const cat = String(entry.folder || entry.category || '').toLowerCase();
        if (!TG_ALLOWED_CATEGORIES.includes(cat)) continue;

        let mod = null;
        try { mod = require(entry.filePath); } catch (_) {}
        const displayList = Array.isArray(mod?.menuCommands) && mod.menuCommands.length
            ? mod.menuCommands
            : [entry.commands[0]].filter(Boolean); // Tampilkan 1 command utama per plugin agar menu bersih & tidak penuh duplikat alias!

        for (const rawCmd of displayList) {
            const cleanCmd = String(rawCmd || '').replace(/[🅐🅞🅟]/g, '').trim().toLowerCase();
            if (!isCommandAllowedOnTelegram(cleanCmd, cat)) continue;
            if (!catMap.has(cat)) catMap.set(cat, new Set());
            catMap.get(cat).add(cleanCmd);
        }
    }

    for (const tgPlug of customTgPlugins || []) {
        const cat = String(tgPlug.category || 'tools').toLowerCase();
        if (!catMap.has(cat)) catMap.set(cat, new Set());
        const list = Array.isArray(tgPlug.menuCommands) && tgPlug.menuCommands.length
            ? tgPlug.menuCommands
            : (tgPlug.commands || []);
        for (const cmd of list) {
            const cleanCmd = String(cmd || '').replace(/[🅐🅞🅟]/g, '').trim().toLowerCase();
            if (cleanCmd) catMap.get(cat).add(cleanCmd);
        }
    }

    const result = {};
    let totalCommands = 0;
    for (const cat of TG_ALLOWED_CATEGORIES) {
        if (!catMap.has(cat)) continue;
        const sorted = [...catMap.get(cat)].sort((a, b) => a.length - b.length || a.localeCompare(b));
        if (!sorted.length) continue;
        result[cat] = sorted;
        totalCommands += sorted.length;
    }

    return { categories: result, totalCommands };
}

function buildMainDashboardCaption(from, categoriesMap, totalCommands) {
    const botname = escHtml(global.botname || 'HuTao - MD');
    const ownerName = escHtml(global.namaOwner || 'DinzID');
    const versi = escHtml(global.versi || '1.6.3');
    const name = escHtml([from?.first_name, from?.last_name].filter(Boolean).join(' ') || from?.username || 'User');
    const isOwner = isTelegramOwner(from?.id);
    const uptime = formatUptime(process.uptime());
    const memMb = Math.round(process.memoryUsage().rss / 1024 / 1024);
    const waktu = moment().tz(global.timezone || 'Asia/Jakarta').format('HH:mm [WIB]');
    const catCount = Object.keys(categoriesMap).length;

    return (
        `✨ <b>${getGreetingWib()}, ${name}!</b>\n` +
        `Selamat datang di <b>${botname}</b> — <i>Telegram Unified Edition</i>\n\n` +
        `<b>⚡ STATUS SISTEM</b>\n` +
        `<blockquote>` +
        `🤖 Bot      : <b>${botname}</b> <code>v${versi}</code>\n` +
        `👑 Creator  : <b>${ownerName}</b>\n` +
        `📦 Fitur    : <b>${totalCommands}</b> fitur (${catCount} kategori)\n` +
        `⏱️ Active   : <code>${uptime}</code>  •  💾 <code>${memMb} MB</code>\n` +
        `🕒 Waktu    : <code>${waktu}</code>` +
        `</blockquote>\n\n` +
        `<b>👤 AKUN KAMU</b>\n` +
        `<blockquote>` +
        `🪪 User ID  : <code>${from?.id || '-'}</code>\n` +
        `🎖️ Role     : <b>${isOwner ? '👑 Owner (Unlimited)' : '⭐ Member'}</b>` +
        `</blockquote>\n\n` +
        `<i>Tap tombol kategori di bawah untuk membuka fitur, atau ketik <code>/command</code> langsung!</i>`
    );
}

function buildMainDashboardKeyboard(categoriesMap) {
    const has = (k) => Array.isArray(categoriesMap[k]) && categoriesMap[k].length > 0;
    const btn = (k, shortLabel) => {
        const meta = TG_CATEGORY_META[k] || { emoji: '▪', title: k };
        const count = categoriesMap[k]?.length || 0;
        return {
            text: `${meta.emoji} ${shortLabel} (${count})`,
            callback_data: `tgmenu:cat:${k}:1`
        };
    };

    const rows = [];

    // Baris Unggulan (2 kolom besar)
    const row1 = [];
    if (has('ai')) row1.push(btn('ai', 'AI Studio'));
    if (has('downloader')) row1.push(btn('downloader', 'Download'));
    if (row1.length) rows.push(row1);

    const row2 = [];
    if (has('maker')) row2.push(btn('maker', 'Maker'));
    if (has('digiflazz')) row2.push(btn('digiflazz', 'Digiflazz'));
    if (row2.length) rows.push(row2);

    const row2b = [];
    if (has('ppob')) row2b.push(btn('ppob', 'Wiboostore'));
    if (has('tools')) row2b.push(btn('tools', 'Tools'));
    if (row2b.length) rows.push(row2b);

    // Baris Kategori Populer (3 kolom compact & simetris)
    const gridOrder = [
        ['search', 'Search'], ['stalk', 'Stalk'], ['anime', 'Anime'],
        ['audio', 'Audio'], ['sticker', 'Stiker'], ['fun', 'Fun'],
        ['islami', 'Islami'], ['primbon', 'Primbon'], ['rpg', 'RPG'],
        ['ephoto', 'Ephoto'], ['game', 'Game'], ['extras', 'Extra'],
        ['obfuscator', 'Enc JS'], ['store', 'Store'], ['vercel', 'Vercel']
    ].filter(([k]) => has(k));

    for (let i = 0; i < gridOrder.length; i += 3) {
        rows.push(
            gridOrder.slice(i, i + 3).map(([k, label]) => {
                const meta = TG_CATEGORY_META[k] || { emoji: '▪' };
                return { text: `${meta.emoji} ${label}`, callback_data: `tgmenu:cat:${k}:1` };
            })
        );
    }

    // Baris Aksi Cepat
    rows.push([
        { text: '📚 Semua Kategori', callback_data: 'tgmenu:all:1' },
        { text: '🛒 Buka Wiboostore', callback_data: 'tgcmd:wb' }
    ]);
    rows.push([
        { text: '🏓 Ping Server', callback_data: 'tgcmd:tgping' },
        { text: '🪪 Info Akun', callback_data: 'tgcmd:tginfo' }
    ]);

    return { inline_keyboard: rows };
}

function buildCategoryCard(cat, cmdList, page = 1) {
    const meta = TG_CATEGORY_META[cat] || { title: `Menu ${cat}`, emoji: '📂' };
    const cleanTitle = meta.title.replace(/^Menu\s+/i, '').toUpperCase();
    const list = Array.isArray(cmdList) ? cmdList : [];

    const perPage = 24;
    const totalPages = Math.max(1, Math.ceil(list.length / perPage));
    const curPage = Math.min(Math.max(1, Number(page) || 1), totalPages);
    const slice = list.slice((curPage - 1) * perPage, curPage * perPage);

    // Tata rapi 2 kolom per baris agar pendek, enak dibaca, & tiap /command bisa langsung diklik!
    const formattedLines = [];
    for (let i = 0; i < slice.length; i += 2) {
        const left = `/${escHtml(slice[i])}`;
        const right = slice[i + 1] ? `   •   /${escHtml(slice[i + 1])}` : '';
        formattedLines.push(`◦ ${left}${right}`);
    }

    const exampleHint = CATEGORY_EXAMPLES[cat] || `/${slice[0] || 'menu'}`;

    const text =
        `${meta.emoji} <b>MENU ${escHtml(cleanTitle)}</b>  •  <code>${list.length} fitur</code>` +
        `${totalPages > 1 ? `  <i>(Hal ${curPage}/${totalPages})</i>` : ''}\n\n` +
        `<blockquote>${formattedLines.join('\n') || '◦ (Belum ada fitur)'}</blockquote>\n\n` +
        `💡 <b>Contoh pakai:</b> <code>${escHtml(exampleHint)}</code>\n` +
        `<i>Tap command mana saja di atas atau kirim dengan awalan <code>/</code> / <code>.</code></i>`;

    const kb = [];
    if (totalPages > 1) {
        const nav = [];
        if (curPage > 1) nav.push({ text: '⬅️ Sebelumnya', callback_data: `tgmenu:cat:${cat}:${curPage - 1}` });
        nav.push({ text: `📄 ${curPage}/${totalPages}`, callback_data: 'tgmenu:noop' });
        if (curPage < totalPages) nav.push({ text: 'Berikutnya ➡️', callback_data: `tgmenu:cat:${cat}:${curPage + 1}` });
        kb.push(nav);
    }

    if (cat === 'ppob') {
        kb.push([
            { text: '🛒 Katalog Wiboostore', callback_data: 'tgcmd:wb' },
            { text: '💰 Cek Saldo', callback_data: 'tgcmd:wbsaldo' }
        ]);
    }

    kb.push([
        { text: '🏠 Menu Utama', callback_data: 'tgmenu:main' },
        { text: '📚 Semua Kategori', callback_data: 'tgmenu:all:1' }
    ]);

    return { text, reply_markup: { inline_keyboard: kb } };
}

function buildAllMenuCard(categoriesMap, page = 1) {
    const entries = Object.entries(categoriesMap);
    const perPage = 4;
    const totalPages = Math.max(1, Math.ceil(entries.length / perPage));
    const curPage = Math.min(Math.max(1, Number(page) || 1), totalPages);
    const slice = entries.slice((curPage - 1) * perPage, curPage * perPage);

    const blocks = slice.map(([cat, list]) => {
        const meta = TG_CATEGORY_META[cat] || { title: cat, emoji: '▪' };
        const preview = list.slice(0, 18).map((c) => `/${escHtml(c)}`).join('  ');
        const more = list.length > 18 ? `\n<i>+${list.length - 18} fitur lagi...</i>` : '';
        return `<b>${meta.emoji} ${escHtml(meta.title)}</b> <code>(${list.length})</code>\n<blockquote>${preview}${more}</blockquote>`;
    });

    const text =
        `📚 <b>DAFTAR SEMUA FITUR</b>  <i>(Hal ${curPage}/${totalPages})</i>\n\n` +
        `${blocks.join('\n\n')}`;

    const kb = [];
    const nav = [];
    if (curPage > 1) nav.push({ text: '⬅️ Prev', callback_data: `tgmenu:all:${curPage - 1}` });
    nav.push({ text: `📄 ${curPage}/${totalPages}`, callback_data: 'tgmenu:noop' });
    if (curPage < totalPages) nav.push({ text: 'Next ➡️', callback_data: `tgmenu:all:${curPage + 1}` });
    kb.push(nav);
    kb.push([{ text: '🏠 Kembali ke Menu Utama', callback_data: 'tgmenu:main' }]);

    return { text, reply_markup: { inline_keyboard: kb } };
}

async function sendMainMenu(api, chatId, from, customTgPlugins = []) {
    const { categories, totalCommands } = collectTelegramMenus(customTgPlugins);
    const caption = buildMainDashboardCaption(from, categories, totalCommands);
    const reply_markup = buildMainDashboardKeyboard(categories);
    const photo = resolveMenuPhoto();

    if (photo) {
        try {
            return await api.sendPhoto(chatId, photo, caption, { parse_mode: 'HTML', reply_markup });
        } catch (_) {}
    }
    return api.sendMessage(chatId, caption, { parse_mode: 'HTML', reply_markup });
}

async function handleMenuCallback(api, cbQuery, customTgPlugins = []) {
    const data = String(cbQuery.data || '');
    const chatId = cbQuery.message?.chat?.id;
    const messageId = cbQuery.message?.message_id;
    const isPhotoMsg = Boolean(cbQuery.message?.photo);
    const { categories, totalCommands } = collectTelegramMenus(customTgPlugins);

    await api.answerCallbackQuery(cbQuery.id);
    if (!chatId || !messageId || data === 'tgmenu:noop') return;

    if (data === 'tgmenu:main') {
        const caption = buildMainDashboardCaption(cbQuery.from, categories, totalCommands);
        const reply_markup = buildMainDashboardKeyboard(categories);
        if (isPhotoMsg) {
            await api.editMessageCaption(chatId, messageId, caption, { parse_mode: 'HTML', reply_markup }).catch(() =>
                sendMainMenu(api, chatId, cbQuery.from, customTgPlugins)
            );
        } else {
            await api.deleteMessage(chatId, messageId).catch(() => {});
            await sendMainMenu(api, chatId, cbQuery.from, customTgPlugins);
        }
        return;
    }

    if (data.startsWith('tgmenu:cat:')) {
        const parts = data.split(':');
        const cat = parts[2] || 'ai';
        const page = parseInt(parts[3], 10) || 1;
        const { text, reply_markup } = buildCategoryCard(cat, categories[cat] || [], page);
        if (isPhotoMsg) {
            await api.sendMessage(chatId, text, { parse_mode: 'HTML', reply_markup });
        } else {
            await api.editMessageText(chatId, messageId, text, { parse_mode: 'HTML', reply_markup }).catch(() =>
                api.sendMessage(chatId, text, { parse_mode: 'HTML', reply_markup })
            );
        }
        return;
    }

    if (data.startsWith('tgmenu:all:')) {
        const page = parseInt(data.split(':')[2], 10) || 1;
        const { text, reply_markup } = buildAllMenuCard(categories, page);
        if (isPhotoMsg) {
            await api.sendMessage(chatId, text, { parse_mode: 'HTML', reply_markup });
        } else {
            await api.editMessageText(chatId, messageId, text, { parse_mode: 'HTML', reply_markup }).catch(() =>
                api.sendMessage(chatId, text, { parse_mode: 'HTML', reply_markup })
            );
        }
    }
}

module.exports = {
    collectTelegramMenus,
    sendMainMenu,
    handleMenuCallback,
    buildCategoryCard,
    buildAllMenuCard
};
