const crypto = require('crypto');
const baileys = require('@whiskeysockets/baileys');
const customReact = require('../../services/custom-react');
const richMessage = require('../../services/rich-message');
const { CATEGORY_LABELS, CATEGORY_ORDER } = require('../../utils/autoMenu');

const boldChar = (c) => {
    const n = c.charCodeAt(0);
    if (n >= 97 && n <= 122) return String.fromCodePoint(0x1d5ee + (n - 97));
    if (n >= 65 && n <= 90) return String.fromCodePoint(0x1d5d4 + (n - 65));
    if (n >= 48 && n <= 57) return String.fromCodePoint(0x1d7ec + (n - 48));
    return c;
};
const bold = (s) => String(s).replace(/[a-zA-Z0-9]/g, boldChar);
const mdToUnicode = (s) => String(s).replace(/\*(.+?)\*/g, (_, t) => bold(t));

function ucapan() {
    let hour = 0;
    try {
        hour = parseInt(
            new Intl.DateTimeFormat('id-ID', {
                timeZone: global.db?.settings?.timezone || 'Asia/Jakarta',
                hour: 'numeric',
                hour12: false
            }).format(new Date()),
            10
        );
    } catch {
        hour = new Date().getHours();
    }
    if (hour >= 18) return 'Selamat Malam 🌙';
    if (hour >= 15) return 'Selamat Sore 🌇';
    if (hour >= 10) return 'Selamat Siang ☀️';
    if (hour >= 4) return 'Selamat Pagi 🌄';
    return 'Kok Belum Tidur Kak? 🥱';
}

function getVerificationMetadata(Dinz) {
    try {
        if (typeof Dinz?.AIRich?.generateVerificationMetadata === 'function') {
            return Dinz.AIRich.generateVerificationMetadata();
        }
        if (typeof baileys?.AIRich?.generateVerificationMetadata === 'function') {
            return baileys.AIRich.generateVerificationMetadata();
        }
    } catch {}
    return richMessage.buildFallbackVerification();
}

function makeMessageId() {
    if (typeof baileys.generateMessageIDV2 === 'function') return baileys.generateMessageIDV2();
    if (typeof baileys.generateMessageID === 'function') return baileys.generateMessageID();
    return '3EB0' + crypto.randomBytes(8).toString('hex').toUpperCase();
}

function buildRichPayload(Dinz, { title, inProgress, markdown, steps }) {
    const unifiedData = {
        __typename: 'GenAIUnifiedResponse',
        response_id: 'menu-' + crypto.randomBytes(4).toString('hex'),
        sections: [
            {
                __typename: 'GenAIUnifiedResponseSection',
                view_model: {
                    __typename: 'GenAISingleLayoutViewModel',
                    primitive: {
                        __typename: 'GenAIMarkdownTextUXPrimitive',
                        text: markdown || ''
                    }
                }
            },
            {
                __typename: 'GenAIUnifiedResponseSection',
                view_model: {
                    __typename: 'GenAISingleLayoutViewModel',
                    primitive: {
                        __typename: 'GenAIBotProgressStatusPrimitive',
                        title,
                        is_in_progress: inProgress,
                        icon: 'THINKING'
                    }
                }
            }
        ],
        embedded_screens: [
            {
                __typename: 'FOAUnifiedResponseEmbeddedScreen',
                title: 'Menu',
                content: [
                    {
                        __typename: 'FOAEmbeddedScreenContentTabbed',
                        tabs: [
                            {
                                __typename: 'FOAUnifiedResponseTab',
                                id: 'steps',
                                tab_header: 'Steps',
                                sections: [],
                                step_entries: steps.map((s) => ({
                                    __typename: 'GenAIStepThoughtEntry',
                                    header: s.header,
                                    body: s.body
                                }))
                            }
                        ]
                    }
                ]
            }
        ]
    };

    return {
        messageContextInfo: {
            deviceListMetadata: {},
            deviceListMetadataVersion: 2,
            messageSecret: crypto.randomBytes(32),
            botMetadata: {
                verificationMetadata: getVerificationMetadata(Dinz),
                botResponseId: crypto.randomUUID()
            },
            limitSharingV2: {
                sharingLimited: false,
                trigger: 1,
                limitSharingSettingTimestamp: Date.now(),
                initiatedByMe: true
            }
        },
        botForwardedMessage: {
            message: {
                richResponseMessage: {
                    messageType: 1,
                    unifiedResponse: {
                        data: Buffer.from(JSON.stringify(unifiedData)).toString('base64')
                    },
                    contextInfo: {
                        forwardingScore: 3,
                        isForwarded: true,
                        forwardedAiBotMessageInfo: {
                            botJid: '259786046210223@bot'
                        },
                        forwardOrigin: 4,
                        botMessageSharingInfo: {
                            botEntryPointOrigin: 1,
                            forwardScore: 4
                        }
                    }
                }
            }
        }
    };
}

