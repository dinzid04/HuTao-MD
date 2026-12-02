const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');
const axios = require('axios');

const ROOT_DIR = process.cwd();
const BIN_NAME = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
const BIN_PATH = path.join(ROOT_DIR, 'bin', BIN_NAME);
const COOKIES_PATH = path.join(ROOT_DIR, 'data', 'cookies.txt');
const TMP_DIR = path.join(ROOT_DIR, 'tmp', 'ytdlp');

const RELEASE_BASE = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

let installingPromise = null;
let cachedVersion = '';

function ensureDirs() {
    for (const dir of [path.dirname(BIN_PATH), path.dirname(COOKIES_PATH), TMP_DIR]) {
        try {
            if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        } catch (_) {}
    }
}

function getFfmpegPath() {
    if (process.env.FFMPEG_PATH && fs.existsSync(process.env.FFMPEG_PATH)) {
        return process.env.FFMPEG_PATH;
    }
    try {
        const ff = require('@ffmpeg-installer/ffmpeg');
        if (ff && ff.path && fs.existsSync(ff.path)) {
            try { fs.chmodSync(ff.path, 0o755); } catch (_) {}
            return ff.path;
        }
    } catch (_) {}
    return '';
}

function getAssetCandidates() {
    const plat = process.platform;
    const arch = process.arch;
    if (plat === 'win32') {
        return arch === 'arm64' ? ['yt-dlp_arm64.exe', 'yt-dlp.exe'] : ['yt-dlp.exe'];
    }
    if (plat === 'darwin') {
        return ['yt-dlp_macos'];
    }
    if (arch === 'arm64') {
        return ['yt-dlp_linux_aarch64', 'yt-dlp_musllinux_aarch64'];
    }
    return ['yt-dlp_linux', 'yt-dlp_musllinux'];
}

function probeBinaryVersion(binPath) {
    try {
        const out = execFileSync(binPath, ['--version'], {
            encoding: 'utf8',
            timeout: 12000,
            stdio: ['ignore', 'pipe', 'pipe']
        });
        return String(out || '').trim().split(/\r?\n/)[0] || '';
    } catch (_) {
        return '';
    }
}

function isBinaryReady() {
    try {
        if (fs.existsSync(BIN_PATH) && fs.statSync(BIN_PATH).size > 500 * 1024) {
            return true;
        }
    } catch (_) {}
    return false;
}

async function downloadReleaseAsset(assetName, targetPath) {
    const url = `${RELEASE_BASE}/${assetName}`;
    const tmpTarget = `${targetPath}.dl_${Date.now()}`;
    try {
        const res = await axios({
            method: 'GET',
            url,
            responseType: 'stream',
            timeout: 120000,
            maxRedirects: 8,
            headers: { 'User-Agent': UA }
        });
        if (res.status >= 400) {
            throw new Error(`HTTP ${res.status}`);
        }
        await new Promise((resolve, reject) => {
            const writer = fs.createWriteStream(tmpTarget);
            res.data.on('error', reject);
            writer.on('error', reject);
            writer.on('finish', resolve);
            res.data.pipe(writer);
        });
        const stat = fs.statSync(tmpTarget);
        if (stat.size < 500 * 1024) {
            throw new Error(`File binary terlalu kecil (${stat.size} bytes)`);
        }
        fs.chmodSync(tmpTarget, 0o755);
        const ver = probeBinaryVersion(tmpTarget);
        if (!ver) {
            throw new Error(`Binary ${assetName} tidak kompatibel dengan lingkungan server ini`);
        }
        try { if (fs.existsSync(targetPath)) fs.unlinkSync(targetPath); } catch (_) {}
        fs.renameSync(tmpTarget, targetPath);
        cachedVersion = ver;
        return ver;
    } catch (err) {
        try { if (fs.existsSync(tmpTarget)) fs.unlinkSync(tmpTarget); } catch (_) {}
        throw err;
    }
}

async function ensureBinary(forceUpdate = false) {
    ensureDirs();

    if (!forceUpdate && isBinaryReady()) {
        try { fs.chmodSync(BIN_PATH, 0o755); } catch (_) {}
        if (!cachedVersion) {
            cachedVersion = probeBinaryVersion(BIN_PATH);
        }
        if (cachedVersion) {
            return { binPath: BIN_PATH, version: cachedVersion, downloaded: false };
        }
    }

    if (!forceUpdate) {
        const sysVer = probeBinaryVersion('yt-dlp');
        if (sysVer) {
            cachedVersion = sysVer;
            return { binPath: 'yt-dlp', version: sysVer, downloaded: false };
        }
    }

    if (installingPromise) return installingPromise;

    installingPromise = (async () => {
        try {
            const candidates = getAssetCandidates();
            const errors = [];
            for (const asset of candidates) {
                try {
                    const ver = await downloadReleaseAsset(asset, BIN_PATH);
                    return { binPath: BIN_PATH, version: ver, downloaded: true, asset };
                } catch (e) {
                    errors.push(`${asset}: ${e.message}`);
                }
            }
            throw new Error(`Gagal memasang binary yt-dlp (${errors.join(' | ')})`);
        } finally {
            installingPromise = null;
        }
    })();

    return installingPromise;
}

