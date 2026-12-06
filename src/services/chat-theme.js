/**
 * WhatsApp Shared / Synced Chat Themes (Android Beta 2.26.46.8+ & iOS Beta 26.45.10.72+)
 * Mendukung sinkronisasi tema ke seluruh peserta chat/grup:
 *  - Shared Color Scheme Presets (Minimal & Tonal)
 *  - Shared Solid Color Wallpaper (colorLight / colorDark string sesuai WAProto + doodle toggle)
 *  - Shared Custom Photo Wallpaper (E2EE via prepareWAMessageMedia -> ChatCustomImageWallpaper)
 *  - Shared Default Wallpaper (doodle on/off) & Stock Image Wallpaper
 *  - Clear / Reset Shared Theme
 */

const { prepareWAMessageMedia, proto } = require('@whiskeysockets/baileys');
let sharpMod = null;
try { sharpMod = require('sharp'); } catch (_) {}

const CHAT_THEMES = [
    { index: 1, id: 'Default-Blue@Minimal', name: 'Default Blue', emoji: '🔵', aliases: ['1', 'blue', 'biru', 'default-blue', 'defaultblue'] },
    { index: 2, id: 'Default-Blue@Tonal@Minimal', name: 'Default Blue Tonal', emoji: '🩵', aliases: ['2', 'bluetonal', 'birutonal', 'default-blue-tonal'] },
    { index: 3, id: 'Emerald@Minimal', name: 'Emerald', emoji: '💚', aliases: ['3', 'emerald', 'zamrud'] },
    { index: 4, id: 'Emerald@Tonal@Minimal', name: 'Emerald Tonal', emoji: '🌿', aliases: ['4', 'emeraldtonal', 'emerald-tonal'] },
    { index: 5, id: 'Pink@Minimal', name: 'Pink', emoji: '🩷', aliases: ['5', 'pink', 'merahmuda'] },
    { index: 6, id: 'Pink@Tonal@Minimal', name: 'Pink Tonal', emoji: '🌸', aliases: ['6', 'pinktonal', 'pink-tonal'] },
    { index: 7, id: 'Red@Minimal', name: 'Red', emoji: '🔴', aliases: ['7', 'red', 'merah'] },
    { index: 8, id: 'Red@Tonal@Minimal', name: 'Red Tonal', emoji: '🌹', aliases: ['8', 'redtonal', 'merah-tonal'] },
    { index: 9, id: 'Royal-Blue@Minimal', name: 'Royal Blue', emoji: '💙', aliases: ['9', 'royalblue', 'royal-blue', 'birutua', 'navy'] },
    { index: 10, id: 'Royal-Blue@Tonal@Minimal', name: 'Royal Blue Tonal', emoji: '🌌', aliases: ['10', 'royalbluetonal', 'royal-blue-tonal'] },
    { index: 11, id: 'Tyrian-Purple@Minimal', name: 'Tyrian Purple', emoji: '🟣', aliases: ['11', 'purple', 'ungu', 'tyrian', 'tyrian-purple'] },
    { index: 12, id: 'Tyrian-Purple@Tonal@Minimal', name: 'Tyrian Purple Tonal', emoji: '🍇', aliases: ['12', 'purpletonal', 'tyrian-tonal'] },
    { index: 13, id: 'WhatsApp-Green@Minimal', name: 'WhatsApp Green', emoji: '🟢', aliases: ['13', 'green', 'hijau', 'wa', 'whatsapp', 'whatsapp-green'] },
    { index: 14, id: 'WhatsApp-Green@Tonal@Minimal', name: 'WhatsApp Green Tonal', emoji: '🍃', aliases: ['14', 'greentonal', 'watonal'] },
    { index: 15, id: 'Teal@Minimal', name: 'Teal', emoji: '🦚', aliases: ['15', 'teal', 'toska'] },
    { index: 16, id: 'Orange@Minimal', name: 'Orange', emoji: '🟠', aliases: ['16', 'orange', 'oranye', 'jingga'] },
    { index: 17, id: 'Yellow@Minimal', name: 'Yellow', emoji: '🟡', aliases: ['17', 'yellow', 'kuning'] },
    { index: 18, id: 'Lavender@Minimal', name: 'Lavender', emoji: '🪻', aliases: ['18', 'lavender', 'lilac'] },
    { index: 19, id: 'Charcoal@Minimal', name: 'Charcoal Dark', emoji: '🖤', aliases: ['19', 'charcoal', 'hitam', 'dark', 'gelap'] },
    { index: 20, id: 'Monochrome@Minimal', name: 'Monochrome', emoji: '⚪', aliases: ['20', 'mono', 'monochrome', 'putih', 'abu'] }
];

