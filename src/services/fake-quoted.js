const fs = require('fs');
const path = require('path');
const axios = require('axios');
const { toSmallCaps } = require('../utils/formatter');

let sharpMod = null;
try { sharpMod = require('sharp'); } catch (_) {}

let canvasMod = null;
try { canvasMod = require('canvas'); } catch (_) {}

const DEFAULT_QUOTED_IMAGE = 'https://url.dinzid.my.id/sJURMVE';
const CACHE_THUMB_PATH = path.join(process.cwd(), 'data', 'fake-quoted-thumb.jpg');

const QUOTED_STYLES = [
    { id: 0, key: 'normal', name: 'Normal Quoted', desc: 'Balas langsung pesan asli user tanpa fake quoted' },
    { id: 1, key: 'document', name: 'Fake Document Thumbnail', desc: 'Fake quoted dokumen dengan thumbnail gambar muncul jelas' },
    { id: 2, key: 'order', name: 'Fake Order & Payment Card', desc: 'Kartu OrderMessage lengkap thumbnail & nominal IDR' },
    { id: 3, key: 'location', name: 'Fake Location Thumbnail', desc: 'Fake quoted lokasi peta dengan thumbnail gambar' },
    { id: 4, key: 'verified', name: 'Fake Verified WhatsApp', desc: 'Fake quoted akun resmi WhatsApp (0@s.whatsapp.net)' },
    { id: 5, key: 'product', name: 'Fake Store Product Card', desc: 'Fake quoted katalog produk bergambar ala toko WA' }
];

let cachedThumbBuf = null;
let cachedThumbSource = '';

function getQuotedStyle(settings) {
    const raw = settings?.quotedStyle;
    const num = parseInt(raw, 10);
    if (Number.isFinite(num) && num >= 0 && num <= 5) return num;
    return 0;
}

function getQuotedStyleInfo(id) {
    return QUOTED_STYLES.find((s) => s.id === Number(id)) || QUOTED_STYLES[0];
}

function resolveQuotedStyleInput(input) {
    const clean = String(input || '').trim().toLowerCase();
    if (!clean) return null;
    if (/^[0-5]$/.test(clean)) return parseInt(clean, 10);
    const aliases = {
        normal: 0, off: 0, none: 0, reset: 0, default: 0, mati: 0,
        doc: 1, document: 1, dokumen: 1, fdoc: 1,
        order: 2, payment: 2, pay: 2, forder: 2,
        loc: 3, location: 3, lokasi: 3, floc: 3,
        verified: 4, verif: 4, status: 4, wa: 4, official: 4,
        product: 5, produk: 5, catalog: 5, store: 5, toko: 5
    };
    return aliases[clean] !== undefined ? aliases[clean] : null;
}

async function compressToJpegThumb(rawBuf) {
    if (!Buffer.isBuffer(rawBuf) || rawBuf.length < 100) return null;
    if (sharpMod) {
        try {
            return await sharpMod(rawBuf)
                .rotate()
                .resize(200, 200, { fit: 'cover', position: 'centre' })
                .jpeg({ quality: 72, mozjpeg: false })
                .toBuffer();
        } catch (_) {}
    }
    if (canvasMod) {
        try {
            const img = await canvasMod.loadImage(rawBuf);
            const c = canvasMod.createCanvas(200, 200);
            const ctx = c.getContext('2d');
            const s = Math.min(img.width, img.height);
            ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 200, 200);
            return c.toBuffer('image/jpeg', { quality: 0.72 });
        } catch (_) {}
    }
    return rawBuf;
}

async function setCustomQuotedThumbBuffer(rawBuf, sourceLabel = 'custom') {
    const jpegBuf = await compressToJpegThumb(rawBuf);
    if (!jpegBuf || jpegBuf.length < 100) {
        throw new Error('Gagal memproses gambar thumbnail untuk fake quoted.');
    }
    try {
        fs.mkdirSync(path.dirname(CACHE_THUMB_PATH), { recursive: true });
        fs.writeFileSync(CACHE_THUMB_PATH, jpegBuf);
    } catch (_) {}
    cachedThumbBuf = jpegBuf;
    cachedThumbSource = sourceLabel;
    return jpegBuf;
}

async function getQuotedThumbBuffer(settings) {
    const targetUrl = String(settings?.quotedImage || DEFAULT_QUOTED_IMAGE).trim() || DEFAULT_QUOTED_IMAGE;

    if (targetUrl === 'custom-local' && fs.existsSync(CACHE_THUMB_PATH)) {
        if (cachedThumbBuf && cachedThumbSource === 'custom-local') return cachedThumbBuf;
        const diskBuf = fs.readFileSync(CACHE_THUMB_PATH);
        cachedThumbBuf = diskBuf;
        cachedThumbSource = 'custom-local';
        return diskBuf;
    }

    if (cachedThumbBuf && cachedThumbSource === targetUrl) {
        return cachedThumbBuf;
    }

    if (targetUrl === DEFAULT_QUOTED_IMAGE && fs.existsSync(CACHE_THUMB_PATH) && !settings?.quotedImage) {
        try {
            const diskBuf = fs.readFileSync(CACHE_THUMB_PATH);
            if (diskBuf.length > 500) {
                cachedThumbBuf = diskBuf;
                cachedThumbSource = targetUrl;
                return diskBuf;
            }
        } catch (_) {}
    }

    try {
        const res = await axios.get(targetUrl, {
            responseType: 'arraybuffer',
            timeout: 15000,
            headers: { 'User-Agent': 'Mozilla/5.0' }
        });
        const raw = Buffer.from(res.data);
        const jpegBuf = await compressToJpegThumb(raw);
        if (jpegBuf && jpegBuf.length > 100) {
            cachedThumbBuf = jpegBuf;
            cachedThumbSource = targetUrl;
            try {
                fs.mkdirSync(path.dirname(CACHE_THUMB_PATH), { recursive: true });
                fs.writeFileSync(CACHE_THUMB_PATH, jpegBuf);
            } catch (_) {}
            return jpegBuf;
        }
    } catch (_) {}

    if (fs.existsSync(CACHE_THUMB_PATH)) {
        try { return fs.readFileSync(CACHE_THUMB_PATH); } catch (_) {}
    }
    return null;
}

