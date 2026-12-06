const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const lyricMaker = require('../../services/lyric-maker');
const wrappedSvc = require('../../services/spotify-wrapped');

const TMP_DIR = path.join(process.cwd(), 'tmp');

module.exports = {
    name: 'lyric-maker',
    category: 'maker',
    menuCommands: ['lirikcard', 'lirikvid', 'lirikcode'],
    commands: [
        'lirikcard', 'lyriccard', 'spotifycard',
        'lirikvid', 'lyricvid', 'lirikvideo', 'karaokevid',
        'lirikcode', 'codevid', 'codingvid', 'codelirik'
    ],

    async execute(ctx) {
        const { Dinz, m, text, command, usedPrefix = '.', isCreator, Reply, checkLimit, addLimit } = ctx;

        if (checkLimit(m.sender, isCreator)) return Reply(global.mess.limit);

        const cmd = String(command || '').toLowerCase();
        const isCodeMode = ['lirikcode', 'codevid', 'codingvid', 'codelirik'].includes(cmd);
        const isVideoMode = isCodeMode || ['lirikvid', 'lyricvid', 'lirikvideo', 'karaokevid'].includes(cmd);
        const raw = String(text || '').trim();

        if (!raw) {
            if (isCodeMode) {
                return Reply(
                    `\`💻 CODING LYRIC VIDEO 60FPS\`\n\n` +
                    `*1. Mode Otomatis (Studio Audio + Synced Lirik + 60FPS):*\n` +
                    `> \`${usedPrefix}${cmd} <judul lagu> | [warna/auto] | [mulai MM:SS] | [durasi 5-60]\`\n` +
                    `> Contoh:\n` +
                    `> \`${usedPrefix}${cmd} Best Part Daniel Caesar\`\n` +
                    `> \`${usedPrefix}${cmd} Bertaut Nadin Amizah | auto | 2:43 | 30\`\n` +
                    `> \`${usedPrefix}${cmd} Monokrom Tulus | navy | 1:10 | 60\`\n\n` +
                    `*2. Mode Manual (Custom Lirik + Reply Audio/Foto):*\n` +
                    `> \`${usedPrefix}${cmd} manual <judul> | <artis> | <baris1; baris2; baris3> | [warna/auto] | [durasi 5-60] | [mulai MM:SS]\`\n` +
                    `> Contoh:\n` +
                    `> \`${usedPrefix}${cmd} manual Best Part | Daniel Caesar | If life is a movie; then you're the best part | navy | 20 | 0:45\`\n\n` +
                    `*🎨 Pilihan Warna:* \`auto\`, \`hitam\`, \`gelap\`, \`navy\`, \`biru\`, \`hijau\`, \`merah\`, \`ungu\`, \`pink\`, atau hex \`#1e293b\`.`
                );
            }
            if (isVideoMode) {
                return Reply(
                    `\`🎬 SPOTIFY LYRIC VIDEO ANIMASI\`\n\n` +
                    `*1. Mode Otomatis (Spotify + Musixmatch + Studio Audio):*\n` +
                    `> \`${usedPrefix}${cmd} <judul lagu> | [warna/auto] | [mulai MM:SS] | [durasi 5-60]\`\n` +
                    `> Contoh:\n` +
                    `> \`${usedPrefix}${cmd} Best Part Daniel Caesar\`\n` +
                    `> \`${usedPrefix}${cmd} Bertaut Nadin Amizah | auto | 2:43 | 60\`\n\n` +
                    `*2. Mode Manual (Custom Lirik + Reply Audio/Foto):*\n` +
                    `> \`${usedPrefix}${cmd} manual <judul> | <artis> | <baris1; baris2; baris3> | [warna/auto] | [durasi 5-60] | [mulai MM:SS]\`\n` +
                    `> Contoh:\n` +
                    `> \`${usedPrefix}${cmd} manual Best Part | Daniel Caesar | If life is a movie; then you're the best part | navy | 20 | 0:45\`\n\n` +
                    `*🎨 Pilihan Warna:* \`auto\` (ikut warna cover), \`gelap\`, \`terang\`, \`hitam\`, \`putih\`, \`biru\`, \`navy\`, \`hijau\`, \`merah\`, \`ungu\`, \`pink\`, atau hex \`#1e293b\`.`
                );
            }
            return Reply(
                `\`🎵 SPOTIFY LYRIC CARD MAKER\`\n\n` +
                `*1. Mode Otomatis (Metadata & Cover dari Spotify):*\n` +
                `> \`${usedPrefix}${cmd} <judul lagu> | [potongan lirik / auto] | [warna/auto]\`\n` +
                `> Contoh:\n` +
                `> \`${usedPrefix}${cmd} Best Part Daniel Caesar | If life is a movie, then you're the best part | putih\`\n` +
                `> \`${usedPrefix}${cmd} Bertaut Nadin Amizah | auto | auto\`\n\n` +
                `*2. Mode Manual (Custom Bebas + Opsional Reply Foto):*\n` +
                `> \`${usedPrefix}${cmd} manual <judul> | <artis> | <teks lirik> | [warna/auto]\`\n` +
                `> Contoh:\n` +
                `> \`${usedPrefix}${cmd} manual Best Part (feat. H.E.R.) | Daniel Caesar | If life is a movie, then you're the best part | auto\`\n\n` +
                `*🎨 Pilihan Warna:* \`auto\` (ikut warna cover), \`putih\`, \`hitam\`, \`biru\`, \`hijau\`, \`merah\`, \`ungu\`, \`pink\`, atau hex \`#EAECE9\`.`
            );
        }

        await Dinz.sendMessage(m.chat, { react: { text: isCodeMode ? '💻' : (isVideoMode ? '🎬' : '🎵'), key: m.key } }).catch(() => {});

        const q = m.quoted ? m.quoted : m;
        const qMime = String((q.msg || q).mimetype || '').toLowerCase();
        let attachedPhotoBuf = null;
        let attachedAudioPath = null;

        if (/image/i.test(qMime) && typeof q.download === 'function') {
            attachedPhotoBuf = await q.download().catch(() => null);
        } else if (isVideoMode && (/audio|video/i.test(qMime)) && typeof q.download === 'function') {
            const aBuf = await q.download().catch(() => null);
            if (aBuf && aBuf.length > 500) {
                fs.mkdirSync(TMP_DIR, { recursive: true });
                attachedAudioPath = path.join(TMP_DIR, `lvid_in_${crypto.randomBytes(4).toString('hex')}.bin`);
                fs.writeFileSync(attachedAudioPath, aBuf);
            }
        }

        const isManual = /^manual\b/i.test(raw);
        const cleanBody = isManual ? raw.replace(/^manual\s*/i, '').trim() : raw;
        const parts = cleanBody.split('|').map((s) => s.trim());

        let downloadedAudio = null;
        try {
            if (!isVideoMode) {
                let title = '';
                let artist = '';
                let lyricsText = '';
                let bgColor = 'auto';
                let coverBuffer = attachedPhotoBuf;

                if (isManual) {
                    title = parts[0] || 'Untitled';
                    artist = parts[1] || 'Unknown Artist';
                    lyricsText = (parts[2] || '').replace(/;/g, '\n').trim();
                    bgColor = parts[3] || 'auto';
                    if (!lyricsText) return Reply(`❌ Masukkan teks lirik pada mode manual. Ketik \`${usedPrefix}${cmd}\` untuk contoh.`);
                    if (!coverBuffer) {
                        const hit = await wrappedSvc.searchSpotifyTrack(`${title} ${artist}`).catch(() => null);
                        if (hit?.albumCover) coverBuffer = await lyricMaker.fetchBuffer(hit.albumCover).catch(() => null);
                    }
                } else {
                    const query = parts[0];
                    const customLyric = parts[1] && parts[1].toLowerCase() !== 'auto' ? parts[1].replace(/;/g, '\n') : '';
                    bgColor = parts[2] || 'auto';

                    if (customLyric) {
                        const hit = await wrappedSvc.searchSpotifyTrack(query);
                        title = hit.title;
                        artist = hit.artist;
                        lyricsText = customLyric;
                        if (!coverBuffer && hit.albumCover) {
                            coverBuffer = await lyricMaker.fetchBuffer(hit.albumCover).catch(() => null);
                        }
                    } else {
                        const bundle = await lyricMaker.resolveAutoSongBundle(query, { durationSec: 16 });
                        title = bundle.title;
                        artist = bundle.artist;
                        if (!coverBuffer) coverBuffer = bundle.coverBuffer;
                        if (bundle.syncedSlice.length) {
                            lyricsText = bundle.syncedSlice.slice(0, 4).map((x) => x.text).join('\n');
                        } else if (bundle.plainLyrics) {
                            lyricsText = bundle.plainLyrics.split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 4).join('\n');
                        } else {
                            throw new Error('Lirik tidak ditemukan. Coba masukkan potongan lirik manual setelah tanda |.');
                        }
                    }
                }

                const pngBuf = await lyricMaker.renderLyricCardBuffer({
                    title,
                    artist,
                    lyricsText,
                    coverBuffer,
                    bgColor
                });

                await Dinz.sendMessage(m.chat, {
                    image: pngBuf,
                    caption:
                        `\`🎵 SPOTIFY LYRIC CARD\`\n` +
                        `> ◦ *Lagu :* ${title} — ${artist}\n` +
                        `> ◦ *Latar :* ${bgColor}`
                }, { quoted: m });

                addLimit(m.sender, isCreator);
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                return true;
            }

            Reply(
                isCodeMode
                    ? '⏳ Merender video lirik style coding 60FPS + studio audio, mohon tunggu sebentar...'
                    : '⏳ Merender video animasi lirik + studio audio, mohon tunggu sebentar...'
            );

            let title = '';
            let artist = '';
            let coverBuffer = attachedPhotoBuf;
            let syncedLines = [];
            let bgColor = 'auto';
            let audioStartSec = 0;
            let durationSec = 16;

            if (isManual) {
                title = parts[0] || 'Untitled';
                artist = parts[1] || 'Unknown Artist';
                const rawLines = (parts[2] || '').split(/[;\n]+/).map((s) => s.trim()).filter(Boolean);
                bgColor = parts[3] || 'auto';
                durationSec = Math.max(5, Math.min(60, Number(parts[4]) || 16));
                const manualStart = lyricMaker.parseTimeToSeconds(parts[5]);
                if (!rawLines.length) return Reply(`❌ Masukkan minimal 1 baris lirik dipisah titik koma (;). Ketik \`${usedPrefix}${cmd}\` untuk contoh.`);

                const step = durationSec / rawLines.length;
                syncedLines = rawLines.map((ln, idx) => ({ time: idx * step, text: ln }));

                let targetDurationSec = null;
                if (!coverBuffer) {
                    const hit = await wrappedSvc.searchSpotifyTrack(`${title} ${artist}`).catch(() => null);
                    if (hit?.albumCover) coverBuffer = await lyricMaker.fetchBuffer(hit.albumCover).catch(() => null);
                    if (hit?.durationMs) targetDurationSec = Math.round(hit.durationMs / 1000);
                }
                if (!attachedAudioPath) {
                    downloadedAudio = await lyricMaker.downloadAudioForLyricVideo(`${title} ${artist}`, { targetDurationSec });
                    audioStartSec = manualStart !== null ? manualStart : 25;
                } else {
                    audioStartSec = manualStart !== null ? manualStart : 0;
                }
            } else {
                const query = parts[0];
                bgColor = parts[1] || 'auto';
                const startArg = lyricMaker.parseTimeToSeconds(parts[2]);
                durationSec = Math.max(5, Math.min(60, Number(parts[3]) || 16));

                const bundle = await lyricMaker.resolveAutoSongBundle(query, {
                    startSec: startArg,
                    durationSec
                });
                if (!bundle.syncedSlice.length) {
                    throw new Error(`Lirik lagu tidak ditemukan di Musixmatch. Gunakan mode manual: ${usedPrefix}${cmd} manual judul | artis | baris1; baris2`);
                }
                title = bundle.title;
                artist = bundle.artist;
                if (!coverBuffer) coverBuffer = bundle.coverBuffer;
                syncedLines = bundle.syncedSlice;
                audioStartSec = bundle.audioStartSec;
                durationSec = bundle.durationSec;

                if (!attachedAudioPath) {
                    downloadedAudio = await lyricMaker.downloadAudioForLyricVideo(`${title} ${artist}`, {
                        targetDurationSec: bundle.targetDurationSec
                    });
                } else if (startArg !== null) {
                    audioStartSec = startArg;
                } else {
                    audioStartSec = 0;
                }
            }

            const finalAudioPath = attachedAudioPath || downloadedAudio?.filePath || null;
            const renderFn = isCodeMode ? lyricMaker.renderCodingLyricVideoBuffer : lyricMaker.renderLyricVideoBuffer;
            const mp4Buf = await renderFn({
                title,
                artist,
                coverBuffer,
                syncedLines,
                audioFilePath: finalAudioPath,
                audioStartSec,
                durationSec,
                bgColor
            });

            await Dinz.sendMessage(m.chat, {
                video: mp4Buf,
                mimetype: 'video/mp4',
                caption:
                    `${isCodeMode ? '`💻 CODING LYRIC VIDEO 60FPS`' : '`🎬 SPOTIFY LYRIC VIDEO`'}\n` +
                    `> ◦ *Lagu :* ${title} — ${artist}\n` +
                    `> ◦ *Mulai :* ${lyricMaker.formatSecondsToMMSS(audioStartSec)} | *Durasi :* ${durationSec}d | *Latar :* ${bgColor}`
            }, { quoted: m });

            addLimit(m.sender, isCreator);
            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
        } catch (err) {
            console.error('[lyric-maker]', err?.message || err);
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
            return Reply(`❌ Gagal membuat ${isCodeMode ? 'video lirik coding' : (isVideoMode ? 'video lirik' : 'kartu lirik')}: ${err?.message || err}`);
        } finally {
            if (attachedAudioPath) {
                try { fs.unlinkSync(attachedAudioPath); } catch (_) {}
            }
            if (downloadedAudio?.cleanup && downloadedAudio?.filePath) {
                try { fs.unlinkSync(downloadedAudio.filePath); } catch (_) {}
            }
        }
        return true;
    }
};