function getCookiesStatus() {
    try {
        if (!fs.existsSync(COOKIES_PATH)) return { exists: false, size: 0, lines: 0 };
        const stat = fs.statSync(COOKIES_PATH);
        const raw = fs.readFileSync(COOKIES_PATH, 'utf8');
        const validLines = raw.split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith('#')).length;
        return { exists: validLines > 0, size: stat.size, lines: validLines, path: COOKIES_PATH };
    } catch (_) {
        return { exists: false, size: 0, lines: 0 };
    }
}

function saveCookies(content) {
    ensureDirs();
    const raw = String(content || '').trim();
    if (!raw || raw.length < 20) {
        throw new Error('Isi cookies.txt terlalu pendek / kosong.');
    }
    const header = raw.startsWith('# Netscape') ? '' : '# Netscape HTTP Cookie File\n';
    fs.writeFileSync(COOKIES_PATH, header + raw + '\n', 'utf8');
    return getCookiesStatus();
}

function clearCookies() {
    try {
        if (fs.existsSync(COOKIES_PATH)) fs.unlinkSync(COOKIES_PATH);
    } catch (_) {}
    return { cleared: true };
}

function getFreeDiskMB() {
    try {
        if (typeof fs.statfsSync === 'function') {
            const st = fs.statfsSync(ROOT_DIR);
            return Math.floor((Number(st.bavail) * Number(st.bsize)) / (1024 * 1024));
        }
    } catch (_) {}
    return null;
}

function formatSecToHms(sec) {
    const s = Math.max(1, Math.floor(Number(sec) || 0));
    const hh = String(Math.floor(s / 3600)).padStart(2, '0');
    const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
}

function formatDurationHuman(sec) {
    const n = Math.floor(Number(sec) || 0);
    if (n <= 0) return '-';
    const h = Math.floor(n / 3600);
    const m = Math.floor((n % 3600) / 60);
    const s = n % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    return `${m}:${String(s).padStart(2, '0')}`;
}

function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n <= 0) return '-';
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
    return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function isUrl(input) {
    return /^https?:\/\//i.test(String(input || '').trim());
}

function isYoutubeInput(input) {
    const s = String(input || '').trim();
    if (!isUrl(s)) return true;
    return /(?:youtube\.com|youtu\.be|music\.youtube\.com)/i.test(s);
}

function buildCommonArgs({ clientSpec = '', useCookies = true, allowPlaylist = false } = {}) {
    const args = [
        allowPlaylist ? '--yes-playlist' : '--no-playlist',
        '--no-warnings',
        '--no-check-certificates',
        '--retries', '3',
        '--fragment-retries', '5',
        '--socket-timeout', '30',
        '--geo-bypass',
        '--geo-bypass-country', 'ID'
    ];

    if (global.ytdlpProxy && String(global.ytdlpProxy).trim()) {
        args.push('--proxy', String(global.ytdlpProxy).trim());
    }

    if (process.execPath) {
        args.push('--js-runtimes', `node:${process.execPath}`);
    }

    const ff = getFfmpegPath();
    if (ff) {
        args.push('--ffmpeg-location', ff);
    }

    if (useCookies && getCookiesStatus().exists) {
        args.push('--cookies', COOKIES_PATH);
    }

    if (clientSpec) {
        args.push('--extractor-args', `youtube:player_client=${clientSpec}`);
    }

    return args;
}

function isPlaylistUrl(input, { allowWatchWithList = false } = {}) {
    const s = String(input || '').trim();
    if (!isUrl(s)) return false;
    if (/(?:youtube\.com|music\.youtube\.com)\/playlist\b/i.test(s) && /[?&]list=/i.test(s)) {
        return true;
    }
    if (allowWatchWithList && /(?:youtube\.com|youtu\.be|music\.youtube\.com)/i.test(s) && /[?&]list=[A-Za-z0-9_-]{8,}/i.test(s)) {
        return true;
    }
    return false;
}

