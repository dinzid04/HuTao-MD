const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const axios = require('axios');
const wrappedSvc = require('./spotify-wrapped');
const musixmatch = require('./musixmatch');
const ytdlp = require('./ytdlp');

let ytSearch = null;
try { ytSearch = require('yt-search'); } catch (_) {}

let canvasMod = null;
try { canvasMod = require('canvas'); } catch (_) {}

let sharpMod = null;
try { sharpMod = require('sharp'); } catch (_) {}

const FONTS_DIR = path.join(process.cwd(), 'assets', 'wrapped', 'fonts');
const TMP_DIR = path.join(process.cwd(), 'tmp');
const FONT_STACK = '"SpotifyCircular", "DejaVu Sans", "Liberation Sans", Arial, sans-serif';

let fontLoaded = false;
function ensureFont() {
    if (!canvasMod) {
        try { canvasMod = require('canvas'); } catch (_) {}
    }
    if (!sharpMod) {
        try { sharpMod = require('sharp'); } catch (_) {}
    }
    if (fontLoaded || !canvasMod || typeof canvasMod.registerFont !== 'function') return;
    const ttf = path.join(FONTS_DIR, 'SpotifyCircular-Medium.ttf');
    if (fs.existsSync(ttf)) {
        try {
            canvasMod.registerFont(ttf, { family: 'SpotifyCircular' });
            fontLoaded = true;
        } catch (_) {}
    }
}

const NAMED_BG = {
    putih: '#EAECE9',
    white: '#EAECE9',
    terang: '#EAECE9',
    light: '#EAECE9',
    hitam: '#121212',
    black: '#121212',
    gelap: '#161B26',
    dark: '#161B26',
    biru: '#1D3557',
    blue: '#1D3557',
    navy: '#14213D',
    hijau: '#1B4332',
    green: '#1B4332',
    merah: '#6A1B1A',
    red: '#6A1B1A',
    maroon: '#4A151B',
    ungu: '#3C1642',
    purple: '#3C1642',
    pink: '#882D51',
    coklat: '#3E2723',
    brown: '#3E2723',
    abu: '#2B2D31',
    gray: '#2B2D31',
    oranye: '#8C3B14',
    orange: '#8C3B14',
    kuning: '#D9A726',
    yellow: '#D9A726'
};

function hexToRgb(hex) {
    const clean = String(hex || '').replace(/^#/, '').trim();
    if (/^[0-9a-f]{3}$/i.test(clean)) {
        const exp = clean.split('').map((c) => c + c).join('');
        return { r: parseInt(exp.slice(0, 2), 16), g: parseInt(exp.slice(2, 4), 16), b: parseInt(exp.slice(4, 6), 16) };
    }
    if (/^[0-9a-f]{6}$/i.test(clean)) {
        return { r: parseInt(clean.slice(0, 2), 16), g: parseInt(clean.slice(2, 4), 16), b: parseInt(clean.slice(4, 6), 16) };
    }
    return null;
}

function rgbToHex(r, g, b) {
    const c = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
    return `#${c(r)}${c(g)}${c(b)}`;
}

function luminance(r, g, b) {
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function mixRgb(a, b, t) {
    return {
        r: Math.round(a.r + (b.r - a.r) * t),
        g: Math.round(a.g + (b.g - a.g) * t),
        b: Math.round(a.b + (b.b - a.b) * t)
    };
}

function sanitizeText(str) {
    return String(str || '')
        .normalize('NFKC')
        .replace(/[\u200B-\u200F\u202A-\u202E\uFE00-\uFE0F\u2060\uFEFF]/g, '')
        .replace(/[“”„]/g, '"')
        .replace(/[‘’‚]/g, "'")
        .replace(/[–—]/g, '-')
        .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, '')
        .trim();
}

async function fetchBuffer(src) {
    if (!src) return null;
    if (Buffer.isBuffer(src)) return src;
    if (typeof src === 'string' && /^https?:\/\//i.test(src)) {
        const res = await axios.get(src, { responseType: 'arraybuffer', timeout: 15000, headers: { 'User-Agent': 'Mozilla/5.0' } });
        return Buffer.from(res.data);
    }
    return null;
}

async function extractDominantRgb(imgObj, imgBuf) {
    if (canvasMod && imgObj) {
        try {
            const c = canvasMod.createCanvas(24, 24);
            const ctx = c.getContext('2d');
            ctx.drawImage(imgObj, 0, 0, 24, 24);
            const data = ctx.getImageData(0, 0, 24, 24).data;
            let rSum = 0;
            let gSum = 0;
            let bSum = 0;
            let count = 0;
            for (let i = 0; i < data.length; i += 4) {
                const r = data[i];
                const g = data[i + 1];
                const b = data[i + 2];
                const mx = Math.max(r, g, b);
                const mn = Math.min(r, g, b);
                const weight = 1 + ((mx - mn) / 255) * 1.6;
                rSum += r * weight;
                gSum += g * weight;
                bSum += b * weight;
                count += weight;
            }
            if (count > 0) {
                return { r: Math.round(rSum / count), g: Math.round(gSum / count), b: Math.round(bSum / count) };
            }
        } catch (_) {}
    }
    if (sharpMod && imgBuf) {
        try {
            const stats = await sharpMod(imgBuf).stats();
            if (stats?.dominant) return stats.dominant;
        } catch (_) {}
    }
    return { r: 34, g: 46, b: 80 };
}

function buildPalette(baseRgb, bgChoice = 'auto', forVideo = false) {
    const choice = String(bgChoice || 'auto').toLowerCase().trim();
    let rgb = baseRgb || { r: 34, g: 46, b: 80 };
    if (choice && choice !== 'auto') {
        const mapped = NAMED_BG[choice] || choice;
        const parsed = hexToRgb(mapped);
        if (parsed) rgb = parsed;
    } else if (forVideo) {
        const lum = luminance(rgb.r, rgb.g, rgb.b);
        if (lum > 0.55) {
            rgb = mixRgb(rgb, { r: 16, g: 20, b: 30 }, 0.55);
        } else if (lum < 0.14) {
            rgb = mixRgb(rgb, { r: 42, g: 52, b: 78 }, 0.35);
        }
    }

    const lum = luminance(rgb.r, rgb.g, rgb.b);
    const isLight = lum > 0.62;
    const bgTop = forVideo ? mixRgb(rgb, { r: 255, g: 255, b: 255 }, isLight ? 0.06 : 0.12) : rgb;
    const bgBottom = forVideo ? mixRgb(rgb, { r: 0, g: 0, b: 0 }, isLight ? 0.08 : 0.38) : mixRgb(rgb, { r: 0, g: 0, b: 0 }, 0.04);

    return {
        isLight,
        bgHex: rgbToHex(rgb.r, rgb.g, rgb.b),
        bgTopHex: rgbToHex(bgTop.r, bgTop.g, bgTop.b),
        bgBottomHex: rgbToHex(bgBottom.r, bgBottom.g, bgBottom.b),
        textMain: isLight ? '#232323' : '#FFFFFF',
        textSub: isLight ? 'rgba(35,35,35,0.72)' : 'rgba(255,255,255,0.72)',
        textDim: isLight ? 'rgba(35,35,35,0.34)' : 'rgba(255,255,255,0.38)',
        textPrev: isLight ? 'rgba(35,35,35,0.22)' : 'rgba(255,255,255,0.22)',
        logoColor: isLight ? '#3C403D' : '#FFFFFF'
    };
}

function drawRoundedRectPath(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
}

function drawCoverRounded(ctx, img, x, y, size, radius) {
    ctx.save();
    drawRoundedRectPath(ctx, x, y, size, size, radius);
    ctx.clip();
    if (img) {
        const iw = img.width || 1;
        const ih = img.height || 1;
        const sc = Math.max(size / iw, size / ih);
        const sw = size / sc;
        const sh = size / sc;
        ctx.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, x, y, size, size);
    } else {
        ctx.fillStyle = 'rgba(128,128,128,0.35)';
        ctx.fillRect(x, y, size, size);
    }
    ctx.restore();
}

