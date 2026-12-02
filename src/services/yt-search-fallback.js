/**
 * Multi-Provider YouTube Search Fallback Service
 * Urutan provider (otomatis fallback jika salah satu down/rate-limit):
 * 1. Direct YouTube Web Scrape (ytInitialData - paling cepat & stabil tanpa API key)
 * 2. yt-search npm module (dengan timeout guard)
 * 3. yt-dlp CLI (`ytsearchN:...`) jika binary tersedia
 * 4. Public Piped / Invidious API
 */

const axios = require('axios');
const { execFile } = require('child_process');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

function parseDurationToSeconds(ts) {
    const s = String(ts || '').trim();
    if (!s || !/^\d+(?::\d+)+$/.test(s)) return 0;
    const parts = s.split(':').map(Number);
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return 0;
}

function formatSec(sec) {
    const n = Math.max(0, Math.round(Number(sec) || 0));
    if (!n) return '-';
    const h = Math.floor(n / 3600);
    const m = Math.floor((n % 3600) / 60);
    const s = n % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    return `${m}:${String(s).padStart(2, '0')}`;
}

function parseViewsText(txt) {
    const digits = String(txt || '').replace(/[^0-9]/g, '');
    return digits ? Number(digits) : 0;
}

async function searchViaYouTubeWeb(query, limit = 10) {
    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&hl=en&gl=US`;
    const { data: html } = await axios.get(url, {
        timeout: 12000,
        headers: {
            'User-Agent': UA,
            'Accept-Language': 'en-US,en;q=0.9',
            'Accept': 'text/html,application/xhtml+xml'
        }
    });
    if (typeof html !== 'string' || !html.length) return [];

    const match = html.match(/var ytInitialData\s*=\s*(\{[\s\S]*?\});\s*<\/script>/i)
        || html.match(/window\["ytInitialData"\]\s*=\s*(\{[\s\S]*?\});/i);
    if (!match) return [];

    const json = JSON.parse(match[1]);
    const sections = json?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
    const videos = [];

    for (const sec of sections) {
        const items = sec?.itemSectionRenderer?.contents || [];
        for (const item of items) {
            const vr = item?.videoRenderer;
            if (!vr || !vr.videoId) continue;
            const videoId = String(vr.videoId);
            const title = (vr.title?.runs || []).map((r) => r.text).join('') || vr.title?.simpleText || 'YouTube Video';
            const authorName = (vr.ownerText?.runs || vr.longBylineText?.runs || []).map((r) => r.text).join('') || '-';
            const authorUrl = vr.ownerText?.runs?.[0]?.navigationEndpoint?.commandMetadata?.webCommandMetadata?.url || '';
            const timestamp = vr.lengthText?.simpleText || '';
            const seconds = parseDurationToSeconds(timestamp);
            const views = parseViewsText(vr.viewCountText?.simpleText || (vr.viewCountText?.runs || []).map((r) => r.text).join(''));
            const ago = vr.publishedTimeText?.simpleText || '';
            const thumbs = vr.thumbnail?.thumbnails || [];
            const thumbnail = thumbs.length ? thumbs[thumbs.length - 1].url : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

            videos.push({
                type: 'video',
                videoId,
                url: `https://www.youtube.com/watch?v=${videoId}`,
                title,
                description: (vr.detailedMetadataSnippets?.[0]?.snippetText?.runs || []).map((r) => r.text).join(''),
                timestamp: timestamp || '-',
                seconds,
                duration: { seconds, timestamp: timestamp || '-' },
                views,
                ago,
                thumbnail,
                image: thumbnail,
                author: {
                    name: authorName,
                    url: authorUrl ? `https://www.youtube.com${authorUrl}` : ''
                }
            });
            if (videos.length >= limit) break;
        }
        if (videos.length >= limit) break;
    }
    return videos;
}

async function searchViaYtSearchNpm(query, limit = 10) {
    const yts = require('yt-search');
    const res = await Promise.race([
        yts(query),
        new Promise((_, rej) => setTimeout(() => rej(new Error('yt-search timeout')), 9000))
    ]);
    return (res?.videos || []).slice(0, limit);
}

