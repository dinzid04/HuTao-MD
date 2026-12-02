/**
 * Read View Once Hybrid (Direct Unwrap Elaina-Style + ViewOnce Store Cache)
 * Bekerja stabil tanpa perlu Android ClientPayload spoof (aman dari 408).
 */

const { extractMessageContent, downloadContentFromMessage } = require('@whiskeysockets/baileys');
const viewonceStore = require('../../services/viewonce-store');

const VIEW_ONCE_WRAPPERS = ['viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension'];

function unwrapViewOnceDirect(message) {
    let content = message;
    const wrappers = [];
    for (let depth = 0; content && typeof content === 'object' && depth < 8; depth++) {
        const key = Object.keys(content).find((k) => VIEW_ONCE_WRAPPERS.includes(k));
        if (!key) break;
        wrappers.push(key);
        content = content[key]?.message;
    }
    return { content, wrappers };
}

function pickContentType(content) {
    if (!content || typeof content !== 'object') return null;
    if (typeof content.conversation === 'string') return 'conversation';
    return (
        Object.keys(content).find(
            (k) => k.endsWith('Message') && k !== 'senderKeyDistributionMessage' && k !== 'messageContextInfo'
        ) || null
    );
}

async function downloadDirectStream(body, mediaType) {
    const stream = await downloadContentFromMessage(body, mediaType);
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    return Buffer.concat(chunks);
}

async function tryDirectElainaUnwrap(Dinz, m) {
    const rawQuoted =
        m.msg?.contextInfo?.quotedMessage ||
        m.message?.extendedTextMessage?.contextInfo?.quotedMessage ||
        m.quoted?.fakeObj?.message ||
        m.quoted?.message ||
        null;
    const raw = rawQuoted || m.message;
    if (!raw) return null;

    const { content: unwrapped, wrappers } = unwrapViewOnceDirect(raw);
    const content = extractMessageContent(unwrapped) || unwrapped;
    const type = pickContentType(content);
    if (!type) return null;

    const body = type !== 'conversation' ? content[type] : content.conversation;
    const isViewOnce = wrappers.length > 0 || body?.viewOnce === true;
    if (!isViewOnce) return null;

    if (type === 'conversation' || type === 'extendedTextMessage') {
        const txt = type === 'conversation' ? String(body || '') : String(body?.text || '');
        if (!txt) return null;
        return {
            isText: true,
            mediaType: 'text',
            caption: txt,
            wrapperType: wrappers[0] || 'viewOnce',
            sender: m.quoted?.sender || ''
        };
    }

    const mediaMap = {
        imageMessage: 'image',
        videoMessage: 'video',
        audioMessage: 'audio',
        documentMessage: 'document',
        stickerMessage: 'sticker'
    };
    const mediaType = mediaMap[type];
    if (mediaType && body?.mediaKey) {
        try {
            const buffer = await downloadDirectStream(body, mediaType);
            if (buffer && buffer.length > 0) {
                return {
                    buffer,
                    isText: false,
                    mediaType,
                    mimetype: body.mimetype || '',
                    caption: body.caption || '',
                    ptt: Boolean(body.ptt),
                    fileName: body.fileName || '',
                    wrapperType: wrappers[0] || 'viewOnce',
                    sender: m.quoted?.sender || ''
                };
            }
        } catch (_) {}
    }

    // Fallback relay langsung dengan menghapus flag viewOnce
    try {
        const inner = JSON.parse(JSON.stringify(content));
        const innerType = pickContentType(inner);
        if (innerType && inner[innerType] && typeof inner[innerType] === 'object') {
            delete inner[innerType].viewOnce;
        }
        await Dinz.relayMessage(m.chat, inner, {});
        return { relayedDirectly: true };
    } catch (_) {}

    return null;
}

