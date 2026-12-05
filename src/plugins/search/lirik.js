const musixmatch = require('../../services/musixmatch');

module.exports = {
    name: 'lirik',
    category: 'search',
    commands: ['lirik', 'lyrics'],

    async execute(ctx) {
        const { Dinz, m, command, text, isCreator, Reply, axios, checkLimit, addLimit, usedPrefix = '.' } = ctx;

        if (checkLimit(m.sender, isCreator)) return Reply(global.mess.limit);
        const raw = String(text || '').trim();
        if (!raw) {
            return Reply(
                `\`⌜ Lirik Lagu (Musixmatch) ⌟\`\n` +
                `> ◦ *Format :* \`${usedPrefix}${command} judul lagu\`\n` +
                `> ◦ *Synced LRC :* \`${usedPrefix}${command} lrc judul lagu\`\n` +
                `> ◦ *Contoh :* \`${usedPrefix}${command} Bertaut Nadin Amizah\``
            );
        }

        const wantLrc = /^lrc\s+/i.test(raw);
        const query = wantLrc ? raw.replace(/^lrc\s+/i, '').trim() : raw;

        await Dinz.sendMessage(m.chat, { react: { text: '🎵', key: m.key } }).catch(() => {});

        try {
            let title = query;
            let artist = '-';
            let album = '';
            let cover = null;
            let lyricsBody = '';

            try {
                const song = await musixmatch.getLyrics({ q: query });
                title = song.title || title;
                artist = song.artist || artist;
                album = song.album || '';
                cover = song.cover && !/nocover/i.test(song.cover) ? song.cover : null;
                lyricsBody = (wantLrc && song.lrc) ? song.lrc : (song.lyrics || song.lrc || '');
            } catch (_) {}

            if (!lyricsBody && global.apiDinz && global.ApikeyDinz) {
                const res = await axios.get(`${global.apiDinz}/search/lirik?apikey=${global.ApikeyDinz}&title=${encodeURIComponent(query)}`, { timeout: 25000 });
                const data = res.data?.result;
                if (data?.lyrics) {
                    title = data.title || title;
                    artist = data.artist || artist;
                    cover = data.image || cover;
                    lyricsBody = data.lyrics;
                }
            }

            if (!lyricsBody) throw new Error('Lirik lagu tidak ditemukan.');

            const header =
                `\`⌜ Lirik Lagu${wantLrc ? ' (Synced LRC)' : ''} ⌟\`\n` +
                `> ◦ *Judul :* *${title}*\n` +
                `> ◦ *Artis :* ${artist}` +
                `${album ? `\n> ◦ *Album :* ${album}` : ''}\n\n`;

            const fullText = `${header}${lyricsBody}`;

            if (cover && fullText.length <= 1000) {
                try {
                    const imgRes = await axios.get(cover, { responseType: 'arraybuffer', timeout: 15000 });
                    await Dinz.sendMessage(m.chat, { image: Buffer.from(imgRes.data), caption: fullText }, { quoted: m });
                } catch (_) {
                    await Reply(fullText);
                }
            } else if (cover) {
                try {
                    const imgRes = await axios.get(cover, { responseType: 'arraybuffer', timeout: 15000 });
                    await Dinz.sendMessage(m.chat, { image: Buffer.from(imgRes.data), caption: header.trim() }, { quoted: m });
                } catch (_) {}
                await Reply(lyricsBody);
            } else {
                await Reply(fullText);
            }

            addLimit(m.sender, isCreator);
            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
        } catch (e) {
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
            Reply(`❌ Lirik Error: ${e.response?.data?.error || e.message}`);
        }
        return true;
    }
};
