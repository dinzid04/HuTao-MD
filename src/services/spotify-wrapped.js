/**
 * Custom Spotify Wrapped Generator (100% Lokal / Offline-Ready Backup dari custom-spotify-wrappedmu.vercel.app)
 * - Menggunakan koordinat & aset template lokal di assets/wrapped/ sehingga TETAP JALAN walau web down!
 * - Mendukung 7 template asli: summary (2026), top-songs3 (2026), summary2, summary3, top-songs, top-songs2, top-albums
 * - Mendukung Mode Otomatis via YouTube Music Search (auto ambil judul, artis, dan cover album HD) & Mode Manual
 * - Render HD 800x1422 (2x scale dari 400x711) via node-canvas (atau fallback sharp)
 */

const fs = require('fs');
const path = require('path');
const axios = require('axios');

let canvasMod = null;
try { canvasMod = require('canvas'); } catch (_) {}

let sharpMod = null;
try { sharpMod = require('sharp'); } catch (_) {}

let ytSearch = null;
try { ytSearch = require('yt-search'); } catch (_) {}

let ytFallback = null;
try { ytFallback = require('./yt-search-fallback'); } catch (_) {}

const ASSETS_DIR = path.join(process.cwd(), 'assets', 'wrapped');
const WEB_BASE = 'https://custom-spotify-wrappedmu.vercel.app/images';
const SCALE = 2; // 400x711 * 2 = 800x1422 HD
const W = 400 * SCALE;
const H = 711 * SCALE;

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
    const k = String(raw || '').toLowerCase().trim();
    if (TEMPLATES[k]) return k;
    if (['2026', 'summary2026', 's1', '1'].includes(k)) return 'summary';
    if (['top2026', 'songs2026', 'ts3', '2'].includes(k)) return 'top-songs3';
    if (['dark', 's2', '3'].includes(k)) return 'summary2';
    if (['light', 's3', '4'].includes(k)) return 'summary3';
    if (['songs', 'topsongs', 'ts1', '5'].includes(k)) return 'top-songs';
    if (['songs2', 'ts2', '6'].includes(k)) return 'top-songs2';
    if (['albums', 'album', 'topalbums', '7'].includes(k)) return 'top-albums';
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

async function loadAssetImage(filename) {
    if (!canvasMod) return null;
    const localPath = path.join(ASSETS_DIR, filename);
    if (fs.existsSync(localPath)) {
        return canvasMod.loadImage(localPath);
    }
    // Fallback download dari web jika aset lokal belum ada, lalu cache ke assets/wrapped/
    try {
        const buf = await fetchImageBuffer(`${WEB_BASE}/${filename}`);
        if (buf && buf.length > 100) {
            try {
                fs.mkdirSync(ASSETS_DIR, { recursive: true });
                fs.writeFileSync(localPath, buf);
            } catch (_) {}
            return canvasMod.loadImage(buf);
        }
    } catch (_) {}
    return null;
}

function cleanTrackTitle(rawTitle = '', artistHint = '') {
    let t = String(rawTitle || '').trim();
    t = t.replace(/\s*[\(\[](?:official\s*(?:music\s*)?video|official\s*audio|lyric\s*video|lyrics?|mv|hd|4k|audio|visualizer|live)[\)\]]/gi, '');
    t = t.replace(/\s*\|\s*.*$/, '').trim();
    if (artistHint && t.includes(' - ')) {
        const parts = t.split(' - ');
        if (parts.length >= 2) {
            return { artist: parts[0].trim(), title: parts.slice(1).join(' - ').trim() };
        }
    }
    if (t.includes(' - ')) {
        const [a, ...rest] = t.split(' - ');
        return { artist: a.trim(), title: rest.join(' - ').trim() };
    }
    return { artist: String(artistHint || '').replace(/\s*-\s*Topic$/i, '').trim() || 'Unknown Artist', title: t || 'Unknown Song' };
}

/**
 * Cari data lagu/artis lewat YouTube Music Search (yt-search + fallback)
 * Mengembalikan { title, artist, albumCover, duration }
 */
