/**
 * Digiflazz H2H PPOB Service (v1 API + Local Order, Balance & Settings Store)
 * Mendukung:
 * - Mode Development (simulasi gratis, testing: true) & Production (transaksi asli)
 * - Price list prepaid/pasca dengan cache 5 menit + filter produk aktif
 * - Perhitungan harga jual otomatis (fixed Rp / percent %)
 * - Dompet saldo user di bot + antrean ACC QRIS + riwayat & rekap omzet/profit
 * - Helper kirim kartu Button ON / OFF dengan prioritas gambar ppob.jpg -> thumbnail menu
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const axios = require('axios');
const menuRenderer = require('./menu-renderer');
const { toSmallCaps } = require('../utils/formatter');

const API_BASE = 'https://api.digiflazz.com/v1';
const STORE_PATH = path.join(process.cwd(), 'data', 'digiflazz-store.json');
const CACHE_PATH = path.join(process.cwd(), 'data', 'digiflazz-pricelist-cache.json');
const CACHE_TTL_MS = 15 * 60 * 1000; // 15 menit sesuai rekomendasi Digiflazz agar bebas limit rc=83

let priceCache = { prepaid: null, pasca: null, prepaidTs: 0, pascaTs: 0 };
let storeState = null;

function md5(str) {
    return crypto.createHash('md5').update(String(str)).digest('hex');
}

function formatRupiah(num) {
    const n = Math.max(0, Math.round(Number(num) || 0));
    return `Rp ${n.toLocaleString('id-ID')}`;
}

function parseRupiah(raw) {
    const s = String(raw || '').trim().toLowerCase().replace(/\s+/g, '');
    if (!s) return NaN;
    const km = s.match(/^(\d+(?:[.,]\d+)?)k$/);
    if (km) return Math.round(parseFloat(km[1].replace(',', '.')) * 1000);
    const digits = s.replace(/[^0-9]/g, '');
    return digits ? parseInt(digits, 10) : NaN;
}

function normalizeUserKey(jid) {
    const raw = String(jid || '').trim();
    if (!raw) return '';
    if (raw.startsWith('tg_') || raw.endsWith('@telegram')) return raw;
    const digits = raw.split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
    if (digits && global.lidMap?.[digits]) return `${global.lidMap[digits]}@s.whatsapp.net`;
    return digits ? `${digits}@s.whatsapp.net` : raw;
}

function loadStore() {
    if (storeState) return storeState;
    const defaults = global.digiflazz || {};
    const base = {
        settings: {
            mode: defaults.mode === 'production' ? 'production' : 'development',
            profitType: defaults.profitType === 'percent' ? 'percent' : 'fixed',
            profitValue: Number.isFinite(Number(defaults.profitValue)) ? Number(defaults.profitValue) : 1000,
            buttonMode: typeof defaults.buttonMode === 'boolean' ? defaults.buttonMode : true,
            minDepositUser: Number(defaults.minDepositUser) || 5000
        },
        userBalances: {},
        orders: [],
        deposits: [],
        catalog: {
            hiddenCategories: [],
            hiddenSkus: [],
            customPrices: {},
            customNames: {}
        }
    };
    try {
        if (fs.existsSync(STORE_PATH)) {
            const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
            storeState = {
                settings: { ...base.settings, ...(parsed.settings || {}) },
                userBalances: parsed.userBalances || {},
                orders: Array.isArray(parsed.orders) ? parsed.orders : [],
                deposits: Array.isArray(parsed.deposits) ? parsed.deposits : [],
                catalog: {
                    hiddenCategories: Array.isArray(parsed.catalog?.hiddenCategories) ? parsed.catalog.hiddenCategories : [],
                    hiddenSkus: Array.isArray(parsed.catalog?.hiddenSkus) ? parsed.catalog.hiddenSkus : [],
                    customPrices: parsed.catalog?.customPrices && typeof parsed.catalog.customPrices === 'object' ? parsed.catalog.customPrices : {},
                    customNames: parsed.catalog?.customNames && typeof parsed.catalog.customNames === 'object' ? parsed.catalog.customNames : {}
                }
            };
            return storeState;
        }
    } catch (_) {}
    storeState = base;
    return storeState;
}

function saveStore() {
    const st = loadStore();
    try {
        // Batasi riwayat lokal agar file tetap ringan
        if (st.orders.length > 500) st.orders = st.orders.slice(-500);
        if (st.deposits.length > 300) st.deposits = st.deposits.slice(-300);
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

function getApiConfig() {
    const g = global.digiflazz || {};
    const st = getSettings();
    const mode = st.mode === 'production' ? 'production' : 'development';
    const username = String(g.username || '').trim();
    const apiKey = mode === 'production'
        ? String(g.prodKey || '').trim()
        : String(g.devKey || '').trim();
    return {
        username,
        apiKey,
        mode,
        isDev: mode !== 'production',
        hasDevKey: Boolean(String(g.devKey || '').trim()),
        hasProdKey: Boolean(String(g.prodKey || '').trim())
    };
}

function getCatalogConfig() {
    const st = loadStore();
    if (!st.catalog) {
        st.catalog = { hiddenCategories: [], hiddenSkus: [], customPrices: {}, customNames: {} };
    }
    return st.catalog;
}

function setCategoryVisibility(catName, visible) {
    const clean = String(catName || '').trim().toLowerCase();
    if (!clean) return getCatalogConfig();
    const cat = getCatalogConfig();
    const set = new Set(cat.hiddenCategories.map((x) => String(x).toLowerCase()));
    if (visible) set.delete(clean);
    else set.add(clean);
    cat.hiddenCategories = [...set];
    saveStore();
    return cat;
}

function setSkuVisibility(sku, visible) {
    const clean = String(sku || '').trim().toLowerCase();
    if (!clean) return getCatalogConfig();
    const cat = getCatalogConfig();
    const set = new Set(cat.hiddenSkus.map((x) => String(x).toLowerCase()));
    if (visible) set.delete(clean);
    else set.add(clean);
    cat.hiddenSkus = [...set];
    saveStore();
    return cat;
}

function setCustomProduct(sku, sellPrice, customName = '') {
    const clean = String(sku || '').trim().toLowerCase();
    if (!clean) throw new Error('SKU tidak valid.');
    const cat = getCatalogConfig();
    // Pastikan SKU tidak disembunyikan
    cat.hiddenSkus = cat.hiddenSkus.filter((x) => String(x).toLowerCase() !== clean);
    if (Number.isFinite(Number(sellPrice)) && Number(sellPrice) > 0) {
        cat.customPrices[clean] = Math.round(Number(sellPrice));
    }
    if (String(customName || '').trim()) {
        cat.customNames[clean] = String(customName).trim();
    }
    saveStore();
    return cat;
}

function resetCatalogConfig() {
    const st = loadStore();
    st.catalog = { hiddenCategories: [], hiddenSkus: [], customPrices: {}, customNames: {} };
    saveStore();
    return st.catalog;
}

function applyCatalogRules(items) {
    const cat = getCatalogConfig();
    const hiddenCats = new Set(cat.hiddenCategories.map((x) => String(x).toLowerCase()));
    const hiddenSkus = new Set(cat.hiddenSkus.map((x) => String(x).toLowerCase()));
    return (Array.isArray(items) ? items : [])
        .filter((p) => {
            if (!p || !p.sku) return false;
            if (hiddenCats.has(String(p.category || '').toLowerCase())) return false;
            if (hiddenSkus.has(String(p.sku || '').toLowerCase())) return false;
            return true;
        })
        .map((p) => {
            const skuKey = String(p.sku).toLowerCase();
            const customName = cat.customNames[skuKey];
            return customName ? { ...p, name: customName } : p;
        });
}

function calculateSellPrice(modalPrice, sku = '') {
    const skuKey = String(sku || '').trim().toLowerCase();
    if (skuKey) {
        const custom = getCatalogConfig().customPrices[skuKey];
        if (Number.isFinite(Number(custom)) && Number(custom) > 0) {
            return Math.round(Number(custom));
        }
    }
    const modal = Math.max(0, Number(modalPrice) || 0);
    const st = getSettings();
    const val = Math.max(0, Number(st.profitValue) || 0);
    if (st.profitType === 'percent') {
        const fee = Math.ceil((modal * val) / 100);
        return modal + fee;
    }
    return modal + Math.round(val);
}

// ==================== USER WALLET BALANCE ====================
function getUserBalance(jid) {
    const key = normalizeUserKey(jid);
    if (!key) return 0;
    const st = loadStore();
    return Math.max(0, Number(st.userBalances[key] || 0));
}

function addUserBalance(jid, amount) {
    const key = normalizeUserKey(jid);
    if (!key) throw new Error('Target user tidak valid.');
    const n = Math.round(Number(amount) || 0);
    if (n <= 0) throw new Error('Nominal harus lebih dari 0.');
    const st = loadStore();
    st.userBalances[key] = Math.max(0, Number(st.userBalances[key] || 0)) + n;
    saveStore();
    return st.userBalances[key];
}

function deductUserBalance(jid, amount) {
    const key = normalizeUserKey(jid);
    if (!key) throw new Error('Target user tidak valid.');
    const n = Math.round(Number(amount) || 0);
    if (n <= 0) throw new Error('Nominal harus lebih dari 0.');
    const st = loadStore();
    const cur = Math.max(0, Number(st.userBalances[key] || 0));
    if (cur < n) throw new Error(`Saldo tidak cukup (Saldo: ${formatRupiah(cur)}, Butuh: ${formatRupiah(n)}).`);
    st.userBalances[key] = cur - n;
    saveStore();
    return st.userBalances[key];
}

// ==================== ORDERS & DEPOSITS ====================
function generateRefId(prefix = 'DG') {
    const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
    return `${prefix}${Date.now().toString(36).toUpperCase()}${rand}`;
}

function createOrderRecord(order) {
    const st = loadStore();
    const rec = {
        refId: order.refId || generateRefId('DG'),
        sku: order.sku || '',
        productName: order.productName || order.sku || '',
        brand: order.brand || '',
        category: order.category || '',
        customerNo: String(order.customerNo || ''),
        modalPrice: Number(order.modalPrice) || 0,
        sellPrice: Number(order.sellPrice) || 0,
        profit: Math.max(0, (Number(order.sellPrice) || 0) - (Number(order.modalPrice) || 0)),
        paymentMethod: order.paymentMethod || 'saldo',
        status: order.status || 'PENDING_PAY',
        sn: order.sn || '',
        message: order.message || '',
        rc: order.rc || '',
        testing: Boolean(order.testing),
        buyerJid: normalizeUserKey(order.buyerJid),
        buyerName: order.buyerName || 'User',
        chatJid: order.chatJid || '',
        createdAt: Date.now(),
        updatedAt: Date.now()
    };
    st.orders.push(rec);
    saveStore();
    return rec;
}

function getOrderByRef(refId) {
    const clean = String(refId || '').trim().toUpperCase();
    if (!clean) return null;
    const st = loadStore();
    return st.orders.find((o) => String(o.refId || '').toUpperCase() === clean) || null;
}

function updateOrderRecord(refId, patch = {}) {
    const rec = getOrderByRef(refId);
    if (!rec) return null;
    Object.assign(rec, patch, { updatedAt: Date.now() });
    saveStore();
    return rec;
}

function listOrders({ buyerJid = '', status = '', limit = 15 } = {}) {
    const st = loadStore();
    let list = [...st.orders].reverse();
    if (buyerJid) {
        const key = normalizeUserKey(buyerJid);
        list = list.filter((o) => o.buyerJid === key);
    }
    if (status) {
        const s = String(status).toUpperCase();
        list = list.filter((o) => String(o.status || '').toUpperCase() === s);
    }
    return list.slice(0, limit);
}

function createDepositRecord({ userJid, userName, chatJid, amount }) {
    const st = loadStore();
    const rec = {
        depId: generateRefId('DEP'),
        userJid: normalizeUserKey(userJid),
        userName: userName || 'User',
        chatJid: chatJid || '',
        amount: Math.round(Number(amount) || 0),
        status: 'PENDING',
        createdAt: Date.now(),
        updatedAt: Date.now()
    };
    st.deposits.push(rec);
    saveStore();
    return rec;
}

function getDepositById(depId) {
    const clean = String(depId || '').trim().toUpperCase();
    if (!clean) return null;
    return loadStore().deposits.find((d) => String(d.depId || '').toUpperCase() === clean) || null;
}

function updateDepositRecord(depId, patch = {}) {
    const rec = getDepositById(depId);
    if (!rec) return null;
    Object.assign(rec, patch, { updatedAt: Date.now() });
    saveStore();
    return rec;
}

function getSalesSummary() {
    const st = loadStore();
    let totalOrders = st.orders.length;
    let successCount = 0;
    let pendingCount = 0;
    let failedCount = 0;
    let totalOmzet = 0;
    let totalModal = 0;
    let totalProfit = 0;

    for (const o of st.orders) {
        if (o.status === 'SUCCESS') {
            successCount++;
            totalOmzet += Number(o.sellPrice) || 0;
            totalModal += Number(o.modalPrice) || 0;
            totalProfit += Number(o.profit) || 0;
        } else if (o.status === 'FAILED' || o.status === 'REJECTED') {
            failedCount++;
        } else {
            pendingCount++;
        }
    }

    const pendingAcc = st.orders.filter((o) => o.status === 'WAITING_ACC' || o.status === 'PENDING_PAY').length;
    const pendingDep = st.deposits.filter((d) => d.status === 'PENDING').length;

    return {
        totalOrders,
        successCount,
        pendingCount,
        failedCount,
        pendingAcc,
        pendingDep,
        totalOmzet,
        totalModal,
        totalProfit,
        totalWalletUsers: Object.keys(st.userBalances || {}).length
    };
}

// ==================== DIGIFLAZZ V1 HTTP API ====================
async function postDigiflazz(endpoint, payload, timeout = 30000) {
    const res = await axios.post(`${API_BASE}/${endpoint}`, payload, {
        headers: { 'Content-Type': 'application/json' },
        timeout,
        validateStatus: () => true
    });
    const data = res.data;
    if (!data || typeof data !== 'object') {
        throw new Error(`Digiflazz mengembalikan respon tidak valid (HTTP ${res.status}).`);
    }
    return { status: res.status, data };
}

async function checkBalance() {
    const cfg = getApiConfig();
    if (!cfg.username || !cfg.apiKey) {
        throw new Error(`Username atau ${cfg.isDev ? 'Development' : 'Production'} Key Digiflazz belum diisi di settings.js!`);
    }
    const callCekSaldo = async (key) => {
        const sign = md5(cfg.username + key + 'depo');
        return postDigiflazz('cek-saldo', {
            cmd: 'deposit',
            username: cfg.username,
            sign
        });
    };
    let res = await callCekSaldo(cfg.apiKey);
    // Beberapa akun Digiflazz mewajibkan devKey untuk endpoint cek-saldo saat Production baru diaktifkan
    if ((res.status !== 200 || res.data?.data?.rc === '41') && !cfg.isDev && global.digiflazz?.devKey) {
        const fallbackRes = await callCekSaldo(String(global.digiflazz.devKey).trim());
        if (fallbackRes.status === 200 && !fallbackRes.data?.data?.rc) {
            res = fallbackRes;
        }
    }
    if (res.status !== 200 || res.data?.data?.rc) {
        throw new Error(res.data?.data?.message || res.data?.message || `Gagal cek saldo (HTTP ${res.status})`);
    }
    const deposit = Number(res.data?.data?.deposit || 0);
    return { deposit, depositText: formatRupiah(deposit), mode: cfg.mode, username: cfg.username };
}

async function getPriceList({ cmd = 'prepaid', force = false } = {}) {
    const kind = cmd === 'pasca' ? 'pasca' : 'prepaid';
    const tsKey = `${kind}Ts`;
    const now = Date.now();

    if (!force && Array.isArray(priceCache[kind]) && priceCache[kind].length > 0 && (now - priceCache[tsKey]) < CACHE_TTL_MS) {
        return priceCache[kind];
    }

    // Coba disk cache bila memory kosong & tidak force
    if (!force && !priceCache[kind] && fs.existsSync(CACHE_PATH)) {
        try {
            const disk = JSON.parse(fs.readFileSync(CACHE_PATH, 'utf8'));
            if (Array.isArray(disk?.[kind]) && disk[kind].length > 0 && (now - (disk[tsKey] || 0)) < CACHE_TTL_MS) {
                priceCache[kind] = disk[kind];
                priceCache[tsKey] = disk[tsKey];
                return priceCache[kind];
            }
        } catch (_) {}
    }

    const cfg = getApiConfig();
    const g = global.digiflazz || {};
    if (!cfg.username || (!cfg.apiKey && !g.prodKey && !g.devKey)) {
        throw new Error('Kredensial Digiflazz belum diatur di settings.js.');
    }

    // Catatan resmi Digiflazz: endpoint price-list memakai Production Key (walau akun masih di Development Mode),
    // dengan fallback otomatis ke apiKey aktif bila prodKey belum diisi.
    const candidateKeys = [...new Set([
        String(g.prodKey || '').trim(),
        String(cfg.apiKey || '').trim(),
        String(g.devKey || '').trim()
    ].filter(Boolean))];

    let lastStatus = 0;
    let lastData = null;
    for (const keyToTry of candidateKeys) {
        const sign = md5(cfg.username + keyToTry + 'pricelist');
        const { status, data } = await postDigiflazz('price-list', {
            cmd: kind,
            username: cfg.username,
            sign
        }, 45000);
        lastStatus = status;
        lastData = data;
        if (status === 200 && Array.isArray(data?.data)) {
            break;
        }
        // Hanya lanjut coba key lain bila error signature (rc=41); jika limitasi pricelist (rc=83) atau error lain, hentikan loop!
        const rc = String(data?.data?.rc || '');
        if (rc && rc !== '41') {
            break;
        }
    }

    const status = lastStatus;
    const data = lastData || {};

    if (status !== 200 || !Array.isArray(data.data)) {
        const msg = data.data?.message || data.message || `Gagal mengambil price-list (HTTP ${status})`;
        // Jika kena limitasi price-list Digiflazz (rc=83), otomatis pakai cache memori atau disk agar toko tetap jalan!
        if (Array.isArray(priceCache[kind]) && priceCache[kind].length > 0) {
            return priceCache[kind];
        }
        if (fs.existsSync(CACHE_PATH)) {
            try {
                const disk = JSON.parse(fs.readFileSync(CACHE_PATH, 'utf8'));
                if (Array.isArray(disk?.[kind]) && disk[kind].length > 0) {
                    priceCache[kind] = disk[kind];
                    return priceCache[kind];
                }
            } catch (_) {}
        }
        throw new Error(msg);
    }

    const activeItems = data.data
        .filter((p) => p && p.buyer_sku_code && p.buyer_product_status !== false && p.seller_product_status !== false)
        .map((p) => ({
            sku: String(p.buyer_sku_code).trim(),
            name: String(p.product_name || p.buyer_sku_code).trim(),
            category: String(p.category || 'Lainnya').trim(),
            brand: String(p.brand || 'Umum').trim(),
            type: String(p.type || 'Umum').trim(),
            price: Number(p.price) || 0,
            desc: String(p.desc || '').trim(),
            unlimitedStock: Boolean(p.unlimited_stock),
            stock: Number(p.stock || 0),
            startCutOff: String(p.start_cut_off || ''),
            endCutOff: String(p.end_cut_off || '')
        }))
        .sort((a, b) => a.price - b.price);

    priceCache[kind] = activeItems;
    priceCache[tsKey] = now;
    try {
        fs.mkdirSync(path.dirname(CACHE_PATH), { recursive: true });
        fs.writeFileSync(CACHE_PATH, JSON.stringify(priceCache), 'utf8');
    } catch (_) {}

    return activeItems;
}

async function getCategories(force = false) {
    const items = applyCatalogRules(await getPriceList({ cmd: 'prepaid', force }));
    const map = new Map();
    for (const p of items) {
        const key = p.category || 'Lainnya';
        if (!map.has(key)) map.set(key, { name: key, count: 0, brands: new Set() });
        const row = map.get(key);
        row.count++;
        row.brands.add(p.brand);
    }
    return [...map.values()]
        .map((x) => ({ name: x.name, count: x.count, brandCount: x.brands.size }))
        .sort((a, b) => b.count - a.count);
}

async function getBrandsByCategory(categoryName) {
    const items = applyCatalogRules(await getPriceList({ cmd: 'prepaid' }));
    const target = String(categoryName || '').trim().toLowerCase();
    const map = new Map();
    for (const p of items) {
        if (p.category.toLowerCase() !== target) continue;
        if (!map.has(p.brand)) map.set(p.brand, { name: p.brand, count: 0, minPrice: p.price });
        const row = map.get(p.brand);
        row.count++;
        if (p.price < row.minPrice) row.minPrice = p.price;
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}

async function getProductsByBrand(categoryName, brandName) {
    const items = applyCatalogRules(await getPriceList({ cmd: 'prepaid' }));
    const c = String(categoryName || '').trim().toLowerCase();
    const b = String(brandName || '').trim().toLowerCase();
    return items
        .filter((p) => (!c || p.category.toLowerCase() === c) && p.brand.toLowerCase() === b)
        .sort((a, b2) => a.price - b2.price);
}

async function findProductBySku(sku) {
    const clean = String(sku || '').trim().toLowerCase();
    if (!clean) return null;
    const items = applyCatalogRules(await getPriceList({ cmd: 'prepaid' }));
    return items.find((p) => p.sku.toLowerCase() === clean) || null;
}

async function searchProducts(query, limit = 20) {
    const tokens = String(query || '').toLowerCase().trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) return [];
    const items = applyCatalogRules(await getPriceList({ cmd: 'prepaid' }));
    return items
        .filter((p) => {
            const hay = `${p.sku} ${p.name} ${p.brand} ${p.category}`.toLowerCase();
            return tokens.every((t) => hay.includes(t));
        })
        .slice(0, limit);
}

/**
 * Eksekusi transaksi ke Digiflazz (otomatis testing: true saat mode === 'development'!).
 * Dipakai juga untuk cek status transaksi dengan mengirim ulang refId, sku, dan customerNo yang sama!
 */
