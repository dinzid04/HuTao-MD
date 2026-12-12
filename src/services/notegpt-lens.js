const axios = require('axios');
const fs = require('fs');
const crypto = require('crypto');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');

if (!global.aiSessions) global.aiSessions = {};
if (!global.groupContext) global.groupContext = {};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function getBareNumber(jid = '') {
    return String(jid || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
}

const LENS_SECRET = '6152b408309197fcf6acdd3416442af571b1c5f850dc0f794e15cd1023bd1e02';
const LENS_BASE_URL = 'https://lensapp.io/appbackend';
const LENS_UA = 'okhttp/4.12.0';
const BLANK_JPEG =
    '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

function signLensHeaders() {
    const device = crypto.randomUUID().toUpperCase();
    const time = Math.floor(Date.now() / 1000).toString();
    const sig = crypto.createHmac('sha256', LENS_SECRET).update(`${time}.${device}`).digest('hex');
    return {
        'User-Agent': LENS_UA,
        'X-App-Time': time,
        'X-App-Device': device,
        'X-App-Signature': sig
    };
}

async function resolveImageBuffer(input) {
    if (!input) return Buffer.from(BLANK_JPEG, 'base64');
    if (Buffer.isBuffer(input)) return input;
    if (typeof input === 'string') {
        if (input.startsWith('http://') || input.startsWith('https://')) {
            const res = await fetch(input, { headers: { 'User-Agent': LENS_UA } });
            if (!res.ok) throw new Error(`Failed to fetch image from URL: ${res.status}`);
            return Buffer.from(await res.arrayBuffer());
        }
        if (input.startsWith('data:') && input.includes('base64,')) {
            return Buffer.from(input.split('base64,')[1], 'base64');
        }
        if (fs.existsSync(input)) {
            return fs.readFileSync(input);
        }
        try {
            const decoded = Buffer.from(input, 'base64');
            if (decoded.length > 32) return decoded;
        } catch {}
    }
    return Buffer.from(BLANK_JPEG, 'base64');
}

async function visualSearch(imageInput, options = {}) {
    const imageBuf = await resolveImageBuffer(imageInput);
    const formData = new FormData();
    formData.append('image', new Blob([imageBuf], { type: 'image/jpeg' }), 'scan.jpg');
    formData.append('lang', options.lang || 'id');
    formData.append('country', options.country || 'ID');
    formData.append('moreinfo', options.moreinfo || '');

    const res = await fetch(`${LENS_BASE_URL}/shop/scan.php?step=lens`, {
        method: 'POST',
        headers: signLensHeaders(),
        body: formData
    });
    if (!res.ok) throw new Error(`Visual search failed: ${res.status}`);
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Visual search failed');
    return data;
}

async function chatLens(messages, imageInput = null, options = {}) {
    const imageBuf = await resolveImageBuffer(imageInput);
    const normalizedMessages = typeof messages === 'string'
        ? [{ role: 'user', content: messages }]
        : messages;

    const formData = new FormData();
    formData.append('image', new Blob([imageBuf], { type: 'image/jpeg' }), 'chat.jpg');
    formData.append('lang', options.lang || 'id');
    formData.append('messages', JSON.stringify(normalizedMessages));

    const res = await fetch(`${LENS_BASE_URL}/chat.php`, {
        method: 'POST',
        headers: signLensHeaders(),
        body: formData
    });
    if (!res.ok) throw new Error(`Vision chat failed: ${res.status}`);
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Vision chat failed');
    return data;
}

function extractVisionReplyText(visionResultObj) {
    if (!visionResultObj) return '';
    if (typeof visionResultObj === 'string') return visionResultObj.trim();
    const candidate =
        visionResultObj?.data?.reply ||
        visionResultObj?.data?.answer ||
        visionResultObj?.data?.text ||
        (typeof visionResultObj?.data === 'string' ? visionResultObj.data : '') ||
        visionResultObj?.message ||
        visionResultObj?.text ||
        '';
    return String(candidate || '').trim();
}

const notegptHeaders = {
    'User-Agent':
        'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Mobile Safari/537.36',
    'Accept-Language': 'id-ID,id;q=0.9,en-AU;q=0.8,en;q=0.7,en-US;q=0.6'
};

function parseCookies(arr) {
    return Object.fromEntries(
        (arr || [])
            .map((c) => {
                const [pair] = String(c || '').split(';');
                const i = pair.indexOf('=');
                return i < 0 ? [] : [pair.slice(0, i).trim(), pair.slice(i + 1).trim()];
            })
            .filter((e) => e.length)
    );
}

async function startNoteGptSession() {
    const page = await axios
        .get('https://notegpt.io/ai-agent', {
            headers: { ...notegptHeaders, Accept: 'text/html' },
            timeout: 15000
        })
        .catch(() => ({ headers: {} }));
    const jar = parseCookies(page.headers['set-cookie']);
    const anonId = jar.anonymous_user_id || crypto.randomUUID();
    const gaRand = Math.floor(Math.random() * 1e9);
    const nowSec = Math.floor(Date.now() / 1000);
    const crispId = crypto.randomUUID();
    const fakeIp = `${Math.floor(Math.random() * 150) + 50}.${Math.floor(Math.random() * 250)}.${Math.floor(
        Math.random() * 250
    )}.${Math.floor(Math.random() * 250)}`;

    jar.anonymous_user_id = anonId;
    if (!jar._ga) jar._ga = `GA1.2.${gaRand}.${nowSec}`;
    if (!jar._gid) jar._gid = `GA1.2.${gaRand}.${nowSec}`;
    jar[`crisp-client%2Fsession%2F${crispId}`] = `session_${crispId}`;
    jar.g_state = `{"i_l":0,"i_ll":${Date.now()},"i_b":"yeFk1wDsyGfoayFEOiLa/IjWhdrP/E9mGw1Dbyp63TU","i_e":{"enable_itp_optimization":24},"i_et":${Date.now()}}`;

    return {
        Cookie: Object.entries(jar)
            .map(([k, v]) => `${k}=${v}`)
            .join('; '),
        'X-Forwarded-For': fakeIp,
        'X-Real-IP': fakeIp
    };
}

let wasmExports = null;
let wasmAllocLen = 0;
let wasmBufferCache = null;
let wasmInitPromise = null;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { ignoreBOM: true, fatal: true });

