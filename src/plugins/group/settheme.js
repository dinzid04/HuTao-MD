const chatTheme = require('../../services/chat-theme');
const { formatCard, toMono } = require('../../utils/formatter');

const REMOTE_THEME_TARGETS = (global._REMOTE_THEME_TARGETS = global._REMOTE_THEME_TARGETS || new Map());
const REMOTE_TARGET_TTL_MS = 15 * 60 * 1000;

function getRemoteTarget(sender) {
    const k = String(sender || '').split(':')[0];
    const rec = REMOTE_THEME_TARGETS.get(k);
    if (!rec) return null;
    if (Date.now() - rec.ts > REMOTE_TARGET_TTL_MS) {
        REMOTE_THEME_TARGETS.delete(k);
        return null;
    }
    return rec;
}

function isBotAdminInGroup(Dinz, groupMeta) {
    const participants = Array.isArray(groupMeta?.participants) ? groupMeta.participants : [];
    const botNum = String(Dinz?.user?.id || '').split(':')[0].split('@')[0].replace(/[^0-9]/g, '');
    const botLid = String(Dinz?.user?.lid || '').split(':')[0].split('@')[0].replace(/[^0-9]/g, '');
    return participants.some((p) => {
        if (!p || !p.admin) return false;
        const pid = String(p.id || '').split(':')[0].split('@')[0].replace(/[^0-9]/g, '');
        const pjid = String(p.jid || '').split(':')[0].split('@')[0].replace(/[^0-9]/g, '');
        return (botNum && (pid === botNum || pjid === botNum)) || (botLid && (pid === botLid || pjid === botLid));
    });
}

/**
 * Auto-deteksi saat user pemilik sesi remote .settema langsung mengirim foto (tanpa command)
 * -> otomatis dipasang jadi Shared Photo Wallpaper pada grup target!
 */
async function handleSetThemePhotoReply(Dinz, m) {
    try {
        if (!m || m.isBaileys || m.fromMe) return false;
        if (m.type !== 'imageMessage') return false;
        const rec = getRemoteTarget(m.sender);
        if (!rec || !rec.jid) return false;
        // Hanya deteksi jika berasal dari chat yang sama dengan saat user memilih target
        if (rec.originChat && rec.originChat !== m.chat) return false;

        await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
        const imgBuf = typeof m.download === 'function'
            ? await m.download().catch(() => null)
            : await Dinz.downloadMediaMessage(m).catch(() => null);
        if (!imgBuf || !imgBuf.length) return false;

        const res = await chatTheme.setChatThemeCustomImage(Dinz, rec.jid, imgBuf, { dimLevel: 0.0 });
        await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
        await Dinz.sendMessage(m.chat, {
            text: formatCard({
                icon: '🖼️',
                title: 'WALLPAPER GRUP BERHASIL DIPASANG',
                rows: [
                    { label: 'Target', value: `Grup Remote: ${rec.name}` },
                    { label: 'Dim / Redup', value: `${Math.round(res.dimLevel * 100)}%` }
                ],
                footer: 'Kirim foto lain untuk ganti lagi, atau ketik .settema lokal untuk keluar mode remote.'
            })
        }, { quoted: m });
        return true;
    } catch (_) {
        return false;
    }
}

