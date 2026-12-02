const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const axios = require('axios');
const ytdlp = require('./ytdlp');

const nativeImport = new Function('specifier', 'return import(specifier)');
const SCRAPERS_DIR = path.join(__dirname, 'scrapers');

const moduleCache = {};

async function loadScraper(filename) {
    if (moduleCache[filename]) return moduleCache[filename];
    const fullPath = path.join(SCRAPERS_DIR, filename);
    const mod = await nativeImport(pathToFileURL(fullPath).href);
    moduleCache[filename] = mod;
    return mod;
}

function ensureFfmpegPath() {
    if (process.env.FFMPEG_PATH && fs.existsSync(process.env.FFMPEG_PATH)) {
        return process.env.FFMPEG_PATH;
    }
    try {
        const ff = require('@ffmpeg-installer/ffmpeg');
        if (ff && ff.path) {
            try { fs.chmodSync(ff.path, 0o755); } catch (_) {}
            process.env.FFMPEG_PATH = ff.path;
            return ff.path;
        }
    } catch (_) {}
    return 'ffmpeg';
}

function isYoutubeUrl(input) {
    if (!input || typeof input !== 'string') return false;
    return /(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/|live\/)|youtu\.be\/|music\.youtube\.com\/watch\?v=)/i.test(input);
}

function extractYoutubeUrl(input) {
    if (!input || typeof input !== 'string') return null;
    const match = input.match(/https?:\/\/(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be)\/[^\s]+/i);
    return match ? match[0] : null;
}

