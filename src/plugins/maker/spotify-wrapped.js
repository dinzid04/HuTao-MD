/**
 * Custom Spotify Wrapped Maker (.spotifywrapped / .wrapped)
 * - Mode Otomatis (auto): tinggal masukkan daftar lagu/artis -> ambil judul, artis, dan cover album HD dari YouTube Music!
 * - Mode Manual (manual): custom bebas artis, lagu, menit, genre, template, dan foto (reply foto)
 * - 100% Mandiri Lokal (aset & renderer persis seperti custom-spotify-wrappedmu.vercel.app tersimpan lokal, anti web down!)
 */

const wrappedSvc = require('../../services/spotify-wrapped');

module.exports = {
    name: 'spotify-wrapped',
    category: 'maker',
    menuCommands: ['spotifywrapped', 'wrapped'],
    commands: ['spotifywrapped', 'wrapped', 'swrapped', 'customwrapped'],

    async execute(ctx) {
        const { Dinz, m, text, command, usedPrefix = '.', isCreator, Reply, checkLimit, addLimit } = ctx;

        if (checkLimit(m.sender, isCreator)) return Reply(global.mess.limit);

        const raw = String(text || '').trim();
        if (!raw || /^(help|list|template|templates)$/i.test(raw)) {
            const tplList = Object.values(wrappedSvc.TEMPLATES)
                .map((t, i) => `> ${i + 1}. \`${t.id}\` — ${t.name} (${t.desc})`)
                .join('\n');
            return Reply(
                `\`🎵 CUSTOM SPOTIFY WRAPPED MAKER\`\n\n` +
                `*1. Mode Otomatis (Cari via YouTube Music):*\n` +
                `> \`${usedPrefix}${command} auto lagu1, lagu2, lagu3, lagu4, lagu5 | template | menit | genre\`\n` +
                `> Contoh:\n` +
                `> \`${usedPrefix}${command} auto Bertaut Nadin, Evaluasi Hindia, Monokrom Tulus, Dan SO7, Lantas Juicy Luicy | top-songs3 | 52.410 | Indie Pop\`\n\n` +
                `*2. Mode Manual (Custom Bebas):*\n` +
                `> \`${usedPrefix}${command} manual artis1,artis2,artis3,artis4,artis5 | lagu1,lagu2,lagu3,lagu4,lagu5 | menit | genre | template\`\n` +
                `> Contoh:\n` +
                `> \`${usedPrefix}${command} manual Nadin,Hindia,Tulus,Feast,Juicy Luicy | Bertaut,Evaluasi,Monokrom,Nina,Lantas | 48.200 | Pop Indo | summary\`\n\n` +
                `*💡 Tips:* Reply/kirim foto untuk mengganti foto profil utama pada template Summary!\n\n` +
                `*🎨 Daftar Template Tersedia:*\n${tplList}`
            );
        }

        await Dinz.sendMessage(m.chat, { react: { text: '🎵', key: m.key } }).catch(() => {});

        try {
            // Cek jika user mengirim atau me-reply gambar untuk foto profil utama
            let userPhotoBuf = null;
            const q = m.quoted ? m.quoted : m;
            const qMime = (q.msg || q).mimetype || '';
            if (/image/i.test(qMime) && typeof q.download === 'function') {
                userPhotoBuf = await q.download().catch(() => null);
            }

            let mode = 'auto';
            let useBackup = false;
            let bodyText = raw;
            if (/^backup\b/i.test(bodyText)) {
                useBackup = true;
                bodyText = bodyText.replace(/^backup\s*/i, '').trim();
            }
            if (/^manual\b/i.test(bodyText)) {
                mode = 'manual';
                bodyText = bodyText.replace(/^manual\s*/i, '').trim();
            } else if (/^auto\b/i.test(bodyText)) {
                mode = 'auto';
                bodyText = bodyText.replace(/^auto\s*/i, '').trim();
            }

            const parts = bodyText.split('|').map((s) => s.trim());
            let artists = [];
            let songs = [];
            let minutes = '42.815';
            let genre = 'Pop Indonesia';
            let templateId = 'summary';

            if (mode === 'manual') {
                const rawArtists = (parts[0] || '').split(',').map((s) => s.trim()).filter(Boolean);
                const rawSongs = (parts[1] || '').split(',').map((s) => s.trim()).filter(Boolean);
                minutes = parts[2] || '42.815';
                genre = parts[3] || 'Pop Indonesia';
                templateId = wrappedSvc.resolveTemplateId(parts[4] || 'summary');

                if (!rawArtists.length && !rawSongs.length) {
                    return Reply(`❌ Format manual salah. Ketik \`${usedPrefix}${command}\` untuk melihat contoh.`);
                }

                artists = Array.from({ length: 5 }, (_, i) => rawArtists[i] || rawArtists[rawArtists.length - 1] || `Artist ${i + 1}`);
                songs = Array.from({ length: 5 }, (_, i) => ({
                    title: rawSongs[i] || rawSongs[rawSongs.length - 1] || `Song ${i + 1}`,
                    artist: artists[i],
                    albumCover: null
                }));

                // Jika template butuh cover album, cari cover cepat via YouTube Music untuk tiap lagu
                const tplMeta = wrappedSvc.TEMPLATES[templateId];
                if (tplMeta?.type === 'songs') {
                    const covers = await Promise.all(
                        songs.map((s) => wrappedSvc.searchYouTubeMusicTrack(`${s.title} ${s.artist}`).catch(() => null))
                    );
                    songs = songs.map((s, i) => ({
                        ...s,
                        albumCover: covers[i]?.albumCover || null
                    }));
                }
            } else {
                // Mode Otomatis: cari lagu/artis di YouTube Music
                const rawQueries = (parts[0] || '').split(',').map((s) => s.trim()).filter(Boolean);
                if (!rawQueries.length) {
                    return Reply(`❌ Masukkan minimal 1 judul lagu/artis. Contoh: \`${usedPrefix}${command} auto Bertaut Nadin, Evaluasi Hindia | top-songs3\``);
                }
                templateId = wrappedSvc.resolveTemplateId(parts[1] || 'summary');
                minutes = parts[2] || String(Math.floor(Math.random() * 65000) + 18000).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
                genre = parts[3] || 'Pop Indonesia';

                const queries = Array.from({ length: 5 }, (_, i) => rawQueries[i] || rawQueries[i % rawQueries.length]);
                const found = await Promise.all(
                    queries.map((qStr) => wrappedSvc.searchYouTubeMusicTrack(qStr))
                );
                songs = found.map((f) => ({
                    title: f.title,
                    artist: f.artist,
                    albumCover: f.albumCover
                }));
                artists = found.map((f) => f.artist);
            }

            const imgBuf = await wrappedSvc.renderWrappedBuffer({
                template: templateId,
                artists,
                songs,
                minutes,
                genre,
                photo: userPhotoBuf,
                useBackup
            });

            const tplInfo = wrappedSvc.TEMPLATES[templateId];
            await Dinz.sendMessage(m.chat, {
                image: imgBuf,
                caption:
                    `\`🎵 SPOTIFY WRAPPED (${tplInfo.name.toUpperCase()})\`\n` +
                    `> ◦ *Mode :* ${mode === 'auto' ? 'Otomatis (YouTube Music)' : 'Manual Custom'}\n` +
                    `> ◦ *Menit :* ${minutes} | *Genre :* ${genre}\n` +
                    `> ◦ *Top 1 :* ${songs[0]?.title} — ${songs[0]?.artist}`
            }, { quoted: m });

            addLimit(m.sender, isCreator);
            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
        } catch (err) {
            console.error('[SpotifyWrapped] Error:', err?.message || err);
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
            return Reply(`❌ Gagal membuat Spotify Wrapped: ${err?.message || err}`);
        }
        return true;
    }
};
