const axios = require('axios');
const FormData = require('form-data');
const { uploadUniversalTourl } = require('../../services/uploader');

module.exports = {
    name: 'hd',
    category: 'maker',
    commands: ['hd', 'remini', 'upscale'],

    async execute(ctx) {
        const { Dinz, m, args, command, usedPrefix = '.', isCreator, Reply, checkLimit, addLimit, upscaleImage } = ctx;

        if (checkLimit(m.sender, isCreator)) return Reply(global.mess.limit);

        const q = m.quoted ? m.quoted : m;
        const mime = (q.msg || q).mimetype || (q.m || q).mimetype || '';
        if (!/image/i.test(mime)) {
            return Reply(`Kirim atau reply gambar dengan caption ${usedPrefix + command} (Opsional: tambahkan angka 2 atau 4 untuk resolusi, contoh: ${usedPrefix + command} 4)`);
        }

        await Dinz.sendMessage(m.chat, { react: { text: '⚙️', key: m.key } }).catch(() => {});

        try {
            const mediaBuffer = await q.download();
            if (!mediaBuffer || !mediaBuffer.length) {
                throw new Error('Gagal mengunduh gambar.');
            }

            const rawScale = String(args[0] || '').toLowerCase().replace(/x$/i, '');
            const scale = ['2', '4'].includes(rawScale) ? rawScale : '2';

            // 1. Primary: iLoveIMG Upscale (default baru, support 2x & 4x)
            try {
                const html = await axios.get('https://www.iloveimg.com/upscale-image', { timeout: 20000 }).then((r) => r.data);
                const tokenMatch = String(html).match(/"token":"(eyJ[^"]+)"/);
                const taskMatch = String(html).match(/ilovepdfConfig\.taskId\s*=\s*'([^']+)'/);
                if (!tokenMatch || !taskMatch) throw new Error('ErrorToken');

                const token = tokenMatch[1];
                const task = taskMatch[1];

                const formUpload = new FormData();
                formUpload.append('name', 'image.jpg');
                formUpload.append('chunk', '0');
                formUpload.append('chunks', '1');
                formUpload.append('task', task);
                formUpload.append('preview', '1');
                formUpload.append('v', 'web.0');
                formUpload.append('file', mediaBuffer, {
                    filename: 'image.jpg',
                    contentType: 'image/jpeg'
                });

                const uploadRes = await axios.post('https://api29g.iloveimg.com/v1/upload', formUpload, {
                    headers: {
                        ...formUpload.getHeaders(),
                        Authorization: `Bearer ${token}`,
                        Origin: 'https://www.iloveimg.com',
                        Referer: 'https://www.iloveimg.com/'
                    },
                    timeout: 30000
                });

                const serverFilename = uploadRes.data?.server_filename;
                if (!serverFilename) throw new Error('ErrorServerFilename');

                const formUpscale = new FormData();
                formUpscale.append('task', task);
                formUpscale.append('server_filename', serverFilename);
                formUpscale.append('scale', scale);

                const upscaleRes = await axios.post('https://api29g.iloveimg.com/v1/upscale', formUpscale, {
                    headers: {
                        ...formUpscale.getHeaders(),
                        Authorization: `Bearer ${token}`,
                        Origin: 'https://www.iloveimg.com',
                        Referer: 'https://www.iloveimg.com/'
                    },
                    responseType: 'arraybuffer',
                    timeout: 60000
                });

                const resultBuffer = Buffer.from(upscaleRes.data);
                if (!resultBuffer.length) throw new Error('EmptyUpscaleBuffer');

                await Dinz.sendMessage(m.chat, {
                    image: resultBuffer,
                    caption: `✅ *ꜱᴜᴋꜱᴇꜱ ᴍᴇɴᴊᴇʀɴɪʜᴋᴀɴ ɢᴀᴍʙᴀʀ*\n\n✨ ꜱᴋᴀʟᴀ : ${scale}x`
                }, { quoted: m });

                addLimit(m.sender, isCreator);
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                return true;
            } catch (ePrimary) {
                // 2. Fallback 1 & 2: Upload via DinzID CDN default -> Catbox -> Tmpfiles -> ... -> Uguu terakhir
                let urlImage = null;
                try {
                    const up = await uploadUniversalTourl(mediaBuffer, mime || 'image/jpeg', `hd_${Date.now()}.jpg`);
                    urlImage = up?.url || null;
                } catch (_) {}

                if (urlImage) {
                    // Fallback 1: Siputzx Upscale
                    try {
                        const { data } = await axios.get(`https://api.siputzx.my.id/api/tools/upscale?url=${encodeURIComponent(urlImage)}&scale=${scale}`, {
                            timeout: 45000
                        });
                        const resultUrl = data?.data || data?.result || data?.url;
                        if (!resultUrl || typeof resultUrl !== 'string') throw new Error('ErrorSiputzx');

                        await Dinz.sendMessage(m.chat, {
                            image: { url: resultUrl },
                            caption: `✅ *ꜱᴜᴋꜱᴇꜱ ᴍᴇɴᴊᴇʀɴɪʜᴋᴀɴ ɢᴀᴍʙᴀʀ*\n\n✨ ꜱᴋᴀʟᴀ : ${scale}x`
                        }, { quoted: m });

                        addLimit(m.sender, isCreator);
                        await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                        return true;
                    } catch (_) {
                        // Fallback 2: api-faa hdv4
                        try {
                            const { data } = await axios.get(`https://api-faa.my.id/faa/hdv4?image=${encodeURIComponent(urlImage)}`, {
                                timeout: 45000
                            });
                            if (!data?.status || !data?.result?.image_upscaled) throw new Error('ErrorFaa');

                            await Dinz.sendMessage(m.chat, {
                                image: { url: data.result.image_upscaled },
                                caption: `✅ *ꜱᴜᴋꜱᴇꜱ ᴍᴇɴᴊᴇʀɴɪʜᴋᴀɴ ɢᴀᴍʙᴀʀ*\n\n✨ ꜱᴋᴀʟᴀ : ᴀᴜᴛᴏ`
                            }, { quoted: m });

                            addLimit(m.sender, isCreator);
                            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                            return true;
                        } catch (_) {}
                    }
                }

                // 3. Fallback Terakhir: Engine HD bawaan sebelumnya (upscaleImage)
                if (typeof upscaleImage === 'function') {
                    const upscaledBuffer = await upscaleImage(mediaBuffer, Number(scale));
                    await Dinz.sendMessage(m.chat, {
                        image: upscaledBuffer,
                        caption: `✅ *ꜱᴜᴋꜱᴇꜱ ᴍᴇɴᴊᴇʀɴɪʜᴋᴀɴ ɢᴀᴍʙᴀʀ*\n\n✨ ꜱᴋᴀʟᴀ : ${scale}x (Fallback)`
                    }, { quoted: m });

                    addLimit(m.sender, isCreator);
                    await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                    return true;
                }

                throw ePrimary;
            }
        } catch (e) {
            console.error('HD Upscale Error:', e?.message || e);
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
            return Reply('❌ ᴛᴇʀᴊᴀᴅɪ ᴋᴇꜱᴀʟᴀʜᴀɴ ꜱᴀᴀᴛ ᴍᴇᴍᴘʀᴏꜱᴇꜱ ɢᴀᴍʙᴀʀ.');
        }
    }
};
