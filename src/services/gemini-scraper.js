/**
 * Gemini Direct Scraper Service (CommonJS)
 * - Mode Akun (default dari data/geminicook.txt, bisa diganti via .autoai setcookie)
 * - Fallback otomatis ke Mode Guest jika cookie/token akun habis atau error
 * - Mendukung upload media (image, audio, video, pdf, dokumen) via content-push.googleapis.com
 * - Session memory persisten untuk mode Akun & Guest (Guest pakai turnIndex: 0 agar tidak hang & tetap ingat konteks!)
 */

const https = require('node:https');
const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';
const DEFAULT_COOKIE_PATH = path.join(process.cwd(), 'data', 'geminicook.txt');
const GUEST_COOKIE_PATH = path.join(process.cwd(), 'data', 'gemini-guest-cookie.txt');

const MIME_MAP = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
    gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml', tiff: 'image/tiff',
    mp3: 'audio/mp3', wav: 'audio/wav', m4a: 'audio/m4a', aac: 'audio/aac',
    flac: 'audio/flac', ogg: 'audio/ogg', opus: 'audio/opus',
    mp4: 'video/mp4', webm: 'video/webm', mkv: 'video/x-matroska', mov: 'video/quicktime', avi: 'video/x-msvideo',
    pdf: 'application/pdf', txt: 'text/plain', csv: 'text/csv', json: 'application/json',
    md: 'text/markdown', html: 'text/html', xml: 'application/xml',
    doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    py: 'text/x-python', js: 'application/javascript', mjs: 'application/javascript', ts: 'text/plain', sh: 'text/plain'
};

function parseCookies(input) {
    if (!input) return '';
    const str = String(input).trim();
    if (!str) return '';
    if (!str.includes('\t') && !str.includes('\n') && str.includes('=')) {
        return str;
    }
    const cookies = [];
    for (const rawLine of str.split('\n')) {
        const line = rawLine.trim();
        if (!line || (line.startsWith('#') && !line.startsWith('#HttpOnly_'))) continue;
        const cleanLine = line.startsWith('#HttpOnly_') ? line.slice(10) : line;
        const parts = cleanLine.split(/\s+/);
        if (parts.length >= 7) {
            cookies.push(`${parts[5]}=${parts.slice(6).join(' ')}`);
        }
    }
    return cookies.join('; ');
}

async function loadAccountCookies(customPath = DEFAULT_COOKIE_PATH) {
    const candidates = [
        customPath,
        path.join(process.cwd(), 'Geminicook.txt'),
        path.join(process.cwd(), 'data', 'geminicook.txt')
    ];
    for (const p of candidates) {
        try {
            if (p && fs.existsSync(p)) {
                const raw = await fsp.readFile(p, 'utf8');
                const parsed = parseCookies(raw);
                if (parsed) return parsed;
            }
        } catch (_) {}
    }
    if (global.geminiCookie) return parseCookies(global.geminiCookie);
    return '';
}

async function saveAccountCookies(rawCookieText) {
    const clean = String(rawCookieText || '').trim();
    const parsed = parseCookies(clean);
    if (!parsed) throw new Error('Format cookie tidak valid (harus format Netscape Cookie atau Header Cookie).');
    await fsp.mkdir(path.dirname(DEFAULT_COOKIE_PATH), { recursive: true });
    await fsp.writeFile(DEFAULT_COOKIE_PATH, clean, { encoding: 'utf8', mode: 0o600 });
    tokenCache.delete('account');
    return parsed;
}

async function getGuestCookies(forceNew = false) {
    if (!forceNew) {
        try {
            if (fs.existsSync(GUEST_COOKIE_PATH)) {
                const c = (await fsp.readFile(GUEST_COOKIE_PATH, 'utf8')).trim();
                if (c) return c;
            }
        } catch (_) {}
    }
    const jar = new Map();
    let url = 'https://gemini.google.com/app';
    for (let i = 0; i < 5; i++) {
        const res = await fetch(url, {
            headers: {
                'User-Agent': USER_AGENT,
                Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
            },
            redirect: 'manual'
        });
        const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
        for (const sc of setCookies) {
            const [kv] = sc.split(';');
            const idx = kv.indexOf('=');
            if (idx > 0) jar.set(kv.slice(0, idx).trim(), kv.slice(idx + 1).trim());
        }
        const loc = res.headers.get('location');
        if (!loc) break;
        url = new URL(loc, url).toString();
    }
    if (!jar.size) jar.set('NID', 'guest');
    const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    try {
        await fsp.mkdir(path.dirname(GUEST_COOKIE_PATH), { recursive: true });
        await fsp.writeFile(GUEST_COOKIE_PATH, cookie, { encoding: 'utf8', mode: 0o600 });
    } catch (_) {}
    return cookie;
}

