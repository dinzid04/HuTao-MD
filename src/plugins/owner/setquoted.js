const fakeQuoted = require('../../services/fake-quoted');
const { formatCard, toMono, toBoldSans, toSmallCaps } = require('../../utils/formatter');

module.exports = {
    name: 'setquoted',
    category: 'owner',
    menuCommands: ['setquoted', 'cekquoted'],
    commands: ['setquoted', 'setfakequoted', 'fakequoted', 'cekquoted', 'quotedstyle'],

    async execute(ctx) {
        const { Dinz, m, command, args, text, isCreator, Reply, sendSelectList, botCtx, usedPrefix = '.' } = ctx;
        const pfx = usedPrefix || '.';
        const styles = fakeQuoted.QUOTED_STYLES;
        const currentId = fakeQuoted.getQuotedStyle(global.db?.settings);
        const currentInfo = fakeQuoted.getQuotedStyleInfo(currentId);
        const currentImg = global.db?.settings?.quotedImage || fakeQuoted.DEFAULT_QUOTED_IMAGE;

        if (command === 'cekquoted' || !text || !text.trim()) {
            const listText = styles.map((s) =>
                `${s.id === currentId ? '✅' : '◦'} ${toBoldSans(`${s.id}. ${toSmallCaps(s.name)}`)} (${toMono(s.key)})\n   _${toSmallCaps(s.desc)}_`
            ).join('\n');

            const caption = formatCard({
                icon: '💬',
                title: 'PENGATURAN FAKE QUOTED REPLY',
                rows: [
                    { label: 'Style Aktif', value: `${toMono(currentInfo.id)} (${toBoldSans(toSmallCaps(currentInfo.name))})` },
                    { label: 'Gambar Thumb', value: currentImg === 'custom-local' ? 'Custom Foto Lokal' : currentImg }
                ],
                body:
                    listText +
                    `\n\n*${toSmallCaps('ubah gambar thumbnail')}:*\n` +
                    `> ◦ Reply foto lalu ketik ${toMono(`${pfx}setquoted img`)}\n` +
                    `> ◦ Atau ${toMono(`${pfx}setquoted img <url_gambar>`)}\n` +
                    `> ◦ Kembali normal: ${toMono(`${pfx}setquoted normal`)}`,
                footer: `Ketik ${pfx}setquoted 0 sampai ${pfx}setquoted 5 atau pilih lewat tombol`
            });

            if (isCreator && typeof sendSelectList === 'function') {
                await sendSelectList({
                    title: toSmallCaps('pilih style fake quoted'),
                    buttonTitle: `💬 ${toSmallCaps('Pilih Style Quoted')}`,
                    captionText: caption,
                    rows: styles.map((s) => ({
                        title: `${s.id === currentId ? '✅ ' : ''}${s.id}. ${toSmallCaps(s.name)}`,
                        description: toSmallCaps(s.desc),
                        id: `${pfx}setquoted ${s.id}`
                    }))
                });
            } else {
                await Reply(caption);
            }
            return true;
        }

        if (!isCreator) return Reply(global.mess.owner);

        const sub = String(args[0] || '').toLowerCase().trim();
        if (['img', 'image', 'gambar', 'thumb', 'thumbnail', 'foto'].includes(sub)) {
            const urlArg = args.slice(1).join(' ').trim();
            if (!global.db.settings) global.db.settings = {};

            if (urlArg && /^https?:\/\//i.test(urlArg)) {
                global.db.settings.quotedImage = urlArg;
                const thumb = await fakeQuoted.getQuotedThumbBuffer(global.db.settings);
                if (!thumb) return Reply('❌ Gagal mengunduh gambar dari URL tersebut. Pastikan link gambar publik & valid.');
            } else {
                const q = m.quoted ? m.quoted : m;
                const qMime = String((q.msg || q).mimetype || '').toLowerCase();
                if (!/image/i.test(qMime) || typeof q.download !== 'function') {
                    return Reply(`❌ Reply sebuah foto lalu ketik \`${pfx}setquoted img\`, atau kirim URL:\n> \`${pfx}setquoted img https://url.dinzid.my.id/sJURMVE\``);
                }
                const buf = await q.download();
                await fakeQuoted.setCustomQuotedThumbBuffer(buf, 'custom-local');
                global.db.settings.quotedImage = 'custom-local';
            }

            const rootDb = botCtx.getRootDb ? botCtx.getRootDb() : null;
            if (!Dinz?.isJadibot && rootDb?.settings) {
                rootDb.settings.quotedImage = global.db.settings.quotedImage;
            }
            if (typeof botCtx.saveSettingsNow === 'function') {
                await botCtx.saveSettingsNow().catch(() => botCtx.saveRootDb());
            } else {
                botCtx.saveRootDb();
            }

            await Dinz.sendMessage(m.chat, { react: { text: '🖼️', key: m.key } }).catch(() => {});
            return Reply(`✅ *Thumbnail Fake Quoted berhasil diperbarui!*\n> ◦ Sumber: ${global.db.settings.quotedImage === 'custom-local' ? 'Foto Reply Lokal (JPEG 200x200)' : global.db.settings.quotedImage}`);
        }

        const resolvedId = fakeQuoted.resolveQuotedStyleInput(text.trim());
        if (resolvedId === null) {
            return Reply(`❌ Style \`${text.trim()}\` tidak dikenal. Ketik \`${pfx}setquoted\` untuk melihat pilihan 0–5.`);
        }

        if (!global.db.settings) global.db.settings = {};
        global.db.settings.quotedStyle = resolvedId;
        if (!global.db.settings.quotedImage) {
            global.db.settings.quotedImage = fakeQuoted.DEFAULT_QUOTED_IMAGE;
        }
        const rootDb = botCtx.getRootDb ? botCtx.getRootDb() : null;
        if (!Dinz?.isJadibot && rootDb?.settings) {
            rootDb.settings.quotedStyle = resolvedId;
            rootDb.settings.quotedImage = global.db.settings.quotedImage;
        }
        if (typeof botCtx.saveSettingsNow === 'function') {
            await botCtx.saveSettingsNow().catch(() => botCtx.saveRootDb());
        } else {
            botCtx.saveRootDb();
        }

        if (resolvedId > 0) {
            await fakeQuoted.getQuotedThumbBuffer(global.db.settings).catch(() => null);
        }

        const nextInfo = fakeQuoted.getQuotedStyleInfo(resolvedId);
        await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
        return Reply(formatCard({
            icon: '💬',
            title: 'FAKE QUOTED DIPERBARUI',
            rows: [
                { label: 'Style Baru', value: `${toMono(nextInfo.id)} • ${toBoldSans(toSmallCaps(nextInfo.name))}` },
                { label: 'Keterangan', value: nextInfo.desc }
            ],
            footer: resolvedId === 0 ? 'Reply kembali ke mode normal tanpa fake quoted' : 'Pesan ini sudah menggunakan fake quoted baru!'
        }));
    }
};
