const axios = require('axios');

function parseChannelPostUrl(url) {
    const m = String(url || '').match(/whatsapp\.com\/channel\/([A-Za-z0-9_-]+)\/(\d+)/i);
    if (!m) return null;
    return { inviteCode: m[1], serverId: m[2] };
}

module.exports = {
    name: 'reactch',
    category: 'channel',
    menuCommands: ['reactch', 'rch'],
    commands: ['reactch', 'rch', 'reactchannel'],

    async execute(ctx) {
        const { Dinz, m, text, command, isCreator, Reply, checkLimit, addLimit, usedPrefix = '.' } = ctx;
        if (checkLimit(m.sender, isCreator)) return Reply(global.mess.limit);

        const p = usedPrefix || '.';
        const cmd = command || 'rch';

        if (!text || !text.trim()) {
            return Reply(
                `❌ *Format Salah!*\n\nContoh:\n> ${p}${cmd} https://whatsapp.com/channel/0029Vb8SClgHQbRwhvyMDo0m/153 👍`
            );
        }

        const parts = text.trim().split(/\s+/);
        const url = parts[0];
        const reaction = parts.slice(1).join(' ').trim() || '👍';

        if (!url.includes('whatsapp.com/channel/')) {
            return Reply('❌ URL harus berupa link pesan WhatsApp Channel yang valid.');
        }

        await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});

        try {
            let sentVia = 'API rchv2';
            const apiUrl = `https://api-cloud.my.id/tools/rchv2?link=${encodeURIComponent(url)}&emoji=${encodeURIComponent(reaction)}`;

            try {
                const res = await axios.get(apiUrl, {
                    timeout: 25000,
                    headers: { 'User-Agent': 'Mozilla/5.0' },
                    validateStatus: () => true
                });
                const json = res.data || {};
                if (!json.status && json.status !== 200 && !json.success) {
                    throw new Error(json.message || json.msg || `HTTP ${res.status}`);
                }
            } catch (apiErr) {
                const parsed = parseChannelPostUrl(url);
                if (parsed && typeof Dinz.newsletterMetadata === 'function' && typeof Dinz.newsletterReactMessage === 'function') {
                    const meta = await Dinz.newsletterMetadata('invite', parsed.inviteCode);
                    const chJid = meta?.id;
                    if (!chJid) throw apiErr;
                    await Dinz.newsletterReactMessage(chJid, parsed.serverId, reaction);
                    sentVia = 'Baileys Native';
                } else {
                    throw apiErr;
                }
            }

            addLimit(m.sender, isCreator);
            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            return Reply(
                `✅ *Reaction berhasil dikirim!*\n\n` +
                `💬 Reaction : ${reaction}\n` +
                `📢 Channel : WhatsApp Channel\n` +
                `📝 Status : Berhasil mengirim react ke pesan channel (${sentVia})`
            );
        } catch (error) {
            console.error('RCH Plugin Error:', error?.message || error);
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
            return Reply(`❌ *GAGAL*\n\n> ${error?.message || error}`);
        }
    }
};
