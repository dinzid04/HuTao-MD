const fs = require('fs');
const path = require('path');
const axios = require('axios');

let canvasMod = null;
try { canvasMod = require('canvas'); } catch (_) {}

let sharpMod = null;
try { sharpMod = require('sharp'); } catch (_) {}

const ASSETS_DIR = path.join(process.cwd(), 'assets', 'wrapped');
const FONTS_DIR = path.join(ASSETS_DIR, 'fonts');
const WEB_BASE = 'https://custom-spotify-wrappedmu.vercel.app/images';
const SCALE = 2;
const W = 400 * SCALE;
const H = 711 * SCALE;

let fontRegistered = false;
function ensureCanvasFont() {
    if (fontRegistered || !canvasMod || typeof canvasMod.registerFont !== 'function') return;
    const ttfPath = path.join(FONTS_DIR, 'SpotifyCircular-Medium.ttf');
    if (fs.existsSync(ttfPath)) {
        try {
            canvasMod.registerFont(ttfPath, { family: 'SpotifyCircular' });
            fontRegistered = true;
        } catch (_) {}
    }
}

const FONT_STACK = '"SpotifyCircular", "DejaVu Sans", "Liberation Sans", Arial, sans-serif';

const TEMPLATES = {
    summary: { id: 'summary', name: 'Summary 2026', file: 'top-song-2026.jpg', type: 'summary', desc: 'Artis, Lagu, Genre, Menit + Foto (2026)' },
    'top-songs3': { id: 'top-songs3', name: 'Top Songs 2026', file: 'top-song2-2026.png', type: 'songs', desc: '5 Lagu Teratas + Cover (2026)' },
    summary2: { id: 'summary2', name: 'Summary 2025 Dark', file: 'templet-2.jpg', type: 'summary', desc: 'Artis, Lagu, Genre, Menit + Foto (Dark)' },
    summary3: { id: 'summary3', name: 'Summary 2025 Light', file: 'templet-3.jpg', type: 'summary', desc: 'Artis, Lagu, Genre, Menit + Foto (Light)' },
    'top-songs': { id: 'top-songs', name: 'Top Songs 2025', file: '2444e8a9256d497ca4d08b36ebe441d1.jpg', type: 'songs', desc: '5 Lagu Teratas + Cover' },
    'top-songs2': { id: 'top-songs2', name: 'Top Songs 2', file: 'artis-teratas.jpg', type: 'songs', desc: '5 Lagu Teratas Gaya Badge' },
    'top-albums': { id: 'top-albums', name: 'Top Albums', file: 'my-top-album.jpg', type: 'songs', desc: 'Grid 5 Album Teratas + Cover' }
};

function resolveTemplateId(raw) {
    const k = String(raw || '').toLowerCase().replace(/[\s_]+/g, '').trim();
    if (TEMPLATES[k]) return k;
    if (['summary', '2026', 'summary2026', 's1', '1'].includes(k)) return 'summary';
    if (['top-songs3', 'topsongs3', 'top2026', 'songs2026', 'ts3', '2'].includes(k)) return 'top-songs3';
    if (['summary2', 'dark', 's2', '3'].includes(k)) return 'summary2';
    if (['summary3', 'light', 's3', '4'].includes(k)) return 'summary3';
    if (['top-songs', 'topsongs', 'songs', 'ts1', '5'].includes(k)) return 'top-songs';
    if (['top-songs2', 'topsongs2', 'songs2', 'ts2', '6'].includes(k)) return 'top-songs2';
    if (['top-albums', 'topalbums', 'albums', 'album', '7'].includes(k)) return 'top-albums';
    return 'summary';
}

async function fetchImageBuffer(src) {
    if (!src) return null;
    if (Buffer.isBuffer(src)) return src;
    if (typeof src === 'string') {
        if (fs.existsSync(src)) return fs.readFileSync(src);
        if (/^https?:\/\//i.test(src)) {
            const res = await axios.get(src, {
                responseType: 'arraybuffer',
                timeout: 15000,
                headers: { 'User-Agent': 'Mozilla/5.0' }
            });
            return Buffer.from(res.data);
        }
    }
    return null;
}

async function loadAssetBuffer(filename) {
    const localPath = path.join(ASSETS_DIR, filename);
    if (fs.existsSync(localPath)) return fs.readFileSync(localPath);
    try {
        const buf = await fetchImageBuffer(`${WEB_BASE}/${filename}`);
        if (buf && buf.length > 100) {
            try {
                fs.mkdirSync(ASSETS_DIR, { recursive: true });
                fs.writeFileSync(localPath, buf);
            } catch (_) {}
            return buf;
        }
    } catch (_) {}
    return null;
}

async function loadAssetImage(filename) {
    if (!canvasMod) return null;
    const buf = await loadAssetBuffer(filename);
    if (!buf) return null;
    return canvasMod.loadImage(buf);
}

function stripArtistFromTitle(title = '', artist = '') {
    let t = String(title || '').trim();
    const a = String(artist || '').trim();
    if (a && t.toLowerCase().startsWith(a.toLowerCase() + ' - ')) {
        t = t.slice(a.length + 3).trim();
    } else if (t.includes(' - ')) {
        const parts = t.split(' - ');
        if (parts.length === 2 && a && parts[0].toLowerCase().includes(a.split(',')[0].trim().toLowerCase())) {
            t = parts[1].trim();
        }
    }
    return t || String(title || 'Unknown').trim();
}

