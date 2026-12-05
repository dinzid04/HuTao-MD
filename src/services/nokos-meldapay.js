/**
 * Meldapay OTP Nokos Service (https://nokos.meldapay.com/api/v1)
 * 100% Realtime: Order nomor, Auto-Polling OTP tiap 6 detik, Auto-Refund saat cancel/expired,
 * Deposit QRIS Owner + Auto-Polling status, dan manajemen profit & rekap.
 */

const fs = require('fs');
const path = require('path');
const axios = require('axios');
const dg = require('./digiflazz');
const menuRenderer = require('./menu-renderer');
const { toSmallCaps } = require('../utils/formatter');

const BASE_URL = 'https://nokos.meldapay.com/api/v1';
const STORE_PATH = path.join(process.cwd(), 'data', 'nokos-meldapay.json');
const USERS_DB_PATH = path.join(process.cwd(), 'data', 'nokos-users.json');
const ACTIVE_OTP_POLLERS = new Map();
const ACTIVE_DEPO_POLLERS = new Map();

let stateCache = null;
let usersDbCache = null;

function loadUsersDb() {
    if (usersDbCache) return usersDbCache;
    const base = { users: {}, deposits: [] };
    try {
        if (fs.existsSync(USERS_DB_PATH)) {
            const parsed = JSON.parse(fs.readFileSync(USERS_DB_PATH, 'utf8'));
            usersDbCache = {
                users: parsed?.users && typeof parsed.users === 'object' ? parsed.users : {},
                deposits: Array.isArray(parsed?.deposits) ? parsed.deposits : []
            };
            return usersDbCache;
        }
    } catch (_) {}
    // Fallback restore dari global.db jika file lokal belum ada
    try {
        if (global.db && global.db.nokosUsersDb && typeof global.db.nokosUsersDb === 'object') {
            usersDbCache = {
                users: global.db.nokosUsersDb.users || {},
                deposits: Array.isArray(global.db.nokosUsersDb.deposits) ? global.db.nokosUsersDb.deposits : []
            };
            saveUsersDb();
            return usersDbCache;
        }
    } catch (_) {}
    usersDbCache = base;
    return usersDbCache;
}

function saveUsersDb() {
    const db = loadUsersDb();
    try {
        if (db.deposits.length > 500) db.deposits = db.deposits.slice(-500);
        fs.mkdirSync(path.dirname(USERS_DB_PATH), { recursive: true });
        const tmpFile = `${USERS_DB_PATH}.tmp`;
        fs.writeFileSync(tmpFile, JSON.stringify(db, null, 2), 'utf8');
        fs.renameSync(tmpFile, USERS_DB_PATH);
        if (global.db && typeof global.db === 'object') {
            global.db.nokosUsersDb = db;
        }
    } catch (_) {}
}

function getNokosUser(jid, pushName = '') {
    const db = loadUsersDb();
    const userKey = dg.normalizeUserKey(jid);
    if (!userKey) throw new Error('User JID tidak valid');
    const now = Date.now();
    if (!db.users[userKey]) {
        db.users[userKey] = {
            userKey,
            jid: String(jid || `${userKey}@s.whatsapp.net`),
            username: String(pushName || `User_${userKey.slice(-4)}`).trim(),
            balance: 0,
            totalDeposit: 0,
            totalSpent: 0,
            totalOrders: 0,
            totalOtpSuccess: 0,
            totalRefunded: 0,
            registeredAt: now,
            lastActiveAt: now
        };
        saveUsersDb();
    } else {
        const u = db.users[userKey];
        if (jid && !u.jid) u.jid = String(jid);
        if (pushName && (!u.username || u.username.startsWith('User_'))) {
            u.username = String(pushName).trim();
        }
        u.lastActiveAt = now;
    }
    return db.users[userKey];
}

function setNokosUsername(jid, newUsername) {
    const u = getNokosUser(jid);
    const clean = String(newUsername || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 32);
    if (!clean) throw new Error('Username tidak boleh kosong.');
    u.username = clean;
    u.lastActiveAt = Date.now();
    saveUsersDb();
    return u;
}

function getNokosBalance(jid) {
    const u = getNokosUser(jid);
    return Math.max(0, Number(u.balance || 0));
}

