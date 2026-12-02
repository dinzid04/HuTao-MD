/**
 * Menu Terpisah Nokos OTP Meldapay:
 * 1. .menunokos -> Khusus Pembeli Nokos
 * 2. .menunokosowner -> Khusus Owner Setup Nokos
 */

module.exports = {
    name: 'menu-nokos',
    category: 'menu',
    commands: ['menu-nokos', 'menunokos', 'menu-nokosowner', 'menunokosowner', 'menuownernokos'],
    menuCommands: ['menunokos', 'menunokosowner'],

    async execute(ctx) {
        const { Dinz, m, command, Reply, menureply, formatWithPrefix } = ctx;
        const isOwnerMenu = String(command || '').toLowerCase().includes('owner');

        const menuText = isOwnerMenu
            ? (
                '`⌜ Menu Owner Nokos OTP ⌟`\n\n' +
                '> ◦ panelnokos 🅞\n' +
                '> ◦ setapikeynokos 🅞\n' +
                '> ◦ saldonokos 🅞\n' +
                '> ◦ profitnokos 🅞\n' +
                '> ◦ depositnokos 🅞\n' +
                '> ◦ modenokos 🅞\n' +
                '> ◦ rekapnokos 🅞'
            )
            : (
                '`⌜ Menu Nokos OTP Otomatis ⌟`\n\n' +
                '> ◦ nokos\n' +
                '> ◦ belinokos\n' +
                '> ◦ layanannokos\n' +
                '> ◦ negaranokos\n' +
                '> ◦ ceknokos\n' +
                '> ◦ batalnokos\n' +
                '> ◦ riwayatnokos'
            );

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
