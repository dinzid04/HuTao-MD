/**
 * Menu Terpisah Digiflazz:
 * 1. .menu digiflazz / .menudg        -> Khusus Jualan & Pembeli (Menu Digiflazz)
 * 2. .menu ownerdigiflazz / .menudgowner -> Khusus Owner & Pengaturan (Menu Owner Digiflazz)
 */

module.exports = {
    name: 'menu-digiflazz',
    category: 'menu',
    commands: [
        'menu-digiflazz', 'menudigiflazz', 'menu-dg', 'menudg',
        'menu-digiflazzowner', 'menudigiflazzowner', 'menu-ownerdigiflazz',
        'menuownerdigiflazz', 'menu-dgowner', 'menudgowner'
    ],
    menuCommands: ['menu-digiflazz', 'menu-dgowner'],

    async execute(ctx) {
        const { Dinz, m, command, Reply, menureply, formatWithPrefix } = ctx;
        const cmd = String(command || '').toLowerCase();
        const isOwnerMenu = cmd.includes('owner');

        const menuText = isOwnerMenu
            ? (global.menudigiflazzowner || global.menuDigiflazzowner || (
                '`⌜ Menu Owner Toko PPOB ⌟`\n\n' +
                '*📊 Dashboard & Pengaturan:*\n' +
                '> ◦ paneltoko 🅞\n' +
                '> ◦ kelolaproduk 🅞\n' +
                '> ◦ sinkronproduk 🅞\n' +
                '> ◦ aturprofit 🅞\n' +
                '> ◦ modedigiflazz 🅞\n' +
                '> ◦ tampilantoko 🅞\n' +
                '> ◦ rekaptransaksi 🅞\n' +
                '> ◦ infokonfig 🅞\n' +
                '> ◦ cekipserver 🅞\n\n' +
                '*💳 Payment Gateway (Meldapay):*\n' +
                '> ◦ paymentgateway 🅞\n' +
                '> ◦ saldomeldapay 🅞\n' +
                '> ◦ tarikmeldapay 🅞\n' +
                '> ◦ cektarikmeldapay 🅞\n\n' +
                '*💰 Saldo & Verifikasi:*\n' +
                '> ◦ saldodigiflazz 🅞\n' +
                '> ◦ tiketdeposit 🅞\n' +
                '> ◦ tambahsaldo 🅞\n' +
                '> ◦ kurangisaldo 🅞\n' +
                '> ◦ setujuiorder 🅞\n' +
                '> ◦ tolakorder 🅞\n' +
                '> ◦ setujuideposit 🅞'
            ))
            : (global.menudigiflazz || global.menuDigiflazz || (
                '`⌜ Menu Toko Topup & PPOB ⌟`\n\n' +
                '*🛒 Katalog & Belanja:*\n' +
                '> ◦ toko\n' +
                '> ◦ topupgame\n' +
                '> ◦ pulsa\n' +
                '> ◦ paketdata\n' +
                '> ◦ tokenpln\n' +
                '> ◦ ewallet\n' +
                '> ◦ cariproduk\n' +
                '> ◦ beliproduk\n\n' +
                '*💳 Saldo & Transaksi:*\n' +
                '> ◦ isisaldo\n' +
                '> ◦ saldosaya\n' +
                '> ◦ riwayatorder\n' +
                '> ◦ cektransaksi\n' +
                '> ◦ cekpln'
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
