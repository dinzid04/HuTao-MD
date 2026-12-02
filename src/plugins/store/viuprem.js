/**
 * Viu Premium Account Sharing via Snowping API (Verified Live Schema)
 * Endpoint: https://api.snowping.cfd/api/premium/viu?action=get&seed=<user>
 */

const axios = require('axios');

module.exports = {
    name: 'viuprem',
    category: 'store',
    isPremium: true,
    menuCommands: ['viuprem 🅟'],
    commands: ['viuprem', 'akunviu', 'viuakun'],

    async execute(ctx) {
        const { Dinz, m, text, isCreator, isPrem, Reply, checkLimit, addLimit } = ctx;
        if (!isCreator && !isPrem) return Reply(global.mess.prem);
        if (checkLimit(m.sender, isCreator)) return Reply(global.mess.limit);

        await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});

        try {
            const seed = String(text || '').trim() || String(m.sender || `user_${Date.now()}`);
            const res = await axios.get('https://api.snowping.cfd/api/premium/viu', {
                params: { action: 'get', seed },
                timeout: 30000,
                validateStatus: () => true
            });
            const data = res.data || {};
            if (res.status !== 200 || data.status === false || !data.result) {
                throw new Error(data.error || data.message || `API mengembalikan HTTP ${res.status}`);
            }

            const result = data.result || {};
            const email = result.email || result.username || '-';
            const password = result.password || result.pass || '-';
            const deviceId = result.device_id || '-';
            const infoMsg = result.message || '';

            const caption =
                `\`🎬 AKUN VIU PREMIUM\`\n` +
                `> ◦ *Email :* \`${email}\`\n` +
                `> ◦ *Password :* \`${password}\`\n` +
                `> ◦ *Device ID :* \`${deviceId}\`\n` +
                `${infoMsg ? `> ◦ *Info :* ${infoMsg}\n` : ''}` +
                `> ⚠️ Akun sharing — dilarang mengubah password agar semua pengguna tetap bisa login.`;

            await Reply(caption);
            addLimit(m.sender, isCreator);
            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
        } catch (err) {
            console.error('[viuprem]', err?.message || err);
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
            return Reply(`❌ Gagal mengambil akun VIU Premium:\n> ${err?.message || err}`);
        }
        return true;
    }
};