async function getPlaylistInfo(input, { maxItems = 10 } = {}) {
    const { binPath } = await ensureBinary(false);
    const rawUrl = String(input || '').trim();
    if (!isUrl(rawUrl)) throw new Error('URL playlist tidak valid.');

    const limit = Math.max(1, Math.min(20, parseInt(maxItems, 10) || 10));
    const listMatch = rawUrl.match(/[?&]list=([A-Za-z0-9_-]+)/i);
    const playlistTarget = listMatch
        ? `https://www.youtube.com/playlist?list=${listMatch[1]}`
        : rawUrl;

    const args = [
        ...buildCommonArgs({ clientSpec: '', useCookies: true, allowPlaylist: true }),
        '--flat-playlist',
        '--dump-single-json',
        '--playlist-end', String(limit),
        playlistTarget
    ];

    const { stdout } = await runYtdlpProcess(binPath, args, {
        stallTimeoutMs: 45000,
        maxTotalMs: 75000
    });
    const rawJson = stdout.trim().split(/\r?\n/).reverse().find((l) => l.startsWith('{'));
    if (!rawJson) throw new Error('Data playlist YouTube kosong.');
    const parsed = JSON.parse(rawJson);
    const rawEntries = Array.isArray(parsed.entries) ? parsed.entries : [];
    const entries = rawEntries
        .filter((e) => e && (e.id || e.url))
        .slice(0, limit)
        .map((e, idx) => {
            const vidId = e.id || '';
            const entryUrl = (e.webpage_url && isUrl(e.webpage_url))
                ? e.webpage_url
                : (e.url && isUrl(e.url) ? e.url : (vidId ? `https://www.youtube.com/watch?v=${vidId}` : ''));
            return {
                index: idx + 1,
                id: vidId,
                title: e.title || `Track #${idx + 1}`,
                uploader: e.uploader || e.channel || parsed.uploader || parsed.channel || '-',
                durationSec: Number(e.duration) || 0,
                duration: e.duration_string || formatDurationHuman(e.duration),
                url: entryUrl
            };
        })
        .filter((e) => e.url);

    if (entries.length === 0) {
        throw new Error('Playlist tidak memiliki video yang bisa diunduh (mungkin private atau kosong).');
    }

    return {
        title: parsed.title || 'YouTube Playlist',
        uploader: parsed.uploader || parsed.channel || '-',
        totalCount: Number(parsed.playlist_count) || entries.length,
        url: parsed.webpage_url || playlistTarget,
        entries
    };
}

function runYtdlpProcess(binPath, args, { stallTimeoutMs = 180000, maxTotalMs = 20 * 60 * 1000, onProgress = null } = {}) {
    return new Promise((resolve, reject) => {
        const child = spawn(binPath, args, {
            cwd: ROOT_DIR,
            stdio: ['ignore', 'pipe', 'pipe'],
            env: {
                ...process.env,
                TMPDIR: TMP_DIR
            }
        });

        let stdout = '';
        let stderr = '';
        let finished = false;
        let lastActivity = Date.now();

        const killWith = (reason) => {
            if (finished) return;
            finished = true;
            clearInterval(stallCheck);
            clearTimeout(hardTimer);
            try { child.kill('SIGKILL'); } catch (_) {}
            reject(new Error(reason));
        };

        const stallCheck = setInterval(() => {
            if (Date.now() - lastActivity > stallTimeoutMs) {
                killWith(`yt-dlp macet tanpa progres selama ${Math.round(stallTimeoutMs / 1000)} detik`);
            }
        }, 10000);
        if (typeof stallCheck.unref === 'function') stallCheck.unref();

        const hardTimer = setTimeout(() => {
            killWith(`yt-dlp melebihi batas waktu maksimal (${Math.round(maxTotalMs / 60000)} menit)`);
        }, maxTotalMs);
        if (typeof hardTimer.unref === 'function') hardTimer.unref();

        child.stdout?.on('data', (d) => {
            lastActivity = Date.now();
            const chunk = String(d);
            stdout += chunk;
            if (stdout.length > 512 * 1024) stdout = stdout.slice(-512 * 1024);
            if (typeof onProgress === 'function') {
                const m = chunk.match(/(\d+(?:\.\d+)?%)/);
                if (m) onProgress(m[1]);
            }
        });

        child.stderr?.on('data', (d) => {
            lastActivity = Date.now();
            const chunk = String(d);
            stderr += chunk;
            if (stderr.length > 32 * 1024) stderr = stderr.slice(-32 * 1024);
        });

        child.on('error', (err) => {
            if (finished) return;
            finished = true;
            clearInterval(stallCheck);
            clearTimeout(hardTimer);
            reject(err);
        });

        child.on('close', (code) => {
            if (finished) return;
            finished = true;
            clearInterval(stallCheck);
            clearTimeout(hardTimer);
            if (code === 0) {
                return resolve({ stdout, stderr });
            }
            const cleanErr = extractCleanYtdlpError(stderr || stdout || `yt-dlp exited with code ${code}`);
            reject(new Error(cleanErr));
        });
    });
}

