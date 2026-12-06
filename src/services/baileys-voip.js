const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

let voipClient = null;
let attachedSock = null;
let cachedModule = null;
let activeSession = null;
let installingPromise = null;
let installAttemptedOnce = false;

function hasWrtcInstalled() {
    const wrtcDir = path.join(process.cwd(), 'node_modules', '@roamhq', 'wrtc');
    return fs.existsSync(wrtcDir);
}

function ensureVoipPackageInstalled() {
    const pkgDir = path.join(process.cwd(), 'node_modules', '@rexxhayanasi', 'elaina-baileys');
    const missing = [];
    if (!fs.existsSync(pkgDir)) missing.push('@rexxhayanasi/elaina-baileys@^1.4.7');
    if (!hasWrtcInstalled()) missing.push('@roamhq/wrtc@^0.8.0');
    if (missing.length === 0) return Promise.resolve(true);
    if (installAttemptedOnce) return Promise.resolve(false);
    if (installingPromise) return installingPromise;
    installAttemptedOnce = true;
    installingPromise = new Promise((resolve) => {
        try {
            console.log('[Baileys-VoIP] Menginstal paket VoIP otomatis:', missing.join(', '));
            const proc = spawn(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['install', '--no-audit', '--no-fund', '--no-save', ...missing], {
                cwd: process.cwd(),
                stdio: ['ignore', 'pipe', 'pipe']
            });
            proc.on('close', (code) => {
                installingPromise = null;
                if (code === 0) {
                    console.log('[Baileys-VoIP] Instalasi paket VoIP selesai!');
                    resolve(true);
                } else {
                    resolve(false);
                }
            });
            proc.on('error', () => {
                installingPromise = null;
                resolve(false);
            });
        } catch (_) {
            installingPromise = null;
            resolve(false);
        }
    });
    return installingPromise;
}

function getFfmpegBin() {
    if (process.env.FFMPEG_PATH && fs.existsSync(process.env.FFMPEG_PATH)) return process.env.FFMPEG_PATH;
    try {
        const inst = require('@ffmpeg-installer/ffmpeg');
        if (inst?.path && fs.existsSync(inst.path)) return inst.path;
    } catch (_) {}
    return 'ffmpeg';
}

async function loadVoipExport() {
    if (cachedModule) return cachedModule;
    try {
        const mainB = require('@whiskeysockets/baileys');
        if (typeof mainB?.makeVoipClient === 'function') {
            cachedModule = mainB;
            return cachedModule;
        }
    } catch (_) {}
    try {
        const elaina = await import('@rexxhayanasi/elaina-baileys');
        if (typeof elaina?.makeVoipClient === 'function') {
            cachedModule = elaina;
            return cachedModule;
        }
    } catch (_) {}
    return null;
}

async function isAvailable() {
    if (!hasWrtcInstalled()) return false;
    const mod = await loadVoipExport();
    return Boolean(mod && typeof mod.makeVoipClient === 'function');
}

