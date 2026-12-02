const { generateWAMessageFromContent, proto } = require('@whiskeysockets/baileys');
const { formatCard, toMono, toSmallCaps } = require('../../utils/formatter');
const viewonceStore = require('../../services/viewonce-store');

/**
 * Kirim View-Once Text Message (WhatsApp Beta iOS 26.45.10.73+ & Android Beta)
 * Menggunakan WAProto ExtendedTextMessage.viewOnce = true + <meta view_once="true"/> di stanza.
 * Mendukung 4 mode envelope (v2 default, raw/direct, v1, v2ext) untuk kompatibilitas lintas versi beta!
 */
async function sendViewOnceText(sock, jid, textBody, { mode = 'v2', quoted = null, mentions = [] } = {}) {
    const extText = {
        text: String(textBody),
        viewOnce: true,
        ...(mentions.length ? { contextInfo: { mentionedJid: mentions } } : {})
    };

    let contentObj;
    if (mode === 'raw' || mode === 'direct') {
        contentObj = { extendedTextMessage: extText };
    } else if (mode === 'v1') {
        contentObj = { viewOnceMessage: { message: { extendedTextMessage: extText } } };
    } else if (mode === 'ext' || mode === 'v2ext') {
        contentObj = { viewOnceMessageV2Extension: { message: { extendedTextMessage: extText } } };
    } else {
        // Default: viewOnceMessageV2 + inner ExtendedTextMessage.viewOnce = true
        contentObj = { viewOnceMessageV2: { message: { extendedTextMessage: extText } } };
    }

    const waMsg = generateWAMessageFromContent(
        jid,
        proto.Message.fromObject(contentObj),
        {
            userJid: sock.user?.id,
            ...(quoted ? { quoted } : {})
        }
    );

    await sock.relayMessage(jid, waMsg.message, {
        messageId: waMsg.key.id,
        AI: false
    });
    viewonceStore.recordSentViewOnce({
        msgId: waMsg.key.id,
        chatJid: jid,
        sender: quoted?.sender || sock.user?.id || '',
        mediaType: 'text',
        caption: String(textBody),
        wrapperType: mode === 'raw' || mode === 'direct' ? 'viewOnceText' : (mode === 'v1' ? 'viewOnceMessage' : (mode === 'ext' || mode === 'v2ext' ? 'viewOnceMessageV2Extension' : 'viewOnceMessageV2')),
        rawMessage: waMsg.message
    });
    return waMsg;
}

