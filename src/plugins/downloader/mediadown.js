/**
 * MediaDown All-In-One Downloader (.mediadown)
 * Mendukung TikTok, Instagram (termasuk carousel multi-foto), YouTube, Facebook, Twitter/X.
 */

const { scrapeMediaDown } = require('../../services/mediadown');

module.exports = {
    name: 'mediadown',
    category: 'downloader',
    menuCommands: ['mediadown'],
    commands: ['mediadown', 'mdown', 'meddl'],

    async execute(ctx) {
        const { Dinz, m, command, text, isCreator, Reply, checkLimit, addLimit, usedPrefix = '.' } = ctx;
        if (checkLimit(m.sender, isCreator)) return Reply(global.mess.limit);

        const raw = String(text || m.quoted?.text || '').trim();
        const urlMatch = raw.match(/https?:\/\/[^\s]+/i);
        const targetUrl = urlMatch ? urlMatch[0] : '';
        if (!targetUrl) {
            return Reply(
                `\`📥 MEDIADOWN DOWNLOADER\`\n` +
                `> Support: TikTok, Instagram (Reels & Slide Foto), YouTube, Facebook, Twitter/X\n` +
                `> Format: \`${usedPrefix}${command} <url>\``
            );
        }

        await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
        try {
            const res = await scrapeMediaDown(targetUrl);
            const cap =
                `\`📥 MEDIADOWN (${String(res.platform || 'MEDIA').toUpperCase()})\`\n` +
                `${res.author ? `> ◦ *Author :* ${res.author}\n` : ''}` +
                `${res.title ? `> ◦ *Judul :* ${String(res.title).slice(0, 140)}\n` : ''}` +
                `> ◦ *Total Media :* ${res.media.length} file`;

            const items = res.media.slice(0, 10);
            for (let i = 0; i < items.length; i++) {
                const it = items[i];
                const isVid = /video|mp4/i.test(it.type) || /\.mp4/i.test(it.url);
                const isAud = /audio|mp3/i.test(it.type) || /\.mp3/i.test(it.url);
                const itemCap = i === 0 ? cap : `Slide ${i + 1}/${items.length}`;
                if (isVid) {
                    await Dinz.sendMessage(m.chat, { video: { url: it.url }, caption: itemCap, mimetype: 'video/mp4' }, { quoted: m });
                } else if (isAud) {
                    await Dinz.sendMessage(m.chat, { audio: { url: it.url }, mimetype: 'audio/mpeg' }, { quoted: m });
                } else {
                    await Dinz.sendMessage(m.chat, { image: { url: it.url }, caption: itemCap }, { quoted: m });
                }
                if (items.length > 1 && i < items.length - 1) {
                    await new Promise((r) => setTimeout(r, 450));
                }
            }

            addLimit(m.sender, isCreator);
            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
        } catch (err) {
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
            return Reply(`❌ Gagal mengunduh via MediaDown:\n> ${err?.message || err}`);
        }
        return true;
    }
};