const NAMED_COLORS = {
    merah: '#E53935',
    red: '#E53935',
    biru: '#1E88E5',
    blue: '#1E88E5',
    hijau: '#2E7D32',
    green: '#2E7D32',
    ungu: '#7B1FA2',
    purple: '#7B1FA2',
    pink: '#EC407A',
    hitam: '#0B1014',
    black: '#0B1014',
    gelap: '#121B22',
    dark: '#121B22',
    putih: '#F5F7FA',
    white: '#F5F7FA',
    kuning: '#FBC02D',
    yellow: '#FBC02D',
    oranye: '#FB8C00',
    orange: '#FB8C00',
    cyan: '#00ACC1',
    toska: '#00ACC1',
    teal: '#00897B',
    navy: '#0D1B2A',
    maroon: '#6A040F',
    coklat: '#4E342E',
    brown: '#4E342E',
    abu: '#37474F',
    gray: '#37474F',
    grey: '#37474F',
    emas: '#D4AF37',
    gold: '#D4AF37',
    lavender: '#9575CD'
};

function resolveTheme(input) {
    const raw = String(input || '').trim();
    if (!raw) return null;
    const lower = raw.toLowerCase();
    for (const t of CHAT_THEMES) {
        if (t.id.toLowerCase() === lower) return t;
        if (t.name.toLowerCase() === lower) return t;
        if (t.aliases.includes(lower)) return t;
    }
    return null;
}