function extractCleanYtdlpError(raw) {
    const lines = String(raw || '')
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
    const errLine = lines.reverse().find((l) => /^ERROR:/i.test(l)) || lines[0] || 'yt-dlp gagal memproses media';
    return errLine.replace(/^ERROR:\s*/i, '').slice(0, 260);
}

function normalizeTargetArg(input) {
    const raw = String(input || '').trim();
    if (!raw) throw new Error('URL atau kata kunci wajib diisi.');
    if (isUrl(raw)) return raw;
    return `ytsearch1:${raw}`;
}

function getClientStrategies(input) {
    if (!isYoutubeInput(input)) {
        return [''];
    }
    const hasCookies = getCookiesStatus().exists;
    if (hasCookies) {
        return ['', 'android_vr,web', 'ios,tv'];
    }
    return ['android_vr,ios,tv', '', 'tv_embedded,mweb'];
}

async function getMetadata(input) {
    const { binPath } = await ensureBinary(false);
    const target = normalizeTargetArg(input);
    const strategies = getClientStrategies(input);
    let lastErr = null;

    for (const clientSpec of strategies) {
        try {
            const args = [
                ...buildCommonArgs({ clientSpec, useCookies: true }),
                '--dump-single-json',
                '--skip-download',
                target
            ];
            const { stdout } = await runYtdlpProcess(binPath, args, {
                stallTimeoutMs: 45000,
                maxTotalMs: 60000
            });
            const rawJson = stdout.trim().split(/\r?\n/).reverse().find((l) => l.startsWith('{'));
            if (!rawJson) throw new Error('Metadata JSON kosong');
            const parsed = JSON.parse(rawJson);
            const entry = Array.isArray(parsed.entries) && parsed.entries[0] ? parsed.entries[0] : parsed;
            return {
                id: entry.id || '',
                title: entry.title || 'Media',
                uploader: entry.uploader || entry.channel || '-',
                durationSec: Number(entry.duration) || 0,
                duration: entry.duration_string || formatDurationHuman(entry.duration),
                webpageUrl: entry.webpage_url || entry.original_url || (isUrl(input) ? input : ''),
                thumbnail: entry.thumbnail || '',
                extractor: entry.extractor_key || entry.extractor || 'yt-dlp',
                isLive: Boolean(entry.is_live)
            };
        } catch (err) {
            lastErr = err;
        }
    }
    throw lastErr || new Error('Gagal membaca metadata media via yt-dlp.');
}