function extractVideoId(input) {
    if (!input) return null;
    const str = String(input).trim();
    const m = str.match(/(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([a-zA-Z0-9_-]{11})/);
    if (m) return m[1];
    if (/^[a-zA-Z0-9_-]{11}$/.test(str)) return str;
    return null;
}

function formatDurationSec(sec) {
    const n = Number(sec);
    if (!Number.isFinite(n) || n <= 0) return '-';
    const total = Math.round(n);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    return `${m}:${String(s).padStart(2, '0')}`;
}

function formatSize(bytes) {
    const n = Number(bytes);
    if (!Number.isFinite(n) || n <= 0) return '-';
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function sanitizeFilename(name, fallback = 'audio') {
    const cleaned = String(name || fallback)
        .replace(/[/\\?%*:|"<>]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 80);
    return cleaned || fallback;
}

function parseQualityScore(q) {
    const m = String(q || '').match(/(\d{3,4})/);
    return m ? parseInt(m[1], 10) : 0;
}

function isLikelyHtmlOrJsonBuffer(buf) {
    if (!Buffer.isBuffer(buf) || buf.length < 16) return true;
    const head = buf.subarray(0, 64).toString('utf8').trim().toLowerCase();
    return head.startsWith('<!doctype') || head.startsWith('<html') || head.startsWith('{"status":false') || head.startsWith('{"error"');
}

const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

async function downloadBufferSafe(url, extraHeaders = {}, minBytes = 4096) {
    if (!url || !/^https?:\/\//i.test(String(url))) return null;
    try {
        const res = await axios.get(url, {
            responseType: 'arraybuffer',
            timeout: 60000,
            maxRedirects: 5,
            headers: {
                'User-Agent': BROWSER_UA,
                ...extraHeaders
            }
        });
        const buf = Buffer.from(res.data || []);
        if (buf.length < minBytes) return null;
        if (minBytes >= 4096 && isLikelyHtmlOrJsonBuffer(buf)) return null;
        return buf;
    } catch (_) {
        return null;
    }
}

async function downloadUrlToFile(url, destPath, extraHeaders = {}, minBytes = 16384, maxBytes = 110 * 1024 * 1024) {
    if (!url || !/^https?:\/\//i.test(String(url))) return false;
    try {
        const res = await axios({
            method: 'GET',
            url,
            responseType: 'stream',
            timeout: 120000,
            maxRedirects: 5,
            headers: {
                'User-Agent': BROWSER_UA,
                ...extraHeaders
            }
        });
        if (res.status >= 400) {
            try { res.data?.destroy?.(); } catch (_) {}
            return false;
        }
        const ctype = String(res.headers?.['content-type'] || '').toLowerCase();
        if (ctype.includes('text/html') || ctype.includes('application/json')) {
            try { res.data?.destroy?.(); } catch (_) {}
            return false;
        }
        await new Promise((resolve, reject) => {
            const writer = fs.createWriteStream(destPath);
            let total = 0;
            res.data.on('data', (chunk) => {
                total += chunk.length;
                if (total > maxBytes) {
                    res.data.destroy(new Error('File terlalu besar (>110MB)'));
                    writer.destroy();
                }
            });
            res.data.on('error', reject);
            writer.on('error', reject);
            writer.on('finish', resolve);
            res.data.pipe(writer);
        });
        if (!fs.existsSync(destPath)) return false;
        const stat = fs.statSync(destPath);
        if (stat.size < minBytes) {
            try { fs.unlinkSync(destPath); } catch (_) {}
            return false;
        }
        const fd = fs.openSync(destPath, 'r');
        const headBuf = Buffer.alloc(64);
        fs.readSync(fd, headBuf, 0, 64, 0);
        fs.closeSync(fd);
        if (isLikelyHtmlOrJsonBuffer(headBuf)) {
            try { fs.unlinkSync(destPath); } catch (_) {}
            return false;
        }
        return true;
    } catch (_) {
        try { if (fs.existsSync(destPath)) fs.unlinkSync(destPath); } catch {}
        return false;
    }
}

async function fetchThumbnailBuffer(primaryUrl, videoId) {
    const candidates = [
        primaryUrl,
        videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : null,
        videoId ? `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg` : null
    ].filter(Boolean);

    for (const url of candidates) {
        const buf = await downloadBufferSafe(url, { Referer: 'https://www.youtube.com/' }, 1024);
        if (buf) return buf;
    }
    return null;
}

async function resolveYoutubeTarget(input, preferMusic = false) {
    const raw = String(input || '').trim();
    if (!raw) throw new Error('URL atau kata kunci YouTube wajib diisi.');

    const foundUrl = extractYoutubeUrl(raw);
    const directId = extractVideoId(foundUrl || raw);
    if (foundUrl || directId) {
        const videoId = directId;
        const watchUrl = videoId ? `https://www.youtube.com/watch?v=${videoId}` : foundUrl;
        let meta = {
            url: watchUrl,
            videoId,
            title: '',
            author: '',
            duration: '',
            thumbnail: videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : ''
        };
        if (videoId) {
            try {
                const oe = await axios.get(`https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`, { timeout: 6000 });
                if (oe.data) {
                    meta.title = oe.data.title || '';
                    meta.author = String(oe.data.author_name || '').replace(/\s*-\s*Topic$/i, '').trim();
                    if (oe.data.thumbnail_url) meta.thumbnail = oe.data.thumbnail_url;
                }
            } catch (_) {}
        }
        return meta;
    }

    if (preferMusic) {
        try {
            const ytm = await loadScraper('ytmusic.mjs');
            const songRes = await ytm.search(raw, { filter: 'songs' });
            const songList = Array.isArray(songRes) ? songRes : (songRes?.songs || songRes?.results || []);
            let song = songList.find(item => item && item.videoId);
            if (!song) {
                const vidRes = await ytm.search(raw, { filter: 'videos' });
                const vidList = Array.isArray(vidRes) ? vidRes : (vidRes?.videos || vidRes?.results || []);
                song = vidList.find(item => item && item.videoId);
            }
            if (song && song.videoId) {
                const artist = Array.isArray(song.artists)
                    ? song.artists.map(a => a.name || a).filter(Boolean).join(', ')
                    : (song.artist || song.author || '');
                return {
                    url: `https://www.youtube.com/watch?v=${song.videoId}`,
                    videoId: song.videoId,
                    title: song.title || raw,
                    author: artist,
                    album: song.album?.name || song.album || '',
                    duration: song.duration || '',
                    thumbnail: song.thumbnail || `https://i.ytimg.com/vi/${song.videoId}/hqdefault.jpg`
                };
            }
        } catch (_) {}
    }

    try {
        const ytsFallback = require('./yt-search-fallback');
        const searchRes = await ytsFallback(raw, 5);
        const video = (searchRes?.videos || [])[0];
        if (video && video.videoId) {
            return {
                url: video.url || `https://www.youtube.com/watch?v=${video.videoId}`,
                videoId: video.videoId,
                title: video.title || raw,
                author: video.author?.name || '',
                duration: video.timestamp || formatDurationSec(video.seconds),
                views: video.views ? Number(video.views).toLocaleString('id-ID') : '',
                ago: video.ago || '',
                thumbnail: video.thumbnail || `https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg`
            };
        }
    } catch (_) {}

    try {
        const ytm = await loadScraper('ytmusic.mjs');
        const res1 = await ytm.search(raw, { filter: 'songs' }).catch(() => null);
        const list1 = Array.isArray(res1) ? res1 : (res1?.songs || res1?.results || []);
        let first = list1.find(item => item && item.videoId);
        if (!first) {
            const res2 = await ytm.search(raw, { filter: 'videos' }).catch(() => null);
            const list2 = Array.isArray(res2) ? res2 : (res2?.videos || res2?.results || []);
            first = list2.find(item => item && item.videoId);
        }
        if (first && first.videoId) {
            const artist = Array.isArray(first.artists)
                ? first.artists.map(a => a.name || a).filter(Boolean).join(', ')
                : (first.artist || '');
            return {
                url: `https://www.youtube.com/watch?v=${first.videoId}`,
                videoId: first.videoId,
                title: first.title || raw,
                author: artist,
                duration: first.duration || '',
                thumbnail: first.thumbnail || `https://i.ytimg.com/vi/${first.videoId}/hqdefault.jpg`
            };
        }
    } catch (_) {}

    try {
        const nr = await axios.get(`https://api.nexray.eu.cc/downloader/ytplay?q=${encodeURIComponent(raw)}`, {
            timeout: 15000,
            headers: { 'User-Agent': BROWSER_UA }
        });
        const r = nr.data?.result;
        if (nr.data?.status && r && (r.id || r.url)) {
            const vId = r.id || extractVideoId(r.url);
            return {
                url: vId ? `https://www.youtube.com/watch?v=${vId}` : r.url,
                videoId: vId,
                title: r.title || raw,
                author: r.channel || '',
                duration: r.duration || formatDurationSec(r.seconds),
                views: r.views || '',
                ago: r.upload_at || '',
                thumbnail: r.thumbnail || (vId ? `https://i.ytimg.com/vi/${vId}/hqdefault.jpg` : ''),
                prefetchedAudioUrl: r.download_url || ''
            };
        }
    } catch (_) {}

    throw new Error(`Video atau lagu "${raw}" tidak ditemukan.`);
}

function pickBestVideo(videos, preferredQuality = '720p') {
    const valid = (videos || []).filter(v => v && (v.downloadUrl || v.resource_content));
    if (!valid.length) return null;

    const targetQ = parseQualityScore(preferredQuality) || 720;
    const maxBytes = 90 * 1024 * 1024;
    const mp4List = valid.filter(v => String(v.format || 'mp4').toLowerCase() === 'mp4');
    const pool = mp4List.length ? mp4List : valid;

    const underLimit = pool.filter(v => {
        const size = Number(v.sizeBytes || v.size || 0);
        return size === 0 || size <= maxBytes;
    });
    const candidates = underLimit.length ? underLimit : pool;

    const sorted = [...candidates].sort((a, b) => parseQualityScore(b.quality) - parseQualityScore(a.quality));
    const exactOrLower = sorted.find(v => {
        const score = parseQualityScore(v.quality);
        return score > 0 && score <= targetQ;
    });
    return exactOrLower || sorted[sorted.length - 1] || candidates[0];
}

async function fetchAnabotTask(endpoint, params = {}) {
    const qs = new URLSearchParams({ ...params, apikey: 'freeApikey' }).toString();
    const initRes = await axios.get(`https://anabot.my.id/api/download/${endpoint}?${qs}`, {
        timeout: 20000,
        headers: { 'User-Agent': BROWSER_UA }
    });
    const taskId = initRes.data?.data?.taskId;
    if (!initRes.data?.success || !taskId) {
        throw new Error(initRes.data?.message || 'Anabot tidak mengembalikan taskId');
    }

    for (let i = 0; i < 18; i++) {
        await new Promise((r) => setTimeout(r, 1500));
        const stRes = await axios.get(`https://anabot.my.id/api/download/status?id=${encodeURIComponent(taskId)}&apikey=freeApikey`, {
            timeout: 15000,
            headers: { 'User-Agent': BROWSER_UA }
        });
        const status = stRes.data?.status;
        if (status === 'completed' && stRes.data?.data?.urls) {
            return stRes.data.data;
        }
        if (status === 'failed' || status === 'error') {
            throw new Error(stRes.data?.message || 'Anabot gagal memproses media');
        }
    }
    throw new Error('Anabot timeout menunggu konversi');
}

async function downloadYtMp4(input, preferredQuality = '720p') {
    const target = await resolveYoutubeTarget(input, false);
    const errors = [];

    try {
        const vidmate = await loadScraper('vidmate.mjs');
        const parsed = await vidmate.parseMedia(target.url);
        const picked = pickBestVideo(parsed.videos, preferredQuality);
        if (picked && picked.downloadUrl) {
            return {
                videoId: target.videoId,
                url: target.url,
                title: parsed.title || target.title || 'YouTube Video',
                author: target.author || '-',
                duration: parsed.duration ? formatDurationSec(parsed.duration) : (target.duration || '-'),
                thumbnail: parsed.thumbnail || target.thumbnail || '',
                quality: picked.quality || preferredQuality,
                format: picked.format || 'mp4',
                sizeBytes: picked.sizeBytes || 0,
                formattedSize: formatSize(picked.sizeBytes),
                downloadUrl: picked.downloadUrl,
                source: 'vidmate'
            };
        }
    } catch (e) {
        errors.push(`vidmate: ${e.message}`);
    }

    try {
        const vidssave = await loadScraper('vidssave.mjs');
        const parsed = await vidssave.parse(target.url);
        const videos = (parsed.resources || []).filter(r => r.type === 'video' && r.resource_content);
        const picked = pickBestVideo(videos, preferredQuality);
        if (picked) {
            const resolved = await vidssave.resolveDownloadUrl(picked.resource_content);
            const finalUrl = resolved?.direct_url || resolved?.download_link;
            if (finalUrl) {
                return {
                    videoId: target.videoId,
                    url: target.url,
                    title: parsed.title || target.title || 'YouTube Video',
                    author: target.author || '-',
                    duration: parsed.duration ? formatDurationSec(parsed.duration) : (target.duration || '-'),
                    thumbnail: parsed.thumbnail || target.thumbnail || '',
                    quality: picked.quality || preferredQuality,
                    format: picked.format || 'mp4',
                    sizeBytes: picked.size || 0,
                    formattedSize: formatSize(picked.size),
                    downloadUrl: finalUrl,
                    source: 'vidssave'
                };
            }
        }
    } catch (e) {
        errors.push(`vidssave: ${e.message}`);
    }

    try {
        const ana = await fetchAnabotTask('ytmp4', { url: target.url, quality: preferredQuality.replace(/[^0-9]/g, '') || '720' });
        if (ana?.urls) {
            const md = ana.metadata || {};
            return {
                videoId: target.videoId || md.id,
                url: target.url,
                title: md.title || target.title || 'YouTube Video',
                author: md.channel || md.uploader || target.author || '-',
                duration: md.duration ? formatDurationSec(md.duration) : (target.duration || '-'),
                thumbnail: md.thumbnail || target.thumbnail || '',
                quality: ana.format?.label || preferredQuality,
                format: 'mp4',
                sizeBytes: ana.filesize || 0,
                formattedSize: formatSize(ana.filesize),
                downloadUrl: ana.urls,
                source: 'anabot'
            };
        }
    } catch (e) {
        errors.push(`anabot: ${e.message}`);
    }

    throw new Error(`Semua scraper YouTube MP4 gagal (${errors.join(' | ')})`);
}

async function downloadYtMp4ToFile(input, preferredQuality = '480p', destPath, options = {}) {
    const target = await resolveYoutubeTarget(input, false);
    const cleanQ = String(preferredQuality || '480').replace(/[^0-9]/g, '') || '480';
    const maxDurationSec = Number(options?.maxDurationSec) || 0;
    const errors = [];

    try {
        const dl = await ytdlp.downloadVideoToFile(target.url, {
            quality: `${cleanQ}p`,
            destPath,
            maxDurationSec,
            maxFilesize: options?.maxFilesize || '260M',
            explicitQuality: Boolean(options?.explicitQuality)
        });
        if (dl && fs.existsSync(destPath) && fs.statSync(destPath).size >= 16384) {
            return {
                videoId: target.videoId,
                url: target.url,
                title: dl.title || target.title || 'YouTube Video',
                author: dl.author || target.author || '-',
                duration: dl.duration || target.duration || '-',
                thumbnail: dl.thumbnail || target.thumbnail || '',
                quality: dl.quality || `${cleanQ}p`,
                format: 'mp4',
                sizeBytes: dl.sizeBytes || 0,
                formattedSize: dl.formattedSize || formatSize(dl.sizeBytes),
                filePath: destPath,
                source: 'yt-dlp'
            };
        }
    } catch (e) {
        errors.push(`yt-dlp: ${e.message}`);
    }

    const tryDownloadResult = async (meta, referer = '') => {
        if (!meta?.downloadUrl) return null;
        const headers = referer ? { Referer: referer } : {};
        const ok = await downloadUrlToFile(meta.downloadUrl, destPath, headers);
        if (ok) return meta;
        return null;
    };

    try {
        const vidmate = await loadScraper('vidmate.mjs');
        const parsed = await vidmate.parseMedia(target.url);
        const picked = pickBestVideo(parsed.videos, `${cleanQ}p`);
        if (picked && picked.downloadUrl) {
            const meta = {
                videoId: target.videoId,
                url: target.url,
                title: parsed.title || target.title || 'YouTube Video',
                author: target.author || '-',
                duration: parsed.duration ? formatDurationSec(parsed.duration) : (target.duration || '-'),
                thumbnail: parsed.thumbnail || target.thumbnail || '',
                quality: picked.quality || `${cleanQ}p`,
                format: picked.format || 'mp4',
                downloadUrl: picked.downloadUrl,
                source: 'vidmate'
            };
            const ok = await tryDownloadResult(meta, 'https://vidssave.com/');
            if (ok) return ok;
            errors.push('vidmate: download URL gagal diunduh');
        }
    } catch (e) {
        errors.push(`vidmate: ${e.message}`);
    }

    try {
        const vidssave = await loadScraper('vidssave.mjs');
        const parsed = await vidssave.parse(target.url);
        const videos = (parsed.resources || []).filter(r => r.type === 'video' && r.resource_content);
        const picked = pickBestVideo(videos, `${cleanQ}p`);
        if (picked) {
            const resolved = await vidssave.resolveDownloadUrl(picked.resource_content);
            const urlsToTry = [resolved?.direct_url, resolved?.download_link].filter(Boolean);
            for (const dlUrl of urlsToTry) {
                const meta = {
                    videoId: target.videoId,
                    url: target.url,
                    title: parsed.title || target.title || 'YouTube Video',
                    author: target.author || '-',
                    duration: parsed.duration ? formatDurationSec(parsed.duration) : (target.duration || '-'),
                    thumbnail: parsed.thumbnail || target.thumbnail || '',
                    quality: picked.quality || `${cleanQ}p`,
                    format: picked.format || 'mp4',
                    downloadUrl: dlUrl,
                    source: 'vidssave'
                };
                const ok = await tryDownloadResult(meta, 'https://vidssave.com/');
                if (ok) return ok;
            }
            errors.push('vidssave: download URL gagal diunduh');
        }
    } catch (e) {
        errors.push(`vidssave: ${e.message}`);
    }

    try {
        const ana = await fetchAnabotTask('ytmp4', { url: target.url, quality: cleanQ });
        if (ana?.urls) {
            const md = ana.metadata || {};
            const meta = {
                videoId: target.videoId || md.id,
                url: target.url,
                title: md.title || target.title || 'YouTube Video',
                author: md.channel || md.uploader || target.author || '-',
                duration: md.duration ? formatDurationSec(md.duration) : (target.duration || '-'),
                thumbnail: md.thumbnail || target.thumbnail || '',
                quality: ana.format?.label || `${cleanQ}p`,
                format: 'mp4',
                downloadUrl: ana.urls,
                source: 'anabot'
            };
            const ok = await tryDownloadResult(meta);
            if (ok) return ok;
            errors.push('anabot: download URL gagal diunduh');
        }
    } catch (e) {
        errors.push(`anabot: ${e.message}`);
    }

    if (global.apiDinz && global.ApikeyDinz) {
        try {
            const cRes = await axios.get(`${global.apiDinz}/download/ytmp4?apikey=${global.ApikeyDinz}&url=${encodeURIComponent(target.url)}`, {
                timeout: 25000,
                headers: { 'User-Agent': BROWSER_UA }
            });
            const cData = cRes.data?.result || cRes.data?.data;
            const vidUrl = cData?.video || cData?.download || cData?.url;
            if (vidUrl) {
                const meta = {
                    videoId: target.videoId,
                    url: target.url,
                    title: target.title || cData.title || 'YouTube Video',
                    author: target.author || '-',
                    duration: target.duration || cData.duration || '-',
                    thumbnail: target.thumbnail || cData.thumbnail || '',
                    quality: cData.quality || `${cleanQ}p`,
                    format: 'mp4',
                    downloadUrl: vidUrl,
                    source: 'Dinz'
                };
                const ok = await tryDownloadResult(meta);
                if (ok) return ok;
                errors.push('Dinz: download URL gagal diunduh');
            }
        } catch (e) {
            errors.push(`Dinz: ${e.message}`);
        }
    }

    throw new Error(`Gagal mengunduh video dari YouTube (${errors.slice(0, 3).join(' | ')})`);
}

async function fetchYtMusicBuffer(videoId, targetMeta = {}) {
    ensureFfmpegPath();
    const ytm = await loadScraper('ytmusic.mjs');

    try {
        const dl = await ytm.download(videoId, { whatsapp: true, format: 'mp3', buffer: true });
        if (dl && dl.buffer && dl.buffer.length > 4096) {
            return {
                videoId: dl.videoId || videoId,
                title: dl.title || targetMeta.title || 'YouTube Music',
                artist: dl.artist || targetMeta.author || 'YouTube Music',
                album: targetMeta.album || '',
                duration: dl.duration || targetMeta.duration || '-',
                thumbnail: dl.thumbnail || targetMeta.thumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
                format: 'mp3',
                mimeType: 'audio/mpeg',
                filename: `${sanitizeFilename(dl.title || targetMeta.title, 'ytmusic')}.mp3`,
                size: dl.buffer.length,
                formattedSize: formatSize(dl.buffer.length),
                downloadUrl: dl.downloadUrl,
                buffer: dl.buffer,
                source: 'ytmusic'
            };
        }
    } catch (_) {}

    const stream = await ytm.getAudioStream(videoId);
    if (!stream || !stream.url) throw new Error('Stream langsung YouTube Music tidak tersedia.');

    const track = await ytm.getTrack(videoId).catch(() => ({}));
    const res = await axios.get(stream.url, {
        responseType: 'arraybuffer',
        timeout: 60000,
        headers: { 'User-Agent': BROWSER_UA }
    });
    let audioBuffer = Buffer.from(res.data);
    let mimeType = stream.mimeType?.includes('mp4') ? 'audio/mp4' : 'audio/mpeg';
    let ext = mimeType === 'audio/mp4' ? 'm4a' : 'mp3';

    try {
        const { toAudio } = require('../utils/converter');
        const mp3Buf = await toAudio(audioBuffer, ext);
        if (mp3Buf && mp3Buf.length > 4096) {
            audioBuffer = mp3Buf;
            mimeType = 'audio/mpeg';
            ext = 'mp3';
        }
    } catch (_) {}

    const title = track.title || targetMeta.title || 'YouTube Music';
    const artist = track.author || targetMeta.author || 'YouTube Music';
    return {
        videoId,
        title,
        artist,
        album: targetMeta.album || '',
        duration: track.duration || targetMeta.duration || '-',
        thumbnail: track.thumbnail || targetMeta.thumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        format: ext,
        mimeType,
        filename: `${sanitizeFilename(title, 'ytmusic')}.${ext}`,
        size: audioBuffer.length,
        formattedSize: formatSize(audioBuffer.length),
        downloadUrl: stream.url,
        buffer: audioBuffer,
        source: 'ytmusic-stream'
    };
}

async function fetchViaNexrayMp3(target, rawQuery = '') {
    if (target.prefetchedAudioUrl) {
        const buf = await downloadBufferSafe(target.prefetchedAudioUrl);
        if (buf) {
            return {
                title: target.title || 'YouTube Music',
                artist: target.author || '-',
                duration: target.duration || '-',
                thumbnail: target.thumbnail || '',
                downloadUrl: target.prefetchedAudioUrl,
                buffer: buf,
                size: buf.length,
                source: 'nexray-play'
            };
        }
    }

    try {
        const res = await axios.get(`https://api.nexray.eu.cc/downloader/ytmp3?url=${encodeURIComponent(target.url)}`, {
            timeout: 25000,
            headers: { 'User-Agent': BROWSER_UA }
        });
        const r = res.data?.result;
        if (res.data?.status && r?.url) {
            const buf = await downloadBufferSafe(r.url);
            if (buf) {
                return {
                    title: target.title || r.title || 'YouTube Music',
                    artist: target.author || '-',
                    duration: target.duration || (r.duration ? formatDurationSec(r.duration) : '-'),
                    thumbnail: target.thumbnail || (target.videoId ? `https://i.ytimg.com/vi/${target.videoId}/hqdefault.jpg` : ''),
                    downloadUrl: r.url,
                    buffer: buf,
                    size: buf.length,
                    source: 'nexray'
                };
            }
        }
    } catch (_) {}

    const searchQ = rawQuery && !isYoutubeUrl(rawQuery)
        ? rawQuery
        : `${target.author ? `${target.author} ` : ''}${target.title || ''}`.trim();
    if (searchQ) {
        const res2 = await axios.get(`https://api.nexray.eu.cc/downloader/ytplay?q=${encodeURIComponent(searchQ)}`, {
            timeout: 25000,
            headers: { 'User-Agent': BROWSER_UA }
        });
        const r2 = res2.data?.result;
        if (res2.data?.status && r2?.download_url) {
            const buf = await downloadBufferSafe(r2.download_url);
            if (buf) {
                return {
                    title: target.title || r2.title || 'YouTube Music',
                    artist: target.author || r2.channel || '-',
                    duration: target.duration || r2.duration || formatDurationSec(r2.seconds),
                    thumbnail: target.thumbnail || r2.thumbnail || '',
                    downloadUrl: r2.download_url,
                    buffer: buf,
                    size: buf.length,
                    source: 'nexray-play'
                };
            }
        }
    }

    throw new Error('Nexray tidak mengembalikan file MP3 valid');
}

async function fetchViaAnabotMp3(target) {
    const ana = await fetchAnabotTask('ytmp3', { url: target.url });
    const dlUrl = ana?.urls;
    if (!dlUrl) throw new Error('Anabot tidak mengembalikan URL audio');

    const buf = await downloadBufferSafe(dlUrl);
    if (!buf) throw new Error('Gagal mengunduh buffer audio dari Anabot');

    const md = ana.metadata || {};
    return {
        title: target.title || md.title || 'YouTube Music',
        artist: target.author || md.channel || md.uploader || '-',
        duration: target.duration || (md.duration ? formatDurationSec(md.duration) : '-'),
        thumbnail: target.thumbnail || md.thumbnail || '',
        downloadUrl: dlUrl,
        buffer: buf,
        size: buf.length,
        source: 'anabot'
    };
}

async function downloadYtMp3(input, preferMusic = false, options = {}) {
    const rawInput = String(input || '').trim();
    const target = await resolveYoutubeTarget(rawInput, preferMusic);
    const errors = [];

    try {
        const dl = await ytdlp.downloadAudioToFile(target.url, {
            maxDurationSec: Number(options?.maxDurationSec) || 0,
            maxFilesize: options?.maxFilesize || '180M'
        });
        if (dl && dl.filePath && fs.existsSync(dl.filePath) && fs.statSync(dl.filePath).size >= 4096) {
            const stat = fs.statSync(dl.filePath);
            const title = target.title || dl.title || 'YouTube Audio';
            const artist = target.author || dl.author || '-';
            const thumbUrl = target.thumbnail || dl.thumbnail || (target.videoId ? `https://i.ytimg.com/vi/${target.videoId}/hqdefault.jpg` : '');
            const thumbnailBuffer = await fetchThumbnailBuffer(thumbUrl, target.videoId);

            let buffer = null;
            let filePath = dl.filePath;
            if (stat.size <= 55 * 1024 * 1024) {
                buffer = fs.readFileSync(dl.filePath);
                ytdlp.cleanupFile(dl.filePath);
                filePath = '';
            }

            return {
                videoId: target.videoId,
                url: target.url,
                title,
                artist,
                album: target.album || '',
                duration: target.duration || dl.duration || '-',
                views: target.views || '',
                ago: target.ago || '',
                thumbnail: thumbUrl,
                thumbnailBuffer,
                format: 'mp3',
                mimeType: 'audio/mpeg',
                filename: `${sanitizeFilename(title, 'ytmusic')}.mp3`,
                size: stat.size,
                formattedSize: formatSize(stat.size),
                downloadUrl: target.url,
                buffer,
                filePath,
                source: 'yt-dlp',
                isFallback: false,
                fallbackNotice: ''
            };
        }
    } catch (e) {
        errors.push(`yt-dlp: ${e.message}`);
    }

    try {
        const nx = await fetchViaNexrayMp3(target, rawInput);
        const thumbnailBuffer = await fetchThumbnailBuffer(nx.thumbnail, target.videoId);
        return {
            videoId: target.videoId,
            url: target.url,
            title: nx.title,
            artist: nx.artist,
            album: target.album || '',
            duration: nx.duration,
            views: target.views || '',
            ago: target.ago || '',
            thumbnail: nx.thumbnail,
            thumbnailBuffer,
            format: 'mp3',
            mimeType: 'audio/mpeg',
            filename: `${sanitizeFilename(nx.title, 'ytmusic')}.mp3`,
            size: nx.size,
            formattedSize: formatSize(nx.size),
            downloadUrl: nx.downloadUrl,
            buffer: nx.buffer,
            source: nx.source,
            isFallback: false,
            fallbackNotice: ''
        };
    } catch (e) {
        errors.push(`nexray: ${e.message}`);
    }

    try {
        const ana = await fetchViaAnabotMp3(target);
        const thumbnailBuffer = await fetchThumbnailBuffer(ana.thumbnail, target.videoId);
        return {
            videoId: target.videoId,
            url: target.url,
            title: ana.title,
            artist: ana.artist,
            album: target.album || '',
            duration: ana.duration,
            views: target.views || '',
            ago: target.ago || '',
            thumbnail: ana.thumbnail,
            thumbnailBuffer,
            format: 'mp3',
            mimeType: 'audio/mpeg',
            filename: `${sanitizeFilename(ana.title, 'ytmusic')}.mp3`,
            size: ana.size,
            formattedSize: formatSize(ana.size),
            downloadUrl: ana.downloadUrl,
            buffer: ana.buffer,
            source: ana.source,
            isFallback: true,
            fallbackNotice: ''
        };
    } catch (e) {
        errors.push(`anabot: ${e.message}`);
    }

    if (target.videoId) {
        try {
            const res = await fetchYtMusicBuffer(target.videoId, target);
            const thumbnailBuffer = await fetchThumbnailBuffer(res.thumbnail, target.videoId);
            return {
                ...res,
                isFallback: false,
                fallbackNotice: '',
                thumbnailBuffer,
                url: target.url,
                views: target.views || '',
                ago: target.ago || ''
            };
        } catch (e) {
            errors.push(`ytmusic: ${e.message}`);
        }
    }

    try {
        const vidmate = await loadScraper('vidmate.mjs');
        const parsed = await vidmate.parseMedia(target.url);
        const audio = (parsed.audios || []).find(a => a.downloadUrl);
        if (audio) {
            const buf = await downloadBufferSafe(audio.downloadUrl, { Referer: 'https://vidssave.com/' });
            if (buf) {
                const title = target.title || parsed.title || 'YouTube Audio';
                const thumbUrl = target.thumbnail || parsed.thumbnail || '';
                const thumbnailBuffer = await fetchThumbnailBuffer(thumbUrl, target.videoId);
                return {
                    videoId: target.videoId,
                    url: target.url,
                    title,
                    artist: target.author || '-',
                    album: target.album || '',
                    duration: target.duration || (parsed.duration ? formatDurationSec(parsed.duration) : '-'),
                    views: target.views || '',
                    ago: target.ago || '',
                    thumbnail: thumbUrl,
                    thumbnailBuffer,
                    format: audio.format || 'mp3',
                    mimeType: (audio.format || '').includes('m4a') ? 'audio/mp4' : 'audio/mpeg',
                    filename: `${sanitizeFilename(title, 'youtube')}.${audio.format || 'mp3'}`,
                    size: buf.length,
                    formattedSize: formatSize(buf.length),
                    downloadUrl: audio.downloadUrl,
                    buffer: buf,
                    source: 'vidmate',
                    isFallback: true,
                    fallbackNotice: ''
                };
            }
        }
    } catch (e) {
        errors.push(`vidmate: ${e.message}`);
    }

    try {
        const vidssave = await loadScraper('vidssave.mjs');
        const parsed = await vidssave.parse(target.url);
        const audioRes = (parsed.resources || []).find(r => r.type === 'audio' && r.resource_content);
        if (audioRes) {
            const resolved = await vidssave.resolveDownloadUrl(audioRes.resource_content, { outputFormat: 'mp3' });
            const finalUrl = resolved?.direct_url || resolved?.download_link;
            const buf = await downloadBufferSafe(finalUrl, { Referer: 'https://vidssave.com/' })
                || await downloadBufferSafe(resolved?.download_link, { Referer: 'https://vidssave.com/' });
            if (buf) {
                const title = target.title || parsed.title || 'YouTube Audio';
                const thumbUrl = target.thumbnail || parsed.thumbnail || '';
                const thumbnailBuffer = await fetchThumbnailBuffer(thumbUrl, target.videoId);
                return {
                    videoId: target.videoId,
                    url: target.url,
                    title,
                    artist: target.author || '-',
                    album: target.album || '',
                    duration: target.duration || (parsed.duration ? formatDurationSec(parsed.duration) : '-'),
                    views: target.views || '',
                    ago: target.ago || '',
                    thumbnail: thumbUrl,
                    thumbnailBuffer,
                    format: 'mp3',
                    mimeType: 'audio/mpeg',
                    filename: `${sanitizeFilename(title, 'youtube')}.mp3`,
                    size: buf.length,
                    formattedSize: formatSize(buf.length),
                    downloadUrl: finalUrl,
                    buffer: buf,
                    source: 'vidssave',
                    isFallback: true,
                    fallbackNotice: ''
                };
            }
        }
    } catch (e) {
        errors.push(`vidssave: ${e.message}`);
    }

    if (global.apiDinz && global.ApikeyDinz) {
        try {
            const cRes = await axios.get(`${global.apiDinz}/download/ytmp3?apikey=${global.ApikeyDinz}&url=${encodeURIComponent(target.url)}`, {
                timeout: 25000,
                headers: { 'User-Agent': BROWSER_UA }
            });
            const cData = cRes.data?.result || cRes.data?.data;
            const audioUrl = cData?.audio || cData?.download;
            if (audioUrl) {
                const buf = await downloadBufferSafe(audioUrl);
                if (buf) {
                    const title = target.title || cData.title || 'YouTube Audio';
                    const thumbUrl = target.thumbnail || cData.thumbnail || '';
                    const thumbnailBuffer = await fetchThumbnailBuffer(thumbUrl, target.videoId);
                    return {
                        videoId: target.videoId,
                        url: target.url,
                        title,
                        artist: target.author || '-',
                        album: target.album || '',
                        duration: target.duration || cData.duration || '-',
                        views: target.views || '',
                        ago: target.ago || '',
                        thumbnail: thumbUrl,
                        thumbnailBuffer,
                        format: 'mp3',
                        mimeType: 'audio/mpeg',
                        filename: `${sanitizeFilename(title, 'youtube')}.mp3`,
                        size: buf.length,
                        formattedSize: formatSize(buf.length),
                        downloadUrl: audioUrl,
                        buffer: buf,
                        source: 'Dinz',
                        isFallback: true,
                        fallbackNotice: ''
                    };
                }
            }
        } catch (e) {
            errors.push(`Dinz: ${e.message}`);
        }
    }

    throw new Error(`Semua server YouTube MP3 sedang sibuk (${errors.join(' | ')})`);
}

async function getYtMusicAudio(input) {
    return downloadYtMp3(input, true);
}

async function searchYtMusic(query, filter = 'songs', limit = 8) {
    const ytm = await loadScraper('ytmusic.mjs');
    const res = await ytm.search(String(query || '').trim(), { filter });
    const rawList = Array.isArray(res) ? res : (res?.[filter] || res?.songs || res?.results || []);
    const items = rawList.slice(0, limit).map((item, idx) => {
        const artists = Array.isArray(item.artists)
            ? item.artists.map(a => a.name || a).filter(Boolean).join(', ')
            : (item.artist || item.subtitle || '-');
        return {
            index: idx + 1,
            videoId: item.videoId || null,
            browseId: item.browseId || null,
            title: item.title || item.name || '-',
            artist: artists || '-',
            album: item.album?.name || item.album || '',
            duration: item.duration || '-',
            thumbnail: item.thumbnail || (item.videoId ? `https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg` : ''),
            url: item.videoId ? `https://music.youtube.com/watch?v=${item.videoId}` : ''
        };
    });
    return items;
}

async function getYtMusicLyrics(input) {
    const target = await resolveYoutubeTarget(input, true);
    if (!target.videoId) throw new Error('Lagu tidak ditemukan di YouTube Music.');
    const ytm = await loadScraper('ytmusic.mjs');
    const [track, lyr] = await Promise.all([
        ytm.getTrack(target.videoId).catch(() => ({})),
        ytm.getLyrics(target.videoId)
    ]);
    return {
        videoId: target.videoId,
        title: track.title || target.title || '-',
        artist: track.author || target.author || '-',
        thumbnail: track.thumbnail || target.thumbnail || '',
        lyrics: lyr?.lyrics || '',
        source: lyr?.source || 'YouTube Music'
    };
}

module.exports = {
    isYoutubeUrl,
    extractYoutubeUrl,
    extractVideoId,
    resolveYoutubeTarget,
    downloadUrlToFile,
    downloadYtMp4,
    downloadYtMp4ToFile,
    downloadYtMp3,
    getYtMusicAudio,
    searchYtMusic,
    getYtMusicLyrics
};