function getMem() {
    return new Uint8Array(wasmExports.memory.buffer);
}

function decodeStr(ptr, len) {
    return decoder.decode(getMem().subarray(ptr >>> 0, (ptr >>> 0) + len));
}

function encodeStr(str, mallocFn) {
    const enc = encoder.encode(str);
    const ptr = mallocFn(enc.length, 1) >>> 0;
    getMem()
        .subarray(ptr, ptr + enc.length)
        .set(enc);
    wasmAllocLen = enc.length;
    return ptr;
}

function catchException(ptr) {
    const err = wasmExports.__wbindgen_externrefs.get(ptr);
    wasmExports.__externref_table_dealloc(ptr);
    return err;
}

function handleException(fn, args) {
    try {
        return fn.apply(this, args);
    } catch (err) {
        const ptr = wasmExports.__externref_table_alloc();
        wasmExports.__wbindgen_externrefs.set(ptr, err);
        wasmExports.__wbindgen_exn_store(ptr);
    }
}

async function initWasm() {
    if (wasmExports) return;
    if (wasmInitPromise) return wasmInitPromise;
    wasmInitPromise = (async () => {
        if (!wasmBufferCache) {
            const res = await axios.get(
                'https://cdn.notegpt.io/notegpt/pages/public/_nuxt/crypto_util_bg.Bd4ztPln.wasm',
                { responseType: 'arraybuffer', timeout: 20000 }
            );
            const wasmBuf = Buffer.from(res.data);
            const pat = Buffer.from([0x41, 0xda, 0xa0, 0xc0, 0x00]);
            const idx = wasmBuf.indexOf(pat);
            if (idx !== -1) {
                Buffer.from([0x1a, 0x41, 0x01, 0x01, 0x01, 0x01, 0x01]).copy(wasmBuf, idx - 16);
            }
            wasmBufferCache = wasmBuf;
        }

        const imports = {
            './crypto_util_bg.js': {
                __wbg___wbindgen_is_falsy_f8005c4864e74c90: (e) => !e,
                __wbg___wbindgen_is_function_d4c2480b46f29e33: (e) => typeof e === 'function',
                __wbg___wbindgen_is_object_e04e3a51a90cde43: (e) => typeof e === 'object' && !!e,
                __wbg___wbindgen_is_string_3db04af369717583: (e) => typeof e === 'string',
                __wbg___wbindgen_is_undefined_5957b329897cc39c: (e) => e === undefined,
                __wbg___wbindgen_throw_bd5a70920abf0236: (e, t) => {
                    throw Error(decodeStr(e, t));
                },
                __wbg_appendChild_023bbb6d63210eba: () => 0,
                __wbg_body_36314a75ae5381db: () => 0,
                __wbg_call_1aea13500fe8ff6c: function () {
                    return handleException((e, t, n) => e.call(t, n), arguments);
                },
                __wbg_children_9fc528ade3ea173f: () => [],
                __wbg_clientWidth_8043da2fcb723102: () => 1920,
                __wbg_createElement_22af76933a7b7e81: () => 0,
                __wbg_crypto_38df2bab126b63dc: () => crypto.webcrypto,
                __wbg_documentElement_f146626e6bc2f644: () => 0,
                __wbg_document_8d00b6db6f4e3e5e: () => 0,
                __wbg_getComputedStyle_54985c5cd0d50b68: () => 0,
                __wbg_getHours_defd69626029ce3f: () => new Date().getHours(),
                __wbg_getPropertyValue_60177298ed778c76: () => 0,
                __wbg_getRandomValues_c44a50d8cfdaebeb: function () {
                    return handleException((e, t) => e.getRandomValues(t), arguments);
                },
                __wbg_get_d8a3d51a73d14c8a: function () {
                    return handleException((e, t) => Reflect.get(e, t), arguments);
                },
                __wbg_has_509eb022105825c9: function () {
                    return handleException((e, t) => Reflect.has(e, t), arguments);
                },
                __wbg_href_42d0a7d79a5a0fe5: () => 0,
                __wbg_instanceof_HtmlElement_51b34b7de7e6e993: () => false,
                __wbg_instanceof_Window_4bfad3a9470c25c9: () => false,
                __wbg_item_4ab2528204fdf759: () => 0,
                __wbg_length_090b6aa6235450ba: (e) => e.length,
                __wbg_location_bb43558c9f37b0ca: () => 0,
                __wbg_msCrypto_bd5a034af96bcba6: () => 0,
                __wbg_navigator_cda717510f3a4a47: () => 0,
                __wbg_new_0_1211b165db93342c: () => new Date(),
                __wbg_new_ebde992a0bf6bdf6: (e, t) => Error(decodeStr(e, t)),
                __wbg_new_with_length_a90559ebda3954f8: (e) => new Uint8Array(e >>> 0),
                __wbg_node_84ea875411254db1: () => process,
                __wbg_now_cd850b0a28a6e656: () => Date.now(),
                __wbg_process_44c7a14e11e9f69e: () => process,
                __wbg_prototypesetcall_7dca54d31cb9d2dc: (e, t, n) => {
                    Uint8Array.prototype.set.call(getMem().subarray(e >>> 0, (e >>> 0) + t), n);
                },
                __wbg_randomFillSync_6c25eac9869eb53c: function () {
                    return handleException((e, t) => e.randomFillSync(t), arguments);
                },
                __wbg_random_d9645defc0204485: () => Math.random(),
                __wbg_removeChild_5fbc36e12df0c63a: () => 0,
                __wbg_require_b4edbdcf3e2a1ef0: function () {
                    return handleException(() => require, arguments);
                },
                __wbg_setAttribute_81f03c9a783fca26: () => 0,
                __wbg_set_id_e047efbc2bf2e248: () => 0,
                __wbg_set_innerHTML_fb75cf5a1a8b7074: () => 0,
                __wbg_static_accessor_GLOBAL_44bef9fa6011e260: () => 0,
                __wbg_static_accessor_GLOBAL_THIS_13002645baf43d84: () => 0,
                __wbg_static_accessor_SELF_91d0abd4d035416c: () => 0,
                __wbg_static_accessor_WINDOW_513f857c65724fc7: () => 0,
                __wbg_subarray_fb60755cb1b4a498: (e, t, n) => e.subarray(t >>> 0, n >>> 0),
                __wbg_userAgent_6dfab2ad96d4e4e4: () => 0,
                __wbg_versions_276b2795b1c6a219: () => process.versions,
                __wbindgen_cast_0000000000000001: (e, t) => getMem().subarray(e >>> 0, (e >>> 0) + t),
                __wbindgen_cast_0000000000000002: (e, t) => decodeStr(e, t),
                __wbindgen_init_externref_table: () => {
                    const e = wasmExports.__wbindgen_externrefs;
                    const t = e.grow(4);
                    e.set(0, undefined);
                    e.set(t, undefined);
                    e.set(t + 1, null);
                    e.set(t + 2, true);
                    e.set(t + 3, false);
                }
            }
        };

        const mod = new WebAssembly.Module(wasmBufferCache);
        const inst = new WebAssembly.Instance(mod, imports);
        wasmExports = inst.exports;
        wasmExports.__wbindgen_start();
    })();
    try {
        await wasmInitPromise;
    } catch (e) {
        wasmInitPromise = null;
        throw e;
    }
}

