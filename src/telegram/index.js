/**
 * Entry Point Bot Telegram Unified (HuTao - MD)
 * - Berjalan paralel bersama WhatsApp saat bot start (jika global.telegram.enabled = true di settings.js)
 * - Mendaftarkan native Telegram Command Menu (/start, /menu, /wb, /ai, /play, dll) otomatis via setMyCommands
 * - Mendukung input interaktif (seperti alur checkout Wiboostore) & tombol Inline Keyboard
 */

const chalk = require('chalk');
const pluginsLoader = require('../core/plugins');
const { createTelegramApi, escHtml } = require('./api');
const { getTelegramConfig } = require('./config');
const { sendMainMenu, handleMenuCallback, collectTelegramMenus } = require('./menu');
const { loadTelegramCustomPlugins, dispatchTelegramCommand } = require('./adapter');

let running = false;
let pollLoopActive = false;
let pollOffset = 0;
let activeApi = null;
let botUsername = '';
let customPlugins = [];

function parseCommandInput(rawText, myUsername = '') {
    const clean = String(rawText || '').trim();
    if (!clean) return null;
    if (!/^[/.!#]/.test(clean)) return null;
    const prefix = clean[0];
    const withoutPrefix = clean.slice(1).trim();
    if (!withoutPrefix) return null;

    const firstSpace = withoutPrefix.search(/\s/);
    let rawCmd = firstSpace === -1 ? withoutPrefix : withoutPrefix.slice(0, firstSpace);
    const restText = firstSpace === -1 ? '' : withoutPrefix.slice(firstSpace + 1).trim();

    if (rawCmd.includes('@')) {
        const [c, targetBot] = rawCmd.split('@');
        if (myUsername && targetBot && targetBot.toLowerCase() !== myUsername.toLowerCase()) {
            return null;
        }
        rawCmd = c;
    }

    const command = rawCmd.toLowerCase().trim();
    const args = restText ? restText.split(/\s+/) : [];
    return { prefix, command, args, text: restText };
}

async function handleUpdate(api, update) {
    try {
        // 1. Callback Query dari Inline Button
        if (update.callback_query) {
            const cb = update.callback_query;
            const data = String(cb.data || '');

            if (data.startsWith('tgmenu:')) {
                await handleMenuCallback(api, cb, customPlugins);
                return;
            }

            if (data.startsWith('tgcmd:')) {
                await api.answerCallbackQuery(cb.id);
                const rawCmd = data.slice('tgcmd:'.length).trim();
                const parsed = parseCommandInput(`/${rawCmd}`, botUsername);
                if (!parsed || !cb.message) return;
                const syntheticMsg = {
                    ...cb.message,
                    from: cb.from,
                    text: `/${rawCmd}`
                };
                await dispatchTelegramCommand({
                    api,
                    message: syntheticMsg,
                    command: parsed.command,
                    args: parsed.args,
                    text: parsed.text,
                    usedPrefix: '/',
                    customTgPlugins: customPlugins
                });
                return;
            }
            return;
        }

        // 2. Pesan teks / media
        const msg = update.message;
        if (!msg) return;
        const body = msg.text || msg.caption || '';
        const parsed = parseCommandInput(body, botUsername);

        if (!parsed) return;

        if (['start', 'menu', 'help', 'listmenu'].includes(parsed.command)) {
            await sendMainMenu(api, msg.chat.id, msg.from, customPlugins);
            return;
        }

        // Fitur pencarian cepat khusus Telegram: /carifitur <kata>
        if (['carifitur', 'cari', 'searchcmd'].includes(parsed.command)) {
            const q = String(parsed.text || '').toLowerCase().trim();
            if (!q) {
                await api.sendMessage(
                    msg.chat.id,
                    `🔎 <b>Cari Fitur Telegram</b>\n<blockquote>Contoh: <code>/carifitur tiktok</code> atau <code>/carifitur windah</code></blockquote>`,
                    { parse_mode: 'HTML', reply_to_message_id: msg.message_id }
                );
                return;
            }
            const { categories } = collectTelegramMenus(customPlugins);
            const hits = [];
            for (const [cat, list] of Object.entries(categories)) {
                for (const c of list) {
                    if (c.includes(q)) hits.push(`◦ /${escHtml(c)}  <i>(${escHtml(cat)})</i>`);
                }
            }
            await api.sendMessage(
                msg.chat.id,
                hits.length
                    ? `🔎 <b>Hasil Pencarian "${escHtml(q)}" (${hits.length})</b>\n<blockquote>${hits.slice(0, 30).join('\n')}</blockquote>`
                    : `❌ Fitur dengan kata <code>${escHtml(q)}</code> tidak ditemukan di Telegram.`,
                {
                    parse_mode: 'HTML',
                    reply_to_message_id: msg.message_id,
                    reply_markup: { inline_keyboard: [[{ text: '🏠 Menu Utama', callback_data: 'tgmenu:main' }]] }
                }
            );
            return;
        }

        await dispatchTelegramCommand({
            api,
            message: msg,
            command: parsed.command,
            args: parsed.args,
            text: parsed.text,
            usedPrefix: parsed.prefix,
            customTgPlugins: customPlugins
        });
    } catch (err) {
        console.error(chalk.red('[Telegram Handler Error]'), err?.message || err);
    }
}

async function pollLoop() {
    if (pollLoopActive) return;
    pollLoopActive = true;
    let errBackoff = 2000;
    let conflictCount = 0;
    let conflictLogged = false;
    try {
        while (running && activeApi) {
            try {
                const updates = await activeApi.getUpdates(pollOffset, 25);
                if (conflictLogged) {
                    console.log(chalk.green('[Telegram] Polling pulih & kembali normal.'));
                    conflictLogged = false;
                }
                conflictCount = 0;
                errBackoff = 2000;
                if (Array.isArray(updates) && updates.length) {
                    for (const upd of updates) {
                        if (typeof upd.update_id === 'number') {
                            pollOffset = Math.max(pollOffset, upd.update_id + 1);
                        }
                        handleUpdate(activeApi, upd).catch(() => {});
                    }
                }
            } catch (err) {
                const msg = String(err?.message || err);
                if (err?.code === 409 || /terminated by other getUpdates/i.test(msg)) {
                    conflictCount++;
                    const waitSec = Math.min(120, 15 * conflictCount);
                    if (!conflictLogged) {
                        conflictLogged = true;
                        console.warn(chalk.yellow(`[Telegram] Konflik polling (token dipakai instance lain) — mode jeda otomatis (${waitSec}s, tidak akan spam log).`));
                    }
                    // Coba hapus webhook sekali jika konflik pertama kali
                    if (conflictCount === 1 && activeApi?.callJson) {
                        await activeApi.callJson('deleteWebhook', { drop_pending_updates: false }).catch(() => {});
                    }
                    await new Promise((r) => setTimeout(r, waitSec * 1000));
                } else {
                    await new Promise((r) => setTimeout(r, errBackoff));
                    errBackoff = Math.min(errBackoff * 1.5, 20000);
                }
            }
        }
    } finally {
        pollLoopActive = false;
    }
}

async function startTelegramBot() {
    if (running) return { ok: true, username: botUsername };
    const cfg = getTelegramConfig();
    if (!cfg.enabled || !cfg.token) {
        return { ok: false, reason: 'Telegram dinonaktifkan atau token kosong di settings.js' };
    }

    if (!pluginsLoader.getLoadedPlugins().length) {
        pluginsLoader.loadAllPlugins(true);
    }
    customPlugins = loadTelegramCustomPlugins();

    const api = createTelegramApi(cfg.token);
    const me = await api.getMe();
    // Pastikan tidak ada webhook aktif yang memicu 409 conflict dengan getUpdates
    if (typeof api.callJson === 'function') {
        await api.callJson('deleteWebhook', { drop_pending_updates: false }).catch(() => {});
    }
    activeApi = api;
    botUsername = me.username || '';
    running = true;

    // Daftarkan tombol menu slash native Telegram
    api.setMyCommands([
        { command: 'start', description: '✨ Buka Dashboard & Menu Utama' },
        { command: 'menu', description: '📚 Lihat Daftar Kategori Fitur' },
        { command: 'carifitur', description: '🔎 Cari fitur/command cepat' },
        { command: 'wb', description: '🛒 Katalog Topup & PPOB Wiboostore' },
        { command: 'ai', description: '🤖 Tanya AI Assistant' },
        { command: 'play', description: '🎵 Cari & download lagu YouTube' },
        { command: 'tiktok', description: '📥 Download video TikTok no WM' },
        { command: 'windah', description: '🎨 Quote Bang Windah Maker' },
        { command: 'tgping', description: '🏓 Cek kecepatan & RAM server' },
        { command: 'myid', description: '🪪 Lihat Telegram ID & Role kamu' }
    ]).catch(() => {});

    console.log(
        chalk.hex('#38BDF8').bold(`[Telegram] ● ONLINE sebagai @${botUsername || me.first_name} `) +
        chalk.hex('#94A3B8')(`(Owner ID: ${cfg.ownerIds.join(', ') || '-'} | Custom Plugin: ${customPlugins.length})`)
    );

    pollLoop().catch(() => {});
    return { ok: true, username: botUsername, id: me.id };
}

function stopTelegramBot() {
    running = false;
    activeApi = null;
}

function getTelegramStatus() {
    return { running, username: botUsername, customPluginCount: customPlugins.length };
}

if (require.main === module) {
    require('../../settings');
    startTelegramBot().catch((e) => {
        console.error('[Telegram Standalone Error]', e?.message || e);
        process.exit(1);
    });
}

module.exports = {
    startTelegramBot,
    stopTelegramBot,
    getTelegramStatus
};