async function sendRichEdit(Dinz, jid, id, editedMessage, userJid) {
    const edit = baileys.generateWAMessageFromContent(
        jid,
        {
            botForwardedMessage: {
                message: {
                    protocolMessage: {
                        key: {
                            remoteJid: jid,
                            fromMe: true,
                            id
                        },
                        type: 14,
                        editedMessage
                    }
                }
            }
        },
        {
            userJid,
            messageId: makeMessageId()
        }
    );
    await Dinz.relayMessage(jid, edit.message, { messageId: edit.key.id });
}

function collectCategoryData(pluginLoader, prefix) {
    const plugins = pluginLoader?.getLoadedPlugins ? pluginLoader.getLoadedPlugins() : [];
    const map = new Map();

    for (const entry of plugins) {
        let mod = null;
        try {
            if (entry.filePath && /\.(js|cjs)$/i.test(entry.filePath)) {
                mod = require(entry.filePath);
            }
        } catch {}

        const declaredCat = String(mod?.category || entry.category || '').toLowerCase();
        const folderCat = String(entry.folder || '').toLowerCase();
        let cat = folderCat || declaredCat || 'tools';
        if (['gachanokos', 'setupppob'].includes(declaredCat)) cat = declaredCat;
        else if (folderCat === 'digiflazzowner' || folderCat === 'nokosowner') cat = 'setupppob';

        if (!map.has(cat)) map.set(cat, new Map());
        const bucket = map.get(cat);

        const isOwner = Boolean(mod?.isOwner || entry.isOwner);
        const isPremium = Boolean(mod?.isPremium || entry.isPremium);
        const isAdmin = Boolean(mod?.isAdmin || entry.isAdmin);
        const badge = isOwner ? ' 🅞' : isPremium ? ' 🅟' : isAdmin ? ' 🅐' : '';

        const rawList =
            (Array.isArray(mod?.menuCommands) && mod.menuCommands.length && mod.menuCommands) ||
            (Array.isArray(entry.menuCommands) && entry.menuCommands.length && entry.menuCommands) ||
            entry.commands ||
            [];

        for (const rawCmd of rawList) {
            const clean = String(rawCmd || '').trim();
            if (!clean) continue;
            const hasBadge = /[🅐🅞🅟]/.test(clean);
            const pureCmd = clean.replace(/\s*[🅐🅞🅟]/g, '').trim();
            const fullCmd = pureCmd.startsWith(prefix) ? pureCmd : `${prefix}${pureCmd}`;
            const mark = hasBadge ? clean.slice(pureCmd.length) : badge;
            if (!bucket.has(fullCmd)) {
                bucket.set(fullCmd, { c: fullCmd, mark });
            }
        }
    }

    const orderedKeys = [
        ...CATEGORY_ORDER.filter((k) => map.has(k)),
        ...[...map.keys()].filter((k) => !CATEGORY_ORDER.includes(k)).sort()
    ];

    return orderedKeys
        .map((tag) => {
            const items = [...map.get(tag).values()].sort((a, b) => a.c.localeCompare(b.c));
            const rawLabel = CATEGORY_LABELS[tag] || `Menu ${tag.charAt(0).toUpperCase() + tag.slice(1)}`;
            return {
                tag,
                title: rawLabel.replace(/^Menu\s+/i, '').trim() || rawLabel,
                header: `꒰ ୨୧ ${rawLabel} ୨୧ ꒱`,
                items
            };
        })
        .filter((c) => c.items.length > 0);
}

