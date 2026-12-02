/**
 * HD Video Upscaler up to 4K via FFmpeg (Aspect Ratio 100% Preserved!)
 * Commands: .hdvid [720p|1080p|2k|4k], .hdvideo, .4kvid
 */

const fs = require('fs');
const path = require('path');
const { randomBytes } = require('crypto');
const { spawn } = require('child_process');
const { resolveFfmpegBin } = require('../audio/_helper');

const PRESETS = {
    '720p': { longSide: 1280, crf: '21', label: 'HD 720p' },
    '1080p': { longSide: 1920, crf: '20', label: 'Full HD 1080p' },
    '2k': { longSide: 2560, crf: '19', label: 'QHD 2K' },
    '1440p': { longSide: 2560, crf: '19', label: 'QHD 2K' },
    '4k': { longSide: 3840, crf: '18', label: 'Ultra HD 4K' },
    '2160p': { longSide: 3840, crf: '18', label: 'Ultra HD 4K' }
};

function runFfmpegExec(args, timeoutMs = 240000) {
    const bin = typeof resolveFfmpegBin === 'function' ? resolveFfmpegBin() : 'ffmpeg';
    return new Promise((resolve, reject) => {
        const p = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
        let stderr = '';
        let timedOut = false;
        const timer = setTimeout(() => {
            timedOut = true;
            try { p.kill('SIGKILL'); } catch (_) {}
            reject(new Error(`Proses FFmpeg melewati batas waktu (${Math.round(timeoutMs / 1000)} detik). Coba video berdurasi lebih pendek atau kualitas 1080p/2k.`));
        }, timeoutMs);

        p.stderr.on('data', (d) => { stderr += d.toString(); });
        p.on('error', (err) => { clearTimeout(timer); reject(err); });
        p.on('close', (code) => {
            clearTimeout(timer);
            if (timedOut) return;
            if (code !== 0) return reject(new Error(stderr.slice(-350) || `ffmpeg exited ${code}`));
            resolve(stderr);
        });
    });
}

module.exports = {
    name: 'hdvideo',
    category: 'tools',
    menuCommands: ['hdvid', '4kvid'],
    commands: ['hdvid', 'hdvideo', '4kvid', 'upscalevid', 'vidhd'],

    async execute(ctx) {
        const { Dinz, m, command, args, quoted, qmsg, mime, isCreator, Reply, checkLimit, addLimit, usedPrefix = '.' } = ctx;
        if (checkLimit(m.sender, isCreator)) return Reply(global.mess.limit);

        const cmd = String(command || '').toLowerCase();
        const isVideo = /video/i.test(mime || '') || m.type === 'videoMessage' || m.quoted?.type === 'videoMessage';

        if (!isVideo) {
            return Reply(
                `🎞️ *HD Video Upscaler (Hingga 4K — Rasio Asli Utuh)*\n` +
                `> Reply atau kirim *video* dengan caption:\n` +
                `> ◦ \`${usedPrefix}hdvid\` (otomatis Full HD 1080p)\n` +
                `> ◦ \`${usedPrefix}hdvid 720p\` / \`1080p\` / \`2k\` / \`4k\`\n` +
                `> ◦ \`${usedPrefix}4kvid\` (langsung Ultra HD 4K)\n` +
                `> 💡 Rasio asli (portrait 9:16, landscape 16:9, square 1:1) 100% dipertahankan tanpa crop/gepeng!`
            );
        }

        const reqKey = String(args[0] || (cmd === '4kvid' ? '4k' : '1080p')).toLowerCase();
        const preset = PRESETS[reqKey] || PRESETS['1080p'];

        await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});

        const tmpDir = path.join(process.cwd(), 'tmp');
        if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });
        const uid = `${Date.now()}_${randomBytes(3).toString('hex')}`;
        const inFile = path.join(tmpDir, `hdv_in_${uid}.mp4`);
        const outFile = path.join(tmpDir, `hdv_out_${uid}.mp4`);

        try {
            const rawBuf = typeof qmsg?.download === 'function'
                ? await qmsg.download()
                : await Dinz.downloadMediaMessage(quoted || m);

            if (!Buffer.isBuffer(rawBuf) || !rawBuf.length) {
                throw new Error('Gagal mengunduh video sumber.');
            }
            if (rawBuf.length > 35 * 1024 * 1024) {
                throw new Error('Ukuran video sumber terlalu besar (maksimal 35 MB).');
            }

            fs.writeFileSync(inFile, rawBuf);

            // Pertahankan 100% rasio asli:
            // - Jika landscape/square (iw >= ih): lebar = longSide, tinggi = auto genap (-2)
            // - Jika portrait (ih > iw): tinggi = longSide, lebar = auto genap (-2)
            // + setsar=1 agar pixel aspect ratio normal + denoise ringan + sharpen lanczos
            const L = preset.longSide;
            const vf = [
                `scale=w='if(gte(iw,ih),${L},-2)':h='if(gte(iw,ih),-2,${L})':flags=lanczos`,
                'setsar=1',
                'hqdn3d=1.2:1.2:3.5:3.5',
                'unsharp=5:5:0.75:3:3:0.35',
                'eq=contrast=1.04:saturation=1.06'
            ].join(',');

            await runFfmpegExec([
                '-y',
                '-i', inFile,
                '-vf', vf,
                '-c:v', 'libx264',
                '-preset', 'veryfast',
                '-crf', preset.crf,
                '-pix_fmt', 'yuv420p',
                '-movflags', '+faststart',
                '-c:a', 'aac',
                '-b:a', '192k',
                outFile
            ], 240000);

            if (!fs.existsSync(outFile) || fs.statSync(outFile).size === 0) {
                throw new Error('FFmpeg tidak menghasilkan output video.');
            }

            const outBuf = fs.readFileSync(outFile);
            const sizeMb = (outBuf.length / (1024 * 1024)).toFixed(2);
            const caption =
                `✨ *HD Video Selesai (${preset.label})*\n` +
                `> ◦ *Rasio :* Asli 100% Utuh (Tanpa Crop/Stretch)\n` +
                `> ◦ *Ukuran :* ${sizeMb} MB`;

            // Jika hasil > 50MB kirim sebagai dokumen agar tidak dikompresi ulang oleh WA
            if (outBuf.length > 50 * 1024 * 1024) {
                await Dinz.sendMessage(
                    m.chat,
                    {
                        document: outBuf,
                        mimetype: 'video/mp4',
                        fileName: `HD_${reqKey}_${Date.now()}.mp4`,
                        caption
                    },
                    { quoted: m }
                );
            } else {
                await Dinz.sendMessage(
                    m.chat,
                    {
                        video: outBuf,
                        mimetype: 'video/mp4',
                        caption
                    },
                    { quoted: m }
                );
            }

            addLimit(m.sender, isCreator);
            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
        } catch (err) {
            console.error('[hdvideo]', err?.message || err);
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
            return Reply(`❌ Gagal memproses HD Video:\n> ${err?.message || err}`);
        } finally {
            try { if (fs.existsSync(inFile)) fs.unlinkSync(inFile); } catch (_) {}
            try { if (fs.existsSync(outFile)) fs.unlinkSync(outFile); } catch (_) {}
        }
        return true;
    }
};