function buildCompatVoipSocket(sock, elainaMod) {
    if (!sock) return sock;
    let sigRepo = sock.signalRepository;
    if (!sigRepo || typeof sigRepo.decryptMessage !== 'function' || typeof sigRepo.encryptMessage !== 'function') {
        try {
            if (typeof elainaMod?.makeLibSignalRepository === 'function' && sock.authState) {
                sigRepo = elainaMod.makeLibSignalRepository(sock.authState, { trace() {}, debug() {}, info() {}, warn() {}, error() {}, child() { return this; } });
            }
        } catch (_) {}
        if (!sigRepo || typeof sigRepo.decryptMessage !== 'function') {
            try {
                const { makeLibSignalRepository } = require('@whiskeysockets/baileys/lib/Signal/libsignal');
                if (typeof makeLibSignalRepository === 'function' && sock.authState) {
                    sigRepo = makeLibSignalRepository(sock.authState);
                }
            } catch (_) {}
        }
    }

    if (sigRepo && !sigRepo.lidMapping) {
        sigRepo.lidMapping = {
            getLIDForPN: async (pn) => {
                const d = String(pn || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
                if (d && global.phoneToLidMap?.[d]) return `${global.phoneToLidMap[d]}@lid`;
                return null;
            },
            getPNForLID: async (lid) => {
                const d = String(lid || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
                if (d && global.lidMap?.[d]) return `${global.lidMap[d]}@s.whatsapp.net`;
                return null;
            },
            storeLIDPNMappings: async () => {}
        };
    }

    return new Proxy(sock, {
        get(target, prop, receiver) {
            if (prop === 'signalRepository' && sigRepo) return sigRepo;
            const val = Reflect.get(target, prop, receiver);
            return typeof val === 'function' ? val.bind(target) : val;
        }
    });
}

async function ensureVoipClient(sock) {
    if (!process.env.CALL_DISABLE_IPV6) process.env.CALL_DISABLE_IPV6 = '1';
    const mod = await loadVoipExport();
    if (!mod || typeof mod.makeVoipClient !== 'function') {
        throw new Error('Modul Baileys VoIP (makeVoipClient) belum tersedia.');
    }
    const compatSock = buildCompatVoipSocket(sock, mod);
    const voipLogger = (...args) => {
        const tag = String(args[0] || '');
        if (/ERROR|WARNING|CALL STATE|START GROUP CALL|AUDIO|FAILED/i.test(tag)) {
            console.log('[Baileys-VoIP]', ...args);
        }
    };
    if (!voipClient) {
        voipClient = await mod.makeVoipClient(compatSock, {
            ffmpegPath: getFfmpegBin(),
            logger: voipLogger
        });
        attachedSock = sock;
    } else if (sock && attachedSock !== sock && typeof voipClient.attach === 'function') {
        await voipClient.attach(compatSock);
        attachedSock = sock;
    }
    return voipClient;
}

function getActiveCall() {
    if (!activeSession || activeSession.ended) return null;
    const elapsedSec = Math.max(0, Math.floor((Date.now() - activeSession.startedAt) / 1000));
    if (!activeSession.connected && elapsedSec > 45) {
        activeSession.ended = true;
        try { activeSession.callObj?.end?.(); } catch (_) {}
        activeSession = null;
        return null;
    }
    return {
        engine: 'baileys-voip',
        callId: activeSession.callId,
        callType: activeSession.callType,
        mode: activeSession.mode,
        title: activeSession.currentTrack?.title || 'Media Stream',
        requestedBy: activeSession.currentTrack?.requestedBy || '',
        quality: activeSession.currentTrack?.quality || activeSession.mode,
        connected: Boolean(activeSession.connected),
        elapsedSec,
        queue: activeSession.queue.map((q) => ({
            title: q.title,
            requestedBy: q.requestedBy,
            mode: q.mode,
            quality: q.quality
        }))
    };
}

function cleanupFiles(paths = []) {
    for (const p of paths) {
        if (p && typeof p === 'string' && fs.existsSync(p)) {
            try { fs.unlinkSync(p); } catch (_) {}
        }
    }
}

async function startCall(sock, opts = {}) {
    const {
        mode = 'audio',
        callType = 'private',
        screenShare = false,
        target = '',
        groupJid = '',
        participants = [],
        audioSource = '',
        videoSource = '',
        title = 'Media Stream',
        requestedBy = '',
        quality = '480p',
        cleanupList = []
    } = opts;

    const voip = await ensureVoipClient(sock);
    const isVideo = mode === 'video';
    const callOpts = {
        playlist: [audioSource],
        idleGraceMs: 25000,
        durationMs: 0,
        ...(isVideo ? {
            video: true,
            screenShare: Boolean(screenShare),
            videoPlaylist: [videoSource || audioSource]
        } : {})
    };

    let callObj = null;
    if (callType === 'group' && groupJid) {
        if (opts.metadata) {
            callOpts.metadata = opts.metadata;
        } else if (typeof sock.safeGroupMetadata === 'function') {
            callOpts.metadata = await sock.safeGroupMetadata(groupJid).catch(() => undefined);
        }
        if (Array.isArray(participants) && participants.length > 0) {
            callOpts.participants = participants;
        }
        callObj = await voip.callGroup(groupJid, callOpts);
    } else {
        const cleanTarget = String(target || '').replace(/[^0-9]/g, '');
        if (!cleanTarget) throw new Error('Nomor target panggilan tidak valid.');
        callObj = await voip.call(cleanTarget, callOpts);
    }

    const session = {
        callId: callObj?.id || `bvoip_${Date.now()}`,
        callObj,
        callType,
        mode,
        connected: false,
        ended: false,
        startedAt: Date.now(),
        currentTrack: { title, requestedBy, mode, quality, cleanupList: [...cleanupList] },
        queue: []
    };
    activeSession = session;

    if (typeof callObj?.on === 'function') {
        callObj.on('ringing', () => {
            console.log('[Baileys-VoIP] Call ringing:', session.callId);
        });
        callObj.on('connected', () => {
            session.connected = true;
            console.log('[Baileys-VoIP] Call connected:', session.callId);
        });
        callObj.on('trackend', () => {
            if (session.currentTrack?.cleanupList?.length) {
                cleanupFiles(session.currentTrack.cleanupList);
            }
            if (session.queue.length > 0) {
                session.currentTrack = session.queue.shift();
            }
        });
        callObj.on('ended', (reason) => {
            console.log('[Baileys-VoIP] Call ended:', session.callId, reason || '');
            session.ended = true;
            if (session.currentTrack?.cleanupList?.length) {
                cleanupFiles(session.currentTrack.cleanupList);
            }
            for (const q of session.queue) {
                if (q.cleanupList?.length) cleanupFiles(q.cleanupList);
            }
            session.queue = [];
            if (activeSession === session) activeSession = null;
        });
    }

    return {
        engine: 'baileys-voip',
        callId: session.callId,
        mode,
        callType,
        targetCount: participants?.length || 1,
        senderIncluded: true
    };
}

function enqueueTrack({ audioSource, videoSource, title, requestedBy, mode = 'audio', quality = '480p', cleanupList = [] }) {
    if (!activeSession || activeSession.ended || !activeSession.callObj) {
        throw new Error('Tidak ada panggilan Baileys VoIP yang aktif.');
    }
    if (typeof activeSession.callObj.enqueue === 'function') {
        activeSession.callObj.enqueue(audioSource);
    }
    if (activeSession.mode === 'video' && videoSource && typeof activeSession.callObj.enqueueVideo === 'function') {
        activeSession.callObj.enqueueVideo(videoSource);
    }
    activeSession.queue.push({ title, requestedBy, mode, quality, cleanupList: [...cleanupList] });
    return {
        engine: 'baileys-voip',
        position: activeSession.queue.length,
        nowPlaying: activeSession.currentTrack?.title || '-'
    };
}

async function skipTrack() {
    if (!activeSession || activeSession.ended || !activeSession.callObj) {
        return { skipped: false };
    }
    const prevTitle = activeSession.currentTrack?.title || 'Lagu';
    if (activeSession.queue.length === 0) {
        await stopCall();
        return { skipped: true, ended: true, prevTitle };
    }
    if (typeof activeSession.callObj.skip === 'function') {
        activeSession.callObj.skip();
    }
    if (activeSession.mode === 'video' && typeof activeSession.callObj.skipVideo === 'function') {
        try { activeSession.callObj.skipVideo(); } catch (_) {}
    }
    const next = activeSession.queue[0];
    return {
        skipped: true,
        ended: false,
        prevTitle,
        nowPlaying: next?.title || '-',
        requestedBy: next?.requestedBy || '-',
        quality: next?.quality || activeSession.mode,
        queueLength: Math.max(0, activeSession.queue.length - 1)
    };
}

async function stopCall() {
    if (!activeSession || activeSession.ended) {
        return { stopped: 0 };
    }
    const sess = activeSession;
    sess.ended = true;
    activeSession = null;
    try {
        if (typeof sess.callObj?.end === 'function') {
            await sess.callObj.end();
        }
    } catch (_) {}
    if (sess.currentTrack?.cleanupList?.length) cleanupFiles(sess.currentTrack.cleanupList);
    for (const q of sess.queue) {
        if (q.cleanupList?.length) cleanupFiles(q.cleanupList);
    }
    return { stopped: 1 };
}

async function createCallLink(sock, media = 'video', opts = {}) {
    if (typeof sock?.createCallLink !== 'function') {
        throw new Error('Socket tidak mendukung createCallLink.');
    }
    const token = await sock.createCallLink(media === 'audio' ? 'audio' : 'video', opts);
    const prefix = media === 'audio' ? 'https://call.whatsapp.com/voice/' : 'https://call.whatsapp.com/video/';
    return { token, url: `${prefix}${token}` };
}

async function rejectCall(sock, callId, callFrom) {
    if (typeof sock?.rejectCall !== 'function') {
        throw new Error('Socket tidak mendukung rejectCall.');
    }
    return sock.rejectCall(callId, callFrom);
}

module.exports = {
    ensureVoipPackageInstalled,
    isAvailable,
    ensureVoipClient,
    getActiveCall,
    startCall,
    enqueueTrack,
    skipTrack,
    stopCall,
    createCallLink,
    rejectCall
};