async function executeTransaction({ sku, customerNo, refId }) {
    const cfg = getApiConfig();
    if (!cfg.username || !cfg.apiKey) {
        throw new Error('Kredensial Digiflazz belum lengkap di settings.js.');
    }
    const cleanRef = String(refId || generateRefId('DG')).trim();
    const sign = md5(cfg.username + cfg.apiKey + cleanRef);
    const body = {
        username: cfg.username,
        buyer_sku_code: String(sku).trim(),
        customer_no: String(customerNo).trim(),
        ref_id: cleanRef,
        sign,
        ...(cfg.isDev ? { testing: true } : {})
    };

    const { status, data } = await postDigiflazz('transaction', body, 45000);
    const d = data.data || {};
    const rawStatus = String(d.status || '').toLowerCase();

    let normStatus = 'PROCESSING';
    if (rawStatus === 'sukses' || d.rc === '00') normStatus = 'SUCCESS';
    else if (rawStatus === 'gagal' || (d.rc && d.rc !== '03' && d.rc !== '00' && rawStatus !== 'pending')) normStatus = 'FAILED';

    return {
        httpStatus: status,
        refId: d.ref_id || cleanRef,
        sku: d.buyer_sku_code || sku,
        customerNo: d.customer_no || customerNo,
        status: normStatus,
        rawStatus: d.status || (normStatus === 'SUCCESS' ? 'Sukses' : normStatus === 'FAILED' ? 'Gagal' : 'Pending'),
        rc: String(d.rc || ''),
        sn: String(d.sn || ''),
        message: String(d.message || data.message || ''),
        price: Number(d.price || 0),
        buyerLastSaldo: Number(d.buyer_last_saldo || 0),
        testing: cfg.isDev
    };
}

