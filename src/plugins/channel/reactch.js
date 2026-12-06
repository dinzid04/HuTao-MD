const axios = require('axios');

function parseChannelPostUrl(rawUrl) {
    const m = String(rawUrl || '').match(/whatsapp\.com\/channel\/([A-Za-z0-9_-]+)\/(\d+)/i);
    if (!m) return null;
    return {
        inviteCode: m[1],
        serverId: m[2],
        cleanUrl: `https://whatsapp.com/channel/${m[1]}/${m[2]}`
    };
}

function safeJsonParse(val) {
    if (val && typeof val === 'object') return val;
    try { return JSON.parse(String(val || '')); } catch (_) { return null; }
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
        const rawUrl = parts[0];
        const rawEmojis = parts.slice(1).join(' ').trim() || '👍';
        const parsed = parseChannelPostUrl(rawUrl);

        if (!parsed) {
            return Reply('❌ URL harus berupa link pesan WhatsApp Channel yang valid (contoh: `https://whatsapp.com/channel/0029Vb.../153`).');
        }

        const emojiList = rawEmojis.split(/[,]+/).map((e) => e.trim()).filter(Boolean);
        const primaryEmoji = emojiList[0] || '👍';

        await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});

        try {
            let sentVia = 'API rchv2';
            const apiUrl = `https://api-cloud.my.id/tools/rchv2?link=${encodeURIComponent(parsed.cleanUrl)}&emoji=${encodeURIComponent(rawEmojis)}`;

            try {
                const res = await axios.get(apiUrl, {
                    timeout: 25000,
                    headers: { 'User-Agent': 'Mozilla/5.0' },
                    responseType: 'text',
                    validateStatus: () => true
                });
                const json = safeJsonParse(res.data);
                if (!json) {
                    throw new Error(`Respon API bukan JSON valid (HTTP ${res.status})`);
                }
                if (!json.status && json.status !== 200 && !json.success) {
                    throw new Error(json.error || json.message || json.msg || `API menolak request (HTTP ${res.status})`);
                }
            } catch (apiErr) {
                if (typeof Dinz.newsletterMetadata === 'function' && typeof Dinz.newsletterReactMessage === 'function') {
                    let meta = null;
                    try {
                        meta = await Dinz.newsletterMetadata('invite', parsed.inviteCode);
                    } catch (metaErr) {
                        throw new Error(`${apiErr.message} | Fallback Baileys gagal: ${metaErr?.message || 'Channel tidak ditemukan'}`);
                    }
                    const chJid = meta?.id;
                    if (!chJid) throw apiErr;
                    await Dinz.newsletterReactMessage(chJid, parsed.serverId, primaryEmoji);
                    sentVia = 'Baileys Native';
                } else {
                    throw apiErr;
                }
            }

            addLimit(m.sender, isCreator);
            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            return Reply(
                `✅ *Reaction berhasil dikirim!*\n\n` +
                `💬 Reaction : ${sentVia === 'Baileys Native' ? primaryEmoji : rawEmojis}\n` +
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