function drawSpotifyLogo(ctx, x, y, iconSize, color, bgFill) {
    const r = iconSize / 2;
    const cx = x + r;
    const cy = y + r;

    ctx.save();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = bgFill;
    ctx.lineCap = 'round';

    const arcs = [
        { dy: -r * 0.24, span: r * 0.56, bend: -r * 0.14, lw: iconSize * 0.095 },
        { dy: r * 0.03, span: r * 0.48, bend: -r * 0.11, lw: iconSize * 0.085 },
        { dy: r * 0.27, span: r * 0.4, bend: -r * 0.08, lw: iconSize * 0.075 }
    ];
    for (const a of arcs) {
        ctx.lineWidth = a.lw;
        ctx.beginPath();
        ctx.moveTo(cx - a.span, cy + a.dy);
        ctx.quadraticCurveTo(cx, cy + a.dy + a.bend, cx + a.span, cy + a.dy + a.lw * 0.35);
        ctx.stroke();
    }

    const labelSize = Math.round(iconSize * 0.64);
    ctx.fillStyle = color;
    ctx.font = `700 ${labelSize}px ${FONT_STACK}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = color;
    ctx.lineWidth = labelSize * 0.03;
    ctx.strokeText('Spotify', x + iconSize + iconSize * 0.28, cy + 1);
    ctx.fillText('Spotify', x + iconSize + iconSize * 0.28, cy + 1);
    ctx.restore();
}

function wrapCanvasLines(ctx, text, maxWidth, fontStr) {
    ctx.font = fontStr;
    const paragraphs = sanitizeText(text).split(/\n+/);
    const out = [];
    for (const para of paragraphs) {
        const words = para.split(/\s+/).filter(Boolean);
        let cur = '';
        for (const w of words) {
            const test = cur ? `${cur} ${w}` : w;
            if (ctx.measureText(test).width <= maxWidth) {
                cur = test;
            } else {
                if (cur) out.push(cur);
                cur = w;
            }
        }
        if (cur) out.push(cur);
    }
    return out;
}

function drawBoldText(ctx, text, x, y, fontSize, color, strokeRatio = 0.032) {
    ctx.font = `800 ${fontSize}px ${FONT_STACK}`;
    ctx.fillStyle = color;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    if (strokeRatio > 0) {
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = fontSize * strokeRatio;
        ctx.lineJoin = 'round';
        ctx.strokeText(text, x, y);
        ctx.restore();
    }
    ctx.fillText(text, x, y);
}

async function renderLyricCardBuffer({ title, artist, lyricsText, coverBuffer, bgColor = 'auto' }) {
    ensureFont();
    if (!canvasMod) {
        throw new Error('Modul canvas belum terpasang di server.');
    }

    const coverImg = coverBuffer ? await canvasMod.loadImage(coverBuffer).catch(() => null) : null;
    const domRgb = await extractDominantRgb(coverImg, coverBuffer);
    const pal = buildPalette(domRgb, bgColor, false);

    const W = 1080;
    const padX = 92;
    const padTop = 86;
    const coverSize = 128;
    const maxLyricW = W - padX * 2;

    const tmpC = canvasMod.createCanvas(10, 10);
    const tmpCtx = tmpC.getContext('2d');
    const cleanLyrics = sanitizeText(lyricsText || 'If life is a movie, then you\'re the best part');
    const rawLines = wrapCanvasLines(tmpCtx, cleanLyrics, maxLyricW, `800 66px ${FONT_STACK}`);
    const fontSize = rawLines.length > 6 ? 50 : (rawLines.length > 4 ? 58 : 66);
    const lines = wrapCanvasLines(tmpCtx, cleanLyrics, maxLyricW, `800 ${fontSize}px ${FONT_STACK}`).slice(0, 10);
    const lineH = Math.round(fontSize * 1.24);

    const headerBottom = padTop + coverSize;
    const lyricsStartY = headerBottom + 96;
    const lyricsBlockH = lines.length * lineH;
    const logoSize = 68;
    const logoY = lyricsStartY + lyricsBlockH + 92;
    const H = Math.max(820, logoY + logoSize + 88);

    const canvas = canvasMod.createCanvas(W, H);
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;

    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, pal.bgTopHex);
    grad.addColorStop(1, pal.bgBottomHex);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    drawCoverRounded(ctx, coverImg, padX, padTop, coverSize, 16);

    const titleX = padX + coverSize + 36;
    const maxHeadW = W - titleX - padX;
    const cleanTitle = sanitizeText(title || 'Unknown Title');
    const cleanArtist = sanitizeText(artist || 'Unknown Artist');

    ctx.font = `700 44px ${FONT_STACK}`;
    let dispTitle = cleanTitle;
    while (dispTitle.length > 3 && ctx.measureText(dispTitle).width > maxHeadW) {
        dispTitle = dispTitle.slice(0, -1);
    }
    if (dispTitle !== cleanTitle) dispTitle += '...';
    drawBoldText(ctx, dispTitle, titleX, padTop + 14, 44, pal.textMain, 0.025);

    ctx.font = `500 35px ${FONT_STACK}`;
    ctx.fillStyle = pal.textSub;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    let dispArtist = cleanArtist;
    while (dispArtist.length > 3 && ctx.measureText(dispArtist).width > maxHeadW) {
        dispArtist = dispArtist.slice(0, -1);
    }
    if (dispArtist !== cleanArtist) dispArtist += '...';
    ctx.fillText(dispArtist, titleX, padTop + 74);

    lines.forEach((ln, idx) => {
        drawBoldText(ctx, ln, padX, lyricsStartY + idx * lineH, fontSize, pal.textMain, 0.032);
    });

    drawSpotifyLogo(ctx, padX, logoY, logoSize, pal.logoColor, pal.bgBottomHex);

    return canvas.toBuffer('image/png');
}

function parseTimeToSeconds(input) {
    if (input === undefined || input === null || input === '') return null;
    if (typeof input === 'number') return Number.isFinite(input) ? Math.max(0, input) : null;
    const raw = String(input).trim();
    if (!raw || /^auto$/i.test(raw)) return null;
    if (raw.includes(':')) {
        const parts = raw.split(':').map((p) => Number(p.trim()));
        if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
        if (parts.length === 2) return parts[0] * 60 + parts[1];
        if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
        return null;
    }
    const n = Number(raw.replace(/s$/i, ''));
    return Number.isFinite(n) && n >= 0 ? n : null;
}

function formatSecondsToMMSS(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function easeOutCubic(t) {
    const x = Math.max(0, Math.min(1, t));
    return 1 - Math.pow(1 - x, 3);
}

function easeOutExpo(t) {
    const x = Math.max(0, Math.min(1, t));
    return x >= 1 ? 1 : 1 - Math.pow(2, -10 * x);
}

function drawProgressiveLine(ctx, text, x, y, fontSize, progress, colorBright, colorDim) {
    ctx.save();
    drawBoldText(ctx, text, x, y, fontSize, colorDim, 0.028);

    const p = Math.max(0, Math.min(1, progress));
    if (p > 0.005) {
        ctx.font = `800 ${fontSize}px ${FONT_STACK}`;
        const totalW = ctx.measureText(text).width + fontSize * 0.15;
        const clipW = totalW * p;
        ctx.beginPath();
        ctx.rect(x - 6, y - 10, clipW + 12, fontSize * 1.45);
        ctx.clip();
        drawBoldText(ctx, text, x, y, fontSize, colorBright, 0.032);
    }
    ctx.restore();
}

function getFfmpegBin() {
    if (process.env.FFMPEG_PATH && fs.existsSync(process.env.FFMPEG_PATH)) return process.env.FFMPEG_PATH;
    try {
        const inst = require('@ffmpeg-installer/ffmpeg');
        if (inst?.path && fs.existsSync(inst.path)) return inst.path;
    } catch (_) {}
    return 'ffmpeg';
}

function scoreYoutubeCandidate(v, targetDurationSec) {
    let score = 0;
    const title = String(v?.title || '').toLowerCase();
    const author = String(v?.author?.name || '').toLowerCase();
    const desc = String(v?.description || '').toLowerCase();
    const secs = Number(v?.seconds) || 0;

    if (secs < 40 || secs > 660) return -100;
    if (author.includes('- topic') || author.endsWith('topic')) score += 60;
    if (desc.includes('provided to youtube') || desc.includes('auto-generated')) score += 45;
    if (title.includes('official audio') || title.includes('audio')) score += 20;

    if (/(official\s*(music\s*)?video|\bmv\b|m\/v|live|concert|cover|karaoke|instrumental|slowed|reverb|sped\s*up|nightcore|remix|8d|reaction|teaser|trailer)/i.test(title)) {
        score -= 45;
    }

    if (targetDurationSec && targetDurationSec > 20) {
        const diff = Math.abs(secs - targetDurationSec);
        if (diff <= 2) score += 55;
        else if (diff <= 5) score += 35;
        else if (diff <= 10) score += 12;
        else if (diff > 25) score -= 30;
    }

    return score;
}

async function downloadAudioForLyricVideo(query, { targetDurationSec = null } = {}) {
    let targetUrl = `ytsearch1:${query} Topic`;
    if (ytSearch) {
        try {
            const [rTopic, rAudio] = await Promise.all([
                ytSearch(`${query} Topic`).catch(() => null),
                ytSearch(`${query} official audio`).catch(() => null)
            ]);
            const seen = new Set();
            const pool = [];
            for (const v of [...(rTopic?.videos || []).slice(0, 6), ...(rAudio?.videos || []).slice(0, 6)]) {
                if (v?.url && !seen.has(v.url)) {
                    seen.add(v.url);
                    pool.push(v);
                }
            }
            if (pool.length) {
                pool.sort((a, b) => scoreYoutubeCandidate(b, targetDurationSec) - scoreYoutubeCandidate(a, targetDurationSec));
                targetUrl = pool[0].url;
            }
        } catch (_) {}
    }

    try {
        await ytdlp.ensureBinary();
        const dl = await ytdlp.downloadAudioToFile(targetUrl, { format: 'mp3' });
        const fp = dl?.filePath || (typeof dl === 'string' ? dl : null);
        if (fp && fs.existsSync(fp)) return { filePath: fp, cleanup: true };
    } catch (_) {}

    try {
        const ytSvc = require('./youtube');
        if (ytSvc && typeof ytSvc.downloadYoutubeAudio === 'function' && /^https?:\/\//i.test(targetUrl)) {
            const res = await ytSvc.downloadYoutubeAudio(targetUrl);
            if (res?.buffer) {
                fs.mkdirSync(TMP_DIR, { recursive: true });
                const fp = path.join(TMP_DIR, `lvid_a_${crypto.randomBytes(4).toString('hex')}.mp3`);
                fs.writeFileSync(fp, res.buffer);
                return { filePath: fp, cleanup: true };
            }
        }
    } catch (_) {}

    return null;
}

function buildAudioSeekArgs(audioFilePath, audioStartSec, dur) {
    const start = Math.max(0, Number(audioStartSec) || 0);
    const fadeOutStart = Math.max(0.5, dur - 0.7).toFixed(2);
    return [
        '-i', audioFilePath,
        '-map', '0:v:0',
        '-map', '1:a:0',
        '-af', `atrim=start=${start.toFixed(3)}:duration=${dur.toFixed(3)},asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.35,afade=t=out:st=${fadeOutStart}:d=0.65`,
        '-c:a', 'aac',
        '-b:a', '128k'
    ];
}

function parseLrcText(lrcStr) {
    const out = [];
    for (const rawLine of String(lrcStr || '').split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line) continue;
        const tags = [...line.matchAll(/\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g)];
        if (!tags.length) continue;
        const text = line.replace(/\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g, '').trim();
        if (!text) continue;
        for (const m of tags) {
            const min = parseInt(m[1], 10);
            const sec = parseInt(m[2], 10);
            const msRaw = m[3] || '0';
            const ms = parseInt(msRaw.padEnd(3, '0').slice(0, 3), 10);
            out.push({ time: Number((min * 60 + sec + ms / 1000).toFixed(3)), text });
        }
    }
    out.sort((a, b) => a.time - b.time);
    return out;
}

async function fetchLrclibSynced(title, artist, targetDurationSec = null) {
    try {
        const q = [title, artist].filter(Boolean).join(' ').trim();
        if (!q) return null;
        const res = await axios.get(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`, {
            timeout: 12000,
            headers: { 'User-Agent': 'HuTaoMD/1.8 (https://github.com/dinzid04/HuTao-MD)' }
        });
        const list = Array.isArray(res.data) ? res.data.filter((x) => x && x.syncedLyrics) : [];
        if (!list.length) return null;

        const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
        const nTitle = norm(title);
        const nArtist = norm(artist);

        let best = null;
        let bestScore = -999;
        for (const item of list) {
            let sc = 0;
            const itTitle = norm(item.trackName);
            const itArtist = norm(item.artistName);
            if (nTitle && (itTitle === nTitle || itTitle.includes(nTitle) || nTitle.includes(itTitle))) sc += 40;
            if (nArtist && (itArtist === nArtist || itArtist.includes(nArtist) || nArtist.includes(itArtist))) sc += 30;
            if (targetDurationSec && Number(item.duration) > 0) {
                const diff = Math.abs(Number(item.duration) - targetDurationSec);
                if (diff <= 2) sc += 50;
                else if (diff <= 5) sc += 30;
                else if (diff > 15) sc -= 40;
            }
            if (sc > bestScore) {
                bestScore = sc;
                best = item;
            }
        }
        if (!best) return null;
        const synced = parseLrcText(best.syncedLyrics);
        if (synced.length < 2) return null;
        return {
            title: best.trackName || title,
            artist: best.artistName || artist,
            trackLength: Number(best.duration) || null,
            synced,
            lyrics: best.plainLyrics || synced.map((x) => x.text).join('\n')
        };
    } catch (_) {
        return null;
    }
}

