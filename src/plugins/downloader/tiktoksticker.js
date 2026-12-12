const axios = require('axios');
const fs = require('fs/promises');
const fsSync = require('fs');
const os = require('os');
const path = require('path');
const { randomBytes } = require('crypto');
const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);
const MAX_BYTES = 20971520;
const TIKTOK_STICKER_API = process.env.TIKTOK_STICKER_API || 'https://apiii-xrina.my.id/search/sticker-tiktok';
const activeJobs = new Set();
const USER_AGENTS = [
    'Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function resolveFfmpegBin() {
    if (process.env.FFMPEG_PATH && fsSync.existsSync(process.env.FFMPEG_PATH)) return process.env.FFMPEG_PATH;
    try {
        const inst = require('@ffmpeg-installer/ffmpeg');
        if (inst?.path && fsSync.existsSync(inst.path)) return inst.path;
    } catch (_) {}
    try {
        const st = require('ffmpeg-static');
        if (st && fsSync.existsSync(st)) return st;
    } catch (_) {}
    return 'ffmpeg';
}

function sniffImage(buf) {
    if (!buf || buf.length < 16) return null;
    const head = buf.subarray(0, 12).toString('latin1');
    if (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') return 'webp';
    if (buf[0] === 137 && buf[1] === 80 && buf[2] === 78 && buf[3] === 71) return 'png';
    if (buf[0] === 255 && buf[1] === 216) return 'jpeg';
    if (buf[0] === 71 && buf[1] === 73 && buf[2] === 70) return 'gif';
    const txt = buf.subarray(0, 64).toString('utf8').trim().toLowerCase();
    return txt.startsWith('{') || txt.startsWith('[') || txt.startsWith('<') ? 'text' : null;
}

function isWebp(buf) {
    return buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP';
}

function isAnimatedWebp(buf) {
    return isWebp(buf) && buf.includes(Buffer.from('ANIM')) && buf.includes(Buffer.from('ANMF'));
}

async function fetchJsonWithRetry(url, params = {}, attempt = 0) {
    try {
        const res = await axios.get(url, { params, timeout: 60000, validateStatus: (s) => s >= 200 && s < 500 });
        if (res.status !== 200 || !res.data) throw new Error(`API status ${res.status}.`);
        return res.data;
    } catch (err) {
        if (attempt < 2) {
            await sleep(1000 * (attempt + 1));
            return fetchJsonWithRetry(url, params, attempt + 1);
        }
        throw err;
    }
}

async function downloadStickerBuf(url, attempt = 0) {
    const ua = USER_AGENTS[attempt % USER_AGENTS.length];
    try {
        const res = await axios.get(url, {
            responseType: 'arraybuffer',
            timeout: 30000,
            maxContentLength: MAX_BYTES,
            maxBodyLength: MAX_BYTES,
            validateStatus: (s) => s >= 200 && s < 500,
            headers: {
                'User-Agent': ua,
                Accept: 'image/webp,image/apng,image/*,*/*;q=0.8',
                Referer: 'https://www.tiktok.com/',
                Origin: 'https://www.tiktok.com'
            }
        });
        if (res.status !== 200) throw new Error(`HTTP ${res.status} dari CDN TikTok.`);
        const buf = Buffer.from(res.data || []);
        const kind = sniffImage(buf);
        if (!kind || kind === 'text') throw new Error(`CDN mengembalikan non-gambar (${buf.length} byte).`);
        if (buf.length > MAX_BYTES) throw new Error('File > 20 MB.');
        return { buffer: buf, kind };
    } catch (err) {
        if (attempt < 4) {
            await sleep(Math.min(6000, 600 * (2 ** attempt)) + Math.floor(400 * Math.random()));
            return downloadStickerBuf(url, attempt + 1);
        }
        throw err;
    }
}

async function convertToStickerWebp(rawBuf) {
    const kind = sniffImage(rawBuf);
    if (!kind || kind === 'text') throw new Error('Bukan gambar valid.');
    const animated = kind === 'webp' && isAnimatedWebp(rawBuf);
    const ext = kind === 'webp' ? 'webp' : (kind === 'jpeg' ? 'jpg' : (kind === 'png' ? 'png' : 'gif'));
    const workDir = path.join(os.tmpdir(), `tt-sticker-${randomBytes(6).toString('hex')}`);
    await fs.mkdir(workDir, { recursive: true });
    const inFile = path.join(workDir, `in.${ext}`);
    const outFile = path.join(workDir, 'out.webp');
    const ffBin = resolveFfmpegBin();

    try {
        await fs.writeFile(inFile, rawBuf);
        const args = [
            '-y', '-nostdin', '-hide_banner', '-loglevel', 'error',
            '-i', inFile,
            ...(animated ? ['-t', '3'] : []),
            '-vf', 'scale=512:512:force_original_aspect_ratio=decrease:flags=lanczos,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000,format=rgba',
            '-an',
            '-c:v', animated ? 'libwebp_anim' : 'libwebp',
            ...(animated ? ['-loop', '0'] : []),
            '-lossless', '0', '-q:v', '68', '-compression_level', '5', '-preset', 'picture',
            outFile
        ];
        await execFileAsync(ffBin, args, { timeout: 60000, maxBuffer: 31457280 });
        const outBuf = await fs.readFile(outFile);
        if (!outBuf.length || !isWebp(outBuf)) throw new Error('Output WebP tidak valid.');
        return { buffer: outBuf, animated };
    } finally {
        await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
    }
}

async function processCandidate(item) {
    const errs = [];
    for (const u of [...new Set(item.urls)]) {
        try {
            const { buffer } = await downloadStickerBuf(u);
            return await convertToStickerWebp(buffer);
        } catch (err) {
            errs.push(err?.message || String(err));
        }
    }
    throw new Error(errs.join(' | ') || 'Gagal mengunduh stiker.');
}

async function editStatusMsg(Dinz, chat, key, text) {
    if (!key) return false;
    return Dinz.sendMessage(chat, { text, edit: key }).then(() => true).catch(() => false);
}

module.exports = {
    name: 'tiktoksticker',
    category: 'downloader',
    menuCommands: ['tiktoksticker', 'ttstiker'],
    commands: ['tiktoksticker', 'ttstiker', 'ttsticker', 'tiktokstiker'],

    async execute(ctx) {
        const { Dinz, m, text, isCreator, Reply, checkLimit, addLimit, usedPrefix = '.', botCtx } = ctx;
        if (checkLimit(m.sender, isCreator)) return Reply(global.mess.limit);

        const raw = String(text || '').trim();
        if (!raw) {
            return Reply(`📌 Contoh:\n> \`${usedPrefix}tiktoksticker https://vt.tiktok.com/ZSpwPuaHx/\``);
        }
        const match = raw.match(/https?:\/\/(?:www\.|vt\.|vm\.|m\.)?tiktok\.com\/[^\s]+/i);
        if (!match) {
            return Reply('❌ Link TikTok tidak valid.\nContoh: `https://vt.tiktok.com/ZSpwPuaHx/`');
        }
        const ttUrl = match[0];
        const jobKey = `${m.chat}:${m.sender}`;
        if (activeJobs.has(jobKey)) {
            return Reply('⏳ Proses TikTok sticker kamu sebelumnya masih berjalan.');
        }

        activeJobs.add(jobKey);
        await Dinz.sendMessage(m.chat, { react: { text: '🕒', key: m.key } }).catch(() => {});
        let statusMsg = null;

        try {
            statusMsg = await Reply('🔍 Mengambil stiker dari komentar TikTok...');
            const apiRes = await fetchJsonWithRetry(TIKTOK_STICKER_API, { url: ttUrl, limit: 60, pages: 100 });
            if (!apiRes?.status || !apiRes?.data?.stickers?.length) {
                throw new Error(apiRes?.message || 'Tidak ada stiker di komentar video TikTok ini.');
            }

            const data = apiRes.data;
            const seen = new Set();
            const items = [];
            for (const entry of data.stickers) {
                const st = entry?.sticker;
                if (!st || !st.sticker_id || seen.has(st.sticker_id)) continue;
                const urls = [st.animated_url, st.sticker_url, st.static_url].filter((u) => typeof u === 'string' && /^https?:\/\//i.test(u));
                if (urls.length) {
                    seen.add(st.sticker_id);
                    items.push({ id: st.sticker_id, urls, animated: Boolean(st.is_animated) });
                }
            }
            if (!items.length) throw new Error('Stiker ditemukan tetapi URL kosong.');

            const identity = botCtx?.getBotIdentity ? botCtx.getBotIdentity(Dinz) : {};
            const packname = data.video?.author ? `TikTok @${data.video.author}` : (identity.packname || global.packname || 'TikTok Sticker');
            const author = identity.namaOwner || global.namaOwner || 'DinzID';

            await editStatusMsg(Dinz, m.chat, statusMsg?.key, `✦ Ditemukan ${items.length} stiker unik.\n• Sumber: ${packname}\n• Status: mengonversi stiker...`);

            const results = [];
            let okCount = 0;
            let failCount = 0;
            let animCount = 0;
            let statCount = 0;
            let coverBuf = null;

            const capItems = items.slice(0, 30);
            for (let i = 0; i < capItems.length; i++) {
                try {
                    const { buffer, animated } = await processCandidate(capItems[i]);
                    results.push(buffer);
                    if (animated) animCount++; else statCount++;
                    if (!coverBuf) coverBuf = buffer;
                    okCount++;
                } catch (_) {
                    failCount++;
                }
                const idx = i + 1;
                if (idx % 4 === 0 || idx === capItems.length) {
                    await editStatusMsg(Dinz, m.chat, statusMsg?.key, `⏳ Memproses stiker (${idx}/${capItems.length})...\n• Berhasil: ${okCount} | Gagal: ${failCount}\n• Animasi: ${animCount} | Statis: ${statCount}`);
                }
                if (idx < capItems.length) await sleep(350);
            }

            if (!results.length) throw new Error('Tidak ada stiker yang berhasil diproses.');

            await editStatusMsg(Dinz, m.chat, statusMsg?.key, `📦 Mengunggah ${results.length} stiker sebagai Sticker Pack...`);
            const sendRes = await Dinz.sendStickerPack(m.chat, results, m, {
                packname,
                author,
                cover: coverBuf || results[0],
                name: data.video?.video_id || `tiktok_${Date.now()}`,
                publisher: author,
                description: data.video?.video_url || ttUrl
            });

            const doneText =
                `✅ *TikTok Sticker Selesai!*\n` +
                `> ◦ Paket : *${packname}*\n` +
                `> ◦ Berhasil : *${okCount}* (Animasi: ${animCount}, Statis: ${statCount})\n` +
                `> ◦ Gagal : *${failCount}*\n` +
                `> ◦ Pengiriman : *${sendRes?.mode === 'pack' ? '1 Sticker Pack' : `${sendRes?.count || okCount} Stiker`}*`;
            await editStatusMsg(Dinz, m.chat, statusMsg?.key, doneText) || await Reply(doneText);
            addLimit(m.sender, isCreator);
            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
        } catch (err) {
            const errText = `❌ Gagal mengambil stiker TikTok:\n> ${err?.message || err}`;
            await editStatusMsg(Dinz, m.chat, statusMsg?.key, errText) || await Reply(errText);
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
        } finally {
            activeJobs.delete(jobKey);
        }
        return true;
    }
};
