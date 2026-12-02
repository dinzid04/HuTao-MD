/**
 * MediaDown Multi-Platform Downloader Service
 * Base URL: https://mediadownn.vercel.app/ (TikTok, Instagram, YouTube, Facebook, Twitter/X)
 */

const axios = require('axios');

const SOURCE = 'https://mediadownn.vercel.app/';
const DEFAULT_HEADERS = {
    'Accept': 'application/json, text/plain, */*',
    'Referer': SOURCE,
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
};

function isValidHttpUrl(val) {
    return typeof val === 'string' && /^https?:\/\//i.test(val.trim());
}

function pickField(sources, keys) {
    for (const src of sources) {
        if (!src || typeof src !== 'object') continue;
        for (const key of keys) {
            const val = src[key];
            if (val !== undefined && val !== null && String(val).trim() !== '') return val;
        }
    }
    return null;
}

function normalizeMediaList(sources, fallbackInputUrl) {
    const list = [];
    const seen = new Set();

    const pushItem = (type, quality, extension, url) => {
        if (!isValidHttpUrl(url)) return;
        const cleanUrl = url.trim();
        if (cleanUrl === fallbackInputUrl || seen.has(cleanUrl)) return;
        seen.add(cleanUrl);
        const lowUrl = cleanUrl.toLowerCase();
        const normType = String(type || '').toLowerCase() || (
            lowUrl.includes('.mp4') || lowUrl.includes('video') ? 'video' :
            lowUrl.includes('.mp3') || lowUrl.includes('audio') ? 'audio' : 'image'
        );
        list.push({
            type: normType,
            quality: quality || null,
            extension: extension || null,
            url: cleanUrl
        });
    };

    for (const src of sources) {
        if (!src || typeof src !== 'object') continue;
        if (Array.isArray(src.formats)) {
            for (const fmt of src.formats) {
                if (!fmt || typeof fmt !== 'object') continue;
                pushItem(
                    fmt.type || fmt.kind || fmt.media_type,
                    fmt.quality || fmt.resolution || null,
                    fmt.extension || fmt.ext || fmt.format || null,
                    fmt.downloadUrl || fmt.download_url || fmt.url || fmt.link
                );
            }
        }
        for (const arrKey of ['media', 'medias', 'links', 'items', 'images', 'photos']) {
            if (Array.isArray(src[arrKey])) {
                for (const item of src[arrKey]) {
                    if (typeof item === 'string') {
                        pushItem(arrKey === 'images' || arrKey === 'photos' ? 'image' : 'media', null, null, item);
                    } else if (item && typeof item === 'object') {
                        pushItem(
                            item.type || item.kind || item.media_type,
                            item.quality || item.resolution || null,
                            item.extension || item.ext || item.format || null,
                            item.downloadUrl || item.download_url || item.url || item.link
                        );
                    }
                }
            }
        }
    }

    if (list.length === 0) {
        const singleUrl = pickField(sources, [
            'downloadUrl', 'download_url', 'video_url', 'videoUrl',
            'media_url', 'mediaUrl', 'hd', 'sd', 'url', 'link'
        ]);
        pushItem(
            pickField(sources, ['media_type', 'mediaType', 'type', 'kind']) || 'media',
            pickField(sources, ['quality', 'resolution']) || null,
            pickField(sources, ['extension', 'ext', 'format']) || null,
            singleUrl
        );
    }

    return list;
}

function detectPlatform(urlStr, explicitPlatform) {
    if (explicitPlatform && String(explicitPlatform).trim()) return String(explicitPlatform).trim().toLowerCase();
    const u = String(urlStr || '').toLowerCase();
    if (u.includes('instagram.com')) return 'instagram';
    if (u.includes('tiktok.com')) return 'tiktok';
    if (u.includes('youtube.com') || u.includes('youtu.be')) return 'youtube';
    if (u.includes('twitter.com') || u.includes('x.com')) return 'twitter';
    if (u.includes('facebook.com') || u.includes('fb.watch')) return 'facebook';
    return 'social';
}

async function scrapeMediaDown(rawInput) {
    const targetUrl = String(rawInput || '').trim();
    if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
        throw new Error('URL media sosial tidak valid.');
    }
    const endpoint = `${SOURCE}api/download?url=${encodeURIComponent(targetUrl)}`;
    const response = await axios.get(endpoint, {
        timeout: 22000,
        headers: DEFAULT_HEADERS,
        validateStatus: () => true
    });
    if (response.status < 200 || response.status >= 300) {
        throw new Error(`MediaDown HTTP ${response.status}`);
    }
    const raw = response.data;
    if (!raw || typeof raw !== 'object') throw new Error('Respons MediaDown kosong.');

    const nestedResult = raw.result && typeof raw.result === 'object' && !Array.isArray(raw.result) ? raw.result : null;
    const nestedData = raw.data && typeof raw.data === 'object' && !Array.isArray(raw.data) ? raw.data : null;
    const candidates = [nestedResult, nestedData, raw].filter(Boolean);

    const platform = detectPlatform(targetUrl, pickField(candidates, ['platform', 'source_platform']));
    const author = pickField(candidates, ['author', 'creator', 'username', 'channel']);
    const title = pickField(candidates, ['title', 'caption', 'desc', 'description', 'name']);
    const thumbnail = pickField(candidates, ['thumbnail', 'thumb', 'cover', 'image', 'poster']);
    const media = normalizeMediaList(candidates, targetUrl);

    if (media.length === 0) throw new Error('Media tidak ditemukan pada MediaDown.');
    return { platform, author, title, thumbnail, media };
}

module.exports = { scrapeMediaDown, detectPlatform };
