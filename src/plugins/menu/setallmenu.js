const { formatCard, toMono, toBoldSans, toSmallCaps } = require('../../utils/formatter');

const ALLMENU_STYLES = [
    {
        id: 1,
        key: 'default',
        name: 'Default (Ikuti Style Menu)',
        desc: 'Tampilan allmenu standar mengikuti pengaturan .setmenu aktif'
    },
    {
        id: 2,
        key: 'rich-cot',
        name: 'AIRich Mikir (CoT Steps)',
        desc: 'Kartu rich Meta AI dengan animasi berpikir bertahap per kategori + sendRichEdit'
    }
];

function resolveAllMenuStyle(raw) {
    const val = String(raw || '').toLowerCase().trim();
    if (val === '1' || val === 'default' || val === 'normal' || val === 'standar') return 1;
    if (val === '2' || val === 'rich' || val === 'cot' || val === 'mikir' || val === 'airich') return 2;
    return null;
}

module.exports = {
    name: 'setallmenu',
    category: 'menu',
    isOwner: true,
    menuCommands: ['setallmenu 🅞'],
    commands: ['setallmenu', 'allmenustyle'],

    async execute(ctx) {
        const { Dinz, m, text, isCreator, Reply, sendSelectList, botCtx, prefixMgr, usedPrefix = '.' } = ctx;
        const pfx = prefixMgr ? prefixMgr.getDisplayPrefix(global.db?.settings) : usedPrefix;
        const currentId = Number(global.db?.settings?.allMenuStyle || 1) === 2 ? 2 : 1;
        const currentInfo = ALLMENU_STYLES.find((s) => s.id === currentId) || ALLMENU_STYLES[0];

        if (!text || !text.trim()) {
            const listText = ALLMENU_STYLES.map((s) =>
                `${s.id === currentId ? '✅' : '◦'} ${toBoldSans(`${s.id}. ${s.name}`)} (${toMono(s.key)})\n   _${toSmallCaps(s.desc)}_`
            ).join('\n');

            const caption = formatCard({
                icon: '✨',
                title: 'PENGATURAN STYLE ALLMENU',
                rows: [
                    { label: 'Style Aktif', value: `${toMono(currentInfo.id)} (${toBoldSans(currentInfo.name)})` },
                    { label: 'Tips Mode 2', value: `Bisa filter kategori: ${toMono(`${pfx}allmenu game`)}` }
                ],
                body: listText,
                footer: `Ketik ${pfx}setallmenu 1 atau ${pfx}setallmenu 2`
            });

            if (isCreator && typeof sendSelectList === 'function') {
                await sendSelectList({
                    title: toSmallCaps('pilih tampilan allmenu'),
                    buttonTitle: `✨ ${toSmallCaps('Pilih Style Allmenu')}`,
                    captionText: caption,
                    rows: ALLMENU_STYLES.map((s) => ({
                        title: `${s.id === currentId ? '✅ ' : ''}${s.id}. ${toSmallCaps(s.name)}`,
                        description: toSmallCaps(s.desc),
                        id: `${pfx}setallmenu ${s.id}`
                    }))
                });
            } else {
                await Reply(caption);
            }
            return true;
        }

        if (!isCreator) return Reply(global.mess.owner);

        const resolvedId = resolveAllMenuStyle(text);
        if (!resolvedId) {
            return Reply(formatCard({
                icon: '❌',
                title: 'STYLE ALLMENU TIDAK VALID',
                rows: [
                    { label: 'Input', value: toMono(text.trim()) },
                    { label: 'Pilihan', value: `${toMono(1)} (Default) atau ${toMono(2)} (AIRich Mikir CoT)` }
                ],
                footer: `Contoh: ${pfx}setallmenu 2`
            }));
        }

        if (!global.db.settings) global.db.settings = {};
        global.db.settings.allMenuStyle = resolvedId;
        global.db.settings._updatedAt = Date.now();
        const rootDb = botCtx?.getRootDb ? botCtx.getRootDb() : null;
        if (!Dinz?.isJadibot && rootDb?.settings) {
            rootDb.settings.allMenuStyle = resolvedId;
            rootDb.settings._updatedAt = Date.now();
        }
        if (typeof botCtx?.saveSettingsNow === 'function') {
            await botCtx.saveSettingsNow().catch(() => botCtx.saveRootDb && botCtx.saveRootDb());
        } else if (typeof botCtx?.saveRootDb === 'function') {
            botCtx.saveRootDb();
        }

        const nextInfo = ALLMENU_STYLES.find((s) => s.id === resolvedId) || ALLMENU_STYLES[0];
        await Dinz.sendMessage(m.chat, { react: { text: '✨', key: m.key } }).catch(() => {});
        return Reply(formatCard({
            icon: '✨',
            title: 'STYLE ALLMENU DIUBAH',
            rows: [
                { label: 'Style Baru', value: `${toMono(nextInfo.id)} • ${toBoldSans(nextInfo.name)}` },
                { label: 'Kode', value: toMono(nextInfo.key) },
                { label: 'Keterangan', value: nextInfo.desc }
            ],
            footer: `Ketik ${pfx}allmenu atau ${pfx}allmenu game untuk melihat hasilnya`
        }));
    }
};