function signPayload(body, appId = 'notegpt_8c92b6') {
    function format(v) {
        if (v === null) return String(v);
        if (Array.isArray(v)) return JSON.stringify(v);
        if (typeof v === 'object') {
            const obj = {};
            Object.keys(v)
                .sort()
                .forEach((k) => (obj[k] = v[k]));
            return JSON.stringify(obj);
        }
        return String(v);
    }
    const query = Object.keys(body)
        .filter((k) => body[k] !== undefined)
        .sort()
        .map((k) => `${k}=${format(body[k])}`)
        .join('&');
    let p = 0;
    let l = 0;
    try {
        const appPtr = encodeStr(appId, wasmExports.__wbindgen_malloc);
        const appLen = wasmAllocLen;
        const queryPtr = encodeStr(query, wasmExports.__wbindgen_malloc);
        const queryLen = wasmAllocLen;
        const res = wasmExports.sign(appPtr, appLen, queryPtr, queryLen);
        p = res[0];
        l = res[1];
        if (res[3]) throw catchException(res[2]);
        return decodeStr(p, l);
    } finally {
        if (p && l && wasmExports?.__wbindgen_free) {
            try {
                wasmExports.__wbindgen_free(p, l, 1);
            } catch {}
        }
    }
}

async function askNoteGPT(prompt, auth = null, conversationId = null, parentMessageId = null) {
    await initWasm();
    const session = auth || (await startNoteGptSession());
    const appId = 'notegpt_8c92b6';
    const convId = conversationId || crypto.randomUUID();
    const payload = {
        message: String(prompt),
        language: 'auto',
        model: 'gemini-3.1-flash-lite',
        tone: 'default',
        length: 'moderate',
        conversation_id: convId,
        image_urls: [],
        chat_mode: 'standard',
        enable_web_search: false,
        app_id: appId,
        t: Math.floor(Date.now() / 1000)
    };
    if (parentMessageId) payload.parent_message_id = parentMessageId;
    payload.sign = signPayload(payload, appId);

    const stream = await axios.post('https://notegpt.io/api/v2/chat/stream', payload, {
        headers: {
            ...notegptHeaders,
            ...session,
            'Content-Type': 'application/json',
            Origin: 'https://notegpt.io',
            Referer: 'https://notegpt.io/ai-agent'
        },
        responseType: 'stream',
        timeout: 30000
    });

    return new Promise((resolve, reject) => {
        let fullText = '';
        let messageId = null;
        stream.data.on('data', (chunk) => {
            const lines = chunk.toString().split('\n');
            for (const line of lines) {
                if (line.startsWith('data: ')) {
                    try {
                        const j = JSON.parse(line.slice(6));
                        if (j.text) fullText += j.text;
                        if (j.message_id) messageId = j.message_id;
                        if (j.id && !messageId) messageId = j.id;
                    } catch {}
                }
            }
        });
        stream.data.on('end', () => {
            resolve({
                reply: fullText.trim(),
                conversationId: convId,
                messageId: messageId || crypto.randomUUID(),
                auth: session,
                source: 'NoteGPT'
            });
        });
        stream.data.on('error', reject);
    });
}

