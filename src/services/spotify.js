const fs = require('fs');
const axios = require('axios');
const ytdlp = require('./ytdlp');

let ytSearch = null;
try { ytSearch = require('yt-search'); } catch (_) {}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

function decodeHtmlEntities(str) {
    return String(str || '')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&#x27;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .trim();
}

function extractSpotifyUrl(input) {
    const raw = String(input || '').trim();
    const m =
        raw.match(/https?:\/\/(?:open\.)?spotify\.com\/[^\s]+/i) ||
        raw.match(/https?:\/\/spotify\.link\/[^\s]+/i);
    return m ? m[0].replace(/[),.;]+$/, '') : '';
}

async function resolveFinalSpotifyUrl(url) {
    if (!/spotify\.link/i.test(url)) return url;
    try {
        const res = await axios.get(url, {
            maxRedirects: 5,
            timeout: 12000,
            headers: { 'User-Agent': UA }
        });
        return res.request?.res?.responseUrl || url;
    } catch (_) {
        return url;
    }
}

async function fetchSpotifyMetadata(trackUrl) {
    let title = '';
    let artist = '';
    let image = null;
    let duration = '-';

    try {
        const oembed = await axios.get('https://open.spotify.com/oembed', {
            params: { url: trackUrl },
            timeout: 12000,
            headers: { 'User-Agent': UA }
        });
        if (oembed.data?.title) title = decodeHtmlEntities(oembed.data.title);
        if (oembed.data?.thumbnail_url) image = oembed.data.thumbnail_url;
    } catch (_) {}

    try {
        const { data: html } = await axios.get(trackUrl, {
            timeout: 15000,
            headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' }
        });
        const str = String(html || '');
        const ogTitle = str.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1]
            || str.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i)?.[1];
        const ogDesc = str.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i)?.[1]
            || str.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:description["']/i)?.[1];
        const ogImg = str.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1]
            || str.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i)?.[1];
        const htmlTitle = str.match(/<title>([^<]+)<\/title>/i)?.[1];

        if (ogTitle && !title) title = decodeHtmlEntities(ogTitle);
        if (ogImg && !image) image = decodeHtmlEntities(ogImg);

        if (ogDesc) {
            const desc = decodeHtmlEntities(ogDesc);
            const descParts = desc.split(/\s*[·•]\s*/);
            if (descParts.length >= 2 && !/^(listen to|song|single)/i.test(descParts[0])) {
                artist = descParts[0].trim();
            } else {
                const byMatch = desc.match(/by\s+([^·•|]+?)(?:\s+on\s+Spotify|$)/i);
                if (byMatch?.[1]) artist = byMatch[1].trim();
            }
        }

        if (!artist && htmlTitle) {
            const cleaned = decodeHtmlEntities(htmlTitle).replace(/\s*\|\s*Spotify.*$/i, '');
            const mBy = cleaned.match(/^(.*?)\s*-\s*song(?:\s+and\s+lyrics)?\s+by\s+(.+)$/i);
            if (mBy) {
                if (!title) title = mBy[1].trim();
                artist = mBy[2].trim();
            }
        }
    } catch (_) {}

    if (!title) {
        throw new Error('Gagal membaca metadata dari link Spotify. Pastikan link track lagu publik dan valid.');
    }

    return {
        title,
        artist: artist || 'Unknown Artist',
        image,
        duration
    };
}

async function resolveYoutubeVideoUrl(query) {
    if (ytSearch) {
        try {
            const r = await ytSearch(`${query} official audio`);
            const pick = (r?.videos || []).find((v) => v.seconds > 30 && v.seconds < 900) || r?.videos?.[0];
            if (pick?.url) {
                return {
                    url: pick.url,
                    duration: pick.timestamp || '-',
                    thumbnail: pick.thumbnail || null
                };
            }
        } catch (_) {}
    }
    return { url: `ytsearch1:${query} audio`, duration: '-', thumbnail: null };
}

async function downloadSpotify(inputUrl) {
    const detected = extractSpotifyUrl(inputUrl);
    if (!detected) {
        throw new Error('Link Spotify tidak valid. Kirim link lagu dari https://open.spotify.com/track/...');
    }

    const finalUrl = await resolveFinalSpotifyUrl(detected);

    if (/spotify\.com\/(?:intl-[a-z-]+\/)?(playlist|album)\//i.test(finalUrl)) {
        throw new Error('Link Playlist atau Album Spotify tidak didukung agar server tidak overload. Silakan kirim link lagu (/track/) satuan.');
    }

    if (!/spotify\.com\/(?:intl-[a-z-]+\/)?track\//i.test(finalUrl)) {
        throw new Error('Hanya link track lagu Spotify (/track/) yang didukung.');
    }

    const meta = await fetchSpotifyMetadata(finalUrl);
    const searchQuery = meta.artist && meta.artist !== 'Unknown Artist'
        ? `${meta.title} ${meta.artist}`
        : meta.title;

    const ytHit = await resolveYoutubeVideoUrl(searchQuery);

    let filePath = null;
    try {
        await ytdlp.ensureBinary();
        const dl = await ytdlp.downloadAudioToFile(ytHit.url, { format: 'mp3' });
        filePath = dl?.filePath || (typeof dl === 'string' ? dl : null);
        if (filePath && fs.existsSync(filePath)) {
            const buffer = fs.readFileSync(filePath);
            ytdlp.cleanupFile(filePath);
            if (buffer.length > 4096) {
                return {
                    title: meta.title,
                    artist: meta.artist,
                    duration: ytHit.duration !== '-' ? ytHit.duration : meta.duration,
                    image: meta.image || ytHit.thumbnail,
                    buffer
                };
            }
        }
    } catch (ytErr) {
        if (filePath) ytdlp.cleanupFile(filePath);
    }

    try {
        const ytSvc = require('./youtube');
        if (ytSvc && typeof ytSvc.downloadYoutubeAudio === 'function' && /^https?:\/\//i.test(ytHit.url)) {
            const res = await ytSvc.downloadYoutubeAudio(ytHit.url);
            if (res?.buffer || res?.download || res?.url) {
                return {
                    title: meta.title,
                    artist: meta.artist,
                    duration: ytHit.duration !== '-' ? ytHit.duration : meta.duration,
                    image: meta.image || ytHit.thumbnail,
                    buffer: res.buffer || null,
                    download: res.download || res.url || null
                };
            }
        }
    } catch (_) {}

    if (global.apiDinz && global.ApikeyDinz) {
        const res = await axios.get(`${global.apiDinz}/download/spotify`, {
            params: { apikey: global.ApikeyDinz, url: finalUrl },
            timeout: 30000,
            headers: { 'User-Agent': UA }
        });
        const result = res.data?.result || res.data?.data;
        if (result?.download) {
            const audioRes = await axios.get(result.download, { responseType: 'arraybuffer', timeout: 60000, headers: { 'User-Agent': UA } });
            return {
                title: result.title || meta.title,
                artist: result.artist || meta.artist,
                duration: result.duration || meta.duration,
                image: result.image || meta.image,
                download: result.download,
                buffer: Buffer.from(audioRes.data)
            };
        }
    }

    throw new Error('Gagal mengunduh audio Spotify lewat yt-dlp maupun fallback. Coba lagi beberapa saat.');
}

module.exports = {
    extractSpotifyUrl,
    fetchSpotifyMetadata,
    downloadSpotify
};