function cleanupFile(filePath) {
    try {
        if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch (_) {}
}

function parseQualityHeight(quality = '480p') {
    const m = String(quality || '').match(/(\d{3,4})/);
    const n = m ? parseInt(m[1], 10) : 480;
    if (n <= 144) return 144;
    if (n <= 240) return 240;
    if (n <= 360) return 360;
    if (n <= 480) return 480;
    if (n <= 720) return 720;
    return 1080;
}

async function downloadVideoToFile(input, {
    quality = '480p',
    destPath = '',
    maxDurationSec = 0,
    timeSection = '',
    maxFilesize = '350M',
    explicitQuality = false,
    onProgress = null
} = {}) {
    const { binPath, version } = await ensureBinary(false);
    ensureDirs();

    const freeMB = getFreeDiskMB();
    if (freeMB !== null && freeMB < 120) {
        throw new Error(`Sisa penyimpanan disk panel terlalu kecil (${freeMB} MB). Bersihkan tmp/cache dulu.`);
    }

    const target = normalizeTargetArg(input);
    const jobId = `ytdlp_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const outPath = destPath || path.join(TMP_DIR, `${jobId}.mp4`);

    let meta = null;
    try {
        meta = await getMetadata(input);
    } catch (_) {}

    if (meta?.isLive && !maxDurationSec && !timeSection) {
        throw new Error('Link merupakan siaran Live streaming aktif (tidak bisa diunduh penuh).');
    }

    let targetHeight = parseQualityHeight(quality);
    let autoDowngradedNote = '';
    if (!explicitQuality && !maxDurationSec && !timeSection && meta?.durationSec > 0) {
        if (meta.durationSec > 5400 && targetHeight > 360) {
            targetHeight = 360;
            autoDowngradedNote = 'Durasi > 1.5 jam — kualitas otomatis disesuaikan ke 360p agar aman di panel & WhatsApp.';
        } else if (meta.durationSec > 2700 && targetHeight > 480) {
            targetHeight = 480;
            autoDowngradedNote = 'Durasi > 45 menit — kualitas otomatis disesuaikan ke 480p agar aman di panel.';
        }
    }

    const formatSelector =
        `bestvideo[height<=${targetHeight}][ext=mp4][vcodec^=avc1]+bestaudio[ext=m4a]/` +
        `bestvideo[height<=${targetHeight}][ext=mp4]+bestaudio[ext=m4a]/` +
        `bestvideo[height<=${targetHeight}]+bestaudio/` +
        `best[height<=${targetHeight}][ext=mp4]/` +
        `best[height<=${targetHeight}]/best`;

    const strategies = getClientStrategies(input);
    let lastErr = null;
    const downloadTarget = meta?.webpageUrl || target;
    const maxTotalMs = maxDurationSec > 0 ? 4 * 60 * 1000 : 20 * 60 * 1000;
    const stallTimeoutMs = maxDurationSec > 0 ? 90 * 1000 : 180 * 1000;

    for (const clientSpec of strategies) {
        cleanupFile(outPath);
        const args = [
            ...buildCommonArgs({ clientSpec, useCookies: true }),
            '-f', formatSelector,
            '--merge-output-format', 'mp4',
            '--force-overwrites',
            '--newline',
            '-o', outPath
        ];

        if (maxFilesize) {
            args.push('--max-filesize', String(maxFilesize));
        }

        if (timeSection) {
            const cleanSec = String(timeSection).startsWith('*') ? String(timeSection) : `*${timeSection}`;
            args.push('--download-sections', cleanSec);
        } else if (maxDurationSec > 0 && (!meta?.durationSec || meta.durationSec > maxDurationSec + 15)) {
            args.push('--download-sections', `*00:00:00-${formatSecToHms(maxDurationSec)}`);
        }

        args.push(downloadTarget);

        try {
            await runYtdlpProcess(binPath, args, { stallTimeoutMs, maxTotalMs, onProgress });
            if (fs.existsSync(outPath) && fs.statSync(outPath).size >= 16384) {
                const stat = fs.statSync(outPath);
                return {
                    filePath: outPath,
                    sizeBytes: stat.size,
                    formattedSize: formatBytes(stat.size),
                    title: meta?.title || (isUrl(input) ? 'Video' : String(input).trim()),
                    author: meta?.uploader || '-',
                    durationSec: meta?.durationSec || 0,
                    duration: meta?.duration || '-',
                    url: meta?.webpageUrl || (isUrl(input) ? input : ''),
                    thumbnail: meta?.thumbnail || '',
                    quality: `${targetHeight}p`,
                    extractor: meta?.extractor || 'yt-dlp',
                    ytdlpVersion: version,
                    autoDowngradedNote,
                    source: 'yt-dlp'
                };
            }
            throw new Error('File hasil unduhan yt-dlp kosong atau dibatalkan (--max-filesize terlewati).');
        } catch (err) {
            lastErr = err;
            cleanupFile(outPath);
            if (/larger than max-filesize|File is larger|Video unavailable|Private video|This video has been removed/i.test(err.message)) {
                break;
            }
        }
    }

    throw lastErr || new Error('yt-dlp gagal mengunduh video.');
}

async function downloadAudioToFile(input, {
    destPath = '',
    maxDurationSec = 0,
    timeSection = '',
    maxFilesize = '180M',
    onProgress = null
} = {}) {
    const { binPath, version } = await ensureBinary(false);
    ensureDirs();

    const freeMB = getFreeDiskMB();
    if (freeMB !== null && freeMB < 80) {
        throw new Error(`Sisa penyimpanan disk panel terlalu kecil (${freeMB} MB).`);
    }

    const target = normalizeTargetArg(input);
    const jobId = `ytdlp_aud_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const outPath = destPath || path.join(TMP_DIR, `${jobId}.mp3`);

    let meta = null;
    try {
        meta = await getMetadata(input);
    } catch (_) {}

    if (meta?.isLive && !maxDurationSec && !timeSection) {
        throw new Error('Link merupakan siaran Live streaming aktif.');
    }

    const strategies = getClientStrategies(input);
    let lastErr = null;
    const downloadTarget = meta?.webpageUrl || target;

    for (const clientSpec of strategies) {
        cleanupFile(outPath);
        const args = [
            ...buildCommonArgs({ clientSpec, useCookies: true }),
            '-f', 'bestaudio/best',
            '-x',
            '--audio-format', 'mp3',
            '--audio-quality', '192K',
            '--force-overwrites',
            '--newline',
            '-o', outPath
        ];

        if (maxFilesize) {
            args.push('--max-filesize', String(maxFilesize));
        }
        if (timeSection) {
            const cleanSec = String(timeSection).startsWith('*') ? String(timeSection) : `*${timeSection}`;
            args.push('--download-sections', cleanSec);
        } else if (maxDurationSec > 0 && (!meta?.durationSec || meta.durationSec > maxDurationSec + 15)) {
            args.push('--download-sections', `*00:00:00-${formatSecToHms(maxDurationSec)}`);
        }

        args.push(downloadTarget);

        try {
            await runYtdlpProcess(binPath, args, {
                stallTimeoutMs: 120000,
                maxTotalMs: 12 * 60 * 1000,
                onProgress
            });
            if (fs.existsSync(outPath) && fs.statSync(outPath).size >= 4096) {
                const stat = fs.statSync(outPath);
                return {
                    filePath: outPath,
                    sizeBytes: stat.size,
                    formattedSize: formatBytes(stat.size),
                    title: meta?.title || (isUrl(input) ? 'Audio' : String(input).trim()),
                    author: meta?.uploader || '-',
                    durationSec: meta?.durationSec || 0,
                    duration: meta?.duration || '-',
                    url: meta?.webpageUrl || (isUrl(input) ? input : ''),
                    thumbnail: meta?.thumbnail || '',
                    extractor: meta?.extractor || 'yt-dlp',
                    ytdlpVersion: version,
                    source: 'yt-dlp'
                };
            }
            throw new Error('File audio hasil yt-dlp kosong.');
        } catch (err) {
            lastErr = err;
            cleanupFile(outPath);
            if (/larger than max-filesize|File is larger|Video unavailable|Private video/i.test(err.message)) {
                break;
            }
        }
    }

    throw lastErr || new Error('yt-dlp gagal mengunduh audio.');
}

const ZIP_CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
        let c = i;
        for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        t[i] = c >>> 0;
    }
    return t;
})();