async function searchYouTubeMusicTrack(query) {
    const q = String(query || '').trim();
    if (!q) return { title: 'Unknown', artist: 'Unknown', albumCover: null };

    // 1. Coba yt-search dengan kata kunci music / topic
    if (ytSearch) {
        try {
            const res = await ytSearch(`${q} official audio`);
            const videos = Array.isArray(res?.videos) ? res.videos : [];
            const pick = videos.find((v) => v.seconds > 60 && v.seconds < 600) || videos[0];
            if (pick) {
                const parsed = cleanTrackTitle(pick.title, pick.author?.name);
                const thumb = pick.thumbnail || pick.image || (pick.videoId ? `https://i.ytimg.com/vi/${pick.videoId}/hqdefault.jpg` : null);
                return {
                    title: parsed.title,
                    artist: parsed.artist,
                    albumCover: thumb,
                    videoId: pick.videoId
                };
            }
        } catch (_) {}
    }

    // 2. Fallback yt-search-fallback bawaan bot
    if (ytFallback && typeof ytFallback.searchYouTube === 'function') {
        try {
            const list = await ytFallback.searchYouTube(`${q} song`, 3);
            const pick = Array.isArray(list) ? list[0] : null;
            if (pick) {
                const parsed = cleanTrackTitle(pick.title, pick.author?.name || pick.channel);
                return {
                    title: parsed.title,
                    artist: parsed.artist,
                    albumCover: pick.thumbnail || pick.image || null
                };
            }
        } catch (_) {}
    }

    // 3. Fallback parsing teks manual jika pencarian gagal
    const parsed = cleanTrackTitle(q);
    return { title: parsed.title, artist: parsed.artist, albumCover: null };
}