async function buildFakeQuoted(Dinz, m, settings = {}) {
    const styleId = getQuotedStyle(settings);
    if (styleId === 0) return m;

    const botName = String(global.botname || 'HuTao - MD').trim();
    const ownerName = String(global.namaOwner || 'DinzID').trim();
    const chatJid = m?.chat || '0@s.whatsapp.net';
    const participantJid = m?.isGroup ? (m?.sender || '0@s.whatsapp.net') : '0@s.whatsapp.net';
    const keyBase = {
        remoteJid: chatJid,
        fromMe: false,
        id: `FQ-${Date.now().toString(36).toUpperCase()}`,
        ...(m?.isGroup ? { participant: participantJid } : {})
    };

    const thumbBuf = [1, 2, 3, 5].includes(styleId) ? await getQuotedThumbBuffer(settings) : null;

    if (styleId === 1) {
        return {
            key: {
                remoteJid: 'status@broadcast',
                fromMe: false,
                id: keyBase.id,
                participant: '0@s.whatsapp.net'
            },
            message: {
                documentMessage: {
                    title: `${botName} • ${toSmallCaps('Verified System')}`,
                    fileName: `${botName}.pdf`,
                    mimetype: 'application/pdf',
                    fileLength: 999999999,
                    pageCount: 2026,
                    caption: `${botName} — ${ownerName}`,
                    ...(thumbBuf ? { jpegThumbnail: thumbBuf } : {})
                }
            }
        };
    }

    if (styleId === 2) {
        return {
            key: {
                remoteJid: 'status@broadcast',
                fromMe: false,
                id: keyBase.id,
                participant: '0@s.whatsapp.net'
            },
            message: {
                orderMessage: {
                    orderId: `ORD-${Date.now().toString().slice(-6)}`,
                    ...(thumbBuf ? { thumbnail: thumbBuf } : {}),
                    itemCount: 2026,
                    status: 1,
                    surface: 1,
                    message: `${botName} • ${toSmallCaps('Official Bot')}`,
                    orderTitle: `${botName} • ${ownerName}`,
                    sellerJid: Dinz?.user?.id || '0@s.whatsapp.net',
                    token: 'hutao-order-quoted',
                    totalAmount1000: 10000000,
                    totalCurrencyCode: 'IDR'
                }
            }
        };
    }

    if (styleId === 3) {
        return {
            key: {
                remoteJid: 'status@broadcast',
                fromMe: false,
                id: keyBase.id,
                participant: '0@s.whatsapp.net'
            },
            message: {
                locationMessage: {
                    degreesLatitude: -6.2088,
                    degreesLongitude: 106.8456,
                    name: `${botName} • ${toSmallCaps('Indonesia')}`,
                    address: `Powered by ${ownerName}`,
                    ...(thumbBuf ? { jpegThumbnail: thumbBuf } : {})
                }
            }
        };
    }

    if (styleId === 4) {
        return {
            key: {
                remoteJid: 'status@broadcast',
                fromMe: false,
                id: keyBase.id,
                participant: '0@s.whatsapp.net'
            },
            message: {
                conversation: `✅ ${botName} • ${toSmallCaps('WhatsApp Verified')}`
            }
        };
    }

    if (styleId === 5) {
        return {
            key: {
                remoteJid: 'status@broadcast',
                fromMe: false,
                id: keyBase.id,
                participant: '0@s.whatsapp.net'
            },
            message: {
                productMessage: {
                    product: {
                        productImage: {
                            mimetype: 'image/jpeg',
                            ...(thumbBuf ? { jpegThumbnail: thumbBuf } : {})
                        },
                        productId: '999999999',
                        title: `${botName} • ${toSmallCaps('Official Store')}`,
                        description: `Powered by ${ownerName}`,
                        currencyCode: 'IDR',
                        priceAmount1000: 15000000,
                        productImageCount: 1
                    },
                    businessOwnerJid: Dinz?.user?.id || '0@s.whatsapp.net'
                }
            }
        };
    }

    return m;
}

module.exports = {
    DEFAULT_QUOTED_IMAGE,
    QUOTED_STYLES,
    getQuotedStyle,
    getQuotedStyleInfo,
    resolveQuotedStyleInput,
    setCustomQuotedThumbBuffer,
    getQuotedThumbBuffer,
    buildFakeQuoted
};
