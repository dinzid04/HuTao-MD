/**
 * Auto-AI Customer Service & Chat Assistant (Session Memory + Custom Prompt + Multi-Chat)
 * Mendukung Group & Private Chat secara terpisah, lengkap dengan session history & custom prompt.
 * Menggunakan multi-provider keyless AI (Pollinations OpenAI Chat, Google AI Mode udm=50, fallback API).
 */

const fs = require('fs');
const path = require('path');
const axios = require('axios');

const CONFIG_PATH = path.join(process.cwd(), 'data', 'autoai-config.json');
const SESSIONS = (global._AUTOAI_SESSIONS = global._AUTOAI_SESSIONS || new Map());
const SESSION_TTL_MS = 45 * 60 * 1000;
const MAX_HISTORY_TURNS = 10;
const COOLDOWN_MS = 500;
const LAST_REPLY_TS = new Map();

const DEFAULT_PROMPT =
    'Kamu adalah asisten AI ramah, cerdas, dan membantu dalam Bahasa Indonesia. ' +
    'Jawab pertanyaan pengguna secara jelas, singkat, sopan, dan langsung ke inti.';

let cfgCache = null;

function loadConfig() {
    if (cfgCache) return cfgCache;
    const base = {
        globalPc: false,
        globalGroup: false,
        globalPrompt: DEFAULT_PROMPT,
        chats: {} // { [chatJid]: { enabled: bool, prompt: string, groupTrigger: 'all'|'mention' } }
    };
    try {
        if (fs.existsSync(CONFIG_PATH)) {
            const parsed = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
            cfgCache = {
                ...base,
                ...(parsed || {}),
                chats: parsed?.chats && typeof parsed.chats === 'object' ? parsed.chats : {}
            };
            return cfgCache;
        }
    } catch (_) {}
    cfgCache = base;
    return cfgCache;
}

function saveConfig() {
    const c = loadConfig();
    try {
        fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
        fs.writeFileSync(CONFIG_PATH, JSON.stringify(c, null, 2), 'utf8');
    } catch (_) {}
}

function getChatConfig(chatJid) {
    const c = loadConfig();
    const isGroup = String(chatJid || '').endsWith('@g.us');
    const per = c.chats[chatJid] || {};
    const enabled = typeof per.enabled === 'boolean'
        ? per.enabled
        : (isGroup ? Boolean(c.globalGroup) : Boolean(c.globalPc));
    return {
        enabled,
        prompt: String(per.prompt || c.globalPrompt || DEFAULT_PROMPT),
        groupTrigger: per.groupTrigger || 'all',
        hasCustomPrompt: Boolean(per.prompt)
    };
}

function setChatConfig(chatJid, patch = {}) {
    const c = loadConfig();
    c.chats[chatJid] = { ...(c.chats[chatJid] || {}), ...patch };
    saveConfig();
    return getChatConfig(chatJid);
}

function setGlobalConfig(patch = {}) {
    const c = loadConfig();
    Object.assign(c, patch);
    saveConfig();
    return c;
}

function getSessionKey(chatJid, senderJid) {
    return `${chatJid}:${String(senderJid || '').split(':')[0]}`;
}

function getSessionHistory(chatJid, senderJid) {
    const key = getSessionKey(chatJid, senderJid);
    const s = SESSIONS.get(key);
    if (!s || Date.now() - s.ts > SESSION_TTL_MS) {
        SESSIONS.delete(key);
        return [];
    }
    return s.messages;
}

function appendSessionHistory(chatJid, senderJid, userText, assistantText) {
    const key = getSessionKey(chatJid, senderJid);
    const prev = getSessionHistory(chatJid, senderJid);
    const next = [
        ...prev,
        { role: 'user', content: String(userText).slice(0, 1500) },
        { role: 'assistant', content: String(assistantText).slice(0, 2000) }
    ].slice(-MAX_HISTORY_TURNS * 2);
    SESSIONS.set(key, { messages: next, ts: Date.now() });
}

function clearSession(chatJid, senderJid = '') {
    if (senderJid) {
        SESSIONS.delete(getSessionKey(chatJid, senderJid));
        return;
    }
    for (const k of SESSIONS.keys()) {
        if (k.startsWith(`${chatJid}:`)) SESSIONS.delete(k);
    }
}