function addNokosBalance(jid, amount, { type = 'deposit', pushName = '' } = {}) {
    const nom = Math.max(0, Math.round(Number(amount) || 0));
    const u = getNokosUser(jid, pushName);
    u.balance = Math.max(0, Number(u.balance || 0)) + nom;
    if (type === 'deposit') u.totalDeposit = Math.max(0, Number(u.totalDeposit || 0)) + nom;
    if (type === 'refund') u.totalRefunded = Math.max(0, Number(u.totalRefunded || 0)) + nom;
    u.lastActiveAt = Date.now();
    saveUsersDb();
    return u.balance;
}

function deductNokosBalance(jid, amount, pushName = '') {
    const nom = Math.max(0, Math.round(Number(amount) || 0));
    const u = getNokosUser(jid, pushName);
    const cur = Math.max(0, Number(u.balance || 0));
    if (cur < nom) {
        throw new Error(`Saldo Nokos tidak cukup (Saldo: ${dg.formatRupiah(cur)}, Dibutuhkan: ${dg.formatRupiah(nom)}).`);
    }
    u.balance = cur - nom;
    u.totalSpent = Math.max(0, Number(u.totalSpent || 0)) + nom;
    u.totalOrders = Math.max(0, Number(u.totalOrders || 0)) + 1;
    u.lastActiveAt = Date.now();
    saveUsersDb();
    return u.balance;
}

function markUserOrderOtpSuccess(jid) {
    try {
        const u = getNokosUser(jid);
        u.totalOtpSuccess = Math.max(0, Number(u.totalOtpSuccess || 0)) + 1;
        u.lastActiveAt = Date.now();
        saveUsersDb();
    } catch (_) {}
}

function saveUserDepositRecord(rec) {
    const db = loadUsersDb();
    const userKey = dg.normalizeUserKey(rec.userJid || '');
    const row = {
        id: String(rec.id),
        userKey,
        userJid: String(rec.userJid || ''),
        chatJid: String(rec.chatJid || rec.userJid || ''),
        username: String(rec.username || 'User'),
        amount: Math.max(0, Math.round(Number(rec.amount) || 0)),
        totalPay: Math.max(0, Math.round(Number(rec.totalPay || rec.amount) || 0)),
        fee: Math.max(0, Math.round(Number(rec.fee || 0))),
        payUrl: String(rec.payUrl || ''),
        status: String(rec.status || 'pending'),
        credited: false,
        createdAt: Date.now(),
        paidAt: null
    };
    db.deposits.push(row);
    saveUsersDb();
    return row;
}

function getUserDepositRecord(depId) {
    const db = loadUsersDb();
    return db.deposits.find((d) => String(d.id).toLowerCase() === String(depId || '').toLowerCase()) || null;
}

function updateUserDepositRecord(depId, patch = {}) {
    const rec = getUserDepositRecord(depId);
    if (!rec) return null;
    Object.assign(rec, patch);
    saveUsersDb();
    return rec;
}

// Atomic anti double-credit: hanya mengkreditkan saldo user SEKALI saat deposit ke akun Nokos berstatus paid
function creditUserDepositOnce(depId, confirmedAmount = null) {
    const rec = getUserDepositRecord(depId);
    if (!rec) return { ok: false, reason: 'not_found' };
    if (rec.credited) return { ok: false, reason: 'already_credited', record: rec, balance: getNokosBalance(rec.userJid) };
    const creditNom = Math.max(0, Math.round(Number(confirmedAmount || rec.amount) || 0));
    rec.credited = true;
    rec.status = 'paid';
    rec.paidAt = Date.now();
    const newBalance = addNokosBalance(rec.userJid, creditNom, { type: 'deposit', pushName: rec.username });
    saveUsersDb();
    return { ok: true, record: rec, creditAmount: creditNom, balance: newBalance };
}

function listUserDeposits(jid, limit = 5) {
    const db = loadUsersDb();
    const userKey = dg.normalizeUserKey(jid);
    return db.deposits.filter((d) => d.userKey === userKey).slice(-limit).reverse();
}

function loadStore() {
    if (stateCache) return stateCache;
    const g = global.nokosMeldapay || {};
    const base = {
        settings: {
            apiKey: String(g.apiKey || '').trim(),
            profitType: g.profitType === 'percent' ? 'percent' : 'fixed',
            profitValue: Number.isFinite(Number(g.profitValue)) ? Number(g.profitValue) : 1500,
            buttonMode: typeof g.buttonMode === 'boolean' ? g.buttonMode : true
        },
        orders: []
    };
    try {
        if (fs.existsSync(STORE_PATH)) {
            const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
            stateCache = {
                settings: { ...base.settings, ...(parsed.settings || {}) },
                orders: Array.isArray(parsed.orders) ? parsed.orders : []
            };
            if (!stateCache.settings.apiKey && g.apiKey) {
                stateCache.settings.apiKey = String(g.apiKey).trim();
            }
            return stateCache;
        }
    } catch (_) {}
    stateCache = base;
    return stateCache;
}

