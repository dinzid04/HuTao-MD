const { formatCard, toMono, toBoldSans } = require('../../utils/formatter');

module.exports = {
    name: 'autoanya',
    category: 'ai',
    isAdmin: true,
    menuCommands: ['autoanya 🅐'],
    commands: ['autoanya', 'autogpt'],

    async execute(ctx) {
        const { Dinz, m, args, isCreator, Reply, usedPrefix = '.', botCtx } = ctx;

        if (!m.isGroup) {
            return Reply('❌ Fitur ini khusus di dalam grup.');
        }

        let isGroupAdmin = false;
        try {
            const meta = await Dinz.groupMetadata(m.chat);
            const senderNum = String(m.sender || '').split(':')[0].replace(/[^0-9]/g, '');
            const mappedNum = global.lidMap ? global.lidMap[senderNum] : '';
            const participant = (meta?.participants || []).find((p) => {
                const pId = String(p.id || '').split(':')[0].replace(/[^0-9]/g, '');
                const pPhone = String(p.phoneNumber || '').split(':')[0].replace(/[^0-9]/g, '');
                const pLid = String(p.lid || '').split(':')[0].replace(/[^0-9]/g, '');
                return (
                    (senderNum && (pId === senderNum || pPhone === senderNum || pLid === senderNum)) ||
                    (mappedNum && (pId === mappedNum || pPhone === mappedNum || pLid === mappedNum))
                );
            });
            isGroupAdmin = Boolean(participant && (participant.admin === 'admin' || participant.admin === 'superadmin'));
        } catch {}

        if (!isGroupAdmin && !isCreator) {
            return Reply('❌ Fitur ini khusus admin grup atau owner bot.');
        }

        if (!global.db.groups) global.db.groups = {};
        if (!global.db.groups[m.chat]) global.db.groups[m.chat] = {};
        const grp = global.db.groups[m.chat];

        const opt = String(args[0] || '').toLowerCase().trim();
        if (!opt || (opt !== 'on' && opt !== 'off' && opt !== 'status')) {
            const active = Boolean(grp.autoanya || grp.autogpt);
            return Reply(formatCard({
                icon: '🎀',
                title: 'AUTO ANYA (NOTEGPT + LENS VISION)',
                rows: [
                    { label: 'Status', value: active ? '🟢 AKTIF' : '🔴 NONAKTIF' },
                    { label: 'Engine', value: 'NoteGPT WASM + LensApp Vision' },
                    { label: 'Pemicu', value: 'Tag / Reply pesan bot (termasuk gambar)' }
                ],
                body:
                    `> ◦ ${toMono(`${usedPrefix}autoanya on`)} — Aktifkan Auto Anya di grup ini\n` +
                    `> ◦ ${toMono(`${usedPrefix}autoanya off`)} — Matikan Auto Anya di grup ini`,
                footer: 'Waku waku! Kirim atau reply gambar sambil tag bot untuk deteksi Vision.'
            }));
        }

        if (opt === 'on') {
            grp.autoanya = true;
            grp.autogpt = true;
            if (botCtx?.saveRootDb) botCtx.saveRootDb();
            return Reply(
                `🎀 *${toBoldSans('AUTO ANYA AKTIF!')}*\n` +
                `> Anya sekarang siap ngobrol & baca gambar di grup ini.\n` +
                `> _Tag atau reply pesan bot untuk mulai mengobrol (Waku waku!)_`
            );
        }

        if (opt === 'off') {
            grp.autoanya = false;
            grp.autogpt = false;
            if (botCtx?.saveRootDb) botCtx.saveRootDb();
            return Reply(`🔇 *${toBoldSans('AUTO ANYA DIMATIKAN')}*\n> Anya istirahat dulu di grup ini.`);
        }

        return Reply(
            `🎀 Status Auto Anya: *${grp.autoanya || grp.autogpt ? 'AKTIF 🟢' : 'NONAKTIF 🔴'}*`
        );
    }
};