async function checkPlnSubscriber(customerNo) {
    const cfg = getApiConfig();
    if (!cfg.username || !cfg.apiKey) throw new Error('Kredensial Digiflazz belum diisi.');
    const cleanNo = String(customerNo || '').trim();
    const sign = md5(cfg.username + cfg.apiKey + cleanNo);
    const { data } = await postDigiflazz('transaction', {
        commands: 'pln-subscribe',
        username: cfg.username,
        customer_no: cleanNo,
        sign
    }, 20000);
    const d = data.data || data;
    if (!d || (!d.name && !d.customer_name && !d.subscriber_id)) {
        throw new Error(d?.message || 'Nomor meter/ID pelanggan PLN tidak ditemukan.');
    }
    return {
        customerNo: d.customer_no || cleanNo,
        meterNo: d.meter_no || cleanNo,
        subscriberId: d.subscriber_id || '-',
        name: d.name || d.customer_name || '-',
        segmentPower: d.segment_power || '-'
    };
}

const ACTIVE_TX_POLLERS = new Map();

/**
 * Polling otomatis ke Digiflazz untuk transaksi yang masih berstatus PROCESSING (Pending / rc 03).
 * Digiflazz mengembalikan status terbaru jika dipanggil ulang dengan ref_id + sku + customer_no yang sama.
 */