function saveStore() {
    const st = loadStore();
    try {
        if (st.orders.length > 400) st.orders = st.orders.slice(-400);
        fs.mkdirSync(path.dirname(STORE_PATH), { recursive: true });
        fs.writeFileSync(STORE_PATH, JSON.stringify(st, null, 2), 'utf8');
    } catch (_) {}
}

function getSettings() {
    return loadStore().settings;
}

function updateSettings(patch = {}) {
    const st = loadStore();
    Object.assign(st.settings, patch);
    saveStore();
    return st.settings;
}

function getApiKey() {
    return String(getSettings().apiKey || global.nokosMeldapay?.apiKey || '').trim();
}

function calculateSellPrice(modalPrice) {
    const modal = Math.max(0, Number(modalPrice) || 0);
    const st = getSettings();
    const val = Math.max(0, Number(st.profitValue) || 0);
    if (st.profitType === 'percent') {
        return modal + Math.ceil((modal * val) / 100);
    }
    return modal + Math.round(val);
}

async function apiGet(endpoint, params = {}) {
    const apikey = getApiKey();
    if (!apikey) throw new Error('API Key Meldapay OTP belum diatur. Owner ketik: .setapikeynokos <API_KEY>');
    const { data } = await axios.get(`${BASE_URL}${endpoint}`, {
        params: { apikey, ...params },
        timeout: 20000
    });
    if (!data || data.success === false) {
        throw new Error(data?.error || data?.message || `Gagal memanggil Meldapay OTP (${endpoint})`);
    }
    return data;
}

async function getProfile() {
    const res = await apiGet('/profile');
    const d = res.data || {};
    return {
        username: d.username || '-',
        balance: Number(d.balance || 0),
        totalSuccess: Number(d.total_success || 0)
    };
}

let servicesCache = { data: null, ts: 0 };
async function getServices(force = false) {
    if (!force && servicesCache.data && Date.now() - servicesCache.ts < 10 * 60 * 1000) {
        return servicesCache.data;
    }
    const res = await apiGet('/services');
    const list = Array.isArray(res.data) ? res.data : [];
    servicesCache = { data: list, ts: Date.now() };
    return list;
}

let countriesCache = { data: null, ts: 0 };
async function getCountries(force = false) {
    if (!force && countriesCache.data && Date.now() - countriesCache.ts < 10 * 60 * 1000) {
        return countriesCache.data;
    }
    const res = await apiGet('/countries');
    const list = Array.isArray(res.data) ? res.data : [];
    countriesCache = { data: list, ts: Date.now() };
    return list;
}

async function getPrices(service, country) {
    const res = await apiGet('/prices', {
        service: String(service || '').toLowerCase().trim(),
        country: String(country || '').toLowerCase().trim()
    });
    return {
        maxQty: Number(res.max_qty || 1),
        items: (Array.isArray(res.data) ? res.data : []).sort((a, b) => Number(a.price || 0) - Number(b.price || 0))
    };
}

async function createOrder({ service, country, provider, qty = 1, operator = 'any' }) {
    const res = await apiGet('/order', {
        service: String(service || '').toLowerCase().trim(),
        country: String(country || '').toLowerCase().trim(),
        provider: String(provider || '').trim(),
        qty: Math.max(1, Math.min(5, Number(qty) || 1)),
        operator: String(operator || 'any').trim()
    });
    return res.data || {};
}

async function getOrderStatus(orderId) {
    const res = await apiGet('/order/status', { id: String(orderId || '').trim() });
    return res.data || {};
}

async function cancelOrder(orderId) {
    const res = await apiGet('/order/cancel', { id: String(orderId || '').trim() });
    return res.data || {};
}

async function createDeposit(amount) {
    const res = await apiGet('/deposit', { amount: Math.round(Number(amount) || 0) });
    return res.data || {};
}

async function getDepositStatus(depId) {
    const res = await apiGet('/deposit/status', { id: String(depId || '').trim() });
    return res.data || {};
}

async function cancelDeposit(depId) {
    const res = await apiGet('/deposit/cancel', { id: String(depId || '').trim() });
    return res.data || {};
}

