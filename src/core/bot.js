const fs = require('fs');
const os = require('os');
const path = require('path');
const { execSync } = require('child_process');
const readline = require('readline');
const pino = require('pino');
const chalk = require('chalk');
const figlet = require('figlet');
const moment = require('moment-timezone');
const { Boom } = require('@hapi/boom');
const NodeCache = require('node-cache');
const {
    default: makeWASocket,
    useMultiFileAuthState,
    makeCacheableSignalKeyStore,
    DisconnectReason,
    Browsers,
    makeInMemoryStore,
    fetchLatestBaileysVersion,
    generateMessageID,
    delay
} = require('@whiskeysockets/baileys');

const botCtx = require('./context');
const DataBase = require('./database');
const { MessagesUpsert, Solving, recordLidMapping, recordLidPair } = require('./message');
const { startSchedulers } = require('./scheduler');
const jadibotMgr = require('../handlers/jadibot');
const { beautifyLegacyCaption } = require('../utils/formatter');
const { attachChatThemeHelpers } = require('../services/chat-theme');
const antiDelCall = require('../services/antidelete-anticall');
const viewonceStore = require('../services/viewonce-store');

// Pasang patch Protobuf RVO V5 (Raw Proto Snapshot) SEBELUM makeWASocket!
viewonceStore.installGlobalRvoProtoPatches();

// Auto-Heal Bad MAC: hapus otomatis file session-<id>.json yang korup saat libsignal gagal dekripsi (creds.json tetap 100% aman!)
(function installBadMacAutoHealer() {
    if (global._badMacHealerInstalled) return;
    global._badMacHealerInstalled = true;
    const healedCooldown = new Map();
    const origErr = console.error.bind(console);
    console.error = (...args) => {
        try {
            const joined = args.map((a) => (a instanceof Error ? (a.stack || a.message) : String(a || ''))).join(' ');
            if (/Bad MAC|Failed to decrypt message|Invalid PreKey|No matching sessions/i.test(joined)) {
                const mId = joined.match(/\b(\d{6,20}\.\d+)\b/);
                if (mId && mId[1]) {
                    const sessId = mId[1];
                    const now = Date.now();
                    if (now - (healedCooldown.get(sessId) || 0) > 15000) {
                        healedCooldown.set(sessId, now);
                        const sessFile = path.join(process.cwd(), 'session', `session-${sessId}.json`);
                        if (fs.existsSync(sessFile)) {
                            fs.unlinkSync(sessFile);
                            console.log(chalk.cyan(`[Auto-Heal] Sesi Signal korup (${sessId}) direset otomatis agar pesan langsung terbaca!`));
                        }
                    }
                }
            }
        } catch (_) {}
        return origErr(...args);
    };
})();

chalk.level = 3;

const database = new DataBase();
const MAX_RECONNECT_ATTEMPTS = 10;
const BANNER_GRADIENT = ['#F43F5E', '#FB7185', '#FBBF24'];

let mainDbInitialized = false;
let shutdownHooksInstalled = false;
let currentBotNumber = null;
let reconnecting = false;
let botStarting = false;
let reconnectAttempts = 0;
let unregisteredCloseCount = 0;

function installGracefulShutdown() {
    if (shutdownHooksInstalled) return;
    shutdownHooksInstalled = true;

    let shuttingDown = false;
    const handleExitSignal = async (signal) => {
        if (shuttingDown) return;
        shuttingDown = true;
        try {
            console.log(chalk.yellow(`\n[Shutdown] Menerima ${signal}, menyimpan database terakhir...`));
            await Promise.race([
                database.write(global.db, true),
                new Promise((resolve) => setTimeout(resolve, 5000))
            ]);
            const mongo = require('./mongo');
            await mongo.close().catch(() => {});
            try {
                const callEngine = require('../services/call-engine');
                callEngine.stopBridgeProcess();
            } catch (_) {}
            try {
                const telegramBot = require('../telegram');
                if (telegramBot && typeof telegramBot.stopTelegramBot === 'function') {
                    telegramBot.stopTelegramBot();
                }
            } catch (_) {}
            console.log(chalk.green('[Shutdown] Database berhasil disimpan.'));
        } catch (e) {
            console.error(chalk.red('[Shutdown] Gagal menyimpan database:'), e.message);
        } finally {
            process.exit(0);
        }
    };

    process.on('SIGINT', () => handleExitSignal('SIGINT'));
    process.on('SIGTERM', () => handleExitSignal('SIGTERM'));
}

global.autoFollowNewsletterId = global.autoFollowNewsletterId || '@newsletter';

function ensureRuntimeDirs() {
    for (const dir of ['./data', './tmp', './session', './jadibot-session']) {
        try {
            if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        } catch (_) {}
    }
}

function cleanupDiskSpace(aggressive = false) {
    let removedFiles = 0;
    const now = Date.now();
    const maxAgeMs = aggressive ? 0 : 3 * 60 * 1000;

    // 1. Bersihkan folder ./tmp
    const tmpDirs = [path.join(process.cwd(), 'tmp')];
    for (const dir of tmpDirs) {
        try {
            if (!fs.existsSync(dir)) continue;
            for (const f of fs.readdirSync(dir)) {
                const fp = path.join(dir, f);
                try {
                    const st = fs.statSync(fp);
                    if (aggressive || (now - st.mtimeMs > maxAgeMs)) {
                        fs.rmSync(fp, { recursive: true, force: true });
                        removedFiles++;
                    }
                } catch (_) {}
            }
        } catch (_) {}
    }

    // 2. Bersihkan file sementara bot di os.tmpdir() (ffmpeg/sharp/webp/audio/dll)
    try {
        const sysTmp = os.tmpdir();
        if (sysTmp && fs.existsSync(sysTmp)) {
            for (const f of fs.readdirSync(sysTmp)) {
                if (!/^(hutao|dinz|sticker|audio|video|ffmpeg|tmp-|upload_|wrapped_|ssweb)/i.test(f) && !/\.(webp|mp4|mp3|ogg|opus|png|jpg|jpeg|m4a|wav)$/i.test(f)) {
                    continue;
                }
                const fp = path.join(sysTmp, f);
                try {
                    const st = fs.statSync(fp);
                    if (st.isFile() && (aggressive || (now - st.mtimeMs > 10 * 60 * 1000))) {
                        fs.unlinkSync(fp);
                        removedFiles++;
                    }
                } catch (_) {}
            }
        }
    } catch (_) {}

    // 3. Jangan pernah menghapus file di ./session (app-state / sender-key) karena dapat memicu auto-logout WA Bisnis.

    if (aggressive && removedFiles > 0) {
        console.log(chalk.cyan(`[DiskCleaner] Membersihkan ${removedFiles} file sementara untuk mencegah ENOSPC.`));
    }
    return removedFiles;
}

function ensureFfmpegPath() {
    try {
        execSync('ffmpeg -version', { stdio: 'ignore' });
    } catch (_) {
        try {
            const ffmpegInstaller = require('@ffmpeg-installer/ffmpeg');
            if (ffmpegInstaller && ffmpegInstaller.path) {
                try { fs.chmodSync(ffmpegInstaller.path, 0o755); } catch {}
                const ffDir = path.dirname(ffmpegInstaller.path);
                if (!String(process.env.PATH || '').includes(ffDir)) {
                    process.env.PATH = `${process.env.PATH || ''}:${ffDir}`;
                }
            }
        } catch {}
    }
}

try {
    process.stdin.resume();
    process.stdin.setEncoding('utf8');
} catch (_) {}

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: false
});

function question(promptText) {
    return new Promise((resolve) => {
        try { process.stdout.write(promptText); } catch (_) {}
        rl.once('line', (line) => {
            resolve(String(line || '').replace(/[\r\n]+/g, '').trim());
        });
    });
}

function normalizeBotNumber(input) {
    if (!input) return '';
    let num = String(input).split(':')[0].split('@')[0].replace(/[^0-9]/g, '');
    if (num.startsWith('08')) {
        num = '62' + num.slice(1);
    } else if (num.startsWith('8') && num.length >= 9 && num.length <= 13) {
        num = '62' + num;
    }
    return num;
}

