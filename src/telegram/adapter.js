/**
 * Full-Featured Unified WA <-> Telegram Plugin Adapter
 * Menyediakan SEMUA helper dari src/handlers/command.js (axios, fs, path, exec, moment, example,
 * uploadToCDN, converter, brat, primbon, RPG, Islamic engine, downloader, rich button -> inline keyboard, dll)
 * sehingga ratusan fitur WA benar-benar BERFUNGSI 100% di Telegram!
 */

const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');
const axios = require('axios');
const chalk = require('chalk');
const moment = require('moment-timezone');

const pluginsLoader = require('../core/plugins');
const botCtx = require('../core/context');
const prefixMgr = require('../core/prefix');
const { writeExifImg, writeExifVid } = require('../utils/exif');
const { isCommandAllowedOnTelegram, isTelegramOwner } = require('./config');
const { escHtml, waMarkdownToTgHtml } = require('./api');
const tgMenu = require('./menu');

// Lazy-safe require helper agar jika satu modul opsional tidak ada, Telegram tetap 100% hidup
function safeReq(modPath, fallback = {}) {
    try { return require(modPath); } catch (_) { return fallback; }
}

const uploaderSvc = safeReq('../services/uploader');
const converterUtil = safeReq('../utils/converter');
const bratSvc = safeReq('../services/brat');
const primbonSvc = safeReq('../services/primbon');
const imageTools = safeReq('../services/image-tools');
const mediaDl = safeReq('../services/media-downloader');
const rpgSvc = safeReq('../services/rpg');
const islamicSvc = safeReq('../services/islamic');
const fontSvc = safeReq('../services/fancy-font');

const TG_PLUGINS_DIR = path.join(__dirname, 'plugins');

function loadTelegramCustomPlugins() {
    const list = [];
    if (!fs.existsSync(TG_PLUGINS_DIR)) return list;
    const files = fs.readdirSync(TG_PLUGINS_DIR).filter((f) => f.endsWith('.js') && !f.startsWith('_'));
    for (const f of files) {
        try {
            const full = path.join(TG_PLUGINS_DIR, f);
            const mod = require(full);
            if (mod && Array.isArray(mod.commands) && typeof mod.execute === 'function') {
                list.push({ ...mod, filePath: full });
            }
        } catch (err) {
            console.warn(`[Telegram] Gagal load plugin ${f}:`, err?.message || err);
        }
    }
    return list;
}

