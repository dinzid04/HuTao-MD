/**
 * bratvid2 / Brat2 + Animated Sticker Version (HuTao - MD)
 * API: https://apiii-xrina.my.id/maker/bratvid2
 */

const fs = require('fs');
const axios = require('axios');
const { writeExifVid } = require('../../utils/exif');

module.exports = {
    name: 'brat2',
    category: 'maker',
    menuCommands: ['brat2', 'bratvid2', 'brat2s', 'sbrat2'],
    commands: ['brat2', 'bratvid2', 'brat2s', 'sbrat2', 'bratvid2s', 'bratsticker2'],

    async execute(ctx) {
        const { Dinz, m, text, command, isCreator, Reply, botCtx, checkLimit, addLimit, usedPrefix = '.' } = ctx;
        if (checkLimit(m.sender, isCreator)) return Reply(global.mess.limit);

        const cmd = String(command || '').toLowerCase();
        const rawInput = String(text || '').trim();
        const stickerFlag = /(?:^|\s)(--sticker|-s|--stiker)(?:\s|$)/i.test(rawInput);
        const asSticker = ['brat2s', 'sbrat2', 'bratvid2s', 'bratsticker2'].includes(cmd) || stickerFlag;
        const q = rawInput.replace(/(?:^|\s)(--sticker|-s|--stiker)(?=\s|$)/gi, '').trim();

        if (!q) {
            return Reply(
                `🎬 *Brat Video V2 (Video & Stiker)*\n` +
                `> Video/GIF: \`${usedPrefix}brat2 Halo dunia 🤩\`\n` +
                `> Stiker Gerak: \`${usedPrefix}brat2s Halo dunia 🤩\`\n` +
                `> Atau tambah flag: \`${usedPrefix}brat2 Halo dunia --sticker\``
            );
        }

        await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});

        try {
            const response = await axios.get('https://apiii-xrina.my.id/maker/bratvid2', {
                params: { text: q },
                responseType: 'arraybuffer',
                timeout: 180000,
                maxContentLength: 30 * 1024 * 1024
            });

            const buffer = Buffer.from(response.data);
            const mime = String(response.headers['content-type'] || '');

            if (!buffer.length || /json|html|text\//i.test(mime)) {
                throw new Error('API tidak menghasilkan video valid.');
            }

            if (asSticker) {
                const identity = botCtx?.getBotIdentity ? botCtx.getBotIdentity(Dinz) : {};
                const meta = {
                    packname: identity.packname || global.packname || 'HuTao - MD',
                    author: identity.namaOwner || global.namaOwner || 'DinzID'
                };
                const stPath = await writeExifVid(buffer, meta);
                const stBuf = fs.readFileSync(stPath);
                try { fs.unlinkSync(stPath); } catch (_) {}
                await Dinz.sendMessage(m.chat, { sticker: stBuf }, { quoted: m });
            } else {
                await Dinz.sendMessage(
                    m.chat,
                    {
                        video: buffer,
                        mimetype: 'video/mp4',
                        fileName: 'brat.mp4',
                        gifPlayback: true
                    },
                    { quoted: m }
                );
            }

            addLimit(m.sender, isCreator);
            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
        } catch (e) {
            console.error('[BRAT2 XRINA API]', e?.message || e);
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
            return Reply(`❌ Gagal membuat ${asSticker ? 'stiker ' : ''}brat2!\n> ${e?.message || e}`);
        }
        return true;
    }
};
