/**
 * Blue Archive Logo Maker (Ported from SC Mornye)
 * Command: .balogo <teks kiri> & <teks kanan>
 */

const axios = require('axios');

module.exports = {
    name: 'balogo',
    category: 'maker',
    menuCommands: ['balogo'],
    commands: ['balogo', 'bluearchivelogo'],

    async execute(ctx) {
        const { Dinz, m, text, isCreator, Reply, checkLimit, addLimit, usedPrefix = '.' } = ctx;
        if (checkLimit(m.sender, isCreator)) return Reply(global.mess.limit);

        const input = String(text || '').trim();
        const parts = input.split(/[&,|]/).map((s) => s.trim()).filter(Boolean);
        if (parts.length < 2) {
            return Reply(
                `🎮 *Blue Archive Logo Maker*\n` +
                `> Masukkan 2 teks dipisah \`&\` atau \`|\`\n` +
                `> Contoh: \`${usedPrefix}balogo HuTao & MD\``
            );
        }

        await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});

        try {
            const url = `https://api.nexray.web.id/maker/balogo?text=${encodeURIComponent(`${parts[0]} ${parts[1]}`)}`;
            const res = await axios.get(url, { responseType: 'arraybuffer', timeout: 30000 });
            const buf = Buffer.from(res.data || '');
            if (!buf.length) throw new Error('API mengembalikan gambar kosong.');

            await Dinz.sendMessage(
                m.chat,
                { image: buf, caption: `🎮 *Blue Archive Logo:* ${parts[0]} ${parts[1]}` },
                { quoted: m }
            );
            addLimit(m.sender, isCreator);
            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
        } catch (err) {
            console.error('[balogo]', err?.message || err);
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
            return Reply(`❌ Gagal membuat Blue Archive Logo:\n> ${err?.message || err}`);
        }
        return true;
    }
};
