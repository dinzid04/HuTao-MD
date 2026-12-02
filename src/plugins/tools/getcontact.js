const { createHmac, createHash, createCipheriv, createDecipheriv, randomBytes } = require('crypto');
const fs = require('fs');
const path = require('path');
const { formatCard } = require('../../utils/formatter');

const GTC_BASE = 'https://pbssrv-centralevents.com';
const VFK_BASE = 'https://api.verifykit.com';
const HMAC_KEY = '31426764382a642f3a6665497235466f3d236d5d785b722b4c657457442a495b494524324866782a2364292478587a78662d7a7b7578593f71703e2b7e365762';
const VFK_HMAC_KEY = '3452235d713252604a35562d325f765238695738485863672a705e6841544d3c7e6e45463028266f372b544e596f3829236b392825262e534a7e774f37653932';
const VFK_CLIENT_KEY = 'bhvbd7ced119dc6ad6a0b35bd3cf836555d6f71930d9e5a405f32105c790d';
const VFK_FINAL_KEY = 'bd48d8c25293cfb537619cc93ae3d6e372eb2ddfffff4ab0eb000777144c7bfa';
const BUNDLE_ID = 'app.source.getcontact';
const DH_P = 900719898367n;
const DH_G = 7n;
const APP_VERSION = '8.4.0';
const ANDROID_OS = 'android 9';
const LANG = 'en_US';
const COUNTRY = 'id';

const DATA_DIR = (() => {
    try {
        return require('../../core/context').DATA_DIR;
    } catch (_) {
        return path.join(process.cwd(), 'data');
    }
})();
const GC_DIR = path.join(DATA_DIR, 'getcontact');
const SESSION_FILE = path.join(GC_DIR, 'session.json');
const PENDING_FILE = path.join(GC_DIR, 'pending.json');

if (!fs.existsSync(GC_DIR)) {
    fs.mkdirSync(GC_DIR, { recursive: true });
}

function modPow(base, exp, mod) {
    let res = 1n;
    base = base % mod;
    while (exp > 0n) {
        if (exp % 2n === 1n) res = (res * base) % mod;
        base = (base * base) % mod;
        exp = exp / 2n;
    }
    return res;
}

function dhKeypair() {
    const priv = BigInt(Math.floor(Math.random() * 99000000) + 1000000);
    const pub = modPow(DH_G, priv, DH_P);
    return { priv, pub: Number(pub) };
}

function dhFinalKey(priv, serverPub) {
    const shared = modPow(BigInt(serverPub), priv, DH_P);
    return createHash('sha256').update(shared.toString()).digest('hex');
}

function sig(ts, message, keyHex) {
    return createHmac('sha256', Buffer.from(keyHex, 'hex'))
        .update(`${ts}-${message}`)
        .digest('base64');
}

function encrypt(text, keyHex) {
    const cipher = createCipheriv('aes-256-ecb', Buffer.from(keyHex, 'hex'), null);
    return Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]).toString('base64');
}

function decrypt(b64, keyHex) {
    const decipher = createDecipheriv('aes-256-ecb', Buffer.from(keyHex, 'hex'), null);
    return Buffer.concat([decipher.update(Buffer.from(b64, 'base64')), decipher.final()]).toString('utf8');
}

function normalizePhone(raw) {
    if (!raw || typeof raw !== 'string') throw new Error('Nomor HP wajib diisi');
    const p = raw.trim().replace(/[^\d+]/g, '');
    if (p.startsWith('+')) return p;
    if (p.startsWith('0')) return `+62${p.slice(1)}`;
    if (p.startsWith('62')) return `+${p}`;
    return `+${p}`;
}

async function readJson(res) {
    const raw = await res.text();
    try {
        return JSON.parse(raw);
    } catch (_) {
        throw new Error(`Respon server tidak valid (HTTP ${res.status}). Coba lagi nanti.`);
    }
}

function saveSession(creds) {
    fs.writeFileSync(SESSION_FILE, JSON.stringify(creds, null, 2), 'utf-8');
}

function loadSession() {
    if (!fs.existsSync(SESSION_FILE)) return null;
    try {
        return JSON.parse(fs.readFileSync(SESSION_FILE, 'utf-8'));
    } catch (_) {
        return null;
    }
}