function startTransactionAutoPoller({ refId, sku, customerNo, onFinal, intervalMs = 6000, maxAttempts = 20 }) {
    const cleanRef = String(refId || '').trim();
    if (!cleanRef || ACTIVE_TX_POLLERS.has(cleanRef)) return false;

    const state = { stopped: false, attempts: 0, timer: null };
    ACTIVE_TX_POLLERS.set(cleanRef, state);

    const poll = async () => {
        if (state.stopped) return;
        state.attempts++;
        try {
            const res = await executeTransaction({ sku, customerNo, refId: cleanRef });
            if (state.stopped) return;
            if (res.status === 'SUCCESS' || res.status === 'FAILED') {
                state.stopped = true;
                ACTIVE_TX_POLLERS.delete(cleanRef);
                if (typeof onFinal === 'function') {
                    await onFinal(res);
                }
                return;
            }
        } catch (_) {}

        if (state.attempts >= maxAttempts) {
            state.stopped = true;
            ACTIVE_TX_POLLERS.delete(cleanRef);
            return;
        }
        state.timer = setTimeout(poll, intervalMs);
        if (typeof state.timer.unref === 'function') state.timer.unref();
    };

    state.timer = setTimeout(poll, intervalMs);
    if (typeof state.timer.unref === 'function') state.timer.unref();
    return true;
}