module.exports = {
    name: 'viewonce-spoiler',
    category: 'tools',
    commands: [
        'viewonce', 'vo', 'lihatsekali',
        'viewoncev2', 'vov2',
        'viewoncev2ext', 'vov2ext', 'viewoncev2extension',
        'votext', 'viewoncetext', 'tekssekalilihat', 'votek', 'voteks',
        'spoiler', 'blur'
    ],
    sendViewOnceText,

    async execute(ctx) {
        const { Dinz, m, command, args, text, quoted, qmsg, mime, isCreator, Reply, prefixMgr, usedPrefix, checkLimit, addLimit } = ctx;
        const pfx = prefixMgr ? prefixMgr.getDisplayPrefix(global.db?.settings) : usedPrefix;
        const cmd = String(command || '').toLowerCase();

        const isSpoiler = cmd === 'spoiler' || cmd === 'blur';
        const isV2Ext = cmd === 'viewoncev2ext' || cmd === 'vov2ext' || cmd === 'viewoncev2extension';
        const isV2 = cmd === 'viewoncev2' || cmd === 'vov2';
        const isVoTextCmd = ['votext', 'viewoncetext', 'tekssekalilihat', 'votek', 'voteks'].includes(cmd);

        const isImage = /image\/(?!webp)/i.test(mime) || m.type === 'imageMessage' || m.quoted?.type === 'imageMessage';
        const isVideo = /video/i.test(mime) || m.type === 'videoMessage' || m.quoted?.type === 'videoMessage';
        const isAudio = /audio/i.test(mime) || m.type === 'audioMessage' || m.quoted?.type === 'audioMessage';

        const rawText = (text || '').trim();
        const quotedPlainText = (!isImage && !isVideo && !isAudio && m.quoted?.text) ? String(m.quoted.text).trim() : '';

        // 1. VIEW-ONCE TEXT MESSAGE (Beta iOS & Android)
        if (isVoTextCmd || (!isImage && !isVideo && !isAudio && !isSpoiler && (rawText || quotedPlainText))) {
            let mode = isV2Ext ? 'ext' : (isV2 ? 'v2' : (isVoTextCmd ? 'v2' : 'v1'));
            let msgText = rawText || quotedPlainText;

            const firstWord = String(args?.[0] || '').toLowerCase();
            if (isVoTextCmd && ['raw', 'direct', 'v1', 'v2', 'ext', 'v2ext'].includes(firstWord)) {
                mode = firstWord;
                msgText = args.slice(1).join(' ').trim() || quotedPlainText;
            }

            if (!msgText) {
                return Reply(formatCard({
                    icon: '👁️',
                    title: 'VIEW-ONCE TEXT (BETA iOS & ANDROID)',
                    body:
                        `${toSmallCaps('kirim pesan teks rahasia yang hanya bisa dibaca sekali!')}\n\n` +
                        `◦ ${toMono(`${pfx}votext Pesan rahasia`)} — format *ViewOnce V2* (rekomendasi)\n` +
                        `◦ ${toMono(`${pfx}votext raw Pesan rahasia`)} — format *Direct ExtendedText.viewOnce*\n` +
                        `◦ ${toMono(`${pfx}votext v1 Pesan rahasia`)} — format *ViewOnce V1*\n` +
                        `◦ ${toMono(`${pfx}votext ext Pesan rahasia`)} — format *ViewOnce V2 Extension*\n` +
                        `◦ Bisa juga reply teks lalu ketik ${toMono(`${pfx}votext`)}`
                }));
            }

            if (checkLimit(m.sender, isCreator)) return Reply(global.mess.limit);
            await Dinz.sendMessage(m.chat, { react: { text: '👁️', key: m.key } }).catch(() => {});
            try {
                await sendViewOnceText(Dinz, m.chat, msgText, {
                    mode,
                    quoted: m,
                    mentions: Array.isArray(m.mentionedJid) ? m.mentionedJid : []
                });
                addLimit(m.sender, isCreator);
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal mengirim View-Once Text: ${err?.message || err}`);
            }
            return true;
        }

        // 2. SPOILER TEXT / HELP
        if (!isImage && !isVideo && !isAudio) {
            if (isSpoiler && (rawText || quotedPlainText)) {
                if (checkLimit(m.sender, isCreator)) return Reply(global.mess.limit);
                const spText = rawText || quotedPlainText;
                const sentSp = await Dinz.sendMessage(m.chat, { text: spText, spoiler: true }, { quoted: m });
                if (sentSp?.key?.id) {
                    viewonceStore.recordSentViewOnce({
                        msgId: sentSp.key.id,
                        chatJid: m.chat,
                        sender: m.sender,
                        mediaType: 'text',
                        caption: spText,
                        wrapperType: 'spoilerMessage'
                    });
                }
                addLimit(m.sender, isCreator);
                return true;
            }
            const label = isSpoiler ? 'SPOILER MESSAGE' : isV2Ext ? 'VIEW ONCE V2 EXTENSION' : isV2 ? 'VIEW ONCE V2' : 'LIHAT SEKALI (VIEW ONCE)';
            return Reply(formatCard({
                icon: isSpoiler ? '❔' : '👁️',
                title: label,
                body:
                    `${toSmallCaps('kirim / reply foto, video, audio, atau ketik teks langsung')}\n\n` +
                    `◦ ${toMono(`${pfx}votext <teks>`)} — teks sekali lihat *(Beta iOS/Android)*\n` +
                    `◦ ${toMono(`${pfx}viewonce [caption/teks]`)} — bungkus ke *viewOnceMessage*\n` +
                    `◦ ${toMono(`${pfx}vov2 [caption/teks]`)} — bungkus ke *viewOnceMessageV2*\n` +
                    `◦ ${toMono(`${pfx}vov2ext [caption/teks]`)} — bungkus ke *viewOnceMessageV2Extension*\n` +
                    `◦ ${toMono(`${pfx}spoiler [caption/teks]`)} — bungkus ke *spoilerMessage* (media/teks)`
            }));
        }

        // 3. VIEW-ONCE / SPOILER MEDIA
        if (checkLimit(m.sender, isCreator)) return Reply(global.mess.limit);
        await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});

        try {
            let mediaBuffer = null;
            if (typeof qmsg?.download === 'function') mediaBuffer = await qmsg.download();
            else if (typeof quoted?.download === 'function') mediaBuffer = await quoted.download();
            else if (typeof m.download === 'function') mediaBuffer = await m.download();
            else mediaBuffer = await Dinz.downloadMediaMessage(quoted || m);

            if (!mediaBuffer || !mediaBuffer.length) {
                throw new Error('Gagal mengunduh media dari pesan.');
            }

            const flag = isSpoiler
                ? { spoiler: true }
                : isV2Ext
                    ? { viewOnceV2Extension: true }
                    : isV2
                        ? { viewOnceV2: true }
                        : { viewOnce: true };

            const defaultCap = isSpoiler
                ? '❔ Spoiler'
                : isV2Ext
                    ? '👁️ View Once V2 Extension'
                    : isV2
                        ? '👁️ View Once V2'
                        : '👁️ Lihat Sekali';

            const payload = isImage
                ? { image: mediaBuffer, caption: rawText || defaultCap, ...flag }
                : isVideo
                    ? { video: mediaBuffer, caption: rawText || defaultCap, ...flag }
                    : { audio: mediaBuffer, mimetype: mime || 'audio/ogg; codecs=opus', ptt: true, ...flag };

            const sentMedia = await Dinz.sendMessage(m.chat, payload, { quoted: m });
            if (sentMedia?.key?.id) {
                viewonceStore.recordSentViewOnce({
                    msgId: sentMedia.key.id,
                    chatJid: m.chat,
                    sender: m.sender,
                    mediaType: isImage ? 'image' : isVideo ? 'video' : 'audio',
                    buffer: mediaBuffer,
                    caption: rawText || defaultCap,
                    mimetype: isImage ? (mime || 'image/jpeg') : isVideo ? (mime || 'video/mp4') : (mime || 'audio/ogg; codecs=opus'),
                    ptt: isAudio,
                    wrapperType: isSpoiler ? 'spoilerMessage' : isV2Ext ? 'viewOnceMessageV2Extension' : isV2 ? 'viewOnceMessageV2' : 'viewOnceMessage',
                    rawMessage: sentMedia.message
                });
            }
            addLimit(m.sender, isCreator);
            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
        } catch (err) {
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
            return Reply(`❌ Gagal mengirim pesan: ${err?.message || err}`);
        }
        return true;
    }
};
