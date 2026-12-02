/**
 * React Channel WhatsApp (Ported from SC Mornye + Native Baileys Fallback)
 * Commands: .reactch <url pesan channel> <emoji>, .rch <url> <emoji>
 */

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
    commands: ['reactch', 'rch'],

    async execute(ctx) {
        const { Dinz, m, text, command, isCreator, Reply, checkLimit, addLimit, usedPrefix = '.' } = ctx;
        if (checkLimit(m.sender, isCreator)) return Reply(global.mess.limit);

        const p = usedPrefix || '.';
        const cmd = command || 'reactch';

        if (!text || !text.trim()) {
            return Reply(
                `📢 *React Saluran WhatsApp*\n` +
                `> Contoh: \`${p}${cmd} https://whatsapp.com/channel/0029VaBOlsv002TEjlntTE2D/489 👍\``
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
            // 1. Jalur utama: API Mornye rchv2
            let sentVia = '';
            try {
                const apiUrl = `https://api-cloud.my.id/tools/rchv2?link=${encodeURIComponent(url)}&emoji=${encodeURIComponent(reaction)}`;
                const res = await axios.get(apiUrl, { timeout: 20000, validateStatus: () => true });
                const json = res.data || {};
                if (res.status === 200 && (json.status === true || json.status === 200 || json.success === true)) {
                    sentVia = 'API ReactCH';
                } else {
                    throw new Error(json.message || json.msg || `HTTP ${res.status}`);
                }
            } catch (apiErr) {
                // 2. Fallback native Baileys (newsletterReactMessage)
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
                `✅ *Reaction Channel Berhasil Dikirim!*\n` +
                `> ◦ *Reaction :* ${reaction}\n` +
                `> ◦ *Jalur :* ${sentVia}\n` +
                `> ◦ *Target :* ${url}`
            );
        } catch (err) {
            console.error('[reactch]', err?.message || err);
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
            return Reply(`❌ Gagal mengirim reaction channel:\n> ${err?.message || err}`);
        }
    }
};