async function vfkCall(endpoint, payload, deviceId) {
    const raw = JSON.stringify(payload);
    const ts = String(Date.now());
    const signature = sig(ts, raw, VFK_HMAC_KEY);

    const res = await fetch(`${VFK_BASE}${endpoint}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-VFK-Client-Device-Id': deviceId,
            'X-VFK-Client-Key': VFK_CLIENT_KEY,
            'X-VFK-Sdk-Version': '0.11.4',
            'X-VFK-Os': 'android 9.0',
            'X-VFK-App-Version': '8.16.0',
            'X-VFK-Encrypted': '1',
            'X-VFK-Lang': 'in_ID',
            'X-VFK-Req-Timestamp': ts,
            'X-VFK-Req-Signature': signature
        },
        body: JSON.stringify({ data: encrypt(raw, VFK_FINAL_KEY) })
    });

    const json = await readJson(res);
    if (json.data) {
        try {
            return { status: res.status, data: JSON.parse(decrypt(json.data, VFK_FINAL_KEY)) };
        } catch (_) {}
    }
    return { status: res.status, data: json };
}

async function gtcCall(endpoint, payload, { token, finalKey, clientDeviceId }) {
    const raw = JSON.stringify(payload);
    const ts = String(Date.now());
    const signature = sig(ts, raw, HMAC_KEY);

    const res = await fetch(`${GTC_BASE}${endpoint}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'x-os': ANDROID_OS,
            'x-app-version': APP_VERSION,
            'x-client-device-id': clientDeviceId,
            'x-lang': LANG,
            'x-req-timestamp': ts,
            'x-country-code': COUNTRY,
            'x-encrypted': '1',
            'x-req-signature': signature,
            'x-token': token,
            'User-Agent': 'okhttp/4.12.0'
        },
        body: JSON.stringify({ data: encrypt(raw, finalKey) })
    });

    const json = await readJson(res);
    if (json.data) {
        try {
            return { status: res.status, data: JSON.parse(decrypt(json.data, finalKey)) };
        } catch (_) {}
    }
    return { status: res.status, data: json };
}

async function initAuth(phoneNumber) {
    const phone = normalizePhone(phoneNumber);
    const deviceId = randomBytes(8).toString('hex');
    const { priv, pub } = dhKeypair();
    const ts = String(Date.now());

    const regBody = {
        carrierCountryCode: '510', carrierName: 'Indosat Ooredoo', carrierNetworkCode: '01',
        countryCode: COUNTRY, deepLink: null, deviceName: 'SM-G977N', deviceType: 'Android',
        email: null, notificationToken: '', oldToken: null, peerKey: pub, timeZone: 'Asia/Bangkok', token: ''
    };

    const raw = JSON.stringify(regBody);
    const signature = sig(ts, raw, HMAC_KEY);

    const res = await fetch(`${GTC_BASE}/v2.8/register`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json', 'x-os': ANDROID_OS, 'x-app-version': APP_VERSION,
            'x-client-device-id': deviceId, 'x-lang': LANG, 'x-req-timestamp': ts,
            'x-country-code': COUNTRY, 'x-encrypted': '0', 'x-req-signature': signature,
            'User-Agent': 'okhttp/4.12.0'
        },
        body: raw
    });

    const regJson = await readJson(res);
    if (res.status !== 201 || !regJson.result?.token || !regJson.result?.serverKey) {
        throw new Error(regJson.meta?.errorMessage || `Registration failed: HTTP ${res.status}`);
    }

    const token = regJson.result.token;
    const finalKey = dhFinalKey(priv, regJson.result.serverKey);
    const common = { token, finalKey, clientDeviceId: deviceId };
    const base = {
        carrierCountryCode: '510', carrierName: 'Indosat Ooredoo', carrierNetworkCode: '01',
        countryCode: COUNTRY, deviceName: 'SM-G977N', notificationToken: '', timeZone: 'Asia/Bangkok', token
    };

    await gtcCall('/v2.8/init-basic', base, common);
    await gtcCall('/v2.8/ad-settings', { source: 'init', token }, common);
    await gtcCall('/v2.8/init-intro', { ...base, hasRouting: false }, common);
    await gtcCall('/v2.8/country', { countryCode: 'ID', token }, common);
    await gtcCall('/v2.8/validation-start', { app: 'verifykit', countryCode: COUNTRY, notificationToken: '', token }, common);
    await vfkCall('/v2.0/init', {
        isCallPermissionGranted: true, countryCode: 'ID', deviceName: 'SM-G977N',
        installedApps: '{"whatsapp":0,"telegram":0,"viber":0}', outsideCountryCode: 'ID',
        outsidePhoneNumber: phone, timezone: 'Asia/Bangkok', bundleId: BUNDLE_ID
    }, deviceId);
    await vfkCall('/v2.0/country', { countryCode: 'ID', bundleId: BUNDLE_ID }, deviceId);

    const startRes = await vfkCall('/v2.0/start', {
        countryCode: 'ID', mcc: '510', mnc: '01', phoneNumber: phone, app: 'whatsapp', bundleId: BUNDLE_ID
    }, deviceId);

    const deeplink = startRes.data?.result?.deeplink;
    const reference = startRes.data?.result?.reference;

    if (!deeplink || !reference) throw new Error(startRes.data?.meta?.errorMessage || 'Gagal memulai sesi VerifyKit');

    const session = { phoneNumber: phone, clientDeviceId: deviceId, token, finalKey, reference, deeplink };
    fs.writeFileSync(PENDING_FILE, JSON.stringify(session, null, 2), 'utf-8');
    return session;
}