async function searchSpotifyTrack(query) {
    const q = String(query || '').trim();
    if (!q) return { title: 'Unknown', artist: 'Unknown', albumCover: null, source: 'fallback' };

    try {
        const res = await axios.get('https://api.nexray.eu.cc/search/spotify', {
            params: { q },
            timeout: 12000,
            headers: { 'User-Agent': 'Mozilla/5.0' }
        });
        const first = Array.isArray(res.data?.result) ? res.data.result[0] : null;
        if (first && (first.title || first.name)) {
            const artist = String(first.artist || first.artists || 'Unknown').trim();
            const title = stripArtistFromTitle(first.title || first.name, artist);
            return {
                title,
                artist,
                albumCover: first.thumbnail || first.image || first.cover || null,
                source: 'spotify'
            };
        }
    } catch (_) {}

    if (global.apiDinz && global.ApikeyDinz) {
        try {
            const res = await axios.get(`${global.apiDinz}/search/spotify`, {
                params: { apikey: global.ApikeyDinz, q },
                timeout: 12000,
                headers: { 'User-Agent': 'Mozilla/5.0' }
            });
            const list = res.data?.result || res.data?.data;
            const first = Array.isArray(list) ? list[0] : null;
            if (first && (first.title || first.name)) {
                const artist = String(first.artist || first.artists || 'Unknown').trim();
                const title = stripArtistFromTitle(first.title || first.name, artist);
                return {
                    title,
                    artist,
                    albumCover: first.thumbnail || first.image || first.cover || null,
                    source: 'spotify'
                };
            }
        } catch (_) {}
    }

    try {
        const res = await axios.get('https://itunes.apple.com/search', {
            params: { term: q, country: 'ID', entity: 'song', limit: 1 },
            timeout: 10000
        });
        const first = Array.isArray(res.data?.results) ? res.data.results[0] : null;
        if (first && first.trackName) {
            const cover = first.artworkUrl100 ? String(first.artworkUrl100).replace('100x100bb', '600x600bb') : null;
            return {
                title: String(first.trackName).trim(),
                artist: String(first.artistName || 'Unknown').trim(),
                albumCover: cover,
                source: 'itunes'
            };
        }
    } catch (_) {}

    try {
        const res = await axios.get('https://api.deezer.com/search', {
            params: { q, limit: 1 },
            timeout: 10000
        });
        const first = Array.isArray(res.data?.data) ? res.data.data[0] : null;
        if (first && first.title) {
            return {
                title: String(first.title).trim(),
                artist: String(first.artist?.name || 'Unknown').trim(),
                albumCover: first.album?.cover_big || first.album?.cover_medium || null,
                source: 'deezer'
            };
        }
    } catch (_) {}

    if (q.includes(' - ')) {
        const [a, ...rest] = q.split(' - ');
        return { title: rest.join(' - ').trim(), artist: a.trim(), albumCover: null, source: 'manual' };
    }
    return { title: q, artist: 'Unknown Artist', albumCover: null, source: 'manual' };
}

