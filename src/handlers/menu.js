const fs = require('fs');
const chalk = require('chalk');
require('../../settings');

const { generateAllMenus, generateCategoryMenu, CATEGORY_LABELS, CATEGORY_ORDER } = require('../utils/autoMenu');

function sortCommandsStaircase(list) {
    return [...new Set(list.map((s) => String(s || '').trim()).filter(Boolean))].sort((a, b) => {
        const lenDiff = [...a].length - [...b].length;
        if (lenDiff !== 0) return lenDiff;
        return a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });
    });
}

function buildMenuBlock(title, items) {
    const sorted = sortCommandsStaircase(items);
    return `\`⌜ ${title} ⌟\`\n${sorted.map((item) => `> ◦ ${item}`).join('\n')}`;
}

function loadAutoMenus() {
    try {
        return generateAllMenus();
    } catch (e) {
        console.warn(chalk.yellow('[Menu] Auto-generate gagal, pakai fallback hardcoded:', e.message));
        return null;
    }
}

const autoMenus = loadAutoMenus();

if (autoMenus) {
    for (const [key, value] of Object.entries(autoMenus)) {
        global[key] = value;
    }
} else {
    global.menuai = buildMenuBlock('Menu AI', [
        'ai', 'grok', 'deepl', 'bingai', 'fluxai', 'gemini', 'venice', 'sunora',
        'aivideo', 'chatgpt', 'hyperai', 'ringkas', 'webpilot', 'deepchat',
        'deepseek', 'humanize', 'publicai', 'bananaai 🅟', 'nsfwcheck',
        'translate', 'powerbrain', 'autoai', 'autoanya 🅐'
    ]);

    global.menuanime = buildMenuBlock('Menu Anime', [
        'anilist', 'topanime', 'anischedule', 'rekomanime', 'tracemoe',
        'konachan', 'yande', 'animewall', 'kusonime'
    ]);

    global.menuchannel = buildMenuBlock('Menu Channel', [
        'idch', 'stalkch', 'chinfo', 'setch 🅞', 'chcreate 🅞', 'chname 🅞',
        'chdesc 🅞', 'chpp 🅞', 'chfollow 🅞', 'chunfollow 🅞', 'chmute 🅞',
        'chunmute 🅞', 'chptv 🅞', 'chvn 🅞', 'kirimch 🅞', 'sendch 🅞',
        'fwdch 🅞', 'playch 🅞'
    ]);

    global.menuroleplay = buildMenuBlock('Menu Roleplay', [
        'hug', 'pat', 'kiss', 'slap', 'cuddle', 'poke', 'blush', 'bonk',
        'bite', 'dance', 'rpprofile', 'rpmood', 'rpact'
    ]);

    global.menuam = buildMenuBlock('Menu Alight Motion', [
        'amprem', 'bulkam', 'setam 🅞', 'addptam 🅞',
        'delptam 🅞', 'listptam 🅞', 'statusbulkam', 'addreselleram', 'delreselleram',
        'listreselleram'
    ]);

    global.menujoin = buildMenuBlock('Menu Auto Join', [
        'join 🅞', 'cekjoin 🅞', 'autojoin 🅞', 'stopjoin 🅞'
    ]);

    global.menucall = buildMenuBlock('Menu Call', [
        'callgrup', 'calllink', 'playcall', 'skipcall', 'stopcall', 'callaudio', 'callmusic',
        'callqueue', 'callvideo', 'callinvite', 'callpair 🅞', 'callstatus', 'clearqueue',
        'callquality', 'callsetup 🅞', 'calllogout 🅞', 'callaudioquality'
    ]);

    global.menuclan = buildMenuBlock('Menu Clan', [
        'clanwar', 'claninfo', 'clanjoin', 'clankick', 'clanleave',
        'clancreate', 'claninvite', 'clanmembers', 'clanleaderboard',
        'clanxp', 'clanbank', 'clanboss', 'clanraid', 'clanrank', 'clanlevel',
        'clandesc', 'logoclan', 'clanraport', 'clanrename', 'clancheckin',
        'clandemote', 'clanpromote', 'clanupgrade', 'clanannounce', 'clanjoinraid',
        'clanwarscore', 'clanwaraccept', 'clanwarhistory'
    ]);

    global.menucpanelv1 = buildMenuBlock('Menu Cpanel V1', [
        '1gbv1', '2gbv1', '3gbv1', '4gbv1', '5gbv1', '6gbv1', '7gbv1', '8gbv1', '9gbv1',
        '10gbv1', 'unliv1', 'sinfov1', 'deluserv1', 'listuserv1', 'delserverv1',
        'listserverv1', 'setpterov1 🅞', 'addresellerv1 🅞', 'delresellerv1 🅞', 'listresellerv1'
    ]);

    global.menucpanelv2 = buildMenuBlock('Menu Cpanel V2', [
        '1gbv2', '2gbv2', '3gbv2', '4gbv2', '5gbv2', '6gbv2', '7gbv2', '8gbv2', '9gbv2',
        '10gbv2', 'unliv2', 'sinfov2', 'deluserv2', 'listuserv2', 'delserverv2',
        'listserverv2', 'setpterov2 🅞', 'addresellerv2 🅞', 'delresellerv2 🅞', 'listresellerv2'
    ]);

    global.menucpanelv3 = buildMenuBlock('Menu Cpanel V3', [
        '1gbv3', '2gbv3', '3gbv3', '4gbv3', '5gbv3', '6gbv3', '7gbv3', '8gbv3', '9gbv3',
        '10gbv3', 'unliv3', 'sinfov3', 'deluserv3', 'listuserv3', 'delserverv3',
        'statusptero 🅞', 'listserverv3', 'setpterov3 🅞', 'addresellerv3 🅞',
        'delresellerv3 🅞', 'listresellerv3'
    ]);

    global.menucpanel = buildMenuBlock('Menu Cpanel (3 Server)', [
        'menu cpanel v1', 'menu cpanel v2', 'menu cpanel v3', 'createadmin 🅞', 'cadp 🅞'
    ]);

    global.menudownload = buildMenuBlock('Menu Download', [
        'aio', 'splay', 'tiktoksticker', 'ttstiker', 'ytdlp', 'ytmp3', 'ytmp4', 'capcut', 'gdrive', 'tiktok', 'ytdlpa', 'ytplaylist',
        'spotify', 'threads', 'twitter', 'ytmusic', 'videy 🅟', 'bstation', 'facebook',
        'gitclone', 'ytmlirik', 'instagram', 'mediafire', 'tiktokmp3', 'ytmsearch',
        'snackvideo', 'soundcloud', 'ytdlpsetup 🅞', 'setytcookies 🅞'
    ]);

    global.menuenc = buildMenuBlock('Menu Enc', [
        'enchex', 'encmax', 'encsiu', 'encflat', 'enchard', 'encmini', 'encpack',
        'encghost', 'encinvis', 'enclight', 'encultra', 'enccustom', 'encmatrix',
        'encstrong', 'encbigsize'
    ]);

    global.menuephoto = buildMenuBlock('Menu Ephoto360', [
        'flagtext', '1917style', 'logomaker', 'royaltext', 'writetext', 'freecreate',
        'glitchtext', 'makingneon', 'neonglitch', 'sandsummer', 'flag3dtext',
        'galaxystyle', 'glowingtext', 'luxurygold', 'pixelglitch', 'summerbeach',
        'advancedglow', 'cartoonstyle', 'deletingtext', 'effectclouds', 'gradienttext',
        'lighteffects', 'blackpinklogo', 'papercutstyle', 'blackpinkstyle',
        'typographytext', 'underwatertext', 'watercolortext', 'galaxywallpaper',
        'multicoloredneon'
    ]);

    global.menuextra = buildMenuBlock('Menu Extra', [
        'bing', 'joox', 'cuaca', 'deepl', 'bingai', 'kahoot', 'vtuber', 'bingimg',
        'cekmail', 'ringkas', 'webtoon', 'bacamail', 'deepchat', 'dramabox', 'humanize',
        'tempmail', 'jooxlirik', 'kahootans', 'vtubernews', 'yttranscript',
        'dramaboxtrend', 'webtoondetail', 'dramaboxdetail'
    ]);

    global.menufun = buildMenuBlock('Menu Fun', [
        'coba', 'rate', 'bucin', 'jodoh', 'kapan', 'mimpi', 'puisi', 'putus', 'rules',
        'senja', 'siapa', 'sulap', 'tolak', 'top5', 'apakah', 'berapa', 'cekiq', 'dimana',
        'gombal', 'tembak', 'terima', 'akankah', 'bisakah', 'cekalay', 'cekhoki', 'cekimut',
        'cekjago', 'cekkece', 'cekkepo', 'cekkuat', 'ceklucu', 'ceknoob', 'cekwibu',
        'confess', 'menfess', 'mengapa', 'birthday', 'cekbaper', 'cekbijak', 'cekbucin',
        'cekgabut', 'cekgacha', 'cekgalak', 'cekjodoh', 'cekjujur', 'cekjulid', 'cekkarma',
        'cekkaya', 'cekkeren', 'cekkocak', 'ceklapar', 'ceklebay', 'ceklemot', 'cekmalas',
        'ceknolep', 'cekotaku', 'cekpacar', 'cekrajin', 'cekramah', 'ceksabar', 'ceksange',
        'ceksetia', 'ceksigma', 'ceksopan', 'cektolol', 'cektoxic', 'cektulus', 'haruskah',
        'renungan', 'bagaimana', 'cekcantik', 'cekcerdas', 'cekenergi', 'cekgamer', 'cekjenius',
        'cekjomblo', 'cekkhodam', 'cekmiskin', 'cekpintar', 'cekrezeki', 'ceksadboy',
        'ceksultan', 'cektampan', 'cektegas', 'cektinggi', 'cekyandere', 'faktaunik',
        'menfessku', 'soulmatch', 'banmenfess 🅞', 'cekbahagia', 'cekbirahi', 'cekganteng',
        'cekhumoris', 'cekkpopers', 'cekmenfess', 'cekngantuk', 'ceksadgirl', 'setbirthday',
        'balasconfess', 'balasmenfess', 'birthdaylist', 'blokmenfess', 'cekcreative',
        'cekdermawan', 'cekromantis', 'cektsundere', 'lapormenfess', 'tarikmenfess',
        'tolakmenfess', 'cekkepribadian', 'cekintrovert', 'cekkarismatik', 'cekpemberani',
        'samaranmenfess', 'unblokmenfess'
    ]);

    global.menugame = buildMenuBlock('Menu Game', [
        'ttc', '2048', 'dino', 'mbim', 'chess', 'plane', 'simon', 'snake', 'stack',
        'flappy', 'flybird', 'memory', 'riddle', 'tetris', 'wordle', 'dungeon', 'suitpvp',
        'asahotak', 'breakout', 'connect4', 'kataacak', 'richgame', 'tekateki',
        'werewolf', 'blackjack', 'family100', 'susunkata', 'tebakkata', 'tebakgame',
        'tebakhero', 'tebaklagu', 'tebaklogo', 'tictactoe', 'caklontong', 'tebakhewan',
        'tebakjorok', 'tebakkimia', 'tebaklirik', 'ulartangga', 'minesweeper',
        'sambungkata', 'siapakahaku', 'tebakanime', 'tebakgambar', 'tebaknegara',
        'tebakbendera', 'tebakinggris', 'tebakkalimat', 'tebakmakanan', 'tebakprofesi',
        'tebaktebakan', 'tebakgenshin', 'lengkapikalimat',
        'bomb', 'hangman', 'mathquiz', 'tebakangka', 'tebakemoji', 'stopgame'
    ]);

    global.menugroup = buildMenuBlock('Menu Group', [
        'afk', 'acc 🅐', 'poll', 'absen', 'claim', 'intro', 'limit', 'on 🅐', 'add 🅐', 'off 🅐',
        'gajoin', 'galist', 'linkgc', 'kick 🅐', 'mute 🅐', 'open 🅐', 'warn 🅐',
        'cekidgc', 'getppgc', 'topchat', 'approve 🅐', 'close 🅐', 'delppgc 🅐', 'gaend 🅐',
        'pinchat 🅐', 'setppgc 🅐', 'totag 🅐', 'cekabsen', 'giveaway', 'delete 🅐',
        'demote 🅐', 'tagall 🅐', 'unwarn 🅐', 'sider', 'cekonline', 'kicksider 🅐', 'groupinfo', 'listadmin',
        'rulesgrup', 'addsewa 🅞', 'delsewa 🅞', 'hidetag 🅐', 'promote 🅐', 'setleft 🅐',
        'setopen 🅐', 'unpinchat 🅐', 'autoreply 🅐', 'gacreate 🅐', 'gadelete 🅐', 'gareroll 🅐', 'listsewa 🅞',
        'listwarn', 'setclose 🅐', 'setintro 🅐', 'slowmode 🅐', 'resetchat 🅐',
        'resetwarn 🅐', 'selfthisgc 🅐', 'setdeskgc 🅐', 'setnamegc 🅐', 'addbadword 🅐', 'delbadword 🅐',
        'hapusabsen 🅐', 'mulaiabsen 🅐', 'mutemember 🅐', 'setwelcome 🅐',
        'listbadword 🅐', 'publicthisgc 🅐', 'resetlinkgc 🅐', 'addcmdsticker 🅐', 'delcmdsticker 🅐', 'listcmdsticker',
        'levelupnotif 🅐', 'setrulesgrup 🅐',
        'sistemsewa 🅞', 'unmutemember 🅐', 'settheme 🅐', 'cekonoff 🅐', 'jagagrup 🅐',
        'ass 🅐', 'antistikersound 🅐'
    ]);

    global.menujagagrup = buildMenuBlock('Menu Jaga Grup', [
        'jagagrup 🅐', 'panelgrup 🅐', 'cekonoff 🅐', 'on 🅐', 'off 🅐',
        'antilink 🅐', 'antilink2 🅐', 'antilinkwa 🅐', 'antilinkall 🅐',
        'antispam 🅐', 'antivirtex 🅐', 'antisticker 🅐', 'antistikersound 🅐', 'antidocument 🅐',
        'antihidetag 🅐', 'antibadword 🅐', 'antiswgc 🅐', 'antiswgckick 🅐',
        'antitagsw 🅐', 'antitagswkick 🅐', 'antijudol 🅐', 'antiphising 🅐',
        'welcome 🅐', 'left 🅐', 'levelupgrup 🅐', 'mutegrup 🅐',
        'slowmode 🅐', 'setopen 🅐', 'setclose 🅐', 'addbadword 🅐', 'delbadword 🅐'
    ]);

    global.menuislami = buildMenuBlock('Menu Islami', [
        'ayat', 'quran', 'surah', 'yasin', 'hadits', 'tahlil', 'tafsir', 'murottal',
        'ayatkursi', 'doaharian', 'kisahnabi', 'niatpuasa', 'dzikirpagi', 'asmaulhusna',
        'bacaanaswaja', 'bacaansholat', 'dzikirpetang', 'haditsarbain', 'jadwalsholat',
        'kisahsahabat', 'sholatsunnah', 'sholatjenazah', 'kalenderhijriah',
        'dzikirsebelumtidur', 'dzikirsetelahsholat'
    ]);

    global.menujadibot = buildMenuBlock('Menu Jadibot', [
        'jadibot 🅞', 'deljadibot 🅞', 'setjadibot 🅞', 'listjadibot 🅞',
        'stopjadibot 🅞', 'clonerstats 🅞', 'restartjadibot 🅞'
    ]);

    global.menujpm = buildMenuBlock('Menu Jpm', [
        'jpm 🅞', 'swgc 🅞', 'jpmtag 🅞', 'autojpm 🅞', 'autoswgc 🅞', 'jpmpilih 🅞',
        'stoppush 🅞', 'stopswgc 🅞', 'jpmstatus 🅞', 'autojpmtag 🅞', 'pushkontak 🅞',
        'setdelayjpm 🅞', 'stopautojpm 🅞', 'setdelayswgc 🅞', 'stopautoswgc 🅞',
        'setdelayjpmtag 🅞', 'stopautojpmtag 🅞', 'setdelayautoswgc 🅞',
        'setdelaypushkontak 🅞'
    ]);

    global.menuinspector = buildMenuBlock('Menu LID Inspector', [
        'jid', 'lid', 'ceklid', 'inspect', 'listlid', 'wastalk'
    ]);

    global.menumaker = buildMenuBlock('Menu Maker', [
        'hd', 'iqc', 'ektp', 'nokia', 'brat2', 'fakeff', 'fakeml', 'fakewa', 'remini', 'auvalys', 'fakeatm',
        'iqcpink', 'tobotak', 'tohitam', 'topixel', 'codesnap', 'darkness', 'fakecall',
        'fakedana', 'iqcmerah', 'kalender', 'kwitansi', 'pakustad', 'removebg', 'bananagen',
        'fakestory', 'faketweet', 'musiccard', 'tofigure 🅟', 'buatquotes', 'iqcwindows',
        'fakespotify', 'wrapped', 'spotifywrapped', 'lirikcard', 'lirikvid', 'lirikcode', 'boardingpass', 'commentquote', 'fakebankjago', 'fakefbkomen', 'fakesertifikat'
    ]);

    global.menuowner = buildMenuBlock('Menu Owner', [
        'ban 🅞', 'bcpc 🅞', 'bcgc 🅞', 'ping 🅞', 'botstatus 🅞', 'infoserver 🅞', 'testbutton 🅞', 'self 🅞', 'addbl 🅞', 'delbl 🅞', 'getsc 🅞', 'unban 🅞', 'cekapi 🅞', 'cekmenu', 'listoff 🅞',
        'backup 🅞', 'listbl 🅞', 'public 🅞', 'savedb 🅞', 'addprem 🅞', 'autobio 🅞', 'blpilih 🅞',
        'delprem 🅞', 'listban 🅞', 'setmenu 🅞', 'setallmenu 🅞', 'setquoted 🅞', 'label 🅞', 'addlimit 🅞', 'addowner 🅞', 'anticall 🅞', 'autoread 🅞',
        'buatgrup 🅞', 'dbstatus 🅞', 'dellimit 🅞', 'listgrub 🅞', 'listprem 🅞', 'outallgc 🅞',
        'outpilih 🅞', 'setblog 🅞', 'setlimit 🅞', 'addplugin 🅞', 'delplugin 🅞', 'developer 🅞',
        'getplugin 🅞', 'outopengc 🅞', 'setprefix 🅞', 'antidelete 🅞', 'autobackup 🅞', 'clearcache 🅞', 'listplugin 🅞',
        'outclosegc 🅞', 'setrestart 🅞', 'autoreactsw 🅞', 'settimezone 🅞', 'togglefitur 🅞',
        'clearsessions 🅞', 'levelupnotif 🅞', 'listgrubopen 🅞', 'reloadplugin 🅞', 'listgrubclose 🅞',
        'resetlimitall 🅞', 'setlimitharian 🅞',
        'updatesc 🅞', 'cekupdate 🅞', 'notifupdate 🅞', 'cekonoff 🅞',
        'autotyping 🅞', 'readsw 🅞', 'kirimch 🅞', 'sendch 🅞', 'fwdch 🅞',
        'getsw 🅞', 'listsw 🅞',
        'backupsesi 🅞', 'restoresesi 🅞', 'syncsesi 🅞', 'backupclone 🅞',
        'customreact 🅞', 'addreact 🅞', 'setreact 🅞', 'delreact 🅞', 'listreact 🅞',
        'clearreact 🅞', 'reactcount 🅞', 'savereact 🅞', 'setrules 🅞',
        'addmoney 🅞', 'delmoney 🅞', 'addbank 🅞', 'addexp 🅞', 'addlevel 🅞',
        'setlevel 🅞', 'adddiamond 🅞', 'addgold 🅞', 'addpotion 🅞', 'additem 🅞', 'delitem 🅞'
    ]);

    global.menusetup = buildMenuBlock('Menu Setup Bot', [
        'setpay 🅞', 'ceksetup 🅞', 'setascii 🅞', 'setimage 🅞', 'setowner 🅞',
        'setthumb 🅞', 'resetsetup 🅞', 'setbotname 🅞', 'setpackname 🅞',
        'setaudiomenu 🅞', 'setnamaowner 🅞'
    ]);

    global.menucloner = buildMenuBlock('Menu Setup Cloner', [
        'clonepay 🅞', 'cekcloner 🅞', 'clonestop 🅞', 'cloneascii 🅞', 'cloneaudio 🅞',
        'cloneimage 🅞', 'cloneowner 🅞', 'clonethumb 🅞', 'clonelogout 🅞',
        'resetcloner 🅞', 'clonebotname 🅞', 'clonerestart 🅞', 'clonepackname 🅞',
        'clonenamaowner 🅞', 'backupclone 🅞'
    ]);

    global.menuprem = buildMenuBlock('Menu Premium', [
        'tempo 🅟', 'videy 🅟', 'asupan 🅟', 'bananaai 🅟', 'tofigure 🅟', 'toprompt 🅟',
        'getcontact 🅟'
    ]);

    global.menuprimbon = buildMenuBlock('Menu Primbon', [
        'shio', 'tarot', 'weton', 'zodiak', 'artinama', 'fengshui', 'haribaik',
        'artimimpi', 'harisangar', 'jodohnama', 'nagasasra', 'arahrejeki',
        'peletweton', 'sifatusaha', 'angkatakdir', 'garistangan', 'khodamweton',
        'primbonjawa', 'rejekiweton', 'simbolmimpi', 'ramalancinta', 'ramalanjodoh',
        'tanggallahir', 'haripernikahan', 'potensipenyakit'
    ]);

    global.menurich = buildMenuBlock('Menu Rich Game', [
        'dam', 'ttc', 'uno', '2048', 'ceme', 'dino', 'ludo', 'mbim', 'pong', 'chess',
        'gaple', 'mafia', 'plane', 'poker', 'simon', 'snake', 'stack', 'whack', 'bjrich',
        'flappy', 'isekai', 'memory', 'sudoku', 'tetris', 'typing', 'wordle', 'destroy',
        'geodash', 'othello', 'breakout', 'connect4', 'mathrich', 'richcard', 'richcode',
        'richgame', 'richping', 'catchstar', 'colortest', 'richstats', 'richtable',
        'undercover', 'minesweeper', 'ulartanggarich'
    ]);

    global.menurpg = buildMenuBlock('Menu RPG', [
        'me', 'atm', 'beg', 'boss', 'cafe', 'cook', 'dice', 'duel', 'feed', 'heal', 'open', 'shop',
        'slot', 'arena', 'craft', 'crime', 'daily', 'gacha', 'kerja', 'kolam', 'level', 'marry', 'ojek', 'pasar',
        'quest', 'saham', 'sawer', 'tarik', 'akuntt', 'akunyt', 'bansos', 'bounty', 'casino', 'gajian', 'hourly',
        'kurir', 'livett', 'liveyt', 'maling', 'mining', 'mulung', 'nabung', 'nebang', 'ngamen', 'nguli', 'parkir',
        'polisi', 'redeem', 'repair', 'warnet', 'warteg', 'weekly', 'alchemy', 'bankcek', 'berburu', 'buykoin',
        'creatett', 'createyt', 'dailybox', 'divorce', 'enchant', 'endorse', 'kandang', 'levelup', 'lottery',
        'mancing', 'monthly', 'petshop', 'prestige', 'profile', 'upgrade', 'berdagang', 'berladang', 'bossfight',
        'buylimit', 'coinflip', 'cryptobuy', 'cryptosell', 'dragonraid', 'freelance', 'inventory', 'merampok',
        'transfer', 'adventure', 'blacksmith', 'waifugacha', 'cryptoprice', 'leaderboard', 'reincarnate',
        'selectskill', 'cryptoportfolio'
    ]);

    global.menusearch = buildMenuBlock('Menu Search', [
        'ptv', 'yts', 'play', 'anime', 'chord', 'lirik', 'sfile', 'waifu', 'berita',
        'gimage', 'playch 🅞', 'asupan 🅟', 'happymod', 'pinterest', 'playstore',
        'playtiktok', 'tiktoksearch',
        'wiki', 'kripto', 'nasa', 'detik', 'cookpad', 'mcpedl', 'hokchar', 'bioskop', 'jadwalbioskop'
    ]);

    global.menustalk = buildMenuBlock('Menu Stalk', [
        'ffstalk', 'igstalk', 'wastalk', 'npmstalk', 'mlbbstalk', 'githubstalk',
        'robloxstalk', 'tiktokstalk', 'telegramstalk', 'ytstalk'
    ]);

    global.menusticker = buildMenuBlock('Menu Stiker', [
        's', 'qc', 'swm', 'brat', 'sreact', 'stiker', 'saudio', 'qcpink', 'bratvid', 'qchitam',
        'qcputih', 'sticker', 'stikerly', 'bratgura', 'bratpink', 'emojigif', 'emojimix',
        'bratanime', 'stikerlydl', 'bratgambar', 'bratgambarhd',
        'smeme', 'ttp', 'attp', 'bratgreen'
    ]);

    global.menuaudio = buildMenuBlock('Menu Audio Studio', [
        '8d', 'robot', 'slowed', 'reverb', 'reverse', 'cutaudio', 'chipmunk',
        'bassboost', 'deepvoice', 'nightcore',
        'echo', 'earrape', 'fast', 'slow', 'fat', 'blown', 'smooth', 'tupai',
        'pitch', 'flanger', 'chorus', 'tremolo', 'distortion', 'apulsator'
    ]);

    global.menulist = buildMenuBlock('Menu Store', [
        'pay 🅐', 'done 🅐', 'list 🅐', 'qris', 'batal 🅐', 'rekap 🅞', 'proses 🅐',
        'addlist 🅐', 'dellist 🅐', 'setlist 🅐', 'clearlist 🅐', 'resetlist 🅐',
        'updatelist 🅐', 'setqriscode 🅞', 'viuprem 🅟', 'netflixprem 🅟'
    ]);

    global.menutools = buildMenuBlock('Menu Tools', [
        'qu', 'vv', 'vo', 'lid', 'ocr', 'rvo', 'rvo2', 'tod', 'tts', 'font', 'kbbi', 'dinzcdn', 'uguu', 'gempa',
        'ipwho', 'ssweb', 'togif', 'toimg', 'tomp3', 'tovn', 'tourl', 'wrml',
        'vov2', 'blur', 'catbox', 'volume', 'inspect', 'listlid', 'pixhost',
        'spoiler', 'vov2ext', 'viewonce', 'tempo 🅟', 'top4top',
        'tovideo', 'wastalk', 'esmtocjs', 'cjstoesm', 'harilibur', 'nikparser',
        'pomodoro', 'qrcustom', 'readmore', 'spamngl', 'carifitur', 'dnslookup',
        'livescore', 'shortlink', 'whatmusic', 'cekphising', 'text2sound',
        'toprompt 🅟', 'getcontact 🅟', 'infotourney', 'font1 - font10', 'sound1 - sound200',
        'calc', 'base64', 'text2biner', 'biner2text', 'barcode', 'kurs', 'jarak',
        'cekoperator', 'cekplat', 'kodebahasa', 'kodewilayah', 'cekwa', 'cekbio',
        'getpp', 'toptv', 'tofile', 'compress', 'compressvid', 'img2pdf',
        'speedtest', 'clonesite', 'cariloker', 'ingatkan', 'listingat', 'delingat',
        'virustotal', 'vt', 'cekvirus', 'setvtkey 🅞'
    ]);

    global.menuvercel = buildMenuBlock('Menu Vercel', [
        'vlist', 'vinfo', 'vdeploy', 'vdelete', 'vdomain', 'setvercel', 'vdeployments'
    ]);

    global.menuppob = buildMenuBlock('Menu Wiboostore', [
        'wb', 'wiboo', 'wbcek', 'wbbeli', 'wbsaldo', 'wbriwayat',
        'wbmode 🅞', 'wblogin 🅞', 'wbcookie 🅞', 'wbprofit 🅞', 'wbwallet 🅞'
    ]);

    global.menudigiflazz = buildMenuBlock('Menu Toko Topup & PPOB', [
        'toko', 'topupgame', 'pulsa', 'paketdata', 'tokenpln', 'ewallet',
        'cariproduk', 'beliproduk', 'isisaldo', 'saldosaya',
        'riwayatorder', 'cektransaksi', 'cekpln'
    ]);

    global.menudigiflazzowner = buildMenuBlock('Menu Owner Toko PPOB', [
        'paneltoko 🅞', 'kelolaproduk 🅞', 'paymentgateway 🅞',
        'saldomeldapay 🅞', 'tarikmeldapay 🅞', 'cektarikmeldapay 🅞',
        'saldodigiflazz 🅞', 'aturprofit 🅞', 'sinkronproduk 🅞',
        'modedigiflazz 🅞', 'tampilantoko 🅞', 'rekaptransaksi 🅞',
        'tiketdeposit 🅞', 'setujuiorder 🅞', 'tolakorder 🅞',
        'setujuideposit 🅞', 'tambahsaldo 🅞', 'kurangisaldo 🅞',
        'cekipserver 🅞', 'infokonfig 🅞'
    ]);

    global.menunokos = buildMenuBlock('Menu Nokos OTP', [
        'nokos', 'profilenokos', 'deponokos', 'cekdeponokos', 'bataldeponokos',
        'belinokos', 'layanannokos', 'negaranokos',
        'ceknokos', 'batalnokos', 'riwayatnokos'
    ]);

    global.menugachanokos = buildMenuBlock('Menu Gacha Nokos', [
        'gachanokos', 'cekotp', 'releasenokos', 'statzelapi'
    ]);

    global.menusetupppob = buildMenuBlock('Menu Setup PPOB & Nokos', [
        'paneltoko 🅞', 'kelolaproduk 🅞', 'paymentgateway 🅞',
        'saldomeldapay 🅞', 'tarikmeldapay 🅞', 'cektarikmeldapay 🅞',
        'saldodigiflazz 🅞', 'aturprofit 🅞', 'sinkronproduk 🅞',
        'modedigiflazz 🅞', 'tampilantoko 🅞', 'rekaptransaksi 🅞',
        'tiketdeposit 🅞', 'setujuiorder 🅞', 'tolakorder 🅞',
        'setujuideposit 🅞', 'tambahsaldo 🅞', 'kurangisaldo 🅞',
        'cekipserver 🅞', 'infokonfig 🅞',
        'panelnokos 🅞', 'setapikeynokos 🅞', 'saldonokos 🅞',
        'profitnokos 🅞', 'depositnokos 🅞', 'modenokos 🅞', 'rekapnokos 🅞'
    ]);
    global.menudigiflazzowner = global.menusetupppob;
    global.menunokosowner = global.menusetupppob;

    global.menuupdate = buildMenuBlock('Menu Update Baru', [
        'splay', 'tiktoksticker', 'ttstiker', 'virustotal', 'vt', 'autoanya 🅐',
        'label 🅞', 'createadmin 🅞', 'cadp 🅞', 'setallmenu 🅞',
        'profilenokos', 'deponokos', 'cekdeponokos', 'bataldeponokos',
        'wrapped', 'spotifywrapped', 'lirikcard', 'lirikvid', 'lirikcode', 'setquoted 🅞', 'setmenu 🅞', 'testbutton 🅞', 'testcase', 'bioskop', 'jadwalbioskop', 'ass 🅐', 'antistikersound 🅐',
        'dinzcdn', 'hd', 'remini', 'botstatus 🅞',
        'toko', 'topupgame', 'pulsa', 'paketdata', 'tokenpln', 'ewallet',
        'nokos', 'belinokos', 'gachanokos', 'statzelapi',
        'autoai', 'mediadown', 'settema', 'saudio', 'rvo',
        'todo', 'pomodoro', 'gantifile 🅞', 'buatvps 🅞', 'listvps 🅞',
        'paneltoko 🅞', 'kelolaproduk 🅞', 'paymentgateway 🅞', 'panelnokos 🅞'
    ]);

    global.menusewa = global.menugroup;
    global.menugc = global.menuowner;

    global.mainmenu = buildMenuBlock('Daftar Menu', [
        'allmenu', 'menu update', 'menu digiflazz', 'menu nokos', 'menu gachanokos', 'menu setupppob',
        'menu ai', 'menu am', 'menu enc', 'menu fun', 'menu jpm', 'menu lid',
        'menu ppob', 'menu rpg', 'menu call', 'menu clan', 'menu game', 'menu join', 'menu rich',
        'menu anime', 'menu audio', 'menu extra', 'menu group', 'menu jagagrup', 'menu maker',
        'menu owner', 'menu setup', 'menu stalk', 'menu store', 'menu tools', 'menu cloner',
        'menu ephoto', 'menu islami', 'menu search', 'menu stiker', 'menu vercel', 'menu channel',
        'menu jadibot', 'menu premium', 'menu primbon', 'menu download', 'menu roleplay',
        'menu cpanel v1', 'menu cpanel v2', 'menu cpanel v3'
    ]);

    global.allmenu = [
        global.menuai,
        global.menuanime,
        global.menuam,
        global.menuaudio,
        global.menuchannel,
        global.menujoin,
        global.menucall,
        global.menuclan,
        global.menucpanelv1,
        global.menucpanelv2,
        global.menucpanelv3,
        global.menudownload,
        global.menuenc,
        global.menuephoto,
        global.menuextra,
        global.menufun,
        global.menugame,
        global.menugroup,
        global.menujagagrup,
        global.menuislami,
        global.menujadibot,
        global.menujpm,
        global.menuinspector,
        global.menumaker,
        global.menuowner,
        global.menuppob,
        global.menuprem,
        global.menuprimbon,
        global.menurich,
        global.menuroleplay,
        global.menurpg,
        global.menusearch,
        global.menusetup,
        global.menucloner,
        global.menustalk,
        global.menusticker,
        global.menulist,
        global.menutools,
        global.menuvercel
    ].join('\n\n');
}

let file = require.resolve(__filename);
fs.unwatchFile(file);
fs.watchFile(file, () => {
    fs.unwatchFile(file);
    console.log(chalk.redBright(`Update ${__filename}`));
    delete require.cache[file];
    require(file);
});