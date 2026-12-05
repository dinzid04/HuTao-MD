/**
 * Snowping Maker Suite — 100% Verified Exact Parameter Schemas + Auto-CDN Image Upload
 * Endpoints (hanya yang belum ada di HuTao - MD):
 * - youtube-tv     : { channel }
 * - windah         : { text, raw: 'true' }
 * - fakemlafinitas : { avatar }
 * - ipmusic        : { image, judul, artist }
 * - igqc           : { text, imgUrl }
 * - fakeffDuo      : { username1, username2 }
 * - tiktokChat     : { username, text, ppUrl }
 * - ipqcImg        : { nama, url, waktu, background }
 * - fakeIgtext     : { text }
 */

const axios = require('axios');
const FormData = require('form-data');
const moment = require('moment-timezone');
const { uploadToCDN } = require('../../services/uploader');

const SNOWPING_BASE = 'https://api.snowping.cfd/api/maker';

async function uploadToUguuDirect(buf) {
    const fd = new FormData();
    fd.append('files[]', buf, { filename: `img_${Date.now()}.jpg`, contentType: 'image/jpeg' });
    const { data } = await axios.post('https://uguu.se/upload', fd, {
        headers: fd.getHeaders(),
        timeout: 15000
    });
    return data?.files?.[0]?.url || '';
}

async function uploadToCatboxDirect(buf) {
    const fd = new FormData();
    fd.append('reqtype', 'fileupload');
    fd.append('fileToUpload', buf, { filename: `img_${Date.now()}.jpg`, contentType: 'image/jpeg' });
    const { data } = await axios.post('https://catbox.moe/user/api.php', fd, {
        headers: fd.getHeaders(),
        timeout: 15000
    });
    const url = String(data || '').trim();
    return /^https?:\/\//i.test(url) ? url : '';
}

async function uploadToTmpfilesDirect(buf) {
    const fd = new FormData();
    fd.append('file', buf, { filename: `img_${Date.now()}.jpg`, contentType: 'image/jpeg' });
    const { data } = await axios.post('https://tmpfiles.org/api/v1/upload', fd, {
        headers: fd.getHeaders(),
        timeout: 15000
    });
    const rawUrl = data?.data?.url || '';
    return rawUrl ? rawUrl.replace('tmpfiles.org/', 'tmpfiles.org/dl/') : '';
}

