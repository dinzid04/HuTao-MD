/**
 * Anti Sticker Sound Plugin (.antistikersound / .ass)
 * - Blacklist stiker sound yang mengganggu di grup
 * - Jika ada anggota mengirim stiker yang di-blacklist & bot adalah Admin grup, stiker otomatis dihapus!
 */

const assSvc = require('../../services/antistikersound');

module.exports = {
    name: 'antistikersound',
    category: 'group',
    menuCommands: ['antistikersound', 'ass'],
    commands: ['antistikersound', 'ass', 'addstikersound', 'delstikersound', 'liststikersound'],

    async execute(ctx) {
        const { Dinz, m, command, args, isCreator, isAdmins, Reply, usedPrefix = '.' } = ctx;
        if (!m.isGroup) return Reply(global.mess.group);

        // Cek admin grup (termasuk fallback check metadata jika isAdmins tidak terisi)
        let allowed = Boolean(isCreator || isAdmins);
        if (!allowed) {
            try {
                const meta = typeof Dinz.safeGroupMetadata === 'function'
                    ? await Dinz.safeGroupMetadata(m.chat)
                    : await Dinz.groupMetadata(m.chat);
                const senderNum = String(m.sender || '').split(':')[0].split('@')[0].replace(/[^0-9]/g, '');
                allowed = (meta?.participants || []).some((p) => {
                    if (!p?.admin) return false;
                    const pid = String(p.id || '').split(':')[0].split('@')[0].replace(/[^0-9]/g, '');
                    const plid = String(p.lid || '').split(':')[0].split('@')[0].replace(/[^0-9]/g, '');
                    return senderNum && (pid === senderNum || plid === senderNum);
                });
            } catch (_) {}
        }
        if (!allowed) return Reply('❌ Hanya Admin Grup atau Owner yang bisa mengatur Anti Sticker Sound.');

        const cmd = String(command || '').toLowerCase();
        let sub = String(args[0] || '').toLowerCase();
        let restArgs = args.slice(1);
        if (cmd === 'addstikersound') { sub = 'add'; restArgs = args; }
        else if (cmd === 'delstikersound') { sub = 'del'; restArgs = args; }
        else if (cmd === 'liststikersound') { sub = 'list'; restArgs = args; }

        const cfg = assSvc.getGroupConfig(m.chat);

        if (sub === 'on' || sub === 'aktif') {
            assSvc.setEnabled(m.chat, true);
            const botAdmin = await assSvc.isBotGroupAdmin(Dinz, m.chat);
            return Reply(
                `✅ *Anti Sticker Sound AKTIF* di grup ini!\n` +
                `> ◦ Total Blacklist : ${cfg.blacklist.length} stiker\n` +
                `> ◦ Status Bot Admin : ${botAdmin ? '🟢 Admin (Siap hapus otomatis)' : '⚠️ Belum Admin (Jadikan bot Admin agar bisa hapus stiker!)'}`
            );
        }

        if (sub === 'off' || sub === 'mati') {
            assSvc.setEnabled(m.chat, false);
            return Reply('✅ *Anti Sticker Sound DIMATIKAN* di grup ini.');
        }

        if (sub === 'add' || sub === 'tambah') {
            const target = m.quoted || m;
            if (!assSvc.isStickerLikeMessage(target)) {
                return Reply(`❌ Reply stiker / stiker sound yang ingin di-blacklist dengan perintah \`${usedPrefix}ass add [nama/label]\``);
            }
            const hash = assSvc.extractStickerHash(target);
            if (!hash) {
                return Reply('❌ Gagal membaca ID/hash stiker. Pastikan kamu me-reply stiker yang valid.');
            }
            const label = restArgs.join(' ').trim();
            const res = assSvc.addBlacklistSticker(m.chat, hash, { label, addedBy: m.sender });
            const botAdmin = await assSvc.isBotGroupAdmin(Dinz, m.chat);
            if (!res.added) {
                return Reply(`ℹ️ Stiker tersebut sudah ada di blacklist (*${res.item.label}*).`);
            }
            return Reply(
                `✅ *Stiker Sound Ditambahkan ke Blacklist!*\n` +
                `> ◦ Label : *${res.item.label}*\n` +
                `> ◦ Hash : \`${res.item.hash.slice(0, 18)}...\`\n` +
                `> ◦ Total Blacklist : ${res.total} stiker\n` +
                `> ◦ Status : 🟢 Auto-Hapus Aktif${botAdmin ? '' : ' (⚠️ Jadikan bot Admin agar bisa menghapus!)'}`
            );
        }

        if (sub === 'del' || sub === 'hapus' || sub === 'remove') {
            let key = restArgs[0] || '';
            if (!key && m.quoted && assSvc.isStickerLikeMessage(m.quoted)) {
                key = assSvc.extractStickerHash(m.quoted);
            }
            if (!key) {
                return Reply(`❌ Format: \`${usedPrefix}ass del <nomor>\` (lihat nomor di \`${usedPrefix}ass list\`) atau reply stiker yang ingin dihapus dari blacklist.`);
            }
            const res = assSvc.removeBlacklistSticker(m.chat, key);
            if (!res.removed) return Reply('❌ Stiker tidak ditemukan di daftar blacklist.');
            return Reply(`✅ Stiker *${res.item.label}* berhasil dihapus dari blacklist (sisa ${res.total} stiker).`);
        }

        if (sub === 'clear' || sub === 'reset') {
            const count = assSvc.clearBlacklist(m.chat);
            return Reply(`🗑️ Berhasil mengosongkan ${count} stiker dari blacklist grup ini.`);
        }

        if (sub === 'list') {
            if (!cfg.blacklist.length) {
                return Reply(`📋 Daftar blacklist Anti Sticker Sound grup ini masih kosong.\n> Tambah dengan reply stiker: \`${usedPrefix}ass add [nama]\``);
            }
            const lines = cfg.blacklist.map((x, i) => `> ${i + 1}. *${x.label}* (\`${x.hash.slice(0, 14)}...\`)`).join('\n');
            return Reply(
                `\`🔇 DAFTAR BLACKLIST STICKER SOUND (${cfg.blacklist.length})\`\n\n` +
                `${lines}\n\n` +
                `> Hapus: \`${usedPrefix}ass del <nomor>\` atau reply stikernya.`
            );
        }

        const botAdmin = await assSvc.isBotGroupAdmin(Dinz, m.chat);
        return Reply(
            `\`🔇 ANTI STICKER SOUND (.ass)\`\n\n` +
            `> ◦ *Status :* ${cfg.enabled ? '🟢 AKTIF' : '🔴 NONAKTIF'}\n` +
            `> ◦ *Bot Admin :* ${botAdmin ? '🟢 Ya' : '⚠️ Belum Admin'}\n` +
            `> ◦ *Total Blacklist :* ${cfg.blacklist.length} stiker\n\n` +
            `*Perintah:*\n` +
            `> ◦ \`${usedPrefix}ass add [nama]\` (Reply stiker sound yg mau diblokir)\n` +
            `> ◦ \`${usedPrefix}ass del <nomor>\` / reply stiker\n` +
            `> ◦ \`${usedPrefix}ass list\` (Lihat daftar blacklist)\n` +
            `> ◦ \`${usedPrefix}ass on\` / \`${usedPrefix}ass off\`\n` +
            `> ◦ \`${usedPrefix}ass clear\` (Kosongkan blacklist)`
        );
    }
};
