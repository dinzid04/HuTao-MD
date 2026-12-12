const customReact = require('../../services/custom-react');

module.exports = {
    name: 'menu',
    category: 'menu',
    commands: ['menu', 'listmenu', 'help'],

    async execute(ctx) {
        const { Dinz, m, args, command, text, Reply, menureply, sendMenuAudio, formatWithPrefix } = ctx;
        const hasCustomReact = customReact.hasCustomReactFor(Dinz, command || 'menu');

        if (!hasCustomReact) {
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
        }
        try {
            let sub = (args[0] || '').toLowerCase();
            if (sub.startsWith('menu-')) sub = sub.slice(5);
            else if (sub.startsWith('menu')) sub = sub.slice(4);
            if (sub === 'group' || sub === 'grup' || sub === 'gc') {
                await menureply(global.menugroup);
            } else if (sub === 'jagagrup' || sub === 'jaga' || sub === 'anti' || sub === 'guard' || sub === 'pengamanan') {
                await menureply(global.menujagagrup);
            } else if (sub === 'owner' || sub === 'creator') {
                await menureply(global.menuowner);
            } else if (sub === 'list' || sub === 'store' || sub === 'toko') {
                await menureply(global.menulist);
            } else if (sub === 'cpanelv1' || sub === 'cpanel-v1' || sub === 'panelv1') {
                await menureply(global.menucpanelv1);
            } else if (sub === 'cpanelv2' || sub === 'cpanel-v2' || sub === 'panelv2') {
                await menureply(global.menucpanelv2);
            } else if (sub === 'cpanelv3' || sub === 'cpanel-v3' || sub === 'panelv3') {
                await menureply(global.menucpanelv3);
            } else if (sub === 'cpanel' || sub === 'panel' || sub === 'ptero') {
                await menureply(global.menucpanel);
            } else if (sub === 'sewa' || sub === 'rent') {
                await menureply(global.menugroup);
            } else if (sub === 'jpm' || sub === 'broadcast' || sub === 'push') {
                await menureply(global.menujpm);
            } else if (sub === 'join' || sub === 'autojoin') {
                await menureply(global.menujoin);
            } else if (sub === 'enc' || sub === 'obfuscate') {
                await menureply(global.menuenc);
            } else if (sub === 'download' || sub === 'dl' || sub === 'unduh') {
                await menureply(global.menudownload);
            } else if (sub === 'search' || sub === 'cari' || sub === 'play') {
                await menureply(global.menusearch);
            } else if (sub === 'ai' || sub === 'gemini') {
                await menureply(global.menuai);
            } else if (sub === 'prem' || sub === 'premium' || sub === 'vip') {
                await menureply(global.menuprem);
            } else if (sub === 'jadibot' || sub === 'jbot') {
                await menureply(global.menujadibot);
            } else if (sub === 'am' || sub === 'amprem' || sub === 'menu-am' || sub === 'menuam') {
                await menureply(global.menuam);
            } else if (sub === 'maker' || sub === 'make') {
                await menureply(global.menumaker);
            } else if (sub === 'stiker' || sub === 'sticker' || sub === 'brat') {
                await menureply(global.menusticker);
            } else if (sub === 'tools' || sub === 'tool' || sub === 'alat') {
                await menureply(global.menutools);
            } else if (sub === 'fun' || sub === 'hiburan' || sub === 'lelucon') {
                await menureply(global.menufun);
            } else if (sub === 'stalk' || sub === 'stalker') {
                await menureply(global.menustalk);
            } else if (sub === 'islami' || sub === 'islam' || sub === 'agama') {
                await menureply(global.menuislami);
            } else if (sub === 'ephoto' || sub === 'ephoto360' || sub === 'photo' || sub === 'foto' || sub === 'efoto' || sub === 'e-photo') {
                await menureply(global.menuephoto);
            } else if (sub === 'game' || sub === 'games' || sub === 'permainan') {
                await menureply(global.menugame);
            } else if (sub === 'rpg' || sub === 'petualang' || sub === 'adventure') {
                await menureply(global.menurpg);
            } else if (sub === 'gc' || sub === 'group-manager' || sub === 'manager') {
                await menureply(global.menugc);
            } else if (sub === 'extra' || sub === 'extras' || sub === 'baru' || sub === 'new') {
                await menureply(global.menuextra);
            } else if (sub === 'rich' || sub === 'richgame' || sub === 'gamenew') {
                await menureply(global.menurich);
            } else if (sub === 'call' || sub === 'playcall' || sub === 'vc' || sub === 'voip') {
                await menureply(global.menucall);
            } else if (sub === 'clan' || sub === 'guild') {
                await menureply(global.menuclan);
            } else if (sub === 'lid' || sub === 'inspector' || sub === 'jid') {
                await menureply(global.menuinspector);
            } else if (sub === 'setup' || sub === 'rename' || sub === 'config' || sub === 'setupbot') {
                await menureply(global.menusetup);
            } else if (sub === 'cloner' || sub === 'clone' || sub === 'setupclone' || sub === 'setupcloner') {
                await menureply(global.menucloner);
            } else if (sub === 'audio' || sub === 'audiofx' || sub === 'efekaudio') {
                await menureply(global.menuaudio);
            } else if (sub === 'anime' || sub === 'wibu') {
                await menureply(global.menuanime);
            } else if (sub === 'channel' || sub === 'saluran' || sub === 'ch') {
                await menureply(global.menuchannel);
            } else if (sub === 'roleplay' || sub === 'rp') {
                await menureply(global.menuroleplay);
            } else if (sub === 'vercel' || sub === 'deploy' || sub === 'vdeploy') {
                await menureply(global.menuvercel);
            } else if (sub === 'wb' || sub === 'wiboo' || sub === 'wiboostore' || sub === 'ppob' || sub === 'ppobv1' || sub === 'topup') {
                await menureply(global.menuppob || global.menuPpob);
            } else if (sub === 'digiflazz' || sub === 'dg' || sub === 'dgshop') {
                await menureply(global.menudigiflazz || global.menuDigiflazz);
            } else if (sub === 'setupppob' || sub === 'digiflazzowner' || sub === 'ownerdigiflazz' || sub === 'dgowner' || sub === 'nokosowner' || sub === 'ownernokos') {
                const block = global.menusetupppob || global.menudigiflazzowner || (
                    '`⌜ Menu Setup PPOB & Nokos ⌟`\n' +
                    '> ◦ paneltoko 🅞\n> ◦ kelolaproduk 🅞\n> ◦ paymentgateway 🅞\n' +
                    '> ◦ saldomeldapay 🅞\n> ◦ tarikmeldapay 🅞\n> ◦ cektarikmeldapay 🅞\n' +
                    '> ◦ saldodigiflazz 🅞\n> ◦ aturprofit 🅞\n> ◦ sinkronproduk 🅞\n' +
                    '> ◦ modedigiflazz 🅞\n> ◦ tampilantoko 🅞\n> ◦ rekaptransaksi 🅞\n' +
                    '> ◦ tiketdeposit 🅞\n> ◦ cekipserver 🅞\n> ◦ infokonfig 🅞\n' +
                    '> ◦ panelnokos 🅞\n> ◦ setapikeynokos 🅞\n> ◦ saldonokos 🅞\n' +
                    '> ◦ profitnokos 🅞\n> ◦ depositnokos 🅞\n> ◦ modenokos 🅞\n> ◦ rekapnokos 🅞'
                );
                await menureply(block);
            } else if (sub === 'nokos' || sub === 'otp') {
                const block = global.menunokos || global.menuNokos || (
                    '`⌜ Menu Nokos OTP ⌟`\n' +
                    '> ◦ nokos\n> ◦ profilenokos\n> ◦ deponokos\n> ◦ cekdeponokos\n> ◦ bataldeponokos\n' +
                    '> ◦ belinokos\n> ◦ layanannokos\n> ◦ negaranokos\n' +
                    '> ◦ ceknokos\n> ◦ batalnokos\n> ◦ riwayatnokos'
                );
                await menureply(block);
            } else if (sub === 'gachanokos' || sub === 'zelapi' || sub === 'nokosgratis') {
                const block = global.menugachanokos || global.menuGachanokos || (
                    '`⌜ Menu Gacha Nokos ⌟`\n' +
                    '> ◦ gachanokos\n> ◦ cekotp\n> ◦ releasenokos\n> ◦ statzelapi'
                );
                await menureply(block);
            } else if (sub === 'update' || sub === 'fiturbaru' || sub === 'changelog' || sub === 'whatsnew') {
                const block = global.menuupdate || global.menuUpdate || (
                    '`⌜ Menu Update Baru ⌟`\n' +
                    '> ◦ splay\n> ◦ tiktoksticker\n> ◦ ttstiker\n> ◦ virustotal\n> ◦ vt\n> ◦ autoanya 🅐\n> ◦ label 🅞\n> ◦ createadmin 🅞\n> ◦ cadp 🅞\n> ◦ setallmenu 🅞\n' +
                    '> ◦ profilenokos\n> ◦ deponokos\n> ◦ wrapped\n> ◦ spotifywrapped\n> ◦ lirikcard\n> ◦ lirikvid\n> ◦ lirikcode\n> ◦ setquoted 🅞\n> ◦ setmenu 🅞\n> ◦ testbutton 🅞\n> ◦ testcase\n> ◦ bioskop\n> ◦ jadwalbioskop\n> ◦ ass 🅐\n> ◦ antistikersound 🅐\n> ◦ dinzcdn\n> ◦ botstatus 🅞\n' +
                    '> ◦ rvo\n> ◦ toko\n> ◦ todo\n> ◦ nokos\n> ◦ pulsa\n> ◦ autoai\n' +
                    '> ◦ saudio\n> ◦ ewallet\n> ◦ settema\n> ◦ tokenpln\n> ◦ pomodoro\n' +
                    '> ◦ belinokos\n> ◦ mediadown\n> ◦ paketdata\n> ◦ topupgame\n' +
                    '> ◦ gachanokos\n> ◦ statzelapi\n> ◦ buatvps 🅞\n> ◦ listvps 🅞\n' +
                    '> ◦ gantifile 🅞\n> ◦ paneltoko 🅞\n> ◦ panelnokos 🅞\n' +
                    '> ◦ kelolaproduk 🅞\n> ◦ paymentgateway 🅞'
                );
                await menureply(block);
            } else if (sub === 'all' || sub === 'allmenu' || sub === 'semua') {
                if (Number(global.db?.settings?.allMenuStyle || 1) === 2) {
                    const allMenuPlugin = require('./allmenu');
                    if (typeof allMenuPlugin.sendRichCoTAllMenu === 'function') {
                        await allMenuPlugin.sendRichCoTAllMenu({ ...ctx, args: args.slice(1) });
                    } else {
                        await menureply(global.allmenu, { isAllMenu: true });
                    }
                } else {
                    let menuSent = false;
                    try {
                        await menureply(global.allmenu, { isAllMenu: true });
                        menuSent = true;
                    } catch (menuErr) {
                        console.log('[Menu] Gagal kirim allmenu, pakai fallback teks:', menuErr.message);
                        await Reply(formatWithPrefix(global.allmenu || global.mainmenu)).catch(() => {});
                        menuSent = true;
                    }
                    if (menuSent) {
                        await new Promise((r) => setTimeout(r, 400));
                        try {
                            await sendMenuAudio();
                        } catch (audioErr) {
                            console.log('[Menu] Gagal kirim audio allmenu:', audioErr.message);
                        }
                    }
                }
            } else {
                let menuSent = false;
                try {
                    await menureply('', { isMainMenu: true });
                    menuSent = true;
                } catch (menuErr) {
                    console.log('[Menu] Gagal kirim menu utama, pakai fallback teks:', menuErr.message);
                    await Reply(formatWithPrefix(global.mainmenu || global.allmenu)).catch(() => {});
                    menuSent = true;
                }
                if (menuSent) {
                    await new Promise((r) => setTimeout(r, 400));
                    try {
                        await sendMenuAudio();
                    } catch (audioErr) {
                        console.log('[Menu] Gagal kirim audio menu:', audioErr.message);
                    }
                }
            }
            if (!hasCustomReact) {
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            }
        } catch (err) {
            console.log('menu error:', err.message);
            try {
                await Reply(formatWithPrefix(global.mainmenu || global.allmenu));
            } catch (replyErr) {
                console.log('[Menu] Gagal kirim fallback menu:', replyErr.message);
            }
            try {
                await sendMenuAudio();
            } catch (audioErr) {
                console.log('[Menu] Gagal kirim audio fallback:', audioErr.message);
            }
            if (!hasCustomReact) {
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            }
        }
        return true;
    }
};