function stopTransactionAutoPoller(refId) {
    const st = ACTIVE_TX_POLLERS.get(refId);
    if (!st) return false;
    st.stopped = true;
    if (st.timer) clearTimeout(st.timer);
    ACTIVE_TX_POLLERS.delete(refId);
    return true;
}

async function requestDigiflazzDeposit({ amount, bank, ownerName }) {
    const cfg = getApiConfig();
    if (!cfg.username || !cfg.apiKey) throw new Error('Kredensial Digiflazz belum diisi.');
    const cleanBank = String(bank || 'BCA').toUpperCase().trim();
    if (!['BCA', 'MANDIRI', 'BRI', 'BNI'].includes(cleanBank)) {
        throw new Error('Bank harus salah satu dari: BCA, MANDIRI, BRI, BNI.');
    }
    const cleanAmount = Math.round(Number(amount) || 0);
    if (cleanAmount < 200000) {
        throw new Error('Minimal deposit Digiflazz umumnya Rp 200.000.');
    }
    const sign = md5(cfg.username + cfg.apiKey + 'deposit');
    const { status, data } = await postDigiflazz('deposit', {
        username: cfg.username,
        amount: cleanAmount,
        Bank: cleanBank,
        owner_name: String(ownerName || global.namaOwner || 'Owner').trim(),
        sign
    }, 25000);
    const d = data.data || {};
    if (status !== 200 || (d.rc && d.rc !== '00')) {
        throw new Error(d.message || data.message || `Gagal membuat tiket deposit (HTTP ${status})`);
    }
    return {
        amount: Number(d.amount || cleanAmount),
        notes: d.notes || '-',
        bank: cleanBank,
        rc: d.rc || '00'
    };
}