async function uploadBufferToReliableCdn(buf, ctx) {
    if (!Buffer.isBuffer(buf) || !buf.length) return '';
    // 1. Primary Universal CDN uploader (DinzID CDN default -> Catbox -> Tmpfiles -> Qu.ax -> ... -> Uguu terakhir)
    try {
        const up = await uploadToCDN(buf, 'image/jpeg', `snow_${Date.now()}.jpg`);
        if (up?.url && /^https?:\/\//i.test(up.url)) return up.url;
    } catch (_) {}
    // 2. Direct multi-provider (Catbox -> Tmpfiles -> Uguu paling terakhir)
    for (const directFn of [uploadToCatboxDirect, uploadToTmpfilesDirect, uploadToUguuDirect]) {
        try {
            const url = await directFn(buf);
            if (url && /^https?:\/\//i.test(url)) return url;
        } catch (_) {}
    }
    // 3. Fallback helper dari ctx jika ada
    for (const fn of [ctx?.uploadDinzCdn, ctx?.uploadCatbox, ctx?.uploadQuax, ctx?.uploadUniversalTourl, ctx?.uploadUguu]) {
        if (typeof fn !== 'function') continue;
        try {
            const res = await fn(buf, 'image/jpeg');
            const url = typeof res === 'string' ? res : (res?.url || res?.link || '');
            if (url && /^https?:\/\//i.test(url)) return url;
        } catch (_) {}
    }
    return '';
}

async function resolveImageUrlFromCtx(ctx, explicitUrl = '') {
    const { Dinz, m, quoted, qmsg, mime } = ctx;
    const isMedia = /image/i.test(mime || '') || m.type === 'imageMessage' || m.quoted?.type === 'imageMessage';
    if (isMedia) {
        const buf = typeof qmsg?.download === 'function'
            ? await qmsg.download()
            : await Dinz.downloadMediaMessage(quoted || m);
        const cdnUrl = await uploadBufferToReliableCdn(buf, ctx);
        if (cdnUrl) return cdnUrl;
    }
    if (explicitUrl && /^https?:\/\//i.test(explicitUrl)) return explicitUrl;

    // Fallback: ambil foto profil target/pengirim lalu upload ke CDN agar tidak expired
    try {
        const target = m.quoted?.sender || m.sender;
        if (target && typeof Dinz.profilePictureUrl === 'function') {
            const ppUrl = await Dinz.profilePictureUrl(target, 'image').catch(() => '');
            if (ppUrl && /^https?:\/\//i.test(ppUrl)) {
                try {
                    const ppRes = await axios.get(ppUrl, { responseType: 'arraybuffer', timeout: 12000 });
                    const uploadedPp = await uploadBufferToReliableCdn(Buffer.from(ppRes.data || ''), ctx);
                    if (uploadedPp) return uploadedPp;
                } catch (_) {}
                return ppUrl;
            }
        }
    } catch (_) {}
    return '';
}

async function fetchSnowpingImage(endpoint, params) {
    const res = await axios.get(`${SNOWPING_BASE}/${endpoint}`, {
        params,
        responseType: 'arraybuffer',
        timeout: 45000,
        validateStatus: () => true
    });
    const ct = String(res.headers['content-type'] || '');
    const buf = Buffer.from(res.data || '');

    if (res.status === 200 && ct.startsWith('image/') && buf.length > 200) {
        return buf;
    }

    if (res.status === 200 && /json/i.test(ct)) {
        const json = JSON.parse(buf.toString('utf8'));
        const imgUrl =
            json.url ||
            json.image ||
            json.result?.url ||
            json.result?.image ||
            json.data?.url ||
            json.data?.image ||
            (typeof json.result === 'string' && /^https?:\/\//i.test(json.result) ? json.result : '');
        if (imgUrl && /^https?:\/\//i.test(imgUrl)) {
            const imgRes = await axios.get(imgUrl, { responseType: 'arraybuffer', timeout: 30000 });
            const imgBuf = Buffer.from(imgRes.data || '');
            if (imgBuf.length > 200) return imgBuf;
        }
        if (json.result?.base64 || json.base64) {
            const b64 = String(json.result?.base64 || json.base64).replace(/^data:image\/\w+;base64,/, '');
            const bBuf = Buffer.from(b64, 'base64');
            if (bBuf.length > 200) return bBuf;
        }
        throw new Error(json.error || json.message || 'API mengembalikan JSON tanpa URL gambar.');
    }

    let errMsg = `HTTP ${res.status}`;
    try {
        const parsed = JSON.parse(buf.toString('utf8'));
        errMsg = parsed.error || parsed.message || parsed.msg || errMsg;
    } catch (_) {}
    throw new Error(errMsg);
}

const SPECS = {
    yttv: {
        endpoint: 'youtube-tv',
        title: 'YouTube TV Canvas',
        needImage: false,
        usage: (p) => `Format:\n> \`${p}yttv Windah Basudara\``,
        buildParams: (_parts, _img, raw) => ({
            channel: raw
        })
    },
    windah: {
        endpoint: 'windah',
        title: 'Quotes Bang Windah',
        needImage: false,
        usage: (p) => `Format:\n> \`${p}windah mark tidur, besok ban grup lagi\``,
        buildParams: (_parts, _img, raw) => ({
            text: raw,
            raw: 'true'
        })
    },
    fakemlafinitas: {
        endpoint: 'fakemlafinitas',
        title: 'Fake ML Afinitas',
        needImage: true,
        allowEmptyText: true,
        usage: (p) => `Kirim atau reply *foto avatar* dengan:\n> \`${p}fakemlafinitas\` (atau \`${p}fakemlafinitas <url_gambar>\`)`,
        buildParams: (_parts, img) => ({
            avatar: img
        })
    },
    ipmusic: {
        endpoint: 'ipmusic',
        title: 'iPhone Music Frame',
        needImage: true,
        usage: (p) => `Kirim atau reply *foto sampul lagu* dengan:\n> \`${p}ipmusic Judul Lagu | Nama Artis\``,
        buildParams: (parts, img) => ({
            image: img,
            judul: parts[0] || 'Favorite Song',
            artist: parts[1] || 'Unknown Artist'
        })
    },
    igqc: {
        endpoint: 'igqc',
        title: 'IGQC Quote Maker',
        needImage: true,
        usage: (p) => `Kirim atau reply *foto* dengan:\n> \`${p}igqc Pesan atau quote utama kamu\``,
        buildParams: (parts, img, raw) => ({
            text: parts[0] || raw,
            imgUrl: img
        })
    },
    fakeffduo: {
        endpoint: 'fakeffDuo',
        title: 'Fake Free Fire Duo',
        needImage: false,
        usage: (p) => `Format:\n> \`${p}fakeffduo Player1 | Player2\``,
        buildParams: (parts) => ({
            username1: parts[0] || 'Player 1',
            username2: parts[1] || 'Player 2'
        })
    },
    tiktokchat: {
        endpoint: 'tiktokChat',
        title: 'TikTok Chat Maker',
        needImage: true,
        usage: (p) => `Kirim/reply *foto profil* (opsional, fallback PP) dengan:\n> \`${p}tiktokchat username | teks chat kamu\``,
        buildParams: (parts, img, raw, ctx) => ({
            username: parts.length >= 2 ? parts[0] : (ctx.m.pushName || 'user'),
            text: parts.length >= 2 ? parts.slice(1).join(' | ') : raw,
            ppUrl: img
        })
    },
    ipqcimg: {
        endpoint: 'ipqcImg',
        title: 'IPQC Image Generator',
        needImage: true,
        usage: (p) => `Kirim atau reply *foto* dengan:\n> \`${p}ipqcimg Nama Pengirim | 10:00 | true\` (waktu & background opsional)`,
        buildParams: (parts, img, _raw, ctx) => ({
            nama: parts[0] || ctx.m.pushName || 'User',
            url: img,
            waktu: parts[1] || moment().tz(global.timezone || 'Asia/Jakarta').format('HH:mm'),
            background: parts[2] !== undefined ? String(parts[2]).toLowerCase() : 'true'
        })
    },
    fakeigtext: {
        endpoint: 'fakeIgtext',
        title: 'Fake Instagram Post',
        needImage: true,
        usage: (p) =>
            `Kirim/reply *foto profil* (opsional, otomatis pakai PP WA jika kosong):\n` +
            `> ◦ Format 1: \`${p}fakeigtext Halo semua!\`\n` +
            `> ◦ Format 2: \`${p}fakeigtext username | Halo semua!\``,
        buildParams: (parts, img, raw, ctx) => ({
            username: parts.length >= 2 ? parts[0] : (ctx.m.pushName || 'user'),
            text: parts.length >= 2 ? parts.slice(1).join(' | ') : raw,
            ppUrl: img
        })
    }
};

const ALIAS_MAP = {
    yttv: 'yttv', youtubetv: 'yttv',
    windah: 'windah', katawindah: 'windah', katabgwindah: 'windah',
    fakemlafinitas: 'fakemlafinitas', mlafinitas: 'fakemlafinitas',
    ipmusic: 'ipmusic', iphonemusic: 'ipmusic',
    igqc: 'igqc',
    fakeffduo: 'fakeffduo', ffduo: 'fakeffduo',
    tiktokchat: 'tiktokchat', ttchat: 'tiktokchat',
    ipqcimg: 'ipqcimg', iqcimg: 'ipqcimg',
    fakeigtext: 'fakeigtext', igtext: 'fakeigtext'
};

module.exports = {
    name: 'snowping-makers',
    category: 'maker',
    menuCommands: [
        'yttv', 'windah', 'fakemlafinitas', 'ipmusic', 'igqc',
        'fakeffduo', 'tiktokchat', 'ipqcimg', 'fakeigtext'
    ],
    commands: Object.keys(ALIAS_MAP),

    async execute(ctx) {
        const { Dinz, m, command, text, isCreator, Reply, checkLimit, addLimit, usedPrefix = '.' } = ctx;
        if (checkLimit(m.sender, isCreator)) return Reply(global.mess.limit);

        const key = ALIAS_MAP[String(command || '').toLowerCase()];
        const spec = SPECS[key];
        if (!spec) return false;

        const raw = String(text || m.quoted?.text || '').trim();
        const parts = raw ? raw.split('|').map((s) => s.trim()).filter((s) => s.length > 0) : [];
        const hasMedia = /image/i.test(ctx.mime || '') || m.type === 'imageMessage' || m.quoted?.type === 'imageMessage';

        if (!raw && !(spec.allowEmptyText && hasMedia)) {
            return Reply(`🎨 *${spec.title}*\n${spec.usage(usedPrefix)}`);
        }

        if (key === 'fakeffduo' && parts.length < 2) {
            return Reply(`🎨 *${spec.title}*\n> Masukkan 2 username dipisah \`|\`!\n${spec.usage(usedPrefix)}`);
        }

        await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});

        try {
            let imgUrl = '';
            let cleanParts = parts;
            let cleanRaw = raw;

            if (spec.needImage) {
                const urlToken = parts.find((p) => /^https?:\/\//i.test(p)) || (/^https?:\/\//i.test(raw) ? raw : '');
                if (urlToken) {
                    cleanParts = parts.filter((p) => p !== urlToken);
                    cleanRaw = cleanParts.join(' | ');
                }
                imgUrl = await resolveImageUrlFromCtx(ctx, urlToken);
                if (!imgUrl) {
                    await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                    return Reply(
                        `🖼️ *${spec.title}* membutuhkan foto!\n` +
                        `> Kirim atau reply *foto* (akan otomatis di-upload ke CDN) atau sertakan URL gambar.\n` +
                        `${spec.usage(usedPrefix)}`
                    );
                }
            }

            const params = spec.buildParams(cleanParts, imgUrl, cleanRaw, ctx);
            const buffer = await fetchSnowpingImage(spec.endpoint, params);

            await Dinz.sendMessage(
                m.chat,
                {
                    image: buffer,
                    caption: `✅ *${spec.title}* selesai dibuat!`
                },
                { quoted: m }
            );

            addLimit(m.sender, isCreator);
            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
        } catch (err) {
            console.error(`[Snowping:${key}]`, err?.message || err);
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
            return Reply(`❌ Gagal membuat *${spec.title}*:\n> ${err?.message || err}`);
        }
        return true;
    }
};
