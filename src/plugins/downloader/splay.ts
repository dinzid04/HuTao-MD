import axios from 'axios';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

interface SyncedLyricLine {
    t: number;
    text: string;
}

interface LyricsResult {
    mode: 'synced' | 'plain' | 'none';
    synced: SyncedLyricLine[];
    plain: string[];
    duration?: number;
}

interface TrackMeta {
    type?: string;
    id: string;
    url: string;
    uri?: string;
    title: string;
    artists: string[];
    artistsText: string;
    durationSec: number;
    durationText: string;
    cover: string | null;
    _audioP?: Promise<Buffer>;
    _thumbBuf?: Promise<Buffer | null>;
}

interface PlayerHtmlOptions {
    thumb?: string;
    audioDataUri?: string;
    totalSec?: number;
    accent?: string;
    info?: { source?: string };
    bitrate?: string;
    lyrics?: LyricsResult;
}

interface PluginContext {
    Dinz: any;
    m: any;
    text?: string;
    args?: string[];
    command?: string;
    isCreator?: boolean;
    Reply: (teks: string) => Promise<any>;
    usedPrefix?: string;
    checkLimit?: (sender: string, isCreator?: boolean) => boolean;
    addLimit?: (sender: string, isCreator?: boolean, amt?: number) => any;
    downloadSpotify?: (url: string) => Promise<any>;
}

const CREDIT_NOTE = 'DinzID';
const SOURCE_URL = 'https://cdn.dinzid.my.id';
const OPUS_MIME = 'audio/webm;codecs=opus';
const OPUS_BITRATE = '24k';
const MAX_AUDIO_B64 = 880000;
const BOT_JID = '867051314767696@bot';
const CARD_TITLE = '🎧 Now Playing';
const SPOTIDOWN_ENDPOINT = 'https://spotidown.org/wp-json/test-spotify-downloader/v1/download';
const MAX_AUDIO_BYTES = 50 * 1024 * 1024;
const SPOTIFY_UA =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

let sharpMod: any = null;
try {
    sharpMod = require('sharp');
} catch {
    sharpMod = null;
}

let richMessageSvc: any = null;
try {
    richMessageSvc = require('../../services/rich-message');
} catch {
    richMessageSvc = null;
}

function resolveFfmpegBin(): string {
    try {
        const inst = require('@ffmpeg-installer/ffmpeg');
        if (inst?.path) return inst.path;
    } catch {}
    try {
        const stat = require('ffmpeg-static');
        if (typeof stat === 'string' && stat) return stat;
    } catch {}
    return 'ffmpeg';
}

const FFMPEG_BIN = resolveFfmpegBin();

function parseLrcToArray(rawLrc: string): SyncedLyricLine[] {
    const out: SyncedLyricLine[] = [];
    let offsetSec = 0;
    for (const rawLine of String(rawLrc || '').split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line) continue;
        const offMatch = line.match(/^\[offset:\s*([+-]?\d+)\s*\]$/i);
        if (offMatch) {
            offsetSec = parseInt(offMatch[1], 10) / 1000 || 0;
            continue;
        }
        if (/^\[(ti|ar|al|by|length|re|ve):/i.test(line)) continue;
        const matches = [...line.matchAll(/\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
        if (!matches.length) continue;
        const text = line.replace(/\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g, '').trim();
        if (!text) continue;
        for (const match of matches) {
            const mm = parseInt(match[1], 10);
            const ss = parseInt(match[2], 10);
            const msRaw = match[3] || '0';
            const ms = msRaw.length ? parseInt(msRaw, 10) / Math.pow(10, msRaw.length) : 0;
            const t = +Math.max(0, mm * 60 + ss + ms - offsetSec).toFixed(2);
            out.push({ t, text });
        }
    }
    out.sort((a, b) => a.t - b.t);
    return out;
}

function parsePlainLyrics(rawPlain: string): string[] {
    return String(rawPlain || '')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(0, 120);
}

function cleanSongQuery(rawTitle: string, rawArtist: string): { cleanTitle: string; cleanArtist: string } {
    const cleanTitle = String(rawTitle || '')
        .replace(
            /\((?:official|lyric|lyrics|audio|music\s*video|mv|visualizer|hd|4k)[^)]*\)|\[(?:official|lyric|lyrics|audio|music\s*video|mv|visualizer|hd|4k)[^\]]*\]/gi,
            ''
        )
        .replace(/\((?:feat\.?|ft\.?)[^)]*\)|\[(?:feat\.?|ft\.?)[^\]]*\]/gi, '')
        .replace(/\b(?:feat\.?|ft\.?)\s+[^-|()[\]]+/gi, '')
        .split('|')[0]
        .replace(/\s+/g, ' ')
        .trim();
    const cleanArtist = String(rawArtist || '')
        .replace(/-\s*Topic|VEVO|Official/gi, '')
        .split(',')[0]
        .trim();
    return { cleanTitle, cleanArtist };
}

function scoreLrcCandidate(item: any, targetTitle: string, targetArtist: string, durationSec: number): number {
    if (!item || item.instrumental) return -9999;
    let score = 0;
    if (item.syncedLyrics) score += 200;
    else if (item.plainLyrics) score += 20;
    else return -9999;

    const itemDur = Number(item.duration || 0);
    if (durationSec > 0 && itemDur > 0) {
        const diff = Math.abs(itemDur - durationSec);
        if (diff <= 1.5) score += 160;
        else if (diff <= 3) score += 120;
        else if (diff <= 6) score += 70;
        else if (diff <= 12) score += 15;
        else score -= Math.min(180, diff * 4);
    }

    const nt = String(item.trackName || '').toLowerCase();
    const na = String(item.artistName || '').toLowerCase();
    const tt = String(targetTitle || '').toLowerCase();
    const ta = String(targetArtist || '').toLowerCase();

    if (tt && nt === tt) score += 50;
    else if (tt && (nt.includes(tt) || tt.includes(nt))) score += 25;
    if (ta && ta !== 'youtube' && (na.includes(ta) || ta.includes(na))) score += 40;
    if (
        /\b(live|acoustic|remix|sped up|slowed|reverb|karaoke|instrumental|cover)\b/i.test(nt) &&
        !/\b(live|acoustic|remix|sped up|slowed|reverb|karaoke|instrumental|cover)\b/i.test(tt)
    ) {
        score -= 90;
    }
    return score;
}

async function fetchSongLyrics(rawTitle: string, rawArtist: string, durationSec = 0): Promise<LyricsResult> {
    const { cleanTitle, cleanArtist } = cleanSongQuery(rawTitle, rawArtist);
    let guessedArtist = cleanArtist;
    let guessedTitle = cleanTitle;
    const dashIdx = cleanTitle.indexOf(' - ');
    if (dashIdx > 0) {
        guessedArtist = cleanTitle.slice(0, dashIdx).trim();
        guessedTitle = cleanTitle.slice(dashIdx + 3).trim();
    }

    const pickRecord = (rec: any): LyricsResult | null => {
        if (!rec) return null;
        if (rec.syncedLyrics) {
            const synced = parseLrcToArray(rec.syncedLyrics);
            if (synced.length) return { mode: 'synced', synced, plain: [], duration: rec.duration || 0 };
        }
        if (rec.plainLyrics) {
            const plain = parsePlainLyrics(rec.plainLyrics);
            if (plain.length) return { mode: 'plain', synced: [], plain, duration: rec.duration || 0 };
        }
        return null;
    };

    const pairs: [string, string][] = [
        [guessedArtist, guessedTitle],
        [cleanArtist, cleanTitle]
    ];

    for (const [ar, ti] of pairs) {
        if (!ti) continue;
        if (ar && ar.toLowerCase() !== 'youtube') {
            try {
                const params: Record<string, any> = { artist_name: ar, track_name: ti };
                if (durationSec > 0) params.duration = Math.round(durationSec);
                const res = await axios.get('https://lrclib.net/api/get', {
                    params,
                    headers: { 'User-Agent': 'HuTao-Splay/2.0' },
                    timeout: 7000
                });
                const picked = pickRecord(res.data);
                if (picked && picked.mode === 'synced') return picked;
            } catch {}
        }
    }

    const queries = [
        guessedArtist && guessedArtist.toLowerCase() !== 'youtube' ? `${guessedArtist} ${guessedTitle}` : guessedTitle,
        guessedTitle,
        cleanTitle
    ].filter((q, idx, arr) => Boolean(q) && arr.indexOf(q) === idx);

    let bestCandidate: any = null;
    let bestScore = -9999;

    for (const q of queries) {
        try {
            const res = await axios.get('https://lrclib.net/api/search', {
                params: { q },
                headers: { 'User-Agent': 'HuTao-Splay/2.0' },
                timeout: 7000
            });
            const list = Array.isArray(res.data) ? res.data : [];
            for (const item of list) {
                const sc = scoreLrcCandidate(item, guessedTitle, guessedArtist, durationSec);
                if (sc > bestScore) {
                    bestScore = sc;
                    bestCandidate = item;
                }
            }
            if (
                bestCandidate &&
                bestCandidate.syncedLyrics &&
                durationSec > 0 &&
                Math.abs((bestCandidate.duration || 0) - durationSec) <= 3
            ) {
                break;
            }
        } catch {}
    }

    const bestPicked = pickRecord(bestCandidate);
    if (bestPicked) return bestPicked;
    return { mode: 'none', synced: [], plain: [] };
}

function sniffAudio(buf: Buffer | null): string | null {
    if (!buf || buf.length < 16) return null;
    const h4 = buf.subarray(0, 4).toString('latin1');
    if (buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) return 'mp3';
    if (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) return 'mp3';
    if (buf.subarray(4, 8).toString('latin1') === 'ftyp') return 'm4a';
    if (h4 === 'OggS') return 'ogg';
    if (h4 === 'RIFF') return 'wav';
    if (h4 === 'fLaC') return 'flac';
    if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return 'webm';
    return null;
}

function parseJsonSafe(raw: any): any {
    if (!raw) return null;
    if (typeof raw === 'object') return raw;
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
        return JSON.parse(trimmed);
    } catch {
        return null;
    }
}

function decodeHtmlEntities(str: string): string {
    if (typeof str !== 'string') return '';
    return str
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>');
}

