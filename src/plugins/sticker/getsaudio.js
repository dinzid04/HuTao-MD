/**
 * Ambil Music / Sound dari Sticker Audio (HuTao - MD)
 * Mendukung Audio Sticker yang dibuat lewat .saudio maupun yang masuk dari chat!
 */

const fs = require('fs');
const path = require('path');
const { randomBytes } = require('crypto');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
const stickerAudio = require('../../services/sticker-audio');
const { runFfmpegFile } = require('../audio/_helper');

async function streamToBuffer(stream) {
    const chunks = [];
    for await (const c of stream) chunks.push(c);
    return Buffer.concat(chunks);
}

module.exports = {
    name: 'getsaudio',
    category: 'sticker',
    menuCommands: ['getsaudio', 'ambilsound'],
    commands: ['getsaudio', 'ambilsound', 'soundstiker', 'stikertoaudio', 'stikertomp3', 'saudio2mp3'],

    async execute(ctx) {
        const { Dinz, m, text, isCreator, Reply, checkLimit, addLimit, usedPrefix = '.' } = ctx;
        if (checkLimit(m.sender, isCreator)) return Reply(global.mess.limit);

        if (!m.quoted) {
            return Reply(
                `🎵 *Ambil Sound / Musik dari Sticker Audio*\n` +
                `> Reply *Sticker Audio* lalu ketik \`${usedPrefix}getsaudio\` (hasil MP3)\n` +
                `> Tambah \`vn\` untuk hasil Voice Note: \`${usedPrefix}getsaudio vn\``
            );
        }

        const wantVn = /\b(vn|ptt|voicenote)\b/i.test(String(text || ''));
        await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});

        try {
            let audioBuf = null;
            let sourceLabel = 'direct';

            // 1. Cek langsung dari service sticker-audio (store by msgId, stickerSha, & embedded audioMessage)
            if (typeof stickerAudio.findAudioForQuotedSticker === 'function') {
                const found = await stickerAudio.findAudioForQuotedSticker(m).catch(() => null);
                if (found?.audioBuf && Buffer.isBuffer(found.audioBuf) && found.audioBuf.length > 0) {
                    audioBuf = found.audioBuf;
                    sourceLabel = found.source || 'cache';
                } else if (found?.audioMsg) {
                    const stream = await downloadContentFromMessage(found.audioMsg, 'audio');
                    const buf = await streamToBuffer(stream);
                    if (buf.length > 0) {
                        audioBuf = buf;
                        sourceLabel = 'audio-node';
                    }
                }
            }

            // 2. Fallback: parse raw quoted container (audioStickerMessage / stickerMessage.audioMessage)
            if (!audioBuf && typeof stickerAudio.extractAudioFromStickerContainer === 'function') {
                const qRaw = stickerAudio.getQuotedRawMessage(m);
                const audioMsg = stickerAudio.extractAudioFromStickerContainer(qRaw);
                if (audioMsg && (audioMsg.mediaKey || audioMsg.url || audioMsg.directPath)) {
                    const stream = await downloadContentFromMessage(audioMsg, 'audio');
                    const buf = await streamToBuffer(stream);
                    if (buf.length > 0) {
                        audioBuf = buf;
                        sourceLabel = 'container';
                    }
                }
            }

            if (!audioBuf || !audioBuf.length) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(
                    `❌ Audio tidak ditemukan di stiker tersebut.\n` +
                    `> Pastikan yang di-reply adalah *Sticker Audio* (stiker yang memiliki suara/musik, bukan stiker biasa).`
                );
            }

            // Konversi via FFmpeg agar hasil MP3 / OGG Opus 100% kompatibel di semua HP
            const tmpDir = path.join(process.cwd(), 'tmp');
            if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });
            const uid = `${Date.now()}_${randomBytes(3).toString('hex')}`;
            const inFile = path.join(tmpDir, `gsa_in_${uid}.ogg`);
            const outFile = path.join(tmpDir, `gsa_out_${uid}.${wantVn ? 'ogg' : 'mp3'}`);

            let finalBuf = audioBuf;
            try {
                fs.writeFileSync(inFile, audioBuf);
                if (wantVn) {
                    await runFfmpegFile(['-y', '-i', inFile, '-vn', '-c:a', 'libopus', '-b:a', '64k', '-ar', '48000', '-ac', '1', outFile]);
                } else {
                    await runFfmpegFile(['-y', '-i', inFile, '-vn', '-c:a', 'libmp3lame', '-b:a', '192k', outFile]);
                }
                if (fs.existsSync(outFile) && fs.statSync(outFile).size > 0) {
                    finalBuf = fs.readFileSync(outFile);
                }
            } catch (_) {
                // Jika konversi gagal, kirim buffer asli langsung
            } finally {
                try { if (fs.existsSync(inFile)) fs.unlinkSync(inFile); } catch (_) {}
                try { if (fs.existsSync(outFile)) fs.unlinkSync(outFile); } catch (_) {}
            }

            if (wantVn) {
                await Dinz.sendMessage(
                    m.chat,
                    { audio: finalBuf, mimetype: 'audio/ogg; codecs=opus', ptt: true },
                    { quoted: m }
                );
            } else {
                await Dinz.sendMessage(
                    m.chat,
                    {
                        audio: finalBuf,
                        mimetype: 'audio/mpeg',
                        fileName: `sticker_sound_${Date.now()}.mp3`,
                        ptt: false
                    },
                    { quoted: m }
                );
            }

            addLimit(m.sender, isCreator);
            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
        } catch (err) {
            console.error('[getsaudio]', err?.message || err);
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
            return Reply(`❌ Gagal mengambil sound dari stiker:\n> ${err?.message || err}`);
        }
        return true;
    }
};