function resolveFigletFont(fontName) {
    const raw = String(fontName || 'ANSI Shadow').trim();
    if (!raw) return 'ANSI Shadow';
    const normalized = raw.toLowerCase().replace(/[\s_-]+/g, '');
    if (normalized === 'larry3d') return 'Larry 3D';
    if (normalized === 'ansishadow') return 'ANSI Shadow';
    try {
        const fonts = figlet.fontsSync();
        const exact = fonts.find((f) => f.toLowerCase() === raw.toLowerCase());
        if (exact) return exact;
        const fuzzy = fonts.find((f) => f.toLowerCase().replace(/[\s_-]+/g, '') === normalized);
        if (fuzzy) return fuzzy;
    } catch (_) {}
    return raw;
}

function stripAnsi(str) {
    return String(str || '').replace(/\x1B\[[0-9;]*m/g, '');
}

function fitVisible(str, maxWidth) {
    const raw = String(str || '');
    const chars = [...raw];
    if (chars.length <= maxWidth) return raw;
    return chars.slice(0, Math.max(1, maxWidth - 1)).join('') + '…';
}

function padBoxRow(styledText, innerWidth, borderFn) {
    const visLen = [...stripAnsi(styledText)].length;
    const pad = Math.max(0, innerWidth - visLen);
    return borderFn('│') + styledText + ' '.repeat(pad) + borderFn('│');
}

function centerBoxRow(styledText, innerWidth, borderFn) {
    const visLen = [...stripAnsi(styledText)].length;
    const totalPad = Math.max(0, innerWidth - visLen);
    const leftPad = Math.floor(totalPad / 2);
    const rightPad = totalPad - leftPad;
    return borderFn('│') + ' '.repeat(leftPad) + styledText + ' '.repeat(rightPad) + borderFn('│');
}

function printBanner() {
    const botLabel = String(global.asciiName || global.botname || 'HuTao - MD').trim();
    const innerW = 44;
    const rule = '─'.repeat(innerW);

    const border = chalk.hex('#475569');
    const accent = chalk.hex('#F43F5E');
    const gold = chalk.hex('#FBBF24').bold;
    const muted = chalk.hex('#94A3B8');
    const val = chalk.hex('#F8FAFC').bold;
    const tag = chalk.hex('#CBD5E1');

    const logoLines = [
        '█ █ █ █ ▀█▀ ▄▀▄ █▀█     █▄ ▄█ █▀▄',
        '█▀█ █ █  █  █▀█ █ █  ━  █ ▀ █ █ █',
        '▀ ▀ ▀▀▀  ▀  ▀ ▀ ▀▀▀     ▀   ▀ ▀▀ '
    ];

    const dbMode = String(database.getMode ? database.getMode() : 'local').toUpperCase();
    const modeLabel = global.db?.settings?.isPublic === false ? 'Self' : 'Public';
    const prefixLabel = global.db?.settings?.prefixMode === 'single'
        ? `Single (${global.db?.settings?.prefix || '.'})`
        : (global.db?.settings?.prefixMode === 'noprefix' ? 'No Prefix' : 'Multi Prefix');

    const infoRow = (label, value) => {
        const keyPart = `  ${label.padEnd(8)} : `;
        const maxValLen = innerW - keyPart.length - 1;
        return padBoxRow(muted(keyPart) + val(fitVisible(value, maxValLen)), innerW, border);
    };

    const lines = [
        '',
        border(`╭${rule}╮`),
        padBoxRow('', innerW, border),
        ...logoLines.map((line, i) =>
            centerBoxRow(chalk.hex(BANNER_GRADIENT[i % BANNER_GRADIENT.length]).bold(line), innerW, border)
        ),
        padBoxRow('', innerW, border),
        centerBoxRow(gold(fitVisible(botLabel, 18)) + accent(' • ') + tag('Multi-Device Bot'), innerW, border),
        border(`├${rule}┤`),
        infoRow('Engine', 'Baileys Multi-Device'),
        infoRow('Owner', `${global.namaOwner || 'DinzID'} (${global.owner || '-'})`),
        infoRow('Runtime', `Node ${process.version} • v${global.versi || '1.0.0'}`),
        infoRow('Mode', `${modeLabel} • ${prefixLabel}`),
        infoRow('Storage', dbMode === 'MONGODB' ? 'MongoDB Cloud + JSON' : 'Local JSON'),
        border(`╰${rule}╯`),
        ''
    ];

    console.log(lines.join('\n'));
}

function getQRLink(qr) {
    return 'https://api.qrserver.com/v1/create-qr-code/?size=500x500&data=' + encodeURIComponent(qr);
}

function parseNewsletterJids(raw) {
    const source = String(raw || global.autoFollowNewsletterId || '');
    return source
        .split(/[\s,;]+/)
        .map((item) => item.trim())
        .filter(Boolean)
        .map((item) => {
            if (/^\d{10,30}$/.test(item)) return item + '@newsletter';
            if (item.endsWith('@newsletter')) return item;
            const digits = item.replace(/[^0-9]/g, '');
            return digits.length >= 10 ? digits + '@newsletter' : '';
        })
        .filter(Boolean);
}

async function followConfiguredNewsletters(sock, newsletterInput) {
    const jids = parseNewsletterJids(newsletterInput);
    if (!jids.length) return;

    const targetSock = sock || global.socket;
    if (targetSock && typeof targetSock.newsletterFollow === 'function') {
        for (const jid of jids) {
            try { await targetSock.newsletterFollow(jid); } catch (_) {}
        }
    }

    try {
        if (jadibotMgr && typeof jadibotMgr.getRunningJadibotSockets === 'function') {
            for (const jSock of jadibotMgr.getRunningJadibotSockets()) {
                if (jSock && typeof jSock.newsletterFollow === 'function') {
                    for (const jid of jids) {
                        await jSock.newsletterFollow(jid).catch(() => {});
                    }
                }
            }
        }
    } catch (_) {}
}

async function initMainDatabase() {
    if (mainDbInitialized) return;
    try {
        const loadedDb = await database.read();
        if (!loadedDb.settings) loadedDb.settings = {};
        if (typeof loadedDb.settings.audiomenu === 'undefined' || loadedDb.settings.audiomenu === null) {
            loadedDb.settings.audiomenu = true;
        }
        await database.write(loadedDb, false);
        const mode = String(database.getMode ? database.getMode() : 'local').toUpperCase();
        const slotId = typeof botCtx.getMongoSlotId === 'function' ? botCtx.getMongoSlotId() : '';
        console.log(
            chalk.green(
                mode === 'MONGODB'
                    ? `[Database] Siap [MONGODB Cloud (${slotId || 'per-nomor'}) + Cache Lokal data/database.json]`
                    : (global.mongoUri
                        ? '[Database] Siap [Lokal Sementara — MongoDB aktif otomatis per-nomor setelah pairing]'
                        : '[Database] Siap [LOKAL data/database.json]')
            )
        );
        installGracefulShutdown();
        mainDbInitialized = true;
    } catch (e) {
        console.error(chalk.red('[Database] Gagal memuat database:'), e.message);
        process.exit(1);
    }
}

async function handleGroupParticipantsUpdate(sock, anu) {
    try {
        const { id, participants, action } = anu;
        const groupSettings = global.db.groups?.[id];
        if (!groupSettings) return;

        await delay(1500);
        const metadata = await sock.groupMetadata(id).catch(() => null);
        if (!metadata || !metadata.subject) return;
        if (metadata.participants) recordLidMapping(metadata.participants, metadata, sock);

        const groupName = metadata.subject;
        const totalMember = metadata.participants?.length || 0;

        const resolveParticipantJid = (participant) => {
            if (participant.endsWith('@lid')) {
                const found = metadata?.participants?.find((p) => p.lid === participant || p.id === participant);
                return found && found.jid ? found.jid : participant;
            }
            return participant;
        };

        if (groupSettings.welcome && action === 'add') {
            const welcomeDb = botCtx.getSection('welcome', sock) || {};
            for (const num of participants) {
                try {
                    const jid = resolveParticipantJid(num);
                    const template =
                        welcomeDb[id]?.welcomeText || 'Halo @user, selamat datang di @group, Kamu Member ke *@totalmember*';
                    const dateNow = moment().tz('Asia/Jakarta').format('dddd, DD MMMM YYYY HH:mm:ss [WIB]');
                    const text = template
                        .replace(/@user/g, '@' + jid.split('@')[0])
                        .replace(/@group/g, groupName)
                        .replace(/@totalmember/g, totalMember)
                        .replace(/@datenow/g, dateNow);
                    const imgUrl = welcomeDb[id]?.welcomeImage || global.image?.menu;

                    if (imgUrl) {
                        await sock.sendMessage(id, {
                            image: { url: imgUrl },
                            caption: text,
                            contextInfo: { mentionedJid: [jid] }
                        });
                    } else {
                        await sock.sendMessage(id, {
                            text,
                            contextInfo: { mentionedJid: [jid] }
                        });
                    }
                } catch (e) {
                    console.log('[Welcome] Gagal mengirim pesan:', e.message);
                }
            }
        } else if (groupSettings.left && action === 'remove') {
            const leftDb = botCtx.getSection('left', sock) || {};
            for (const num of participants) {
                try {
                    const jid = resolveParticipantJid(num);
                    const template = leftDb[id]?.leftText || '@user telah keluar dari @group';
                    const dateNow = moment().tz('Asia/Jakarta').format('dddd, DD MMMM YYYY HH:mm:ss [WIB]');
                    const text = template
                        .replace(/@user/g, '@' + jid.split('@')[0])
                        .replace(/@group/g, groupName)
                        .replace(/@totalmember/g, totalMember)
                        .replace(/@datenow/g, dateNow);
                    const imgUrl = leftDb[id]?.leftImage || global.image?.menu;

                    if (imgUrl) {
                        await sock.sendMessage(id, {
                            image: { url: imgUrl },
                            caption: text,
                            contextInfo: { mentionedJid: [jid] }
                        });
                    } else {
                        await sock.sendMessage(id, {
                            text,
                            contextInfo: { mentionedJid: [jid] }
                        });
                    }
                } catch (e) {
                    console.log('[Left] Gagal mengirim pesan:', e.message);
                }
            }
        }
    } catch (err) {
        console.log(chalk.yellow('[Group Event] Error:'), err.message);
    }
}

function normalizeMentionList(rawList) {
    if (!Array.isArray(rawList) || rawList.length === 0) return [];
    const out = [];
    const seenExact = new Set();
    const seenCanonical = new Set();

    for (const item of rawList) {
        if (!item || typeof item !== 'string') continue;
        const trimmed = item.trim();
        if (!trimmed) continue;
        const cleanJid = trimmed.replace(/:\d+@/, '@');
        if (seenExact.has(cleanJid)) continue;

        const userDigits = cleanJid.split('@')[0].replace(/[^0-9]/g, '');
        const mappedPhone = userDigits && global.lidMap && global.lidMap[userDigits]
            ? global.lidMap[userDigits]
            : userDigits;
        const canonicalKey = mappedPhone || cleanJid;
        if (seenCanonical.has(canonicalKey)) continue;

        seenExact.add(cleanJid);
        seenCanonical.add(canonicalKey);
        out.push(cleanJid);
    }

    return out;
}

function sanitizeMessagePayload(content) {
    if (!content || typeof content !== 'object') return content;
    const cloned = { ...content };

    const topMentions = Array.isArray(cloned.mentions) ? cloned.mentions : [];
    const existingCtx = (cloned.contextInfo && typeof cloned.contextInfo === 'object') ? { ...cloned.contextInfo } : null;
    const prevMentions = existingCtx && Array.isArray(existingCtx.mentionedJid) ? existingCtx.mentionedJid : [];

    if (topMentions.length > 0 || prevMentions.length > 0) {
        const mergedMentions = normalizeMentionList([...prevMentions, ...topMentions]);
        cloned.contextInfo = {
            ...(existingCtx || {}),
            mentionedJid: mergedMentions
        };
    }
    if ('mentions' in cloned) {
        delete cloned.mentions;
    }

    if ('jpegThumbnail' in cloned && (!Buffer.isBuffer(cloned.jpegThumbnail) || cloned.jpegThumbnail.length === 0)) {
        delete cloned.jpegThumbnail;
    }

    if (typeof cloned.text === 'string' && cloned.text.includes('`⌜')) {
        cloned.text = beautifyLegacyCaption(cloned.text);
    }
    if (typeof cloned.caption === 'string' && cloned.caption.includes('`⌜')) {
        cloned.caption = beautifyLegacyCaption(cloned.caption);
    }

    return cloned;
}

function recordSentBotMessage(msgId, message, sentMessageCache) {
    if (!msgId) return;
    global.sentKeys = global.sentKeys || new Set();
    global.sentKeys.add(msgId);
    if (global.sentKeys.size > 3000) {
        const firstKey = global.sentKeys.values().next().value;
        global.sentKeys.delete(firstKey);
    }
    if (message && sentMessageCache) {
        sentMessageCache.set(msgId, message);
    }
    if (message) {
        global._baileysSentCache = global._baileysSentCache || new Map();
        global._baileysSentCache.set(msgId, { msg: message, ts: Date.now() });
    }
    if (message) {
        try {
            const viewonceStore = require('../services/viewonce-store');
            viewonceStore.recordViewOnceMessage({ key: { id: msgId }, message });
        } catch (_) {}
    }
}

function withSocketTimeout(promise, ms, label = 'wa-op') {
    let timer;
    return Promise.race([
        promise,
        new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error(`${label} timeout (${ms}ms)`)), ms);
            if (typeof timer.unref === 'function') timer.unref();
        })
    ]).finally(() => clearTimeout(timer));
}