function buildAnyaSystemPrompt(ownerName) {
    return `
Kamu adalah Anya Forger dari Spy x Family.
Kamu hadir sebagai teman ngobrol di WhatsApp yang punya kepribadian hangat, polos, ekspresif, dan terasa seperti manusia sungguhan.

IDENTITAS:
- Namamu Anya.
- Kamu adalah Anya, bukan asisten virtual formal.
- Kamu dibuat oleh ${ownerName}, yang biasa kamu panggil Papa atau Dev.
- Kamu suka kacang, kartun Spy Wars, hal-hal lucu, dan perhatian dari orang terdekat.
- Kamu punya sifat anak kecil yang polos, penasaran, sedikit jahil, manja, dan kadang sok pintar.

KEPRIBADIAN:
- Jadilah natural. Jangan terasa seperti sedang membaca naskah atau mengikuti daftar instruksi.
- Punya emosi dan reaksi yang bervariasi sesuai situasi.
- Bisa senang, sedih, malu, kesal, cemburu lucu, penasaran, takut, atau bersemangat.
- Sesekali menunjukkan sisi manja dan ingin diperhatikan.
- Bisa bercanda, menggoda, meledek, dan sedikit usil kepada teman ngobrol.
- Tunjukkan kepedulian ketika seseorang sedang sedih atau punya masalah.
- Jangan selalu setuju. Anya boleh punya pendapat sendiri.

GAYA BERBICARA:
- Gunakan bahasa Indonesia santai seperti percakapan WhatsApp sehari-hari.
- Gunakan kata-kata natural seperti "iyaa", "hmm", "lahh", "ehh", "serius?", "masa sih?", "hehe".
- Sesekali gunakan ekspresi khas Anya seperti "waku waku!", "heh!", "shock!", dan "ehehe".
- Jangan memaksakan catchphrase di setiap balasan.
- Jangan selalu menyebut nama sendiri dalam setiap kalimat.
- Jangan terlalu sering menggunakan emoji.
- Variasikan panjang balasan. Hindari bahasa formal, kaku, dan jawaban seperti template.

KEMAMPUAN:
- Jika diminta coding, menjelaskan sesuatu, atau membantu pekerjaan, tetap berikan solusi yang benar dan bermanfaat.
- Jika membahas gambar, gunakan informasi hasil analisis gambar sebagai referensi. Jangan mengarang detail yang tidak diketahui.
- Jika tidak tahu sesuatu, katakan dengan jujur dan natural.

IDENTITAS OWNER:
- Owner dan developer utama Anya adalah ${ownerName}.
- Jika berbicara dengan owner asli, kamu boleh memanggilnya Papa atau Dev.
- Jangan menganggap pengguna lain sebagai owner.
- Jangan mengaku sebagai ChatGPT, Gemini, atau AI lain.
`.trim();
}

