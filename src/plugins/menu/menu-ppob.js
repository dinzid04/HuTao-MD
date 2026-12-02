module.exports = {
    name: 'menu-ppob',
    category: 'menu',
    commands: ['menu-wb', 'menuwb', 'menu-wiboo', 'menuwiboo', 'menu-wiboostore', 'menuwiboostore', 'menu-ppob', 'menuppob', 'ppobmenu'],
    menuCommands: ['menu-wb'],

    async execute(ctx) {
        const { Dinz, m, Reply, menureply, formatWithPrefix } = ctx;
        const menuText = global.menuppob || global.menuPpob || (
            '`⌜ Menu Wiboostore ⌟`\n' +
            '> ◦ wb\n' +
            '> ◦ wbcek\n' +
            '> ◦ wbbeli\n' +
            '> ◦ wbsaldo\n' +
            '> ◦ wbriwayat\n' +
            '> ◦ wbmode 🅞\n' +
            '> ◦ wblogin 🅞\n' +
            '> ◦ wbcookie 🅞\n' +
            '> ◦ wbprofit 🅞\n' +
            '> ◦ wbwallet 🅞'
        );

        await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
        try {
            await menureply(menuText);
            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
        } catch (e) {
            await Reply(formatWithPrefix(menuText));
            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
        }
        return true;
    }
};
