/**
 * Realtime Auto-QRIS Payment Gateway Service (Zero Placeholder)
 * Provider utama: Meldapay (https://meldapay.com)
 * Fallback opsional: OrderKuota/OkeConnect, Pakasir, Atlantic H2H, atau Manual ACC Owner.
 */

const fs = require('fs');
const path = require('path');
const axios = require('axios');
const qrisStore = require('./qris-store');

const CONFIG_PATH = path.join(process.cwd(), 'data', 'qris-autopay.json');
const MELDAPAY_BASE = 'https://meldapay.com';
const ACTIVE_MONITORS = new Map();
const USED_MUTATION_IDS = new Set();

function readPersistedConfig() {
    try {
        if (fs.existsSync(CONFIG_PATH)) {
            const parsed = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
            if (parsed && typeof parsed === 'object') return parsed;
        }
    } catch (_) {}
    return {};
}

function savePersistedConfig(cfg) {
    try {
        fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
        fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), 'utf8');
    } catch (_) {}
}

function getAutoPayConfig() {
    const g = global.qrisAutoPay || {};
    const p = readPersistedConfig();
    const mpG = g.meldapay || {};
    const mpP = p.meldapay || {};
    const orkutG = g.orkut || {};
    const orkutP = p.orkut || {};
    const pakasirG = g.pakasir || {};
    const pakasirP = p.pakasir || {};
    const atlanticG = g.atlantic || {};
    const atlanticP = p.atlantic || {};

    return {
        provider: String(p.provider || g.provider || 'auto').toLowerCase().trim(),
        pollIntervalMs: Math.max(4000, Number(p.pollIntervalMs || g.pollIntervalMs || 5000)),
        expireMinutes: Math.max(3, Math.min(30, Number(p.expireMinutes || g.expireMinutes || 10))),
        meldapay: {
            apiKey: String(mpP.apiKey || mpG.apiKey || '').trim(),
            webhookSecret: String(mpP.webhookSecret || mpG.webhookSecret || '').trim()
        },
        orkut: {
            merchantId: String(orkutP.merchantId || orkutG.merchantId || '').trim(),
            apiKey: String(orkutP.apiKey || orkutG.apiKey || '').trim(),
            qrisStatic: String(orkutP.qrisStatic || orkutG.qrisStatic || '').trim()
        },
        pakasir: {
            slug: String(pakasirP.slug || pakasirG.slug || '').trim(),
            apiKey: String(pakasirP.apiKey || pakasirG.apiKey || '').trim()
        },
        atlantic: {
            apiKey: String(atlanticP.apiKey || atlanticG.apiKey || '').trim()
        }
    };
}

function updateAutoPayConfig(patch = {}) {
    const cur = readPersistedConfig();
    const next = {
        ...cur,
        ...(patch.provider !== undefined ? { provider: String(patch.provider).toLowerCase().trim() } : {}),
        ...(patch.pollIntervalMs !== undefined ? { pollIntervalMs: Number(patch.pollIntervalMs) } : {}),
        ...(patch.expireMinutes !== undefined ? { expireMinutes: Number(patch.expireMinutes) } : {}),
        meldapay: { ...(cur.meldapay || {}), ...(patch.meldapay || {}) },
        orkut: { ...(cur.orkut || {}), ...(patch.orkut || {}) },
        pakasir: { ...(cur.pakasir || {}), ...(patch.pakasir || {}) },
        atlantic: { ...(cur.atlantic || {}), ...(patch.atlantic || {}) }
    };
    savePersistedConfig(next);
    return getAutoPayConfig();
}

function resolveOrkutStaticPayload(cfg, Dinz = null) {
    if (cfg.orkut.qrisStatic) return cfg.orkut.qrisStatic;
    const saved = typeof qrisStore.getQrisConfig === 'function' ? qrisStore.getQrisConfig(Dinz) : null;
    return String(saved?.payload || '').trim();
}