async function renderLyricVideoBuffer({
    title,
    artist,
    coverBuffer,
    syncedLines,
    audioFilePath = null,
    audioStartSec = 0,
    durationSec = 16,
    bgColor = 'auto'
}) {
    ensureFont();
    if (!canvasMod) {
        throw new Error('Modul canvas belum terpasang di server untuk merender video lirik.');
    }

    const W = 720;
    const H = 720;
    const FPS = 30;
    const dur = Math.max(5, Math.min(60, Number(durationSec) || 16));
    const totalFrames = Math.round(dur * FPS);

    const coverImg = coverBuffer ? await canvasMod.loadImage(coverBuffer).catch(() => null) : null;
    const domRgb = await extractDominantRgb(coverImg, coverBuffer);
    const pal = buildPalette(domRgb, bgColor, true);

    const padX = 56;
    const maxLyricW = W - padX * 2;
    const canvas = canvasMod.createCanvas(W, H);
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;

    const prepared = syncedLines.map((item, idx) => {
        const clean = sanitizeText(item.text || '');
        const nextT = syncedLines[idx + 1]?.time ?? (item.time + 3.2);
        const segDur = Math.max(0.8, nextT - item.time);
        const wrapped = wrapCanvasLines(ctx, clean, maxLyricW, `800 48px ${FONT_STACK}`).slice(0, 3);
        return {
            start: Math.max(0, item.time),
            end: Math.max(item.time + 0.8, nextT),
            dur: segDur,
            wrapped: wrapped.length ? wrapped : ['...']
        };
    });

    const bgCanvas = canvasMod.createCanvas(W, H);
    const bgCtx = bgCanvas.getContext('2d');
    const bgGrad = bgCtx.createLinearGradient(0, 0, W * 0.7, H);
    bgGrad.addColorStop(0, pal.bgTopHex);
    bgGrad.addColorStop(1, pal.bgBottomHex);
    bgCtx.fillStyle = bgGrad;
    bgCtx.fillRect(0, 0, W, H);

    if (coverImg) {
        bgCtx.save();
        bgCtx.globalAlpha = pal.isLight ? 0.08 : 0.14;
        bgCtx.drawImage(coverImg, -W * 0.25, -H * 0.25, W * 1.5, H * 1.5);
        bgCtx.restore();
        const veil = bgCtx.createLinearGradient(0, 0, 0, H);
        veil.addColorStop(0, pal.isLight ? 'rgba(255,255,255,0.55)' : 'rgba(10,14,24,0.45)');
        veil.addColorStop(1, pal.isLight ? 'rgba(255,255,255,0.75)' : 'rgba(8,10,18,0.82)');
        bgCtx.fillStyle = veil;
        bgCtx.fillRect(0, 0, W, H);
    }

    drawCoverRounded(bgCtx, coverImg, padX, 46, 86, 12);
    const headX = padX + 86 + 22;
    const maxHeadW = W - headX - padX;
    const cleanTitle = sanitizeText(title || 'Unknown Title');
    const cleanArtist = sanitizeText(artist || 'Unknown Artist');

    bgCtx.font = `700 28px ${FONT_STACK}`;
    let dTitle = cleanTitle;
    while (dTitle.length > 3 && bgCtx.measureText(dTitle).width > maxHeadW) dTitle = dTitle.slice(0, -1);
    if (dTitle !== cleanTitle) dTitle += '...';
    drawBoldText(bgCtx, dTitle, headX, 55, 28, pal.textMain, 0.024);

    bgCtx.font = `500 22px ${FONT_STACK}`;
    bgCtx.fillStyle = pal.textSub;
    bgCtx.textAlign = 'left';
    bgCtx.textBaseline = 'top';
    let dArtist = cleanArtist;
    while (dArtist.length > 3 && bgCtx.measureText(dArtist).width > maxHeadW) dArtist = dArtist.slice(0, -1);
    if (dArtist !== cleanArtist) dArtist += '...';
    bgCtx.fillText(dArtist, headX, 94);

    drawSpotifyLogo(bgCtx, padX, H - 82, 42, pal.logoColor, pal.bgBottomHex);

    fs.mkdirSync(TMP_DIR, { recursive: true });
    const outPath = path.join(TMP_DIR, `lvid_${crypto.randomBytes(5).toString('hex')}.mp4`);
    const ffmpegBin = getFfmpegBin();

    const ffArgs = [
        '-y',
        '-f', 'rawvideo',
        '-pix_fmt', 'rgba',
        '-s', `${W}x${H}`,
        '-r', String(FPS),
        '-i', 'pipe:0'
    ];

    if (audioFilePath && fs.existsSync(audioFilePath)) {
        ffArgs.push(...buildAudioSeekArgs(audioFilePath, audioStartSec, dur));
    }

    ffArgs.push(
        '-c:v', 'libx264',
        '-preset', 'ultrafast',
        '-crf', '23',
        '-pix_fmt', 'yuv420p',
        '-movflags', '+faststart',
        '-shortest',
        outPath
    );

    const ff = spawn(ffmpegBin, ffArgs, { stdio: ['pipe', 'ignore', 'pipe'] });
    let ffStderr = '';
    ff.stderr.on('data', (chunk) => { ffStderr += chunk.toString(); });

    const ffDone = new Promise((resolve, reject) => {
        ff.on('error', reject);
        ff.on('close', (code) => {
            if (code === 0) resolve();
            else reject(new Error(`ffmpeg exit ${code}: ${ffStderr.slice(-220)}`));
        });
    });

    try {
        for (let frame = 0; frame < totalFrames; frame++) {
            const t = frame / FPS;
            ctx.drawImage(bgCanvas, 0, 0);

            let activeIdx = -1;
            for (let i = 0; i < prepared.length; i++) {
                if (t >= prepared[i].start) activeIdx = i;
                else break;
            }

            const barW = W - padX * 2;
            const barY = H - 102;
            const activeFont = 46;
            const activeLineH = 58;

            if (activeIdx === -1) {
                const upcoming = prepared[0];
                const pulse = 0.45 + 0.35 * Math.sin(t * 4.5);
                ctx.save();
                ctx.globalAlpha = pulse;
                drawBoldText(ctx, '•  •  •', padX, 240, 38, pal.textMain, 0.02);
                ctx.restore();
                if (upcoming) {
                    ctx.save();
                    ctx.globalAlpha = 0.42;
                    upcoming.wrapped.slice(0, 3).forEach((ln, idx) => {
                        drawBoldText(ctx, ln, padX, 315 + idx * activeLineH, activeFont, pal.textMain, 0.02);
                    });
                    ctx.restore();
                }
            } else {
                const cur = prepared[activeIdx];
                const prev = activeIdx > 0 ? prepared[activeIdx - 1] : null;
                const next = activeIdx + 1 < prepared.length ? prepared[activeIdx + 1] : null;

                const sinceStart = Math.max(0, t - cur.start);
                const slideEase = easeOutCubic(Math.min(1, sinceStart / 0.32));
                const slideOffset = (1 - slideEase) * 38;

                const lineProgress = Math.max(0, Math.min(1, sinceStart / Math.max(0.5, cur.dur * 0.90)));
                const activeCenterY = (cur.wrapped.length >= 3 ? 282 : 302) + slideOffset;

                if (prev) {
                    const prevLines = prev.wrapped.slice(-2);
                    const prevY = (prevLines.length > 1 ? 176 : 206) - (slideEase * 10);
                    ctx.save();
                    ctx.globalAlpha = 0.24 * (1 - slideEase * 0.2);
                    prevLines.forEach((ln, idx) => {
                        drawBoldText(ctx, ln, padX, prevY + idx * 40, 32, pal.textMain, 0.015);
                    });
                    ctx.restore();
                }

                const totalChars = cur.wrapped.reduce((s, l) => s + l.length, 0) || 1;
                let charCursor = 0;
                cur.wrapped.forEach((ln, idx) => {
                    const segStartFrac = charCursor / totalChars;
                    const segEndFrac = (charCursor + ln.length) / totalChars;
                    charCursor += ln.length;
                    const localProg = (lineProgress - segStartFrac) / Math.max(0.01, segEndFrac - segStartFrac);
                    drawProgressiveLine(
                        ctx,
                        ln,
                        padX,
                        activeCenterY + idx * activeLineH,
                        activeFont,
                        localProg,
                        pal.textMain,
                        pal.textDim
                    );
                });

                if (next) {
                    const nextY = activeCenterY + cur.wrapped.length * activeLineH + 26;
                    const availH = (barY - 22) - nextY;
                    const maxNextLines = Math.min(2, Math.floor(availH / 40));
                    if (maxNextLines >= 1) {
                        ctx.save();
                        ctx.globalAlpha = 0.34;
                        next.wrapped.slice(0, maxNextLines).forEach((ln, idx) => {
                            drawBoldText(ctx, ln, padX, nextY + idx * 40, 32, pal.textMain, 0.015);
                        });
                        ctx.restore();
                    }
                }
            }

            ctx.fillStyle = pal.isLight ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.16)';
            drawRoundedRectPath(ctx, padX, barY, barW, 4, 2);
            ctx.fill();
            ctx.fillStyle = pal.textMain;
            drawRoundedRectPath(ctx, padX, barY, Math.max(6, barW * (t / dur)), 4, 2);
            ctx.fill();

            const rawRgba = canvas.toBuffer('raw');
            if (!ff.stdin.write(rawRgba)) {
                await new Promise((r) => ff.stdin.once('drain', r));
            }
        }
        ff.stdin.end();
        await ffDone;
        const outBuf = fs.readFileSync(outPath);
        try { fs.unlinkSync(outPath); } catch (_) {}
        return outBuf;
    } catch (err) {
        try { ff.kill('SIGKILL'); } catch (_) {}
        try { fs.unlinkSync(outPath); } catch (_) {}
        throw err;
    }
}

