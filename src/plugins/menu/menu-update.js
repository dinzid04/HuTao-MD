/**
 * Menu Update & Fitur Baru (.fiturbaru / .whatsnew / .menuupdate)
 * Memakai format standar bersih (1 command per baris) agar tampil rapi di menureply!
 */

module.exports = {
    name: 'menu-update',
    category: 'update',
    menuCommands: ['fiturbaru', 'menuupdate'],
    commands: ['fiturbaru', 'whatsnew', 'menuupdate', 'menu-update', 'updatefitur'],

    async execute(ctx) {
        const { Dinz, m, Reply, menureply, formatWithPrefix } = ctx;
        const menuText = global.menuupdate || (
            '`⌜ Menu Update Baru ⌟`\n' +
            '> ◦ splay\n' +
            '> ◦ tiktoksticker\n' +
            '> ◦ ttstiker\n' +
            '> ◦ virustotal\n' +
            '> ◦ vt\n' +
            '> ◦ autoanya 🅐\n' +
            '> ◦ label 🅞\n' +
            '> ◦ createadmin 🅞\n' +
            '> ◦ cadp 🅞\n' +
            '> ◦ setallmenu 🅞\n' +
            '> ◦ profilenokos\n' +
            '> ◦ deponokos\n' +
            '> ◦ wrapped\n' +
            '> ◦ spotifywrapped\n' +
            '> ◦ lirikcard\n' +
            '> ◦ lirikvid\n' +
            '> ◦ lirikcode\n' +
            '> ◦ setquoted 🅞\n' +
            '> ◦ setmenu 🅞\n' +
            '> ◦ testbutton 🅞\n' +
            '> ◦ testcase\n' +
            '> ◦ bioskop\n' +
            '> ◦ jadwalbioskop\n' +
            '> ◦ ass 🅐\n' +
            '> ◦ antistikersound 🅐\n' +
            '> ◦ dinzcdn\n' +
            '> ◦ botstatus 🅞\n' +
            '> ◦ rvo\n' +
            '> ◦ toko\n' +
            '> ◦ todo\n' +
            '> ◦ nokos\n' +
            '> ◦ pulsa\n' +
            '> ◦ autoai\n' +
            '> ◦ saudio\n' +
            '> ◦ ewallet\n' +
            '> ◦ settema\n' +
            '> ◦ tokenpln\n' +
            '> ◦ pomodoro\n' +
            '> ◦ belinokos\n' +
            '> ◦ mediadown\n' +
            '> ◦ paketdata\n' +
            '> ◦ topupgame\n' +
            '> ◦ gachanokos\n' +
            '> ◦ statzelapi\n' +
            '> ◦ buatvps 🅞\n' +
            '> ◦ listvps 🅞\n' +
            '> ◦ gantifile 🅞\n' +
            '> ◦ paneltoko 🅞\n' +
            '> ◦ panelnokos 🅞\n' +
            '> ◦ kelolaproduk 🅞\n' +
            '> ◦ paymentgateway 🅞'
        );

        await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
        try {
            await menureply(menuText);
        } catch (_) {
            await Reply(formatWithPrefix(menuText));
        }
        await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
        return true;
    }
};