async function renderQrisImage(qrString, { amount, feeAmount = 0, total, merchantName = '', merchantCity = 'INDONESIA', note = '' }) {
    const rawQr = await qrisStore.fetchQrImageBuffer(axios, qrString);
    try {
        const card = await qrisStore.renderDynamicQrisCard({
            qrBuffer: rawQr,
            merchantName: merchantName || global.botname || 'QRIS Auto',
            merchantCity: merchantCity || 'INDONESIA',
            amount,
            feeAmount,
            total: total || (amount + feeAmount),
            note,
            botname: global.botname || 'HuTao - MD'
        });
        if (card && Buffer.isBuffer(card)) return card;
    } catch (_) {}
    return rawQr;
}

function getActiveProvider() {
    const cfg = getAutoPayConfig();
    const pref = cfg.provider;
    if (pref === 'manual' || pref === 'off' || pref === 'none') return 'manual';

    const hasMeldapay = Boolean(cfg.meldapay.apiKey);
    const hasOrkut = Boolean(cfg.orkut.merchantId && cfg.orkut.apiKey && resolveOrkutStaticPayload(cfg));
    const hasPakasir = Boolean(cfg.pakasir.slug && cfg.pakasir.apiKey);
    const hasAtlantic = Boolean(cfg.atlantic.apiKey);

    if (pref === 'meldapay') return hasMeldapay ? 'meldapay' : 'manual';
    if (pref === 'orkut') return hasOrkut ? 'orkut' : 'manual';
    if (pref === 'pakasir') return hasPakasir ? 'pakasir' : 'manual';
    if (pref === 'atlantic') return hasAtlantic ? 'atlantic' : 'manual';

    if (hasMeldapay) return 'meldapay';
    if (hasPakasir) return 'pakasir';
    if (hasAtlantic) return 'atlantic';
    if (hasOrkut) return 'orkut';
    return 'manual';
}

function getProviderDisplayName(provider) {
    if (provider === 'meldapay') return 'Meldapay QRIS (Otomatis Realtime)';
    if (provider === 'orkut') return 'OrderKuota / OkeConnect (Auto Mutasi)';
    if (provider === 'pakasir') return 'Pakasir QRIS (Auto Gateway)';
    if (provider === 'atlantic') return 'Atlantic H2H QRIS (Auto Gateway)';
    return 'Manual Owner ACC (Fallback)';
}