async function searchViaYtDlp(query, limit = 5) {
    return new Promise((resolve) => {
        execFile(
            'yt-dlp',
            ['--flat-playlist', '--dump-json', '--no-warnings', `ytsearch${limit}:${query}`],
            { timeout: 14000, maxBuffer: 4 * 1024 * 1024 },
            (err, stdout) => {
                if (err || !stdout) return resolve([]);
                const videos = [];
                for (const line of String(stdout).split('\n')) {
                    const t = line.trim();
                    if (!t.startsWith('{')) continue;
                    try {
                        const d = JSON.parse(t);
                        if (!d.id) continue;
                        const sec = Number(d.duration || 0);
                        const ts = formatSec(sec);
                        videos.push({
                            type: 'video',
                            videoId: d.id,
                            url: d.url && d.url.startsWith('http') ? d.url : `https://www.youtube.com/watch?v=${d.id}`,
                            title: d.title || 'YouTube Video',
                            timestamp: ts,
                            seconds: sec,
                            duration: { seconds: sec, timestamp: ts },
                            views: Number(d.view_count || 0),
                            ago: d.upload_date || '',
                            thumbnail: d.thumbnail || `https://i.ytimg.com/vi/${d.id}/hqdefault.jpg`,
                            image: d.thumbnail || `https://i.ytimg.com/vi/${d.id}/hqdefault.jpg`,
                            author: { name: d.channel || d.uploader || '-', url: d.channel_url || '' }
                        });
                    } catch (_) {}
                }
                resolve(videos.slice(0, limit));
            }
        );
    });
}

async function searchViaPiped(query, limit = 10) {
    const hosts = [
        'https://pipedapi.kavin.rocks',
        'https://pipedapi.adminforge.de',
        'https://api.piped.yt'
    ];
    for (const host of hosts) {
        try {
            const { data } = await axios.get(`${host}/search`, {
                params: { q: query, filter: 'videos' },
                timeout: 8000,
                headers: { 'User-Agent': UA }
            });
            const items = Array.isArray(data?.items) ? data.items : [];
            const videos = items
                .filter((x) => x && x.url && x.url.includes('v='))
                .slice(0, limit)
                .map((x) => {
                    const idMatch = String(x.url).match(/v=([A-Za-z0-9_-]{11})/);
                    const videoId = idMatch ? idMatch[1] : '';
                    const sec = Number(x.duration || 0);
                    const ts = formatSec(sec);
                    return {
                        type: 'video',
                        videoId,
                        url: videoId ? `https://www.youtube.com/watch?v=${videoId}` : `https://www.youtube.com${x.url}`,
                        title: x.title || 'YouTube Video',
                        timestamp: ts,
                        seconds: sec,
                        duration: { seconds: sec, timestamp: ts },
                        views: Number(x.views || 0),
                        ago: x.uploadedDate || '',
                        thumbnail: x.thumbnail || (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : ''),
                        image: x.thumbnail || '',
                        author: { name: x.uploaderName || '-', url: x.uploaderUrl ? `https://www.youtube.com${x.uploaderUrl}` : '' }
                    };
                });
            if (videos.length) return videos;
        } catch (_) {}
    }
    return [];
}

async function searchYouTube(query, limit = 10) {
    const q = String(query || '').trim();
    if (!q) return { videos: [], all: [], provider: 'none' };

    const providers = [
        { name: 'youtube-web', fn: () => searchViaYouTubeWeb(q, limit) },
        { name: 'yt-search', fn: () => searchViaYtSearchNpm(q, limit) },
        { name: 'yt-dlp', fn: () => searchViaYtDlp(q, Math.min(limit, 8)) },
        { name: 'piped', fn: () => searchViaPiped(q, limit) }
    ];

    for (const p of providers) {
        try {
            const vids = await p.fn();
            if (Array.isArray(vids) && vids.length > 0) {
                return { videos: vids, all: vids, provider: p.name };
            }
        } catch (_) {}
    }
    return { videos: [], all: [], provider: 'none' };
}

module.exports = searchYouTube;
module.exports.searchYouTube = searchYouTube;
module.exports.searchViaYouTubeWeb = searchViaYouTubeWeb;
module.exports.searchViaYtDlp = searchViaYtDlp;
