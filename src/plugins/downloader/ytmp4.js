const youtubeGist = require('../../services/youtube');
const ytdlp = require('../../services/ytdlp');

module.exports = {
    name: 'ytmp4',
    category: 'downloader',
    commands: ['ytmp4', 'ytvideo', 'yt'],

    async execute(ctx) {
        const { Dinz, m, text, quoted, isCreator, Reply, example, fs, path, checkLimit, addLimit } = ctx;

        if (checkLimit(m.sender, isCreator)) return Reply(global.mess.limit);

        let rawInput = text || m.quoted?.text || m.quoted?.conversation || m.quoted?.caption || '';
        if (!rawInput || rawInput.trim().length === 0) {
            return Reply(example("https://www.youtube.com/watch?v=kXYiU_JCYtU [720p/480p/360p]\n> ◦ Playlist Video: ytmp4 720p <link playlist>\n> ◦ Playlist Lagu MP3: ytmp4 mp3 <link playlist>"));
        }

        const isAudioPlaylist = /\b(mp3|audio|lagu|musik|music)\b/i.test(rawInput);
        const explicitPlaylist = /\b(playlist|pl)\b/i.test(rawInput);
        const qMatch = rawInput.match(/(?:^|\s)(144|240|360|480|720|1080)p?(?=\s|$)/i);
        const reqQuality = qMatch ? `${qMatch[1]}p` : '480p';
        const explicitQ = Boolean(qMatch);
        let cleanedInput = rawInput
            .replace(/(?:^|\s)(144|240|360|480|720|1080)p?(?=\s|$)/i, ' ')
            .replace(/(?:^|\s)(mp3|audio|lagu|musik|music|playlist|pl)(?=\s|$)/gi, ' ')
            .trim();
        const cntMatch = cleanedInput.match(/(?:^|\s)([1-9]|1[0-5])(?=\s+https?:\/\/|\s*$)/i);
        const reqCount = cntMatch ? parseInt(cntMatch[1], 10) : 0;
        if (cntMatch) {
            cleanedInput = cleanedInput.replace(cntMatch[0], ' ').trim();
        }
        const targetUrl = cleanedInput || rawInput.trim();

        await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});

        // Dukungan otomatis jika user mengirim link Playlist YouTube ke .ytmp4 -> 1 file ZIP Dokumen!
        if (ytdlp.isPlaylistUrl(targetUrl, { allowWatchWithList: explicitPlaylist })) {
            const maxAllowed = isAudioPlaylist ? 15 : 8;
            const takeCount = Math.min(maxAllowed, Math.max(1, reqCount || (isAudioPlaylist ? 10 : 5)));
            let zipPath = '';
            try {
                const pl = await ytdlp.getPlaylistInfo(targetUrl, { maxItems: takeCount });
                const preview = pl.entries
                    .map((e, i) => `> ${i + 1}. ${String(e.title || 'Track').slice(0, 50)} (${e.duration || '-'})`)
                    .join('\n');
                await Reply(
                    `\`⌜ YouTube Playlist -> ZIP Dokumen ⌟\`\n` +
                    `> ◦ *Playlist :* ${pl.title}\n` +
                    `> ◦ *Mode :* ${isAudioPlaylist ? 'Audio MP3 🎧' : `Video MP4 ${reqQuality} 🎬`}\n` +
                    `> ◦ *Mengunduh :* ${pl.entries.length} dari ${pl.totalCount} item\n\n` +
                    `${preview}\n\n` +
                    `_⚡ Mengunduh semua item secara paralel lalu dikemas menjadi 1 file dokumen ZIP..._`
                );

                const zipRes = await ytdlp.downloadPlaylistToZip(targetUrl, {
                    mode: isAudioPlaylist ? 'audio' : 'video',
                    quality: reqQuality,
                    explicitQuality: explicitQ,
                    maxItems: takeCount,
                    concurrency: 3,
                    playlistInfo: pl
                });
                zipPath = zipRes.zipPath;

                const okList = zipRes.successItems
                    .map((it, idx) => `> ${idx + 1}. ${String(it.title).slice(0, 48)} (${it.duration} • ${it.size})`)
                    .join('\n');
                const failTxt = zipRes.failedItems.length
                    ? `\n\n⚠️ *Gagal (${zipRes.failedItems.length}):*\n${zipRes.failedItems.map((f) => `> ◦ #${f.index} ${String(f.title).slice(0, 30)} (${f.reason.slice(0, 50)})`).join('\n')}`
                    : '';

                await Dinz.sendMessage(m.chat, {
                    document: { url: zipRes.zipPath },
                    mimetype: 'application/zip',
                    fileName: zipRes.fileName,
                    caption:
                        `\`⌜ Playlist ZIP Siap! 📦 ⌟\`\n` +
                        `> ◦ *Playlist :* ${pl.title}\n` +
                        `> ◦ *Format :* ${isAudioPlaylist ? 'Audio MP3' : `Video MP4 ${reqQuality}`}\n` +
                        `> ◦ *Isi Arsip :* ${zipRes.successItems.length}/${zipRes.requestedCount} file\n` +
                        `> ◦ *Ukuran ZIP :* ${zipRes.formattedSize}\n\n` +
                        `*📑 Daftar Isi:*\n${okList}${failTxt}`
                }, { quoted: m });

                addLimit(m.sender, isCreator);
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                return true;
            } catch (plErr) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal mengunduh playlist YouTube: ${plErr?.message || plErr}`);
            } finally {
                if (zipPath) ytdlp.cleanupFile(zipPath);
            }
        }

        Reply(global.mess.wait);

        const tmpOut = path.join(process.cwd(), 'tmp', 'ytdlp', `ytmp4_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.mp4`);
        try {
            fs.mkdirSync(path.dirname(tmpOut), { recursive: true });
        } catch (_) {}

        try {
            const dl = await youtubeGist.downloadYtMp4ToFile(targetUrl, reqQuality, tmpOut, {
                explicitQuality: explicitQ,
                maxFilesize: '260M'
            });

            const stat = fs.statSync(tmpOut);
            const sendAsDoc = stat.size > 48 * 1024 * 1024;
            const safeName = String(dl.title || 'YouTube Video').replace(/[/\\?%*:|"<>]/g, '').trim().slice(0, 70) || 'video';
            const captionInfo = `\`⌜ YouTube MP4 Downloader ⌟\`
> ◦ *Judul :* ${dl.title || 'YouTube Video'}
> ◦ *Durasi :* ${dl.duration || '-'}
> ◦ *Kualitas :* ${dl.quality || reqQuality}
> ◦ *Ukuran :* ${ytdlp.formatBytes(stat.size)}
> ◦ *Engine :* ${dl.source || 'yt-dlp'}`;

            if (sendAsDoc) {
                await Dinz.sendMessage(m.chat, {
                    document: { url: tmpOut },
                    fileName: `${safeName}.mp4`,
                    caption: captionInfo,
                    mimetype: 'video/mp4'
                }, { quoted: m });
            } else {
                await Dinz.sendMessage(m.chat, {
                    video: { url: tmpOut },
                    caption: captionInfo,
                    mimetype: 'video/mp4'
                }, { quoted: m });
            }

            addLimit(m.sender, isCreator);
            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
        } catch (err) {
            console.error('ytmp4 error:', err?.message || err);
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
            const errMsg = String(err?.message || err);
            const geoNote = /not made this video available in your country|geo/i.test(errMsg)
                ? `\n\n🌍 *Penyebab:* Video ini dibatasi wilayah (Geo-Block) oleh pemilik channel (misalnya anime resmi khusus IP Indonesia), sedangkan IP server panel berada di luar Indonesia.`
                : '';
            return Reply(`❌ Gagal mengunduh YouTube MP4: ${errMsg}${geoNote}`);
        } finally {
            ytdlp.cleanupFile(tmpOut);
        }
        return true;
    }
};
