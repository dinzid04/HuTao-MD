const { callEngine } = require('./_helper');
const baileysVoip = require('../../services/baileys-voip');

module.exports = {
    name: 'stopcall',
    category: 'call',
    commands: ['stopcall', 'hangup', 'endcall'],

    async execute(ctx) {
        const { Dinz, m, Reply } = ctx;

        await Dinz.sendMessage(m.chat, { react: { text: '🛑', key: m.key } }).catch(() => {});
        try {
            let stopped = 0;
            if (baileysVoip.getActiveCall()) {
                const bv = await baileysVoip.stopCall();
                stopped += Number(bv?.stopped || 0);
            }
            const res = await callEngine.stopCalls().catch(() => ({ stopped: 0 }));
            stopped += Number(res?.stopped || 0);
            return Reply(stopped > 0
                ? `🛑 Berhasil menghentikan *${stopped}* panggilan aktif beserta antreannya.`
                : 'ℹ️ Tidak ada panggilan aktif yang sedang berjalan.'
            );
        } catch (err) {
            return Reply(`❌ Gagal menghentikan panggilan: ${err.message}`);
        }
    }
};