module.exports = {
    name: 'rvo',
    category: 'tools',
    commands: ['rvo', 'rvo2', 'vv', 'vo', 'readviewonce', 'readvo', 'buka', 'reveal'],

    async execute(ctx) {
        const { Dinz, m, store, command, isCreator, Reply, checkLimit, addLimit } = ctx;

        if (checkLimit(m.sender, isCreator)) return Reply(global.mess.limit);

        if (!m.quoted) {
            return Reply(
                `\`⌜ Read View Once ⌟\`\n` +
                `> ◦ *Format :* reply foto, video, VN, stiker, atau teks sekali lihat dengan *.${command}*\n` +
                `> ◦ *Alias :* .rvo, .vv, .vo, .buka, .reveal`
            );
        }

        await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});

        try {
            // 1. Coba direct unwrap Elaina-style terlebih dulu (instan untuk semua wrapper ViewOnce)
            let res = await tryDirectElainaUnwrap(Dinz, m).catch(() => null);
            if (res?.relayedDirectly) {
                addLimit(m.sender, isCreator);
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                return true;
            }

            // 2. Fallback ke ViewOnce Store cache multi-layer (untuk pesan yang sudah masuk cache / expired)
            if (!res) {
                res = await viewonceStore.extractAndDownloadViewOnce(Dinz, m, store);
            }

            if (!res || res.stubBlocked) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(
                    `❌ Media / Teks View Once tidak ditemukan atau mediaKey ditahan server WhatsApp.\n` +
                    `> 💡 Pastikan pesan sekali lihat dikirim saat bot sedang aktif di chat/grup ini.`
                );
            }

            const rawCandidates = [m.quoted?.sender, res.sender].filter(Boolean);
            let senderJid = rawCandidates.find((j) => j.endsWith('@s.whatsapp.net')) || rawCandidates[0] || '';
            if (senderJid.endsWith('@lid')) {
                const lidDigits = senderJid.split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
                if (lidDigits && global.lidMap?.[lidDigits]) {
                    senderJid = `${global.lidMap[lidDigits]}@s.whatsapp.net`;
                }
            }
            const senderNum = senderJid ? senderJid.split('@')[0].split(':')[0] : '';
            const senderTag = senderNum ? `@${senderNum}` : 'Pengirim';
            const mentions = senderJid && senderNum ? [senderJid] : [];
            const captionTxt = res.caption || '';
            const infoCaption =
                `\`⌜ Read View Once ⌟\`\n` +
                `> ◦ *Dari :* ${senderTag}` +
                `${captionTxt ? `\n> ◦ *Caption :* ${captionTxt}` : ''}`;

            if (res.isText || res.mediaType === 'text') {
                await Dinz.sendMessage(m.chat, {
                    text: `\`⌜ Read View Once (Text) ⌟\`\n> ◦ *Dari :* ${senderTag}\n\n${res.caption || '(kosong)'}`,
                    mentions
                }, { quoted: m });
            } else if (res.mediaType === 'video' || /video/i.test(res.mimetype || '')) {
                await Dinz.sendMessage(m.chat, {
                    video: res.buffer,
                    caption: infoCaption,
                    mimetype: res.mimetype || 'video/mp4',
                    mentions
                }, { quoted: m });
            } else if (res.mediaType === 'audio' || /audio/i.test(res.mimetype || '')) {
                await Dinz.sendMessage(m.chat, {
                    audio: res.buffer,
                    mimetype: res.mimetype || 'audio/ogg; codecs=opus',
                    ptt: Boolean(res.ptt)
                }, { quoted: m });
            } else if (res.mediaType === 'document') {
                await Dinz.sendMessage(m.chat, {
                    document: res.buffer,
                    mimetype: res.mimetype || 'application/octet-stream',
                    fileName: res.fileName || `viewonce_${Date.now()}`,
                    caption: infoCaption,
                    mentions
                }, { quoted: m });
            } else if (res.mediaType === 'sticker') {
                await Dinz.sendMessage(m.chat, { sticker: res.buffer }, { quoted: m });
            } else {
                await Dinz.sendMessage(m.chat, {
                    image: res.buffer,
                    caption: infoCaption,
                    mentions
                }, { quoted: m });
            }

            addLimit(m.sender, isCreator);
            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
        } catch (err) {
            console.error('RVO error:', err);
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
            Reply(`❌ Gagal membaca View Once: ${err.message}`);
        }
        return true;
    }
};
