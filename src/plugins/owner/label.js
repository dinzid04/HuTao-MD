const { proto } = require('@whiskeysockets/baileys');

const MAX_LABEL = 30;
const INVALID_CHARS = /[^\p{L}\p{N} ]/gu;
const ADMIN_FLAG = /(^|\s)--admin(?=\s|$)/gi;
const LABEL_CHANGE_TYPE = proto?.Message?.ProtocolMessage?.Type?.GROUP_MEMBER_LABEL_CHANGE ?? 30;

function cleanLabel(s) {
    return String(s || '')
        .replace(/https?:\/\/\S+/gi, '')
        .replace(INVALID_CHARS, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, MAX_LABEL)
        .trim();
}

module.exports = {
    name: 'label',
    category: 'owner',
    menuCommands: ['label'],
    commands: ['label', 'setlabel', 'botlabel', 'membertag'],

    async execute(ctx) {
        const { Dinz, m, text, command, isCreator, Reply, usedPrefix = '.' } = ctx;
        if (!isCreator) return Reply(global.mess.owner);
        if (!m.isGroup) return Reply('❌ Perintah ini hanya bisa digunakan di dalam *Grup WhatsApp*.');

        const raw = String(text || '').trim();
        const p = `${usedPrefix || '.'}${command || 'label'}`;

        if (!raw) {
            return Reply(
                `*🏷️ FORMAT PENGGUNAAN LABEL BOT GRUP:*\n` +
                `> \`${p} <teks>\` → set tag anggota bot\n` +
                `> \`${p} <teks> --admin\` → set tag + tampilkan badge Admin\n` +
                `> \`${p} --admin\` → hanya badge Admin (tag kosong)\n` +
                `> \`${p} hapus\` → hapus tag bot\n\n` +
                `Contoh:\n> \`${p} Official Bot --admin\``
            );
        }

        const wantAdmin = Boolean(raw.match(ADMIN_FLAG));
        const rest = raw.replace(ADMIN_FLAG, ' ').trim();
        const isDelete = !wantAdmin && /^(hapus|delete|del|off|reset)$/i.test(rest);
        const label = isDelete ? '' : cleanLabel(rest);

        if (!isDelete && !label && !wantAdmin) {
            return Reply('❌ Tag tidak valid. Gunakan huruf/angka saja (maks 30 karakter), tanpa link atau simbol.');
        }

        try {
            const payloadObj = {
                protocolMessage: {
                    type: LABEL_CHANGE_TYPE,
                    memberLabel: {
                        label,
                        labelTimestamp: Math.floor(Date.now() / 1000),
                        ...(wantAdmin ? { showAdminBadge: true } : {})
                    }
                }
            };
            const msg = proto.Message.fromObject(payloadObj);
            const ml = msg.protocolMessage?.memberLabel;
            if (!ml) {
                throw new Error('Proto Baileys yang terpasang belum mendukung field memberLabel.');
            }
            if (wantAdmin && ml.showAdminBadge !== true) {
                throw new Error('Proto Baileys belum mendukung field showAdminBadge.');
            }

            await Dinz.relayMessage(m.chat, msg, {
                AI: false,
                additionalNodes: [{
                    tag: 'meta',
                    attrs: {
                        tag_reason: isDelete ? 'user_delete' : 'user_update',
                        appdata: 'member_tag'
                    },
                    content: undefined
                }]
            });

            await Dinz.sendMessage(m.chat, { react: { text: isDelete ? '🗑️' : '🏷️', key: m.key } }).catch(() => {});

            let replyMsg = isDelete
                ? '🗑️ Permintaan hapus tag bot berhasil dikirim.'
                : `🏷️ Tag bot diset: ${label ? `*${label}*` : '_(kosong)_'}${wantAdmin ? '\n🛡️ Tanda Admin: *aktif*' : ''}`;
            if (wantAdmin && !m.isBotAdmin) {
                replyMsg += '\n\n⚠️ Catatan: bot belum jadi admin di grup ini, badge Admin mungkin tidak muncul.';
            }
            return Reply(replyMsg);
        } catch (err) {
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
            return Reply(`❌ Gagal mengubah tag bot: ${err?.message || err}`);
        }
    }
};