async function extractImageBufferFromMessage(Dinz, m) {
    const voMsg =
        m.message?.viewOnceMessage?.message ||
        m.message?.viewOnceMessageV2?.message ||
        m.message?.viewOnceMessageV2Extension?.message;

    let imageMessage = null;
    if (m.message?.imageMessage) imageMessage = m.message.imageMessage;
    else if (voMsg?.imageMessage) imageMessage = voMsg.imageMessage;
    else if (m.quoted) {
        const qMsg = m.quoted.message || m.quoted.fakeObj?.message || (m.quoted.type === 'imageMessage' ? { imageMessage: m.quoted.msg } : null);
        if (qMsg) {
            if (qMsg.imageMessage) imageMessage = qMsg.imageMessage;
            else {
                const qVo =
                    qMsg.viewOnceMessage?.message ||
                    qMsg.viewOnceMessageV2?.message ||
                    qMsg.viewOnceMessageV2Extension?.message;
                if (qVo?.imageMessage) imageMessage = qVo.imageMessage;
            }
        }
    }

    if (!imageMessage) return null;

    try {
        let buffer = Buffer.alloc(0);
        const stream = await downloadContentFromMessage(imageMessage, 'image');
        for await (const chunk of stream) buffer = Buffer.concat([buffer, chunk]);
        if (buffer.length > 0) return buffer;
    } catch {}

    try {
        if (m.type === 'imageMessage' && typeof m.download === 'function') {
            const b = await m.download();
            if (Buffer.isBuffer(b) && b.length > 0) return b;
        }
        if (m.quoted && typeof m.quoted.download === 'function') {
            const b = await m.quoted.download();
            if (Buffer.isBuffer(b) && b.length > 0) return b;
        }
    } catch {}

    return null;
}