// ==================== LOCAL ORDER TRACKING ====================
function saveOrderRecord(rec) {
    const st = loadStore();
    const row = {
        id: String(rec.id),
        phone: String(rec.phone || ''),
        service: String(rec.service || ''),
        country: String(rec.country || ''),
        provider: String(rec.provider || ''),
        modalPrice: Number(rec.modalPrice || 0),
        sellPrice: Number(rec.sellPrice || 0),
        profit: Math.max(0, Number(rec.sellPrice || 0) - Number(rec.modalPrice || 0)),
        status: String(rec.status || 'waiting'),
        otp: String(rec.otp || ''),
        buyerJid: dg.normalizeUserKey(rec.buyerJid || ''),
        buyerName: String(rec.buyerName || 'User'),
        chatJid: String(rec.chatJid || ''),
        paymentMethod: String(rec.paymentMethod || 'saldo'),
        refunded: false,
        createdAt: Date.now(),
        updatedAt: Date.now()
    };
    st.orders.push(row);
    saveStore();
    return row;
}

function getOrderRecord(id) {
    return loadStore().orders.find((o) => String(o.id).toLowerCase() === String(id || '').toLowerCase()) || null;
}

function updateOrderRecord(id, patch = {}) {
    const rec = getOrderRecord(id);
    if (!rec) return null;
    Object.assign(rec, patch, { updatedAt: Date.now() });
    saveStore();
    return rec;
}

function listOrders({ buyerJid = '', limit = 10 } = {}) {
    const all = loadStore().orders;
    const filtered = buyerJid
        ? all.filter((o) => o.buyerJid === dg.normalizeUserKey(buyerJid))
        : all;
    return filtered.slice(-limit).reverse();
}

function getSummary() {
    const orders = loadStore().orders;
    let otpCount = 0;
    let waitingCount = 0;
    let refundedCount = 0;
    let omzet = 0;
    let profit = 0;
    for (const o of orders) {
        if (o.status === 'otp') {
            otpCount++;
            omzet += Number(o.sellPrice || 0);
            profit += Number(o.profit || 0);
        } else if (o.status === 'waiting') {
            waitingCount++;
        } else {
            refundedCount++;
        }
    }
    return { total: orders.length, otpCount, waitingCount, refundedCount, omzet, profit };
}

// ==================== REALTIME AUTO-POLLING OTP ====================
function startOtpAutoPoller({ orderId, onOtp, onFinalFailed, intervalMs = 6000, maxAttempts = 160 }) {
    const cleanId = String(orderId || '').trim();
    if (!cleanId || ACTIVE_OTP_POLLERS.has(cleanId)) return false;

    const state = { stopped: false, attempts: 0, timer: null };
    ACTIVE_OTP_POLLERS.set(cleanId, state);

    const tick = async () => {
        if (state.stopped) return;
        state.attempts++;
        try {
            const d = await getOrderStatus(cleanId);
            if (state.stopped) return;
            const st = String(d.status || '').toLowerCase();
            if (st === 'otp' && d.otp) {
                state.stopped = true;
                ACTIVE_OTP_POLLERS.delete(cleanId);
                updateOrderRecord(cleanId, { status: 'otp', otp: String(d.otp) });
                if (typeof onOtp === 'function') await onOtp(d);
                return;
            }
            if (st === 'canceled' || st === 'refunded' || st === 'expired') {
                state.stopped = true;
                ACTIVE_OTP_POLLERS.delete(cleanId);
                updateOrderRecord(cleanId, { status: st });
                if (typeof onFinalFailed === 'function') await onFinalFailed(d);
                return;
            }
        } catch (_) {}

        if (state.attempts >= maxAttempts) {
            state.stopped = true;
            ACTIVE_OTP_POLLERS.delete(cleanId);
            return;
        }
        state.timer = setTimeout(tick, intervalMs);
        if (typeof state.timer.unref === 'function') state.timer.unref();
    };

    state.timer = setTimeout(tick, intervalMs);
    if (typeof state.timer.unref === 'function') state.timer.unref();
    return true;
}

function stopOtpAutoPoller(orderId) {
    const st = ACTIVE_OTP_POLLERS.get(String(orderId || '').trim());
    if (!st) return false;
    st.stopped = true;
    if (st.timer) clearTimeout(st.timer);
    ACTIVE_OTP_POLLERS.delete(String(orderId || '').trim());
    return true;
}