async function askGoogleAiSearch(promptText) {
    // Primary: Google AI Mode Search (udm=50)
    const q = String(promptText || '').trim().slice(0, 320);
    const { data: html } = await axios.get('https://www.google.com/search', {
        params: { q, udm: 50, hl: 'id', gl: 'id', ie: 'UTF-8' },
        headers: {
            'User-Agent': 'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
            'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8',
            'Accept': 'text/html,application/xhtml+xml'
        },
        timeout: 7000
    });
    if (typeof html === 'string' && html.length > 500) {
        const clean = html
            .replace(/<script[\s\S]*?<\/script>/gi, ' ')
            .replace(/<style[\s\S]*?<\/style>/gi, ' ');
        const patterns = [
            /data-attrid="[^"]*(?:ai|wa:\/description|overview)[^"]*"[^>]*>([\s\S]{25,2500}?)<\/div>/i,
            /<div[^>]+class="[^"]*(?:WaaZC|mNfcNd|V3FYCf)[^"]*"[^>]*>([\s\S]{25,2500}?)<\/div>/i
        ];
        for (const re of patterns) {
            const m = clean.match(re);
            if (m && m[1]) {
                const txt = m[1].replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
                if (txt.length >= 25 && !/javascript|cookie|enable js/i.test(txt)) {
                    return txt;
                }
            }
        }
    }
    throw new Error('Google AI Search no direct snippet');
}

async function askGoogleGeminiFast({ userText, systemPrompt, history }) {
    // Fast Google Gemini backend dengan dukungan penuh session history + custom prompt
    const ctxText = history.length
        ? `[Instruksi Sistem: ${systemPrompt}]\n\nRiwayat percakapan:\n${history.slice(-8).map((x) => `${x.role === 'user' ? 'User' : 'Asisten'}: ${x.content}`).join('\n')}\n\nUser: ${userText}\nAsisten:`
        : `[Instruksi Sistem: ${systemPrompt}]\n\nUser: ${userText}`;

    const { data } = await axios.get('https://api.nexray.eu.cc/ai/gemini', {
        params: { text: ctxText.slice(0, 3500) },
        headers: { 'User-Agent': 'Mozilla/5.0' },
        timeout: 15000
    });
    const out = data?.result?.text || data?.result || data?.response || '';
    if (typeof out === 'string' && out.trim()) return out.trim();
    throw new Error('Gemini fast empty response');
}

async function generateAiReply({ chatJid, senderJid, userText }) {
    const cfg = getChatConfig(chatJid);
    const history = getSessionHistory(chatJid, senderJid);
    const hasCustom = cfg.hasCustomPrompt || history.length > 0;

    let reply = '';
    // Jika tanpa custom prompt/riwayat -> coba Google AI Search (udm=50) terlebih dulu;
    // jika butuh session/custom prompt atau Google udm=50 butuh JS -> langsung Google Gemini cepat (~1 detik)!
    if (!hasCustom) {
        try {
            reply = await askGoogleAiSearch(userText);
        } catch (_) {}
    }
    if (!reply) {
        try {
            reply = await askGoogleGeminiFast({
                userText,
                systemPrompt: cfg.prompt,
                history
            });
        } catch (_) {
            reply = await askGoogleAiSearch(userText);
        }
    }

    appendSessionHistory(chatJid, senderJid, userText, reply);
    return reply;
}

async function handleAutoAiMessage(Dinz, m, body) {
    try {
        if (!m || !m.chat || m.fromMe || m.isBaileys) return false;
        const text = String(body || '').trim();
        if (!text || text.length < 2) return false;

        const cfg = getChatConfig(m.chat);
        if (!cfg.enabled) return false;

        const isGroup = m.chat.endsWith('@g.us');
        if (isGroup && cfg.groupTrigger === 'mention') {
            const botNum = String(Dinz.user?.id || '').split(':')[0].split('@')[0];
            const mentioned = Array.isArray(m.mentionedJid) && m.mentionedJid.some((j) => j.includes(botNum));
            const repliedBot = Boolean(m.quoted?.fromMe || (m.quoted?.sender && botNum && m.quoted.sender.includes(botNum)));
            if (!mentioned && !repliedBot) return false;
        }

        const cdKey = getSessionKey(m.chat, m.sender);
        const now = Date.now();
        if (now - (LAST_REPLY_TS.get(cdKey) || 0) < COOLDOWN_MS) return false;
        LAST_REPLY_TS.set(cdKey, now);

        const answer = await generateAiReply({
            chatJid: m.chat,
            senderJid: m.sender,
            userText: text
        });
        if (answer) {
            await Dinz.sendMessage(m.chat, { text: answer }, { quoted: m });
            return true;
        }
    } catch (err) {
        console.warn('[AutoAI] Error:', err?.message || err);
    }
    return false;
}

module.exports = {
    DEFAULT_PROMPT,
    loadConfig,
    getChatConfig,
    setChatConfig,
    setGlobalConfig,
    clearSession,
    generateAiReply,
    handleAutoAiMessage
};
