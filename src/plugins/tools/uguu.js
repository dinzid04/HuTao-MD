const { downloadToolMediaSafely, resolveToolMediaMeta } = require('./_helper');

module.exports = {
    name: 'uguu',
    category: 'tools',
    commands: ['uguu', 'dinzcdn', 'cdn'],

    async execute(ctx) {
        const {
            Dinz, m, quoted, mime, qmsg, isCreator, Reply, example, checkLimit, addLimit,
            uploadUniversalTourl, getMimeExt
        } = ctx;

        if (checkLimit(m.sender, isCreator)) return Reply(global.mess.limit);
        const { hasMedia, mimeType, fileName } = resolveToolMediaMeta(m, qmsg, quoted, mime);
        if (!hasMedia) return Reply(example("gambar / video / audio / stiker"));

        await Dinz.sendMessage(m.chat, { react: { text: "⏳", key: m.key } }).catch(() => {});

        try {
            const buffer = await downloadToolMediaSafely(Dinz, m, qmsg, quoted);
            if (!buffer) throw new Error("Gagal mengunduh media.");
            const ext = getMimeExt(mimeType, fileName, buffer);
            // Default: DinzID CDN -> Catbox -> Tmpfiles -> Qu.ax -> Litterbox -> Pomf -> ... -> Uguu (fallback terakhir)
            const res = await uploadUniversalTourl(buffer, mimeType, fileName || `media.${ext}`);

            const sizeMb = (buffer.length / (1024 * 1024)).toFixed(2);
            const sizeStr = Number(sizeMb) >= 1 ? `${sizeMb} MB` : `${(buffer.length / 1024).toFixed(1)} KB`;

            await Reply(
                `\`⌜ Media CDN Uploader ⌟\`\n` +
                `> ◦ *Server :* ${res.provider}\n` +
                `> ◦ *File Size :* ${sizeStr}\n` +
                `> ◦ *Format :* ${(res.ext || ext).toUpperCase()}\n` +
                `> ◦ *Direct URL :* ${res.url}`
            );
            addLimit(m.sender, isCreator);
            await Dinz.sendMessage(m.chat, { react: { text: "✅", key: m.key } }).catch(() => {});
        } catch (e) {
            await Dinz.sendMessage(m.chat, { react: { text: "❌", key: m.key } }).catch(() => {});
            return Reply(`❌ Gagal upload media: ${e.message}`);
        }
        return true;
    }
};