// ==================== BANNER & BUTTON/TEXT CARD SENDER ====================
async function resolveDigiflazzBanner(Dinz, botCtx) {
    const dirs = [];
    if (botCtx?.getAudioMenuDir) {
        try { dirs.push(botCtx.getAudioMenuDir(Dinz)); } catch (_) {}
    }
    dirs.push(path.join(process.cwd(), 'assets', 'media'));
    dirs.push(path.join(process.cwd(), 'assets'));

    for (const dir of [...new Set(dirs)]) {
        for (const fname of ['digiflazz.jpg', 'digiflazz.png', 'ppob.jpg', 'ppob.jpeg', 'ppob.png']) {
            const fp = path.join(dir, fname);
            if (fs.existsSync(fp)) {
                try {
                    const buf = fs.readFileSync(fp);
                    if (buf && buf.length > 0) return { buffer: buf, url: '' };
                } catch (_) {}
            }
        }
    }

    const identity = botCtx?.getBotIdentity ? botCtx.getBotIdentity(Dinz) : {};
    const url = identity?.image?.menu || global.image?.menu || 'https://image2url.com/r2/default/images/1773625179709-bccac35a-f5a7-4722-88a3-d2fe955d8526.jpg';
    let buf = null;
    try {
        if (typeof menuRenderer.resolveMenuImageBuffer === 'function') {
            buf = await menuRenderer.resolveMenuImageBuffer(Dinz, botCtx, url);
        }
    } catch (_) {}
    return { buffer: buf, url };
}

