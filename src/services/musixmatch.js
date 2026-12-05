const fs = require('fs');
const path = require('path');

const BASE = 'https://apic-appmobile.musixmatch.com/ws/1.1';
const APP_ID = 'android-player-v1.0';
const UA = 'Musixmatch/8.5.0 (Android 13; Pixel 7)';
const TOKEN_CACHE_PATH = path.join(process.cwd(), 'data', 'musixmatch-token.json');

let token = null;

function loadCachedToken() {
    if (token) return token;
    try {
        if (fs.existsSync(TOKEN_CACHE_PATH)) {
            const parsed = JSON.parse(fs.readFileSync(TOKEN_CACHE_PATH, 'utf8'));
            if (parsed?.token && Date.now() - Number(parsed.ts || 0) < 12 * 60 * 60 * 1000) {
                token = parsed.token;
                return token;
            }
        }
    } catch (_) {}
    return null;
}

function saveCachedToken(val) {
    token = val;
    try {
        fs.mkdirSync(path.dirname(TOKEN_CACHE_PATH), { recursive: true });
        fs.writeFileSync(TOKEN_CACHE_PATH, JSON.stringify({ token: val, ts: Date.now() }), 'utf8');
    } catch (_) {}
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getToken(attempts = 3) {
    let hint = '';
    for (let i = 0; i < attempts; i++) {
        if (i) await sleep(6000);
        const qs = new URLSearchParams({ app_id: APP_ID, format: 'json' });
        const headers = { 'user-agent': UA, 'x-requested-with': 'com.musixmatch.android.lyrify' };
        const res = await fetch(`${BASE}/token.get?${qs}`, { headers });
        const json = await res.json();
        const value = json?.message?.body?.user_token;
        if (value && !/^0+$/.test(value)) {
            saveCachedToken(value);
            return value;
        }
        hint = json?.message?.header?.hint || `status ${json?.message?.header?.status_code}`;
    }
    throw new Error(`musixmatch: token unavailable (${hint})`);
}

async function request(endpoint, params = {}, retry = true) {
    if (!token) loadCachedToken();
    if (!token) token = await getToken();
    const qs = new URLSearchParams({ app_id: APP_ID, usertoken: token, format: 'json', ...params });
    const res = await fetch(`${BASE}/${endpoint}?${qs}`, { headers: { 'user-agent': UA } });
    const json = await res.json();
    const header = json?.message?.header || {};
    if (retry && (header.status_code === 401 || header.status_code === 403)) {
        token = null;
        token = await getToken();
        return request(endpoint, params, false);
    }
    if (header.status_code !== 200) {
        throw new Error(`musixmatch: ${endpoint} ${header.status_code} ${header.hint || ''}`.trim());
    }
    return json.message.body;
}

const NORM = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const NOISE = /(^|\s|\()(cover|tribute|karaoke|remix|acoustic|piano|instrumental|reprise|sampler|edit)(\s|\)|$)|(^|-|\()\s*(live|demo)\b/i;

function shape(t) {
    return {
        id: t.track_id,
        title: t.track_name,
        artist: t.artist_name,
        album: t.album_name,
        cover: t.album_coverart_500x500 || t.album_coverart_350x350 || t.album_coverart_100x100 || null,
        rating: t.track_rating,
        favourites: t.num_favourite || 0,
        released: t.first_release_date || null,
        hasLyrics: Boolean(t.has_lyrics),
        hasSynced: Boolean(t.has_subtitles),
        instrumental: Boolean(t.instrumental),
        language: t.lyrics_language || null,
        spotifyId: t.track_spotify_id || null,
        shareUrl: t.track_share_url || null
    };
}

async function searchTracks({ q, track, artist, album, lyrics, limit = 10, sort = 'desc', preferOriginal = false } = {}) {
    if (!q && !track && !artist && !album && !lyrics) {
        throw new Error('musixmatch: need q, track, artist, album, or lyrics');
    }
    const body = await request('track.search', {
        ...(track || q ? { q_track: track || q } : {}),
        ...(artist ? { q_artist: artist } : {}),
        ...(album ? { q_album: album } : {}),
        ...(lyrics ? { q_lyrics: lyrics } : {}),
        page: 1,
        page_size: Math.max(limit, 10),
        f_has_lyrics: 1,
        s_track_rating: sort,
        quorum_factor: 1
    });
    const list = (body.track_list || []).map((x) => shape(x.track));
    const out = list.filter((x) => !NOISE.test(x.title));
    const ranked = out.length ? out : list;
    ranked.sort((a, b) => b.rating - a.rating || b.favourites - a.favourites || String(a.released).localeCompare(String(b.released)));
    if (!preferOriginal || (!track && !q)) return ranked.slice(0, limit);
    const want = NORM(track || q);
    const base = ` ${want} `;
    const og = ranked
        .filter((x) => x.title && ` ${NORM(x.title)} `.startsWith(base))
        .sort((a, b) => String(a.released).localeCompare(String(b.released)) || Number(b.hasSynced) - Number(a.hasSynced));
    return (og.length ? og : ranked).slice(0, limit);
}

function parseSyncedLines(raw) {
    try {
        return JSON.parse(raw).map((x) => ({ time: x.time.total, text: x.text }));
    } catch (_) {
        return [];
    }
}

const stamp = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}.${String(Math.round((s % 1) * 100)).padStart(2, '0')}`;
const toLrc = (list) => list.filter((l) => l.text && l.text.trim()).map((l) => `[${stamp(l.time)}]${l.text}`).join('\n');

async function getLyrics({ trackId, track, artist, q, preferOriginal = false, language, richsync = false } = {}) {
    let meta = null;
    if (!trackId) {
        const hits = await searchTracks({ track: track || q, artist, limit: 5, preferOriginal });
        if (!hits.length) throw new Error('Lagu tidak ditemukan di Musixmatch.');
        meta = hits[0];
        trackId = meta.id;
    }

    const body = await request('macro.subtitles.get', {
        track_id: trackId,
        format: 'json',
        namespace: 'lyrics_richsynched',
        subtitle_format: 'mxm',
        ...(language ? { selected_language: language } : {})
    });

    const calls = body?.macro_calls || {};
    const trackRaw = calls['matcher.track.get']?.message?.body?.track;
    if (trackRaw) meta = shape(trackRaw);

    const lyricsObj = calls['track.lyrics.get']?.message?.body?.lyrics || {};
    const subList = calls['track.subtitles.get']?.message?.body?.subtitle_list || [];
    const subObj = subList[0]?.subtitle || {};
    const richObj = richsync ? (calls['track.richsync.get']?.message?.body?.richsync || null) : null;

    const synced = subObj.subtitle_body ? parseSyncedLines(subObj.subtitle_body) : [];
    const lrc = synced.length ? toLrc(synced) : '';
    const plain = String(lyricsObj.lyrics_body || '').replace(/\*{7}[\s\S]*$/m, '').trim() || synced.map((x) => x.text).join('\n').trim();

    return {
        ...(meta || { id: trackId }),
        language: subObj.subtitle_language || lyricsObj.lyrics_language || meta?.language || null,
        lyricId: lyricsObj.lyrics_id || null,
        lyrics: plain,
        synced,
        lrc,
        richsync: richObj?.richsync_body || null,
        copyright: lyricsObj.lyrics_copyright || null
    };
}

module.exports = {
    request,
    searchTracks,
    getLyrics
};