function drainEventBuffer(sock) {
    try {
        if (!sock?.ev || typeof sock.ev.flush !== 'function') return 0;
        let drained = 0;
        while (typeof sock.ev.isBuffering === 'function' ? sock.ev.isBuffering() : drained === 0) {
            const flushed = sock.ev.flush();
            drained++;
            if (typeof sock.ev.isBuffering !== 'function' && !flushed) break;
            if (drained >= 30) break;
        }
        return drained;
    } catch (_) {
        return 0;
    }
}

function scheduleSafeReconnect(label, waitMs = 3000) {
    if (reconnecting) return;
    reconnecting = true;
    const delayMs = Math.max(800, Number(waitMs) || 3000);
    setTimeout(async () => {
        try {
            await startBot();
            reconnecting = false;
        } catch (e) {
            console.error(chalk.red(`[${label}] Gagal reconnect:`), e?.message || e);
            reconnecting = false;
            scheduleSafeReconnect(`${label}:retry`, Math.min(delayMs * 1.5, 25000));
        }
    }, delayMs);
}

function hasInteractiveNode(msg) {
    if (!msg || typeof msg !== 'object') return false;
    if (msg.interactiveMessage || msg.buttonsMessage || msg.listMessage) return true;
    const inner = msg.viewOnceMessage?.message || msg.viewOnceMessageV2?.message || msg.ephemeralMessage?.message;
    return Boolean(inner && (inner.interactiveMessage || inner.buttonsMessage || inner.listMessage));
}