function waButtonsToTelegramKeyboard(buttons = []) {
    const inline_keyboard = [];
    for (const btn of buttons || []) {
        if (!btn || !btn.name) continue;
        let params = {};
        try {
            params = typeof btn.buttonParamsJson === 'string' ? JSON.parse(btn.buttonParamsJson) : (btn.buttonParamsJson || {});
        } catch (_) {}

        if (btn.name === 'quick_reply' && params.id) {
            const cmdRaw = String(params.id).replace(/^[./!#]/, '').trim();
            if (cmdRaw.length <= 56) {
                inline_keyboard.push([{ text: String(params.display_text || cmdRaw).slice(0, 48), callback_data: `tgcmd:${cmdRaw}` }]);
            }
        } else if (btn.name === 'cta_url' && params.url) {
            inline_keyboard.push([{ text: String(params.display_text || 'Buka Link').slice(0, 48), url: params.url }]);
        } else if (btn.name === 'single_select' && Array.isArray(params.sections)) {
            for (const sec of params.sections) {
                for (const row of (sec.rows || []).slice(0, 15)) {
                    const cmdRaw = String(row.id || '').replace(/^[./!#]/, '').trim();
                    if (!cmdRaw || cmdRaw.length > 56) continue;
                    inline_keyboard.push([{ text: String(row.title || cmdRaw).slice(0, 48), callback_data: `tgcmd:${cmdRaw}` }]);
                }
            }
        }
    }
    return inline_keyboard.length ? { inline_keyboard } : undefined;
}

function detectTgMedia(msgObj) {
    if (!msgObj) return null;
    if (Array.isArray(msgObj.photo) && msgObj.photo.length) {
        const best = msgObj.photo[msgObj.photo.length - 1];
        return { kind: 'image', type: 'imageMessage', mime: 'image/jpeg', fileId: best.file_id };
    }
    if (msgObj.video) {
        return { kind: 'video', type: 'videoMessage', mime: msgObj.video.mime_type || 'video/mp4', fileId: msgObj.video.file_id };
    }
    if (msgObj.audio) {
        return { kind: 'audio', type: 'audioMessage', mime: msgObj.audio.mime_type || 'audio/mpeg', fileId: msgObj.audio.file_id };
    }
    if (msgObj.voice) {
        return { kind: 'audio', type: 'audioMessage', mime: msgObj.voice.mime_type || 'audio/ogg', fileId: msgObj.voice.file_id };
    }
    if (msgObj.sticker) {
        return { kind: 'sticker', type: 'stickerMessage', mime: 'image/webp', fileId: msgObj.sticker.file_id };
    }
    if (msgObj.document) {
        return {
            kind: 'document',
            type: 'documentMessage',
            mime: msgObj.document.mime_type || 'application/octet-stream',
            fileId: msgObj.document.file_id,
            fileName: msgObj.document.file_name || 'file.bin'
        };
    }
    return null;
}

function ensureTelegramUserDb(senderKey, pushName) {
    if (!global.db) global.db = { users: {}, groups: {}, settings: {}, database: {} };
    if (!global.db.users) global.db.users = {};
    if (!global.db.users[senderKey]) {
        global.db.users[senderKey] = {
            name: pushName || 'User',
            exp: 0,
            level: 1,
            limit: 999,
            money: 1000,
            bank: 0,
            registered: true,
            lastSeen: Date.now()
        };
    } else {
        global.db.users[senderKey].name = pushName || global.db.users[senderKey].name || 'User';
        global.db.users[senderKey].lastSeen = Date.now();
    }
}

function createWaCompatSocket(api, chatId, msgId) {
    const compat = {
        isTelegram: true,
        public: true,
        user: { id: 'telegram@bot', name: global.botname || 'HuTao - MD' },
        decodeJid: (jid) => String(jid || ''),
        sendMessage: async (targetChat, payload = {}) => {
            const dest = targetChat || chatId;
            if (!payload || typeof payload !== 'object') return null;

            if (payload.react && Object.keys(payload).length === 1) {
                const em = String(payload.react.text || '');
                const tgEmoji = em === '⏳' ? '👀' : em === '✅' ? '👍' : em === '❌' ? '👎' : '';
                if (tgEmoji && msgId) await api.setReaction(dest, msgId, tgEmoji);
                if (em === '⏳') await api.sendChatAction(dest, 'typing');
                return { key: { id: String(msgId || Date.now()) } };
            }

            if (payload.image) {
                await api.sendChatAction(dest, 'upload_photo');
                const src = payload.image?.url || payload.image;
                const sent = await api.sendPhoto(dest, src, payload.caption || '', { reply_to_message_id: msgId });
                return { key: { id: String(sent?.message_id || Date.now()) } };
            }
            if (payload.video) {
                await api.sendChatAction(dest, 'upload_video');
                const src = payload.video?.url || payload.video;
                const sent = await api.sendVideo(dest, src, payload.caption || '', { reply_to_message_id: msgId });
                return { key: { id: String(sent?.message_id || Date.now()) } };
            }
            if (payload.audio) {
                await api.sendChatAction(dest, payload.ptt ? 'record_voice' : 'upload_voice');
                const src = payload.audio?.url || payload.audio;
                const sent = payload.ptt
                    ? await api.sendVoice(dest, src, payload.caption || '', { reply_to_message_id: msgId })
                    : await api.sendAudio(dest, src, payload.caption || '', payload.fileName || 'audio.mp3', { reply_to_message_id: msgId });
                return { key: { id: String(sent?.message_id || Date.now()) } };
            }
            if (payload.sticker) {
                const src = payload.sticker?.url || payload.sticker;
                const sent = await api.sendSticker(dest, src, { reply_to_message_id: msgId });
                return { key: { id: String(sent?.message_id || Date.now()) } };
            }
            if (payload.document) {
                await api.sendChatAction(dest, 'upload_document');
                const src = payload.document?.url || payload.document;
                const sent = await api.sendDocument(dest, src, payload.caption || '', payload.fileName || 'file.bin', { reply_to_message_id: msgId });
                return { key: { id: String(sent?.message_id || Date.now()) } };
            }
            if (payload.text) {
                const sent = await api.sendMessage(dest, String(payload.text), { reply_to_message_id: msgId });
                return { key: { id: String(sent?.message_id || Date.now()) } };
            }
            return null;
        },
        reply: (dest, text) => api.sendMessage(dest || chatId, String(text || ''), { reply_to_message_id: msgId }),
        sendImageAsSticker: async (dest, bufOrPath, _quoted, opts = {}) => {
            const raw = Buffer.isBuffer(bufOrPath) ? bufOrPath : fs.readFileSync(bufOrPath);
            const out = await writeExifImg(raw, opts);
            const st = fs.readFileSync(out);
            try { fs.unlinkSync(out); } catch (_) {}
            return api.sendSticker(dest || chatId, st, { reply_to_message_id: msgId });
        },
        sendVideoAsSticker: async (dest, bufOrPath, _quoted, opts = {}) => {
            const raw = Buffer.isBuffer(bufOrPath) ? bufOrPath : fs.readFileSync(bufOrPath);
            const out = await writeExifVid(raw, opts);
            const st = fs.readFileSync(out);
            try { fs.unlinkSync(out); } catch (_) {}
            return api.sendSticker(dest || chatId, st, { reply_to_message_id: msgId });
        },
        relayMessage: async (targetChat, messageProto = {}) => {
            const dest = targetChat || chatId;
            const im = messageProto?.interactiveMessage || messageProto?.viewOnceMessage?.message?.interactiveMessage;
            if (im) {
                const bodyText = im.body?.text || '';
                const footerText = im.footer?.text ? `\n\n_${im.footer.text}_` : '';
                const btns = im.nativeFlowMessage?.buttons || [];
                const reply_markup = waButtonsToTelegramKeyboard(btns);
                const sent = await api.sendMessage(dest, `${bodyText}${footerText}`, {
                    ...(reply_markup ? { reply_markup } : {}),
                    reply_to_message_id: msgId
                });
                return sent?.message_id || true;
            }
            return true;
        },
        downloadMediaMessage: async (targetMsg) => {
            const fileId = targetMsg?._tgFileId;
            if (!fileId) throw new Error('Media Telegram tidak ditemukan. Reply/kirim media terlebih dahulu.');
            return api.downloadFileBuffer(fileId);
        },
        downloadAndSaveMediaMessage: async (targetMsg, filename = `tg_${Date.now()}`) => {
            const buf = await compat.downloadMediaMessage(targetMsg);
            const tmpDir = path.join(process.cwd(), 'tmp');
            fs.mkdirSync(tmpDir, { recursive: true });
            const outPath = path.join(tmpDir, filename.includes('.') ? filename : `${filename}.bin`);
            fs.writeFileSync(outPath, buf);
            return outPath;
        },
        profilePictureUrl: async () => ''
    };
    return compat;
}

async function dispatchTelegramCommand({ api, message, command, args, text, usedPrefix = '/', customTgPlugins = [] }) {
    const chatId = message.chat.id;
    const msgId = message.message_id;
    const from = message.from || {};
    const cmd = String(command || '').toLowerCase().trim();
    const isCreator = isTelegramOwner(from.id);
    const pushName = [from.first_name, from.last_name].filter(Boolean).join(' ') || from.username || 'User';
    const senderKey = `tg_${from.id}@telegram`;

    ensureTelegramUserDb(senderKey, pushName);

    const compatSock = createWaCompatSocket(api, chatId, msgId);
    const curMedia = detectTgMedia(message);
    const repMedia = detectTgMedia(message.reply_to_message);
    const activeMedia = curMedia || repMedia;

    const makeMediaShim = (med, rawMsg) => {
        if (!med) return null;
        return {
            type: med.type,
            mtype: med.type,
            mimetype: med.mime,
            _tgFileId: med.fileId,
            text: rawMsg?.text || rawMsg?.caption || '',
            caption: rawMsg?.caption || '',
            msg: { mimetype: med.mime },
            download: () => api.downloadFileBuffer(med.fileId)
        };
    };

    const quotedShim = message.reply_to_message
        ? {
            id: String(message.reply_to_message.message_id),
            chat: chatId,
            sender: `tg_${message.reply_to_message.from?.id || 0}@telegram`,
            pushName: message.reply_to_message.from?.first_name || 'User',
            text: message.reply_to_message.text || message.reply_to_message.caption || '',
            body: message.reply_to_message.text || message.reply_to_message.caption || '',
            type: repMedia?.type || 'conversation',
            mtype: repMedia?.type || 'conversation',
            mimetype: repMedia?.mime || '',
            msg: { mimetype: repMedia?.mime || '', text: message.reply_to_message.text || '' },
            _tgFileId: repMedia?.fileId || '',
            download: repMedia ? () => api.downloadFileBuffer(repMedia.fileId) : undefined
        }
        : null;

    const mShim = {
        id: String(msgId),
        key: { id: String(msgId), remoteJid: chatId, fromMe: false },
        chat: chatId,
        sender: senderKey,
        pushName,
        isGroup: message.chat.type === 'group' || message.chat.type === 'supergroup',
        isTelegram: true,
        isDeveloper: isCreator,
        type: curMedia?.type || 'conversation',
        mtype: curMedia?.type || 'conversation',
        mimetype: curMedia?.mime || '',
        msg: { mimetype: curMedia?.mime || '', text: message.text || message.caption || '' },
        text: message.text || message.caption || '',
        body: message.text || message.caption || '',
        quoted: quotedShim,
        _tgFileId: curMedia?.fileId || '',
        mentionedJid: [],
        react: (em) => compatSock.sendMessage(chatId, { react: { text: em, key: { id: String(msgId) } } }),
        download: activeMedia ? () => api.downloadFileBuffer(activeMedia.fileId) : undefined,
        reply: (txt) => api.sendMessage(chatId, String(txt || ''), { reply_to_message_id: msgId })
    };

    const Reply = (txt) => api.sendMessage(chatId, String(txt || ''), { reply_to_message_id: msgId });
    const example = (teks) =>
        `💡 *Cara Penggunaan:*\n> \`${usedPrefix}${cmd} ${teks}\``;

    const sendSelectList = async ({ text: listText, footer, sections = [] } = {}) => {
        const reply_markup = waButtonsToTelegramKeyboard([{
            name: 'single_select',
            buttonParamsJson: JSON.stringify({ sections })
        }]);
        const full = `${listText || ''}${footer ? `\n\n_${footer}_` : ''}`;
        return api.sendMessage(chatId, full, { ...(reply_markup ? { reply_markup } : {}), reply_to_message_id: msgId });
    };

    // 1. Cek plugin khusus Telegram (src/telegram/plugins/) terlebih dahulu!
    for (const tgPlug of customTgPlugins) {
        if (tgPlug.commands.map((c) => c.toLowerCase()).includes(cmd)) {
            return tgPlug.execute({
                api,
                tg: api,
                message,
                from,
                chatId,
                command: cmd,
                args,
                text,
                usedPrefix,
                isCreator,
                Reply,
                customTgPlugins
            });
        }
    }

    // 2. Cari di plugin utama src/plugins/ (hanya yang kompatibel Telegram!)
    const loaded = pluginsLoader.getLoadedPlugins();
    const matchedEntry = loaded.find((p) => p.commands.includes(cmd));
    if (!matchedEntry) return false;

    const cat = String(matchedEntry.folder || matchedEntry.category || '').toLowerCase();
    if (!isCommandAllowedOnTelegram(cmd, cat)) {
        await api.sendMessage(
            chatId,
            `⚠️ <b>Fitur Khusus WhatsApp</b>\n<blockquote>Command <code>/${escHtml(cmd)}</code> hanya tersedia di bot WhatsApp.</blockquote>`,
            {
                parse_mode: 'HTML',
                reply_to_message_id: msgId,
                reply_markup: { inline_keyboard: [[{ text: '🏠 Buka Menu Telegram', callback_data: 'tgmenu:main' }]] }
            }
        );
        return true;
    }

    const plugin = require(matchedEntry.filePath);
    if (!plugin || typeof plugin.execute !== 'function') return false;

    await api.sendChatAction(chatId, 'typing');

    const ctx = {
        Dinz: compatSock,
        m: mShim,
        store: null,
        command: cmd,
        args,
        text,
        q: text,
        body: mShim.body,
        budy: mShim.body,
        quoted: quotedShim || mShim,
        qmsg: makeMediaShim(activeMedia, curMedia ? message : message.reply_to_message),
        mime: activeMedia?.mime || '',
        usedPrefix,
        prefix: usedPrefix,
        pushname: pushName,
        sender: senderKey,
        senderNumber: String(from.id || ''),
        botNumber: 'telegram',
        isCreator,
        isOwner: isCreator,
        isMainOwner: isCreator,
        isPrem: isCreator,
        isCmd: true,
        isGroup: mShim.isGroup,
        isAdmins: isCreator,
        isBotAdmins: false,
        Reply,
        reply: Reply,
        example,
        menureply: () => tgMenu.sendMainMenu(api, chatId, from, customTgPlugins),
        sendMenuCard: (txt) => Reply(txt),
        replyWithImageMenu: (txt) => Reply(txt),
        sendSelectList,
        // Core Node & Libraries (dibutuhkan mayoritas plugin HuTao-MD!)
        fs,
        path,
        exec,
        chalk,
        moment,
        axios,
        botCtx,
        prefixMgr,
        pluginLoader: pluginsLoader,
        validCommands: pluginsLoader.getValidCommandsSet ? pluginsLoader.getValidCommandsSet() : new Set(),
        validCommandsList: pluginsLoader.getValidCommands ? pluginsLoader.getValidCommands() : [],
        // Uploaders & Converters
        uploadToCDN: uploaderSvc.uploadToCDN,
        uploadTop4Top: uploaderSvc.uploadTop4Top,
        uploadCatbox: uploaderSvc.uploadCatbox,
        uploadQuax: uploaderSvc.uploadQuax,
        uploadDinzCdn: uploaderSvc.uploadDinzCdn,
        uploadUguu: uploaderSvc.uploadUguu,
        uploadPixhost: uploaderSvc.uploadPixhost,
        uploadUniversalTourl: uploaderSvc.uploadUniversalTourl,
        getMimeExt: uploaderSvc.getMimeExt,
        downloadAndSaveMedia: (targetMsg, name) => compatSock.downloadAndSaveMediaMessage(targetMsg || mShim, name),
        toVideo: converterUtil.toVideo,
        toAudio: converterUtil.toAudio,
        toPTT: converterUtil.toPTT,
        toImage: converterUtil.toImage,
        toVideoFromSticker: converterUtil.toVideoFromSticker,
        toGif: converterUtil.toGif,
        // Feature Services
        getBratBuffer: bratSvc.getBratBuffer,
        getBratVidBuffer: bratSvc.getBratVidBuffer,
        renderBratCanvas: bratSvc.renderBratCanvas,
        renderBratHD: bratSvc.renderBratHD,
        renderBratGura: bratSvc.renderBratGura,
        renderBratAnime: bratSvc.renderBratAnime,
        primbon: primbonSvc,
        upscaleImage: imageTools.upscaleImage,
        removeBackground: imageTools.removeBackground,
        downloadCapcut: mediaDl.downloadCapcut,
        downloadFacebook: mediaDl.downloadFacebook,
        downloadSpotify: mediaDl.downloadSpotify,
        HITORI_RPG: rpgSvc.HITORI_RPG || rpgSvc,
        initRpgUser: rpgSvc.initRpgUser,
        ISLAMIC_ENGINE: islamicSvc.ISLAMIC_ENGINE || islamicSvc,
        formatFancyFont: fontSvc.formatFancyFont,
        getAllFancyFonts: fontSvc.getAllFancyFonts,
        FONT_MAPS: fontSvc.FONT_MAPS,
        // Limit helpers (Telegram owner/user bebas limit crash)
        checkLimit: () => false,
        addLimit: () => {},
        getUserLimitInfo: () => ({ remaining: '∞', total: '∞' }),
        formatWithPrefix: (s) => String(s || '')
    };

    try {
        return await plugin.execute(ctx);
    } catch (err) {
        console.error(`[Telegram Plugin Error /${cmd}]`, err?.message || err);
        await api.sendMessage(
            chatId,
            `❌ <b>Error pada <code>/${escHtml(cmd)}</code></b>\n<blockquote>${escHtml(String(err?.message || err).slice(0, 320))}</blockquote>`,
            {
                parse_mode: 'HTML',
                reply_to_message_id: msgId,
                reply_markup: { inline_keyboard: [[{ text: '🏠 Menu Utama', callback_data: 'tgmenu:main' }]] }
            }
        ).catch(() => {});
        return true;
    }
}

module.exports = {
    loadTelegramCustomPlugins,
    dispatchTelegramCommand,
    waButtonsToTelegramKeyboard,
    waMarkdownToTgHtml
};
