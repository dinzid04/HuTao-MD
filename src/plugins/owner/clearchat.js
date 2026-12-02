/**
 * Clear Chat Manager (Owner Only)
 * Support: current chat, per kontak, per grup, allkontak, allgrup, all!
 */

function normalizePhoneJid(raw) {
    const digits = String(raw || '').replace(/[^0-9]/g, '');
    if (!digits || digits.length < 7) return '';
    return `${digits}@s.whatsapp.net`;
}

async function clearSingleJid(Dinz, jid, fallbackKey = null) {
    if (!jid) return false;
    const lastKey = fallbackKey || { remoteJid: jid, fromMe: true, id: `CC_${Date.now()}` };
    const ts = Math.floor(Date.now() / 1000);
    await Dinz.chatModify(
        {
            delete: true,
            lastMessages: [{ key: lastKey, messageTimestamp: ts }]
        },
        jid
    );
    return true;
}

function collectKnownPrivateJids(store) {
    const set = new Set();
    if (store?.chats) {
        const chats = typeof store.chats.all === 'function' ? store.chats.all() : Object.values(store.chats || {});
        for (const c of chats) {
            const id = c?.id || '';
            if (id.endsWith('@s.whatsapp.net')) set.add(id);
        }
    }
    if (store?.messages) {
        for (const jid of Object.keys(store.messages)) {
            if (jid.endsWith('@s.whatsapp.net')) set.add(jid);
        }
    }
    if (global.db?.users) {
        for (const jid of Object.keys(global.db.users)) {
            if (jid.endsWith('@s.whatsapp.net')) set.add(jid);
        }
    }
    // Jangan hapus chat ke nomor bot sendiri
    const botNum = String(DinzBotNumber() || '').replace(/[^0-9]/g, '');
    if (botNum) set.delete(`${botNum}@s.whatsapp.net`);
    return [...set];
}

function DinzBotNumber() {
    return String(global.socket?.user?.id || '').split(':')[0].split('@')[0];
}

module.exports = {
    name: 'clearchat',
    category: 'owner',
    isOwner: true,
    menuCommands: ['clearchat 🅞'],
    commands: ['clearchat', 'clearc', 'hapuschat'],

    async execute(ctx) {
        const { Dinz, m, store, args, isCreator, Reply, usedPrefix = '.' } = ctx;
        if (!isCreator) return Reply(global.mess.owner);

        const sub = String(args[0] || '').toLowerCase();

        if (sub === 'help' || sub === 'info') {
            return Reply(
                `🧹 *Clear Chat Manager (Owner)*\n` +
                `> ◦ \`${usedPrefix}clearchat\` — Bersihkan chat saat ini\n` +
                `> ◦ \`${usedPrefix}clearchat kontak <628xxx/@tag/reply>\` — Per kontak\n` +
                `> ◦ \`${usedPrefix}clearchat grup [jid]\` — Per grup (default grup ini)\n` +
                `> ◦ \`${usedPrefix}clearchat allkontak\` — Semua kontak pribadi\n` +
                `> ◦ \`${usedPrefix}clearchat allgrup\` — Semua grup\n` +
                `> ◦ \`${usedPrefix}clearchat all\` — Semua kontak & semua grup`
            );
        }

        await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});

        try {
            // 1. Clear chat saat ini
            if (!sub || sub === 'ini' || sub === 'here') {
                await clearSingleJid(Dinz, m.chat, m.key);
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                return Reply(`✅ Chat ini (\`${m.chat}\`) berhasil dibersihkan!`);
            }

            // 2. Per kontak
            if (['kontak', 'pc', 'user', 'private'].includes(sub)) {
                const mentioned = m.mentionedJid?.[0] || m.quoted?.sender || '';
                const target = args[1] ? normalizePhoneJid(args[1]) : (mentioned ? normalizePhoneJid(mentioned) : '');
                if (!target) {
                    return Reply(`🧹 Contoh: \`${usedPrefix}clearchat kontak 6281234567890\` (atau reply/tag target).`);
                }
                await clearSingleJid(Dinz, target);
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                return Reply(`✅ Chat kontak \`${target}\` berhasil dibersihkan!`);
            }

            // 3. Per grup
            if (['grup', 'group', 'gc'].includes(sub)) {
                let target = String(args[1] || '').trim();
                if (!target) target = m.chat.endsWith('@g.us') ? m.chat : '';
                if (target && !target.endsWith('@g.us')) target = `${target}@g.us`;
                if (!target) {
                    return Reply(`🧹 Jalankan di dalam grup atau masukkan JID grup:\n> \`${usedPrefix}clearchat grup 120363xxx@g.us\``);
                }
                await clearSingleJid(Dinz, target, target === m.chat ? m.key : null);
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                return Reply(`✅ Chat grup \`${target}\` berhasil dibersihkan!`);
            }

            // 4. Bulk: allkontak / allgrup / all
            let targets = [];
            let modeLabel = '';

            if (['allkontak', 'allpc', 'semuakontak'].includes(sub)) {
                targets = collectKnownPrivateJids(store);
                modeLabel = 'Semua Kontak Pribadi';
            } else if (['allgrup', 'allgc', 'semuagrup', 'allgroup'].includes(sub)) {
                const groups = typeof Dinz.groupFetchAllParticipating === 'function'
                    ? Object.keys(await Dinz.groupFetchAllParticipating().catch(() => ({})))
                    : [];
                targets = groups;
                modeLabel = 'Semua Grup';
            } else if (['all', 'semua'].includes(sub)) {
                const privs = collectKnownPrivateJids(store);
                const groups = typeof Dinz.groupFetchAllParticipating === 'function'
                    ? Object.keys(await Dinz.groupFetchAllParticipating().catch(() => ({})))
                    : [];
                targets = [...new Set([...privs, ...groups])];
                modeLabel = 'Semua Kontak & Semua Grup';
            } else {
                // Jika owner langsung ketik .clearchat 628xxx atau .clearchat 120363xxx@g.us
                const direct = sub.endsWith('@g.us') ? sub : normalizePhoneJid(sub);
                if (!direct) {
                    return Reply(`🧹 Mode tidak dikenal. Ketik \`${usedPrefix}clearchat help\` untuk panduan.`);
                }
                await clearSingleJid(Dinz, direct);
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                return Reply(`✅ Chat \`${direct}\` berhasil dibersihkan!`);
            }

            if (!targets.length) {
                await Dinz.sendMessage(m.chat, { react: { text: '⚠️', key: m.key } }).catch(() => {});
                return Reply(`⚠️ Tidak ada target chat ditemukan untuk *${modeLabel}*.`);
            }

            await Reply(`🧹 Mulai membersihkan *${targets.length}* chat (*${modeLabel}*)... Mohon tunggu.`);

            let ok = 0;
            let fail = 0;
            for (const jid of targets) {
                try {
                    await clearSingleJid(Dinz, jid);
                    ok++;
                } catch (_) {
                    fail++;
                }
                await new Promise((r) => setTimeout(r, 250));
            }

            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            return Reply(
                `✅ *Clear Chat Selesai (${modeLabel})*\n` +
                `> ◦ *Berhasil :* ${ok} chat\n` +
                `> ◦ *Gagal :* ${fail} chat`
            );
        } catch (err) {
            console.error('[clearchat]', err?.message || err);
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
            return Reply(`❌ Gagal menjalankan clearchat:\n> ${err?.message || err}`);
        }
    }
};