function fetchAppHtml(cookie) {
    return new Promise((resolve, reject) => {
        const req = https.request('https://gemini.google.com/app', {
            headers: {
                'User-Agent': USER_AGENT,
                'Cookie': cookie
            },
            maxHeaderSize: 65536,
            timeout: 20000
        }, (res) => {
            let data = '';
            res.on('data', (chunk) => { data += chunk; });
            res.on('end', () => resolve(data));
        });
        req.on('timeout', () => req.destroy(new Error('Timeout mengambil halaman Gemini')));
        req.on('error', reject);
        req.end();
    });
}

const tokenCache = new Map();
const TOKEN_TTL_MS = 15 * 60 * 1000;

async function getSessionTokens(cookieHeader, cacheKey = '') {
    if (!cookieHeader) throw new Error('Cookie Gemini kosong.');
    if (cacheKey) {
        const cached = tokenCache.get(cacheKey);
        if (cached && cached.cookies === cookieHeader && Date.now() - cached.ts < TOKEN_TTL_MS) {
            return cached;
        }
    }
    const html = await fetchAppHtml(cookieHeader);
    const matchWiz = html.match(/window\.WIZ_global_data\s*=\s*(\{[\s\S]*?\});/);
    if (!matchWiz) {
        throw new Error('Gagal ekstrak WIZ_global_data (cookie mungkin expired).');
    }
    const wiz = JSON.parse(matchWiz[1]);
    let atToken = wiz.SNlM0e || wiz.thykhd;
    if (!atToken) {
        for (const val of Object.values(wiz)) {
            if (typeof val === 'string' && val.startsWith('AFWLbD')) {
                atToken = val;
                break;
            }
        }
    }
    if (!atToken) {
        throw new Error('Gagal mendapatkan access token Gemini (sesi belum terautentikasi / expired).');
    }
    const session = {
        at: atToken,
        bl: wiz.cfb2h,
        fsid: wiz.FdrFJe,
        cookies: cookieHeader,
        ts: Date.now()
    };
    if (cacheKey) tokenCache.set(cacheKey, session);
    return session;
}

function parseFrames(text) {
    const results = [];
    for (const line of String(text || '').split('\n')) {
        if (line.startsWith('[["wrb.fr"')) {
            try {
                const parsed = JSON.parse(line);
                for (const item of parsed) {
                    if (item[0] === 'wrb.fr' && item[2]) {
                        results.push({ rpcid: item[1], data: JSON.parse(item[2]) });
                    }
                }
            } catch (_) {}
        }
    }
    return results;
}

async function uploadMedia(input, options = {}) {
    let buffer;
    let filename = options.filename || 'upload.bin';
    let mimeType = options.mimeType;

    if (Buffer.isBuffer(input) || input instanceof Uint8Array) {
        buffer = Buffer.from(input);
    } else if (typeof input === 'string') {
        if (/^https?:\/\//i.test(input)) {
            const res = await fetch(input, { headers: { 'User-Agent': USER_AGENT } });
            if (!res.ok) throw new Error(`Gagal mengunduh media dari URL (${res.status})`);
            buffer = Buffer.from(await res.arrayBuffer());
            if (!options.filename) filename = new URL(input).pathname.split('/').pop() || 'upload.bin';
            if (!mimeType && res.headers.get('content-type')) mimeType = res.headers.get('content-type').split(';')[0];
        } else {
            buffer = await fsp.readFile(input);
            if (!options.filename) filename = path.basename(input);
        }
    } else {
        throw new Error('Format media tidak didukung');
    }

    if (!mimeType) {
        const ext = path.extname(filename).toLowerCase().replace('.', '');
        mimeType = MIME_MAP[ext] || 'application/octet-stream';
    }

    const form = new FormData();
    const blob = new Blob([buffer], { type: mimeType });
    form.append('file', blob, filename);

    const res = await fetch('https://content-push.googleapis.com/upload', {
        method: 'POST',
        headers: {
            'X-Tenant-Id': 'bard-storage',
            'Push-ID': 'feeds/mcudyrk2a4khkz',
            'Origin': 'https://gemini.google.com',
            'Referer': 'https://gemini.google.com/'
        },
        body: form
    });

    if (!res.ok) {
        throw new Error(`Upload media ke Gemini gagal (${res.status})`);
    }

    const uploadId = (await res.text()).trim();
    return { uploadId, filename, mimeType };
}