function parseColorHex(input) {
    let raw = String(input || '').trim().toLowerCase();
    if (!raw) return null;
    if (NAMED_COLORS[raw]) raw = NAMED_COLORS[raw];

    const hex = raw.replace(/^0x/i, '').replace(/^#/, '');
    if (/^[0-9a-f]{3}$/i.test(hex)) {
        const expanded = hex.split('').map((c) => c + c).join('').toUpperCase();
        return {
            argb: parseInt(`ff${expanded}`, 16) >>> 0,
            hex: `#${expanded}`,
            argbHex: `#FF${expanded}`
        };
    }
    if (/^[0-9a-f]{6}$/i.test(hex)) {
        const up = hex.toUpperCase();
        return {
            argb: parseInt(`ff${up}`, 16) >>> 0,
            hex: `#${up}`,
            argbHex: `#FF${up}`
        };
    }
    if (/^[0-9a-f]{8}$/i.test(hex)) {
        const up = hex.toUpperCase();
        return {
            argb: parseInt(up, 16) >>> 0,
            hex: `#${up.slice(2)}`,
            argbHex: `#${up}`
        };
    }
    return null;
}

// Alias kompatibilitas dengan caller lama
const parseArgbColor = parseColorHex;

function clampDimLevel(rawDim, fallback = 0.0) {
    if (rawDim === undefined || rawDim === null || rawDim === '') return fallback;
    const n = Number(rawDim);
    if (!Number.isFinite(n)) return fallback;
    // Terima 0..1 atau 0..100
    const normalized = n > 1 ? n / 100 : n;
    return Math.max(0, Math.min(1, Number(normalized.toFixed(2))));
}

async function relayChatThemeSetting(sock, jid, chatThemeSetting) {
    const settingPayload = {
        settingTimestampMs: Date.now(),
        ...chatThemeSetting
    };
    const protoType = proto?.Message?.ProtocolMessage?.Type?.CHAT_THEME_SETTING ?? 34;
    const msgObj = proto.Message.fromObject({
        protocolMessage: {
            type: protoType,
            chatThemeSetting: settingPayload
        }
    });

    await sock.relayMessage(jid, msgObj, {
        AI: false,
        additionalAttributes: { type: 'media' }
    });
    return settingPayload;
}

/**
 * Set tema preset sinkron (colorSchemeId + opsional defaultWallpaper doodle)
 */
async function setChatTheme(sock, jid, themeIdOrAlias, opts = {}) {
    const resolved = resolveTheme(themeIdOrAlias);
    const colorSchemeId = resolved ? resolved.id : String(themeIdOrAlias || '').trim();
    if (!colorSchemeId) throw new Error('Theme ID tidak valid.');

    const payload = { colorSchemeId };
    if (typeof opts.isDoodleEnabled === 'boolean') {
        payload.defaultWallpaper = { isDoodleEnabled: opts.isDoodleEnabled };
    }
    await relayChatThemeSetting(sock, jid, payload);
    return resolved || { id: colorSchemeId, name: colorSchemeId, emoji: '🎨' };
}

/**
 * Set background warna solid sinkron sesuai schema WAProto ChatSolidColorWallpaper
 * (colorLight & colorDark bertipe STRING, bukan uint32!)
 */
async function setChatThemeColor(sock, jid, { colorLight, colorDark, backgroundLightArgb, backgroundDarkArgb, isDoodleEnabled = false, colorSchemeId = '' }) {
    const normalizeColorStr = (hexStr, argbNum) => {
        if (typeof hexStr === 'string' && hexStr.trim()) {
            const p = parseColorHex(hexStr);
            return p ? p.hex : hexStr.trim();
        }
        if (typeof argbNum === 'number') {
            return `#${(argbNum & 0xffffff).toString(16).padStart(6, '0').toUpperCase()}`;
        }
        return '#1E88E5';
    };

    const lightStr = normalizeColorStr(colorLight, backgroundLightArgb);
    const darkStr = normalizeColorStr(colorDark || colorLight, backgroundDarkArgb !== undefined ? backgroundDarkArgb : backgroundLightArgb);

    const payload = {
        solidColor: {
            colorLight: lightStr,
            colorDark: darkStr,
            isDoodleEnabled: Boolean(isDoodleEnabled)
        }
    };
    if (colorSchemeId) {
        const resolved = resolveTheme(colorSchemeId);
        payload.colorSchemeId = resolved ? resolved.id : String(colorSchemeId).trim();
    }

    await relayChatThemeSetting(sock, jid, payload);
    return {
        colorLight: lightStr,
        colorDark: darkStr,
        isDoodleEnabled: Boolean(isDoodleEnabled),
        colorSchemeId: payload.colorSchemeId || ''
    };
}

/**
 * Shared Custom Photo Wallpaper (E2EE) — unggah gambar terenkripsi ke server WhatsApp
 * lalu kirimkan ChatCustomImageWallpaper via protocolMessage CHAT_THEME_SETTING (type 34)
 * agar wallpaper foto muncul & sinkron di semua peserta chat (Android & iOS Beta)!
 */
async function setChatThemeCustomImage(sock, jid, imageBuffer, { dimLevel = 0.0, colorSchemeId = '' } = {}) {
    if (!Buffer.isBuffer(imageBuffer) || imageBuffer.length === 0) {
        throw new Error('Buffer gambar wallpaper kosong.');
    }
    if (typeof sock.waUploadToServer !== 'function') {
        throw new Error('Socket tidak mendukung waUploadToServer.');
    }

    let finalBuffer = imageBuffer;
    if (sharpMod) {
        try {
            finalBuffer = await sharpMod(imageBuffer)
                .rotate()
                .resize({ width: 1280, height: 1920, fit: 'inside', withoutEnlargement: true })
                .jpeg({ quality: 86, mozjpeg: false })
                .toBuffer();
        } catch (_) {}
    }

    const uploaded = await prepareWAMessageMedia(
        { image: finalBuffer, mimetype: 'image/jpeg' },
        { upload: sock.waUploadToServer }
    );
    const imgMsg = uploaded?.imageMessage;
    if (!imgMsg || !imgMsg.directPath || !imgMsg.mediaKey || !imgMsg.fileEncSha256 || !imgMsg.fileSha256) {
        throw new Error('Gagal mengenkripsi & mengunggah wallpaper ke server WhatsApp.');
    }

    const toU8 = (v) => (v instanceof Uint8Array ? v : Buffer.from(v));
    const dim = clampDimLevel(dimLevel, 0.0);
    const payload = {
        customImage: {
            directPath: String(imgMsg.directPath),
            mediaKey: toU8(imgMsg.mediaKey),
            fileEncSha256: toU8(imgMsg.fileEncSha256),
            fileSha256: toU8(imgMsg.fileSha256),
            dimLevel: dim
        }
    };

    if (colorSchemeId) {
        const resolved = resolveTheme(colorSchemeId);
        payload.colorSchemeId = resolved ? resolved.id : String(colorSchemeId).trim();
    }

    await relayChatThemeSetting(sock, jid, payload);
    return {
        directPath: imgMsg.directPath,
        dimLevel: dim,
        colorSchemeId: payload.colorSchemeId || ''
    };
}

/**
 * Shared Stock Image Wallpaper (stockImageId + dimLevel 0.0 - 1.0)
 */
async function setChatThemeStockImage(sock, jid, stockImageId, { dimLevel = 0.0, colorSchemeId = '' } = {}) {
    const id = String(stockImageId || '').trim();
    if (!id) throw new Error('Stock Image ID tidak boleh kosong.');
    const dim = clampDimLevel(dimLevel, 0.0);
    const payload = {
        stockImage: {
            stockImageId: id,
            dimLevel: dim
        }
    };
    if (colorSchemeId) {
        const resolved = resolveTheme(colorSchemeId);
        payload.colorSchemeId = resolved ? resolved.id : String(colorSchemeId).trim();
    }
    await relayChatThemeSetting(sock, jid, payload);
    return { stockImageId: id, dimLevel: dim, colorSchemeId: payload.colorSchemeId || '' };
}

/**
 * Shared Default Wallpaper (aktifkan / matikan doodle pada tema bawaan)
 */
async function setChatThemeDefaultWallpaper(sock, jid, { isDoodleEnabled = true, colorSchemeId = '' } = {}) {
    const payload = {
        defaultWallpaper: {
            isDoodleEnabled: Boolean(isDoodleEnabled)
        }
    };
    if (colorSchemeId) {
        const resolved = resolveTheme(colorSchemeId);
        payload.colorSchemeId = resolved ? resolved.id : String(colorSchemeId).trim();
    }
    await relayChatThemeSetting(sock, jid, payload);
    return { isDoodleEnabled: Boolean(isDoodleEnabled), colorSchemeId: payload.colorSchemeId || '' };
}

async function clearChatTheme(sock, jid) {
    await relayChatThemeSetting(sock, jid, { clearTheme: true });
    return true;
}

function attachChatThemeHelpers(sock) {
    if (!sock || typeof sock !== 'object') return sock;
    if (typeof sock.setChatTheme !== 'function') {
        sock.setChatTheme = (jid, themeId, opts) => setChatTheme(sock, jid, themeId, opts);
    }
    if (typeof sock.setChatThemeColor !== 'function') {
        sock.setChatThemeColor = (jid, opts) => setChatThemeColor(sock, jid, opts);
    }
    if (typeof sock.setChatThemeCustomImage !== 'function') {
        sock.setChatThemeCustomImage = (jid, buf, opts) => setChatThemeCustomImage(sock, jid, buf, opts);
    }
    if (typeof sock.setChatThemeStockImage !== 'function') {
        sock.setChatThemeStockImage = (jid, id, opts) => setChatThemeStockImage(sock, jid, id, opts);
    }
    if (typeof sock.setChatThemeDefaultWallpaper !== 'function') {
        sock.setChatThemeDefaultWallpaper = (jid, opts) => setChatThemeDefaultWallpaper(sock, jid, opts);
    }
    if (typeof sock.clearChatTheme !== 'function') {
        sock.clearChatTheme = (jid) => clearChatTheme(sock, jid);
    }
    return sock;
}

module.exports = {
    CHAT_THEMES,
    NAMED_COLORS,
    resolveTheme,
    parseColorHex,
    parseArgbColor,
    clampDimLevel,
    setChatTheme,
    setChatThemeColor,
    setChatThemeCustomImage,
    setChatThemeStockImage,
    setChatThemeDefaultWallpaper,
    clearChatTheme,
    attachChatThemeHelpers
};