function crc32Update(crc, buf) {
    let c = crc >>> 0;
    for (let i = 0; i < buf.length; i++) {
        c = ZIP_CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
    }
    return c >>> 0;
}

async function computeFileCrcAndSize(filePath) {
    return new Promise((resolve, reject) => {
        let crc = 0xFFFFFFFF;
        let size = 0;
        const rs = fs.createReadStream(filePath, { highWaterMark: 64 * 1024 });
        rs.on('data', (chunk) => {
            crc = crc32Update(crc, chunk);
            size += chunk.length;
        });
        rs.on('error', reject);
        rs.on('end', () => resolve({ crc: (crc ^ 0xFFFFFFFF) >>> 0, size }));
    });
}

function writeChunkStream(ws, buf) {
    return new Promise((resolve, reject) => {
        if (ws.write(buf)) return resolve();
        ws.once('drain', resolve);
        ws.once('error', reject);
    });
}

/**
 * Membuat file .zip secara streaming (metode STORE, hemat RAM < 2MB bahkan untuk 200MB video).
 * Setiap entry: { name: string, filePath?: string, buffer?: Buffer }
 */
async function createZipFileFromDisk(entries, destZipPath) {
    fs.mkdirSync(path.dirname(destZipPath), { recursive: true });
    const ws = fs.createWriteStream(destZipPath);
    const centralParts = [];
    let offset = 0;

    try {
        for (const entry of entries) {
            const nameBuf = Buffer.from(String(entry.name), 'utf8');
            let crc = 0;
            let size = 0;
            if (Buffer.isBuffer(entry.buffer)) {
                crc = (crc32Update(0xFFFFFFFF, entry.buffer) ^ 0xFFFFFFFF) >>> 0;
                size = entry.buffer.length;
            } else if (entry.filePath && fs.existsSync(entry.filePath)) {
                ({ crc, size } = await computeFileCrcAndSize(entry.filePath));
            } else {
                continue;
            }

            const localHeader = Buffer.alloc(30);
            localHeader.writeUInt32LE(0x04034b50, 0);
            localHeader.writeUInt16LE(20, 4);
            localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
            localHeader.writeUInt16LE(0, 8);      // STORE (no recompression for MP3/MP4)
            localHeader.writeUInt16LE(0, 10);
            localHeader.writeUInt16LE(0, 12);
            localHeader.writeUInt32LE(crc, 14);
            localHeader.writeUInt32LE(size, 18);
            localHeader.writeUInt32LE(size, 22);
            localHeader.writeUInt16LE(nameBuf.length, 26);
            localHeader.writeUInt16LE(0, 28);

            await writeChunkStream(ws, localHeader);
            await writeChunkStream(ws, nameBuf);

            if (Buffer.isBuffer(entry.buffer)) {
                await writeChunkStream(ws, entry.buffer);
            } else {
                await new Promise((resolve, reject) => {
                    const rs = fs.createReadStream(entry.filePath, { highWaterMark: 64 * 1024 });
                    rs.on('error', reject);
                    rs.on('end', resolve);
                    rs.pipe(ws, { end: false });
                });
            }

            const centralHeader = Buffer.alloc(46);
            centralHeader.writeUInt32LE(0x02014b50, 0);
            centralHeader.writeUInt16LE(20, 4);
            centralHeader.writeUInt16LE(20, 6);
            centralHeader.writeUInt16LE(0x0800, 8);
            centralHeader.writeUInt16LE(0, 10);
            centralHeader.writeUInt16LE(0, 12);
            centralHeader.writeUInt16LE(0, 14);
            centralHeader.writeUInt32LE(crc, 16);
            centralHeader.writeUInt32LE(size, 20);
            centralHeader.writeUInt32LE(size, 24);
            centralHeader.writeUInt16LE(nameBuf.length, 28);
            centralHeader.writeUInt16LE(0, 30);
            centralHeader.writeUInt16LE(0, 32);
            centralHeader.writeUInt16LE(0, 34);
            centralHeader.writeUInt16LE(0, 36);
            centralHeader.writeUInt32LE(0, 38);
            centralHeader.writeUInt32LE(offset, 42);

            centralParts.push(centralHeader, nameBuf);
            offset += localHeader.length + nameBuf.length + size;
        }

        const centralBuf = Buffer.concat(centralParts);
        const eocd = Buffer.alloc(22);
        eocd.writeUInt32LE(0x06054b50, 0);
        eocd.writeUInt16LE(0, 4);
        eocd.writeUInt16LE(0, 6);
        eocd.writeUInt16LE(centralParts.length / 2, 8);
        eocd.writeUInt16LE(centralParts.length / 2, 10);
        eocd.writeUInt32LE(centralBuf.length, 12);
        eocd.writeUInt32LE(offset, 16);
        eocd.writeUInt16LE(0, 20);

        await writeChunkStream(ws, centralBuf);
        await writeChunkStream(ws, eocd);
        await new Promise((resolve, reject) => {
            ws.end(() => resolve());
            ws.on('error', reject);
        });
        return destZipPath;
    } catch (err) {
        try { ws.destroy(); } catch (_) {}
        cleanupFile(destZipPath);
        throw err;
    }
}

