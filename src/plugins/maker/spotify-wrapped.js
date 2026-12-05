const wrappedSvc = require('../../services/spotify-wrapped');
const menuRenderer = require('../../services/menu-renderer');

const EXAMPLE_CACHE = new Map();
const EXAMPLE_SONGS_QUERY = [
    'Bertaut Nadin Amizah',
    'Evaluasi Hindia',
    'Monokrom Tulus',
    'Dan Sheila On 7',
    'Lantas Juicy Luicy'
];

async function getExampleTracks() {
    if (EXAMPLE_CACHE.has('tracks')) return EXAMPLE_CACHE.get('tracks');
    const found = await Promise.all(
        EXAMPLE_SONGS_QUERY.map((q) => wrappedSvc.searchSpotifyTrack(q))
    );
    EXAMPLE_CACHE.set('tracks', found);
    return found;
}

function buildUsageCaption(tpl, usedPrefix, command) {
    const id = tpl.id;
    const isSummary = tpl.type === 'summary';
    const autoCmd = isSummary
        ? `${usedPrefix}${command} auto Bertaut Nadin, Evaluasi Hindia, Monokrom Tulus, Dan SO7, Lantas Juicy Luicy | ${id} | 48.250 | Indie Pop`
        : `${usedPrefix}${command} auto Bertaut Nadin, Evaluasi Hindia, Monokrom Tulus, Dan SO7, Lantas Juicy Luicy | ${id}`;
    const manualCmd = isSummary
        ? `${usedPrefix}${command} manual Nadin Amizah, Hindia, Tulus, Sheila On 7, Juicy Luicy | Bertaut, Evaluasi, Monokrom, Dan, Lantas | 48.250 | Indie Pop | ${id}`
        : `${usedPrefix}${command} manual Nadin Amizah, Hindia, Tulus, Sheila On 7, Juicy Luicy | Bertaut, Evaluasi, Monokrom, Dan, Lantas | 48.250 | Indie Pop | ${id}`;

    return (
        `\`🎵 CONTOH TEMPLATE: ${tpl.name.toUpperCase()}\`\n` +
        `> ◦ *ID Template :* \`${id}\`\n` +
        `> ◦ *Deskripsi :* ${tpl.desc}\n\n` +
        `*1. Cara Pakai Otomatis (Spotify Search):*\n` +
        `> \`${autoCmd}\`\n\n` +
        `*2. Cara Pakai Manual (Custom Bebas):*\n` +
        `> \`${manualCmd}\`\n\n` +
        `*3. Mode Backup (Jika butuh renderer alternatif):*\n` +
        `> Tambahkan kata \`backup\` di depan: \`${usedPrefix}${command} backup auto ...\`\n\n` +
        `${isSummary ? '*💡 Tips:* Reply atau kirim foto kamu dengan caption perintah di atas agar fotomu muncul di bagian atas kartu!' : '*💡 Tips:* Cover album kotak 1:1 otomatis diambil langsung dari Spotify!'}`
    );
}