// ==================== REALTIME AUTO-POLLING DEPOSIT OWNER ====================
function startDepositAutoPoller({ depId, onPaid, onExpired, intervalMs = 6000, maxAttempts = 110 }) {
    const cleanId = String(depId || '').trim();
    if (!cleanId || ACTIVE_DEPO_POLLERS.has(cleanId)) return false;

    const state = { stopped: false, attempts: 0, timer: null };
    ACTIVE_DEPO_POLLERS.set(cleanId, state);

    const tick = async () => {
        if (state.stopped) return;
        state.attempts++;
        try {
            const d = await getDepositStatus(cleanId);
            if (state.stopped) return;
            const st = String(d.status || '').toLowerCase();
            if (st === 'paid') {
                state.stopped = true;
                ACTIVE_DEPO_POLLERS.delete(cleanId);
                if (typeof onPaid === 'function') await onPaid(d);
                return;
            }
            if (st === 'expired' || st === 'canceled') {
                state.stopped = true;
                ACTIVE_DEPO_POLLERS.delete(cleanId);
                if (typeof onExpired === 'function') await onExpired(d);
                return;
            }
        } catch (_) {}

        if (state.attempts >= maxAttempts) {
            state.stopped = true;
            ACTIVE_DEPO_POLLERS.delete(cleanId);
            return;
        }
        state.timer = setTimeout(tick, intervalMs);
        if (typeof state.timer.unref === 'function') state.timer.unref();
    };

    state.timer = setTimeout(tick, intervalMs);
    if (typeof state.timer.unref === 'function') state.timer.unref();
    return true;
}

async function sendNokosCard({ Dinz, m, botCtx, text, footer, buttons = [] }) {
    const st = getSettings();
    const identity = botCtx?.getBotIdentity ? botCtx.getBotIdentity(Dinz) : {};
    const cardFooter = footer || `© ${toSmallCaps(identity.botname || global.botname || 'HuTao - MD')} • Nokos OTP Otomatis`;
    const imgUrl = identity?.image?.menu || global.image?.menu || '';
    let imgBuf = null;
    try {
        if (typeof menuRenderer.resolveMenuImageBuffer === 'function' && imgUrl) {
            imgBuf = await menuRenderer.resolveMenuImageBuffer(Dinz, botCtx, imgUrl);
        }
    } catch (_) {}

    if (st.buttonMode && Array.isArray(buttons) && buttons.length > 0 && typeof menuRenderer.sendInteractiveCard === 'function') {
        try {
            const ok = await menuRenderer.sendInteractiveCard({
                Dinz,
                m,
                text,
                footer: cardFooter,
                buttons,
                imageBuffer: imgBuf,
                imageUrl: imgUrl
            });
            if (ok !== false) return true;
        } catch (err) {
            console.warn('[Nokos] Interactive card fallback ke gambar/teks:', err?.message || err);
        }
    }

    const fullCaption = `${text}\n\n_${cardFooter}_`;
    if (imgBuf) {
        const sent = await Dinz.sendMessage(m.chat, { image: imgBuf, caption: fullCaption }, { quoted: m }).catch(() => null);
        if (sent) return true;
    } else if (imgUrl && /^https?:\/\//i.test(imgUrl)) {
        const sent = await Dinz.sendMessage(m.chat, { image: { url: imgUrl }, caption: fullCaption }, { quoted: m }).catch(() => null);
        if (sent) return true;
    }
    await Dinz.sendMessage(m.chat, { text: fullCaption }, { quoted: m });
    return true;
}

module.exports = {
    BASE_URL,
    getSettings,
    updateSettings,
    getApiKey,
    calculateSellPrice,
    getProfile,
    getServices,
    getCountries,
    getPrices,
    createOrder,
    getOrderStatus,
    cancelOrder,
    createDeposit,
    getDepositStatus,
    cancelDeposit,
    saveOrderRecord,
    getOrderRecord,
    updateOrderRecord,
    listOrders,
    getSummary,
    startOtpAutoPoller,
    stopOtpAutoPoller,
    startDepositAutoPoller,
    sendNokosCard,
    // Per-User Nokos Database & Balance
    loadUsersDb,
    saveUsersDb,
    getNokosUser,
    setNokosUsername,
    getNokosBalance,
    addNokosBalance,
    deductNokosBalance,
    markUserOrderOtpSuccess,
    saveUserDepositRecord,
    getUserDepositRecord,
    updateUserDepositRecord,
    creditUserDepositOnce,
    listUserDeposits
};