async function resolveAutoSongBundle(query, { startSec = null, durationSec = 16 } = {}) {
    const spot = await wrappedSvc.searchSpotifyTrack(query);
    const searchTitle = spot.title && spot.title !== 'Unknown' ? spot.title : query;
    const searchArtist = spot.artist && spot.artist !== 'Unknown Artist' ? spot.artist : '';
    const spotDurSec = spot?.durationMs ? Math.round(spot.durationMs / 1000) : null;

    let lrcRes = await fetchLrclibSynced(searchTitle, searchArtist, spotDurSec);
    let mxm = null;
    if (!lrcRes) {
        try {
            mxm = await musixmatch.getLyrics({
                track: searchTitle,
                artist: searchArtist || undefined,
                q: !searchArtist ? query : undefined
            });
        } catch (_) {
            try {
                mxm = await musixmatch.getLyrics({ q: query });
            } catch (__) {}
        }
    }
    const lyricSrc = lrcRes || mxm;

    const title = spot.title && spot.title !== 'Unknown' ? spot.title : (lyricSrc?.title || query);
    const artist = searchArtist || lyricSrc?.artist || 'Unknown Artist';
    const coverUrl = spot.albumCover || (mxm?.cover && !/nocover/i.test(mxm.cover) ? mxm.cover : null);
    const coverBuffer = coverUrl ? await fetchBuffer(coverUrl).catch(() => null) : null;

    const dur = Math.max(5, Math.min(60, Number(durationSec) || 16));
    const rawSynced = Array.isArray(lyricSrc?.synced) ? lyricSrc.synced.filter((x) => x.text && x.text.trim()) : [];
    const parsedStart = parseTimeToSeconds(startSec);
    const hasCustomStart = parsedStart !== null;
    let chosenStart = 0;
    let sliceLines = [];

    if (rawSynced.length >= 2) {
        if (hasCustomStart) {
            chosenStart = Math.max(0, parsedStart);
        } else {
            const targetIdx = Math.min(rawSynced.length - 1, Math.max(0, Math.floor(rawSynced.length * 0.22)));
            chosenStart = Math.max(0, rawSynced[targetIdx].time);
        }

        const prevIdx = rawSynced.reduce((acc, x, i) => (x.time <= chosenStart ? i : acc), -1);
        const windowLines = rawSynced.filter((x) => x.time >= chosenStart && x.time <= chosenStart + dur);

        if (prevIdx >= 0 && rawSynced[prevIdx].time < chosenStart && (chosenStart - rawSynced[prevIdx].time) < 4.0) {
            const carried = rawSynced[prevIdx];
            if (!windowLines.length || windowLines[0].time > chosenStart + 0.25) {
                windowLines.unshift({ time: chosenStart, text: carried.text });
            }
        }

        const picked = windowLines.length >= 1 ? windowLines : rawSynced.slice(0, 8);
        if (!hasCustomStart && picked.length) {
            chosenStart = Math.max(0, picked[0].time);
        }
        sliceLines = picked.map((x) => ({
            time: Math.max(0, Number((x.time - chosenStart).toFixed(3))),
            text: x.text.trim()
        }));
    } else if (lyricSrc?.lyrics) {
        const plainLines = lyricSrc.lyrics.split('\n').map((s) => s.trim()).filter(Boolean).slice(0, Math.max(6, Math.round(dur / 3)));
        const step = dur / Math.max(1, plainLines.length);
        sliceLines = plainLines.map((ln, idx) => ({ time: Number((idx * step).toFixed(3)), text: ln }));
        chosenStart = hasCustomStart ? Math.max(0, parsedStart) : 30;
    }

    const mxmDurSec = lyricSrc?.trackLength ? Number(lyricSrc.trackLength) : null;
    const targetDurationSec = spotDurSec || mxmDurSec || null;

    return {
        title,
        artist,
        coverUrl,
        coverBuffer,
        plainLyrics: lyricSrc?.lyrics || '',
        syncedSlice: sliceLines,
        audioStartSec: chosenStart,
        durationSec: dur,
        targetDurationSec
    };
}