module.exports = {
    name: 'spotify-wrapped',
    category: 'maker',
    menuCommands: ['spotifywrapped', 'wrapped'],
    commands: ['spotifywrapped', 'wrapped', 'swrapped', 'customwrapped'],

    async execute(ctx) {
        const { Dinz, m, text, command, usedPrefix = '.', isCreator, Reply, checkLimit, addLimit, botCtx } = ctx;

        if (checkLimit(m.sender, isCreator)) return Reply(global.mess.limit);

        const raw = String(text || '').trim();
        if (!raw || /^(help|list|template|templates|menu)$/i.test(raw)) {
            const templates = Object.values(wrappedSvc.TEMPLATES);
            const rows = templates.map((t) => ({
                title: t.name,
                description: `${t.id} • ${t.desc}`,
                id: `${usedPrefix}${command} example ${t.id}`
            }));

            const introText =
                `\`🎵 CUSTOM SPOTIFY WRAPPED MAKER\`\n\n` +
                `Buat kartu *Spotify Wrapped* persis seperti versi web dengan data & cover album HD langsung dari *Spotify Search*!\n\n` +
                `*✨ Fitur:*\n` +
                `> ◦ 7 Template Wrapped 2025 & 2026 lengkap\n` +
                `> ◦ Mode *Auto* (cari lagu, artis, & cover 1:1 di Spotify)\n` +
                `> ◦ Mode *Manual* (custom bebas + reply foto profil)\n` +
                `> ◦ 100% Lokal + Backup Renderer mandiri\n\n` +
                `👇 *Klik tombol di bawah untuk melihat contoh gambar & cara pakai tiap template!*`;

            const buttons = [
                {
                    name: 'single_select',
                    buttonParamsJson: JSON.stringify({
                        title: '🎨 Pilih Contoh Template',
                        sections: [{ title: 'Daftar Template Wrapped (7)', rows }]
                    })
                },
                {
                    name: 'quick_reply',
                    buttonParamsJson: JSON.stringify({
                        display_text: '🎵 Contoh Summary 2026',
                        id: `${usedPrefix}${command} example summary`
                    })
                },
                {
                    name: 'quick_reply',
                    buttonParamsJson: JSON.stringify({
                        display_text: '💿 Contoh Top Songs 2026',
                        id: `${usedPrefix}${command} example top-songs3`
                    })
                }
            ];

            if (typeof menuRenderer.sendInteractiveCard === 'function') {
                try {
                    const identity = botCtx?.getBotIdentity ? botCtx.getBotIdentity(Dinz) : {};
                    const ok = await menuRenderer.sendInteractiveCard({
                        Dinz,
                        m,
                        text: introText,
                        footer: `© ${identity.botname || global.botname || 'HuTao - MD'} • Spotify Wrapped`,
                        buttons
                    });
                    if (ok !== false) return true;
                } catch (_) {}
            }

            const tplList = templates.map((t, i) => `> ${i + 1}. \`${t.id}\` — ${t.name} (\`${usedPrefix}${command} example ${t.id}\`)`).join('\n');
            return Reply(`${introText}\n\n*🎨 Daftar Template:*\n${tplList}`);
        }

        if (/^(example|contoh|preview)\b/i.test(raw)) {
            const targetArg = raw.replace(/^(example|contoh|preview)\s*/i, '').trim();
            const tplId = wrappedSvc.resolveTemplateId(targetArg || 'summary');
            const tpl = wrappedSvc.TEMPLATES[tplId];

            await Dinz.sendMessage(m.chat, { react: { text: '🎨', key: m.key } }).catch(() => {});
            try {
                let previewBuf = EXAMPLE_CACHE.get(`img:${tplId}`);
                if (!previewBuf) {
                    const tracks = await getExampleTracks();
                    previewBuf = await wrappedSvc.renderWrappedBuffer({
                        template: tplId,
                        artists: tracks.map((t) => t.artist),
                        songs: tracks.map((t) => ({ title: t.title, artist: t.artist, albumCover: t.albumCover })),
                        minutes: '48.250',
                        genre: 'Indie Pop'
                    });
                    EXAMPLE_CACHE.set(`img:${tplId}`, previewBuf);
                }

                await Dinz.sendMessage(m.chat, {
                    image: previewBuf,
                    caption: buildUsageCaption(tpl, usedPrefix, command)
                }, { quoted: m });

                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal memuat contoh template: ${err?.message || err}`);
            }
            return true;
        }

        await Dinz.sendMessage(m.chat, { react: { text: '🎵', key: m.key } }).catch(() => {});

        try {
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

                const tplMeta = wrappedSvc.TEMPLATES[templateId];
                if (tplMeta?.type === 'songs') {
                    const covers = await Promise.all(
                        songs.map((s) => wrappedSvc.searchSpotifyTrack(`${s.title} ${s.artist}`).catch(() => null))
                    );
                    songs = songs.map((s, i) => ({
                        ...s,
                        albumCover: covers[i]?.albumCover || null
                    }));
                } else if (!userPhotoBuf) {
                    const firstHit = await wrappedSvc.searchSpotifyTrack(`${songs[0].title} ${songs[0].artist}`).catch(() => null);
                    if (firstHit?.albumCover) {
                        songs[0].albumCover = firstHit.albumCover;
                    }
                }
            } else {
                const rawQueries = (parts[0] || '').split(',').map((s) => s.trim()).filter(Boolean);
                if (!rawQueries.length) {
                    return Reply(`❌ Masukkan minimal 1 judul lagu/artis. Contoh: \`${usedPrefix}${command} auto Bertaut Nadin, Evaluasi Hindia | top-songs3\``);
                }
                templateId = wrappedSvc.resolveTemplateId(parts[1] || 'summary');
                minutes = parts[2] || String(Math.floor(Math.random() * 65000) + 18000).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
                genre = parts[3] || 'Pop Indonesia';

                const queries = Array.from({ length: 5 }, (_, i) => rawQueries[i] || rawQueries[i % rawQueries.length]);
                const found = await Promise.all(
                    queries.map((qStr) => wrappedSvc.searchSpotifyTrack(qStr))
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
                    `> ◦ *Mode :* ${mode === 'auto' ? 'Otomatis (Spotify Search)' : 'Manual Custom'}${useBackup ? ' [Backup]' : ''}\n` +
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
