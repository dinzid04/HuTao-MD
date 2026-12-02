/**
 * Lightweight Telegram Bot API Client + Rich WA-Markdown -> Telegram HTML Formatter
 */

const fs = require('fs');
const axios = require('axios');
const FormData = require('form-data');

function escHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

/**
 * Konversi format teks WhatsApp (*bold*, _italic_, `code`, ```pre```, > blockquote, ~strike~)
 * menjadi Telegram Rich HTML yang rapi dan aman dari error parse!
 */
function waMarkdownToTgHtml(rawText) {
    if (!rawText) return '';
    let str = String(rawText);

    // Lindungi code block ```...``` terlebih dahulu
    const codeBlocks = [];
    str = str.replace(/```([\s\S]*?)```/g, (_, inner) => {
        const idx = codeBlocks.length;
        codeBlocks.push(`<pre>${escHtml(inner.replace(/^\n+|\n+$/g, ''))}</pre>`);
        return `@@CODEBLOCK_${idx}@@`;
    });

    // Lindungi inline code `...`
    const inlineCodes = [];
    str = str.replace(/`([^`\n]+)`/g, (_, inner) => {
        const idx = inlineCodes.length;
        inlineCodes.push(`<code>${escHtml(inner)}</code>`);
        return `@@INLINECODE_${idx}@@`;
    });

    // Escape HTML pada teks utama
    str = escHtml(str);

    // Gabungkan baris blockquote berurutan (`&gt; ...`) menjadi <blockquote>...</blockquote>
    const lines = str.split('\n');
    const outLines = [];
    let quoteBuf = [];
    const flushQuote = () => {
        if (!quoteBuf.length) return;
        outLines.push(`<blockquote>${quoteBuf.join('\n')}</blockquote>`);
        quoteBuf = [];
    };
    for (const ln of lines) {
        const qm = ln.match(/^\s*&gt;\s?(.*)$/);
        if (qm) {
            quoteBuf.push(qm[1]);
        } else {
            flushQuote();
            outLines.push(ln);
        }
    }
    flushQuote();
    str = outLines.join('\n');

    // Format bold (*...*), italic (_..._), strike (~...~)
    str = str.replace(/\*([^*\n]+)\*/g, '<b>$1</b>');
    str = str.replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,!?]|$)/g, '$1<i>$2</i>');
    str = str.replace(/~([^~\n]+)~/g, '<s>$1</s>');

    // Kembalikan inline code & code block
    str = str.replace(/@@INLINECODE_(\d+)@@/g, (_, i) => inlineCodes[Number(i)] || '');
    str = str.replace(/@@CODEBLOCK_(\d+)@@/g, (_, i) => codeBlocks[Number(i)] || '');

    return str;
}

function createTelegramApi(token) {
    const cleanToken = String(token || '').trim();
    const baseUrl = `https://api.telegram.org/bot${cleanToken}`;
    const fileBaseUrl = `https://api.telegram.org/file/bot${cleanToken}`;

    async function callJson(method, payload = {}, timeout = 30000) {
        const res = await axios.post(`${baseUrl}/${method}`, payload, {
            timeout,
            validateStatus: () => true
        });
        if (!res.data?.ok) {
            const err = new Error(res.data?.description || `Telegram API ${method} failed (HTTP ${res.status})`);
            err.code = res.data?.error_code || res.status;
            throw err;
        }
        return res.data.result;
    }

    async function callMultipart(method, fields = {}, fileField = '', fileInput = null, fileName = 'file.bin', timeout = 90000) {
        const form = new FormData();
        for (const [k, v] of Object.entries(fields)) {
            if (v === undefined || v === null) continue;
            form.append(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
        }
        if (fileField && fileInput) {
            if (Buffer.isBuffer(fileInput)) {
                form.append(fileField, fileInput, { filename: fileName });
            } else if (typeof fileInput === 'string' && fs.existsSync(fileInput)) {
                form.append(fileField, fs.createReadStream(fileInput), { filename: fileName });
            } else if (typeof fileInput === 'string' && /^https?:\/\//i.test(fileInput)) {
                form.append(fileField, fileInput);
            } else if (fileInput?.url) {
                form.append(fileField, fileInput.url);
            }
        }
        const res = await axios.post(`${baseUrl}/${method}`, form, {
            headers: form.getHeaders(),
            timeout,
            maxContentLength: 60 * 1024 * 1024,
            maxBodyLength: 60 * 1024 * 1024,
            validateStatus: () => true
        });
        if (!res.data?.ok) {
            const err = new Error(res.data?.description || `Telegram API ${method} failed (HTTP ${res.status})`);
            err.code = res.data?.error_code || res.status;
            throw err;
        }
        return res.data.result;
    }

    async function sendTextSafe(chatId, text, extra = {}) {
        const isAlreadyHtml = extra.parse_mode === 'HTML';
        const formatted = isAlreadyHtml ? String(text || '') : waMarkdownToTgHtml(text || '');
        const clean = formatted.slice(0, 4096) || ' ';
        const useMode = extra.parse_mode === null ? undefined : (extra.parse_mode || 'HTML');
        try {
            return await callJson('sendMessage', {
                chat_id: chatId,
                text: clean,
                ...(useMode ? { parse_mode: useMode } : {}),
                disable_web_page_preview: true,
                ...extra,
                ...(useMode ? { parse_mode: useMode } : {})
            });
        } catch (err) {
            if (/parse entities|can't parse/i.test(String(err.message || ''))) {
                const { parse_mode, ...rest } = extra;
                return callJson('sendMessage', {
                    chat_id: chatId,
                    text: String(text || '').slice(0, 4096) || ' ',
                    disable_web_page_preview: true,
                    ...rest
                });
            }
            throw err;
        }
    }

    async function sendMediaWithRichCaption(method, fieldName, fileName, chatId, media, caption = '', extra = {}) {
        const isHtml = extra.parse_mode === 'HTML';
        const htmlCap = caption ? (isHtml ? String(caption) : waMarkdownToTgHtml(caption)).slice(0, 1024) : '';
        const fields = {
            chat_id: chatId,
            ...(htmlCap ? { caption: htmlCap, parse_mode: 'HTML' } : {}),
            ...extra
        };
        try {
            if (typeof media === 'string' && /^https?:\/\//i.test(media)) {
                return await callJson(method, { ...fields, [fieldName]: media });
            }
            return await callMultipart(method, fields, fieldName, media, fileName);
        } catch (err) {
            if (/parse entities|can't parse/i.test(String(err.message || ''))) {
                const plainFields = { ...fields };
                delete plainFields.parse_mode;
                if (caption) plainFields.caption = String(caption).slice(0, 1024);
                if (typeof media === 'string' && /^https?:\/\//i.test(media)) {
                    return callJson(method, { ...plainFields, [fieldName]: media });
                }
                return callMultipart(method, plainFields, fieldName, media, fileName);
            }
            throw err;
        }
    }

    async function editTextSafe(chatId, messageId, text, extra = {}) {
        const clean = String(text || '').slice(0, 4096) || ' ';
        try {
            return await callJson('editMessageText', {
                chat_id: chatId,
                message_id: messageId,
                text: clean,
                parse_mode: extra.parse_mode || 'HTML',
                disable_web_page_preview: true,
                ...extra
            });
        } catch (err) {
            if (/message is not modified/i.test(String(err.message || ''))) return true;
            if (/parse entities|can't parse/i.test(String(err.message || ''))) {
                const { parse_mode, ...rest } = extra;
                return callJson('editMessageText', {
                    chat_id: chatId,
                    message_id: messageId,
                    text: clean.replace(/<[^>]+>/g, ''),
                    disable_web_page_preview: true,
                    ...rest
                });
            }
            throw err;
        }
    }

    async function editCaptionSafe(chatId, messageId, caption, extra = {}) {
        const clean = String(caption || '').slice(0, 1024) || ' ';
        try {
            return await callJson('editMessageCaption', {
                chat_id: chatId,
                message_id: messageId,
                caption: clean,
                parse_mode: extra.parse_mode || 'HTML',
                ...extra
            });
        } catch (err) {
            if (/message is not modified/i.test(String(err.message || ''))) return true;
            throw err;
        }
    }

    async function downloadFileBuffer(fileId) {
        const info = await callJson('getFile', { file_id: fileId });
        if (!info?.file_path) throw new Error('Telegram file_path tidak ditemukan.');
        const res = await axios.get(`${fileBaseUrl}/${info.file_path}`, {
            responseType: 'arraybuffer',
            timeout: 45000
        });
        return Buffer.from(res.data || '');
    }

    return {
        token: cleanToken,
        callJson,
        callMultipart,
        getMe: () => callJson('getMe', {}, 15000),
        setMyCommands: (commands) => callJson('setMyCommands', { commands }, 15000).catch(() => null),
        sendChatAction: (chatId, action = 'typing') =>
            callJson('sendChatAction', { chat_id: chatId, action }, 8000).catch(() => null),
        getUpdates: (offset = 0, timeoutSec = 25) =>
            callJson('getUpdates', {
                offset,
                timeout: timeoutSec,
                allowed_updates: ['message', 'callback_query']
            }, (timeoutSec + 12) * 1000),
        sendMessage: sendTextSafe,
        editMessageText: editTextSafe,
        editMessageCaption: editCaptionSafe,
        deleteMessage: (chatId, messageId) =>
            callJson('deleteMessage', { chat_id: chatId, message_id: messageId }, 8000).catch(() => null),
        answerCallbackQuery: (callbackQueryId, text = '', showAlert = false) =>
            callJson('answerCallbackQuery', {
                callback_query_id: callbackQueryId,
                ...(text ? { text: String(text).slice(0, 180) } : {}),
                show_alert: Boolean(showAlert)
            }, 10000).catch(() => null),
        setReaction: (chatId, messageId, emoji) =>
            callJson('setMessageReaction', {
                chat_id: chatId,
                message_id: messageId,
                reaction: emoji ? [{ type: 'emoji', emoji }] : []
            }, 8000).catch(() => null),
        sendPhoto: (chatId, photo, caption = '', extra = {}) =>
            sendMediaWithRichCaption('sendPhoto', 'photo', 'photo.jpg', chatId, photo, caption, extra),
        sendVideo: (chatId, video, caption = '', extra = {}) =>
            sendMediaWithRichCaption('sendVideo', 'video', 'video.mp4', chatId, video, caption, extra),
        sendAudio: (chatId, audio, caption = '', fileName = 'audio.mp3', extra = {}) =>
            sendMediaWithRichCaption('sendAudio', 'audio', fileName, chatId, audio, caption, extra),
        sendVoice: (chatId, voice, caption = '', extra = {}) =>
            sendMediaWithRichCaption('sendVoice', 'voice', 'voice.ogg', chatId, voice, caption, extra),
        sendDocument: (chatId, doc, caption = '', fileName = 'file.bin', extra = {}) =>
            sendMediaWithRichCaption('sendDocument', 'document', fileName, chatId, doc, caption, extra),
        sendSticker: (chatId, sticker, extra = {}) =>
            callMultipart('sendSticker', { chat_id: chatId, ...extra }, 'sticker', sticker, 'sticker.webp'),
        downloadFileBuffer
    };
}

module.exports = { createTelegramApi, escHtml, waMarkdownToTgHtml };
