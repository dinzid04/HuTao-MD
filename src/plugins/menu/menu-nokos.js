/**
 * Menu Terpisah Nokos OTP Meldapay:
 * 1. .menunokos -> Khusus Pembeli Nokos
 * 2. .menunokosowner -> Khusus Owner Setup Nokos
 */

module.exports = {
    name: 'menu-nokos',
    category: 'menu',
    commands: [
        'menu-nokos', 'menunokos',
        'menu-gachanokos', 'menugachanokos',
        'menu-setupppob', 'menusetupppob',
        'menu-nokosowner', 'menunokosowner', 'menuownernokos'
    ],
    menuCommands: ['menunokos', 'menugachanokos', 'menusetupppob'],

    async execute(ctx) {
        const { Dinz, m, command, Reply, menureply, formatWithPrefix } = ctx;
        const cmd = String(command || '').toLowerCase();
        const isSetup = cmd.includes('owner') || cmd.includes('setupppob');
        const isGacha = cmd.includes('gacha');

        const menuText = isSetup
            ? (global.menusetupppob || (
                '`⌜ Menu Setup PPOB & Nokos ⌟`\n' +
                '> ◦ paneltoko 🅞\n> ◦ kelolaproduk 🅞\n> ◦ paymentgateway 🅞\n' +
                '> ◦ saldomeldapay 🅞\n> ◦ tarikmeldapay 🅞\n> ◦ cektarikmeldapay 🅞\n' +
                '> ◦ saldodigiflazz 🅞\n> ◦ aturprofit 🅞\n> ◦ sinkronproduk 🅞\n' +
                '> ◦ modedigiflazz 🅞\n> ◦ tampilantoko 🅞\n> ◦ rekaptransaksi 🅞\n' +
                '> ◦ tiketdeposit 🅞\n> ◦ cekipserver 🅞\n> ◦ infokonfig 🅞\n' +
                '> ◦ panelnokos 🅞\n> ◦ setapikeynokos 🅞\n> ◦ saldonokos 🅞\n' +
                '> ◦ profitnokos 🅞\n> ◦ depositnokos 🅞\n> ◦ modenokos 🅞\n> ◦ rekapnokos 🅞'
            ))
            : isGacha
                ? (global.menugachanokos || (
                    '`⌜ Menu Gacha Nokos ⌟`\n' +
                    '> ◦ gachanokos\n> ◦ cekotp\n> ◦ releasenokos\n> ◦ statzelapi'
                ))
                : (global.menunokos || (
                    '`⌜ Menu Nokos OTP ⌟`\n' +
                    '> ◦ nokos\n> ◦ profilenokos\n> ◦ deponokos\n> ◦ cekdeponokos\n> ◦ bataldeponokos\n' +
                    '> ◦ belinokos\n> ◦ layanannokos\n> ◦ negaranokos\n' +
                    '> ◦ ceknokos\n> ◦ batalnokos\n> ◦ riwayatnokos'
                ));

        await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
        try {
            await menureply(menuText);
            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
        } catch (_) {
            await Reply(formatWithPrefix(menuText));
            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
        }
        return true;
    }
};