function parseWibTimestamp(str, fallbackMs) {
    if (!str) return fallbackMs;
    const s = String(str).trim();
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
    if (m) {
        const ms = Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}+07:00`);
        if (Number.isFinite(ms)) return ms;
    }
    const parsed = Date.parse(s);
    return Number.isFinite(parsed) ? parsed : fallbackMs;
}

function allocateUniqueAmount(baseAmount) {
    const base = Math.max(100, Math.round(Number(baseAmount) || 0));
    const activeAmounts = new Set();
    for (const mon of ACTIVE_MONITORS.values()) {
        if (mon?.invoice?.payAmount) activeAmounts.add(Number(mon.invoice.payAmount));
    }
    for (let attempt = 0; attempt < 250; attempt++) {
        const code = 1 + Math.floor(Math.random() * 299);
        const candidate = base + code;
        if (!activeAmounts.has(candidate)) {
            return { payAmount: candidate, uniqueCode: code };
        }
    }
    return { payAmount: base + 1, uniqueCode: 1 };
}

// ==================== MELDAPAY DEDICATED API HELPERS ====================
async function meldapayGetBalance() {
    const cfg = getAutoPayConfig();
    if (!cfg.meldapay.apiKey) throw new Error('API Key Meldapay belum diisi. Set lewat .dgpg meldapay <API_KEY>.');
    const { data } = await axios.get(`${MELDAPAY_BASE}/api/balance`, {
        params: { apikey: cfg.meldapay.apiKey },
        timeout: 15000
    });
    if (data?.error || data?.success === false) {
        throw new Error(data.message || data.error || 'Gagal cek saldo Meldapay.');
    }
    return {
        username: data.username || '-',
        email: data.email || '-',
        balance: Number(data.balance || 0),
        pendingBalance: Number(data.pending_balance || 0),
        totalBalance: Number(data.total_balance || data.balance || 0)
    };
}

async function meldapayGetWithdrawMethods() {
    const cfg = getAutoPayConfig();
    if (!cfg.meldapay.apiKey) throw new Error('API Key Meldapay belum diisi.');
    const { data } = await axios.get(`${MELDAPAY_BASE}/api/withdraw/methods`, {
        params: { apikey: cfg.meldapay.apiKey },
        timeout: 15000
    });
    const list = Array.isArray(data?.instant_methods)
        ? data.instant_methods
        : (Array.isArray(data?.methods) ? data.methods : []);
    return list;
}

async function meldapayWithdraw({ amount, method, accountNumber, pin }) {
    const cfg = getAutoPayConfig();
    if (!cfg.meldapay.apiKey) throw new Error('API Key Meldapay belum diisi.');
    const { data } = await axios.get(`${MELDAPAY_BASE}/api/withdraw`, {
        params: {
            apikey: cfg.meldapay.apiKey,
            amount: Math.round(Number(amount) || 0),
            method: String(method || '').toLowerCase().trim(),
            account_number: String(accountNumber || '').trim(),
            pin: String(pin || '').trim()
        },
        timeout: 20000
    });
    if (!data?.success) {
        throw new Error(data?.message || data?.error || 'Permintaan withdraw Meldapay gagal.');
    }
    return {
        message: data.message || 'Withdraw diproses',
        data: data.data || {}
    };
}

async function meldapayWithdrawStatus(withdrawId) {
    const cfg = getAutoPayConfig();
    if (!cfg.meldapay.apiKey) throw new Error('API Key Meldapay belum diisi.');
    const { data } = await axios.get(`${MELDAPAY_BASE}/api/withdraw/status`, {
        params: {
            apikey: cfg.meldapay.apiKey,
            id: String(withdrawId || '').trim()
        },
        timeout: 15000
    });
    if (data?.error || data?.success === false) {
        throw new Error(data.message || data.error || 'ID withdraw tidak ditemukan.');
    }
    return data;
}

// ==================== CREATE AUTO-QRIS INVOICE ====================
async function createAutoQrisInvoice({ refId, amount, customerName = 'Customer', description = 'PPOB Order', Dinz = null }) {
    const cfg = getAutoPayConfig();
    const provider = getActiveProvider();
    if (provider === 'manual') return null;

    const baseAmount = Math.max(100, Math.round(Number(amount) || 0));
    const createdAt = Date.now();
    const defaultExp = createdAt + cfg.expireMinutes * 60 * 1000;

    if (provider === 'meldapay') {
        const { data } = await axios.get(`${MELDAPAY_BASE}/api/invoice`, {
            params: {
                apikey: cfg.meldapay.apiKey,
                amount: baseAmount
            },
            timeout: 20000
        });
        if (!data?.success || !data?.invoice_id) {
            throw new Error(data?.message || data?.error || 'Meldapay gagal membuat invoice QRIS.');
        }
        const payAmount = Math.round(Number(data.total || data.amount || baseAmount));
        const fee = Math.round(Number(data.fee || Math.max(0, payAmount - baseAmount)));
        const expMs = parseWibTimestamp(data.expired_at, defaultExp);

        let qrBuffer = null;
        if (data.qris_image && /^https?:\/\//i.test(data.qris_image)) {
            const imgRes = await axios.get(data.qris_image, { responseType: 'arraybuffer', timeout: 15000 });
            qrBuffer = Buffer.from(imgRes.data);
        } else if (data.qris_image && /^data:image\//i.test(data.qris_image)) {
            const b64 = data.qris_image.split(',')[1] || '';
            if (b64) qrBuffer = Buffer.from(b64, 'base64');
        }
        if (!qrBuffer) {
            throw new Error('Meldapay tidak mengembalikan gambar QRIS.');
        }

        return {
            provider: 'meldapay',
            refId,
            gatewayId: String(data.invoice_id),
            baseAmount,
            payAmount,
            fee,
            uniqueCode: 0,
            qrString: '',
            qrBuffer,
            paymentLink: String(data.payment_link || ''),
            merchantName: global.botname || 'Meldapay QRIS',
            createdAt,
            expiresAt: expMs > createdAt ? expMs : defaultExp
        };
    }

    if (provider === 'orkut') {
        const staticPayload = resolveOrkutStaticPayload(cfg, Dinz);
        if (!staticPayload) {
            throw new Error('QRIS Statis OrderKuota belum diisi.');
        }
        const { payAmount, uniqueCode } = allocateUniqueAmount(baseAmount);
        const dyn = qrisStore.convertStaticToDynamicQris(staticPayload, payAmount, { feeType: 'none', feeValue: 0 });
        const qrBuffer = await renderQrisImage(dyn.payload, {
            amount: baseAmount,
            feeAmount: uniqueCode,
            total: payAmount,
            merchantName: dyn.merchantName,
            merchantCity: dyn.merchantCity,
            note: `${refId} (Kode Unik +${uniqueCode})`
        });
        return {
            provider: 'orkut',
            refId,
            gatewayId: refId,
            baseAmount,
            payAmount,
            fee: uniqueCode,
            uniqueCode,
            qrString: dyn.payload,
            qrBuffer,
            paymentLink: '',
            merchantName: dyn.merchantName || global.botname || 'QRIS',
            createdAt,
            expiresAt: defaultExp
        };
    }

    if (provider === 'pakasir') {
        const { data } = await axios.post('https://app.pakasir.com/api/transactioncreate/qris', {
            project: cfg.pakasir.slug,
            order_id: refId,
            amount: baseAmount,
            api_key: cfg.pakasir.apiKey
        }, {
            headers: { 'Content-Type': 'application/json' },
            timeout: 20000
        });
        const pay = data?.payment || data?.data || {};
        const qrString = String(pay.payment_number || pay.qr_string || '').trim();
        if (!qrString) throw new Error(data?.message || 'Pakasir tidak mengembalikan QRIS string.');
        const payAmount = Math.round(Number(pay.total_payment || pay.amount || baseAmount));
        const fee = Math.max(0, payAmount - baseAmount);
        const expMs = parseWibTimestamp(pay.expired_at, defaultExp);
        const qrBuffer = await renderQrisImage(qrString, {
            amount: baseAmount,
            feeAmount: fee,
            total: payAmount,
            merchantName: global.botname || 'QRIS Auto',
            note: `${refId} | ${description}`
        });
        return {
            provider: 'pakasir',
            refId,
            gatewayId: refId,
            baseAmount,
            payAmount,
            fee,
            uniqueCode: 0,
            qrString,
            qrBuffer,
            paymentLink: '',
            merchantName: global.botname || 'QRIS Auto',
            createdAt,
            expiresAt: expMs > createdAt ? expMs : defaultExp
        };
    }

    if (provider === 'atlantic') {
        const body = new URLSearchParams({
            api_key: cfg.atlantic.apiKey,
            reff_id: refId,
            nominal: String(baseAmount),
            type: 'ewallet',
            metode: 'qrisfast'
        });
        const { data } = await axios.post('https://atlantich2h.com/deposit/create', body.toString(), {
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            timeout: 20000
        });
        const d = data?.data || {};
        if (!data?.status || !d?.id) throw new Error(data?.message || 'Atlantic H2H gagal membuat invoice QRIS.');
        const qrString = String(d.qr_string || '').trim();
        const payAmount = Math.round(Number(d.nominal || baseAmount));
        const fee = Math.round(Number(d.fee || Math.max(0, payAmount - baseAmount)));
        let qrBuffer = null;
        if (qrString) {
            qrBuffer = await renderQrisImage(qrString, {
                amount: baseAmount,
                feeAmount: fee,
                total: payAmount,
                merchantName: global.botname || 'QRIS Auto',
                note: `${refId} | ${description}`
            });
        } else if (d.qr_image) {
            const imgRes = await axios.get(d.qr_image, { responseType: 'arraybuffer', timeout: 15000 });
            qrBuffer = Buffer.from(imgRes.data);
        }
        if (!qrBuffer) throw new Error('Atlantic H2H tidak mengembalikan QRIS.');
        const expMs = parseWibTimestamp(d.expired_at, defaultExp);
        return {
            provider: 'atlantic',
            refId,
            gatewayId: String(d.id),
            baseAmount,
            payAmount,
            fee,
            uniqueCode: 0,
            qrString,
            qrBuffer,
            paymentLink: '',
            merchantName: global.botname || 'QRIS Auto',
            createdAt,
            expiresAt: expMs > createdAt ? expMs : defaultExp
        };
    }

    return null;
}

// ==================== CHECK AUTO-QRIS STATUS ====================
async function checkAutoQrisStatus(invoice) {
    if (!invoice || !invoice.provider || invoice.provider === 'manual') {
        return { paid: false, status: 'manual' };
    }
    const cfg = getAutoPayConfig();

    if (invoice.provider === 'meldapay') {
        const { data } = await axios.get(`${MELDAPAY_BASE}/api/invoice/status`, {
            params: {
                apikey: cfg.meldapay.apiKey,
                invoice_id: invoice.gatewayId
            },
            timeout: 15000
        });
        const st = String(data?.status || '').toLowerCase();
        if (st === 'paid' || st === 'success' || st === 'completed') {
            return { paid: true, status: 'paid', paidAt: Date.now(), raw: data };
        }
        if (st === 'expired' || st === 'cancelled' || st === 'canceled' || st === 'failed') {
            return { paid: false, expired: true, status: st, raw: data };
        }
        return { paid: false, status: st || 'pending', raw: data };
    }

    if (invoice.provider === 'orkut') {
        const url = `https://gateway.okeconnect.com/api/mutasi/qris/${encodeURIComponent(cfg.orkut.merchantId)}/${encodeURIComponent(cfg.orkut.apiKey)}`;
        const { data } = await axios.get(url, { timeout: 15000 });
        const list = Array.isArray(data?.data) ? data.data : (Array.isArray(data) ? data : []);
        const targetAmount = Number(invoice.payAmount);
        const minTs = Number(invoice.createdAt || 0) - 90 * 1000;

        for (const item of list) {
            const type = String(item?.type || 'CR').toUpperCase();
            if (type && type !== 'CR' && type !== 'IN' && type !== 'CREDIT') continue;
            const amt = Math.round(Number(String(item?.amount || '0').replace(/[^0-9]/g, '')));
            if (amt !== targetAmount) continue;

            const mutTs = parseWibTimestamp(item?.date || item?.created_at, 0);
            if (mutTs > 0 && mutTs < minTs) continue;

            const mutKey = `${item?.issuer_reff || item?.buyer_reff || ''}|${item?.date || ''}|${amt}`;
            if (USED_MUTATION_IDS.has(mutKey)) continue;

            USED_MUTATION_IDS.add(mutKey);
            if (USED_MUTATION_IDS.size > 500) {
                USED_MUTATION_IDS.delete(USED_MUTATION_IDS.values().next().value);
            }
            return { paid: true, status: 'paid', mutationId: mutKey, paidAt: mutTs || Date.now(), raw: item };
        }
        return { paid: false, status: 'pending' };
    }

    if (invoice.provider === 'pakasir') {
        const { data } = await axios.get('https://app.pakasir.com/api/transactiondetail', {
            params: {
                project: cfg.pakasir.slug,
                amount: invoice.baseAmount,
                order_id: invoice.refId,
                api_key: cfg.pakasir.apiKey
            },
            timeout: 15000
        });
        const tx = data?.transaction || data?.data || {};
        const st = String(tx.status || '').toLowerCase();
        if (st === 'completed' || st === 'paid' || st === 'success') return { paid: true, status: 'paid', paidAt: Date.now(), raw: tx };
        if (st === 'expired' || st === 'cancelled' || st === 'canceled') return { paid: false, expired: true, status: st, raw: tx };
        return { paid: false, status: st || 'pending' };
    }

    if (invoice.provider === 'atlantic') {
        const body = new URLSearchParams({
            api_key: cfg.atlantic.apiKey,
            id: String(invoice.gatewayId || '')
        });
        const { data } = await axios.post('https://atlantich2h.com/deposit/status', body.toString(), {
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            timeout: 15000
        });
        const d = data?.data || {};
        const st = String(d.status || '').toLowerCase();
        if (st === 'success' || st === 'paid') return { paid: true, status: 'paid', paidAt: Date.now(), raw: d };
        if (st === 'expired' || st === 'cancel' || st === 'failed') return { paid: false, expired: true, status: st, raw: d };
        return { paid: false, status: st || 'pending' };
    }

    return { paid: false, status: 'unknown' };
}

