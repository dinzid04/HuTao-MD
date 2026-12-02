const agyBridge = require('../../services/agy-bridge');

module.exports = {
    name: 'antigravity',
    category: 'owner',
    commands: ['agy', 'antigravity', 'agyauto', 'agyfix', 'agystatus', 'agyreset'],

    async execute(ctx) {
        const { Dinz, m, command, args, text, Reply } = ctx;
        const cmd = String(command || '').toLowerCase();

        // KUNCI KETAT: Hanya untuk nomor Owner Utama (100% diblokir untuk user lain & jadibot!)
        if (!agyBridge.isAuthorizedOwner(Dinz, m, { allowSelfCmd: true })) {
            return Reply('🔒 Fitur ini terkunci khusus untuk Owner Utama saja.');
        }

        agyBridge.startResultPoller(Dinz);

        if (cmd === 'agyauto') {
            const sub = String(args[0] || '').toLowerCase();
            const cur = agyBridge.getAgySettings();
            if (sub === 'on' || sub === 'aktif' || sub === '1') {
                agyBridge.updateAgySettings({ autoChat: true });
                return Reply(
                    `✅ *Antigravity Auto-Chat: AKTIF*\n` +
                    `> ◦ *Cakupan :* ${cur.autoChatScope === 'all' ? 'DM & Grup' : 'Private Chat (DM) saja'}\n` +
                    `> ◦ Sekarang kamu bisa langsung chat teks / kirim foto / PDF / dokumen tanpa perlu ketik \`.agy\`.\n` +
                    `> ◦ Command bot (\`.menu\`, \`.ping\`, dll.) tetap berjalan normal!\n` +
                    `> ◦ Matikan kapan saja: \`.agyauto off\``
                );
            }
            if (sub === 'off' || sub === 'mati' || sub === '0') {
                agyBridge.updateAgySettings({ autoChat: false });
                return Reply(
                    `⏸️ *Antigravity Auto-Chat: NONAKTIF*\n` +
                    `> ◦ Chat biasa tidak lagi diteruskan otomatis ke Antigravity.\n` +
                    `> ◦ Kamu tetap bisa memanggil saya kapan saja dengan \`.agy <perintah>\`.\n` +
                    `> ◦ Aktifkan lagi: \`.agyauto on\``
                );
            }
            if (sub === 'dm' || sub === 'private') {
                agyBridge.updateAgySettings({ autoChat: true, autoChatScope: 'private' });
                return Reply(`✅ *Antigravity Auto-Chat: AKTIF (Private Chat / DM saja)*`);
            }
            if (sub === 'all' || sub === 'semua' || sub === 'grup' || sub === 'group') {
                agyBridge.updateAgySettings({ autoChat: true, autoChatScope: 'all' });
                return Reply(`✅ *Antigravity Auto-Chat: AKTIF (DM + Grup khusus nomor kamu)*`);
            }
            return Reply(
                `⚙️ *Pengaturan Antigravity Auto-Chat*\n` +
                `> ◦ *Status :* ${cur.autoChat ? '✅ AKTIF' : '⏸️ NONAKTIF'}\n` +
                `> ◦ *Cakupan :* ${cur.autoChatScope === 'all' ? 'DM & Grup' : 'Private Chat (DM) saja'}\n\n` +
                `*Cara pakai:*\n` +
                `• \`.agyauto on\` — aktifkan auto-chat tanpa \`.agy\`\n` +
                `• \`.agyauto off\` — matikan auto-chat (pakai \`.agy\` manual)\n` +
                `• \`.agyauto dm\` — auto-chat khusus DM (rekomendasi)\n` +
                `• \`.agyauto all\` — auto-chat di DM & Grup`
            );
        }

        if (cmd === 'agyfix') {
            const sub = String(args[0] || '').toLowerCase();
            const cur = agyBridge.getAgySettings();
            if (sub === 'on' || sub === 'aktif' || sub === '1') {
                agyBridge.updateAgySettings({ autoFix: true });
                return Reply(
                    `✅ *Antigravity Auto-Fix Error: AKTIF*\n` +
                    `> ◦ Setiap kali command bot mengalami error / gagal teknis, Antigravity akan otomatis menganalisis, memperbaiki file kode, cek syntax, dan deploy ke panel!`
                );
            }
            if (sub === 'off' || sub === 'mati' || sub === '0') {
                agyBridge.updateAgySettings({ autoFix: false });
                return Reply(`⏸️ *Antigravity Auto-Fix Error: NONAKTIF*\n> ◦ Aktifkan lagi kapan saja dengan \`.agyfix on\`.`);
            }
            return Reply(
                `🛠️ *Pengaturan Antigravity Auto-Fix Error*\n` +
                `> ◦ *Status :* ${cur.autoFix ? '✅ AKTIF' : '⏸️ NONAKTIF'}\n\n` +
                `• \`.agyfix on\` — otomatis perbaiki error command bot\n` +
                `• \`.agyfix off\` — matikan auto-fix otomatis`
            );
        }

        if (cmd === 'agyreset') {
            const enq = await agyBridge.enqueueJob({
                type: 'reset',
                prompt: 'reset conversation',
                chatJid: m.chat,
                replyToKey: m.key,
                ownerNumber: '628990936282',
                resetConversation: true
            });
            if (!enq.ok) return Reply(`❌ ${enq.error}`);
            return Reply(`🔄 Sesi percakapan Antigravity sedang di-reset ke konteks baru...`);
        }

        if (cmd === 'agystatus') {
            const cfg = agyBridge.getAgySettings();
            const hb = await agyBridge.getBridgeHeartbeat();
            const statusIcon = hb.online ? '🟢 ONLINE' : '🔴 OFFLINE';
            const detail = hb.online
                ? `Heartbeat ${hb.ageSec}d lalu • ${hb.busy ? '⏳ Sedang memproses tugas' : '✨ Standby'}`
                : (hb.reason || `Terakhir aktif ${hb.ageSec || '?'}d lalu`);
            return Reply(
                `\`⌜ ANTIGRAVITY WA BRIDGE ⌟\`\n` +
                `> ◦ *Bridge Termux :* ${statusIcon}\n` +
                `> ◦ *Status :* ${detail}\n` +
                `> ◦ *Auto-Chat :* ${cfg.autoChat ? '✅ ON' : '⏸️ OFF'} (${cfg.autoChatScope === 'all' ? 'DM + Grup' : 'DM saja'})\n` +
                `> ◦ *Auto-Fix Error :* ${cfg.autoFix ? '✅ ON' : '⏸️ OFF'}\n` +
                `> ◦ *Tugas Selesai :* ${hb.jobsCompleted || 0} berhasil / ${hb.jobsFailed || 0} gagal\n` +
                `> ◦ *Akses :* 🔒 Eksklusif Owner (\`628990936282\`)\n\n` +
                `*Command:*\n` +
                `• \`.agy <perintah>\` — perintah manual (+ foto/PDF/file)\n` +
                `• \`.agyauto on/off\` — toggle otomatis tanpa \`.agy\`\n` +
                `• \`.agyfix on/off\` — toggle auto-fix error bot\n` +
                `• \`.agyreset\` — mulai obrolan baru`
            );
        }

        // Default: .agy / .antigravity <perintah> (bisa + media/dokumen/reply)
        const hasMedia = Boolean(m.isMedia || m.quoted?.isMedia || ['imageMessage', 'videoMessage', 'audioMessage', 'documentMessage', 'documentWithCaptionMessage'].includes(m.type));
        const hasQuotedText = Boolean(String(m.quoted?.body || m.quoted?.text || '').trim());
        if (!String(text || '').trim() && !hasMedia && !hasQuotedText) {
            return Reply(
                `🧠 *Antigravity Private Assistant*\n` +
                `> ◦ Kirim perintah: \`.agy <perintah kamu>\`\n` +
                `> ◦ Bisa sambil kirim / reply *foto, screenshot, PDF, dokumen kode, VN, atau video*.\n` +
                `> ◦ Cek status: \`.agystatus\` | Auto mode: \`.agyauto on/off\` | Auto-Fix: \`.agyfix on/off\``
            );
        }

        await agyBridge.submitOwnerPrompt(Dinz, m, text, { explicit: true });
        return true;
    }
};