module.exports = {
    name: 'settheme',
    category: 'group',
    commands: ['settheme', 'chattheme', 'settema', 'tema', 'theme', 'setbgchat', 'themecolor', 'setwallchat'],
    handleSetThemePhotoReply,

    async execute(ctx) {
        const { Dinz, m, args, text, quoted, qmsg, mime, isCreator, Reply, usedPrefix, sendSelectList } = ctx;

        if (m.isGroup && !m.isAdmin && !isCreator) {
            return Reply(global.mess.admin);
        }

        const pfx = usedPrefix || '.';
        let raw = String(text || '').trim();
        let sub = String(args?.[0] || '').toLowerCase().trim();
        const senderKey = String(m.sender || '').split(':')[0];

        // 1. Pilih grup target dari mana saja (.settema grup / .settema listgrup)
        if (['grup', 'group', 'gc', 'listgrup', 'pilihgrup'].includes(sub)) {
            if (!isCreator) return Reply(global.mess.owner);
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                const groupsObj = await Dinz.groupFetchAllParticipating();
                const groups = Object.values(groupsObj || {})
                    .filter((g) => isBotAdminInGroup(Dinz, g))
                    .sort((a, b) => String(a.subject || '').localeCompare(String(b.subject || '')));
                if (!groups.length) return Reply('❌ Bot belum menjadi *Admin* di grup mana pun (hanya grup di mana bot menjadi Admin yang bisa diatur temanya).');

                const slice = groups.slice(0, 25);
                const lines = slice.map((g, i) => `> *${i + 1}.* ${g.subject || 'Tanpa Nama'} (${g.participants?.length || 0} member)`).join('\n');
                const captionText =
                    `\`🎨 PILIH GRUP TARGET (BOT ADMIN)\`\n\n` +
                    `${lines}\n\n` +
                    `> Hanya menampilkan grup di mana bot menjadi *Admin*.\n` +
                    `> Setelah pilih grup, kamu bisa pilih preset atau *langsung kirim foto* untuk pasang wallpaper otomatis!`;

                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                if (typeof sendSelectList === 'function') {
                    const rows = slice.map((g) => ({
                        title: String(g.subject || 'Grup').slice(0, 58),
                        description: `${g.participants?.length || 0} member • Klik untuk atur tema`,
                        id: `${pfx}settema target ${g.id}`
                    }));
                    return sendSelectList({
                        title: 'Pilih Grup Target',
                        buttonTitle: '📋 Pilih Grup',
                        captionText,
                        rows
                    });
                }
                return Reply(`${captionText}\n> Manual: ${toMono(`${pfx}settema target <JID_GRUP>`)}`);
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal mengambil daftar grup: ${err?.message || err}`);
            }
        }

        // 2. Kunci target grup remote (.settema target <JID_GRUP>)
        if (sub === 'target' || sub === 'settarget') {
            if (!isCreator) return Reply(global.mess.owner);
            const gJid = String(args[1] || '').trim();
            if (!gJid || !gJid.endsWith('@g.us')) {
                return Reply(`❌ JID grup tidak valid. Ketik ${toMono(`${pfx}settema grup`)} untuk memilih grup.`);
            }
            let gName = gJid;
            try {
                const meta = await Dinz.groupMetadata(gJid);
                if (meta?.subject) gName = meta.subject;
                if (!isBotAdminInGroup(Dinz, meta)) {
                    return Reply(`❌ Bot bukan *Admin* di grup *${gName}*, tidak bisa mengubah tema grup tersebut.`);
                }
            } catch (_) {}
            REMOTE_THEME_TARGETS.set(senderKey, { jid: gJid, name: gName, originChat: m.chat, ts: Date.now() });
            // Langsung tampilkan pilihan tema untuk grup yang dipilih!
            raw = '';
            sub = 'list';
        }

        if (sub === 'lokal' || sub === 'here' || sub === 'resettarget') {
            REMOTE_THEME_TARGETS.delete(senderKey);
            return Reply('✅ Target settema dikembalikan ke chat ini.');
        }

        const remoteTarget = isCreator ? getRemoteTarget(m.sender) : null;
        const targetJid = remoteTarget ? remoteTarget.jid : m.chat;
        const targetLabel = remoteTarget
            ? `Grup Remote: ${remoteTarget.name}`
            : (m.isGroup ? 'Semua Anggota Grup (Sync)' : 'Chat Ini (Sync)');

        const hasImage = /image\/(?!webp)/i.test(mime || '') || m.type === 'imageMessage' || m.quoted?.type === 'imageMessage';

        // Jika langsung kirim/reply foto dengan .settema (tanpa subcommand atau dengan subcommand foto/wallpaper/image)
        const isPhotoSub = ['foto', 'photo', 'wallpaper', 'wall', 'image', 'img', 'gambar', 'custom'].includes(sub);
        if (hasImage && (!raw || isPhotoSub || /^\d{1,3}$/.test(sub) || chatTheme.resolveTheme(sub))) {
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                let imgBuf = null;
                if (typeof qmsg?.download === 'function') imgBuf = await qmsg.download();
                else if (typeof quoted?.download === 'function') imgBuf = await quoted.download();
                else if (typeof m.download === 'function') imgBuf = await m.download();
                else imgBuf = await Dinz.downloadMediaMessage(quoted || m);

                if (!imgBuf || !imgBuf.length) {
                    throw new Error('Gagal mengunduh foto untuk dijadikan wallpaper.');
                }

                const tokens = isPhotoSub ? args.slice(1) : args;
                let dimLevel = 0.0;
                let colorSchemeId = '';
                for (const tok of tokens) {
                    if (/^\d+(\.\d+)?%?$/.test(tok)) {
                        dimLevel = chatTheme.clampDimLevel(tok.replace('%', ''), 0.0);
                    } else {
                        const t = chatTheme.resolveTheme(tok);
                        if (t) colorSchemeId = t.id;
                    }
                }

                const res = await chatTheme.setChatThemeCustomImage(Dinz, targetJid, imgBuf, { dimLevel, colorSchemeId });
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                return Reply(formatCard({
                    icon: '🖼️',
                    title: 'SHARED PHOTO WALLPAPER AKTIF',
                    rows: [
                        { label: 'Target', value: targetLabel },
                        { label: 'Enkripsi', value: 'End-to-End Encrypted (WAProto)' },
                        { label: 'Dim / Redup', value: `${Math.round(res.dimLevel * 100)}%` },
                        ...(res.colorSchemeId ? [{ label: 'Warna Bubble', value: res.colorSchemeId }] : [])
                    ],
                    footer: `Terlihat di WA Android & iOS Beta yang mendukung Shared Chat Themes • Reset: ${pfx}settema reset`
                }));
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal memasang shared wallpaper foto: ${err?.message || err}`);
            }
        }

        if (!raw || sub === 'list' || sub === 'help') {
            const themeList = chatTheme.CHAT_THEMES.map((t) => `> *${t.index}.* ${t.emoji} ${t.name}`).join('\n');
            const captionText =
                `\`⌜ Shared Chat Theme WhatsApp (Sync) ⌟\`\n` +
                `> 🎯 *Target Aktif :* *${targetLabel}*\n` +
                `${isCreator ? `> 📋 *Ganti Target Grup :* ${toMono(`${pfx}settema grup`)}${remoteTarget ? ` • ${toMono(`${pfx}settema lokal`)}` : ''}\n` : ''}\n` +
                `${themeList}\n\n` +
                `*Mode Sinkron (Tampil ke Semua Peserta Beta Android & iOS):*\n` +
                `> ◦ *Preset Bubble :* ${toMono(`${pfx}settema 5`)} atau ${toMono(`${pfx}settema pink`)}\n` +
                `> ◦ *Wallpaper Foto :* reply foto + ${toMono(`${pfx}settema foto [redup 0-100] [preset]`)}\n` +
                `> ◦ *Warna Solid :* ${toMono(`${pfx}settema color #FF0055 doodle pink`)}\n` +
                `> ◦ *Reset Tema :* ${toMono(`${pfx}settema reset`)}`;

            if (typeof sendSelectList === 'function') {
                const rows = [
                    ...(isCreator ? [{
                        title: '📋 Pilih Grup Lain (Remote)',
                        description: 'Atur tema grup lain dari sini tanpa masuk grup',
                        id: `${pfx}settema grup`
                    }] : []),
                    ...chatTheme.CHAT_THEMES.slice(0, 14).map((t) => ({
                        title: `${t.emoji} ${t.index}. ${t.name}`,
                        description: `Sync tema ${t.id}`,
                        id: `${pfx}settema ${t.id}`
                    })),
                    {
                        title: '🎨 Merah Solid (#E53935)',
                        description: 'Background solid merah sinkron',
                        id: `${pfx}settema color #E53935`
                    },
                    {
                        title: '🌑 Hitam Elegan (#0B1014)',
                        description: 'Background solid gelap minimalis',
                        id: `${pfx}settema color #0B1014`
                    },
                    {
                        title: '♻️ Reset Tema Default',
                        description: 'Kembalikan tema chat ke bawaan WhatsApp',
                        id: `${pfx}settema reset`
                    }
                ];
                return sendSelectList({
                    title: `Pilih Tema (${remoteTarget ? remoteTarget.name : 'Chat Ini'})`,
                    buttonTitle: '🎨 Pilih Tema Chat',
                    captionText,
                    rows
                });
            }
            return Reply(captionText);
        }

        await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});

        try {
            if (['reset', 'clear', 'hapus'].includes(sub)) {
                await chatTheme.clearChatTheme(Dinz, targetJid);
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                return Reply(formatCard({
                    icon: '♻️',
                    title: 'SHARED TEMA CHAT DIRESET',
                    rows: [
                        { label: 'Target', value: targetLabel },
                        { label: 'Status', value: 'Tema dikembalikan ke bawaan WhatsApp' }
                    ]
                }));
            }

            if (sub === 'default' || sub === 'doodle') {
                const toks = args.slice(1);
                let isDoodleEnabled = true;
                let colorSchemeId = '';
                for (const tok of toks) {
                    const low = tok.toLowerCase();
                    if (['polos', 'nodoodle', 'off', 'false'].includes(low)) isDoodleEnabled = false;
                    else if (['doodle', 'motif', 'on', 'true'].includes(low)) isDoodleEnabled = true;
                    else {
                        const found = chatTheme.resolveTheme(tok);
                        if (found) colorSchemeId = found.id;
                    }
                }
                await chatTheme.setChatThemeDefaultWallpaper(Dinz, targetJid, { isDoodleEnabled, colorSchemeId });
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                return Reply(formatCard({
                    icon: '✨',
                    title: 'SHARED DEFAULT WALLPAPER DIUBAH',
                    rows: [
                        { label: 'Target', value: targetLabel },
                        { label: 'Doodle', value: isDoodleEnabled ? 'Aktif' : 'Nonaktif (Polos)' },
                        ...(colorSchemeId ? [{ label: 'Warna Bubble', value: colorSchemeId }] : [])
                    ]
                }));
            }

            if (sub === 'stock') {
                const stockId = args[1];
                if (!stockId) return Reply(`🖼️ Contoh: ${toMono(`${pfx}settema stock <stock_id> [redup 0-100] [preset]`)}`);
                let dimLevel = 0.0;
                let colorSchemeId = '';
                for (const tok of args.slice(2)) {
                    if (/^\d+(\.\d+)?%?$/.test(tok)) dimLevel = chatTheme.clampDimLevel(tok.replace('%', ''), 0.0);
                    else {
                        const found = chatTheme.resolveTheme(tok);
                        if (found) colorSchemeId = found.id;
                    }
                }
                const res = await chatTheme.setChatThemeStockImage(Dinz, targetJid, stockId, { dimLevel, colorSchemeId });
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                return Reply(formatCard({
                    icon: '🖼️',
                    title: 'SHARED STOCK WALLPAPER DIUBAH',
                    rows: [
                        { label: 'Stock ID', value: res.stockImageId },
                        { label: 'Dim / Redup', value: `${Math.round(res.dimLevel * 100)}%` },
                        ...(res.colorSchemeId ? [{ label: 'Warna Bubble', value: res.colorSchemeId }] : [])
                    ]
                }));
            }

            if (isPhotoSub && !hasImage) {
                await Dinz.sendMessage(m.chat, { react: { text: 'ℹ️', key: m.key } }).catch(() => {});
                return Reply(
                    `🖼️ *Shared Wallpaper Foto Custom (Sync)*\n` +
                    `> Reply atau kirim sebuah *foto* dengan caption:\n` +
                    `> ${toMono(`${pfx}settema foto`)} _(atau tambah tingkat redup & warna bubble: ${pfx}settema foto 25 pink)_`
                );
            }

            if (['color', 'warna', 'bg', 'solid'].includes(sub) || raw.startsWith('#') || /^0x[0-9a-f]{6,8}$/i.test(sub)) {
                const colorTokens = ['color', 'warna', 'bg', 'solid'].includes(sub) ? args.slice(1) : args;

                let isDoodleEnabled = false;
                let bubbleSchemeId = '';
                const parsedColors = [];
                for (const tok of colorTokens) {
                    const low = String(tok || '').toLowerCase();
                    if (['doodle', 'motif', 'true', 'on'].includes(low)) {
                        isDoodleEnabled = true;
                        continue;
                    }
                    if (['nodoodle', 'polos', 'false', 'off'].includes(low)) {
                        isDoodleEnabled = false;
                        continue;
                    }
                    const c = chatTheme.parseColorHex(tok);
                    if (c && parsedColors.length < 2) {
                        parsedColors.push(c);
                        continue;
                    }
                    const presetBubble = chatTheme.resolveTheme(tok);
                    if (presetBubble) bubbleSchemeId = presetBubble.id;
                }

                if (parsedColors.length === 0) {
                    await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                    return Reply(
                        `❌ Warna tidak valid.\n` +
                        `> ◦ Hex: ${toMono(`${pfx}settema color #FF0055`)}\n` +
                        `> ◦ Nama: ${toMono(`${pfx}settema color merah doodle`)}\n` +
                        `> ◦ Light + Dark: ${toMono(`${pfx}settema color #F5F7FA #0B1014 pink`)}`
                    );
                }

                const lightCol = parsedColors[0];
                const darkCol = parsedColors[1] || parsedColors[0];

                const res = await chatTheme.setChatThemeColor(Dinz, targetJid, {
                    colorLight: lightCol.hex,
                    colorDark: darkCol.hex,
                    isDoodleEnabled,
                    colorSchemeId: bubbleSchemeId
                });

                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                return Reply(formatCard({
                    icon: '🎨',
                    title: 'SHARED WARNA TEMA CHAT DIUBAH',
                    rows: [
                        { label: 'Target', value: targetLabel },
                        { label: 'Light Mode', value: res.colorLight },
                        { label: 'Dark Mode', value: res.colorDark },
                        { label: 'Doodle', value: res.isDoodleEnabled ? 'Aktif' : 'Polos (Nonaktif)' },
                        ...(res.colorSchemeId ? [{ label: 'Warna Bubble', value: res.colorSchemeId }] : [])
                    ],
                    footer: `Reset tema: ${pfx}settema reset`
                }));
            }

            // Preset scheme (+ optional doodle flag)
            const firstToken = args[0] || raw;
            const secondLow = String(args[1] || '').toLowerCase();
            const doodleOpt = ['doodle', 'motif', 'on'].includes(secondLow)
                ? { isDoodleEnabled: true }
                : (['polos', 'nodoodle', 'off'].includes(secondLow) ? { isDoodleEnabled: false } : {});

            const preset = chatTheme.resolveTheme(raw) || chatTheme.resolveTheme(firstToken);
            if (!preset) {
                if (raw.includes('@') && /^[A-Za-z0-9@_-]+$/.test(firstToken)) {
                    const directRes = await chatTheme.setChatTheme(Dinz, targetJid, firstToken, doodleOpt);
                    await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                    return Reply(formatCard({
                        icon: '🎨',
                        title: 'SHARED TEMA CHAT DIUBAH',
                        rows: [
                            { label: 'Target', value: targetLabel },
                            { label: 'Scheme ID', value: directRes.id }
                        ]
                    }));
                }

                const maybeColor = chatTheme.parseColorHex(firstToken);
                if (maybeColor) {
                    const res = await chatTheme.setChatThemeColor(Dinz, targetJid, {
                        colorLight: maybeColor.hex,
                        colorDark: maybeColor.hex,
                        isDoodleEnabled: Boolean(doodleOpt.isDoodleEnabled)
                    });
                    await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                    return Reply(formatCard({
                        icon: '🎨',
                        title: 'SHARED WARNA TEMA CHAT DIUBAH',
                        rows: [
                            { label: 'Target', value: targetLabel },
                            { label: 'Warna Solid', value: res.colorLight },
                            { label: 'Doodle', value: res.isDoodleEnabled ? 'Aktif' : 'Polos (Nonaktif)' }
                        ]
                    }));
                }

                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Tema *"${raw}"* tidak dikenali.\n> ◦ Ketik ${toMono(`${pfx}settema`)} untuk daftar 20 preset, wallpaper foto, dan warna custom.`);
            }

            await chatTheme.setChatTheme(Dinz, targetJid, preset.id, doodleOpt);
            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            return Reply(formatCard({
                icon: preset.emoji,
                title: 'SHARED TEMA CHAT BERHASIL DISINKRON',
                rows: [
                    { label: 'Target', value: targetLabel },
                    { label: 'Tema', value: preset.name },
                    { label: 'Scheme ID', value: preset.id }
                ],
                footer: `Wallpaper foto: reply foto + ${pfx}settema foto • Reset: ${pfx}settema reset`
            }));
        } catch (err) {
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
            return Reply(`❌ Gagal mengubah tema chat: ${err?.message || err}`);
        }
    }
};