function stopPaymentMonitor(refId) {
    const mon = ACTIVE_MONITORS.get(refId);
    if (!mon) return false;
    mon.stopped = true;
    if (mon.timer) clearTimeout(mon.timer);
    ACTIVE_MONITORS.delete(refId);
    return true;
}

function startPaymentMonitor({ invoice, onPaid, onExpired, onError }) {
    if (!invoice || !invoice.refId) return false;
    stopPaymentMonitor(invoice.refId);

    const cfg = getAutoPayConfig();
    const state = {
        invoice,
        stopped: false,
        handled: false,
        timer: null,
        errorCount: 0
    };
    ACTIVE_MONITORS.set(invoice.refId, state);

    const tick = async () => {
        if (state.stopped || state.handled) return;
        if (Date.now() >= invoice.expiresAt) {
            state.handled = true;
            ACTIVE_MONITORS.delete(invoice.refId);
            if (typeof onExpired === 'function') {
                try { await onExpired(invoice); } catch (_) {}
            }
            return;
        }

        try {
            const res = await checkAutoQrisStatus(invoice);
            state.errorCount = 0;
            if (state.stopped || state.handled) return;

            if (res.paid) {
                state.handled = true;
                ACTIVE_MONITORS.delete(invoice.refId);
                if (typeof onPaid === 'function') await onPaid(invoice, res);
                return;
            }
            if (res.expired) {
                state.handled = true;
                ACTIVE_MONITORS.delete(invoice.refId);
                if (typeof onExpired === 'function') await onExpired(invoice);
                return;
            }
        } catch (err) {
            state.errorCount++;
            if (state.errorCount === 5 && typeof onError === 'function') {
                try { await onError(err, invoice); } catch (_) {}
            }
        }

        if (!state.stopped && !state.handled) {
            state.timer = setTimeout(tick, cfg.pollIntervalMs);
            if (typeof state.timer.unref === 'function') state.timer.unref();
        }
    };

    state.timer = setTimeout(tick, cfg.pollIntervalMs);
    if (typeof state.timer.unref === 'function') state.timer.unref();
    return true;
}

function getActiveMonitorsCount() {
    return ACTIVE_MONITORS.size;
}

module.exports = {
    MELDAPAY_BASE,
    getAutoPayConfig,
    updateAutoPayConfig,
    getActiveProvider,
    getProviderDisplayName,
    allocateUniqueAmount,
    meldapayGetBalance,
    meldapayGetWithdrawMethods,
    meldapayWithdraw,
    meldapayWithdrawStatus,
    createAutoQrisInvoice,
    checkAutoQrisStatus,
    startPaymentMonitor,
    stopPaymentMonitor,
    getActiveMonitorsCount
};