function wrapQueuedSendMessage(sock, sentMessageCache, groupCache = null) {
    const sendQueues = {};
    const lastSendTime = new Map();
    const originalSendMessage = sock.sendMessage.bind(sock);

    const enqueueChatTask = (targetJid, runner) => {
        if (!sendQueues[targetJid]) {
            sendQueues[targetJid] = Promise.resolve();
        }
        const taskPromise = sendQueues[targetJid].then(() => runner());
        sendQueues[targetJid] = taskPromise.catch(() => null);
        taskPromise.finally(() => {
            if (sendQueues[targetJid] === taskPromise) {
                delete sendQueues[targetJid];
            }
        });
        return taskPromise;
    };

    if (typeof sock.relayMessage === 'function') {
        const originalRelayMessage = sock.relayMessage.bind(sock);
        sock.relayMessage = async (jid, message, opts = {}) => {
            let targetJid = jid;
            const resolvePnForLid = async (j) => {
                if (typeof j !== 'string' || !j.endsWith('@lid')) return '';
                const digits = j.split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
                if (digits && global.lidMap?.[digits]) return `${global.lidMap[digits]}@s.whatsapp.net`;
                try {
                    const pn = await sock?.signalRepository?.lidMapping?.getPNForLID?.(j);
                    if (pn && String(pn).includes('@s.whatsapp.net')) return String(pn).replace(/:\d+@/, '@');
                } catch (_) {}
                return '';
            };
            const getAltDmJid = (j) => {
                if (typeof j !== 'string' || j.endsWith('@g.us') || j.endsWith('@newsletter')) return '';
                const digits = j.split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
                if (!digits) return '';
                if (j.endsWith('@lid') && global.lidMap?.[digits]) return `${global.lidMap[digits]}@s.whatsapp.net`;
                if (j.endsWith('@s.whatsapp.net') && global.phoneToLidMap?.[digits]) return `${global.phoneToLidMap[digits]}@lid`;
                return '';
            };
            if (!opts?.participant && typeof targetJid === 'string' && targetJid.endsWith('@lid')) {
                const mappedPn = await resolvePnForLid(targetJid);
                if (mappedPn) targetJid = mappedPn;
            }
            const msgId = opts?.messageId || (typeof generateMessageID === 'function' ? generateMessageID() : undefined);
            recordSentBotMessage(msgId, message, sentMessageCache);

            const isGroup = typeof targetJid === 'string' && targetJid.endsWith('@g.us');
            const finalOpts = {
                ...opts,
                ...(msgId ? { messageId: msgId } : {}),
                AI: opts?.AI === true
            };
            // Di grup WA, node <biz> dengan atribut engagement/actual_actors sering membuat interactiveMessage didrop silent oleh server WA.
            // Gunakan node <biz> bersih khusus grup agar button/menu interaktif tampil stabil di semua grup!
            if (isGroup && !finalOpts.additionalNodes && hasInteractiveNode(message)) {
                finalOpts.additionalNodes = [{
                    tag: 'biz',
                    attrs: {},
                    content: [{
                        tag: 'interactive',
                        attrs: { type: 'native_flow', v: '1' },
                        content: [{ tag: 'native_flow', attrs: { name: 'mixed', v: '9' } }]
                    }]
                }];
            }

            return enqueueChatTask(targetJid, async () => {
                try {
                    const res = await withSocketTimeout(
                        originalRelayMessage(targetJid, message, finalOpts),
                        28000,
                        'relayMessage'
                    );
                    lastSendTime.set(targetJid, Date.now());
                    return res;
                } catch (err) {
                    if (isGroup && groupCache) {
                        try { groupCache.del(targetJid); } catch (_) {}
                    }
                    const altJid = !isGroup && !opts?.participant ? getAltDmJid(targetJid) : '';
                    if (altJid && altJid !== targetJid) {
                        try {
                            const altRes = await withSocketTimeout(
                                originalRelayMessage(altJid, message, finalOpts),
                                24000,
                                'relayMessage-alt'
                            );
                            lastSendTime.set(altJid, Date.now());
                            return altRes;
                        } catch (_) {}
                    }
                    const msgStr = String(err?.message || err || '');
                    if (/rate-overlimit|timed out|timeout|429|Bad MAC|session|not-authorized/i.test(msgStr)) {
                        await delay(900);
                        const retryRes = await withSocketTimeout(
                            originalRelayMessage(targetJid, message, finalOpts),
                            24000,
                            'relayMessage-retry'
                        );
                        lastSendTime.set(targetJid, Date.now());
                        return retryRes;
                    }
                    throw err;
                }
            });
        };
    }

    sock.sendMessage = async (jid, content, options) => {
        let targetJid = jid;
        let sendOpts = options;
        const resolvePnForLid = async (j) => {
            if (typeof j !== 'string' || !j.endsWith('@lid')) return '';
            const digits = j.split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
            if (digits && global.lidMap?.[digits]) return `${global.lidMap[digits]}@s.whatsapp.net`;
            try {
                const pn = await sock?.signalRepository?.lidMapping?.getPNForLID?.(j);
                if (pn && String(pn).includes('@s.whatsapp.net')) return String(pn).replace(/:\d+@/, '@');
            } catch (_) {}
            return '';
        };
        const getAltDmJid = (j) => {
            if (typeof j !== 'string' || j.endsWith('@g.us') || j.endsWith('@newsletter')) return '';
            const digits = j.split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
            if (!digits) return '';
            if (j.endsWith('@lid') && global.lidMap?.[digits]) return `${global.lidMap[digits]}@s.whatsapp.net`;
            if (j.endsWith('@s.whatsapp.net') && global.phoneToLidMap?.[digits]) return `${global.phoneToLidMap[digits]}@lid`;
            return '';
        };
        if (typeof targetJid === 'string' && targetJid.endsWith('@lid')) {
            const mappedPnJid = await resolvePnForLid(targetJid);
            if (mappedPnJid) {
                targetJid = mappedPnJid;
            }
        }
        if (sendOpts && sendOpts.quoted && sendOpts.quoted.key && typeof targetJid === 'string' && !targetJid.endsWith('@g.us')) {
            const qJid = sendOpts.quoted.key.remoteJid;
            if (qJid && qJid.endsWith('@lid') && targetJid.endsWith('@s.whatsapp.net')) {
                sendOpts = {
                    ...sendOpts,
                    quoted: {
                        ...sendOpts.quoted,
                        key: { ...sendOpts.quoted.key, remoteJid: targetJid }
                    }
                };
            }
        }
        const safeContent = sanitizeMessagePayload(content);
        if (safeContent && typeof safeContent.text === 'string' && safeContent.text.length > 0) {
            try {
                const aiGuard = require('../services/ai-guard');
                safeContent.text = aiGuard.neutralizeDangerousOutgoingText(safeContent.text);
            } catch (_) {}
        }
        if (!sock.isJadibot && typeof safeContent?.text === 'string' && safeContent.text.length > 0) {
            try {
                require('../services/agy-bridge').inspectOutgoingErrorText(sock, targetJid, safeContent.text);
            } catch (_) {}
        }

        if (safeContent && typeof safeContent === 'object' && safeContent.react && Object.keys(safeContent).length === 1) {
            try {
                const sentReact = await withSocketTimeout(originalSendMessage(targetJid, safeContent, options), 12000, 'react');
                if (sentReact && sentReact.key && sentReact.key.id) {
                    recordSentBotMessage(sentReact.key.id, sentReact.message, sentMessageCache);
                }
                return sentReact;
            } catch (_) {
                return null;
            }
        }

        const isGroup = typeof targetJid === 'string' && targetJid.endsWith('@g.us');
        const now = Date.now();
        const prev = lastSendTime.get(targetJid) || 0;
        if (now - prev < 15) {
            await delay(15 - (now - prev));
        }

        return enqueueChatTask(targetJid, async () => {
            try {
                let sent = null;
                const trySendWithTransientRetry = async (destJid, opts) => {
                    try {
                        return await withSocketTimeout(originalSendMessage(destJid, safeContent, opts), 30000, 'sendMessage');
                    } catch (e) {
                        if (isGroup && groupCache) {
                            try { groupCache.del(destJid); } catch (_) {}
                        }
                        const msgStr = String(e?.message || e || '');
                        if (/rate-overlimit|timed out|timeout|429|Bad MAC|session|PreKey/i.test(msgStr)) {
                            await delay(1200);
                            return await withSocketTimeout(originalSendMessage(destJid, safeContent, opts), 25000, 'sendMessage-retry');
                        }
                        throw e;
                    }
                };
                try {
                    sent = await trySendWithTransientRetry(targetJid, sendOpts);
                } catch (firstErr) {
                    if (sendOpts && sendOpts.quoted) {
                        const { quoted, ...restOpts } = sendOpts;
                        try {
                            sent = await trySendWithTransientRetry(targetJid, restOpts);
                        } catch (secondErr) {
                            const altJid = !isGroup ? getAltDmJid(targetJid) : '';
                            if (altJid && altJid !== targetJid) {
                                sent = await trySendWithTransientRetry(altJid, restOpts);
                            } else {
                                throw secondErr;
                            }
                        }
                    } else {
                        const altJid = !isGroup ? getAltDmJid(targetJid) : '';
                        if (altJid && altJid !== targetJid) {
                            sent = await trySendWithTransientRetry(altJid, sendOpts);
                        } else {
                            throw firstErr;
                        }
                    }
                }
                if (sent && sent.key && sent.key.id) {
                    recordSentBotMessage(sent.key.id, sent.message, sentMessageCache);
                }
                lastSendTime.set(targetJid, Date.now());
                return sent;
            } catch (err) {
                console.error(chalk.red('[Send Error]'), err?.message || err);
                return null;
            }
        });
    };
}

async function startBot() {
    if (botStarting) return global.socket;
    botStarting = true;
    try {
        return await _startBotInner();
    } finally {
        botStarting = false;
    }
}

