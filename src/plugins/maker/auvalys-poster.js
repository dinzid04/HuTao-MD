const axios = require('axios');

const API_URL = 'https://api.snowping.cfd/api/maker/auvalys-poster';

module.exports = {
    name: 'auvalys-poster',
    category: 'maker',
    commands: ['auvalys', 'auvalysposter', 'posterlagu', 'musicposter'],

    async execute(ctx) {
        const { Dinz, m, text, command, quoted, mime, qmsg, isCreator, Reply, uploadToCDN, checkLimit, addLimit, usedPrefix = '.' } = ctx;
        if (checkLimit(m.sender, isCreator)) return Reply(global.mess.limit);

        let rawInput = String(text || '').trim();
        let mode = 'behind';
        const modeMatch = rawInput.match(/(?:--mode|--depth|mode=|depth=)\s*(behind|sandwich|front)\b/i);
        if (modeMatch) {
            mode = modeMatch[1].toLowerCase();
            rawInput = rawInput.replace(modeMatch[0], '').trim();
        }

        let explicitImgUrl = '';
        const urlMatch = rawInput.match(/https?:\/\/\S+/i);
        const isImageAttached = /image/i.test(mime) || m.type === 'imageMessage' || m.quoted?.type === 'imageMessage';
        if (!isImageAttached && urlMatch) {
            explicitImgUrl = urlMatch[0];
            rawInput = rawInput.replace(explicitImgUrl, '').trim();
        }

        const songsList = rawInput
            .split('|')
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 5);

        if ((!isImageAttached && !explicitImgUrl) || songsList.length === 0) {
            return Reply(
                `\`🎨 AUVALYS POSTER MAKER\`\n` +
                `> Generate poster musik viral Auvalys dengan floating liquid-glass player cards!\n\n` +
                `*Cara Pakai:*\n` +
                `• Kirim/reply foto + ketik:\n` +
                `  \`${usedPrefix}${command} Lagu 1 | Lagu 2 | Lagu 3 | Lagu 4\`\n` +
                `• Opsional layer subjek (\`behind\` / \`sandwich\` / \`front\`):\n` +
                `  \`${usedPrefix}${command} --mode sandwich Komang | Sial | Bertaut | Monolog\``
            );
        }

        await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});

        try {
            let imageUrl = explicitImgUrl;
            if (!imageUrl) {
                let buf = null;
                if (typeof qmsg?.download === 'function') buf = await qmsg.download().catch(() => null);
                if (!buf && typeof quoted?.download === 'function') buf = await quoted.download().catch(() => null);
                if (!buf && typeof m.download === 'function') buf = await m.download().catch(() => null);
                if (!buf) buf = await Dinz.downloadMediaMessage(quoted || m).catch(() => null);
                if (!buf || !buf.length) throw new Error('Gagal mengunduh gambar.');

                imageUrl = await uploadToCDN(buf, mime || 'image/jpeg');
                if (!imageUrl) throw new Error('Gagal mengupload gambar background ke CDN.');
            }

            const res = await axios.get(API_URL, {
                params: {
                    image: imageUrl,
                    songs: songsList.join(' | '),
                    mode,
                    raw: 'true'
                },
                responseType: 'arraybuffer',
                timeout: 90000,
                maxContentLength: 25 * 1024 * 1024,
                validateStatus: () => true
            });

            const contentType = String(res.headers['content-type'] || '');
            let imgBuf = null;

            if (res.status === 200 && /^image\//i.test(contentType)) {
                imgBuf = Buffer.from(res.data);
            } else {
                // Jika API mengembalikan JSON berisi URL hasil
                let parsed = null;
                try { parsed = JSON.parse(Buffer.from(res.data).toString('utf8')); } catch (_) {}
                const outUrl = parsed?.result?.url || parsed?.result || parsed?.url || parsed?.image || '';
                if (typeof outUrl === 'string' && /^https?:\/\//i.test(outUrl)) {
                    const dl = await axios.get(outUrl, { responseType: 'arraybuffer', timeout: 45000 });
                    imgBuf = Buffer.from(dl.data);
                } else {
                    throw new Error(parsed?.message || parsed?.error || `API mengembalikan HTTP ${res.status}`);
                }
            }

            if (!imgBuf || imgBuf.length < 100) {
                throw new Error('Gambar poster hasil dari API kosong.');
            }

            await Dinz.sendMessage(m.chat, {
                image: imgBuf,
                caption:
                    `\`🎨 AUVALYS POSTER\`\n` +
                    `> ◦ *Mode Layer :* ${mode}\n` +
                    `> ◦ *Lagu (${songsList.length}) :* ${songsList.join(' • ')}`
            }, { quoted: m });

            addLimit(m.sender, isCreator);
            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
        } catch (err) {
            console.error('[AuvalysPoster]', err?.message || err);
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
            return Reply(`❌ Gagal membuat Auvalys Poster: ${err?.message || err}`);
        }
        return true;
    }
};