function extractSetCookies(setCookieHeader: any): string {
    if (!setCookieHeader) return '';
    const list = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
    return list
        .map((entry) => String(entry || '').split(';')[0].trim())
        .filter(Boolean)
        .join('; ');
}

function mergeCookies(existing: string, incoming: string): string {
    const map = new Map<string, string>();
    for (const src of [existing, incoming]) {
        if (!src || typeof src !== 'string') continue;
        for (const part of src.split(';')) {
            const idx = part.indexOf('=');
            if (idx > 0) {
                const k = part.slice(0, idx).trim();
                const v = part.slice(idx + 1).trim();
                if (k) map.set(k, v);
            }
        }
    }
    return Array.from(map.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join('; ');
}

function extractTokenFromHtml(html: string): string | null {
    if (typeof html !== 'string' || !html) return null;
    const nextDataMatch = html.match(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
    if (nextDataMatch && nextDataMatch[1]) {
        const nextData = parseJsonSafe(decodeHtmlEntities(nextDataMatch[1]));
        const sessionToken = nextData?.props?.pageProps?.state?.settings?.session?.accessToken;
        if (typeof sessionToken === 'string' && sessionToken) return sessionToken;
    }
    const patterns = [
        /<script[^>]*id="session"[^>]*>([\s\S]*?)<\/script>/i,
        /<script[^>]*id="config"[^>]*>([\s\S]*?)<\/script>/i,
        /<script[^>]*id="initial-state"[^>]*>([\s\S]*?)<\/script>/i,
        /<script[^>]*type="application\/json"[^>]*>([\s\S]*?)<\/script>/gi
    ];
    for (const re of patterns) {
        if (re.global) {
            let m: RegExpExecArray | null;
            while ((m = re.exec(html)) !== null) {
                const parsed = parseJsonSafe(decodeHtmlEntities(m[1]));
                if (parsed && typeof parsed === 'object') {
                    if (typeof parsed.accessToken === 'string' && parsed.accessToken) return parsed.accessToken;
                    if (parsed.session && typeof parsed.session.accessToken === 'string' && parsed.session.accessToken) {
                        return parsed.session.accessToken;
                    }
                }
            }
        } else {
            const match = html.match(re);
            if (match && match[1]) {
                const parsed = parseJsonSafe(decodeHtmlEntities(match[1]));
                if (parsed && typeof parsed === 'object') {
                    if (typeof parsed.accessToken === 'string' && parsed.accessToken) return parsed.accessToken;
                    if (parsed.session && typeof parsed.session.accessToken === 'string' && parsed.session.accessToken) {
                        return parsed.session.accessToken;
                    }
                }
            }
        }
    }
    const inlineMatch = html.match(/"accessToken"\s*:\s*"([A-Za-z0-9._-]{20,})"/);
    return inlineMatch && inlineMatch[1] ? inlineMatch[1] : null;
}

function extractClientIdFromHtml(html: string): string | null {
    if (typeof html !== 'string' || !html) return null;
    const nextDataMatch = html.match(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
    if (nextDataMatch && nextDataMatch[1]) {
        const nextData = parseJsonSafe(decodeHtmlEntities(nextDataMatch[1]));
        const cid =
            nextData?.props?.pageProps?.state?.settings?.clientId ||
            nextData?.props?.pageProps?.state?.config?.clientId;
        if (typeof cid === 'string' && cid) return cid;
    }
    const m = html.match(/"clientId"\s*:\s*"([a-f0-9]{32})"/i) || html.match(/client_id=([a-f0-9]{32})/i);
    return m && m[1] ? m[1] : null;
}

function pickCover(sources: any): string | null {
    if (!Array.isArray(sources)) return null;
    const valid = sources.filter((s) => s && typeof s.url === 'string' && s.url);
    if (!valid.length) return null;
    const sorted = [...valid].sort(
        (a, b) => (Number(b.width || b.height) || 0) - (Number(a.width || a.height) || 0)
    );
    return sorted[0].url;
}

function extractSpotifyTrackId(input: string): string | null {
    const str = String(input || '').trim();
    if (!str) return null;
    const urlMatch = str.match(/open\.spotify\.com(?:\/[a-z-]+)?\/track\/([A-Za-z0-9]{10,40})/i);
    if (urlMatch) return urlMatch[1];
    const uriMatch = str.match(/spotify:track:([A-Za-z0-9]{10,40})/i);
    if (uriMatch) return uriMatch[1];
    return null;
}

function normalizeSpotifyTrackUrl(input: string): string | null {
    const id = extractSpotifyTrackId(input);
    return id ? `https://open.spotify.com/track/${id}` : null;
}

function formatDurationMs(ms: number): string {
    const totalSec = Math.floor(Number(ms || 0) / 1000);
    if (!Number.isFinite(totalSec) || totalSec <= 0) return '-';
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
}

async function fetchSpotifyTrackMeta(input: string): Promise<TrackMeta> {
    const trackId = extractSpotifyTrackId(input);
    if (!trackId) throw new Error('Link track Spotify tidak valid.');

    const trackUrl = `https://open.spotify.com/track/${trackId}`;
    const embedUrl = `https://open.spotify.com/embed/track/${trackId}`;

    try {
        const res = await axios.get(embedUrl, {
            headers: {
                'User-Agent': SPOTIFY_UA,
                Accept: 'text/html,application/xhtml+xml',
                Referer: 'https://open.spotify.com/'
            },
            timeout: 15000
        });
        const html = String(res.data || '');
        const nextMatch = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
        if (nextMatch) {
            const parsed = JSON.parse(nextMatch[1]);
            const entity = parsed?.props?.pageProps?.state?.data?.entity;
            if (entity) {
                const artists: string[] = Array.isArray(entity.artists)
                    ? entity.artists.map((a: any) => a?.name).filter(Boolean)
                    : [];
                const title = String(entity.name || entity.title || '').trim();
                const cover = pickCover(entity.visualIdentity?.image) || entity.visualIdentity?.image?.[0]?.url || null;
                const durationMs = Number(entity.duration || 0);
                const durationSec = durationMs > 0 ? Math.round(durationMs / 1000) : 0;
                if (title) {
                    return {
                        id: trackId,
                        url: trackUrl,
                        title,
                        artists,
                        artistsText: artists.join(', ') || '-',
                        durationSec,
                        durationText: formatDurationMs(durationMs),
                        cover
                    };
                }
            }
        }
    } catch {}

    try {
        const oe = await axios.get(`https://open.spotify.com/oembed?url=${encodeURIComponent(trackUrl)}`, {
            headers: { 'User-Agent': SPOTIFY_UA, Referer: 'https://open.spotify.com/' },
            timeout: 12000
        });
        const data = oe.data || {};
        if (data.title) {
            return {
                id: trackId,
                url: trackUrl,
                title: String(data.title).trim(),
                artists: [],
                artistsText: '-',
                durationSec: 0,
                durationText: '-',
                cover: data.thumbnail_url || null
            };
        }
    } catch {}

    return {
        id: trackId,
        url: trackUrl,
        title: `Spotify Track (${trackId})`,
        artists: [],
        artistsText: '-',
        durationSec: 0,
        durationText: '-',
        cover: null
    };
}

function normalizeSpotifySearchItem(node: any): TrackMeta | null {
    if (!node || typeof node !== 'object') return null;
    const data = node.data && typeof node.data === 'object' ? node.data : node;
    const uri = typeof data.uri === 'string' ? data.uri : typeof node.uri === 'string' ? node.uri : '';
    const name = typeof data.name === 'string' ? data.name : typeof node.name === 'string' ? node.name : '';
    if (!uri || !name || !uri.startsWith('spotify:')) return null;

    const rawType = data.__typename || node.__typename || '';
    const type = String(
        rawType || (uri.includes(':track:') ? 'track' : uri.includes(':album:') ? 'album' : 'item')
    ).toLowerCase();

    let artists: string[] = [];
    if (Array.isArray(data.artists?.items)) {
        artists = data.artists.items.map((a: any) => a?.profile?.name || a?.name).filter(Boolean);
    } else if (Array.isArray(data.artists)) {
        artists = data.artists.map((a: any) => a?.name).filter(Boolean);
    }

    let cover: string | null = null;
    if (Array.isArray(data.albumOfTrack?.coverArt?.sources)) {
        cover = pickCover(data.albumOfTrack.coverArt.sources);
    } else if (Array.isArray(data.coverArt?.sources)) {
        cover = pickCover(data.coverArt.sources);
    }

    const durationMs = Number(data.duration?.totalMilliseconds || data.duration_ms || 0);
    const parts = uri.split(':');
    const id = parts[parts.length - 1] || '';
    const entitySegment = parts[1] || 'track';
    const url = id ? `https://open.spotify.com/${entitySegment}/${id}` : '';

    return {
        type,
        id,
        title: name,
        artists,
        artistsText: artists.join(', ') || '-',
        durationSec: durationMs > 0 ? Math.round(durationMs / 1000) : 0,
        durationText: formatDurationMs(durationMs),
        url,
        uri,
        cover
    };
}

function collectSpotifySearchItems(payload: any, limit = 8): TrackMeta[] {
    const results: TrackMeta[] = [];
    const seen = new Set<string>();
    const pushItem = (candidate: any) => {
        if (results.length >= limit) return;
        const normalized = normalizeSpotifySearchItem(candidate);
        if (!normalized || !normalized.uri || seen.has(normalized.uri)) return;
        seen.add(normalized.uri);
        results.push(normalized);
    };

    const searchV2 = payload?.data?.searchV2;
    if (searchV2 && typeof searchV2 === 'object') {
        if (Array.isArray(searchV2.tracksV2?.items)) {
            for (const entry of searchV2.tracksV2.items) pushItem(entry?.item || entry);
        }
        if (Array.isArray(searchV2.topResultsV2?.itemsV2)) {
            for (const entry of searchV2.topResultsV2.itemsV2) pushItem(entry?.item || entry);
        }
    }
    return results.filter((x) => x.type === 'track' || String(x.url || '').includes('/track/'));
}

async function getSpotifySession(userAgent: string): Promise<{ accessToken: string | null; clientToken: string | null; cookieString: string }> {
    let cookieString = '';
    let accessToken: string | null = null;
    let clientId: string | null = null;

    try {
        await axios.get('https://open.spotifycdn.com/api/server-time', {
            headers: { 'User-Agent': userAgent, Accept: 'application/json,text/plain,*/*' },
            timeout: 6000,
            validateStatus: () => true
        });
    } catch {}

    for (const pageUrl of ['https://open.spotify.com/embed/track/7qiZfU4dY1lWllzX7mPBI3', 'https://open.spotify.com/']) {
        try {
            const pageRes = await axios.get(pageUrl, {
                headers: {
                    'User-Agent': userAgent,
                    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                    'Accept-Language': 'en-US,en;q=0.9'
                },
                timeout: 10000,
                validateStatus: () => true
            });
            cookieString = mergeCookies(cookieString, extractSetCookies(pageRes.headers?.['set-cookie']));
            const html = typeof pageRes.data === 'string' ? pageRes.data : '';
            if (!clientId) clientId = extractClientIdFromHtml(html);
            if (!accessToken) accessToken = extractTokenFromHtml(html);
            if (accessToken) break;
        } catch {}
    }

    if (!accessToken) {
        const tokenEndpoints = [
            'https://open.spotify.com/api/token?reason=init&productType=web-player',
            'https://open.spotify.com/get_access_token?reason=transport&productType=web-player',
            'https://open.spotifycdn.com/api/token'
        ];
        for (const endpoint of tokenEndpoints) {
            try {
                const res = await axios.get(endpoint, {
                    headers: {
                        'User-Agent': userAgent,
                        Accept: 'application/json, text/plain, */*',
                        Referer: 'https://open.spotify.com/',
                        Origin: 'https://open.spotify.com',
                        ...(cookieString ? { Cookie: cookieString } : {})
                    },
                    timeout: 8000,
                    validateStatus: () => true
                });
                cookieString = mergeCookies(cookieString, extractSetCookies(res.headers?.['set-cookie']));
                const body = parseJsonSafe(res.data);
                if (body && typeof body === 'object') {
                    if (!accessToken && typeof body.accessToken === 'string' && body.accessToken) accessToken = body.accessToken;
                    if (!clientId && typeof body.clientId === 'string' && body.clientId) clientId = body.clientId;
                    if (accessToken) break;
                }
            } catch {}
        }
    }

    let clientToken: string | null = null;
    if (clientId) {
        try {
            const ctRes = await axios.post(
                'https://clienttoken.spotify.com/v1/clienttoken',
                {
                    client_data: {
                        client_version: '1.2.50.0',
                        client_id: clientId,
                        js_sdk_data: {
                            device_brand: 'unknown',
                            device_model: 'unknown',
                            os: 'windows',
                            os_version: 'NT 10.0',
                            device_id: '00000000-0000-4000-8000-000000000000',
                            device_type: 'computer'
                        }
                    }
                },
                {
                    headers: {
                        'User-Agent': userAgent,
                        Accept: 'application/json',
                        'Content-Type': 'application/json',
                        Origin: 'https://open.spotify.com',
                        Referer: 'https://open.spotify.com/'
                    },
                    timeout: 8000,
                    validateStatus: () => true
                }
            );
            const ctBody = parseJsonSafe(ctRes.data);
            if (ctBody?.granted_token?.token) clientToken = ctBody.granted_token.token;
        } catch {}
    }

    return { accessToken, clientToken, cookieString };
}

async function searchSpotifyTracks(query: string, limit = 6): Promise<TrackMeta[]> {
    const q = String(query || '').trim();
    if (!q) return [];
    const session = await getSpotifySession(SPOTIFY_UA);
    if (!session.accessToken) throw new Error('Gagal mendapatkan sesi Spotify Web Player.');

    const pathfinderEndpoint = 'https://api-partner.spotify.com/pathfinder/v1/query';
    const graphqlHeaders: Record<string, string> = {
        'User-Agent': SPOTIFY_UA,
        Accept: 'application/json',
        'Content-Type': 'application/json;charset=UTF-8',
        Authorization: `Bearer ${session.accessToken}`,
        'app-platform': 'WebPlayer',
        'spotify-app-version': '1.2.50.0',
        Origin: 'https://open.spotify.com',
        Referer: 'https://open.spotify.com/',
        ...(session.clientToken ? { 'client-token': session.clientToken } : {}),
        ...(session.cookieString ? { Cookie: session.cookieString } : {})
    };
    const variables = {
        searchTerm: q,
        offset: 0,
        limit,
        numberOfTopResults: limit,
        includeAudiobooks: false,
        includeArtistHasConcertsField: false,
        includePreReleases: false,
        includeLocalConcertsField: false
    };
    const extensions = {
        persistedQuery: {
            version: 1,
            sha256Hash: 'fcad5a3e0d5af727fb76966f06971c19cfa2275e6ff7671196753e008611873c'
        }
    };

    let items: TrackMeta[] = [];
    try {
        let apiRes = await axios.post(
            pathfinderEndpoint,
            { operationName: 'searchDesktop', variables, extensions },
            { headers: graphqlHeaders, timeout: 12000, validateStatus: () => true }
        );
        if (apiRes.status < 200 || apiRes.status >= 300 || !parseJsonSafe(apiRes.data)?.data) {
            const getUrl = `${pathfinderEndpoint}?operationName=searchDesktop&variables=${encodeURIComponent(
                JSON.stringify(variables)
            )}&extensions=${encodeURIComponent(JSON.stringify(extensions))}`;
            apiRes = await axios.get(getUrl, { headers: graphqlHeaders, timeout: 12000, validateStatus: () => true });
        }
        const payload = parseJsonSafe(apiRes.data);
        if (payload && typeof payload === 'object') items = collectSpotifySearchItems(payload, limit);
    } catch {}

    if (!items.length) {
        const webApiUrl = `https://api.spotify.com/v1/search?q=${encodeURIComponent(q)}&type=track&limit=${limit}`;
        const fbRes = await axios.get(webApiUrl, {
            headers: {
                'User-Agent': SPOTIFY_UA,
                Accept: 'application/json',
                Authorization: `Bearer ${session.accessToken}`,
                Origin: 'https://open.spotify.com',
                Referer: 'https://open.spotify.com/'
            },
            timeout: 12000,
            validateStatus: () => true
        });
        const list = parseJsonSafe(fbRes.data)?.tracks?.items;
        if (Array.isArray(list)) {
            items = list
                .filter((e: any) => e && e.id && e.name)
                .map((e: any) => {
                    const artists = Array.isArray(e.artists) ? e.artists.map((a: any) => a?.name).filter(Boolean) : [];
                    const durationMs = Number(e.duration_ms || 0);
                    return {
                        type: 'track',
                        id: e.id,
                        title: e.name,
                        artists,
                        artistsText: artists.join(', ') || '-',
                        durationSec: durationMs > 0 ? Math.round(durationMs / 1000) : 0,
                        durationText: formatDurationMs(durationMs),
                        url: `https://open.spotify.com/track/${e.id}`,
                        uri: e.uri || `spotify:track:${e.id}`,
                        cover: pickCover(e.album?.images)
                    };
                });
        }
    }

    return items;
}

function extractSpotifyDownloadUrl(raw: any, responseData: any): string | null {
    if (typeof raw === 'string' && raw.trim()) {
        const str = raw.trim();
        if (/^https?:\/\//i.test(str) || str.startsWith('/') || str.startsWith('data:')) return str;
    }
    const keys = ['url', 'download_url', 'downloadUrl', 'stream_url', 'streamUrl', 'link', 'file', 'src'];
    for (const obj of [raw, raw?.data, responseData]) {
        if (!obj || typeof obj !== 'object' || Buffer.isBuffer(obj)) continue;
        for (const k of keys) {
            if (typeof obj[k] === 'string' && obj[k].trim()) return obj[k].trim();
        }
    }
    return null;
}

async function fetchSpotifyAudioDavidCyril(spotifyUrl: string): Promise<Buffer> {
    const apiUrl = `https://apis.davidcyriltech.my.id/spotifydl?url=${encodeURIComponent(spotifyUrl)}`;
    const res = await axios.get(apiUrl, {
        timeout: 20000,
        headers: { 'User-Agent': SPOTIFY_UA, Accept: 'application/json' }
    });
    const data = res.data;
    const dlUrl = data?.DownloadLink || data?.downloadLink || data?.download_url || data?.url;
    if (!data?.success || !dlUrl || !/^https?:\/\//i.test(String(dlUrl))) {
        throw new Error(data?.message || 'davidcyriltech tidak mengembalikan link.');
    }
    const r = await axios.get(dlUrl, {
        responseType: 'arraybuffer',
        timeout: 60000,
        maxContentLength: MAX_AUDIO_BYTES,
        headers: { 'User-Agent': SPOTIFY_UA }
    });
    const buf = Buffer.from(r.data);
    const tipe = String(r.headers['content-type'] || '').split(';')[0];
    if (/json|html|text\//.test(tipe) || buf.length < 10000) throw new Error('Respons bukan audio valid.');
    return buf;
}

async function fetchSpotifyAudioSpotidown(spotifyUrl: string): Promise<Buffer> {
    const response = await axios.post(
        SPOTIDOWN_ENDPOINT,
        { spotify_url: spotifyUrl },
        {
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json, application/octet-stream, */*',
                Origin: 'https://spotidown.org',
                Referer: 'https://spotidown.org/',
                'User-Agent': SPOTIFY_UA
            },
            responseType: 'arraybuffer',
            timeout: 30000,
            maxContentLength: MAX_AUDIO_BYTES,
            validateStatus: () => true
        }
    );
    if (response.status < 200 || response.status >= 300) {
        throw new Error(`spotidown HTTP ${response.status}`);
    }
    const contentType = String(response.headers['content-type'] || '');
    const rawBuffer = Buffer.isBuffer(response.data) ? response.data : Buffer.from(response.data || '');
    const textBody = rawBuffer.toString('utf8');
    const parsedJson = parseJsonSafe(textBody);
    if (
        !parsedJson &&
        (contentType.includes('audio/') ||
            contentType.includes('application/octet-stream') ||
            sniffAudio(rawBuffer))
    ) {
        if (rawBuffer.length >= 10000 && rawBuffer.length <= MAX_AUDIO_BYTES) return rawBuffer;
    }
    const dlUrl = extractSpotifyDownloadUrl(parsedJson || textBody, parsedJson);
    if (!dlUrl) throw new Error('spotidown tidak mengembalikan audio.');
    if (dlUrl.startsWith('data:')) {
        const buf = Buffer.from(dlUrl.slice(dlUrl.indexOf(',') + 1), 'base64');
        if (buf.length >= 10000) return buf;
        throw new Error('Audio data URI terlalu kecil.');
    }
    const resolved = new URL(dlUrl, SPOTIDOWN_ENDPOINT).href;
    const r = await axios.get(resolved, {
        responseType: 'arraybuffer',
        timeout: 60000,
        maxContentLength: MAX_AUDIO_BYTES,
        headers: { 'User-Agent': SPOTIFY_UA }
    });
    const buf = Buffer.from(r.data);
    const tipe = String(r.headers['content-type'] || '').split(';')[0];
    if (/json|html|text\//.test(tipe) || buf.length < 10000) throw new Error('Respons spotidown bukan audio.');
    return buf;
}

async function fetchSpotifyAudioApioval(query: string, apiKey: string): Promise<Buffer> {
    const key = String(apiKey || '').trim();
    const apiUrl =
        `https://apioval.vercel.app/api/play?q=${encodeURIComponent(query)}` +
        (key ? `&apikey=${encodeURIComponent(key)}` : '');
    const res = await axios.get(apiUrl, { timeout: 25000 });
    const data = res.data;
    if (!data || data.ok === false) throw new Error(data?.message || data?.error || 'apioval gagal.');
    const audioUrl = data.audio || data.url || data.download || data.downloadUrl;
    if (!audioUrl || !/^https?:\/\//i.test(String(audioUrl))) throw new Error('Link audio apioval kosong.');
    const r = await axios.get(audioUrl, {
        responseType: 'arraybuffer',
        timeout: 60000,
        maxContentLength: MAX_AUDIO_BYTES,
        headers: { 'User-Agent': SPOTIFY_UA }
    });
    const buf = Buffer.from(r.data);
    const tipe = String(r.headers['content-type'] || '').split(';')[0];
    if (/json|html|text\//.test(tipe) || buf.length < 10000) throw new Error('Respons apioval bukan audio.');
    return buf;
}

async function fetchSpotifyAudioYtDlpFallback(query: string): Promise<Buffer> {
    const ytdlpSvc = require('../../services/ytdlp');
    const dl = await ytdlpSvc.downloadAudioByQuery(query);
    if (dl?.filePath) {
        try {
            const buf = await fs.readFile(dl.filePath);
            await fs.unlink(dl.filePath).catch(() => {});
            if (buf.length >= 10000) return buf;
        } catch {}
    }
    throw new Error('yt-dlp audio fallback gagal.');
}

async function downloadSpotifyAudio(spotifyUrl: string, metaHint: TrackMeta | null = null, apiKey = ''): Promise<Buffer> {
    const canonicalUrl = normalizeSpotifyTrackUrl(spotifyUrl) || String(spotifyUrl || '').trim();
    const errors: string[] = [];

    try {
        return await fetchSpotifyAudioDavidCyril(canonicalUrl);
    } catch (e: any) {
        errors.push(`davidcyril: ${e?.message || 'gagal'}`);
    }

    try {
        return await fetchSpotifyAudioSpotidown(canonicalUrl);
    } catch (e: any) {
        errors.push(`spotidown: ${e?.message || 'gagal'}`);
    }

    let searchQ = '';
    try {
        const meta = metaHint || (await fetchSpotifyTrackMeta(canonicalUrl));
        searchQ = [meta?.artistsText && meta.artistsText !== '-' ? meta.artistsText : '', meta?.title || '']
            .filter(Boolean)
            .join(' - ')
            .trim();
        if (!searchQ || searchQ.startsWith('Spotify Track (')) throw new Error('Metadata track kosong.');
        return await fetchSpotifyAudioApioval(searchQ, apiKey);
    } catch (e: any) {
        errors.push(`apioval: ${e?.message || 'gagal'}`);
    }

    if (searchQ) {
        try {
            return await fetchSpotifyAudioYtDlpFallback(searchQ);
        } catch (e: any) {
            errors.push(`ytdlp: ${e?.message || 'gagal'}`);
        }
    }

    throw new Error(`Semua sumber download Spotify gagal (${errors.join(' | ')})`);
}

const fmtTime = (sec: number): string => {
    const s = Math.max(0, Math.floor(sec));
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

const toDataUri = (buf: Buffer | null): string => {
    if (!buf || buf.length < 4) return '';
    if (buf[0] === 0x89 && buf[1] === 0x50) return `data:image/png;base64,${buf.toString('base64')}`;
    return `data:image/jpeg;base64,${buf.toString('base64')}`;
};

async function fetchThumb(url: string | null): Promise<Buffer | null> {
    if (!url) return null;
    try {
        const { data } = await axios.get(url, { responseType: 'arraybuffer', timeout: 8000 });
        const raw = Buffer.from(data);
        if (sharpMod) {
            return await sharpMod(raw).resize(300, 300, { fit: 'cover' }).jpeg({ quality: 75 }).toBuffer();
        }
        return raw;
    } catch {
        return null;
    }
}

function compressOpusJernih(inputBuffer: Buffer, bitrate = OPUS_BITRATE, totalDurationSec = 0): Promise<Buffer> {
    return new Promise(async (resolve, reject) => {
        const tmpDir = os.tmpdir();
        const id = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
        const inPath = path.join(tmpDir, `splay_in_${id}.tmp`);
        const outPath = path.join(tmpDir, `splay_out_${id}.webm`);

        const cleanup = async () => {
            try { await fs.unlink(inPath); } catch {}
            try { await fs.unlink(outPath); } catch {}
        };

        try {
            await fs.writeFile(inPath, inputBuffer);
        } catch (e) {
            return reject(e);
        }

        const maxDuration = Math.min(270, totalDurationSec || 180);
        const args = [
            '-y', '-i', inPath, '-t', String(maxDuration),
            '-vn', '-ac', '1', '-ar', '48000',
            '-c:a', 'libopus', '-b:a', bitrate, '-vbr', 'on',
            '-application', 'audio', '-frame_duration', '40', '-compression_level', '10',
            outPath
        ];

        const ff = spawn(FFMPEG_BIN, args);
        ff.on('error', async (err) => {
            await cleanup();
            reject(err);
        });
        ff.on('close', async (code) => {
            if (code !== 0) {
                await cleanup();
                return reject(new Error('ffmpeg error saat kompresi audio'));
            }
            try {
                const outBuf = await fs.readFile(outPath);
                await cleanup();
                resolve(outBuf);
            } catch (e) {
                await cleanup();
                reject(e);
            }
        });
    });
}

const richSection = (html: string) => ({
    view_model: {
        __typename: 'GenAISingleLayoutViewModel',
        primitive: {
            __typename: 'GenAIaeacdsnwHtmlPrimitive',
            trusted_sources: [],
            payload: String(html).trim()
        }
    }
});

async function relayRich(sock: any, jid: string, html: string, m: any): Promise<void> {
    const messageId = crypto.randomUUID();
    const unifiedData = JSON.stringify({ response_id: messageId, sections: [richSection(html)] });
    const content = {
        messageContextInfo: {
            deviceListMetadata: {},
            deviceListMetadataVersion: 2,
            botMetadata: { messageDisclaimerText: '', botResponseId: messageId }
        },
        botForwardedMessage: {
            message: {
                richResponseMessage: {
                    messageType: 1,
                    submessages: [{ messageType: 2, messageText: CARD_TITLE }],
                    unifiedResponse: { data: Buffer.from(unifiedData).toString('base64') },
                    contextInfo: {
                        forwardingScore: 1,
                        isForwarded: true,
                        forwardedAiBotMessageInfo: { botJid: BOT_JID },
                        forwardOrigin: 4,
                        ...(m?.key?.id
                            ? {
                                stanzaId: m.key.id,
                                participant: m.key.participant || m.key.remoteJid,
                                quotedMessage: m.message
                            }
                            : {})
                    }
                }
            }
        }
    };
    await sock.relayMessage(jid, content, { messageId });
    await sock.relayMessage(
        jid,
        {
            protocolMessage: {
                key: { remoteJid: jid, fromMe: true, id: messageId },
                type: 14,
                editedMessage: content,
                timestampMs: Date.now()
            }
        },
        { additionalAttributes: { edit: '1' } }
    );
}

async function sendRichHtml(sock: any, jid: string, m: any, html: string): Promise<void> {
    try {
        if (richMessageSvc && typeof richMessageSvc.sendRichHtml === 'function') {
            await richMessageSvc.sendRichHtml(sock, m, {
                title: CARD_TITLE,
                htmlPayload: html,
                trustedSources: [],
                bypassDownload: true
            });
            return;
        }
    } catch {}

    let sent: any = null;
    try {
        if (typeof sock.sendAIRich === 'function') {
            sent = await sock.sendAIRich(jid, (r: any) => r.addText('🎵 Menyiapkan lagu…'), {
                quoted: m,
                bypassDownload: true
            });
            if (!sent || !sent.key || !sent.key.id) sent = null;
        }
    } catch {
        sent = null;
    }

    try {
        if (sent && sock.builders?.AIRich) {
            const rich = new sock.builders.AIRich(sock);
            rich.setTitle(CARD_TITLE);
            rich.addSection(richSection(html));
            await rich.sendEdit(jid, sent.key.id);
            return;
        }
        if (typeof sock.sendAIRich === 'function') {
            await sock.sendAIRich(
                jid,
                (r: any) => {
                    r.setTitle(CARD_TITLE);
                    r.addSection(richSection(html));
                },
                { quoted: m }
            );
            return;
        }
        await relayRich(sock, jid, html, m);
    } catch (e: any) {
        console.error('[splay] sendAIRich gagal, pakai relay:', e?.message || e);
        await relayRich(sock, jid, html, m);
    }
}

const escHtml = (s = ''): string =>
    String(s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');

async function accentFrom(buf: Buffer | null): Promise<string> {
    try {
        if (!sharpMod || !buf) return '30,215,96';
        const { data } = await sharpMod(buf)
            .resize(10, 10, { fit: 'cover' })
            .removeAlpha()
            .raw()
            .toBuffer({ resolveWithObject: true });
        let r = 0;
        let g = 0;
        let b = 0;
        let wsum = 0;
        for (let i = 0; i + 2 < data.length; i += 3) {
            const mx = Math.max(data[i], data[i + 1], data[i + 2]);
            const mn = Math.min(data[i], data[i + 1], data[i + 2]);
            const w = mx - mn + 8;
            r += data[i] * w;
            g += data[i + 1] * w;
            b += data[i + 2] * w;
            wsum += w;
        }
        r /= wsum;
        g /= wsum;
        b /= wsum;
        const mx = Math.max(r, g, b) || 1;
        const k = mx < 150 ? 150 / mx : 1;
        const cl = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)));
        return `${cl(r)},${cl(g)},${cl(b)}`;
    } catch {
        return '30,215,96';
    }
}

function buildPlayerHtml(
    track: { title: string; artist: string },
    opts: PlayerHtmlOptions = {}
): string {
    const {
        thumb = '',
        audioDataUri = '',
        totalSec = 0,
        info = {},
        bitrate = OPUS_BITRATE,
        lyrics = { mode: 'none', synced: [], plain: [] }
    } = opts;

    const total = totalSec || 180;
    const BRAND = 'splay';
    const coverHtml = thumb
        ? `<img class="cover" id="cover" src="${thumb}">`
        : `<div class="cover ph"><svg viewBox="0 0 24 24"><path d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z"/></svg></div>`;
    const audioHtml = audioDataUri
        ? `<audio id="audio-src" src="${audioDataUri}" style="display:none"></audio>`
        : '';

    const lyMode = lyrics?.mode || 'none';
    const syncedArr = Array.isArray(lyrics?.synced) ? lyrics.synced : [];
    const plainArr = Array.isArray(lyrics?.plain) ? lyrics.plain : [];

    let lyricsListHtml = '';
    if (lyMode === 'synced' && syncedArr.length) {
        lyricsListHtml = syncedArr
            .map((item, idx) => `<div class="ly-line" data-i="${idx}" data-t="${item.t}">${escHtml(item.text)}</div>`)
            .join('');
    } else if (lyMode === 'plain' && plainArr.length) {
        lyricsListHtml = plainArr.map((line) => `<div class="ly-line plain">${escHtml(line)}</div>`).join('');
    } else {
        lyricsListHtml = `<div class="ly-empty">Lirik belum tersedia untuk lagu ini.</div>`;
    }
    const lyricsBadgeText = lyMode === 'synced' ? 'Sinkron' : lyMode === 'plain' ? 'Teks' : 'Kosong';
    const syncedTimesJson = JSON.stringify(syncedArr.map((x) => x.t));

    return `<style>
*{box-sizing:border-box;margin:0;padding:0;font-family:-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;-webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none}
:root{--bg:#F6F5EE;--card:#ECECE2;--lime:#A3ED81;--lime2:#87D665;--forest:#1F450D;--forest2:#365F1C;--sage:#5F6D55;--ink:#173309}
body{background:transparent;display:flex;justify-content:center;width:100%;color:var(--ink)}
.pl{position:relative;width:100%;max-width:400px;border-radius:28px;overflow:hidden;padding:16px 16px 86px;background:var(--bg);border:1px solid #E4E3D8;box-shadow:0 14px 34px rgba(23,51,9,.12)}
.top{display:flex;align-items:center;justify-content:space-between;margin-bottom:14px}
.brand{display:flex;align-items:center;gap:8px;color:var(--forest2);font-size:19px;font-weight:800;letter-spacing:-.3px}
.brand svg{width:22px;height:22px;fill:var(--forest2)}
.top-r{display:flex;align-items:center;gap:8px}
.cbtn{width:38px;height:38px;border-radius:50%;border:0;background:#EAE9DF;color:var(--ink);display:flex;align-items:center;justify-content:center;cursor:pointer;transition:transform .12s,background .2s}
.cbtn:active{transform:scale(.9)}.cbtn svg{width:20px;height:20px;fill:currentColor}
.cbtn.act{background:var(--forest2);color:#fff}
.hero{background:var(--lime);border-radius:26px;padding:16px 18px 14px;color:var(--ink);position:relative;box-shadow:0 6px 18px rgba(163,237,129,.35)}
.hero-top{display:flex;align-items:center;gap:14px}
.cw{position:relative;width:68px;height:68px;flex:none;border-radius:18px;overflow:hidden;background:#87D665;box-shadow:0 6px 14px rgba(23,51,9,.18);cursor:pointer}
.cover{width:100%;height:100%;object-fit:cover;display:block}
.cover.ph{display:flex;align-items:center;justify-content:center}.cover.ph svg{width:32px;height:32px;fill:var(--forest)}
.on .cw{animation:pulseC 2.8s ease-in-out infinite}
@keyframes pulseC{0%,100%{transform:scale(1)}50%{transform:scale(1.03)}}
.hinfo{flex:1;min-width:0}
.hlab{font-size:11.5px;font-weight:700;color:#2C5916;letter-spacing:.3px;display:flex;align-items:center;gap:6px}
.eq{display:inline-flex;align-items:flex-end;gap:2px;height:11px}
.eq i{display:block;width:2.5px;height:10px;border-radius:2px;background:var(--forest);transform:scaleY(.35);transform-origin:bottom}
.on .eq i{animation:eqb .85s ease-in-out infinite alternate}
.on .eq i:nth-child(2){animation-duration:.65s;animation-delay:.1s}
.on .eq i:nth-child(3){animation-duration:1s;animation-delay:.2s}
@keyframes eqb{from{transform:scaleY(.25)}to{transform:scaleY(1)}}
.mq{overflow:hidden;white-space:nowrap;margin-top:2px;-webkit-mask-image:linear-gradient(90deg,#000 88%,transparent);mask-image:linear-gradient(90deg,#000 88%,transparent)}
.mi{display:inline-block;white-space:nowrap}
.mi span{display:inline-block;font-size:21px;font-weight:900;line-height:1.2;padding-right:38px;color:var(--ink)}
.mi span+span{display:none}.mq.go .mi span+span{display:inline-block}
.mq.go .mi{animation:mq var(--d,10s) linear infinite}
@keyframes mq{from{transform:translateX(0)}to{transform:translateX(-50%)}}
.har{font-size:13.5px;font-weight:700;color:#2C5916;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px}
.hmeta{display:flex;justify-content:space-between;align-items:center;margin-top:14px;font-size:12.5px;font-weight:700;color:#275212;font-variant-numeric:tabular-nums}
.wv{position:relative;margin-top:6px;height:28px;touch-action:none;cursor:pointer}
.wv canvas{width:100%;height:100%;display:block}
.tip{position:absolute;top:-24px;transform:translateX(-50%);background:var(--forest);color:#fff;font-size:11px;font-weight:800;padding:2px 8px;border-radius:8px;display:none}
.hfoot{display:flex;justify-content:space-between;align-items:center;margin-top:8px;font-size:12px;color:#2B5715}
.hfoot span{font-weight:600}.hfoot b{font-weight:800;font-size:13px}
.qrow{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:18px 2px 6px}
.qitem{display:flex;flex-direction:column;align-items:center;gap:6px;background:none;border:0;cursor:pointer;color:var(--ink)}
.qico{width:56px;height:56px;border-radius:50%;display:flex;align-items:center;justify-content:center;transition:transform .14s,box-shadow .2s}
.qitem:active .qico{transform:scale(.9)}
.qico svg{width:24px;height:24px;fill:currentColor}
.q1{background:#E3E2D7;color:#1D2718}
.q2{background:#365F1C;color:#fff;border-radius:20px}
.q2.act{background:#193808;box-shadow:0 0 0 3px var(--lime)}
.q3{background:#C4E7F7;color:#133242}
.q3.act{box-shadow:0 0 0 2.5px #365F1C}
.q4{background:#FAD0DC;color:#4B1626}
.q4.on2{background:#F5A3BC;color:#991B42}
.qitem span{font-size:12.5px;font-weight:600;color:#25351C}
.sec-hd{display:flex;align-items:center;justify-content:space-between;margin:16px 2px 10px;gap:6px}
.sec-hd h3{font-size:18px;font-weight:800;color:var(--ink)}
.sec-acts{display:flex;align-items:center;gap:4px}
.sec-hd button{background:none;border:0;font-size:12.5px;font-weight:700;color:var(--forest2);cursor:pointer;padding:3px 7px;border-radius:10px}
.sec-hd button.off-btn{background:#EAE9DF;color:var(--ink);font-size:11.5px;font-weight:800}
.sec-hd button:active{background:rgba(54,95,28,.12)}
.ly-card{background:var(--card);border-radius:24px;padding:14px 14px;border:1px solid #E1E0D4}
.ly-box{max-height:175px;overflow-y:auto;scroll-behavior:smooth;padding-right:4px}
.ly-box::-webkit-scrollbar{width:4px}
.ly-box::-webkit-scrollbar-thumb{background:#C8C9B8;border-radius:4px}
.ly-line{font-size:13.5px;line-height:1.45;font-weight:600;color:var(--sage);padding:5px 8px;border-radius:12px;transition:background .2s,color .2s,transform .2s;cursor:pointer}
.ly-line.plain{cursor:default;color:#2C3E22}
.ly-line.act{background:var(--lime);color:var(--ink);font-weight:800}
.ly-line.past{color:#8B9681}
.ly-empty{font-size:13px;color:var(--sage);text-align:center;padding:18px 8px;font-weight:600}
.ctrl-card{background:var(--card);border-radius:20px;padding:10px 14px;margin-top:10px;border:1px solid #E1E0D4;display:flex;flex-direction:column;gap:8px}
.vol{display:flex;align-items:center;gap:10px}
.vol .ib{width:28px;height:28px;border:0;background:transparent;color:var(--forest2);display:flex;align-items:center;justify-content:center;cursor:pointer}
.vol .ib svg{width:20px;height:20px;fill:currentColor}
.vol input{flex:1;-webkit-appearance:none;appearance:none;height:5px;border-radius:3px;outline:none;background:linear-gradient(90deg,var(--forest2) var(--p,100%),#D3D3C6 var(--p,100%))}
.vol input::-webkit-slider-thumb{-webkit-appearance:none;width:15px;height:15px;border-radius:50%;background:var(--forest);box-shadow:0 1px 4px rgba(0,0,0,.25)}
.mini-row{display:flex;align-items:center;justify-content:space-between;gap:6px}
.pill-sm{height:28px;border-radius:14px;border:0;background:#E0DFD4;color:var(--ink);font-size:11.5px;font-weight:800;padding:0 11px;cursor:pointer}
.pill-sm.act{background:var(--forest2);color:#fff}
.bnav{position:absolute;left:12px;right:12px;bottom:12px;height:60px;background:#FFFFFF;border-radius:24px;box-shadow:0 8px 24px rgba(23,51,9,.12);border:1px solid #EAE9DF;display:grid;grid-template-columns:repeat(5,1fr);align-items:center;padding:0 6px;z-index:5}
.nb{background:none;border:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;color:#4C5744;font-size:10.5px;font-weight:700;cursor:pointer;height:100%}
.nb svg{width:20px;height:20px;fill:currentColor}
.nb.act{color:var(--ink)}
.nb.act .npill{background:var(--lime);padding:3px 13px;border-radius:14px;display:flex;align-items:center;justify-content:center}
.npill{padding:3px 13px;border-radius:14px}
.nb-center{display:flex;align-items:center;justify-content:center}
.pp-btn{width:54px;height:54px;border-radius:18px;border:0;background:var(--forest2);color:#fff;display:flex;align-items:center;justify-content:center;transform:translateY(-11px);box-shadow:0 8px 18px rgba(54,95,28,.35);cursor:pointer;transition:transform .14s}
.pp-btn:active{transform:translateY(-11px) scale(.93)}.pp-btn:disabled{opacity:.55}
.pp-btn svg{width:26px;height:26px;fill:#fff}
.fxp{position:absolute;right:16px;top:62px;z-index:8;background:#FFFFFF;border:1px solid #DFDEC9;border-radius:18px;padding:10px;display:none;flex-direction:column;gap:6px;box-shadow:0 12px 28px rgba(23,51,9,.16)}
.fxp.show{display:flex}
.fxp button{height:32px;border-radius:14px;border:1px solid #E4E3D8;background:#F6F5EE;color:var(--ink);font-size:11.5px;font-weight:800;padding:0 14px;text-align:left;cursor:pointer}
.fxp button.act{background:var(--forest2);color:#fff;border-color:var(--forest2)}
.inf{position:absolute;left:0;right:0;bottom:0;z-index:9;background:#FAF9F2;border-top:1px solid #DFDEC9;border-radius:24px 24px 0 0;padding:18px 20px 20px;transform:translateY(105%);transition:transform .28s;box-shadow:0 -10px 26px rgba(23,51,9,.12)}
.inf.show{transform:translateY(0)}
.inf h4{font-size:12px;letter-spacing:1.8px;color:var(--forest2);margin-bottom:10px;font-weight:900}
.inf div{display:flex;justify-content:space-between;gap:14px;font-size:13px;padding:7px 0;border-bottom:1px solid #E8E7DC;color:var(--ink)}
.inf div span:first-child{color:var(--sage)}.inf div span:last-child{text-align:right;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:65%}
.inf button{margin-top:12px;width:100%;height:38px;border:0;border-radius:16px;background:var(--forest2);color:#fff;font-weight:800;cursor:pointer}
</style>
<div class="pl" id="pl">
${audioHtml}
<div class="top">
  <div class="brand"><svg viewBox="0 0 24 24"><path d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z"/></svg><span>${BRAND}</span></div>
  <div class="top-r">
    <button class="cbtn" id="rp" title="Ulangi"><svg viewBox="0 0 24 24"><path d="M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z"/></svg></button>
    <button class="cbtn" id="inbTop" title="Info"><svg viewBox="0 0 24 24"><path d="M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4zm0 10.99h7c-.53 4.12-3.28 7.79-7 8.94V12H5V6.3l7-3.11v8.8z"/></svg></button>
  </div>
</div>
<div class="fxp" id="fxp">
  <button id="f1">BASS BOOST</button>
  <button id="f2">SUARA JERNIH</button>
  <button id="f3">8D SPASIAL</button>
</div>
<div class="hero">
  <div class="hero-top">
    <div class="cw" id="cw">${coverHtml}</div>
    <div class="hinfo">
      <div class="hlab"><span id="st">Memuat audio...</span><span class="eq"><i></i><i></i><i></i></span></div>
      <div class="mq" id="mq"><div class="mi"><span id="mqs">${escHtml(track.title)}</span><span>${escHtml(track.title)}</span></div></div>
      <div class="har">${escHtml(track.artist)}</div>
    </div>
  </div>
  <div class="hmeta"><span id="ct">00:00</span><span id="td">${fmtTime(total)}</span></div>
  <div class="wv" id="wv"><div class="tip" id="tip">00:00</div><canvas id="cv"></canvas></div>
  <div class="hfoot"><span>OPUS ${String(bitrate).toUpperCase()} • HD</span><b id="stBadge">Siap diputar</b></div>
</div>
<div class="qrow">
  <button class="qitem" id="rw"><div class="qico q1"><svg viewBox="0 0 24 24"><path d="M12.5 8c-2.65 0-5.05.99-6.9 2.6L2 7v9h9l-3.62-3.62c1.39-1.2 3.16-1.88 5.12-1.88 3.54 0 6.55 2.31 7.6 5.5l2.37-.78C21.08 11.03 17.15 8 12.5 8z"/></svg></div><span>Mundur</span></button>
  <button class="qitem" id="fx"><div class="qico q2" id="fxBox"><svg viewBox="0 0 24 24"><path d="M3 17v2h6v-2H3zM3 5v2h10V5H3zm10 16v-2h8v-2h-8v-2h-2v6h2zM7 9v2H3v2h4v2h2V9H7zm14 4v-2H11v2h10zm-6-4h2V7h4V5h-4V3h-2v6z"/></svg></div><span>Efek</span></button>
  <button class="qitem" id="ff"><div class="qico q3"><svg viewBox="0 0 24 24"><path d="M11.5 8c2.65 0 5.05.99 6.9 2.6L22 7v9h-9l3.62-3.62c-1.39-1.2-3.16-1.88-5.12-1.88-3.54 0 6.55 2.31 7.6 5.5l2.37-.78C2.92 11.03 6.85 8 11.5 8z"/></svg></div><span>Maju</span></button>
  <button class="qitem" id="ht"><div class="qico q4" id="htBox"><svg viewBox="0 0 24 24"><path d="M12 20.8l-1.2-1.1C5.8 15.2 2.8 12.5 2.8 9c0-2.8 2.2-5 5-5 1.6 0 3.1.7 4.2 1.9C13.1 4.7 14.6 4 16.2 4c2.8 0 5 2.2 5 5 0 3.5-3 6.2-8 10.7L12 20.8z"/></svg></div><span>Suka</span></button>
</div>
<div class="sec-hd">
  <h3>Lirik Lagu</h3>
  <div class="sec-acts">
    ${lyrics?.mode === 'synced' ? '<button class="off-btn" id="lyMinus">-0.5s</button><button class="off-btn" id="lyPlus">+0.5s</button>' : ''}
    <button id="lySyncBtn">${lyricsBadgeText}</button>
  </div>
</div>
<div class="ly-card">
  <div class="ly-box" id="lyBox">${lyricsListHtml}</div>
</div>
<div class="ctrl-card">
  <div class="vol">
    <button class="ib" id="mu"><svg id="iv" viewBox="0 0 24 24"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4z"/></svg></button>
    <input id="vl" type="range" min="0" max="100" value="100">
  </div>
  <div class="mini-row">
    <button class="pill-sm" id="spd">Kecepatan 1x</button>
    <button class="pill-sm" id="tmr">Timer Tidur</button>
  </div>
</div>
<div class="bnav">
  <button class="nb act" id="navHome"><div class="npill"><svg viewBox="0 0 24 24"><path d="M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z"/></svg></div><span>Beranda</span></button>
  <button class="nb" id="navLyric"><div class="npill"><svg viewBox="0 0 24 24"><path d="M11.99 18.54l-7.37-5.73L3 14.07l9 7 9-7-1.63-1.27-7.38 5.74zM12 16l7.36-5.73L21 9l-9-7-9 7 1.63 1.27L12 16z"/></svg></div><span>Lirik</span></button>
  <div class="nb-center"><button class="pp-btn" id="pp" disabled><svg id="ip" viewBox="0 0 24 24"><path d="M8 5.14v14l11-7-11-7z"/></svg><svg id="ia" viewBox="0 0 24 24" style="display:none"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg></button></div>
  <button class="nb" id="navTmr"><div class="npill"><svg viewBox="0 0 24 24"><path d="M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zM12 20c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8zm.5-13H11v6l5.25 3.15.75-1.23-4.5-2.67z"/></svg></div><span>Timer</span></button>
  <button class="nb" id="inb"><div class="npill"><svg viewBox="0 0 24 24"><path d="M11 7h2v2h-2zm0 4h2v6h-2zm1-9a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16z"/></svg></div><span>Info</span></button>
</div>
<div class="inf" id="inf"><h4>INFO LAGU</h4>
  <div><span>Judul</span><span>${escHtml(track.title)}</span></div>
  <div><span>Artis</span><span>${escHtml(track.artist)}</span></div>
  <div><span>Durasi</span><span>${fmtTime(total)}</span></div>
  <div><span>Sumber</span><span>${escHtml(String(info.source || 'Spotify'))}</span></div>
  <div><span>Audio</span><span>Opus ${bitrate} mono 48 kHz</span></div>
  <div><span>Lirik</span><span>${lyricsBadgeText} (lrclib.net)</span></div>
  <button id="inx">TUTUP</button>
</div>
</div>
<script>
(function(){
var TOTAL=${total};
var LY_TIMES=${syncedTimesJson};
var $=function(i){return document.getElementById(i)};
var pl=$('pl'),elSrc=$('audio-src'),pp=$('pp'),st=$('st'),stBadge=$('stBadge'),cv=$('cv'),g=cv.getContext('2d');
var ctx=null,buf=null,src=null,nodes={},playing=false,baseOff=0,startedAt=0,rate=1,loop=false,dragging=false,dragT=0,vol=1,muted=false,sleepAt=0,sleepIdx=0,fx={bass:false,treb:false,s8d:false};
var dpr=Math.min(2,window.devicePixelRatio||1),autoScroll=true,lastLyIdx=-1,lyOff=0;
var lyBox=$('lyBox'),lyEls=lyBox?lyBox.querySelectorAll('.ly-line[data-t]'):[];
function fmt(s){s=Math.max(0,Math.floor(s));var m=Math.floor(s/60),r=s%60;return(m<10?'0':'')+m+':'+(r<10?'0':'')+r}
function dur(){return buf?buf.duration:TOTAL}
function pos(){if(!buf)return 0;if(!playing)return baseOff;var p=baseOff+(ctx.currentTime-startedAt)*rate;if(loop)p=p%buf.duration;return Math.min(p,buf.duration)}
function dataUriToBuf(uri){var b=atob(uri.split(',')[1]),n=b.length,u=new Uint8Array(n);for(var i=0;i<n;i++)u[i]=b.charCodeAt(i);return u.buffer}
function mkCtx(){if(ctx)return ctx;var C=window.AudioContext||window.webkitAudioContext;if(!C)return null;ctx=new C();
nodes.bass=ctx.createBiquadFilter();nodes.bass.type='lowshelf';nodes.bass.frequency.value=140;nodes.bass.gain.value=0;
nodes.treb=ctx.createBiquadFilter();nodes.treb.type='highshelf';nodes.treb.frequency.value=5500;nodes.treb.gain.value=0;
nodes.gain=ctx.createGain();nodes.gain.gain.value=vol;
nodes.pan=ctx.createStereoPanner?ctx.createStereoPanner():null;
nodes.bass.connect(nodes.treb);if(nodes.pan){nodes.treb.connect(nodes.pan);nodes.pan.connect(nodes.gain)}else nodes.treb.connect(nodes.gain);nodes.gain.connect(ctx.destination);return ctx}
function setUI(){
  pl.className='pl'+(playing?' on':'');
  $('ip').style.display=playing?'none':'block';
  $('ia').style.display=playing?'block':'none';
  st.textContent=!buf?'Memuat audio...':(playing?'Memutar sekarang':'Dijeda');
  stBadge.textContent=!buf?'Memproses...':(playing?'Sedang diputar':'Siap diputar');
}
function start(off){
  if(!ctx||!buf)return;
  if(ctx.state==='suspended'){try{ctx.resume()}catch(e){}}
  stop();src=ctx.createBufferSource();src.buffer=buf;src.playbackRate.value=rate;src.loop=loop;src.connect(nodes.bass);
  off=Math.max(0,Math.min(off,buf.duration-.05));
  src.onended=function(){if(src===this&&playing&&!loop&&pos()>=buf.duration-.3){playing=false;baseOff=0;setUI()}};
  src.start(0,off);baseOff=off;startedAt=ctx.currentTime;playing=true;setUI();
}
function stop(){if(src){try{src.onended=null;src.stop()}catch(e){}src=null}}
function pause(){if(!playing)return;baseOff=pos();stop();playing=false;setUI()}
function seek(t){t=Math.max(0,Math.min(dur()-.05,t));if(playing)start(t);else baseOff=t}
if(elSrc){
  var c0=mkCtx();
  if(c0){
    try{
      c0.decodeAudioData(dataUriToBuf(elSrc.src),function(b){
        buf=b;$('td').textContent=fmt(b.duration);pp.disabled=false;setUI();
      },function(){st.textContent='Audio gagal dimuat'});
    }catch(e){st.textContent='Audio gagal dimuat'}
  }
}else{st.textContent='Audio tidak tersedia'}
pp.onclick=function(){if(!buf)return;if(playing)pause();else{if(baseOff>=buf.duration-.3)baseOff=0;start(baseOff)}};
$('cw').onclick=function(){pp.onclick()};
$('rw').onclick=function(){seek(pos()-10)};
$('ff').onclick=function(){seek(pos()+10)};
var SP=[1,1.25,1.5,.75],si=0;
$('spd').onclick=function(){si=(si+1)%SP.length;rate=SP[si];this.textContent='Kecepatan '+(rate===1?'1':String(rate).replace(/^0/,''))+'x';this.className='pill-sm'+(rate!==1?' act':'');if(playing)start(pos())};
var ft=0;
function flash(m){stBadge.textContent=m;clearTimeout(ft);ft=setTimeout(setUI,1800)}
$('rp').onclick=function(){loop=!loop;this.classList.toggle('act',loop);if(src)src.loop=loop;flash(loop?'Ulangi: Aktif':'Ulangi: Mati')};
$('ht').onclick=function(){var on=$('htBox').classList.toggle('on2');flash(on?'Disukai ♥':'Batal suka')};
function applyVol(){
  var v=muted?0:vol;
  if(nodes.gain)nodes.gain.gain.value=v;
  var p=Math.round(v*100);
  $('vl').style.setProperty('--p',p+'%');
  $('iv').innerHTML=v===0?'<path d="M16.5 12A4.5 4.5 0 0 0 14 8v2.2l2.4 2.4c.1-.2.1-.4.1-.6zM19 12c0 .9-.2 1.8-.5 2.6l1.5 1.5A9 9 0 0 0 21 12c0-4.3-3-7.9-7-8.8v2.1c2.9.9 5 3.5 5 6.7zM4.3 3 3 4.3 7.7 9H3v6h4l5 5v-6.7l4.2 4.2c-.7.5-1.4.9-2.2 1.1v2.1a9 9 0 0 0 3.7-1.8l2 2 1.3-1.3L4.3 3zM12 4 9.9 6.1 12 8.2V4z"/>':'<path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4z"/>';
}
$('vl').oninput=function(){vol=this.value/100;muted=false;applyVol()};
$('mu').onclick=function(){muted=!muted;applyVol()};applyVol();
$('fx').onclick=function(){var p=$('fxp');var s=p.className.indexOf('show')>-1;p.className='fxp'+(s?'':' show');$('fxBox').className='qico q2'+(s?'':' act')};
function fxSet(){if(!ctx)return;nodes.bass.gain.value=fx.bass?9:0;nodes.treb.gain.value=fx.treb?6:0;if(nodes.pan&&!fx.s8d)nodes.pan.pan.value=0}
function tg(id,k){$(id).onclick=function(){fx[k]=!fx[k];this.className=fx[k]?'act':'';fxSet()}}
tg('f1','bass');tg('f2','treb');tg('f3','s8d');
var TM=[0,5,10,15,30],lastTl='';
function tmrLabel(){
  var t='Timer Tidur';
  if(sleepAt)t='Tidur '+fmt(Math.max(0,(sleepAt-Date.now())/1000));
  if(t!==lastTl){lastTl=t;$('tmr').textContent=t}
  $('tmr').className='pill-sm'+(sleepAt?' act':'');
}
function toggleTimer(){
  sleepIdx=(sleepIdx+1)%TM.length;
  sleepAt=TM[sleepIdx]?Date.now()+TM[sleepIdx]*60000:0;
  tmrLabel();
  flash(TM[sleepIdx]?('Tidur: '+TM[sleepIdx]+' mnt'):'Timer mati');
}
$('tmr').onclick=toggleTimer;
$('navTmr').onclick=toggleTimer;
$('inb').onclick=function(){$('inf').className='inf show'};
$('inbTop').onclick=function(){$('inf').className='inf show'};
$('inx').onclick=function(){$('inf').className='inf'};
$('navHome').onclick=function(){$('navHome').className='nb act';$('navLyric').className='nb';pl.scrollIntoView({behavior:'smooth',block:'start'})};
$('navLyric').onclick=function(){$('navLyric').className='nb act';$('navHome').className='nb';if(lyBox)lyBox.scrollIntoView({behavior:'smooth',block:'center'})};
$('lySyncBtn').onclick=function(){autoScroll=!autoScroll;flash(autoScroll?'Auto-scroll lirik: ON':'Auto-scroll lirik: OFF')};
if($('lyMinus'))$('lyMinus').onclick=function(){lyOff=+(lyOff-0.5).toFixed(1);lastLyIdx=-1;updateLyrics(pos());flash('Sync lirik: '+(lyOff>=0?'+':'')+lyOff+'s')};
if($('lyPlus'))$('lyPlus').onclick=function(){lyOff=+(lyOff+0.5).toFixed(1);lastLyIdx=-1;updateLyrics(pos());flash('Sync lirik: '+(lyOff>=0?'+':'')+lyOff+'s')};
for(var i=0;i<lyEls.length;i++){
  (function(el){
    el.onclick=function(){
      var t=parseFloat(el.getAttribute('data-t'));
      if(!isNaN(t)&&buf){var target=Math.max(0,t-lyOff);seek(target);if(!playing)start(target)}
    };
  })(lyEls[i]);
}
function updateLyrics(p){
  if(!LY_TIMES.length||!lyEls.length)return;
  var cur=p+lyOff;
  var idx=-1;
  for(var i=0;i<LY_TIMES.length;i++){
    if(cur+0.15>=LY_TIMES[i])idx=i;
    else break;
  }
  if(idx===lastLyIdx)return;
  lastLyIdx=idx;
  for(var j=0;j<lyEls.length;j++){
    var el=lyEls[j];
    if(j===idx){
      el.className='ly-line act';
      if(autoScroll&&lyBox){
        var target=el.offsetTop-lyBox.offsetTop-(lyBox.clientHeight/2)+(el.clientHeight/2);
        lyBox.scrollTop=Math.max(0,target);
      }
    }else if(j<idx){
      el.className='ly-line past';
    }else{
      el.className='ly-line';
    }
  }
}
function sizeCv(){var w=cv.clientWidth,h=cv.clientHeight;if(w&&cv.width!==w*dpr){cv.width=w*dpr;cv.height=h*dpr}}
var sv=0,phase=0;
function drawWave(isPlay){
  sizeCv();
  var w=cv.width,h=cv.height;
  if(!w||!h)return;
  g.clearRect(0,0,w,h);
  var cy=h/2,pad=6*dpr,usable=w-pad*2,px=pad+sv*usable;
  g.beginPath();
  g.strokeStyle='rgba(39,87,17,.28)';
  g.lineWidth=2.5*dpr;
  g.lineCap='round';
  g.moveTo(px,cy);
  g.lineTo(w-pad,cy);
  g.stroke();
  g.beginPath();
  g.strokeStyle='#23500E';
  g.lineWidth=3*dpr;
  g.lineCap='round';
  var amp=(isPlay?4.2:2.2)*dpr,freq=0.14/dpr;
  for(var x=pad;x<=px;x+=2*dpr){
    var y=cy+Math.sin((x-pad)*freq+phase)*amp;
    if(x===pad)g.moveTo(x,y);else g.lineTo(x,y);
  }
  g.stroke();
  g.beginPath();
  g.fillStyle='#173309';
  g.arc(px,cy,5.5*dpr,0,Math.PI*2);
  g.fill();
}
function tPos(e){var r=cv.getBoundingClientRect();return Math.max(0,Math.min(1,(e.clientX-r.left)/r.width))*dur()}
var wv=$('wv'),tip=$('tip');
wv.addEventListener('pointerdown',function(e){dragging=true;try{wv.setPointerCapture(e.pointerId)}catch(x){}dragT=tPos(e);tip.style.display='block'});
wv.addEventListener('pointermove',function(e){if(!dragging)return;dragT=tPos(e);tip.textContent=fmt(dragT);tip.style.left=(dragT/dur()*100)+'%'});
function endDrag(){if(!dragging)return;dragging=false;tip.style.display='none';seek(dragT)}
wv.addEventListener('pointerup',endDrag);wv.addEventListener('pointercancel',endDrag);
function chkMq(){var m=$('mq'),s=$('mqs');m.className='mq';if(s.offsetWidth-38>m.clientWidth+2){m.style.setProperty('--d',Math.max(7,s.offsetWidth/42)+'s');m.className='mq go'}}
setTimeout(chkMq,150);
var lt=performance.now(),svInit=true;
function smooth(){
  var now=performance.now(),dt=Math.min(.1,(now-lt)/1000);lt=now;
  var d=dur()||1,tg=Math.max(0,Math.min(1,(dragging?dragT:pos())/d));
  if(svInit){sv=tg;svInit=false;return}
  sv+=(tg-sv)*(1-Math.exp(-dt*(dragging?35:9)));
  if(Math.abs(tg-sv)<.0004)sv=tg;
  if(playing)phase-=dt*4.5;
}
function tick(){
  var p=pos();
  $('ct').textContent=fmt(dragging?dragT:p);
  smooth();
  updateLyrics(p);
  if(fx.s8d&&nodes.pan&&ctx)nodes.pan.pan.value=Math.sin(ctx.currentTime*.9)*.9;
  tmrLabel();
  if(sleepAt&&Date.now()>=sleepAt){
    sleepAt=0;sleepIdx=0;tmrLabel();flash('Timer tidur selesai');
    if(playing){if(nodes.gain)nodes.gain.gain.setTargetAtTime(0,ctx.currentTime,.4);setTimeout(function(){pause();applyVol()},1500)}
  }
  drawWave(playing);
  requestAnimationFrame(tick);
}
tick();setUI();
})();
<\/script>`;
}

async function processPlayHtml(
    sock: any,
    jid: string,
    m: any,
    trackData: TrackMeta,
    react: (emoji: string) => Promise<any>,
    apiKey = ''
): Promise<boolean> {
    try {
        await react('⏳');
        const durationSec = trackData.durationSec || 180;
        const artist = trackData.artistsText && trackData.artistsText !== '-' ? trackData.artistsText : 'Spotify';
        const title = trackData.title || 'Music';
        const cleanTitle = title.replace(/\(Official.*?\)|\[Official.*?\]|\(Lyric.*?\)|\[Lyric.*?\]/gi, '').trim();
        const cleanArtist = artist.trim();

        await react('⏬');
        const [rawAudio, thumb, lyrics] = await Promise.all([
            trackData._audioP || downloadSpotifyAudio(trackData.url, trackData, apiKey),
            trackData._thumbBuf !== undefined ? trackData._thumbBuf : fetchThumb(trackData.cover),
            fetchSongLyrics(cleanTitle, cleanArtist, durationSec)
        ]);

        let audioDataUri = '';
        let usedBitrate = OPUS_BITRATE;
        if (rawAudio && rawAudio.length > 0) {
            const dur = Math.min(270, durationSec || 180);
            const budgetBytes = Math.floor((MAX_AUDIO_B64 * 3) / 4) - 4000;
            let kbps = Math.max(8, Math.min(24, Math.floor(((budgetBytes * 8) / dur / 1000) * 0.97)));
            for (let attempt = 0; attempt < 6; attempt++) {
                const compressed = await compressOpusJernih(rawAudio, `${kbps}k`, durationSec);
                usedBitrate = `${kbps}k`;
                audioDataUri = `data:${OPUS_MIME};base64,${compressed.toString('base64')}`;
                if (audioDataUri.length <= MAX_AUDIO_B64) break;
                if (kbps <= 8) break;
                kbps = Math.max(
                    8,
                    Math.min(kbps - 1, Math.floor(kbps * Math.pow(MAX_AUDIO_B64 / audioDataUri.length, 0.35)))
                );
            }
            if (audioDataUri.length > MAX_AUDIO_B64) {
                throw new Error('Lagu terlalu panjang untuk dikirim sebagai player.');
            }
        }

        const accent = await accentFrom(thumb);
        const html = buildPlayerHtml(
            { title: cleanTitle, artist: cleanArtist },
            {
                thumb: toDataUri(thumb),
                audioDataUri,
                totalSec: durationSec,
                accent,
                info: { source: 'Spotify' },
                bitrate: usedBitrate,
                lyrics
            }
        );

        await react('▶️');
        await sendRichHtml(sock, jid, m, html);
        await react('✅');
        return true;
    } catch (e: any) {
        console.error('[splay]', e?.message || e);
        await react('❌');
        try {
            await sock.sendMessage(
                jid,
                { text: `❌ Gagal memproses lagu Spotify.\n\n${e?.message || e}\n\n✨ ${CREDIT_NOTE}` },
                { quoted: m }
            );
        } catch {}
        return false;
    }
}

const splayPlugin = {
    name: 'splay',
    category: 'downloader',
    menuCommands: ['splay'],
    commands: ['splay', 'splayer', 'spotifyplayer', 'spotifyplay'],

    async execute(ctx: PluginContext): Promise<boolean> {
        const { Dinz, m, text, args, Reply, usedPrefix = '.', isCreator, checkLimit, addLimit } = ctx;
        const jid = m.chat;
        const cmd = 'splay';
        const query = String(text || (Array.isArray(args) ? args.join(' ') : '')).trim();

        const react = async (emoji: string) => {
            try {
                return await Dinz.sendMessage(jid, { react: { text: emoji, key: m.key } });
            } catch {}
        };

        if (typeof checkLimit === 'function' && checkLimit(m.sender, isCreator)) {
            await Reply((global as any).mess?.limit || '❌ Limit harian kamu sudah habis.');
            return true;
        }

        try {
            if (!query) {
                await react('❌');
                await Reply(
                    `🎵 *SPLAY SPOTIFY PLAYER*\n\n` +
                    `• Cara pakai: \`${usedPrefix}${cmd} <judul lagu / link Spotify>\`\n` +
                    `• Contoh: \`${usedPrefix}${cmd} asmalibrasi\`\n` +
                    `• Sumber: ${SOURCE_URL}\n\n` +
                    `✨ ${CREDIT_NOTE}`
                );
                return true;
            }

            await react('⏳');
            let track: TrackMeta | null = null;
            if (extractSpotifyTrackId(query)) {
                track = await fetchSpotifyTrackMeta(query);
            } else {
                const tracks = await searchSpotifyTracks(query, 6);
                if (!tracks.length) throw new Error('Lagu tidak ditemukan di Spotify.');
                track = tracks[0];
                if (!track.durationSec || !track.cover) {
                    try {
                        const detail = await fetchSpotifyTrackMeta(track.url);
                        track = {
                            ...track,
                            title: track.title || detail.title,
                            artistsText: track.artistsText !== '-' ? track.artistsText : detail.artistsText,
                            durationSec: track.durationSec || detail.durationSec,
                            durationText: track.durationText !== '-' ? track.durationText : detail.durationText,
                            cover: track.cover || detail.cover
                        };
                    } catch {}
                }
            }

            const apiKey = String((global as any).apiovalKey || '').trim();
            track._audioP = downloadSpotifyAudio(track.url, track, apiKey);
            track._audioP.catch(() => {});
            track._thumbBuf = fetchThumb(track.cover);

            const shortTitle = String(track.title || '').replace(/\s+/g, ' ').trim().slice(0, 70);
            const activeTrack = track;
            (async () => {
                try {
                    let thumbnail = (await activeTrack._thumbBuf) || null;
                    if (sharpMod && thumbnail && thumbnail.length > 30000) {
                        try {
                            thumbnail = await sharpMod(thumbnail)
                                .resize(260, 260, { fit: 'cover' })
                                .jpeg({ quality: 60 })
                                .toBuffer();
                        } catch {}
                    }
                    await Dinz.sendMessage(
                        jid,
                        {
                            location: {
                                degreesLatitude: 0,
                                degreesLongitude: 0,
                                name: shortTitle,
                                address: `${activeTrack.artistsText || 'Spotify'} • ${activeTrack.durationText || '-'} • Spotify`,
                                ...(thumbnail ? { jpegThumbnail: thumbnail } : {})
                            }
                        },
                        { quoted: m }
                    );
                } catch {}
            })();

            const ok = await processPlayHtml(Dinz, jid, m, track, react, apiKey);
            if (ok && typeof addLimit === 'function') addLimit(m.sender, isCreator);
            return true;
        } catch (err: any) {
            console.error('[splay]', err);
            await react('❌');
            await Reply(`❌ *Error System:* ${err?.message || err}\n\n✨ ${CREDIT_NOTE}`);
            return true;
        }
    }
};

export default splayPlugin;