function drawCoverImage(ctx, img, x, y, w, h) {
    if (!img) return;
    const iw = img.width || 1;
    const ih = img.height || 1;
    const sc = Math.max(w / iw, h / ih);
    const sw = w / sc;
    const sh = h / sc;
    const sx = (iw - sw) / 2;
    const sy = (ih - sh) / 2;
    ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

function fillTiledRect(ctx, tileImg, fallbackColor, x, y, w, h, tileSize = 40) {
    const rx = Math.floor(x);
    const ry = Math.floor(y);
    const rw = Math.ceil(w);
    const rh = Math.ceil(h);
    ctx.save();
    ctx.fillStyle = fallbackColor;
    ctx.fillRect(rx, ry, rw, rh);
    if (tileImg && canvasMod) {
        try {
            const ts = Math.round(tileSize * SCALE);
            const patCanvas = canvasMod.createCanvas(ts, ts);
            const pctx = patCanvas.getContext('2d');
            pctx.drawImage(tileImg, 0, 0, ts, ts);
            const pattern = ctx.createPattern(patCanvas, 'repeat');
            if (pattern) {
                ctx.fillStyle = pattern;
                ctx.fillRect(rx, ry, rw, rh);
            }
        } catch (_) {}
    }
    ctx.restore();
}

function ensureRenderModules() {
    if (!canvasMod) {
        try { canvasMod = require('canvas'); } catch (_) {}
    }
    if (!sharpMod) {
        try { sharpMod = require('sharp'); } catch (_) {}
    }
    if (!canvasMod && !sharpMod) {
        try {
            const { execSync } = require('child_process');
            execSync('npm install --no-save --no-audit --no-fund sharp', { stdio: 'ignore', timeout: 90000 });
            sharpMod = require('sharp');
        } catch (_) {}
    }
}

function sanitizeDisplayText(str) {
    return String(str || '')
        .normalize('NFKC')
        .replace(/[\u200B-\u200F\u202A-\u202E\uFE00-\uFE0F\u2060\uFEFF]/g, '')
        .replace(/[“”„]/g, '"')
        .replace(/[‘’‚]/g, "'")
        .replace(/[–—]/g, '-')
        .replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function drawFixedText(ctx, text, x, y, maxWidth, fontSize, { weight = '600', color = '#ffffff', align = 'left' } = {}) {
    const str = sanitizeDisplayText(text);
    if (!str) return 0;
    const px = fontSize * SCALE;
    const wNum = Number(weight) || (weight === 'bold' ? 700 : 600);
    ctx.font = `${weight} ${px}px ${FONT_STACK}`;
    ctx.textAlign = align;
    ctx.textBaseline = 'top';
    ctx.fillStyle = color;
    let out = str;
    if (ctx.measureText(out).width > maxWidth * SCALE) {
        while (out.length > 2 && ctx.measureText(out + '...').width > maxWidth * SCALE) {
            out = out.slice(0, -1);
        }
        out += '...';
    }
    const w = ctx.measureText(out).width;
    if (wNum >= 700) {
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = (wNum >= 800 ? 0.045 : 0.028) * px;
        ctx.lineJoin = 'round';
        ctx.strokeText(out, x * SCALE, y * SCALE);
        ctx.restore();
    }
    ctx.fillText(out, x * SCALE, y * SCALE);
    return w / SCALE;
}

function drawWrappedFixedText(ctx, text, x, y, maxWidth, fontSize, lineHeight, { weight = '700', color = '#ffffff', maxLines = 2 } = {}) {
    const str = sanitizeDisplayText(text);
    if (!str) return;
    const px = fontSize * SCALE;
    const wNum = Number(weight) || 700;
    ctx.font = `${weight} ${px}px ${FONT_STACK}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = color;

    const words = str.split(/\s+/);
    const lines = [];
    let current = '';
    for (const word of words) {
        const test = current ? `${current} ${word}` : word;
        if (ctx.measureText(test).width <= maxWidth * SCALE) {
            current = test;
        } else {
            if (current) lines.push(current);
            current = word;
            if (lines.length >= maxLines - 1) break;
        }
    }
    if (current && lines.length < maxLines) lines.push(current);

    lines.slice(0, maxLines).forEach((ln, idx) => {
        let out = ln;
        if (ctx.measureText(out).width > maxWidth * SCALE) {
            while (out.length > 2 && ctx.measureText(out + '...').width > maxWidth * SCALE) {
                out = out.slice(0, -1);
            }
            out += '...';
        }
        if (wNum >= 700) {
            ctx.save();
            ctx.strokeStyle = color;
            ctx.lineWidth = (wNum >= 800 ? 0.045 : 0.03) * px;
            ctx.lineJoin = 'round';
            ctx.strokeText(out, x * SCALE, (y + idx * lineHeight) * SCALE);
            ctx.restore();
        }
        ctx.fillText(out, x * SCALE, (y + idx * lineHeight) * SCALE);
    });
}

function escXml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}

function truncStr(str, max) {
    const s = sanitizeDisplayText(str);
    return s.length > max ? `${s.slice(0, max - 2)}...` : s;
}

function wrapXmlLines(str, maxChars, maxLines = 2) {
    const words = String(str || '').trim().split(/\s+/);
    const lines = [];
    let cur = '';
    for (const w of words) {
        const test = cur ? `${cur} ${w}` : w;
        if (test.length <= maxChars) {
            cur = test;
        } else {
            if (cur) lines.push(cur);
            cur = w;
            if (lines.length >= maxLines - 1) break;
        }
    }
    if (cur && lines.length < maxLines) lines.push(cur);
    return lines.slice(0, maxLines).map((l) => truncStr(l, maxChars));
}

const TOP_SONGS3_SLOTS = [
    { cover: { top: 187.41, size: 89.5 }, mask: { top: 214, left: 142, width: 220, height: 42 }, numberMask: { top: 222, height: 22 }, number: { top: 223.66 }, text: { left: 155.19 }, title: { top: 216.78 }, artist: { top: 234.34 } },
    { cover: { top: 279.5, size: 80.5 }, mask: { top: 300, left: 133, width: 228, height: 40 }, numberMask: { top: 308, height: 22 }, number: { top: 309.95 }, text: { left: 146.67 }, title: { top: 303.44 }, artist: { top: 321 } },
    { cover: { top: 362.2, size: 71.2 }, mask: { top: 378, left: 124, width: 236, height: 40 }, numberMask: { top: 386, height: 22 }, number: { top: 388.1 }, text: { left: 137.78 }, title: { top: 381.59 }, artist: { top: 398.78 } },
    { cover: { top: 435.5, size: 61.8 }, mask: { top: 446, left: 114, width: 240, height: 40 }, numberMask: { top: 455, height: 22 }, number: { top: 456.99 }, text: { left: 128.15 }, title: { top: 449.74 }, artist: { top: 466.93 } },
    { cover: { top: 499.2, size: 53.5 }, mask: { top: 505, left: 105, width: 245, height: 40 }, numberMask: { top: 514, height: 22 }, number: { top: 516.25 }, text: { left: 119.26 }, title: { top: 508.63 }, artist: { top: 526.19 } }
];

async function renderWrappedBackupSharp({ templateId, tpl, artists, songs, minutes, genre, photoBuf, coverBufs }) {
    if (!sharpMod) {
        throw new Error('Modul sharp tidak tersedia untuk backup renderer.');
    }

    const bgBuf = await loadAssetBuffer(tpl.file);
    const baseImg = bgBuf
        ? sharpMod(bgBuf).resize(W, H, { fit: 'cover' })
        : sharpMod({ create: { width: W, height: H, channels: 4, background: { r: 31, g: 31, b: 31, alpha: 1 } } });

    const maskDefs = [];
    const maskParts = [];
    const imageComposites = [];
    const textParts = [];
    const mainPhoto = photoBuf || coverBufs.find(Boolean) || null;

    const addTilePattern = async (patId, tileFile) => {
        const tBuf = await loadAssetBuffer(tileFile);
        if (!tBuf) return null;
        const b64 = tBuf.toString('base64');
        const ts = 40 * SCALE;
        maskDefs.push(
            `<pattern id="${patId}" patternUnits="userSpaceOnUse" width="${ts}" height="${ts}">` +
            `<image href="data:image/jpeg;base64,${b64}" width="${ts}" height="${ts}"/>` +
            `</pattern>`
        );
        return `url(#${patId})`;
    };

    if (templateId === 'summary') {
        const tileFill = (await addTilePattern('tile2026', 'bg-2026-tile.jpg')) || '#1F1F1F';
        const txtCol = '#F3968F';
        const px = Math.round(60.5 * SCALE);
        const py = Math.round(39 * SCALE);
        const pw = Math.round(279.6 * SCALE);
        const ph = Math.round(281 * SCALE);

        maskParts.push(
            `<rect x="${px}" y="${py}" width="${pw}" height="${ph}" fill="#1F1F1F"/>`,
            `<rect x="${25 * SCALE}" y="${398 * SCALE}" width="${180 * SCALE}" height="${120 * SCALE}" fill="${tileFill}"/>`,
            `<rect x="${205 * SCALE}" y="${398 * SCALE}" width="${175 * SCALE}" height="${120 * SCALE}" fill="${tileFill}"/>`,
            `<rect x="${25 * SCALE}" y="${560 * SCALE}" width="${180 * SCALE}" height="${44 * SCALE}" fill="${tileFill}"/>`,
            `<rect x="${205 * SCALE}" y="${560 * SCALE}" width="${175 * SCALE}" height="${74 * SCALE}" fill="${tileFill}"/>`
        );

        if (mainPhoto) {
            try {
                const resized = await sharpMod(mainPhoto).resize(pw, ph, { fit: 'cover' }).png().toBuffer();
                imageComposites.push({ input: resized, left: px, top: py });
            } catch (_) {}
        }

        artists.forEach((a, i) => {
            const y = Math.round((416 + i * 22.22) * SCALE);
            textParts.push(
                `<text x="${30 * SCALE}" y="${y}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${16.5 * SCALE}" font-weight="600" fill="${txtCol}">${i + 1}</text>`,
                `<text x="${47 * SCALE}" y="${y}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${16.5 * SCALE}" font-weight="600" fill="${txtCol}">${escXml(truncStr(a, 15))}</text>`
            );
        });
        songs.forEach((s, i) => {
            const y = Math.round((416 + i * 22.22) * SCALE);
            textParts.push(
                `<text x="${210 * SCALE}" y="${y}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${16.5 * SCALE}" font-weight="600" fill="${txtCol}">${i + 1}</text>`,
                `<text x="${226 * SCALE}" y="${y}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${16.5 * SCALE}" font-weight="600" fill="${txtCol}">${escXml(truncStr(s.title, 15))}</text>`
            );
        });
        textParts.push(
            `<text x="${30.4 * SCALE}" y="${592 * SCALE}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${28 * SCALE}" font-weight="700" fill="${txtCol}">${escXml(truncStr(minutes, 11))}</text>`
        );
        const gLines = wrapXmlLines(genre, 11, 2);
        gLines.forEach((gl, gi) => {
            textParts.push(
                `<text x="${210.4 * SCALE}" y="${(592 + gi * 32) * SCALE}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${28 * SCALE}" font-weight="700" fill="${txtCol}">${escXml(gl)}</text>`
            );
        });

    } else if (templateId === 'summary2' || templateId === 'summary3') {
        const isDark = templateId === 'summary2';
        const maskCol = isDark ? '#272727' : '#eff0eb';
        const txtCol = isDark ? '#eff0eb' : '#272727';
        const px = Math.round(79 * SCALE);
        const py = Math.round(27 * SCALE);
        const pw = Math.round(285 * SCALE);
        const ph = Math.round(281 * SCALE);

        maskParts.push(
            `<rect x="${px}" y="${py}" width="${pw}" height="${ph}" fill="${maskCol}"/>`,
            `<rect x="${27 * SCALE}" y="${376 * SCALE}" width="${168 * SCALE}" height="${135 * SCALE}" fill="${maskCol}"/>`,
            `<rect x="${200 * SCALE}" y="${376 * SCALE}" width="${175 * SCALE}" height="${135 * SCALE}" fill="${maskCol}"/>`,
            `<rect x="${27 * SCALE}" y="${544 * SCALE}" width="${168 * SCALE}" height="${54 * SCALE}" fill="${maskCol}"/>`,
            `<rect x="${200 * SCALE}" y="${544 * SCALE}" width="${175 * SCALE}" height="${80 * SCALE}" fill="${maskCol}"/>`
        );

        if (mainPhoto) {
            try {
                const resized = await sharpMod(mainPhoto).resize(pw, ph, { fit: 'cover' }).png().toBuffer();
                imageComposites.push({ input: resized, left: px, top: py });
            } catch (_) {}
        }

        artists.forEach((a, i) => {
            const y = Math.round((396 + i * 24) * SCALE);
            textParts.push(`<text x="${30 * SCALE}" y="${y}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${16.5 * SCALE}" font-weight="700" fill="${txtCol}">${i + 1}  ${escXml(truncStr(a, 14))}</text>`);
        });
        songs.forEach((s, i) => {
            const y = Math.round((396 + i * 24) * SCALE);
            textParts.push(`<text x="${205 * SCALE}" y="${y}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${16.5 * SCALE}" font-weight="700" fill="${txtCol}">${i + 1}  ${escXml(truncStr(s.title, 14))}</text>`);
        });
        textParts.push(
            `<text x="${30 * SCALE}" y="${580 * SCALE}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${32 * SCALE}" font-weight="800" fill="${txtCol}">${escXml(truncStr(minutes, 10))}</text>`
        );
        const gLines = wrapXmlLines(genre, 10, 2);
        gLines.forEach((gl, gi) => {
            textParts.push(
                `<text x="${205 * SCALE}" y="${(580 + gi * 34) * SCALE}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${32 * SCALE}" font-weight="800" fill="${txtCol}">${escXml(gl)}</text>`
            );
        });

    } else if (templateId === 'top-songs3') {
        const tileFill = (await addTilePattern('tilesong2', 'bg-song2-tile.jpg')) || '#1F1F1F';
        const txtCol = '#F7958C';
        for (let i = 0; i < 5; i++) {
            const sl = TOP_SONGS3_SLOTS[i];
            const cx = Math.round(50.85 * SCALE);
            const cy = Math.round(sl.cover.top * SCALE);
            const cs = Math.round(sl.cover.size * SCALE);

            maskParts.push(
                `<rect x="${cx - 2}" y="${cy - 2}" width="${cs + 4}" height="${cs + 4}" fill="${tileFill}"/>`,
                `<rect x="${24.44 * SCALE}" y="${sl.numberMask.top * SCALE}" width="${22 * SCALE}" height="${sl.numberMask.height * SCALE}" fill="${tileFill}"/>`,
                `<rect x="${sl.mask.left * SCALE}" y="${sl.mask.top * SCALE}" width="${sl.mask.width * SCALE}" height="${sl.mask.height * SCALE}" fill="${tileFill}"/>`
            );

            if (coverBufs[i]) {
                try {
                    const cov = await sharpMod(coverBufs[i]).resize(cs, cs, { fit: 'cover' }).png().toBuffer();
                    imageComposites.push({ input: cov, left: cx, top: cy });
                } catch (_) {}
            }

            textParts.push(
                `<text x="${30.37 * SCALE}" y="${(sl.number.top + 16) * SCALE}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${18 * SCALE}" font-weight="600" fill="${txtCol}">${i + 1}</text>`,
                `<text x="${sl.text.left * SCALE}" y="${(sl.title.top + 13) * SCALE}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${14.6 * SCALE}" font-weight="800" fill="${txtCol}">${escXml(truncStr(songs[i].title, 21))}</text>`,
                `<text x="${sl.text.left * SCALE}" y="${(sl.artist.top + 12) * SCALE}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${13.4 * SCALE}" font-weight="500" fill="${txtCol}">${escXml(truncStr(songs[i].artist, 25))}</text>`
            );
        }

    } else if (templateId === 'top-songs' || templateId === 'top-songs2') {
        const isBadge = templateId === 'top-songs2';
        const rows = [
            { albumTop: 158.2, albumLeft: 66, textTop: isBadge ? 182 : 172, textLeft: 152 },
            { albumTop: 235, albumLeft: 66, textTop: isBadge ? 259 : 248, textLeft: 152 },
            { albumTop: 312.4, albumLeft: 66, textTop: isBadge ? 337 : 324, textLeft: 152 },
            { albumTop: 389, albumLeft: 66, textTop: isBadge ? 413 : 403, textLeft: 152 },
            { albumTop: 466, albumLeft: 66, textTop: isBadge ? 490 : 481, textLeft: 152 }
        ];
        for (let i = 0; i < 5; i++) {
            const r = rows[i];
            const sz = Math.round(74 * SCALE);
            maskParts.push(`<rect x="${r.albumLeft * SCALE}" y="${r.albumTop * SCALE}" width="${sz}" height="${sz + 2}" fill="#292929"/>`);
            if (coverBufs[i]) {
                try {
                    const cov = await sharpMod(coverBufs[i]).resize(sz, sz, { fit: 'cover' }).png().toBuffer();
                    imageComposites.push({ input: cov, left: Math.round(r.albumLeft * SCALE), top: Math.round(r.albumTop * SCALE) });
                } catch (_) {}
            }
            if (isBadge) {
                const label = truncStr(songs[i].title, 17);
                const badgeW = Math.min(210, Math.max(52, label.length * 10.2 + 18));
                maskParts.push(`<rect x="${r.textLeft * SCALE}" y="${(r.textTop - 3) * SCALE}" width="${225 * SCALE}" height="${34 * SCALE}" fill="#292929"/>`);
                textParts.push(
                    `<rect x="${r.textLeft * SCALE}" y="${r.textTop * SCALE}" width="${badgeW * SCALE}" height="${24 * SCALE}" fill="#eff0eb"/>`,
                    `<text x="${(r.textLeft + 8) * SCALE}" y="${(r.textTop + 18) * SCALE}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${17 * SCALE}" font-weight="800" fill="#272727">${escXml(label)}</text>`
                );
            } else {
                maskParts.push(`<rect x="${r.textLeft * SCALE}" y="${r.textTop * SCALE}" width="${215 * SCALE}" height="${65 * SCALE}" fill="#292929"/>`);
                textParts.push(
                    `<text x="${r.textLeft * SCALE}" y="${(r.textTop + 17) * SCALE}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${17.5 * SCALE}" font-weight="800" fill="#eff0eb">${escXml(truncStr(songs[i].title, 19))}</text>`,
                    `<text x="${r.textLeft * SCALE}" y="${(r.textTop + 37) * SCALE}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${13 * SCALE}" font-weight="500" fill="#eff0eb">${escXml(truncStr(songs[i].artist, 25))}</text>`
                );
            }
        }

    } else if (templateId === 'top-albums') {
        const grid = [
            { top: 89, left: 34.3, size: 164.3 },
            { top: 89, left: 201.7, size: 164.3 },
            { top: 256, left: 34.2, size: 109 },
            { top: 256, left: 145.5, size: 109 },
            { top: 256, left: 257, size: 109 }
        ];
        const txts = [398, 444, 491, 538, 585];
        for (let i = 0; i < 5; i++) {
            const g = grid[i];
            const sz = Math.round(g.size * SCALE);
            maskParts.push(
                `<rect x="${Math.round(g.left * SCALE)}" y="${Math.round(g.top * SCALE)}" width="${sz}" height="${sz}" fill="#eff0eb"/>`,
                `<rect x="${49 * SCALE}" y="${txts[i] * SCALE}" width="${325 * SCALE}" height="${44 * SCALE}" fill="#eff0eb"/>`
            );
            if (coverBufs[i]) {
                try {
                    const cov = await sharpMod(coverBufs[i]).resize(sz, sz, { fit: 'cover' }).png().toBuffer();
                    imageComposites.push({ input: cov, left: Math.round(g.left * SCALE), top: Math.round(g.top * SCALE) });
                } catch (_) {}
            }
            textParts.push(
                `<rect x="${(g.left + g.size - 22) * SCALE}" y="${(g.top + g.size - 22) * SCALE}" width="${22 * SCALE}" height="${22 * SCALE}" fill="#eff0eb"/>`,
                `<text x="${(g.left + g.size - 15) * SCALE}" y="${(g.top + g.size - 6) * SCALE}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${15 * SCALE}" font-weight="800" fill="#000000">${i + 1}</text>`,
                `<text x="${54 * SCALE}" y="${(txts[i] + 19) * SCALE}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${17 * SCALE}" font-weight="800" fill="#232323">${escXml(truncStr(songs[i].title, 24))}</text>`,
                `<text x="${54 * SCALE}" y="${(txts[i] + 37) * SCALE}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${13.5 * SCALE}" font-weight="500" fill="#232323">${escXml(truncStr(songs[i].artist, 30))}</text>`
            );
        }
    }

    const maskSvg = Buffer.from(
        `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">` +
        (maskDefs.length ? `<defs>${maskDefs.join('')}</defs>` : '') +
        `${maskParts.join('')}</svg>`
    );
    const textSvg = Buffer.from(
        `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">${textParts.join('')}</svg>`
    );

    const orderedComposites = [
        { input: maskSvg, left: 0, top: 0 },
        ...imageComposites,
        { input: textSvg, left: 0, top: 0 }
    ];
    return baseImg.composite(orderedComposites).png().toBuffer();
}

async function renderWrappedBuffer(input = {}) {
    ensureRenderModules();
    ensureCanvasFont();
    const templateId = resolveTemplateId(input.template);
    const tpl = TEMPLATES[templateId] || TEMPLATES.summary;

    const artists = Array.from({ length: 5 }, (_, i) => String(input.artists?.[i] || `Artist ${i + 1}`).trim());
    const songs = Array.from({ length: 5 }, (_, i) => {
        const s = input.songs?.[i] || {};
        return {
            title: String(typeof s === 'string' ? s : (s.title || `Song ${i + 1}`)).trim(),
            artist: String(typeof s === 'string' ? (artists[i] || '') : (s.artist || artists[i] || '')).trim(),
            albumCover: typeof s === 'object' ? s.albumCover : null
        };
    });
    const minutes = String(input.minutes || '42.815').trim();
    const genre = String(input.genre || 'Indonesian Pop').trim();

    const photoBuf = input.photo ? await fetchImageBuffer(input.photo).catch(() => null) : null;
    const coverBufs = await Promise.all(
        songs.map((s) => (s.albumCover ? fetchImageBuffer(s.albumCover).catch(() => null) : Promise.resolve(null)))
    );

    if (input.useBackup) {
        return renderWrappedBackupSharp({ templateId, tpl, artists, songs, minutes, genre, photoBuf, coverBufs });
    }

    if (!canvasMod) {
        if (sharpMod) {
            return renderWrappedBackupSharp({ templateId, tpl, artists, songs, minutes, genre, photoBuf, coverBufs });
        }
        throw new Error('Modul `canvas` dan `sharp` belum terpasang di server.');
    }

    try {
        const canvas = canvasMod.createCanvas(W, H);
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingEnabled = true;

        const bgImg = await loadAssetImage(tpl.file);
        if (bgImg) {
            drawCoverImage(ctx, bgImg, 0, 0, W, H);
        } else {
            ctx.fillStyle = '#1F1F1F';
            ctx.fillRect(0, 0, W, H);
        }

        let mainPhotoImg = null;
        if (photoBuf) {
            try { mainPhotoImg = await canvasMod.loadImage(photoBuf); } catch (_) {}
        }
        const coverImgs = await Promise.all(
            coverBufs.map(async (buf) => {
                if (!buf) return null;
                try { return await canvasMod.loadImage(buf); } catch (_) { return null; }
            })
        );
        if (!mainPhotoImg) {
            mainPhotoImg = coverImgs.find(Boolean) || null;
        }

        if (templateId === 'summary') {
            const tile = await loadAssetImage('bg-2026-tile.jpg');
            const bgCol = '#1F1F1F';
            const txtCol = '#F3968F';

            ctx.fillStyle = bgCol;
            ctx.fillRect(60.5 * SCALE, 39 * SCALE, 279.6 * SCALE, 281 * SCALE);
            if (mainPhotoImg) drawCoverImage(ctx, mainPhotoImg, 60.5 * SCALE, 39 * SCALE, 279.6 * SCALE, 281 * SCALE);

            fillTiledRect(ctx, tile, bgCol, 25 * SCALE, 398 * SCALE, 180 * SCALE, 120 * SCALE, 40);
            fillTiledRect(ctx, tile, bgCol, 205 * SCALE, 398 * SCALE, 175 * SCALE, 120 * SCALE, 40);
            fillTiledRect(ctx, tile, bgCol, 25 * SCALE, 560 * SCALE, 180 * SCALE, 44 * SCALE, 40);
            fillTiledRect(ctx, tile, bgCol, 205 * SCALE, 560 * SCALE, 175 * SCALE, 74 * SCALE, 40);

            artists.forEach((name, idx) => {
                const y = 400.5 + idx * 22.22;
                drawFixedText(ctx, String(idx + 1), 30, y, 16, 17, { weight: '700', color: txtCol });
                drawFixedText(ctx, name, 47, y, 152, 17, { weight: '700', color: txtCol });
            });
            songs.forEach((s, idx) => {
                const y = 400.5 + idx * 22.22;
                drawFixedText(ctx, String(idx + 1), 210, y, 15, 17, { weight: '700', color: txtCol });
                drawFixedText(ctx, s.title, 226, y, 148, 17, { weight: '700', color: txtCol });
            });
            drawFixedText(ctx, minutes, 30.4, 564, 170, 29, { weight: '800', color: txtCol });
            drawWrappedFixedText(ctx, genre, 210.4, 564, 160, 29, 32.6, { weight: '800', color: txtCol, maxLines: 2 });

        } else if (templateId === 'summary2' || templateId === 'summary3') {
            const isDark = templateId === 'summary2';
            const maskBg = isDark ? '#272727' : '#eff0eb';
            const txtCol = isDark ? '#eff0eb' : '#272727';

            ctx.fillStyle = maskBg;
            ctx.fillRect(79 * SCALE, 27 * SCALE, 285 * SCALE, 281 * SCALE);
            if (mainPhotoImg) drawCoverImage(ctx, mainPhotoImg, 79 * SCALE, 27 * SCALE, 285 * SCALE, 281 * SCALE);
            ctx.strokeStyle = txtCol;
            ctx.lineWidth = 1.5 * SCALE;
            ctx.strokeRect(79 * SCALE, 27 * SCALE, 285 * SCALE, 281 * SCALE);

            ctx.fillStyle = maskBg;
            ctx.fillRect(27 * SCALE, 376 * SCALE, 168 * SCALE, 135 * SCALE);
            ctx.fillRect(200 * SCALE, 376 * SCALE, 175 * SCALE, 135 * SCALE);
            ctx.fillRect(27 * SCALE, 544 * SCALE, 168 * SCALE, 54 * SCALE);
            ctx.fillRect(200 * SCALE, 544 * SCALE, 175 * SCALE, 80 * SCALE);

            artists.forEach((name, idx) => {
                const y = 380 + idx * 24;
                drawFixedText(ctx, String(idx + 1), 30, y, 18, 17, { weight: '800', color: txtCol });
                drawFixedText(ctx, name, 49, y, 144, 17, { weight: '700', color: txtCol });
            });
            songs.forEach((s, idx) => {
                const y = 380 + idx * 24;
                drawFixedText(ctx, String(idx + 1), 206, y, 18, 17, { weight: '800', color: txtCol });
                drawFixedText(ctx, s.title, 225, y, 146, 17, { weight: '700', color: txtCol });
            });
            drawFixedText(ctx, minutes, 30, 548, 165, 34, { weight: '800', color: txtCol });
            drawWrappedFixedText(ctx, genre, 205, 548, 165, 34, 36, { weight: '800', color: txtCol, maxLines: 2 });

        } else if (templateId === 'top-songs3') {
            const tile = await loadAssetImage('bg-song2-tile.jpg');
            const bgCol = '#1F1F1F';
            const txtCol = '#F7958C';
            TOP_SONGS3_SLOTS.forEach((sl, idx) => {
                fillTiledRect(ctx, tile, bgCol, (50.85 - 1) * SCALE, (sl.cover.top - 1) * SCALE, (sl.cover.size + 2) * SCALE, (sl.cover.size + 2) * SCALE, 40);
                fillTiledRect(ctx, tile, bgCol, 24.44 * SCALE, sl.numberMask.top * SCALE, 22 * SCALE, sl.numberMask.height * SCALE, 40);
                fillTiledRect(ctx, tile, bgCol, sl.mask.left * SCALE, sl.mask.top * SCALE, sl.mask.width * SCALE, sl.mask.height * SCALE, 40);
                if (coverImgs[idx]) {
                    drawCoverImage(ctx, coverImgs[idx], 50.85 * SCALE, sl.cover.top * SCALE, sl.cover.size * SCALE, sl.cover.size * SCALE);
                }
                drawFixedText(ctx, String(idx + 1), 30.37, sl.number.top, 20, 18.2, { weight: '600', color: txtCol });
                drawFixedText(ctx, songs[idx].title, sl.text.left, sl.title.top, 355.56 - sl.text.left, 14.6, { weight: '800', color: txtCol });
                drawFixedText(ctx, songs[idx].artist, sl.text.left, sl.artist.top, 355.56 - sl.text.left, 13.5, { weight: '500', color: txtCol });
            });

        } else if (templateId === 'top-songs') {
            const rows = [
                { albumTop: 158.2, albumLeft: 66, textTop: 172, textLeft: 152 },
                { albumTop: 235, albumLeft: 66, textTop: 248, textLeft: 152 },
                { albumTop: 312.4, albumLeft: 66, textTop: 324, textLeft: 152 },
                { albumTop: 389, albumLeft: 66, textTop: 403, textLeft: 152 },
                { albumTop: 466, albumLeft: 66, textTop: 481, textLeft: 152 }
            ];
            rows.forEach((r, idx) => {
                ctx.fillStyle = '#292929';
                ctx.fillRect(r.albumLeft * SCALE, r.albumTop * SCALE, 74 * SCALE, 75 * SCALE);
                if (coverImgs[idx]) drawCoverImage(ctx, coverImgs[idx], r.albumLeft * SCALE, r.albumTop * SCALE, 74 * SCALE, 74 * SCALE);
                ctx.fillStyle = '#292929';
                ctx.fillRect(r.textLeft * SCALE, r.textTop * SCALE, 215 * SCALE, 65 * SCALE);
                drawFixedText(ctx, songs[idx].title, r.textLeft, r.textTop, 195, 18, { weight: '800', color: '#eff0eb' });
                drawFixedText(ctx, songs[idx].artist, r.textLeft, r.textTop + 21, 195, 13, { weight: '500', color: '#eff0eb' });
            });

        } else if (templateId === 'top-songs2') {
            const rows = [
                { albumTop: 158.2, albumLeft: 66, textTop: 182, textLeft: 152 },
                { albumTop: 235, albumLeft: 66, textTop: 259, textLeft: 152 },
                { albumTop: 312.4, albumLeft: 66, textTop: 337, textLeft: 152 },
                { albumTop: 389, albumLeft: 66, textTop: 413, textLeft: 152 },
                { albumTop: 466, albumLeft: 66, textTop: 490, textLeft: 152 }
            ];
            rows.forEach((r, idx) => {
                ctx.fillStyle = '#292929';
                ctx.fillRect(r.albumLeft * SCALE, r.albumTop * SCALE, 74 * SCALE, 75 * SCALE);
                if (coverImgs[idx]) drawCoverImage(ctx, coverImgs[idx], r.albumLeft * SCALE, r.albumTop * SCALE, 74 * SCALE, 74 * SCALE);
                ctx.fillStyle = '#292929';
                ctx.fillRect(r.textLeft * SCALE, (r.textTop - 3) * SCALE, 225 * SCALE, 34 * SCALE);
                ctx.font = `800 ${17.5 * SCALE}px ${FONT_STACK}`;
                const textW = Math.min(194, ctx.measureText(songs[idx].title).width / SCALE);
                const badgeW = Math.max(40, Math.min(210, textW + 16));
                ctx.fillStyle = '#eff0eb';
                ctx.fillRect(r.textLeft * SCALE, r.textTop * SCALE, badgeW * SCALE, 24 * SCALE);
                drawFixedText(ctx, songs[idx].title, r.textLeft + 8, r.textTop + 3, 194, 17.5, { weight: '800', color: '#272727' });
            });

        } else if (templateId === 'top-albums') {
            const grid = [
                { top: 89, left: 34.3, size: 164.3 },
                { top: 89, left: 201.7, size: 164.3 },
                { top: 256, left: 34.2, size: 109 },
                { top: 256, left: 145.5, size: 109 },
                { top: 256, left: 257, size: 109 }
            ];
            const txts = [398, 444, 491, 538, 585];
            grid.forEach((g, idx) => {
                ctx.fillStyle = '#eff0eb';
                ctx.fillRect(g.left * SCALE, g.top * SCALE, g.size * SCALE, g.size * SCALE);
                if (coverImgs[idx]) drawCoverImage(ctx, coverImgs[idx], g.left * SCALE, g.top * SCALE, g.size * SCALE, g.size * SCALE);
                ctx.fillStyle = '#eff0eb';
                ctx.fillRect((g.left + g.size - 22) * SCALE, (g.top + g.size - 22) * SCALE, 22 * SCALE, 22 * SCALE);
                drawFixedText(ctx, String(idx + 1), g.left + g.size - 16, g.top + g.size - 19, 18, 15, { weight: '800', color: '#000000' });
            });
            txts.forEach((y, idx) => {
                ctx.fillStyle = '#eff0eb';
                ctx.fillRect(49 * SCALE, y * SCALE, 325 * SCALE, 44 * SCALE);
                drawFixedText(ctx, songs[idx].title, 54, y + 3, 315, 17.5, { weight: '800', color: '#232323' });
                drawFixedText(ctx, songs[idx].artist, 54, y + 23, 315, 13.5, { weight: '500', color: '#232323' });
            });
        }

        return canvas.toBuffer('image/png');
    } catch (canvasErr) {
        if (sharpMod) {
            return renderWrappedBackupSharp({ templateId, tpl, artists, songs, minutes, genre, photoBuf, coverBufs });
        }
        throw canvasErr;
    }
}

module.exports = {
    TEMPLATES,
    resolveTemplateId,
    searchSpotifyTrack,
    renderWrappedBuffer
};
