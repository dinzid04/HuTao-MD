/**
 * Auto-AI Assistant Plugin (.autoai)
 * Atur jawab otomatis AI dengan session & custom prompt di Grup maupun PC!
 */

const autoai = require('../../services/autoai');

module.exports = {
    name: 'autoai',
    category: 'ai',
    menuCommands: ['autoai'],
    commands: ['autoai', 'aics', 'chatbot'],

    async execute(ctx) {
        const { m, args, isCreator, isAdmins, Reply, usedPrefix = '.' } = ctx;
        const isGroup = Boolean(m.isGroup || String(m.chat || '').endsWith('@g.us'));
        if (isGroup && !isCreator && !isAdmins) {
            return Reply('❌ Hanya Admin Grup atau Owner yang bisa mengatur Auto-AI di grup ini.');
        }
        if (!isGroup && !isCreator) {
            return Reply(global.mess.owner);
        }

        const sub = String(args[0] || '').toLowerCase();
        const cur = autoai.getChatConfig(m.chat);
        const gCfg = autoai.loadConfig();

        if (sub === 'on' || sub === 'aktif') {
            autoai.setChatConfig(m.chat, { enabled: true });
            return Reply(`✅ *Auto-AI AKTIF* di chat ini!\n> ◦ Trigger Grup: *${cur.groupTrigger}*\n> ◦ Reset memori: \`${usedPrefix}autoai reset\``);
        }

        if (sub === 'off' || sub === 'mati') {
            autoai.setChatConfig(m.chat, { enabled: false });
            return Reply(`✅ *Auto-AI DIMATIKAN* di chat ini.`);
        }

        if (sub === 'reset' || sub === 'clear') {
            autoai.clearSession(m.chat);
            return Reply('🗑️ Riwayat sesi Auto-AI di chat ini berhasil direset.');
        }

        if (sub === 'prompt') {
            const pText = args.slice(1).join(' ').trim();
            if (!pText) {
                return Reply(
                    `📝 *Prompt Auto-AI Saat Ini:*\n> ${cur.prompt}\n\n` +
                    `Ubah prompt: \`${usedPrefix}autoai prompt Kamu adalah CS Toko Topup Game DinzID...\``
                );
            }
            if (pText.toLowerCase() === 'reset' || pText.toLowerCase() === 'default') {
                autoai.setChatConfig(m.chat, { prompt: '' });
                autoai.clearSession(m.chat);
                return Reply('✅ Prompt chat ini dikembalikan ke default.');
            }
            autoai.setChatConfig(m.chat, { prompt: pText });
            autoai.clearSession(m.chat);
            return Reply(`✅ *Custom Prompt Auto-AI Disimpan!*\n> ${pText}`);
        }

        if (sub === 'trigger') {
            const mode = String(args[1] || '').toLowerCase();
            if (!['all', 'mention'].includes(mode)) {
                return Reply(`⚙️ Format: \`${usedPrefix}autoai trigger all\` (balas semua pesan) atau \`${usedPrefix}autoai trigger mention\` (hanya saat tag/reply bot).`);
            }
            autoai.setChatConfig(m.chat, { groupTrigger: mode });
            return Reply(`✅ Trigger Auto-AI grup diatur ke: *${mode.toUpperCase()}*.`);
        }

        if (sub === 'global') {
            if (!isCreator) return Reply(global.mess.owner);
            const target = String(args[1] || '').toLowerCase();
            const val = String(args[2] || '').toLowerCase();
            if (target === 'pc' && ['on', 'off'].includes(val)) {
                autoai.setGlobalConfig({ globalPc: val === 'on' });
                return Reply(`✅ Auto-AI Global *Private Chat (PC)* sekarang *${val.toUpperCase()}*.`);
            }
            if (target === 'group' && ['on', 'off'].includes(val)) {
                autoai.setGlobalConfig({ globalGroup: val === 'on' });
                return Reply(`✅ Auto-AI Global *Semua Grup* sekarang *${val.toUpperCase()}*.`);
            }
            if (target === 'prompt') {
                const gp = args.slice(2).join(' ').trim();
                if (!gp) return Reply(`Format: \`${usedPrefix}autoai global prompt <teks>\``);
                autoai.setGlobalConfig({ globalPrompt: gp });
                return Reply(`✅ Global Prompt Auto-AI diperbarui!`);
            }
            return Reply(
                `🌐 *Pengaturan Global Auto-AI (Owner):*\n` +
                `> ◦ \`${usedPrefix}autoai global pc on/off\`\n` +
                `> ◦ \`${usedPrefix}autoai global group on/off\`\n` +
                `> ◦ \`${usedPrefix}autoai global prompt <teks>\``
            );
        }

        return Reply(
            `\`🤖 AUTO-AI ASSISTANT (SESSION + CUSTOM PROMPT)\`\n\n` +
            `> ◦ *Status Chat Ini :* ${cur.enabled ? '🟢 AKTIF' : '🔴 NONAKTIF'}\n` +
            `> ◦ *Global PC / Grup :* ${gCfg.globalPc ? 'ON' : 'OFF'} / ${gCfg.globalGroup ? 'ON' : 'OFF'}\n` +
            `> ◦ *Trigger Grup :* ${cur.groupTrigger}\n` +
            `> ◦ *Prompt :* ${cur.prompt.slice(0, 120)}${cur.prompt.length > 120 ? '...' : ''}\n\n` +
            `*Perintah:*\n` +
            `> ◦ \`${usedPrefix}autoai on\` / \`${usedPrefix}autoai off\`\n` +
            `> ◦ \`${usedPrefix}autoai prompt <teks>\` (Atur karakter/CS toko)\n` +
            `> ◦ \`${usedPrefix}autoai trigger all/mention\` (Khusus grup)\n` +
            `> ◦ \`${usedPrefix}autoai reset\` (Hapus memori sesi)\n` +
            `> ◦ \`${usedPrefix}autoai global pc on/off\` (Owner)`
        );
    }
};
