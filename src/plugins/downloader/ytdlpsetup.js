const ytdlp = require('../../services/ytdlp');
const { formatCard, toMono } = require('../../utils/formatter');

module.exports = {
    name: 'ytdlpsetup',
    category: 'downloader',
    commands: ['ytdlpsetup', 'updateytdlp', 'installytdlp'],

    async execute(ctx) {
        const { Dinz, m, text, isCreator, Reply, path } = ctx;

        if (!isCreator) return Reply(global.mess.owner);
        await Dinz.sendMessage(m.chat, { react: { text: '⚙️', key: m.key } }).catch(() => {});
        await Reply(`⚙️ Mengunduh & memverifikasi binary standalone *yt-dlp* terbaru dari GitHub Releases...`);
        try {
            const info = await ytdlp.ensureBinary(true);
            const st = await ytdlp.getStatus();
            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            return Reply(formatCard({
                icon: '✅',
                title: 'YT-DLP BINARY SIAP',
                rows: [
                    { label: 'Versi', value: toMono(info.version || st.version) },
                    { label: 'Binary', value: toMono(info.asset || path.basename(st.binPath)) },
                    { label: 'FFmpeg', value: st.ffmpegPath ? '✅ Terintegrasi' : '⚠️ System PATH' },
                    { label: 'Cookies YT', value: st.cookies?.exists ? `✅ Aktif (${st.cookies.lines} baris)` : '⚪ Belum dipasang' },
                    { label: 'Sisa Disk', value: st.freeDiskMB !== null ? toMono(`${st.freeDiskMB} MB`) : '-' }
                ],
                footer: 'siap dipakai untuk .ytdlp, .ytmp4 & .playcall video'
            }));
        } catch (err) {
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
            return Reply(`❌ Gagal memasang yt-dlp: ${err?.message || err}`);
        }
        return true;
    }
};