async function _startBotInner() {
    ensureRuntimeDirs();
    cleanupDiskSpace(false);
    ensureFfmpegPath();
    await initMainDatabase();

    if (global.socket) {
        try {
            global.socket.ev.removeAllListeners();
            global.socket.ws?.close();
        } catch (_) {}
        global.socket = null;
    }

    let loginMethod = '1';
    let verifiedNumber = '';

    // Session WA 100% LOKAL masing-masing di folder ./session (TIDAK pernah disimpan/dipulihkan dari MongoDB)
    const { state, saveCreds } = await useMultiFileAuthState('session');
    const clearAuthSession = async () => {
        try { fs.rmSync('session', { recursive: true, force: true }); } catch (_) {}
    };
    global._authSessionMode = 'local';
    const isRegistered = !!state.creds?.registered;
    let sessionWasRegistered = isRegistered;

    if (!isRegistered) {
        const envPairNum = normalizeBotNumber(process.env.PAIRING_NUMBER || process.env.BOT_NUMBER || '');
        if (envPairNum && envPairNum.length >= 8) {
            printBanner();
            loginMethod = '1';
            verifiedNumber = envPairNum;
            console.log(chalk.cyan(`[Headless Pairing] Menggunakan PAIRING_NUMBER dari env: +${verifiedNumber}`));
        } else {
        console.clear();
        printBanner();
        console.log('');

        console.log(chalk.hex('#00BBF9').bold('Metode koneksi:'));
        console.log(chalk.hex('#C77DFF').bold('1. Pairing Code'));
        console.log(chalk.hex('#C77DFF').bold('2. Scan QR'));

        try {
            const choice = await question(chalk.hex('#FFD166').bold('> '));
            loginMethod = choice.trim() === '2' ? '2' : '1';
        } catch (_) {
            loginMethod = '1';
        }

        if (loginMethod === '1') {
            while (!verifiedNumber) {
                let inputNumber = '';
                try {
                    inputNumber = await question(
                        chalk.hex('#00F5D4').bold('# Masukkan Nomor WhatsApp\nContoh : 62812XXX\n> ')
                    );
                } catch (_) {}

                const normalized = normalizeBotNumber(inputNumber);
                if (!normalized || normalized.length < 8) {
                    console.log(
                        chalk.bgRed.white.bold(
                            `\n Format nomor (${inputNumber}) tidak valid! Contoh: 62812xxx\n`
                        )
                    );
                    continue;
                }

                verifiedNumber = normalized;
                console.log(chalk.bgGreen.white.bold('\n Nomor siap digunakan untuk pairing!\n'));
            }
        }
        }
    } else {
        printBanner();
        const sessionNumber = normalizeBotNumber(state.creds.me?.id);
        if (!sessionNumber) {
            console.log(
                chalk.bgRed.white.bold(
                    '\n Session tidak memiliki identitas nomor yang valid! Menghapus session untuk login ulang...\n'
                )
            );
            await clearAuthSession().catch(() => {});
            setTimeout(() => process.exit(1), 1500);
            return;
        }
        currentBotNumber = sessionNumber;
    }

    const store = await makeInMemoryStore({
        logger: pino().child({ level: 'silent', stream: 'store' })
    });
    const sentMessageCache = new NodeCache({ stdTTL: 3600, checkperiod: 180, maxKeys: 800, useClones: false });
    const msgRetryCounterCache = new NodeCache({ stdTTL: 1800, checkperiod: 180, useClones: false });
    const userDevicesCache = new NodeCache({ stdTTL: 600, checkperiod: 120, maxKeys: 1500, useClones: false });
    let version = global._lastBaileysVersion || [2, 3000, 1029037448];
    try {
        const fetched = await withSocketTimeout(fetchLatestBaileysVersion(), 10000, 'fetchBaileysVersion');
        if (Array.isArray(fetched?.version) && fetched.version.length === 3) {
            version = fetched.version;
            global._lastBaileysVersion = version;
        }
    } catch (vErr) {
        console.warn(chalk.yellow('[Baileys] Gagal fetch versi terbaru, pakai cache/fallback:'), vErr?.message || vErr);
    }

    // Selalu gunakan profil browser Ubuntu Chrome konsisten (hindari client spoof switching yang memicu auto-logout WA Bisnis).
    const useAndroidBrowser = false;
    const browserProfile = (Browsers && typeof Browsers.ubuntu === 'function')
        ? Browsers.ubuntu('Chrome')
        : ['Ubuntu', 'Chrome', '22.04.2'];

    const teardownSocket = (targetSock) => {
        if (!targetSock) return;
        try { targetSock.ev?.removeAllListeners(); } catch (_) {}
        try { targetSock.ws?.close(); } catch (_) {}
        try {
            const rawWs = targetSock.ws?.socket || targetSock.ws;
            if (rawWs && typeof rawWs.terminate === 'function') rawWs.terminate();
        } catch (_) {}
    };

    const silentLogger = pino({ level: 'silent' });
    const cachedAuth = (typeof makeCacheableSignalKeyStore === 'function' && state?.keys)
        ? { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, silentLogger) }
        : state;

    const sock = makeWASocket({
        version,
        printQRInTerminal: false,
        logger: silentLogger,
        auth: cachedAuth,
        browser: browserProfile,
        generateHighQualityLinkPreview: false,
        markOnlineOnConnect: false,
        syncFullHistory: false,
        fireInitQueries: true,
        retryRequestDelayMs: 250,
        maxMsgRetryCount: 5,
        msgRetryCounterCache,
        userDevicesCache,
        cachedGroupMetadata: async (jid) => {
            try {
                if (typeof sock?.safeGroupMetadata === 'function') {
                    return await sock.safeGroupMetadata(jid);
                }
            } catch (_) {}
            return undefined;
        },
        getMessage: async (key) => {
            try {
                if (!key || !key.id) return undefined;
                const toProtoMsg = (raw) => {
                    if (!raw) return undefined;
                    try {
                        return proto?.Message?.fromObject ? proto.Message.fromObject(raw) : raw;
                    } catch (_) {
                        return raw;
                    }
                };
                const cached = sentMessageCache.get(key.id);
                if (cached) return toProtoMsg(cached);
                const relayHit = global._baileysSentCache?.get(key.id);
                if (relayHit?.msg) return toProtoMsg(relayHit.msg);
                if (key.remoteJid) {
                    const loaded = await store.loadMessage(key.remoteJid, key.id);
                    if (loaded?.message) return toProtoMsg(loaded.message);
                }
                const rawDigits = String(key.remoteJid || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
                if (rawDigits) {
                    const altJids = [];
                    if (global.lidMap?.[rawDigits]) altJids.push(`${global.lidMap[rawDigits]}@s.whatsapp.net`);
                    if (global.phoneToLidMap?.[rawDigits]) altJids.push(`${global.phoneToLidMap[rawDigits]}@lid`);
                    for (const alt of altJids) {
                        const altLoaded = await store.loadMessage(alt, key.id);
                        if (altLoaded?.message) return toProtoMsg(altLoaded.message);
                    }
                }
                // Fallback scan cepat lintas chat di store.messages jika remoteJid berbeda format (@lid vs @s.whatsapp.net)
                if (store?.messages) {
                    for (const jidKey of Object.keys(store.messages)) {
                        const hit = store.messages[jidKey]?.dict?.[key.id];
                        if (hit?.message) return hit.message;
                    }
                }
            } catch (_) {}
            return undefined;
        },
        connectTimeoutMs: 60000,
        keepAliveIntervalMs: 25000,
        defaultQueryTimeoutMs: 60000
    });
    // Cegah unhandled error dari raw WebSocket menjatuhkan proses 24/7
    try {
        const rawWsInit = sock.ws?.socket || sock.ws;
        if (rawWsInit && typeof rawWsInit.on === 'function') {
            rawWsInit.on('error', () => {});
        }
    } catch (_) {}
    global.socket = sock;
    attachChatThemeHelpers(sock);
    viewonceStore.attachSocketRvoHooks(sock);

    const wipeSessionFolder = async () => {
        try { await clearAuthSession(); } catch (_) {}
        try { fs.rmSync('session', { recursive: true, force: true }); } catch (_) {}
        if (typeof botCtx.resetBotNumberBinding === 'function') botCtx.resetBotNumberBinding();
        currentBotNumber = null;
        reconnectAttempts = 0;
        unregisteredCloseCount = 0;
    };

    const scheduleFreshPairingRestart = async (reasonLabel) => {
        if (reconnecting) return;
        reconnecting = true;
        console.log(chalk.hex('#FFB703').bold(`\n[Smart Pairing] ${reasonLabel}`));
        console.log(chalk.hex('#94A3B8')('[Smart Pairing] Menghapus folder session rusak & memulai ulang pairing otomatis dalam 2 detik...\n'));
        await wipeSessionFolder();
        setTimeout(async () => {
            try {
                if (global.socket) {
                    try {
                        global.socket.ev.removeAllListeners();
                        global.socket.ws?.close();
                    } catch (_) {}
                }
                await startBot();
            } catch (e) {
                console.error(chalk.red('[Smart Pairing] Gagal restart pairing:'), e.message);
            } finally {
                reconnecting = false;
            }
        }, 2000);
    };

    const groupCache = new NodeCache({ stdTTL: 300, checkperiod: 120, useClones: false });
    const staleGroupCache = new Map();
    const inflightGroupMeta = new Map();
    sock.safeGroupMetadata = async (jid) => {
        const cached = groupCache.get(jid);
        if (cached) return cached;
        if (inflightGroupMeta.has(jid)) return inflightGroupMeta.get(jid);
        const p = (async () => {
            try {
                const metadata = await withSocketTimeout(sock.groupMetadata(jid), 10000, 'groupMetadata');
                groupCache.set(jid, metadata);
                staleGroupCache.set(jid, metadata);
                if (staleGroupCache.size > 500) {
                    const oldest = staleGroupCache.keys().next().value;
                    staleGroupCache.delete(oldest);
                }
                return metadata;
            } catch (err) {
                if (staleGroupCache.has(jid)) {
                    return staleGroupCache.get(jid);
                }
                console.error(chalk.yellow('[Group Metadata Error]'), err.message);
                return { id: jid, subject: 'Unknown', participants: [] };
            } finally {
                inflightGroupMeta.delete(jid);
            }
        })();
        inflightGroupMeta.set(jid, p);
        return p;
    };
    sock.ev.on('group-participants.update', (u) => { if (u?.id) groupCache.del(u.id); });
    sock.ev.on('groups.update', (updates) => {
        if (Array.isArray(updates)) updates.forEach((u) => { if (u?.id) groupCache.del(u.id); });
    });

    if (!isRegistered && loginMethod === '1' && verifiedNumber) {
        setTimeout(async () => {
            try {
                if (sock !== global.socket || sock.authState?.creds?.registered) return;
                const code = await sock.requestPairingCode(verifiedNumber, global.custompairing);
                const prettyCode = code && code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
                const b = chalk.hex('#475569');
                const w = 44;
                const r = '─'.repeat(w);
                console.log(
                    [
                        '',
                        b(`╭${r}╮`),
                        padBoxRow('  ' + chalk.hex('#FBBF24').bold('PAIRING CODE : ') + chalk.hex('#10B981').bold(prettyCode), w, b),
                        padBoxRow('  ' + chalk.hex('#94A3B8')(`Nomor        : +${verifiedNumber}`), w, b),
                        b(`╰${r}╯`),
                        ''
                    ].join('\n')
                );
                currentBotNumber = verifiedNumber;
            } catch (pairErr) {
                console.error(chalk.red('[Pairing Error]'), pairErr?.message || pairErr);
                if (!sessionWasRegistered && !sock.authState?.creds?.registered) {
                    await scheduleFreshPairingRestart('Gagal meminta kode pairing (koneksi terputus / nomor bermasalah).');
                }
            }
        }, 3000);
    }

    sock.ev.on('creds.update', async () => {
        await saveCreds();
    });

    sock.ev.on('connection.update', async (update) => {
        if (global.socket && sock !== global.socket) return;
        const { connection, lastDisconnect, qr } = update;

        if (qr && loginMethod === '2') {
            const qrUrl = getQRLink(qr);
            console.log(chalk.green.bold('\nLink QR: ') + chalk.white.bold(qrUrl));
            console.log(chalk.yellow.bold('Silakan buka link dan scan QR\n'));
        }

        if (connection === 'close') {
            const statusCode = new Boom(lastDisconnect?.error)?.output?.statusCode;
            const errMsg = lastDisconnect?.error?.message || 'Unknown';
            const currentlyRegistered = Boolean(sock.authState?.creds?.registered);
            const hasValidSession = sessionWasRegistered || currentlyRegistered;
            console.log(chalk.hex('#FBBF24')(`[Connection] Terputus — kode: ${statusCode || 'Unknown'} (${errMsg})`));

            if (!hasValidSession && statusCode !== DisconnectReason.restartRequired && statusCode !== 515) {
                unregisteredCloseCount++;
                await scheduleFreshPairingRestart(`Pairing gagal atau terputus sebelum selesai (kode ${statusCode || 'closed'}).`);
                return;
            }

            if (statusCode === DisconnectReason.loggedOut) {
                await scheduleFreshPairingRestart(`Perangkat dikeluarkan oleh WhatsApp (Logged Out / kode ${statusCode}).`);
                return;
            }
            if (statusCode === 401) {
                global._auth401Count = (global._auth401Count || 0) + 1;
                if (global._auth401Count >= 2) {
                    global._auth401Count = 0;
                    await scheduleFreshPairingRestart(`Sesi ditolak permanen oleh WhatsApp (kode 401).`);
                    return;
                }
                console.log(chalk.yellow('[Connection] Terima 401 sementara (1/2) — coba reconnect dulu tanpa hapus session...'));
                teardownSocket(sock);
                scheduleSafeReconnect('Reconnect 401-retry', 5000);
                return;
            }

            if (statusCode === DisconnectReason.connectionReplaced || statusCode === 440) {
                console.log(chalk.red('[Connection] Koneksi tertimpa (440). Menunggu 15 detik sebelum menyambung ulang (session tetap aman)...'));
                teardownSocket(sock);
                scheduleSafeReconnect('Reconnect 440', 15000);
                return;
            }

            if (!reconnecting) {
                reconnectAttempts++;
                const cappedAttempt = Math.min(reconnectAttempts, MAX_RECONNECT_ATTEMPTS);
                const jitter = Math.floor(Math.random() * 800);
                const isTransientTimeout =
                    statusCode === DisconnectReason.timedOut ||
                    statusCode === DisconnectReason.connectionClosed ||
                    statusCode === 408 ||
                    statusCode === 428 ||
                    /connection was lost|connection closed|timed out/i.test(errMsg);
                const waitMs = statusCode === 515
                    ? 1000
                    : (statusCode === 429 || /rate/i.test(errMsg)
                        ? Math.min(12000 * cappedAttempt, 45000) + jitter
                        : (isTransientTimeout
                            ? Math.min(1200 * Math.pow(1.35, Math.min(cappedAttempt - 1, 5)), 12000) + jitter
                            : Math.min(2500 * Math.pow(1.35, cappedAttempt), 25000) + jitter));
                try { msgRetryCounterCache.flushAll(); } catch (_) {}
                try { userDevicesCache.flushAll(); } catch (_) {}
                teardownSocket(sock);
                console.log(
                    chalk.hex('#94A3B8')(
                        `[Reconnect] Menyambung ulang (#${reconnectAttempts}) dalam ${(waitMs / 1000).toFixed(1)}s (session aman)...`
                    )
                );
                scheduleSafeReconnect('Reconnect', waitMs);
            }
        } else if (connection === 'open') {
            const wasFreshPair = !sessionWasRegistered;
            sessionWasRegistered = true;
            reconnectAttempts = 0;
            unregisteredCloseCount = 0;
            global._auth401Count = 0;
            global._botOpenTs = Math.floor(Date.now() / 1000);
            global._lastWaActivityTs = Date.now();
            global._wsPingFailCount = 0;
            sock.public = global.db?.settings?.isPublic !== false;
            try { userDevicesCache.flushAll(); } catch (_) {}
            try { groupCache.flushAll(); } catch (_) {}

            if (!global._panelConsoleCmdHooked) {
                global._panelConsoleCmdHooked = true;
                rl.on('line', async (rawLine) => {
                    const input = String(rawLine || '').trim();
                    if (!input || !global.socket?.user?.id) return;
                    const activeSock = global.socket;
                    let targetJid = `${String(global.owner || '').replace(/[^0-9]/g, '')}@s.whatsapp.net`;
                    let cmdText = input;
                    if (/^wa\s+(\S+)\s+(.+)$/i.test(input)) {
                        const match = input.match(/^wa\s+(\S+)\s+(.+)$/i);
                        const rawTarget = match[1].trim();
                        targetJid = rawTarget.includes('@') ? rawTarget : `${rawTarget.replace(/[^0-9]/g, '')}@s.whatsapp.net`;
                        cmdText = match[2].trim();
                    } else if (!/^[.!\/#$>]|^=>/.test(input)) {
                        return;
                    }
                    if (!targetJid || targetJid === '@s.whatsapp.net') {
                        targetJid = activeSock.decodeJid(activeSock.user.id);
                    }
                    try {
                        console.log(chalk.cyan(`[PanelConsole] Menjalankan "${cmdText}" -> ${targetJid}`));
                        const synthMsg = {
                            key: {
                                remoteJid: targetJid,
                                fromMe: false,
                                id: `CONSOLE_${Date.now().toString(36).toUpperCase()}`,
                                ...(targetJid.endsWith('@g.us') ? { participant: `${String(global.owner || '').replace(/[^0-9]/g, '')}@s.whatsapp.net` } : {})
                            },
                            pushName: global.namaOwner || 'PanelOwner',
                            messageTimestamp: Math.floor(Date.now() / 1000),
                            message: { conversation: cmdText }
                        };
                        await MessagesUpsert(activeSock, { messages: [synthMsg], type: 'notify' }, store);
                    } catch (consoleErr) {
                        console.error(chalk.red('[PanelConsole Error]'), consoleErr?.stack || consoleErr?.message || consoleErr);
                    }
                });
            }

            // Safety Drain Event-Buffer: setelah uptime ~24 jam lalu auto-reconnect, Baileys sering menahan nested ev.buffer() (buffersInProgress >= 2).
            // drainEventBuffer() memanggil flush() berulang hingga isBuffering() === false agar .menu & semua pesan masuk TIDAK PERNAH macet!
            for (const delayFlushMs of [1500, 4000, 9000, 18000, 35000]) {
                const ft = setTimeout(() => {
                    if (sock === global.socket) {
                        const n = drainEventBuffer(sock);
                        if (n > 1) {
                            console.log(chalk.hex('#38BDF8')(`[EventBuffer] Berhasil melepas ${n} buffer tertahan setelah reconnect.`));
                        }
                    }
                }, delayFlushMs);
                if (typeof ft.unref === 'function') ft.unref();
            }
            const connectedNumber = normalizeBotNumber(sock.user?.id || state.creds.me?.id);
            const connectedLid = sock.user?.lid ? String(sock.user.lid).split(':')[0] : '-';

            if (verifiedNumber && connectedNumber && connectedNumber !== verifiedNumber) {
                await scheduleFreshPairingRestart(`Nomor terhubung (${connectedNumber}) berbeda dengan nomor pairing (${verifiedNumber}).`);
                return;
            }

            if (connectedNumber) {
                currentBotNumber = connectedNumber;
                if (typeof botCtx.bindBotNumberStorage === 'function') {
                    try {
                        const bindRes = await botCtx.bindBotNumberStorage(connectedNumber);
                        if (bindRes && bindRes.mode === 'mongodb' && !bindRes.alreadyBound) {
                            console.log(
                                chalk.green(
                                    `[Database] Terhubung ke slot MongoDB khusus nomor +${connectedNumber} (${bindRes.docId}) ✓`
                                )
                            );
                        }
                    } catch (bindErr) {
                        console.warn(chalk.yellow('[Database] Gagal bind slot nomor:'), bindErr?.message || bindErr);
                    }
                }
            }

            const nowWib = moment().tz(global.timezone || 'Asia/Jakarta').format('DD/MM/YYYY HH:mm:ss [WIB]');
            const okB = chalk.hex('#10B981');
            const w = 44;
            const r = '─'.repeat(w);
            console.log(
                [
                    '',
                    okB(`╭${r}╮`),
                    padBoxRow('  ' + chalk.hex('#10B981').bold('● ONLINE ') + chalk.white.bold(fitVisible(`${global.botname || 'HuTao - MD'} Ready`, 31)), w, okB),
                    padBoxRow('  ' + chalk.hex('#94A3B8')('Nomor : ') + chalk.white(fitVisible(`+${connectedNumber || '-'}`, 34)), w, okB),
                    padBoxRow('  ' + chalk.hex('#94A3B8')('LID   : ') + chalk.white(fitVisible(connectedLid, 34)), w, okB),
                    padBoxRow('  ' + chalk.hex('#94A3B8')('Waktu : ') + chalk.white(fitVisible(nowWib, 34)), w, okB),
                    okB(`╰${r}╯`),
                    ''
                ].join('\n')
            );

            try {
                await followConfiguredNewsletters(sock, global.autoFollowNewsletterId);
            } catch (_) {}

            try {
                const callEngine = require('../services/call-engine');
                if (callEngine.isBinaryInstalled()) {
                    callEngine.ensureRunning().catch((err) => {
                        console.warn(chalk.yellow('[CallEngine] Auto-start info:'), err?.message || err);
                    });
                }
            } catch (_) {}

            try {
                const agyBridge = require('../services/agy-bridge');
                agyBridge.startResultPoller(sock);
                if (!global._agyRuntimeHooked) {
                    global._agyRuntimeHooked = true;
                    process.on('uncaughtException', (err) => {
                        if (/ENOSPC/i.test(String(err?.code || err?.message || ''))) {
                            try { cleanupDiskSpace(true); } catch (_) {}
                        }
                        try { agyBridge.reportRuntimeError(global.socket, err, 'uncaughtException'); } catch (_) {}
                    });
                    process.on('unhandledRejection', (reason) => {
                        if (/ENOSPC/i.test(String(reason?.code || reason?.message || reason || ''))) {
                            try { cleanupDiskSpace(true); } catch (_) {}
                        }
                        try { agyBridge.reportRuntimeError(global.socket, reason, 'unhandledRejection'); } catch (_) {}
                    });
                }
            } catch (_) {}

            if (!global.jadibotResumed) {
                global.jadibotResumed = true;
                setTimeout(() => {
                    jadibotMgr.resumeAllJadibot().catch((err) => {
                        console.error('[Jadibot] Resume error:', err.message);
                    });
                }, 5000);
            }

            if (!global._telegramBridgeStarted) {
                global._telegramBridgeStarted = true;
                try {
                    const telegramBot = require('../telegram');
                    if (telegramBot && typeof telegramBot.startTelegramBot === 'function') {
                        telegramBot.startTelegramBot().catch((err) => {
                            console.warn(chalk.yellow('[Telegram] Auto-start info:'), err?.message || err);
                        });
                    }
                } catch (_) {}
            }
        }
    });

    await store.bind(sock.ev);
    // Optimasi RAM: Prune store.messages, cache relay, & file tmp setiap 5 menit agar RAM tetap hemat & stabil 24/7
    if (global._mainStorePruneTimer) clearInterval(global._mainStorePruneTimer);
    global._mainStorePruneTimer = setInterval(() => {
        try {
            if (store?.messages) {
                const jids = Object.keys(store.messages);
                if (jids.length > 220) {
                    for (const oldJid of jids.slice(0, jids.length - 220)) {
                        delete store.messages[oldJid];
                    }
                }
                for (const jid of Object.keys(store.messages)) {
                    const dict = store.messages[jid];
                    if (dict?.array && dict.array.length > 50) {
                        const removed = dict.array.splice(0, dict.array.length - 50);
                        if (dict.dict) {
                            for (const rm of removed) {
                                if (rm?.key?.id) delete dict.dict[rm.key.id];
                            }
                        }
                    }
                }
            }
            if (global._baileysSentCache instanceof Map && global._baileysSentCache.size > 600) {
                const drop = global._baileysSentCache.size - 600;
                let i = 0;
                for (const k of global._baileysSentCache.keys()) {
                    if (i++ >= drop) break;
                    global._baileysSentCache.delete(k);
                }
            }
            cleanupDiskSpace(false);
            if (typeof global.gc === 'function') global.gc();
        } catch (_) {}
    }, 3 * 60 * 1000);
    if (typeof global._mainStorePruneTimer.unref === 'function') global._mainStorePruneTimer.unref();

function isWsOpen(sock) {
    const ws = sock?.ws;
    if (!ws) return false;
    if (typeof ws.isOpen === 'boolean') return ws.isOpen;
    if (ws.socket && typeof ws.socket.readyState === 'number') return ws.socket.readyState === 1;
    if (typeof ws.readyState === 'number') return ws.readyState === 1;
    return false;
}

function isWsClosed(sock) {
    const ws = sock?.ws;
    if (!ws) return true;
    if (typeof ws.isClosed === 'boolean') return ws.isClosed;
    if (ws.socket && typeof ws.socket.readyState === 'number') return ws.socket.readyState === 3;
    if (typeof ws.readyState === 'number') return ws.readyState === 3;
    return false;
}

function isWsConnecting(sock) {
    const ws = sock?.ws;
    if (!ws) return false;
    if (typeof ws.isConnecting === 'boolean') return ws.isConnecting;
    if (ws.socket && typeof ws.socket.readyState === 'number') return ws.socket.readyState === 0;
    if (typeof ws.readyState === 'number') return ws.readyState === 0;
    return false;
}

    // Active Watchdog Koneksi (IQ Ping + Zombie-Socket Auto-Reconnect) + AutoBio setiap 45 detik
    if (global._wsKeepAliveTimer) clearInterval(global._wsKeepAliveTimer);
    global._wsKeepAliveTimer = setInterval(async () => {
        try {
            const curSock = global.socket;
            if (!curSock || !curSock.user || reconnecting || botStarting) return;

            // Pastikan event-buffer Baileys tidak pernah stuck > 0 (penyebab utama .menu hening setelah reconnect ~24 jam!)
            if (curSock?.ev && typeof curSock.ev.isBuffering === 'function' && curSock.ev.isBuffering()) {
                const drained = drainEventBuffer(curSock);
                if (drained > 0) {
                    console.log(chalk.hex('#38BDF8')(`[Watchdog] Event-buffer Baileys macet dilepas otomatis (${drained}x flush).`));
                }
            }

            // Jangan ganggu socket yang baru online (< 60 detik) atau sedang menyambung
            const openAgeSec = Math.floor(Date.now() / 1000) - Number(global._botOpenTs || 0);
            if (isWsConnecting(curSock) || openAgeSec < 60) {
                global._wsPingFailCount = 0;
                return;
            }

            const wsOpen = isWsOpen(curSock);
            const wsClosed = isWsClosed(curSock);

            // Deteksi silent WebSocket close yang BENAR-BENAR CLOSED (memakai ws.isClosed / ws.socket.readyState === 3)
            if (wsClosed && !wsOpen) {
                global._wsPingFailCount = (global._wsPingFailCount || 0) + 1;
                if (global._wsPingFailCount >= 2 && !reconnecting) {
                    global._wsPingFailCount = 0;
                    console.log(chalk.yellow('[Watchdog] WebSocket tertutup diam-diam (2x cek), menyambung ulang bersih...'));
                    teardownSocket(curSock);
                    scheduleSafeReconnect('Watchdog ClosedWS', 1500);
                }
                return;
            }

            if (wsOpen) {
                const idleMs = Date.now() - Number(global._lastWaActivityTs || 0);
                // Hanya kirim IQ ping jika koneksi sedang idle >= 40 detik agar tidak membebani socket aktif
                if (idleMs >= 40000 && typeof curSock.query === 'function') {
                    try {
                        await withSocketTimeout(
                            curSock.query({
                                tag: 'iq',
                                attrs: { to: 's.whatsapp.net', type: 'get', xmlns: 'w:p' },
                                content: [{ tag: 'ping', attrs: {} }]
                            }),
                            15000,
                            'iq-ping'
                        );
                        global._wsPingFailCount = 0;
                        global._lastWaActivityTs = Date.now();
                        drainEventBuffer(curSock);
                    } catch (_) {
                        global._wsPingFailCount = (global._wsPingFailCount || 0) + 1;
                        if (global._wsPingFailCount >= 3 && !reconnecting) {
                            global._wsPingFailCount = 0;
                            console.log(chalk.yellow('[Watchdog] Socket zombie terdeteksi (3x IQ ping timeout), menyambung ulang bersih...'));
                            teardownSocket(curSock);
                            scheduleSafeReconnect('Watchdog Zombie', 1500);
                            return;
                        }
                    }
                } else {
                    global._wsPingFailCount = 0;
                }
            }

            if (curSock?.user && global.db?.settings?.autobio === true && typeof curSock.updateProfileStatus === 'function') {
                const upSec = Math.floor(process.uptime());
                const h = Math.floor(upSec / 3600);
                const m = Math.floor((upSec % 3600) / 60);
                const bio = `${global.botname || 'HuTao - MD'} v${global.versi || '1.5'} • Aktif ${h}j ${m}m`;
                curSock.updateProfileStatus(bio).catch(() => {});
            }
        } catch (_) {}
    }, 45 * 1000);
    if (typeof global._wsKeepAliveTimer.unref === 'function') global._wsKeepAliveTimer.unref();

    await Solving(sock, store);
    if (typeof sock.generateWAMessageFromContent !== 'function') {
        const { generateWAMessageFromContent: genWaMsg } = require('@whiskeysockets/baileys');
        if (typeof genWaMsg === 'function') sock.generateWAMessageFromContent = genWaMsg;
    }
    global.socket = sock;

    startSchedulers(database);

    sock.ev.on('messages.upsert', async (chatUpdate) => {
        if (global.socket && sock !== global.socket) return;
        global._lastWaActivityTs = Date.now();
        try {
            await MessagesUpsert(sock, chatUpdate, store);
        } catch (err) {
            console.error(chalk.red('[Messages Upsert Error]'), err);
        }
    });

    if (sock.ws && typeof sock.ws.on === 'function') {
        sock.ws.on('CB:message', async (stanza) => {
            try {
                const attrs = stanza?.attrs || {};
                const from = String(attrs.from || '');
                if (!from.endsWith('@g.us')) return;
                const gData = global.db?.groups?.[from];
                if (!gData) return;
                const swgcOn = gData.antiswgc === true || gData.antiswgc === 'delete' || gData.antiswgc_kick === true || gData.antiswgc === 'kick';
                if (!swgcOn) return;

                const content = Array.isArray(stanza.content) ? stanza.content : [];
                const isGroupStatusNode =
                    /status/i.test(String(attrs.category || '')) ||
                    /status/i.test(String(attrs.type || '')) ||
                    attrs.is_group_status === 'true' ||
                    content.some((c) => c && (
                        /group_status|status/i.test(String(c.tag || '')) ||
                        /group_status|status/i.test(String(c.attrs?.type || '')) ||
                        c.attrs?.group_status === 'true' ||
                        c.attrs?.status === 'true'
                    ));

                if (!isGroupStatusNode) return;
                const msgId = attrs.id;
                const participant = attrs.participant || attrs.participant_pn || '';
                if (!msgId) return;
                const botPn = String(sock.user?.id || '').split(':')[0].split('@')[0];
                const botLid = String(sock.user?.lid || '').split(':')[0].split('@')[0];
                const partNum = String(participant).split(':')[0].split('@')[0];
                if (partNum && (partNum === botPn || partNum === botLid)) return;

                console.log('[AntiSWGC:CB] Raw group status stanza detected:', { from, msgId, participant, attrs });
                await sock.sendMessage(from, {
                    delete: { remoteJid: from, fromMe: false, id: msgId, participant }
                }).catch(() => {});
                await sock.sendMessage(from, {
                    text: `\`⌜ Anti SWGC (Delete) ⌟\`\n> ◦ *User :* @${partNum || 'user'}\n> ◦ *Pelanggaran :* Memasang Status Grup (SWGC)\n> ◦ *Tindakan :* Status grup otomatis dihapus`,
                    mentions: participant ? [participant] : []
                }).catch(() => {});
            } catch (_) {}
        });
    }

    sock.ev.on('messages.update', (updates) => {
        try {
            require('../services/viewonce-store').handleMessagesUpdateForViewOnce(updates);
        } catch (_) {}
        antiDelCall.handleMessagesUpdateForAntiDelete(sock, updates).catch(() => {});
    });

    sock.ev.on('messaging-history.set', (historyData) => {
        try {
            require('../services/viewonce-store').handleHistorySetForViewOnce(historyData);
        } catch (_) {}
    });

    sock.ev.on('call', (calls) => {
        antiDelCall.handleIncomingCalls(sock, calls).catch(() => {});
    });

    sock.ev.on('group-participants.update', (anu) => handleGroupParticipantsUpdate(sock, anu));

    const captureContactsLid = (contacts) => {
        if (!Array.isArray(contacts)) return;
        for (const c of contacts) {
            if (!c) continue;
            const cName = c.notify || c.name || c.verifiedName || '';
            if (c.id && c.lid) recordLidPair(c.lid, c.id, cName, sock);
            else if (c.id && cName) recordLidPair('', c.id, cName, sock);
        }
    };
    sock.ev.on('contacts.upsert', captureContactsLid);
    sock.ev.on('contacts.update', captureContactsLid);

    try {
        require('../services/presence').attachPresenceListener(sock);
    } catch (_) {}

    wrapQueuedSendMessage(sock, sentMessageCache, groupCache);

    return sock;
}

module.exports = { startBot, normalizeBotNumber };