async function sendDigiflazzCard({ Dinz, m, botCtx, text, footer, buttons = [] }) {
    const st = getSettings();
    const cfg = getApiConfig();
    const banner = await resolveDigiflazzBanner(Dinz, botCtx);
    const identity = botCtx?.getBotIdentity ? botCtx.getBotIdentity(Dinz) : {};
    const envBadge = cfg.isDev ? 'DEV MODE' : 'PRODUCTION';
    const cardFooter = footer || `© ${toSmallCaps(identity.botname || global.botname || 'HuTao - MD')} • Digiflazz (${envBadge})`;

    if (st.buttonMode && Array.isArray(buttons) && buttons.length > 0 && typeof menuRenderer.sendInteractiveCard === 'function') {
        try {
            await menuRenderer.sendInteractiveCard({
                Dinz,
                m,
                text,
                footer: cardFooter,
                buttons,
                imageBuffer: banner.buffer,
                imageUrl: banner.url
            });
            return true;
        } catch (err) {
            console.warn('[Digiflazz] Interactive card fallback ke gambar/teks:', err?.message || err);
        }
    }

    const fullCaption = `${text}\n\n_${cardFooter}_`;
    if (banner.buffer) {
        const sent = await Dinz.sendMessage(m.chat, { image: banner.buffer, caption: fullCaption }, { quoted: m }).catch(() => null);
        if (sent) return true;
    } else if (banner.url) {
        const sent = await Dinz.sendMessage(m.chat, { image: { url: banner.url }, caption: fullCaption }, { quoted: m }).catch(() => null);
        if (sent) return true;
    }
    await Dinz.sendMessage(m.chat, { text: fullCaption }, { quoted: m });
    return true;
}

module.exports = {
    API_BASE,
    formatRupiah,
    parseRupiah,
    normalizeUserKey,
    getSettings,
    updateSettings,
    getApiConfig,
    getCatalogConfig,
    setCategoryVisibility,
    setSkuVisibility,
    setCustomProduct,
    resetCatalogConfig,
    applyCatalogRules,
    calculateSellPrice,
    getUserBalance,
    addUserBalance,
    deductUserBalance,
    generateRefId,
    createOrderRecord,
    getOrderByRef,
    updateOrderRecord,
    listOrders,
    createDepositRecord,
    getDepositById,
    updateDepositRecord,
    getSalesSummary,
    checkBalance,
    getPriceList,
    getCategories,
    getBrandsByCategory,
    getProductsByBrand,
    findProductBySku,
    searchProducts,
    executeTransaction,
    startTransactionAutoPoller,
    stopTransactionAutoPoller,
    checkPlnSubscriber,
    requestDigiflazzDeposit,
    sendDigiflazzCard
};