function drawCoverImage(ctx, img, x, y, w, h) {
    if (!img) return;
    const iw = img.width || 1;
    const ih = img.height || 1;
    const scale = Math.max(w / iw, h / ih);
    const sw = w / scale;
    const sh = h / scale;
    const sx = (iw - sw) / 2;
    const sy = (ih - sh) / 2;
    ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

function fillTiledRect(ctx, tileImg, fallbackColor, x, y, w, h, tileSize = 40) {
    ctx.save();
    ctx.fillStyle = fallbackColor;
    ctx.fillRect(x, y, w, h);
    if (tileImg) {
        ctx.beginPath();
        ctx.rect(x, y, w, h);
        ctx.clip();
        const ts = tileSize * SCALE;
        for (let ty = y - (y % ts); ty < y + h; ty += ts) {
            for (let tx = x - (x % ts); tx < x + w; tx += ts) {
                ctx.drawImage(tileImg, tx, ty, ts, ts);
            }
        }
    }
    ctx.restore();
}

function drawFitText(ctx, text, x, y, maxWidth, baseSize, { weight = '700', color = '#ffffff', align = 'left' } = {}) {
    const str = String(text || '').trim();
    if (!str) return;
    let size = baseSize * SCALE;
    const minSize = Math.max(10 * SCALE, size * 0.55);
    const fontFamily = 'sans-serif';
    ctx.textAlign = align;
    ctx.textBaseline = 'top';
    ctx.fillStyle = color;

    while (size > minSize) {
        ctx.font = `${weight} ${size}px ${fontFamily}`;
        if (ctx.measureText(str).width <= maxWidth * SCALE) break;
        size -= 1;
    }

    let out = str;
    ctx.font = `${weight} ${size}px ${fontFamily}`;
    if (ctx.measureText(out).width > maxWidth * SCALE) {
        while (out.length > 3 && ctx.measureText(out + '…').width > maxWidth * SCALE) {
            out = out.slice(0, -1);
        }
        out += '…';
    }
    ctx.fillText(out, x * SCALE, y * SCALE);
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
    const s = String(str || '').trim();
    return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/**
 * Backup Renderer #1 (100% Mandiri via Sharp + SVG Overlay, TIDAK butuh node-canvas!)
 * Dipakai otomatis jika node-canvas error / belum terinstall, atau saat user memilih mode backup.
 */
async function renderWrappedBackupSharp({ templateId, tpl, artists, songs, minutes, genre, photoBuf, coverBufs }) {
    if (!sharpMod) {
        throw new Error('Modul sharp tidak tersedia untuk backup renderer.');
    }

    const localBg = path.join(ASSETS_DIR, tpl.file);
    let bgBuf = fs.existsSync(localBg) ? fs.readFileSync(localBg) : null;
    if (!bgBuf) {
        bgBuf = await fetchImageBuffer(`${WEB_BASE}/${tpl.file}`).catch(() => null);
    }

    let baseImg = bgBuf
        ? sharpMod(bgBuf).resize(W, H, { fit: 'cover' })
        : sharpMod({ create: { width: W, height: H, channels: 4, background: { r: 18, g: 18, b: 18, alpha: 1 } } });

    const composites = [];
    const mainPhoto = photoBuf || coverBufs.find(Boolean) || null;
    const svgParts = [];

    if (templateId === 'summary' || templateId === 'summary2' || templateId === 'summary3') {
        const isLight = templateId !== 'summary2';
        const maskCol = templateId === 'summary' ? '#F2F1EC' : (isLight ? '#eff0eb' : '#272727');
        const txtCol = isLight ? '#191414' : '#eff0eb';
        const px = Math.round((templateId === 'summary' ? 60.5 : 79) * SCALE);
        const py = Math.round((templateId === 'summary' ? 39 : 27) * SCALE);
        const pw = Math.round((templateId === 'summary' ? 279.6 : 285) * SCALE);
        const ph = Math.round(281 * SCALE);

        if (mainPhoto) {
            try {
                const resized = await sharpMod(mainPhoto).resize(pw, ph, { fit: 'cover' }).png().toBuffer();
                composites.push({ input: resized, left: px, top: py });
            } catch (_) {}
        }

        const topY = templateId === 'summary' ? 401 : 378;
        const stepY = templateId === 'summary' ? 22.5 : 24;
        const statY = templateId === 'summary' ? 562 : 545;

        svgParts.push(
            `<rect x="${25 * SCALE}" y="${topY * SCALE}" width="${180 * SCALE}" height="${125 * SCALE}" fill="${maskCol}" rx="6"/>`,
            `<rect x="${205 * SCALE}" y="${topY * SCALE}" width="${173 * SCALE}" height="${125 * SCALE}" fill="${maskCol}" rx="6"/>`,
            `<rect x="${25 * SCALE}" y="${statY * SCALE}" width="${180 * SCALE}" height="${48 * SCALE}" fill="${maskCol}" rx="6"/>`,
            `<rect x="${205 * SCALE}" y="${statY * SCALE}" width="${173 * SCALE}" height="${70 * SCALE}" fill="${maskCol}" rx="6"/>`
        );

        artists.forEach((a, i) => {
            const y = Math.round((topY + 18 + i * stepY) * SCALE);
            svgParts.push(`<text x="${30 * SCALE}" y="${y}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${15.5 * SCALE}" font-weight="700" fill="${txtCol}">${i + 1}  ${escXml(truncStr(a, 18))}</text>`);
        });
        songs.forEach((s, i) => {
            const y = Math.round((topY + 18 + i * stepY) * SCALE);
            svgParts.push(`<text x="${210 * SCALE}" y="${y}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${15.5 * SCALE}" font-weight="700" fill="${txtCol}">${i + 1}  ${escXml(truncStr(s.title, 18))}</text>`);
        });
        svgParts.push(
            `<text x="${30 * SCALE}" y="${(statY + 32) * SCALE}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${26 * SCALE}" font-weight="800" fill="${txtCol}">${escXml(truncStr(minutes, 14))}</text>`,
            `<text x="${210 * SCALE}" y="${(statY + 32) * SCALE}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${24 * SCALE}" font-weight="800" fill="${txtCol}">${escXml(truncStr(genre, 16))}</text>`
        );
    } else {
        // Template Top Songs / Top Albums backup layout
        const bgMask = templateId === 'top-albums' ? '#eff0eb' : (templateId === 'top-songs3' ? '#1F1F1F' : '#292929');
        const txtCol = templateId === 'top-albums' ? '#232323' : (templateId === 'top-songs3' ? '#F7958C' : '#eff0eb');
        const startY = 160;
        const rowH = 82;

        for (let i = 0; i < 5; i++) {
            const y = Math.round((startY + i * rowH) * SCALE);
            const sz = Math.round(70 * SCALE);
            const lx = Math.round(52 * SCALE);
            if (coverBufs[i]) {
                try {
                    const cov = await sharpMod(coverBufs[i]).resize(sz, sz, { fit: 'cover' }).png().toBuffer();
                    composites.push({ input: cov, left: lx, top: y });
                } catch (_) {}
            }
            svgParts.push(
                `<rect x="${134 * SCALE}" y="${y}" width="${235 * SCALE}" height="${sz}" fill="${bgMask}" rx="8"/>`,
                `<text x="${24 * SCALE}" y="${y + 42 * SCALE}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${19 * SCALE}" font-weight="800" fill="${txtCol}">${i + 1}</text>`,
                `<text x="${144 * SCALE}" y="${y + 30 * SCALE}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${16 * SCALE}" font-weight="800" fill="${txtCol}">${escXml(truncStr(songs[i].title, 22))}</text>`,
                `<text x="${144 * SCALE}" y="${y + 52 * SCALE}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${13 * SCALE}" font-weight="500" fill="${txtCol}" opacity="0.85">${escXml(truncStr(songs[i].artist, 26))}</text>`
            );
        }
    }

    const svgOverlay = Buffer.from(
        `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">${svgParts.join('')}</svg>`
    );
    composites.push({ input: svgOverlay, left: 0, top: 0 });
    return baseImg.composite(composites).png().toBuffer();
}

async function renderWrappedBuffer(input = {}) {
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

    // Pre-fetch photo & cover buffers agar bisa dipakai baik oleh primary (canvas) maupun backup (sharp)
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
        ctx.fillStyle = '#121212';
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

    // ==================== RENDER PER TEMPLATE (KOORDINAT PERSIS WEB) ====================
    if (templateId === 'summary') {
        const tile = await loadAssetImage('bg-2026-tile.jpg');
        const bgCol = '#F2F1EC';
        const txtCol = '#191414';

        // Foto utama (top:39, left:60.5, width:279.6, height:281)
        ctx.fillStyle = bgCol;
        ctx.fillRect(60.5 * SCALE, 39 * SCALE, 279.6 * SCALE, 281 * SCALE);
        if (mainPhotoImg) drawCoverImage(ctx, mainPhotoImg, 60.5 * SCALE, 39 * SCALE, 279.6 * SCALE, 281 * SCALE);

        // Mask area teks
        fillTiledRect(ctx, tile, bgCol, 25 * SCALE, 401.1 * SCALE, 180 * SCALE, 114.8 * SCALE, 40);
        fillTiledRect(ctx, tile, bgCol, 205 * SCALE, 401.1 * SCALE, 173 * SCALE, 114.8 * SCALE, 40);
        fillTiledRect(ctx, tile, bgCol, 25 * SCALE, 562.2 * SCALE, 180 * SCALE, 37 * SCALE, 40);
        fillTiledRect(ctx, tile, bgCol, 205 * SCALE, 562.2 * SCALE, 173 * SCALE, 66.7 * SCALE, 40);

        // Artis 1-5
        artists.forEach((name, idx) => {
            const y = 402 + idx * 22.22;
            drawFitText(ctx, String(idx + 1), 30, y, 16, 16.5, { weight: '600', color: txtCol });
            drawFitText(ctx, name, 47, y, 152, 16.5, { weight: '600', color: txtCol });
        });
        // Lagu 1-5
        songs.forEach((s, idx) => {
            const y = 402 + idx * 22.22;
            drawFitText(ctx, String(idx + 1), 210, y, 15, 16.5, { weight: '600', color: txtCol });
            drawFitText(ctx, s.title, 226, y, 148, 16.5, { weight: '600', color: txtCol });
        });
        // Menit & Genre
        drawFitText(ctx, minutes, 30.4, 564, 170, 28, { weight: '700', color: txtCol });
        drawFitText(ctx, genre, 210.4, 564, 160, 26, { weight: '700', color: txtCol });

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

        // Mask
        ctx.fillStyle = maskBg;
        ctx.fillRect(27 * SCALE, 378 * SCALE, 165 * SCALE, 132 * SCALE);
        ctx.fillRect(202 * SCALE, 378 * SCALE, 170 * SCALE, 132 * SCALE);
        ctx.fillRect(27 * SCALE, 545 * SCALE, 165 * SCALE, 50 * SCALE);
        ctx.fillRect(202 * SCALE, 545 * SCALE, 170 * SCALE, 75 * SCALE);

        artists.forEach((name, idx) => {
            const y = 380 + idx * 24;
            drawFitText(ctx, String(idx + 1), 30, y, 18, 17, { weight: '800', color: txtCol });
            drawFitText(ctx, name, 49, y, 142, 16.5, { weight: '700', color: txtCol });
        });
        songs.forEach((s, idx) => {
            const y = 380 + idx * 24;
            drawFitText(ctx, String(idx + 1), 206, y, 18, 17, { weight: '800', color: txtCol });
            drawFitText(ctx, s.title, 225, y, 145, 16.5, { weight: '700', color: txtCol });
        });
        drawFitText(ctx, minutes, 30, 548, 165, 34, { weight: '800', color: txtCol });
        drawFitText(ctx, genre, 205, 548, 165, 30, { weight: '800', color: txtCol });

    } else if (templateId === 'top-songs3') {
        const tile = await loadAssetImage('bg-song2-tile.jpg');
        const bgCol = '#1F1F1F';
        const txtCol = '#F7958C';
        const slots = [
            { cover: { top: 187.41, size: 91.11 }, mask: { top: 215.93, left: 142.96, width: 212.59, height: 35.19 }, numberMask: { top: 224.07, height: 16.67 }, number: { top: 223.66 }, text: { left: 155.19 }, title: { top: 216.78 }, artist: { top: 234.34 } },
            { cover: { top: 278.52, size: 82.22 }, mask: { top: 302.59, left: 134.07, width: 221.48, height: 31.85 }, numberMask: { top: 310.37, height: 17.41 }, number: { top: 309.95 }, text: { left: 146.67 }, title: { top: 303.44 }, artist: { top: 321 } },
            { cover: { top: 361.11, size: 72.96 }, mask: { top: 380.74, left: 124.81, width: 230.74, height: 31.48 }, numberMask: { top: 388.52, height: 17.41 }, number: { top: 388.1 }, text: { left: 137.78 }, title: { top: 381.59 }, artist: { top: 398.78 } },
            { cover: { top: 434.44, size: 63.33 }, mask: { top: 448.89, left: 115.19, width: 220.37, height: 31.48 }, numberMask: { top: 457.41, height: 17.04 }, number: { top: 456.99 }, text: { left: 128.15 }, title: { top: 449.74 }, artist: { top: 466.93 } },
            { cover: { top: 498.15, size: 54.44 }, mask: { top: 507.78, left: 106.3, width: 220.26, height: 31.85 }, numberMask: { top: 516.67, height: 17.41 }, number: { top: 516.25 }, text: { left: 119.26 }, title: { top: 508.63 }, artist: { top: 526.19 } }
        ];
        slots.forEach((sl, idx) => {
            fillTiledRect(ctx, tile, bgCol, 50.85 * SCALE, (sl.cover.top - 1) * SCALE, (sl.cover.size + 2) * SCALE, (sl.cover.size + 2) * SCALE, 40);
            fillTiledRect(ctx, tile, bgCol, 24.44 * SCALE, sl.numberMask.top * SCALE, 20.74 * SCALE, sl.numberMask.height * SCALE, 40);
            fillTiledRect(ctx, tile, bgCol, sl.mask.left * SCALE, sl.mask.top * SCALE, sl.mask.width * SCALE, sl.mask.height * SCALE, 40);
            if (coverImgs[idx]) {
                drawCoverImage(ctx, coverImgs[idx], 50.85 * SCALE, (sl.cover.top - 1) * SCALE, (sl.cover.size + 2) * SCALE, (sl.cover.size + 2) * SCALE);
            }
            drawFitText(ctx, String(idx + 1), 30.37, sl.number.top, 20, 18, { weight: '600', color: txtCol });
            drawFitText(ctx, songs[idx].title, sl.text.left, sl.title.top, 355.56 - sl.text.left, 14.6, { weight: '800', color: txtCol });
            drawFitText(ctx, songs[idx].artist, sl.text.left, sl.artist.top, 355.56 - sl.text.left, 13.5, { weight: '500', color: txtCol });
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
            ctx.fillRect(r.textLeft * SCALE, r.textTop * SCALE, 200 * SCALE, 65 * SCALE);
            drawFitText(ctx, songs[idx].title, r.textLeft, r.textTop, 195, 18, { weight: '800', color: '#eff0eb' });
            drawFitText(ctx, songs[idx].artist, r.textLeft, r.textTop + 22, 195, 13, { weight: '500', color: '#eff0eb' });
        });

    } else if (templateId === 'top-songs2') {
        const rows = [
            { albumTop: 158.2, albumLeft: 66, textTop: 182, textLeft: 152 },
            { albumTop: 235, albumLeft: 66, textTop: 258, textLeft: 152 },
            { albumTop: 312.4, albumLeft: 66, textTop: 334, textLeft: 152 },
            { albumTop: 389, albumLeft: 66, textTop: 413, textLeft: 152 },
            { albumTop: 466, albumLeft: 66, textTop: 491, textLeft: 152 }
        ];
        rows.forEach((r, idx) => {
            ctx.fillStyle = '#292929';
            ctx.fillRect(r.albumLeft * SCALE, r.albumTop * SCALE, 74 * SCALE, 74 * SCALE);
            if (coverImgs[idx]) drawCoverImage(ctx, coverImgs[idx], r.albumLeft * SCALE, r.albumTop * SCALE, 74 * SCALE, 74 * SCALE);
            ctx.fillStyle = '#eff0eb';
            ctx.fillRect(r.textLeft * SCALE, r.textTop * SCALE, 210 * SCALE, 26 * SCALE);
            drawFitText(ctx, songs[idx].title, r.textLeft + 6, r.textTop + 3, 198, 17, { weight: '800', color: '#272727' });
        });

    } else if (templateId === 'top-albums') {
        const grid = [
            { top: 89, left: 34.3, size: 164.3 },
            { top: 89, left: 201.7, size: 164.3 },
            { top: 256, left: 34.2, size: 109 },
            { top: 256, left: 145.5, size: 109 },
            { top: 256, left: 257, size: 109 }
        ];
        const txts = [
            { top: 398, left: 49 },
            { top: 444, left: 49 },
            { top: 491, left: 49 },
            { top: 538, left: 49 },
            { top: 585, left: 49 }
        ];
        grid.forEach((g, idx) => {
            ctx.fillStyle = '#eff0eb';
            ctx.fillRect(g.left * SCALE, g.top * SCALE, g.size * SCALE, g.size * SCALE);
            if (coverImgs[idx]) drawCoverImage(ctx, coverImgs[idx], g.left * SCALE, g.top * SCALE, g.size * SCALE, g.size * SCALE);
            // Badge angka kanan bawah
            ctx.fillStyle = '#eff0eb';
            ctx.fillRect((g.left + g.size - 22) * SCALE, (g.top + g.size - 22) * SCALE, 22 * SCALE, 22 * SCALE);
            drawFitText(ctx, String(idx + 1), g.left + g.size - 16, g.top + g.size - 19, 18, 15, { weight: '800', color: '#000000' });
        });
        txts.forEach((t, idx) => {
            ctx.fillStyle = '#eff0eb';
            ctx.fillRect(t.left * SCALE, t.top * SCALE, 315 * SCALE, 44 * SCALE);
            drawFitText(ctx, songs[idx].title, t.left + 5, t.top + 3, 305, 17, { weight: '800', color: '#232323' });
            drawFitText(ctx, songs[idx].artist, t.left + 5, t.top + 23, 305, 13.5, { weight: '500', color: '#232323' });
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
    searchYouTubeMusicTrack,
    renderWrappedBuffer
};