async function checkAuth(pfx = '.') {
    if (!fs.existsSync(PENDING_FILE)) throw new Error(`Sesi tidak ditemukan. Ketik ${pfx}gc login <nomor> terlebih dahulu.`);
    const session = JSON.parse(fs.readFileSync(PENDING_FILE, 'utf-8'));

    const checkRes = await vfkCall('/v2.0/check', { reference: session.reference, bundleId: BUNDLE_ID }, session.clientDeviceId);
    const sessionId = checkRes.data?.result?.sessionId;
    if (!sessionId) {
        return { verified: false, message: 'Belum terverifikasi. Pastikan sudah kirim pesan & centang 2 biru di WA Getcontact.' };
    }

    const resultRes = await gtcCall('/v2.8/verifykit-result', { sessionId, token: session.token }, session);
    const validationDate = resultRes.data?.result?.validationDate;
    if (!validationDate) throw new Error(resultRes.data?.meta?.errorMessage || 'Gagal mengonfirmasi hasil VerifyKit');

    const credentials = {
        phoneNumber: session.phoneNumber,
        clientDeviceId: session.clientDeviceId,
        token: session.token,
        finalKey: session.finalKey,
        validationDate
    };
    saveSession(credentials);
    try {
        fs.unlinkSync(PENDING_FILE);
    } catch (_) {}

    return { verified: true, credentials };
}

async function search(phoneNumber, pfx = '.') {
    const creds = loadSession();
    if (!creds) throw new Error(`Kredensial belum ada. Ketik ${pfx}gc login <nomor> dulu.`);

    const phone = normalizePhone(phoneNumber);
    const res = await gtcCall('/v2.8/search', { countryCode: COUNTRY, phoneNumber: phone, source: 'search', token: creds.token }, creds);

    if (res.data?.meta && res.data.meta.httpStatusCode !== 200) {
        throw new Error(`[Getcontact ${res.data.meta.errorCode || res.status}] ${res.data.meta.errorMessage}`);
    }

    const d = res.data?.result || {};
    const profile = d.profile || {};
    return {
        phone,
        name: profile.name || '',
        surname: profile.surname || '',
        displayName: profile.displayName || '',
        email: profile.email || '',
        tagCount: profile.tagCount || 0,
        tags: (d.tags || []).map((t) => ({ tag: t.tag, count: t.count || 1 }))
    };
}

