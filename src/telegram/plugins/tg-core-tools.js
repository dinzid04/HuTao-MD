/**
 * Contoh Plugin Khusus Telegram (Manual Plugin di src/telegram/plugins/)
 * Semua file .js di folder src/telegram/plugins/ otomatis dimuat oleh Bot Telegram!
 *
 * Cara menambahkan fitur manual khusus Telegram:
 * 1. Buat file baru di src/telegram/plugins/nama-fitur.js
 * 2. Export object dengan { name, category, commands, menuCommands, execute(ctx) }
 * 3. Restart bot -> fitur otomatis muncul di menu Telegram & langsung bisa dipakai!
 */

const os = require('os');

module.exports = {
    name: 'tg-core-tools',
    category: 'tools',
    menuCommands: ['tginfo', 'tgping'],
    commands: ['tginfo', 'tgping', 'myid'],

    async execute({ api, chatId, from, command, isCreator, Reply }) {
        if (command === 'tgping') {
            const t0 = Date.now();
            const sent = await api.sendMessage(chatId, '🏓 Mengukur kecepatan...', { parse_mode: undefined });
            const ms = Date.now() - t0;
            const memMb = Math.round(process.memoryUsage().rss / 1024 / 1024);
            if (sent?.message_id) {
                await api.editMessageText(
                    chatId,
                    sent.message_id,
                    `🏓 <b>PONG!</b>\n<blockquote>◦ Latency : <code>${ms} ms</code>\n◦ RAM : <code>${memMb} MB</code>\n◦ Platform : <code>${os.platform()} ${os.arch()}</code></blockquote>`,
                    { parse_mode: 'HTML' }
                );
            }
            return true;
        }

        if (command === 'myid' || command === 'tginfo') {
            const fullName = [from?.first_name, from?.last_name].filter(Boolean).join(' ') || '-';
            return api.sendMessage(
                chatId,
                `<code>[ 𝗧 𝗘 𝗟 𝗘 𝗚 𝗥 𝗔 𝗠  𝗜 𝗡 𝗙 𝗢 ]</code>\n` +
                `<blockquote>◦ Nama : <b>${fullName}</b>\n` +
                `◦ Username : @${from?.username || '-'}\n` +
                `◦ User ID : <code>${from?.id || '-'}</code>\n` +
                `◦ Chat ID : <code>${chatId}</code>\n` +
                `◦ Role : <b>${isCreator ? 'Owner Bot' : 'User'}</b></blockquote>\n\n` +
                `<i>Bot Telegram ini terhubung langsung dengan mesin ${global.botname || 'HuTao - MD'}.</i>`,
                { parse_mode: 'HTML' }
            );
        }

        return Reply('OK');
    }
};