async function sendRichCoTAllMenu(ctx) {
    const {
        Dinz, m, args = [], usedPrefix = '.', prefixMgr, pluginLoader,
        isCreator, isPrem, HITORI_RPG, getUserLimitInfo, Reply, menureply,
        sendMenuAudio, formatWithPrefix
    } = ctx;

    const pfx = prefixMgr ? prefixMgr.getDisplayPrefix(global.db?.settings) : usedPrefix || '.';
    const catData = collectCategoryData(pluginLoader, pfx);
    if (!catData.length) {
        await menureply(global.allmenu, { isAllMenu: true });
        return true;
    }

    const filterArg = String(args[0] || '').toLowerCase().trim();
    const picked = filterArg && filterArg !== '2' && filterArg !== 'rich'
        ? catData.filter((c) => c.tag === filterArg || c.title.toLowerCase().includes(filterArg))
        : [];
    const shown = picked.length ? picked : catData;
    const totalCmd = shown.reduce((acc, c) => acc + c.items.length, 0);

    const tz = global.db?.settings?.timezone || 'Asia/Jakarta';
    const timeStr = new Intl.DateTimeFormat('id-ID', {
        timeZone: tz,
        hour: '2-digit',
        minute: '2-digit'
    }).format(new Date());

    const modeStr = Dinz.public === false ? 'Self / Private' : 'Publik';
    const userObj = global.db?.users?.[m.sender] || {};
    const totalUsers = Object.keys(global.db?.users || {}).length;
    const userName = m.pushName || 'User';
    const statusUser = isCreator ? 'Owner 👑' : isPrem ? 'Premium ✦' : 'Free';
    const level = userObj.level ?? 0;
    const role = userObj.role || (HITORI_RPG?.getRole ? HITORI_RPG.getRole(level) : 'Pemula');

    let limitStr = isCreator || isPrem ? 'Unlimited ∞' : '-';
    try {
        if (!isCreator && !isPrem && typeof getUserLimitInfo === 'function') {
            const li = getUserLimitInfo(m.sender, isCreator);
            if (li) limitStr = `${li.remaining ?? li.limit ?? '-'} / ${li.max ?? li.daily ?? '-'}`;
        }
    } catch {}

    let expLine = '';
    try {
        if (HITORI_RPG?.xpRange) {
            const exp = userObj.exp || 0;
            const { min, xp, max } = HITORI_RPG.xpRange(level);
            const expNow = Math.max(0, exp - min);
            const pct = xp > 0 ? Math.max(0, Math.min(100, Math.round((expNow / xp) * 100))) : 0;
            const sisa = max - exp <= 0 ? `siap ${pfx}levelup` : `${max - exp} XP lagi`;
            expLine = `⭐ EXP: ${expNow} / ${xp} (${pct}%) • ${sisa}\n`;
        }
    } catch {}

    const userJid = Dinz.user?.id;
    const botname = global.botname || Dinz.user?.name || 'HuTao - MD';
    const ucpn = ucapan();
    const wm = global.packname || global.author || 'DinzID';

    const stepInfo = {
        header: `✨ ${botname} • ${ucpn}`,
        body:
            `👤 ${userName}\n` +
            `🕒 ${timeStr} • ${modeStr} • 👥 ${totalUsers} pengguna\n` +
            `📊 Level: ${level} (${role})\n` +
            `🎟️ Limit: ${limitStr} • ${statusUser}\n` +
            expLine +
            `📚 ${shown.length} kategori • ${totalCmd} perintah\n` +
            `🅞 = owner • 🅟 = premium • 🅐 = admin` +
            (wm ? `\n\n${wm}` : '')
    };

    let waMessage = null;
    try {
        const initial = buildRichPayload(Dinz, {
            title: 'Menyiapkan menu...',
            inProgress: true,
            markdown: '',
            steps: [
                stepInfo,
                {
                    header: 'Mengumpulkan perintah...',
                    body: `Membaca ${shown.length} kategori dan ${totalCmd} perintah.`
                }
            ]
        });
        waMessage = baileys.generateWAMessageFromContent(m.chat, initial, {
            userJid,
            messageId: makeMessageId()
        });
        await Dinz.relayMessage(m.chat, waMessage.message, { messageId: waMessage.key.id });
        await sendRichEdit(Dinz, m.chat, waMessage.key.id, waMessage.message, userJid);
    } catch {
        waMessage = null;
    }

    const steps = [stepInfo];
    const batchSize = shown.length > 12 ? Math.ceil(shown.length / 6) : 1;

    for (let i = 0; i < shown.length; i++) {
        const c = shown[i];
        steps.push({
            header: `${i + 1}. ${c.title} (${c.items.length})`,
            body: c.items.map((it) => `❀ ${it.c}${it.mark}`).join('\n')
        });

        const shouldEmitProgress =
            waMessage &&
            ((i + 1) % batchSize === 0 || i === shown.length - 1) &&
            i < shown.length - 1;

        if (shouldEmitProgress) {
            try {
                const progressPayload = buildRichPayload(Dinz, {
                    title: `Memuat kategori ${i + 1}/${shown.length}...`,
                    inProgress: true,
                    markdown: '',
                    steps: [...steps]
                });
                const waProgress = baileys.generateWAMessageFromContent(m.chat, progressPayload, {
                    userJid,
                    messageId: makeMessageId()
                });
                await sendRichEdit(Dinz, m.chat, waMessage.key.id, waProgress.message, userJid);
                await new Promise((r) => setTimeout(r, 280));
            } catch {}
        }
    }

    steps.push({
        header: '✅ Allmenu Success',
        body: `${shown.length} kategori • ${totalCmd} perintah berhasil ditampilkan.`
    });

    const finalPayload = buildRichPayload(Dinz, {
        title: 'Menu siap ✅',
        inProgress: true,
        markdown: '',
        steps
    });

    let sent = false;
    try {
        const waFinal = baileys.generateWAMessageFromContent(m.chat, finalPayload, {
            userJid,
            messageId: makeMessageId()
        });
        if (waMessage) {
            await sendRichEdit(Dinz, m.chat, waMessage.key.id, waFinal.message, userJid);
        } else {
            await Dinz.relayMessage(m.chat, waFinal.message, { messageId: waFinal.key.id });
            await sendRichEdit(Dinz, m.chat, waFinal.key.id, waFinal.message, userJid);
        }
        sent = true;
    } catch (err) {
        console.error('[ALLMENU] rich response gagal:', err?.message || err);
    }

    if (!sent) {
        const fallbackText = [
            `✨ ${bold(botname)}\nHalo ${userName}! ${ucpn}`,
            ...shown.map(
                (c) =>
                    mdToUnicode(c.header) +
                    '\n' +
                    c.items.map((it) => `❀ ${bold(it.c)}${it.mark}`).join('\n') +
                    '\n╰──⊹₊˚𓂃 ᥫ᭡ end of list… ₊˚⊹'
            ),
            mdToUnicode(wm)
        ].join('\n\n');
        await Reply(fallbackText).catch(() => Reply(formatWithPrefix(global.allmenu)));
    }

    if (typeof sendMenuAudio === 'function') {
        await new Promise((r) => setTimeout(r, 350));
        await sendMenuAudio().catch(() => {});
    }
    return true;
}

module.exports = {
    name: 'allmenu',
    category: 'menu',
    commands: ['allmenu', 'menu-all', 'menuall'],
    sendRichCoTAllMenu,

    async execute(ctx) {
        const { Dinz, m, args = [], command, Reply, menureply, sendMenuAudio, formatWithPrefix } = ctx;
        const hasCustomReact = customReact.hasCustomReactFor(Dinz, command || 'allmenu');

        if (!hasCustomReact) {
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
        }

        const allMenuStyle = Number(global.db?.settings?.allMenuStyle || 1);
        const firstArg = String(args[0] || '').toLowerCase().trim();
        const useRichMode = allMenuStyle === 2 || firstArg === '2' || firstArg === 'rich';

        try {
            if (useRichMode) {
                await sendRichCoTAllMenu(ctx);
            } else {
                await menureply(global.allmenu, { isAllMenu: true });
                await sendMenuAudio();
            }
            if (!hasCustomReact) {
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            }
        } catch (e) {
            await Reply(formatWithPrefix(global.allmenu));
            await sendMenuAudio().catch(() => {});
            if (!hasCustomReact) {
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            }
        }
        return true;
    }
};