async function askGeminiRaw(prompt, options = {}) {
    if (!prompt || typeof prompt !== 'string') {
        throw new Error('Prompt string diperlukan');
    }
    const isGuest = Boolean(options.isGuest);
    const cacheKey = isGuest ? 'guest' : 'account';
    const cookieHeader = options.cookies
        ? parseCookies(options.cookies)
        : (isGuest ? await getGuestCookies() : await loadAccountCookies());

    if (!cookieHeader) {
        throw new Error(isGuest ? 'Cookie guest gagal dimuat' : 'Cookie akun Gemini belum diatur');
    }

    let session;
    try {
        session = await getSessionTokens(cookieHeader, cacheKey);
    } catch (e) {
        tokenCache.delete(cacheKey);
        if (isGuest) {
            const freshGuest = await getGuestCookies(true);
            session = await getSessionTokens(freshGuest, 'guest');
        } else {
            throw e;
        }
    }

    const reqId = String(Math.floor(Math.random() * 900000) + 100000);
    const uuidVal = crypto.randomUUID().toUpperCase();
    const lang = options.language || 'id';

    let fileData = null;
    const rawFiles = options.files || (options.file ? [options.file] : null);
    if (Array.isArray(rawFiles) && rawFiles.length > 0) {
        const uploadedList = [];
        for (const f of rawFiles) {
            if (f && typeof f === 'object' && f.uploadId) {
                uploadedList.push(f);
            } else if (f && typeof f === 'object' && Buffer.isBuffer(f.buffer)) {
                const up = await uploadMedia(f.buffer, { filename: f.filename, mimeType: f.mimeType });
                uploadedList.push(up);
            } else if (f) {
                const up = await uploadMedia(f);
                uploadedList.push(up);
            }
        }
        if (uploadedList.length) {
            fileData = uploadedList.map((item) => [[item.uploadId], item.filename]);
        }
    }

    const innerReq = new Array(69).fill(null);
    innerReq[0] = [prompt, 0, null, fileData, null, null, 0];
    innerReq[1] = [lang];
    innerReq[2] = options.conversationId
        ? [options.conversationId, options.responseId || '', options.candidateId || '']
        : ['', '', ''];
    innerReq[4] = crypto.randomBytes(16).toString('hex');
    innerReq[6] = [1];
    innerReq[7] = 1;
    innerReq[10] = 1;
    innerReq[11] = 0;
    // Mode guest wajib turnIndex 0 agar tidak hang namun tetap mengingat conversationId/responseId/candidateId
    innerReq[17] = [[isGuest ? 0 : (options.turnIndex || 0)]];
    innerReq[18] = 0;
    innerReq[27] = 1;
    innerReq[30] = [4];
    innerReq[41] = [1];
    innerReq[53] = 0;
    innerReq[55] = [[1]];
    innerReq[59] = uuidVal;
    innerReq[61] = [];
    innerReq[68] = 2;

    const fReq = JSON.stringify([null, JSON.stringify(innerReq)]);
    const params = new URLSearchParams({
        bl: session.bl,
        'f.sid': session.fsid,
        hl: lang,
        _reqid: reqId,
        rt: 'c'
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Number(options.timeoutMs || 55000));
    let res;
    try {
        res = await fetch(`https://gemini.google.com/_/BardChatUi/data/assistant.lamda.BardFrontendService/StreamGenerate?${params.toString()}`, {
            method: 'POST',
            headers: {
                'User-Agent': USER_AGENT,
                'Cookie': session.cookies,
                'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
                'Origin': 'https://gemini.google.com',
                'Referer': 'https://gemini.google.com/app',
                'x-goog-ext-525005358-jspb': `["${uuidVal}",1]`
            },
            body: new URLSearchParams({
                at: session.at,
                'f.req': fReq
            }),
            signal: controller.signal
        });
    } finally {
        clearTimeout(timer);
    }

    if (!res.ok) {
        tokenCache.delete(cacheKey);
        throw new Error(`Gemini HTTP ${res.status}`);
    }

    const text = await res.text();
    const frames = parseFrames(text);

    let finalReply = '';
    let conversationId = null;
    let responseId = null;
    let candidateId = null;

    for (const f of frames) {
        const data = f.data;
        if (Array.isArray(data)) {
            if (data[1] && Array.isArray(data[1])) {
                conversationId = data[1][0] || conversationId;
                responseId = data[1][1] || responseId;
            }
            if (data[4] && Array.isArray(data[4]) && data[4][0]) {
                candidateId = data[4][0][0] || candidateId;
                const candidateText = data[4][0][1]?.[0];
                if (candidateText) finalReply = candidateText;
            }
        }
    }

    if (!finalReply || !finalReply.trim()) {
        tokenCache.delete(cacheKey);
        throw new Error('Gemini mengembalikan jawaban kosong (mungkin limit token / cookie expired).');
    }

    return {
        mode: isGuest ? 'guest' : 'account',
        text: finalReply.trim(),
        conversationId,
        responseId,
        candidateId
    };
}

module.exports = {
    DEFAULT_COOKIE_PATH,
    GUEST_COOKIE_PATH,
    parseCookies,
    loadAccountCookies,
    saveAccountCookies,
    getGuestCookies,
    getSessionTokens,
    uploadMedia,
    askGeminiRaw
};
