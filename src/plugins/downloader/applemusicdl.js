/**
 * Apple Music Search & Downloader (Ported from SC Mornye)
 * Commands: .amplay <judul/url>, .amcari <judul>, .applemusic <url/judul>
 */

const axios = require('axios');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const BASE = 'https://aaplmusicdownloader.com';
const APPLE_URL_RE = /^https?:\/\/music\.apple\.com\/\S+/i;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fmtMs(ms) {
    if (!ms || isNaN(ms)) return '-';
    const s = Math.round(Number(ms) / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

async function searchApple(query, limit = 8) {
    const { data } = await axios.get('https://itunes.apple.com/search', {
        params: { term: query, entity: 'song', limit, country: 'id' },
        headers: { Accept: 'application/json', 'User-Agent': UA },
        timeout: 15000
    });
    const results = typeof data === 'string' ? JSON.parse(data).results : data?.results;
    if (!results?.length) throw new Error('Lagu tidak ditemukan di Apple Music.');
    return results.map((i) => {
        const slug = i.trackViewUrl?.match(/album\/([^/]+)/)?.[1] || 'song';
        return {
            title: i.trackName || '-',
            artist: i.artistName || '-',
            album: i.collectionName || '-',
            duration: fmtMs(i.trackTimeMillis),
            url: i.trackId ? `https://music.apple.com/id/song/${slug}/${i.trackId}` : (i.trackViewUrl || ''),
            thumb: (i.artworkUrl100 || '').replace('100x100bb', '600x600bb')
        };
    });
}

async function downloadApple(url) {
    const h = {
        Accept: 'application/json, text/javascript, */*; q=0.01',
        Origin: BASE,
        Referer: `${BASE}/`,
        'User-Agent': UA,
        'X-Requested-With': 'XMLHttpRequest',
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8'
    };
    const opt = { headers: h, validateStatus: () => true, timeout: 45000 };
    const form = (o) => new URLSearchParams(o).toString();

    const home = await axios.get(`${BASE}/`, { headers: { ...h, Accept: 'text/html,*/*' }, validateStatus: () => true, timeout: 25000 });
    const cookie = (home.headers['set-cookie'] || []).map((c) => String(c).split(';')[0]).join('; ');
    h.Cookie = cookie ? `${cookie}; quality=320; rank=1; dcount=1` : 'quality=320; rank=1; dcount=1';

    const r1 = await axios.get(`${BASE}/api/song_url.php`, { ...opt, params: { url } });
    let meta = r1.data;
    if (typeof meta === 'string') { try { meta = JSON.parse(meta); } catch (_) {} }

    const clean = (s) => String(s || '').replace(/&amp;/g, '&').replace(/['"]/g, '');
    const title = clean(meta?.name);
    const artist = clean(meta?.artist);
    const album = meta?.albumname || '';
    const thumb = meta?.thumb || '';
    const token = meta?.token || 'none';
    if (!title) throw new Error('Metadata lagu Apple Music tidak ditemukan.');

    const r2 = await axios.post(
        `${BASE}/api/composer/swd.php`,
        form({ song_name: title, artist_name: artist, url, token, zip_download: 'false', quality: '320' }),
        opt
    );
    let dlink = r2.data?.dlink;

    if (!dlink || !String(dlink).trim()) {
        const yt = await axios.get(`${BASE}/api/composer/ytsearch/mytsearch.php`, {
            ...opt,
            params: { name: title, artist, album, link: url }
        });
        const vid = yt.data?.videoid;
        if (vid) {
            let top = null;
            for (let i = 0; i < 4; i++) {
                const rap = await axios.get(`${BASE}/api/rapidmp3.php`, {
                    ...opt,
                    params: { q: vid, url, name: title, artist, album }
                });
                if (rap.data?.status === 'ok') { top = rap.data?.link; break; }
                if (rap.data?.status === 'processing') await sleep(2500);
                else break;
            }
            if (top) {
                const conv = await axios.post(`${BASE}/api/convertRapidAPI.php`, form({ url: top }), opt);
                dlink = conv.data?.dlink;
            }
        }
    }

    if (!dlink || !String(dlink).trim()) throw new Error('Link download MP3 Apple Music tidak tersedia saat ini.');
    const audioRes = await axios.get(dlink, { responseType: 'arraybuffer', headers: { 'User-Agent': UA, Referer: `${BASE}/` }, timeout: 60000 });
    const audioBuf = Buffer.from(audioRes.data || '');
    if (!audioBuf.length) throw new Error('Buffer audio kosong.');

    return { title, artist, album, thumb, audioBuf };
}

module.exports = {
    name: 'applemusicdl',
    category: 'downloader',
    menuCommands: ['amplay', 'amcari'],
    commands: ['applemusicdl', 'applemusic', 'amplay', 'amdl', 'amcari'],

    async execute(ctx) {
        const { Dinz, m, text, command, isCreator, Reply, checkLimit, addLimit, usedPrefix = '.' } = ctx;
        if (checkLimit(m.sender, isCreator)) return Reply(global.mess.limit);

        const cmd = String(command || '').toLowerCase();
        const input = String(text || m.quoted?.text || '').trim();

        if (!input) {
            return Reply(
                `🍎 *Apple Music Downloader*\n` +
                `> ◦ Putar/Download: \`${usedPrefix}amplay menuju senja\`\n` +
                `> ◦ Link langsung: \`${usedPrefix}amplay https://music.apple.com/...\`\n` +
                `> ◦ Cari daftar lagu: \`${usedPrefix}amcari menuju senja\``
            );
        }

        await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});

        try {
            if (cmd === 'amcari') {
                const list = await searchApple(input, 8);
                const lines = list.map((x, i) => `> *${i + 1}.* ${x.title} — ${x.artist} (${x.duration})\n> ${x.url}`).join('\n');
                await Reply(`\`🍎 APPLE MUSIC SEARCH\`\n${lines}\n\n> Download: \`${usedPrefix}amplay <link>\``);
                addLimit(m.sender, isCreator);
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                return true;
            }

            let targetUrl = input;
            let infoFallback = null;
            if (!APPLE_URL_RE.test(targetUrl)) {
                const list = await searchApple(input, 1);
                targetUrl = list[0].url;
                infoFallback = list[0];
            }

            const res = await downloadApple(targetUrl);
            const caption =
                `\`🍎 APPLE MUSIC\`\n` +
                `> ◦ *Judul :* ${res.title}\n` +
                `> ◦ *Artis :* ${res.artist}\n` +
                `${res.album ? `> ◦ *Album :* ${res.album}\n` : ''}` +
                `${infoFallback?.duration ? `> ◦ *Durasi :* ${infoFallback.duration}` : ''}`;

            const thumbUrl = res.thumb || infoFallback?.thumb || '';
            if (thumbUrl) {
                await Dinz.sendMessage(m.chat, { image: { url: thumbUrl }, caption }, { quoted: m }).catch(() => Reply(caption));
            } else {
                await Reply(caption);
            }

            await Dinz.sendMessage(
                m.chat,
                {
                    audio: res.audioBuf,
                    mimetype: 'audio/mpeg',
                    fileName: `${res.title} - ${res.artist}.mp3`
                },
                { quoted: m }
            );

            addLimit(m.sender, isCreator);
            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
        } catch (err) {
            console.error('[applemusicdl]', err?.message || err);
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
            return Reply(`❌ Gagal memproses Apple Music:\n> ${err?.message || err}`);
        }
        return true;
    }
};