function sanitizeArchiveFilename(raw, fallback = 'track') {
    return String(raw || fallback)
        .replace(/[/\\?%*:|"<>]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 72) || fallback;
}

/**
 * Unduh seluruh item playlist secara paralel (3 worker sekaligus) lalu kemas jadi 1 file .ZIP dokumen!
 */
async function downloadPlaylistToZip(playlistUrl, {
    mode = 'audio',
    quality = '480p',
    explicitQuality = false,
    maxItems = 0,
    concurrency = 3,
    maxTotalBytes = 190 * 1024 * 1024,
    playlistInfo = null
} = {}) {
    ensureDirs();
    const isAudio = mode === 'audio';
    const maxAllowed = isAudio ? 15 : 8;
    const takeCount = Math.min(maxAllowed, Math.max(1, maxItems || (isAudio ? 10 : 5)));
    const pl = playlistInfo || await getPlaylistInfo(playlistUrl, { maxItems: takeCount });
    const items = pl.entries.slice(0, takeCount);

    const results = new Array(items.length);
    let cursor = 0;
    const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
        while (cursor < items.length) {
            const idx = cursor++;
            const item = items[idx];
            try {
                if (isAudio) {
                    const res = await downloadAudioToFile(item.url, { maxFilesize: '80M' });
                    results[idx] = { ok: true, item, res };
                } else {
                    const res = await downloadVideoToFile(item.url, {
                        quality,
                        explicitQuality,
                        maxFilesize: '120M'
                    });
                    results[idx] = { ok: true, item, res };
                }
            } catch (err) {
                results[idx] = { ok: false, item, error: String(err?.message || err) };
            }
        }
    });
    await Promise.all(workers);

    const downloaded = [];
    const failed = [];
    const skippedSize = [];
    let runningBytes = 0;

    for (const r of results) {
        if (!r || !r.ok) {
            failed.push({
                index: r?.item?.index || 0,
                title: r?.item?.title || 'Track',
                reason: (r?.error || 'Gagal diunduh').slice(0, 70)
            });
            continue;
        }
        if (runningBytes + r.res.sizeBytes > maxTotalBytes && downloaded.length > 0) {
            skippedSize.push(r.item);
            cleanupFile(r.res.filePath);
            continue;
        }
        runningBytes += r.res.sizeBytes;
        downloaded.push(r);
    }

    if (downloaded.length === 0) {
        const firstErr = failed[0]?.reason || 'Semua item gagal diunduh.';
        throw new Error(`Tidak ada file playlist yang berhasil diunduh (${firstErr})`);
    }

    const ext = isAudio ? 'mp3' : 'mp4';
    const infoLines = [
        `Playlist : ${pl.title}`,
        `Channel  : ${pl.uploader}`,
        `Mode     : ${isAudio ? 'Audio MP3 192K' : `Video MP4 ${quality}`}`,
        `Berhasil : ${downloaded.length} / ${items.length} item`,
        `URL      : ${pl.url}`,
        '',
        '=== DAFTAR ISI ===',
        ...downloaded.map((d, i) => `${String(i + 1).padStart(2, '0')}. ${d.res.title || d.item.title} (${d.res.duration || d.item.duration || '-'}) [${d.res.formattedSize}]`)
    ];
    if (failed.length > 0) {
        infoLines.push('', '=== GAGAL DIUNDUH ===', ...failed.map((f) => `- #${f.index} ${f.title}: ${f.reason}`));
    }

    const zipEntries = [
        { name: '00_DAFTAR_PLAYLIST.txt', buffer: Buffer.from(infoLines.join('\n'), 'utf8') }
    ];
    const usedNames = new Set();
    for (let i = 0; i < downloaded.length; i++) {
        const d = downloaded[i];
        const prefix = String(i + 1).padStart(2, '0');
        let base = `${prefix} - ${sanitizeArchiveFilename(d.res.title || d.item.title, `track_${prefix}`)}`;
        let fname = `${base}.${ext}`;
        let dup = 2;
        while (usedNames.has(fname.toLowerCase())) {
            fname = `${base} (${dup++}).${ext}`;
        }
        usedNames.add(fname.toLowerCase());
        zipEntries.push({ name: fname, filePath: d.res.filePath });
    }

    const zipId = `ytpl_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const zipPath = path.join(TMP_DIR, `${zipId}.zip`);

    try {
        await createZipFileFromDisk(zipEntries, zipPath);
    } finally {
        for (const d of downloaded) {
            cleanupFile(d.res.filePath);
        }
    }

    const stat = fs.statSync(zipPath);
    const safePlTitle = sanitizeArchiveFilename(pl.title, 'YouTube_Playlist');
    const modeTag = isAudio ? 'MP3' : quality;
    return {
        zipPath,
        fileName: `${safePlTitle} (${downloaded.length} ${modeTag}).zip`,
        sizeBytes: stat.size,
        formattedSize: formatBytes(stat.size),
        playlist: pl,
        requestedCount: items.length,
        successItems: downloaded.map((d) => ({
            index: d.item.index,
            title: d.res.title || d.item.title,
            duration: d.res.duration || d.item.duration || '-',
            size: d.res.formattedSize
        })),
        failedItems: failed,
        skippedSizeCount: skippedSize.length
    };
}

async function getStatus() {
    const installed = isBinaryReady();
    let version = cachedVersion;
    if (installed && !version) {
        version = probeBinaryVersion(BIN_PATH);
        cachedVersion = version;
    }
    const cookies = getCookiesStatus();
    return {
        installed,
        version: version || '-',
        binPath: BIN_PATH,
        ffmpegPath: getFfmpegPath() || 'system',
        cookies,
        freeDiskMB: getFreeDiskMB()
    };
}

module.exports = {
    BIN_PATH,
    COOKIES_PATH,
    TMP_DIR,
    ensureBinary,
    isBinaryReady,
    getStatus,
    getMetadata,
    isPlaylistUrl,
    getPlaylistInfo,
    createZipFileFromDisk,
    downloadPlaylistToZip,
    downloadVideoToFile,
    downloadAudioToFile,
    saveCookies,
    clearCookies,
    getCookiesStatus,
    cleanupFile,
    formatBytes,
    formatDurationHuman
};