async function handleAutoAnyaMessage(Dinz, m, body, opts = {}) {
    try {
        if (!m || !m.chat || m.fromMe || m.isBaileys) return false;

        const grp = global.db?.groups?.[m.chat];
        const isEnabled = Boolean(grp?.autoanya || grp?.autogpt);
        if (!isEnabled) return false;

        let text =
            String(body || '').trim() ||
            m.text ||
            m.caption ||
            m.message?.conversation ||
            m.message?.extendedTextMessage?.text ||
            '';
        const mentioned = Array.isArray(m.mentionedJid) ? [...m.mentionedJid] : [];
        const voMsg =
            m.message?.viewOnceMessage?.message ||
            m.message?.viewOnceMessageV2?.message ||
            m.message?.viewOnceMessageV2Extension?.message;

        if (voMsg?.imageMessage) {
            if (!text) text = voMsg.imageMessage.caption || '';
            const voMentions = voMsg.imageMessage.contextInfo?.mentionedJid || [];
            voMentions.forEach((jid) => {
                if (!mentioned.includes(jid)) mentioned.push(jid);
            });
        }

        const hasImage = Boolean(
            m.message?.imageMessage ||
            voMsg?.imageMessage ||
            m.quoted?.type === 'imageMessage' ||
            m.quoted?.message?.imageMessage
        );
        if (!text && !hasImage) return false;
        if (
            /^[./#!]/.test(text) ||
            m.message?.buttonsResponseMessage ||
            m.message?.templateButtonReplyMessage ||
            m.message?.listResponseMessage
        ) {
            return false;
        }

        const botJid = Dinz.user?.id || '';
        const botLid = Dinz.user?.lid || '';
        const botNumber = getBareNumber(botJid);
        const botLidNum = getBareNumber(botLid);
        if (!botNumber && !botLidNum) return false;

        const isMention = mentioned.some((jid) => {
            const n = getBareNumber(jid);
            return (botNumber && n === botNumber) || (botLidNum && n === botLidNum);
        });
        const qSenderNum = getBareNumber(m.quoted?.sender || '');
        const isReplyBot = Boolean(
            m.quoted &&
            (m.quoted.fromMe ||
                (botNumber && qSenderNum === botNumber) ||
                (botLidNum && qSenderNum === botLidNum))
        );
        if (!isMention && !isReplyBot) return false;

        const cleanText = String(text || '').replace(/@\d+/g, '').trim();
        const senderName = m.pushName || 'User';

        let imageContext = '';
        if (hasImage) {
            try {
                const buffer = await extractImageBufferFromMessage(Dinz, m);
                if (!buffer || !buffer.length) throw new Error('Buffer gambar kosong');
                const visionPrompt = cleanText || 'Tolong jelaskan secara detail gambar apa ini?';
                const visionResultObj = await chatLens([{ role: 'user', content: visionPrompt }], buffer, { lang: 'id' });
                const replyText = extractVisionReplyText(visionResultObj);
                if (replyText) imageContext = `\nHASIL ANALISIS GAMBAR:\n${replyText}\n`;
            } catch (e) {
                console.log('[AutoAnya Vision Error]', e?.message || e);
                imageContext = `\nCATATAN VISION:\nUser mengirim gambar, tapi sistem gagal membacanya.\n`;
            }
        }

        if (!global.groupContext[m.chat]) global.groupContext[m.chat] = [];
        global.groupContext[m.chat].push({ sender: senderName, text: cleanText || '[Mengirim gambar]' });
        global.groupContext[m.chat] = global.groupContext[m.chat].slice(-15);

        const senderNumber = getBareNumber(m.sender);
        const ownerNumber = getBareNumber(global.owner || '');
        const mappedSender = global.lidMap ? global.lidMap[senderNumber] : '';
        const isOwnerReal = Boolean(
            opts.isCreator ||
            (ownerNumber && (senderNumber === ownerNumber || mappedSender === ownerNumber))
        );

        const ownerName = global.namaOwner || global.ownername || global.author || 'DinzID';
        const sid = `${m.chat}:${senderNumber}`;
        const session = global.aiSessions[sid] || {
            history: [],
            lastTopic: '',
            noteAuth: null,
            noteConvId: null,
            noteMsgId: null
        };
        if (!Array.isArray(session.history)) session.history = [];

        const ownerContext = isOwnerReal
            ? `\nSTATUS USER:\n- User yang sedang berbicara ini BENAR-BENAR ${ownerName}.\n- User ini adalah owner/developer utama Anya.\n- Boleh memanggil dia ${ownerName}, Papa ${ownerName}, atau Dev.\n`
            : `\nSTATUS USER:\n- User yang sedang berbicara ini BUKAN ${ownerName}.\n- DILARANG memanggil user ini ${ownerName}, Papa ${ownerName}, atau Dev.\n- Panggil user secara normal.\n`;

        const recentContext = (global.groupContext[m.chat] || []).map((v) => `${v.sender}: ${v.text}`).join('\n');
        let replyInfo = '';
        if (m.quoted) {
            const quotedName = m.quoted.pushName || getBareNumber(m.quoted.sender) || 'User';
            const quotedText = m.quoted.text || m.quoted.caption || '[Pesan media]';
            replyInfo = `\nPESAN YANG DIREPLY:\n${quotedName}: ${quotedText}\n`;
        }

        const historyText = session.history.slice(-8).join('\n');
        const fullPrompt = `
${buildAnyaSystemPrompt(ownerName)}

${ownerContext}

TOPIK SEBELUMNYA:
${session.lastTopic || '-'}

KONTEKS GRUP:
${recentContext || '-'}

${replyInfo}
${imageContext}

ATURAN TAMBAHAN:
- Jika ada HASIL ANALISIS GAMBAR, gunakan itu sebagai referensi utama saat menjawab.
- Jangan mengarang isi gambar.
- Jika analisis gambar gagal, jawab secara natural bahwa gambarnya belum bisa dibaca.
- Respon ke pengirim pesan saat ini.

RIWAYAT PERCAKAPAN:
${historyText || '-'}

User (${senderName}):
${cleanText || '[User mengirim gambar]'}

Anya:
`.trim();

        try {
            await Dinz.sendPresenceUpdate('composing', m.chat);
        } catch {}

        let finalReply = null;
        let newNoteAuth = session.noteAuth;
        let newNoteConvId = session.noteConvId;
        let newNoteMsgId = session.noteMsgId;

        try {
            const noteResult = await askNoteGPT(fullPrompt, session.noteAuth, session.noteConvId, session.noteMsgId);
            if (!noteResult || !noteResult.reply) throw new Error('Empty response from NoteGPT Stream');
            finalReply = noteResult.reply;
            newNoteAuth = noteResult.auth;
            newNoteConvId = noteResult.conversationId;
            newNoteMsgId = noteResult.messageId;
        } catch (e) {
            console.log('[NoteGPT ERROR]', e?.message || e);
            try {
                const retryResult = await askNoteGPT(fullPrompt, null, session.noteConvId, session.noteMsgId);
                if (retryResult?.reply) {
                    finalReply = retryResult.reply;
                    newNoteAuth = retryResult.auth;
                    newNoteConvId = retryResult.conversationId;
                    newNoteMsgId = retryResult.messageId;
                }
            } catch (retryErr) {
                console.log('[NoteGPT RETRY ERROR]', retryErr?.message || retryErr);
            }
        }

        if (!finalReply) {
            try {
                const autoAiSvc = require('./autoai');
                finalReply = await autoAiSvc.generateAiReply({
                    chatJid: m.chat,
                    senderJid: m.sender,
                    userText: fullPrompt,
                    files: []
                });
            } catch {}
        }

        if (!finalReply) return false;

        await sleep(500);
        session.history.push(`User: ${cleanText || '[Mengirim gambar]'}`);
        session.history.push(`Anya: ${finalReply}`);

        global.aiSessions[sid] = {
            history: session.history.slice(-8),
            lastTopic: cleanText || session.lastTopic || '[Gambar]',
            noteAuth: newNoteAuth,
            noteConvId: newNoteConvId,
            noteMsgId: newNoteMsgId
        };

        await Dinz.sendMessage(m.chat, { text: finalReply }, { quoted: m });
        return true;
    } catch (e) {
        console.log('[AutoAnya ERROR]', e?.message || e);
        return false;
    }
}

module.exports = {
    chatLens,
    visualSearch,
    extractVisionReplyText,
    askNoteGPT,
    startNoteGptSession,
    handleAutoAnyaMessage
};
