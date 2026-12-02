const ytdlp = require('../../services/ytdlp');
const { formatCard, toMono, toSmallCaps } = require('../../utils/formatter');

module.exports = {
    name: 'ytdlp',
    category: 'downloader',
    commands: ['ytdlp', 'ytdl', 'ytdlpv', 'ytdlpa', 'ytplaylist', 'ytpl'],

    async execute(ctx) {
        const {
            Dinz, m, command, text, body, quoted, isCreator, Reply, example, prefixMgr, usedPrefix,
            checkLimit, addLimit
        } = ctx;

        if (checkLimit(m.sender, isCreator)) return Reply(global.mess.limit);
        const pfx = prefixMgr ? prefixMgr.getDisplayPrefix(global.db?.settings) : (usedPrefix || '.');
        const rawTokens = String(text || '').trim().split(/\s+/).filter(Boolean);
        const quotedFallback = String(m.quoted?.text || m.quoted?.conversation || m.quoted?.caption || '').trim();

        if (rawTokens.length === 0 && !quotedFallback) {
            const st = await ytdlp.getStatus();
            return Reply(formatCard({
                icon: '📥',
                title: 'YT-DLP PURE DOWNLOADER',
                rows: [
                    { label: 'Engine', value: st.installed ? `✅ yt-dlp ${toMono(st.version)} (Murni, Tanpa Fallback)` : '⚙️ Auto-install saat dipakai pertama kali' },
                    { label: 'Cookies YT', value: st.cookies?.exists ? `✅ Aktif (${st.cookies.lines} entri)` : '⚪ Belum diatur (.setytcookies)' },
                    { label: 'Sisa Disk', value: st.freeDiskMB !== null ? toMono(`${st.freeDiskMB} MB`) : '-' }
                ],
                body: [
                    `*${toSmallCaps('mode video (mp4 murni yt-dlp)')}:*`,
                    `◦ ${toMono(`${pfx}ytdlp https://youtu.be/xxx`)} (auto kualitas)`,
                    `◦ ${toMono(`${pfx}ytdlp 720p https://youtu.be/xxx`)}`,
                    `◦ ${toMono(`${pfx}ytdlp 480p 00:00-05:00 https://youtu.be/xxx`)} (potong durasi)`,
                    `◦ ${toMono(`${pfx}ytdlp doc 720p <url>`)} (kirim dokumen tanpa kompresi)`,
                    ``,
                    `*${toSmallCaps('mode audio (mp3 192k murni yt-dlp)')}:*`,
                    `◦ ${toMono(`${pfx}ytdlp audio <url / judul>`)}`,
                    `◦ ${toMono(`${pfx}ytdlpa <url / judul>`)}`,
                    ``,
                    `*${toSmallCaps('mode playlist youtube -> 1 file zip dokumen (cepat paralel)')}:*`,
                    `◦ ${toMono(`${pfx}ytplaylist audio 10 <link playlist>`)} (maks 15 lagu MP3 dalam 1 ZIP)`,
                    `◦ ${toMono(`${pfx}ytplaylist 720p 5 <link playlist>`)} (maks 8 video MP4 dalam 1 ZIP)`,
                    `◦ ${toMono(`${pfx}ytdlpa <link playlist>`)} (otomatis unduh paralel & kirim 1 dokumen ZIP)`,
                    ``,
                    `_${toSmallCaps('mendukung youtube (link/judul/playlist) & 1000+ situs. playlist otomatis dikemas jadi 1 dokumen zip agar cepat dan tidak spam chat.')}_`
                ].join('\n'),
                footer: `owner: ${pfx}ytdlpsetup • ${pfx}setytcookies`
            }));
        }

        let mode = command === 'ytdlpa' ? 'audio' : 'video';
        let quality = '480p';
        let explicitQuality = false;
        let forceDoc = false;
        let forcePlaylist = command === 'ytplaylist' || command === 'ytpl';
        let playlistCount = 0;
        let timeSection = '';
        const rest = [];

        let scanning = true;
        for (const tok of rawTokens) {
            const low = tok.toLowerCase();
            if (scanning) {
                if (['audio', 'mp3', 'music', 'musik', 'lagu', 'sound'].includes(low)) {
                    mode = 'audio';
                    continue;
                }
                if (['video', 'vid', 'mp4'].includes(low)) {
                    mode = 'video';
                    continue;
                }
                if (['playlist', 'pl'].includes(low)) {
                    forcePlaylist = true;
                    continue;
                }
                if (['doc', 'document', 'dokumen', 'file'].includes(low)) {
                    forceDoc = true;
                    continue;
                }
                if (/^(144|240|360|480|720|1080)p?$/i.test(low)) {
                    quality = low.endsWith('p') ? low : `${low}p`;
                    explicitQuality = true;
                    continue;
                }
                if (/^([1-9]|1[0-5])$/.test(low)) {
                    playlistCount = parseInt(low, 10);
                    continue;
                }
                if (/^\*?\d{1,2}:\d{2}(?::\d{2})?-\d{1,2}:\d{2}(?::\d{2})?$/.test(tok)) {
                    timeSection = tok.replace(/^\*/, '');
                    continue;
                }
                scanning = false;
            }
            rest.push(tok);
        }

        const targetInput = rest.join(' ').trim() || quotedFallback;
        if (!targetInput) {
            return Reply(example('720p https://www.youtube.com/watch?v=xxx'));
        }

        await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});

        // Mode Playlist YouTube -> Unduh paralel & kirim 1 dokumen ZIP (cepat & anti-spam)
        if (ytdlp.isPlaylistUrl(targetInput, { allowWatchWithList: forcePlaylist })) {
            const maxAllowed = mode === 'audio' ? 15 : 8;
            const takeCount = Math.min(maxAllowed, Math.max(1, playlistCount || (mode === 'audio' ? 10 : 5)));
            let zipPath = '';
            try {
                if (!ytdlp.isBinaryReady()) {
                    await Reply(`⚙️ Mengunduh binary standalone *yt-dlp* terbaru ke server...`);
                }
                const pl = await ytdlp.getPlaylistInfo(targetInput, { maxItems: takeCount });
                const listPreview = pl.entries
                    .map((e, i) => `> ${i + 1}. ${String(e.title || 'Track').slice(0, 52)} (${e.duration || '-'})`)
                    .join('\n');

                await Reply(
                    `\`⌜ YT-DLP Playlist -> ZIP Dokumen ⌟\`\n` +
                    `> ◦ *Playlist :* ${pl.title}\n` +
                    `> ◦ *Channel :* ${pl.uploader}\n` +
                    `> ◦ *Mode :* ${mode === 'audio' ? 'Audio MP3 192K 🎧' : `Video MP4 ${quality} 🎬`}\n` +
                    `> ◦ *Mengunduh :* ${pl.entries.length} dari ${pl.totalCount} item (maks ${maxAllowed})\n\n` +
                    `${listPreview}\n\n` +
                    `_⚡ Mengunduh semua item secara paralel lalu dikemas menjadi 1 dokumen ZIP..._`
                );

                const zipRes = await ytdlp.downloadPlaylistToZip(targetInput, {
                    mode,
                    quality,
                    explicitQuality,
                    maxItems: takeCount,
                    concurrency: 3,
                    playlistInfo: pl
                });
                zipPath = zipRes.zipPath;

                const okList = zipRes.successItems
                    .map((it, idx) => `> ${idx + 1}. ${String(it.title).slice(0, 48)} (${it.duration} • ${it.size})`)
                    .join('\n');
                const failNote = zipRes.failedItems.length
                    ? `\n\n⚠️ *Gagal (${zipRes.failedItems.length}):*\n${zipRes.failedItems.map((f) => `> ◦ #${f.index} ${String(f.title).slice(0, 30)} (${f.reason.slice(0, 50)})`).join('\n')}`
                    : '';
                const skipNote = zipRes.skippedSizeCount > 0
                    ? `\n> ◦ *Catatan :* ${zipRes.skippedSizeCount} item dilewati agar ukuran ZIP tetap aman untuk WhatsApp.`
                    : '';

                const caption =
                    `\`⌜ Playlist ZIP Siap! 📦 ⌟\`\n` +
                    `> ◦ *Playlist :* ${pl.title}\n` +
                    `> ◦ *Format :* ${mode === 'audio' ? 'Audio MP3 192K' : `Video MP4 ${quality}`}\n` +
                    `> ◦ *Isi Arsip :* ${zipRes.successItems.length}/${zipRes.requestedCount} file + daftar isi\n` +
                    `> ◦ *Ukuran ZIP :* ${zipRes.formattedSize}${skipNote}\n\n` +
                    `*📑 Daftar File di Dalam ZIP:*\n${okList}${failNote}\n\n` +
                    `_💡 Ekstrak file ZIP ini di HP/PC untuk membuka semua ${mode === 'audio' ? 'lagu' : 'video'} sekaligus._`;

                await Dinz.sendMessage(m.chat, {
                    document: { url: zipRes.zipPath },
                    mimetype: 'application/zip',
                    fileName: zipRes.fileName,
                    caption
                }, { quoted: m });

                addLimit(m.sender, isCreator);
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                return true;
            } catch (plErr) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal memproses playlist YouTube: ${plErr?.message || plErr}`);
            } finally {
                if (zipPath) ytdlp.cleanupFile(zipPath);
            }
        }

        let outFilePath = '';
        try {
            if (!ytdlp.isBinaryReady()) {
                await Reply(`⚙️ Mengunduh binary standalone *yt-dlp* terbaru ke server (tanpa root, cukup sekali saja)...`);
            } else {
                await Reply(
                    `⏳ Mengunduh ${mode === 'audio' ? 'audio MP3' : `video ${quality}`} via *yt-dlp murni*${timeSection ? ` (potongan ${toMono(timeSection)})` : ''}...\n` +
                    `_${toSmallCaps('tanpa fallback API lain — video panjang otomatis dipantau agar tidak timeout prematur')}_`
                );
            }

            if (mode === 'audio') {
                const res = await ytdlp.downloadAudioToFile(targetInput, {
                    timeSection,
                    maxFilesize: '180M'
                });
                outFilePath = res.filePath;
                const safeName = String(res.title || 'audio').replace(/[/\\?%*:|"<>]/g, '').trim().slice(0, 70) || 'audio';

                if (forceDoc || res.sizeBytes > 60 * 1024 * 1024) {
                    await Dinz.sendMessage(m.chat, {
                        document: { url: res.filePath },
                        mimetype: 'audio/mpeg',
                        fileName: `${safeName}.mp3`,
                        caption:
                            `\`⌜ YT-DLP Audio Downloader ⌟\`\n` +
                            `> ◦ *Judul :* ${res.title}\n` +
                            `> ◦ *Channel :* ${res.author}\n` +
                            `> ◦ *Durasi :* ${res.duration}\n` +
                            `> ◦ *Ukuran :* ${res.formattedSize}\n` +
                            `> ◦ *Engine :* yt-dlp ${res.ytdlpVersion || ''} (${res.extractor})`
                    }, { quoted: m });
                } else {
                    await Dinz.sendMessage(m.chat, {
                        audio: { url: res.filePath },
                        mimetype: 'audio/mpeg',
                        fileName: `${safeName}.mp3`
                    }, { quoted: m });
                    await Reply(
                        `\`⌜ YT-DLP Audio Downloader ⌟\`\n` +
                        `> ◦ *Judul :* ${res.title}\n` +
                        `> ◦ *Channel :* ${res.author}\n` +
                        `> ◦ *Durasi :* ${res.duration}\n` +
                        `> ◦ *Ukuran :* ${res.formattedSize}\n` +
                        `> ◦ *Engine :* yt-dlp ${res.ytdlpVersion || ''} (${res.extractor})`
                    );
                }
            } else {
                const res = await ytdlp.downloadVideoToFile(targetInput, {
                    quality,
                    explicitQuality,
                    timeSection,
                    maxFilesize: '350M'
                });
                outFilePath = res.filePath;
                const safeName = String(res.title || 'video').replace(/[/\\?%*:|"<>]/g, '').trim().slice(0, 70) || 'video';
                const sendAsDoc = forceDoc || res.sizeBytes > 48 * 1024 * 1024;
                const noteLine = res.autoDowngradedNote ? `\n> ◦ *Info :* ${res.autoDowngradedNote}` : '';
                const secLine = timeSection ? `\n> ◦ *Potongan :* ${timeSection}` : '';
                const caption =
                    `\`⌜ YT-DLP Video Downloader ⌟\`\n` +
                    `> ◦ *Judul :* ${res.title}\n` +
                    `> ◦ *Channel :* ${res.author}\n` +
                    `> ◦ *Durasi :* ${res.duration}\n` +
                    `> ◦ *Kualitas :* ${res.quality}\n` +
                    `> ◦ *Ukuran :* ${res.formattedSize}\n` +
                    `> ◦ *Mode Kirim :* ${sendAsDoc ? 'Dokumen MP4 (anti kompresi / file besar)' : 'Video MP4'}\n` +
                    `> ◦ *Engine :* yt-dlp ${res.ytdlpVersion || ''} (${res.extractor})${secLine}${noteLine}`;

                if (sendAsDoc) {
                    await Dinz.sendMessage(m.chat, {
                        document: { url: res.filePath },
                        mimetype: 'video/mp4',
                        fileName: `${safeName}.mp4`,
                        caption
                    }, { quoted: m });
                } else {
                    await Dinz.sendMessage(m.chat, {
                        video: { url: res.filePath },
                        mimetype: 'video/mp4',
                        caption
                    }, { quoted: m });
                }
            }

            addLimit(m.sender, isCreator);
            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
        } catch (err) {
            console.error('ytdlp pure error:', err?.message || err);
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
            const errMsg = String(err?.message || err);
            const geoHint = /not made this video available in your country|geo/i.test(errMsg)
                ? `\n\n_🌍 Info Geo-Block: Video ini dibatasi negara oleh uploader (misal channel anime lisensi khusus IP Indonesia), sedangkan IP server panel berada di luar negara tersebut. Bisa diatasi dengan mengisi \`global.ytdlpProxy\` (proxy Indonesia) di settings.js._`
                : '';
            const cookieHint = /sign in|bot|cookies|429|confirm you/i.test(errMsg)
                ? `\n\n_💡 Tips Owner: YouTube meminta verifikasi pada IP server. Kirim file Netscape cookies.txt lalu reply dengan ${toMono(`${pfx}setytcookies`)}._`
                : '';
            return Reply(`❌ *yt-dlp gagal (mode murni tanpa fallback):*\n${errMsg}${geoHint}${cookieHint}`);
        } finally {
            if (outFilePath) ytdlp.cleanupFile(outFilePath);
        }
        return true;
    }
};