async function renderCodingLyricVideoBuffer({
    title,
    artist,
    coverBuffer,
    syncedLines,
    audioFilePath = null,
    audioStartSec = 0,
    durationSec = 16,
    bgColor = 'auto'
}) {
    ensureFont();
    if (!canvasMod) {
        throw new Error('Modul canvas belum terpasang di server untuk merender video lirik.');
    }

    const W = 720;
    const H = 720;
    const FPS = 60;
    const dur = Math.max(5, Math.min(60, Number(durationSec) || 16));
    const totalFrames = Math.round(dur * FPS);
    const MONO = '"DejaVu Sans Mono", "Liberation Mono", "Courier New", monospace';

    const coverImg = coverBuffer ? await canvasMod.loadImage(coverBuffer).catch(() => null) : null;
    const domRgb = await extractDominantRgb(coverImg, coverBuffer);
    const accentRgb = {
        r: Math.min(255, Math.round(domRgb.r * 0.7 + 95)),
        g: Math.min(255, Math.round(domRgb.g * 0.7 + 105)),
        b: Math.min(255, Math.round(domRgb.b * 0.7 + 125))
    };
    const accentHex = rgbToHex(accentRgb.r, accentRgb.g, accentRgb.b);

    let bgBase = { r: 13, g: 17, b: 23 };
    const choice = String(bgColor || 'auto').toLowerCase().trim();
    if (choice && choice !== 'auto') {
        const mapped = NAMED_BG[choice] || choice;
        const parsed = hexToRgb(mapped);
        if (parsed) bgBase = mixRgb(parsed, { r: 10, g: 12, b: 18 }, 0.65);
    } else {
        bgBase = mixRgb(domRgb, { r: 10, g: 13, b: 20 }, 0.82);
    }
    const bgHex = rgbToHex(bgBase.r, bgBase.g, bgBase.b);
    const winBgHex = rgbToHex(Math.min(255, bgBase.r + 9), Math.min(255, bgBase.g + 11), Math.min(255, bgBase.b + 15));

    const canvas = canvasMod.createCanvas(W, H);
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;

    const winX = 34;
    const winY = 34;
    const winW = W - 68;
    const winH = H - 68;
    const gutterW = 54;
    const codeX = winX + gutterW + 18;
    const maxCodeW = winW - gutterW - 38;
    const lineFontSize = 23;
    const lineStepH = 38;

    const cleanTitle = sanitizeText(title || 'Untitled');
    const cleanArtist = sanitizeText(artist || 'Unknown Artist');
    const fileSlug = (cleanTitle.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'lyrics').slice(0, 18);

    const prepared = syncedLines.map((item, idx) => {
        const clean = sanitizeText(item.text || '').replace(/"/g, "'");
        const nextT = syncedLines[idx + 1]?.time ?? (item.time + 3.0);
        const segDur = Math.max(0.65, nextT - item.time);
        const wrapped = wrapCanvasLines(ctx, clean, maxCodeW - 120, `600 ${lineFontSize}px ${MONO}`).slice(0, 2);
        return {
            start: Math.max(0, item.time),
            end: Math.max(item.time + 0.65, nextT),
            dur: segDur,
            wrapped: wrapped.length ? wrapped : ['...']
        };
    });

    const bgCanvas = canvasMod.createCanvas(W, H);
    const bctx = bgCanvas.getContext('2d');
    const grad = bctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, bgHex);
    grad.addColorStop(1, '#080B10');
    bctx.fillStyle = grad;
    bctx.fillRect(0, 0, W, H);

    const glow = bctx.createRadialGradient(W * 0.25, H * 0.2, 20, W * 0.25, H * 0.2, W * 0.7);
    glow.addColorStop(0, `rgba(${accentRgb.r},${accentRgb.g},${accentRgb.b},0.22)`);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    bctx.fillStyle = glow;
    bctx.fillRect(0, 0, W, H);

    bctx.save();
    bctx.shadowColor = 'rgba(0,0,0,0.65)';
    bctx.shadowBlur = 32;
    bctx.shadowOffsetY = 14;
    bctx.fillStyle = winBgHex;
    drawRoundedRectPath(bctx, winX, winY, winW, winH, 18);
    bctx.fill();
    bctx.restore();

    bctx.strokeStyle = 'rgba(255,255,255,0.10)';
    bctx.lineWidth = 1.5;
    drawRoundedRectPath(bctx, winX, winY, winW, winH, 18);
    bctx.stroke();

    bctx.save();
    drawRoundedRectPath(bctx, winX, winY, winW, winH, 18);
    bctx.clip();

    bctx.fillStyle = 'rgba(255,255,255,0.035)';
    bctx.fillRect(winX, winY, winW, 54);
    bctx.fillStyle = 'rgba(255,255,255,0.06)';
    bctx.fillRect(winX, winY + 54, winW, 1);

    const dots = ['#FF5F56', '#FFBD2E', '#27C93F'];
    dots.forEach((c, i) => {
        bctx.fillStyle = c;
        bctx.beginPath();
        bctx.arc(winX + 24 + i * 22, winY + 27, 6.5, 0, Math.PI * 2);
        bctx.fill();
    });

    bctx.fillStyle = 'rgba(255,255,255,0.07)';
    drawRoundedRectPath(bctx, winX + 98, winY + 12, 210, 30, 8);
    bctx.fill();
    bctx.font = `600 14px ${MONO}`;
    bctx.fillStyle = '#E6EDF3';
    bctx.textAlign = 'left';
    bctx.textBaseline = 'middle';
    bctx.fillText(`JS  ${fileSlug}.js`, winX + 114, winY + 27);

    if (coverImg) {
        drawCoverRounded(bctx, coverImg, winX + winW - 50, winY + 11, 32, 6);
    }

    bctx.fillStyle = 'rgba(0,0,0,0.18)';
    bctx.fillRect(winX, winY + 55, gutterW, winH - 99);
    bctx.fillStyle = 'rgba(255,255,255,0.05)';
    bctx.fillRect(winX + gutterW, winY + 55, 1, winH - 99);

    bctx.font = `500 15px ${MONO}`;
    bctx.textBaseline = 'top';
    const headerY = winY + 72;
    const drawStaticCodeLine = (lineNo, y, segs) => {
        bctx.fillStyle = 'rgba(139,148,158,0.45)';
        bctx.textAlign = 'right';
        bctx.fillText(String(lineNo).padStart(2, '0'), winX + gutterW - 12, y);
        bctx.textAlign = 'left';
        let cx = codeX;
        for (const [txt, col] of segs) {
            bctx.fillStyle = col;
            bctx.fillText(txt, cx, y);
            cx += bctx.measureText(txt).width;
        }
    };

    const trimStr = (s, maxLen) => (s.length > maxLen ? `${s.slice(0, maxLen - 3)}...` : s);
    drawStaticCodeLine(1, headerY, [['const ', '#FF7B72'], ['song ', '#79C0FF'], ['= ', '#E6EDF3'], [`"${trimStr(cleanTitle, 28)}"`, '#A5D6FF'], [';', '#8B949E']]);
    drawStaticCodeLine(2, headerY + 24, [['const ', '#FF7B72'], ['artist ', '#79C0FF'], ['= ', '#E6EDF3'], [`"${trimStr(cleanArtist, 26)}"`, '#A5D6FF'], [';', '#8B949E']]);
    drawStaticCodeLine(3, headerY + 48, [['async function ', '#FF7B72'], ['playLyrics', '#D2A8FF'], ['() {', '#E6EDF3']]);

    bctx.fillStyle = 'rgba(255,255,255,0.04)';
    bctx.fillRect(winX, winY + winH - 44, winW, 44);
    bctx.fillStyle = 'rgba(255,255,255,0.07)';
    bctx.fillRect(winX, winY + winH - 44, winW, 1);
    bctx.restore();

    fs.mkdirSync(TMP_DIR, { recursive: true });
    const outPath = path.join(TMP_DIR, `lcode_${crypto.randomBytes(5).toString('hex')}.mp4`);
    const ffmpegBin = getFfmpegBin();

    const ffArgs = [
        '-y',
        '-f', 'rawvideo',
        '-pix_fmt', 'rgba',
        '-s', `${W}x${H}`,
        '-r', String(FPS),
        '-i', 'pipe:0'
    ];

    if (audioFilePath && fs.existsSync(audioFilePath)) {
        ffArgs.push(...buildAudioSeekArgs(audioFilePath, audioStartSec, dur));
    }

    ffArgs.push(
        '-c:v', 'libx264',
        '-preset', 'ultrafast',
        '-crf', '24',
        '-pix_fmt', 'yuv420p',
        '-movflags', '+faststart',
        '-shortest',
        outPath
    );

    const ff = spawn(ffmpegBin, ffArgs, { stdio: ['pipe', 'ignore', 'pipe'] });
    let ffStderr = '';
    ff.stderr.on('data', (chunk) => { ffStderr += chunk.toString(); });

    const ffDone = new Promise((resolve, reject) => {
        ff.on('error', reject);
        ff.on('close', (code) => {
            if (code === 0) resolve();
            else reject(new Error(`ffmpeg exit ${code}: ${ffStderr.slice(-220)}`));
        });
    });

    const viewportTop = winY + 156;
    const viewportBottom = winY + winH - 54;
    const activeFocusY = winY + 340;
    const blockGap = 112;
    let smoothScrollIdx = 0;

    try {
        for (let frame = 0; frame < totalFrames; frame++) {
            const t = frame / FPS;
            ctx.drawImage(bgCanvas, 0, 0);

            let activeIdx = -1;
            for (let i = 0; i < prepared.length; i++) {
                if (t >= prepared[i].start) activeIdx = i;
                else break;
            }

            const targetScroll = activeIdx >= 0 ? activeIdx : 0;
            smoothScrollIdx += (targetScroll - smoothScrollIdx) * 0.14;

            ctx.save();
            ctx.beginPath();
            ctx.rect(winX + 1, viewportTop, winW - 2, viewportBottom - viewportTop);
            ctx.clip();

            const startDraw = Math.max(0, Math.floor(smoothScrollIdx) - 2);
            const endDraw = Math.min(prepared.length - 1, Math.ceil(smoothScrollIdx) + 3);

            for (let i = startDraw; i <= endDraw; i++) {
                const item = prepared[i];
                const relPos = i - smoothScrollIdx;
                const baseY = activeFocusY + relPos * blockGap;
                const isActive = i === activeIdx;
                const isPast = i < activeIdx;

                const dist = Math.abs(relPos);
                const alpha = isActive ? 1 : (isPast ? Math.max(0.18, 0.42 - dist * 0.12) : Math.max(0.22, 0.48 - dist * 0.12));

                if (isActive) {
                    const sinceStart = Math.max(0, t - item.start);
                    const pop = easeOutExpo(Math.min(1, sinceStart / 0.25));
                    const boxH = item.wrapped.length * lineStepH + 22;
                    ctx.fillStyle = `rgba(${accentRgb.r},${accentRgb.g},${accentRgb.b},${(0.16 * pop).toFixed(3)})`;
                    drawRoundedRectPath(ctx, winX + gutterW + 6, baseY - 12, winW - gutterW - 18, boxH, 10);
                    ctx.fill();
                    ctx.fillStyle = accentHex;
                    drawRoundedRectPath(ctx, winX + gutterW + 6, baseY - 12, 4, boxH, 2);
                    ctx.fill();
                }

                const sinceStart = Math.max(0, t - item.start);
                const typeProg = isPast ? 1 : (isActive ? Math.max(0, Math.min(1, sinceStart / Math.max(0.45, item.dur * 0.85))) : 0);
                const fullJoined = item.wrapped.join('\n');
                const visibleChars = isActive ? Math.max(1, Math.round(fullJoined.length * typeProg)) : (isPast ? fullJoined.length : fullJoined.length);

                ctx.save();
                ctx.globalAlpha = alpha;
                ctx.textBaseline = 'top';

                let consumed = 0;
                item.wrapped.forEach((ln, lIdx) => {
                    const rowY = baseY + lIdx * lineStepH;
                    const lineNo = 4 + i * 2 + lIdx;

                    ctx.font = `500 15px ${MONO}`;
                    ctx.fillStyle = isActive ? accentHex : 'rgba(139,148,158,0.5)';
                    ctx.textAlign = 'right';
                    ctx.fillText(String(lineNo).padStart(2, '0'), winX + gutterW - 12, rowY + 5);

                    ctx.textAlign = 'left';
                    ctx.font = `${isActive ? '700' : '500'} ${lineFontSize}px ${MONO}`;
                    let cx = codeX;

                    if (lIdx === 0) {
                        ctx.fillStyle = '#FF7B72';
                        const kw = 'await ';
                        ctx.fillText(kw, cx, rowY);
                        cx += ctx.measureText(kw).width;

                        ctx.fillStyle = '#D2A8FF';
                        const fn = 'sing';
                        ctx.fillText(fn, cx, rowY);
                        cx += ctx.measureText(fn).width;

                        ctx.fillStyle = '#E6EDF3';
                        ctx.fillText('("', cx, rowY);
                        cx += ctx.measureText('("').width;
                    } else {
                        ctx.fillStyle = '#8B949E';
                        const indent = '    "';
                        ctx.fillText(indent, cx, rowY);
                        cx += ctx.measureText(indent).width;
                    }

                    let showText = ln;
                    let drawCursor = false;
                    if (isActive) {
                        const remain = Math.max(0, visibleChars - consumed);
                        if (remain < ln.length) {
                            showText = ln.slice(0, remain);
                            drawCursor = true;
                        } else if (lIdx === item.wrapped.length - 1) {
                            drawCursor = true;
                        }
                    }
                    consumed += ln.length + 1;

                    ctx.fillStyle = isActive ? '#FFE680' : (isPast ? '#8B949E' : '#A5D6FF');
                    ctx.fillText(showText, cx, rowY);
                    cx += ctx.measureText(showText).width;

                    if (!isActive || (!drawCursor || showText.length === ln.length)) {
                        ctx.fillStyle = '#E6EDF3';
                        ctx.fillText(lIdx === item.wrapped.length - 1 ? '");' : '"', cx, rowY);
                    }

                    if (drawCursor && Math.floor(t * 6) % 2 === 0) {
                        ctx.fillStyle = accentHex;
                        ctx.fillRect(cx + 2, rowY + 2, 3, lineFontSize + 2);
                    }
                });

                ctx.restore();
            }

            ctx.restore();

            const statusY = winY + winH - 22;
            ctx.font = `600 13px ${MONO}`;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = accentHex;
            ctx.fillText('● LIVE 60FPS', winX + 18, statusY);

            ctx.fillStyle = 'rgba(230,237,243,0.72)';
            const clockStr = `${formatSecondsToMMSS(audioStartSec + t)} / ${formatSecondsToMMSS(audioStartSec + dur)}`;
            ctx.fillText(`|  ${clockStr}`, winX + 128, statusY);

            for (let b = 0; b < 5; b++) {
                const bh = 4 + Math.abs(Math.sin(t * (7 + b * 2.1) + b)) * 12;
                ctx.fillStyle = accentHex;
                drawRoundedRectPath(ctx, winX + winW - 56 + b * 7, statusY - bh / 2, 4, bh, 2);
                ctx.fill();
            }

            const barW = winW - 2;
            const barY = winY + winH - 45;
            ctx.fillStyle = 'rgba(255,255,255,0.08)';
            ctx.fillRect(winX + 1, barY, barW, 3);
            ctx.fillStyle = accentHex;
            ctx.fillRect(winX + 1, barY, Math.max(4, barW * (t / dur)), 3);

            const rawRgba = canvas.toBuffer('raw');
            if (!ff.stdin.write(rawRgba)) {
                await new Promise((r) => ff.stdin.once('drain', r));
            }
        }
        ff.stdin.end();
        await ffDone;
        const outBuf = fs.readFileSync(outPath);
        try { fs.unlinkSync(outPath); } catch (_) {}
        return outBuf;
    } catch (err) {
        try { ff.kill('SIGKILL'); } catch (_) {}
        try { fs.unlinkSync(outPath); } catch (_) {}
        throw err;
    }
}

module.exports = {
    NAMED_BG,
    parseTimeToSeconds,
    formatSecondsToMMSS,
    fetchBuffer,
    downloadAudioForLyricVideo,
    resolveAutoSongBundle,
    renderLyricCardBuffer,
    renderLyricVideoBuffer,
    renderCodingLyricVideoBuffer
};
