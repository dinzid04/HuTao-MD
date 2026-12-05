module.exports = {
    name: 'ssweb',
    category: 'tools',
    commands: ['ssweb', 'screenshotweb', 'ss'],

    async execute(ctx) {
        const { Dinz, m, command, text, isCreator, Reply, axios, checkLimit, addLimit } = ctx;

        if (checkLimit(m.sender, isCreator)) return Reply(global.mess.limit);

        let targetUrl = text || m.quoted?.text || m.quoted?.conversation || '';
        if (!targetUrl || targetUrl.trim().length === 0) {
            return Reply(`\`⌜ Screenshot Web ⌟\`\n> ◦ *Format :* ${command} url`);
        }

        targetUrl = targetUrl.trim();
        if (!/^https?:\/\//i.test(targetUrl)) {
            targetUrl = `https://${targetUrl}`;
        }

        await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
        Reply(global.mess.wait);

        const baseUrl = global.apiDinz;
        const apiKey = global.ApikeyDinz;
        const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

        const isValidImageBuffer = (buf) => {
            if (!Buffer.isBuffer(buf) || buf.length < 1500) return false;
            const head = buf.subarray(0, 12);
            const isPng = head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47;
            const isJpg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
            const isWebp = head.subarray(0, 4).toString('ascii') === 'RIFF' && head.subarray(8, 12).toString('ascii') === 'WEBP';
            return isPng || isJpg || isWebp;
        };

        const providers = [
            // 1. Primary API Dinz
            async () => {
                if (!baseUrl) throw new Error('apiDinz kosong');
                const res = await axios.get(`${baseUrl}/tools/ssweb?apikey=${apiKey}&url=${encodeURIComponent(targetUrl)}`, { timeout: 25000 });
                const imgUrl = res.data?.result || res.data?.url || res.data?.data;
                if (!imgUrl || typeof imgUrl !== 'string') throw new Error('apiDinz tidak mengembalikan URL');
                const imgRes = await axios.get(imgUrl, { responseType: 'arraybuffer', timeout: 25000, headers: { 'User-Agent': UA } });
                const buf = Buffer.from(imgRes.data);
                if (!isValidImageBuffer(buf)) throw new Error('Respon bukan gambar valid');
                return buf;
            },
            // 2. Fallback Microlink Screenshot API (gratis & stabil)
            async () => {
                const res = await axios.get(`https://api.microlink.io/?url=${encodeURIComponent(targetUrl)}&screenshot=true&meta=false`, {
                    timeout: 30000,
                    headers: { 'User-Agent': UA }
                });
                const imgUrl = res.data?.data?.screenshot?.url;
                if (!imgUrl) throw new Error('Microlink tidak mengembalikan screenshot');
                const imgRes = await axios.get(imgUrl, { responseType: 'arraybuffer', timeout: 25000, headers: { 'User-Agent': UA } });
                const buf = Buffer.from(imgRes.data);
                if (!isValidImageBuffer(buf)) throw new Error('Screenshot Microlink tidak valid');
                return buf;
            },
            // 3. Fallback Thum.io
            async () => {
                const imgRes = await axios.get(`https://image.thum.io/get/width/1280/crop/720/noanimate/${targetUrl}`, {
                    responseType: 'arraybuffer',
                    timeout: 30000,
                    headers: { 'User-Agent': UA }
                });
                const buf = Buffer.from(imgRes.data);
                if (!isValidImageBuffer(buf)) throw new Error('Thum.io tidak mengembalikan gambar valid');
                return buf;
            },
            // 4. Fallback WordPress mShots
            async () => {
                const imgRes = await axios.get(`https://s0.wp.com/mshots/v1/${encodeURIComponent(targetUrl)}?w=1280&h=720`, {
                    responseType: 'arraybuffer',
                    timeout: 30000,
                    headers: { 'User-Agent': UA }
                });
                const buf = Buffer.from(imgRes.data);
                if (!isValidImageBuffer(buf)) throw new Error('mShots tidak mengembalikan gambar valid');
                return buf;
            }
        ];

        try {
            let finalBuffer = null;
            let lastErr = null;
            for (const fn of providers) {
                try {
                    const buf = await fn();
                    if (isValidImageBuffer(buf)) {
                        finalBuffer = buf;
                        break;
                    }
                } catch (e) {
                    lastErr = e;
                }
            }

            if (!finalBuffer) {
                throw new Error(lastErr?.message || 'Semua server screenshot sedang sibuk.');
            }

            await Dinz.sendMessage(m.chat, {
                image: finalBuffer,
                caption: `\`⌜ Screenshot Website ⌟\`\n> ◦ *URL :* ${targetUrl}`
            }, { quoted: m });

            addLimit(m.sender, isCreator);
            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
        } catch (err) {
            console.error('SSWeb error:', err?.message || err);
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
            Reply(`❌ Gagal mengambil screenshot website: ${err.response?.data?.error || err.message}`);
        }
        return true;
    }
};