function buildHelp(prefix) {
    return formatCard({
        icon: '🕵️',
        title: 'Getcontact Scraper',
        rows: [
            { label: 'Login', value: `\`${prefix}gc login <nomor>\`` },
            { label: 'Verify', value: `\`${prefix}gc verify\`` },
            { label: 'Cari', value: `\`${prefix}gc <nomor>\`` }
        ],
        body: '> Login wajib dilakukan sekali untuk membuat sesi verifikasi.\n> Setelah verifikasi, kamu bisa mencari data nomor lain.',
        footer: `Contoh: \`${prefix}gc 6281234567890\``
    });
}

module.exports = {
    name: 'getcontact',
    category: 'tools',
    commands: ['getcontact', 'gc'],

    async execute(ctx) {
        const {
            Dinz, m, args, isCreator, isPrem, Reply, usedPrefix,
            checkLimit, addLimit
        } = ctx;
        const pfx = usedPrefix || '.';

        if (!isPrem && !isCreator) return Reply(global.mess.prem);

        const sub = (args[0] || '').toLowerCase();

        if (!sub) return Reply(buildHelp(pfx));

        if (checkLimit(m.sender, isCreator)) return Reply(global.mess.limit);

        await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});

        try {
            if (sub === 'login') {
                const targetPhone = args[1];
                if (!targetPhone) {
                    await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                    return Reply(`Masukkan nomor HP yang mau diverifikasi!\nContoh: \`${pfx}gc login 628xxx\``);
                }

                const session = await initAuth(targetPhone);

                const card = formatCard({
                    icon: '✅',
                    title: 'Sesi VerifyKit Dibuat',
                    rows: [
                        { label: 'Nomor', value: session.phoneNumber },
                        { label: 'Deeplink', value: session.deeplink }
                    ],
                    body: `> 1. Buka link di atas via HP.\n> 2. Kirim pesan WA yang muncul ke bot WA Getcontact.\n> 3. Tunggu centang 2 biru.\n> 4. Ketik \`${pfx}gc verify\` di sini.`
                });

                await Reply(card);
                addLimit(m.sender, isCreator);
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                return true;
            }

            if (sub === 'verify') {
                const result = await checkAuth(pfx);
                if (!result.verified) {
                    await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                    return Reply(`❌ *Belum Terverifikasi*\n\n> ${result.message}`);
                }

                const card = formatCard({
                    icon: '✅',
                    title: 'Berhasil Verifikasi',
                    rows: [
                        { label: 'Nomor', value: result.credentials.phoneNumber },
                        { label: 'Tanggal', value: result.credentials.validationDate }
                    ],
                    body: `> Sekarang kamu bisa mencari data orang lain dengan:\n> \`${pfx}gc <nomor target>\``
                });

                await Reply(card);
                addLimit(m.sender, isCreator);
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                return true;
            }

            const targetPhone = args[0];
            if (!/^(\+?62|0)\d{8,15}$/.test(targetPhone)) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply('Format nomor tidak valid! Gunakan format 08xxx atau 628xxx.');
            }

            const res = await search(targetPhone, pfx);
            const fullName = [res.name, res.surname].filter(Boolean).join(' ') || '-';

            let tagBody;
            if (res.tags && res.tags.length > 0) {
                const lines = res.tags.slice(0, 15).map((t) => `> ◦ ${t.tag} (${t.count}x)`);
                if (res.tags.length > 15) lines.push(`> ◦ _+${res.tags.length - 15} tag lainnya..._`);
                tagBody = lines.join('\n');
            } else {
                tagBody = '> ◦ _Tidak ada tag yang ditemukan._';
            }

            const card = formatCard({
                icon: '🕵️',
                title: 'Getcontact Result',
                rows: [
                    { label: 'Nomor', value: res.phone },
                    { label: 'Nama', value: fullName },
                    { label: 'Display', value: res.displayName || '-' },
                    { label: 'Email', value: res.email || '-' },
                    { label: 'Total Tag', value: String(res.tagCount) }
                ],
                body: `> 🏷️ *TAGS*\n${tagBody}`
            });

            await Reply(card);
            addLimit(m.sender, isCreator);
            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            return true;
        } catch (err) {
            console.error('[Getcontact Error]', err);
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
            return Reply(`❌ *Terjadi Kesalahan*\n\n> ${err.message}`);
        }
    }
};
