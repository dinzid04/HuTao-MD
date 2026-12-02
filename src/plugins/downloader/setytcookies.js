const ytdlp = require('../../services/ytdlp');

module.exports = {
    name: 'setytcookies',
    category: 'downloader',
    commands: ['setytcookies', 'ytcookies', 'cookiesyt'],

    async execute(ctx) {
        const { m, text, mime, qmsg, isCreator, Reply } = ctx;

        if (!isCreator) return Reply(global.mess.owner);
        const argLow = String(text || '').trim().toLowerCase();
        if (argLow === 'status' || argLow === 'cek') {
            const st = ytdlp.getCookiesStatus();
            return Reply(st.exists
                ? `✅ *YouTube Cookies Aktif*\n> ◦ *Jumlah Entri :* ${st.lines}\n> ◦ *Ukuran :* ${ytdlp.formatBytes(st.size)}`
                : `⚪ *YouTube Cookies belum dipasang.*\nReply file *cookies.txt* (format Netscape) dengan command ini untuk mengaktifkan.`
            );
        }
        if (argLow === 'clear' || argLow === 'hapus' || argLow === 'del' || argLow === 'reset') {
            ytdlp.clearCookies();
            return Reply('🗑️ File *data/cookies.txt* berhasil dihapus.');
        }

        try {
            let cookieContent = '';
            const isDoc = /text|octet-stream|plain/i.test(mime) || m.quoted?.type === 'documentMessage' || m.type === 'documentMessage';
            if (isDoc) {
                let buf = null;
                if (typeof qmsg?.download === 'function') buf = await qmsg.download();
                else if (typeof m.quoted?.download === 'function') buf = await m.quoted.download();
                else if (typeof m.download === 'function') buf = await m.download();
                if (Buffer.isBuffer(buf) && buf.length > 0) {
                    cookieContent = buf.toString('utf8');
                }
            } else if (text && text.trim().length >= 20) {
                cookieContent = text.trim();
            } else if (m.quoted?.text && m.quoted.text.trim().length >= 20) {
                cookieContent = m.quoted.text.trim();
            }

            if (!cookieContent) {
                return Reply(
                    `🍪 *Cara Pasang Cookies YouTube untuk yt-dlp:*\n` +
                    `1. Export cookies YouTube dalam format *Netscape cookies.txt*.\n` +
                    `2. Kirim file *cookies.txt* ke chat lalu reply dengan \`.setytcookies\`.\n` +
                    `3. Cek status: \`.setytcookies status\` | Hapus: \`.setytcookies clear\`.`
                );
            }

            const saved = ytdlp.saveCookies(cookieContent);
            return Reply(`✅ *Cookies YouTube berhasil disimpan!*\n> ◦ *Entri Cookie :* ${saved.lines}\n> ◦ *Ukuran :* ${ytdlp.formatBytes(saved.size)}\n\nSekarang *yt-dlp* otomatis memakai cookies ini.`);
        } catch (err) {
            return Reply(`❌ Gagal menyimpan cookies: ${err?.message || err}`);
        }
        return true;
    }
};
