const stickerAudio = require('../../services/sticker-audio');
const { formatCard, toMono, toBoldSans, toSmallCaps } = require('../../utils/formatter');

module.exports = {
    name: 'saudio',
    category: 'sticker',
    commands: ['saudio', 'stickeraudio', 'stikeraudio', 'sa'],

    async execute(ctx) {
        const { Dinz, m, text, isCreator, Reply, botCtx, prefixMgr, usedPrefix, checkLimit, addLimit } = ctx;

        const pfx = prefixMgr ? prefixMgr.getDisplayPrefix(global.db?.settings) : usedPrefix;
        const rawText = (text || '').trim();
        const rawArg = rawText.toLowerCase();

        if (/^(reset|del|hapus|cancel|batal)$/.test(rawArg)) {
            stickerAudio.clearSession(m.sender);
            return Reply('🗑️ Sesi Sticker Audio dibatalkan.');
        }

        const staticOnly = /\b(static|statis|foto|img|diam|frame)\b/i.test(rawText);
        const fitMode = /\b(full|nocrop|asli|ori|original|fit)\b/i.test(rawText) ? 'full' : 'crop';

        // Parsing custom durasi audio (1-60 detik, default 20 detik): .saudio 15 / .saudio 30s / .saudio durasi 25 / .saudio full 12d
        let customDuration = null;
        const durMatch =
            rawText.match(/(?:durasi|dur|duration|sec|detik)\s*[:=]?\s*(\d{1,2})\b/i) ||
            rawText.match(/(?:^|\s)(\d{1,2})(?:\s*(?:s|sec|detik|d))?(?=\s|$)/i);
        if (durMatch && durMatch[1]) {
            const parsedDur = parseInt(durMatch[1], 10);
            if (Number.isFinite(parsedDur) && parsedDur >= 1) {
                customDuration = Math.max(1, Math.min(60, parsedDur));
            }
        }
        const audioDuration = customDuration || 20;
        const videoDuration = customDuration ? Math.max(1, Math.min(12, customDuration)) : 8;

        const identity = botCtx && typeof botCtx.getBotIdentity === 'function' ? botCtx.getBotIdentity(Dinz) : {};
        let packname = identity.packname || global.packname || global.botname || 'HuTao - MD';
        let author = identity.namaOwner || global.namaOwner || global.author || 'DinzID';

        // Opsional custom WM: .saudio pack|author (atau .saudio full 15s pack|author)
        const wmCandidate = rawText
            .replace(/\b(static|statis|foto|img|diam|frame|full|nocrop|asli|ori|original|fit|crop)\b/gi, '')
            .replace(/(?:durasi|dur|duration|sec|detik)\s*[:=]?\s*\d{1,2}\b/gi, '')
            .replace(/(?:^|\s)\d{1,2}(?:s|sec|detik|d)?(?=\s|$)/gi, '')
            .trim();
        if (wmCandidate && wmCandidate.includes('|')) {
            const parts = wmCandidate.split('|');
            if (parts[0].trim()) packname = parts[0].trim();
            if (parts[1].trim()) author = parts[1].trim();
        }

        const helpText = formatCard({
            icon: '🎵',
            title: 'STICKER AUDIO (ANDROID & iOS)',
            body:
                `${toSmallCaps('ubah video ber-audio atau foto + audio menjadi stiker bersuara')}\n\n` +
                `*${toBoldSans('Pilihan Rasio & Durasi (Default: Crop 1:1 • 20d)')}*\n` +
                `◦ ${toMono(`${pfx}saudio`)} : Langsung crop 1:1 penuh (default 20 detik)\n` +
                `◦ ${toMono(`${pfx}saudio 15`)} / ${toMono(`${pfx}saudio 30s`)} : Custom durasi audio (1–60 detik)\n` +
                `◦ ${toMono(`${pfx}saudio full`)} / ${toMono(`${pfx}saudio asli`)} : Pakai rasio asli media tanpa terpotong\n` +
                `◦ ${toMono(`${pfx}saudio foto 25s`)} : Visual diam + durasi 25 detik\n` +
                `◦ ${toMono(`${pfx}saudio full 15s pack|author`)} : Rasio asli + durasi 15d + custom WM\n\n` +
                `*${toBoldSans('Cara Pakai')}*\n` +
                `◦ *1 Langkah:* Reply/kirim video ber-audio dengan ${toMono(`${pfx}saudio [durasi]`)}\n` +
                `◦ *2 Media:* Reply audio/VN lalu kirim gambar dengan ${toMono(`${pfx}saudio [durasi]`)}\n` +
                `◦ *2 Langkah:* Reply gambar (${toMono(`${pfx}saudio`)}) -> lalu reply audio/VN (${toMono(`${pfx}saudio 15s`)})`,
            footer: `WM: ${packname} • Durasi: ${audioDuration}d • ${pfx}saudio reset untuk batal`
        });

        const quotedRaw = stickerAudio.getQuotedRawMessage(m);
        const [qMedia, curMedia] = await Promise.all([
            stickerAudio.extractMediaFromRawMessage(quotedRaw).catch(() => null),
            stickerAudio.extractMediaFromRawMessage(m.message).catch(() => null)
        ]);

        let audioBuf = null;
        let visualBuf = null;
        let videoMedia = null;
        for (const item of [qMedia, curMedia]) {
            if (!item) continue;
            if (item.kind === 'audio' && !audioBuf) audioBuf = item.buf;
            else if (item.kind === 'visual' && !visualBuf) visualBuf = item.buf;
            else if (item.kind === 'video' && !videoMedia) videoMedia = item;
        }

        let videoNoAudioNotice = false;
        if (videoMedia) {
            if (videoMedia.seconds > 60) {
                return Reply('❌ Durasi video terlalu panjang! Maksimal *60 detik* untuk Sticker Audio.');
            }
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                const extracted = await stickerAudio.extractFromVideo(videoMedia.buf, {
                    staticOnly,
                    fitMode,
                    maxDuration: videoDuration,
                    maxAudioDuration: audioDuration
                });
                if (!visualBuf && extracted.visualBuf) {
                    visualBuf = extracted.visualBuf;
                }
                if (!audioBuf && extracted.hasAudio) {
                    audioBuf = extracted.audioBuf;
                } else if (!audioBuf && !extracted.hasAudio) {
                    videoNoAudioNotice = true;
                }
            } catch (vErr) {
                console.error('saudio video extract error:', vErr?.message || vErr);
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal memproses video untuk Sticker Audio:\n${String(vErr?.message || vErr).slice(0, 260)}`);
            }
        }

        const saved = stickerAudio.getSession(m.sender) || { audioBuf: null, visualBuf: null, customDuration: null };
        if (audioBuf) saved.audioBuf = audioBuf;
        if (visualBuf) saved.visualBuf = visualBuf;
        if (customDuration) saved.customDuration = customDuration;
        const finalAudioDuration = customDuration || saved.customDuration || 20;

        if (saved.audioBuf && saved.visualBuf) {
            if (checkLimit(m.sender, isCreator)) return Reply(global.mess.limit);
            stickerAudio.clearSession(m.sender);
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                await stickerAudio.sendStickerAudio(Dinz, m.chat, saved.audioBuf, saved.visualBuf, {
                    packname,
                    author,
                    fitMode,
                    maxAudioDuration: finalAudioDuration
                });
                addLimit(m.sender, isCreator);
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            } catch (err) {
                console.error('saudio error:', err?.message || err);
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal membuat Sticker Audio:\n${String(err?.message || err).slice(0, 300)}`);
            }
            return true;
        }

        if (saved.audioBuf || saved.visualBuf) {
            stickerAudio.setSession(m.sender, saved);
            if (videoNoAudioNotice && saved.visualBuf) {
                return Reply(`⚠️ Video tersebut tidak memiliki track audio.\nVisual stiker dari video sudah disimpan — sekarang kirim atau reply *audio/VN* dengan *${pfx}saudio*.\n⏳ Sesi berlaku 5 menit.`);
            }
            if (saved.audioBuf) {
                return Reply(`✅ Audio tersimpan.\nSekarang kirim atau reply *gambar/stiker/video* dengan *${pfx}saudio*.\n⏳ Sesi berlaku 5 menit.`);
            }
            return Reply(`✅ Gambar/stiker tersimpan.\nSekarang kirim atau reply *audio/VN* dengan *${pfx}saudio*.\n⏳ Sesi berlaku 5 menit.`);
        }

        return Reply(helpText);
    }
};
