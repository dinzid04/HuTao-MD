/**
 * Douyin Video Downloader (Ported from SC Mornye)
 * Commands: .douyin <url> [nomor kualitas], .douyindl <url>
 */

const BASE = 'https://snapdouyin.app';
const UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

const calculateHash = (url, salt) =>
    Buffer.from(url).toString('base64') + (url.length + 1000) + Buffer.from(salt).toString('base64');

const parseCookies = (list) => (list?.length ? list.map((c) => c.split(';')[0]).join('; ') : '');

async function getSessionAndToken() {
    const res = await fetch(`${BASE}/`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
    const html = await res.text();
    const cookie = parseCookies(res.headers.getSetCookie?.() || []);
    const match = html.match(/id="token"[^>]*value="([^"]+)"/);
    if (!match) throw new Error('Token SnapDouyin tidak ditemukan.');
    return { cookie, token: match[1] };
}

async function getVideoData(videoUrl, retries = 1) {
    let lastErr;
    for (let i = 0; i <= retries; i++) {
        try {
            const { cookie: initialCookie, token } = await getSessionAndToken();
            const body = new URLSearchParams({
                url: videoUrl,
                token,
                hash: calculateHash(videoUrl, 'aio-dl')
            });
            const res = await fetch(`${BASE}/wp-json/mx-downloader/video-data/`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                    Origin: BASE,
                    Referer: `${BASE}/`,
                    Cookie: initialCookie,
                    'User-Agent': UA
                },
                body,
                signal: AbortSignal.timeout(30000)
            });
            if (!res.ok) throw new Error(`video-data gagal (HTTP ${res.status})`);
            const newCookie = parseCookies(res.headers.getSetCookie?.() || []);
            const data = await res.json();
            if (data.error) throw new Error(data.error);
            data._cookie = newCookie || initialCookie;
            return data;
        } catch (e) {
            lastErr = e;
        }
    }
    throw lastErr;
}

async function downloadMedia(mediaUrl, cookie) {
    const res = await fetch(mediaUrl + (mediaUrl.includes('?') ? '&' : '?') + 'bandwidth_saving=1', {
        headers: {
            accept: '*/*',
            Cookie: cookie,
            'User-Agent': UA,
            Referer: `${BASE}/`
        },
        signal: AbortSignal.timeout(60000)
    });
    if (!res.ok) throw new Error(`download gagal (HTTP ${res.status})`);
    return Buffer.from(await res.arrayBuffer());
}

module.exports = {
    name: 'douyin',
    category: 'downloader',
    menuCommands: ['douyin'],
    commands: ['douyin', 'douyindl'],

    async execute(ctx) {
        const { Dinz, m, text, isCreator, Reply, checkLimit, addLimit, usedPrefix = '.' } = ctx;
        if (checkLimit(m.sender, isCreator)) return Reply(global.mess.limit);

        const parts = String(text || m.quoted?.text || '').trim().split(/\s+/).filter(Boolean);
        const url = parts.find((a) => /^https?:\/\//i.test(a));
        const idxArg = parts.find((a) => /^\d+$/.test(a));

        if (!url) {
            return Reply(
                `🎬 *Douyin Video Downloader*\n` +
                `> Contoh: \`${usedPrefix}douyin https://v.douyin.com/xxxx\`\n` +
                `> Pilih kualitas: \`${usedPrefix}douyin https://v.douyin.com/xxxx 1\``
            );
        }

        await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});

        try {
            const data = await getVideoData(url);
            const medias = Array.isArray(data.medias) ? data.medias : [];
            const videos = medias.filter((x) => /video|mp4/i.test(x.type || x.extension || ''));
            const chosenList = videos.length ? videos : medias;
            if (!chosenList.length) throw new Error('Media Douyin tidak ditemukan.');

            const pickIdx = idxArg ? Math.min(chosenList.length - 1, Math.max(0, parseInt(idxArg, 10) - 1)) : 0;
            const picked = chosenList[pickIdx];
            const buf = await downloadMedia(picked.url, data._cookie);
            if (!buf.length) throw new Error('File hasil unduhan kosong.');

            const caption =
                `\`🎬 DOUYIN DOWNLOADER\`\n` +
                `> ◦ *Judul :* ${String(data.title || 'Douyin Video').slice(0, 120)}\n` +
                `> ◦ *Kualitas :* ${picked.quality || picked.extension || 'HD'}`;

            await Dinz.sendMessage(m.chat, { video: buf, mimetype: 'video/mp4', caption }, { quoted: m });
            addLimit(m.sender, isCreator);
            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
        } catch (err) {
            console.error('[douyin]', err?.message || err);
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
            return Reply(`❌ Gagal mengunduh Douyin:\n> ${err?.message || err}`);
        }
        return true;
    }
};
