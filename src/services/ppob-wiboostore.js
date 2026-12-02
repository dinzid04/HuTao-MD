const fs = require('fs');
const path = require('path');

const BASE_URL = 'https://wiboostore.com';
const USER_AGENT = 'Mozilla/5.0 (Linux; Android 14; SM-G988N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';
const DEFAULT_COOKIE = 'XSRF-TOKEN=eyJpdiI6InZBVGFab3hldXdUckJ2a1FqWERyTnc9PSIsInZhbHVlIjoib0dEZGlJMXFodFJkUW9sUnYxTHpCSFQxN; remember_web_59ba36addc2b2f9401580f014c7f58ea4e30989d=eyJpdiI6ImhFcmRWVktaMG01cDdDdTJGVkt1U0E9PSIsInZhbHVlIjoiaUk3VXdHUE5ENWFWNWpKYk84emE3ZEpEbk54L3dUK2txeXJOd0ZDb212Q29CWEYxelhjMk1veHRiY0JESCsrRFVWcHdSYmxhVzdNNkgzczVTYWZSVk1zcDRVQ2hlMXN5Y2xoR05RTFZrVnFQVENHK3krODZFRHdDU1cxUUFDMWV5ZEgvYXJhdUcranJsT1k5V1lxbEY0Z1o0N1BiaUxFeStDelZValhuOXFzaTJEcmxCT1FITmFibjJrVGxQRnE3OXlhMGpyd1UrNmRuNVdYd2ZseEJ1R1oxNXpRUmVpNndNanhoZzEwbVl1az0iLCJtYWMiOiIxYjA4OWQ4OGU1MjI3MmE0MzMzYTU4ZDQ5YTRiNDk5MzU3NzYyMDU4MjYzZTNiMzEyZTNiYTgwMjFkOThlYmU0IiwidGFnIjoiIn0%3D';

const COOKIE_FILE = path.join(process.cwd(), 'data', 'wiboostore-session.json');
const CACHE_TTL_MS = 5 * 60 * 1000;

let cookieJar = '';
const memCache = new Map();

function loadCookieJar() {
    if (cookieJar) return cookieJar;
    try {
        const settingsCookie = String(global.wiboostore?.cookie || '').trim();
        if (settingsCookie && settingsCookie.includes('=')) {
            cookieJar = settingsCookie;
            return cookieJar;
        }
    } catch (_) {}
    try {
        if (fs.existsSync(COOKIE_FILE)) {
            const parsed = JSON.parse(fs.readFileSync(COOKIE_FILE, 'utf8'));
            if (parsed?.cookie && typeof parsed.cookie === 'string' && parsed.cookie.trim()) {
                cookieJar = parsed.cookie.trim();
                return cookieJar;
            }
        }
    } catch (_) {}
    cookieJar = DEFAULT_COOKIE;
    return cookieJar;
}

/**
 * Login otomatis ke wiboostore.com menggunakan email & password (dari settings.js atau command .wblogin).
 */
async function loginWithCredentials(email, password) {
    const cleanEmail = String(email || '').trim();
    const cleanPassword = String(password || '').trim();
    if (!cleanEmail || !cleanPassword) {
        throw new Error('Email dan password Wiboostore wajib diisi (bisa atur di settings.js bagian global.wiboostore).');
    }

    // 1. Ambil halaman /login untuk mendapatkan CSRF token + session cookie awal
    const initRes = await fetch(`${BASE_URL}/login`, {
        method: 'GET',
        headers: {
            'User-Agent': USER_AGENT,
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
        },
        redirect: 'manual'
    });
    const initCookies = typeof initRes.headers.getSetCookie === 'function'
        ? initRes.headers.getSetCookie()
        : initRes.headers.get('set-cookie');
    const tempMap = new Map();
    for (const c of parseSetCookieHeader(initCookies)) {
        const eq = c.indexOf('=');
        if (eq > 0) tempMap.set(c.slice(0, eq), c);
    }
    const loginHtml = await initRes.text();
    const csrf = extractCsrf(loginHtml);
    if (!csrf) throw new Error('Gagal membaca CSRF token dari halaman login Wiboostore.');

    // Deteksi nama field login (email / username / login)
    const fieldName = /name=["']username["']/i.test(loginHtml) && !/name=["']email["']/i.test(loginHtml)
        ? 'username'
        : (/name=["']login["']/i.test(loginHtml) && !/name=["']email["']/i.test(loginHtml) ? 'login' : 'email');

    const form = new URLSearchParams();
    form.set('_token', csrf);
    form.set(fieldName, cleanEmail);
    form.set('password', cleanPassword);
    form.set('remember', 'on');

    const postRes = await fetch(`${BASE_URL}/login`, {
        method: 'POST',
        headers: {
            'User-Agent': USER_AGENT,
            'Content-Type': 'application/x-www-form-urlencoded',
            'Origin': BASE_URL,
            'Referer': `${BASE_URL}/login`,
            'Cookie': [...tempMap.values()].join('; ')
        },
        body: form.toString(),
        redirect: 'manual'
    });

    const postCookies = typeof postRes.headers.getSetCookie === 'function'
        ? postRes.headers.getSetCookie()
        : postRes.headers.get('set-cookie');
    for (const c of parseSetCookieHeader(postCookies)) {
        const eq = c.indexOf('=');
        if (eq > 0) tempMap.set(c.slice(0, eq), c);
    }

    const combinedCookie = [...tempMap.values()].join('; ');
    if (!combinedCookie) throw new Error('Server Wiboostore tidak mengembalikan session cookie.');

    saveCookieJar(combinedCookie);
    memCache.clear();

    const acc = await getAccountInfo({ force: true });
    if (!acc.authenticated) {
        throw new Error('Login Wiboostore gagal — cek ulang email/password di settings.js (atau akun membutuhkan verifikasi captcha).');
    }
    return acc;
}

async function autoLoginFromSettings() {
    const email = String(global.wiboostore?.email || '').trim();
    const password = String(global.wiboostore?.password || '').trim();
    if (!email || !password) return null;
    return loginWithCredentials(email, password);
}

function saveCookieJar(rawCookie) {
    if (!rawCookie || typeof rawCookie !== 'string') return;
    cookieJar = rawCookie.trim();
    try {
        fs.mkdirSync(path.dirname(COOKIE_FILE), { recursive: true });
        fs.writeFileSync(COOKIE_FILE, JSON.stringify({ cookie: cookieJar, updatedAt: Date.now() }, null, 2), 'utf8');
    } catch (_) {}
}

function parseSetCookieHeader(header) {
    if (!header) return [];
    const list = Array.isArray(header) ? header : String(header).split(/,(?=\s*[A-Za-z0-9_-]+=)/);
    return list
        .map((c) => String(c || '').trim().split(';')[0].trim())
        .filter((c) => c.includes('='));
}

function mergeCookies(setCookieHeader) {
    const incoming = parseSetCookieHeader(setCookieHeader);
    if (!incoming.length) return;
    const map = new Map();
    for (const c of loadCookieJar().split(';').map((s) => s.trim()).filter(Boolean)) {
        const eq = c.indexOf('=');
        if (eq > 0) map.set(c.slice(0, eq), c);
    }
    for (const c of incoming) {
        const eq = c.indexOf('=');
        if (eq > 0) map.set(c.slice(0, eq), c);
    }
    saveCookieJar([...map.values()].join('; '));
}

function setCustomCookie(rawCookie) {
    const cleaned = String(rawCookie || '').trim().replace(/^Cookie:\s*/i, '');
    if (!cleaned || !cleaned.includes('=')) {
        throw new Error('Format cookie tidak valid (harus berisi pasangan key=value).');
    }
    saveCookieJar(cleaned);
    memCache.clear();
    return true;
}

function decodeHtml(str) {
    return String(str || '')
        .replace(/&quot;/g, '"')
        .replace(/&#039;|&#39;/g, "'")
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&nbsp;/g, ' ')
        .trim();
}

function stripTags(str) {
    return decodeHtml(String(str || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
}

function parseRupiah(str) {
    const clean = String(str || '').replace(/[^0-9]/g, '');
    return clean ? parseInt(clean, 10) : 0;
}

function formatRupiah(num) {
    const n = Math.max(0, Number(num) || 0);
    return `Rp ${n.toLocaleString('id-ID')}`;
}

function extractCsrf(html) {
    const m = String(html || '').match(/<meta[^>]+name=["']csrf-token["'][^>]+content=["']([^"']+)["']/i)
        || String(html || '').match(/<input[^>]+name=["']_token["'][^>]+value=["']([^"']+)["']/i)
        || String(html || '').match(/_token["']\s*:\s*["']([^"']+)["']/i);
    return m ? m[1] : null;
}

function extractNonce(html) {
    const m = String(html || '').match(/name=["']checkout_nonce["'][^>]*value=["']([^"']+)["']/i)
        || String(html || '').match(/value=["']([^"']+)["'][^>]*name=["']checkout_nonce["']/i);
    return m ? m[1] : null;
}

async function fetchWithCookies(endpoint, options = {}) {
    const timeoutMs = options.timeoutMs || 22000;
    const followRedirects = options.followRedirects !== false;
    let currentUrl = endpoint.startsWith('http') ? endpoint : `${BASE_URL}${endpoint.startsWith('/') ? '' : '/'}${endpoint}`;
    let method = options.method || 'GET';
    let body = options.body;

    let finalStatus = 0;
    let finalHtml = '';
    let finalHeaders = {};

    for (let hop = 0; hop < 6; hop++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const headers = {
                'User-Agent': USER_AGENT,
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
                'Connection': 'keep-alive',
                'Cache-Control': 'no-cache',
                'Cookie': loadCookieJar(),
                ...(options.headers || {})
            };

            const res = await fetch(currentUrl, {
                method,
                headers,
                body,
                redirect: 'manual',
                signal: controller.signal
            });

            const setCookies = typeof res.headers.getSetCookie === 'function'
                ? res.headers.getSetCookie()
                : res.headers.get('set-cookie');
            if (setCookies && (Array.isArray(setCookies) ? setCookies.length : true)) {
                mergeCookies(setCookies);
            }

            const hdrObj = {};
            res.headers.forEach((v, k) => { hdrObj[k.toLowerCase()] = v; });

            if (res.status >= 300 && res.status < 400 && hdrObj.location) {
                const nextUrl = hdrObj.location.startsWith('http')
                    ? hdrObj.location
                    : `${BASE_URL}${hdrObj.location.startsWith('/') ? '' : '/'}${hdrObj.location}`;
                if (!followRedirects) {
                    const txt = await res.text().catch(() => '');
                    return { status: res.status, url: currentUrl, location: nextUrl, html: txt, headers: hdrObj };
                }
                currentUrl = nextUrl;
                method = 'GET';
                body = undefined;
                continue;
            }

            finalStatus = res.status;
            finalHtml = await res.text();
            finalHeaders = hdrObj;
            break;
        } finally {
            clearTimeout(timer);
        }
    }

    return { status: finalStatus, url: currentUrl, location: finalHeaders.location || '', html: finalHtml, headers: finalHeaders };
}

function isLoginPage(url, html) {
    const u = String(url || '').toLowerCase();
    const h = String(html || '');
    return u.includes('/login') || (h.includes('name="password"') && !h.includes('/user/wallet') && !h.includes('/user/history'));
}

/**
 * Scrape saldo akun Wiboostore, poin, nama akun, & info deposit dari /user/wallet & /user/dashboard.
 */
async function getAccountInfo({ bypassCache = false } = {}) {
    const cacheKey = 'account_info';
    if (!bypassCache && memCache.has(cacheKey)) {
        const hit = memCache.get(cacheKey);
        if ((Date.now() - hit.ts) < 30000) return hit.data;
    }

    const walletRes = await fetchWithCookies('/user/wallet');
    if (isLoginPage(walletRes.url, walletRes.html)) {
        return { authenticated: false, balance: 0, balanceText: 'Rp 0', points: 0, name: '-', error: 'Session/Cookie Wiboostore expired. Update via .ppobcookie' };
    }

    const clean = walletRes.html
        .replace(/<style[\s\S]*?<\/style>/gi, '')
        .replace(/<script[\s\S]*?<\/script>/gi, '');

    const h2Balance = clean.match(/<h2[^>]*data-fit-single-line[^>]*>\s*(Rp\s*[\d.,]+)\s*<\/h2>/i)
        || clean.match(/<span[^>]*wiboost-user-navbar-metric-value[^>]*>\s*(Rp\s*[\d.,]+)\s*<\/span>/i)
        || clean.match(/Saldo[\s\S]{0,300}?(Rp\s*[\d.,]+)/i);
    const balanceText = h2Balance ? h2Balance[1].replace(/\s+/g, ' ').trim() : 'Rp 0';
    const balance = parseRupiah(balanceText);

    const poinMatch = clean.match(/aria-label=["']Poin["'][\s\S]{0,500}?wiboost-user-navbar-metric-value[^>]*>([^<]+)</i);
    const pointsText = poinMatch ? stripTags(poinMatch[1]) : '0';

    const nameMatch = clean.match(/wiboost-user-profile-chip[\s\S]{0,600}?<span[^>]*>([^<]{2,40})<\/span>/i)
        || clean.match(/Halo,\s*<[^>]*>([^<]+)</i);
    const name = nameMatch ? stripTags(nameMatch[1]) : 'Akun Wiboostore';

    // Ambil 5 mutasi terakhir di halaman wallet jika ada
    const mutasi = [...clean.matchAll(/([+-]\s*Rp\s*[\d.,]+)/gi)].slice(0, 5).map((m) => m[1].replace(/\s+/g, ' ').trim());

    const data = {
        authenticated: true,
        name,
        balance,
        balanceText: formatRupiah(balance),
        points: parseRupiah(pointsText),
        pointsText,
        recentMutations: mutasi,
        minDeposit: 'Rp 10.000'
    };
    memCache.set(cacheKey, { ts: Date.now(), data });
    return data;
}

/**
 * Ambil semua kategori utama di Wiboostore (Top Up Game, Paket Data, Aplikasi Premium, Suntik Sosmed, dll).
 */
async function getCategories({ bypassCache = false } = {}) {
    const cacheKey = 'categories';
    if (!bypassCache && memCache.has(cacheKey)) {
        const hit = memCache.get(cacheKey);
        if ((Date.now() - hit.ts) < CACHE_TTL_MS) return hit.data;
    }

    const res = await fetchWithCookies('/user/dashboard');
    if (isLoginPage(res.url, res.html)) {
        throw new Error('Session Wiboostore expired. Perbarui cookie dengan .ppobcookie');
    }

    const catRegex = /<a[^>]+href=["'](?:https?:\/\/[^"']+)?(\/user\/order\/[^"'?#]+)["'][^>]*>[\s\S]*?<span[^>]+class=["']wiboost-main-category-title[^"']*["'][^>]*>([^<]+)<\/span>/gi;
    const seen = new Set();
    const categories = [];
    let m;
    while ((m = catRegex.exec(res.html)) !== null) {
        const url = m[1];
        const slug = url.split('/').filter(Boolean).pop();
        const title = decodeHtml(m[2]);
        if (slug && !seen.has(slug)) {
            seen.add(slug);
            categories.push({ slug, url, title });
        }
    }

    // Sekalian ekstrak saldo navbar agar hemat request!
    const clean = res.html.replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<script[\s\S]*?<\/script>/gi, '');
    const balM = clean.match(/<span[^>]*wiboost-user-navbar-metric-value[^>]*>\s*(Rp\s*[\d.,]+)\s*<\/span>/i);
    const balance = balM ? parseRupiah(balM[1]) : null;

    const out = { categories, balance, balanceText: balance !== null ? formatRupiah(balance) : null };
    memCache.set(cacheKey, { ts: Date.now(), data: out });
    return out;
}

function parseCategoryCards(html) {
    const prodRegex = /<a[^>]+href=["'](?:https?:\/\/[^"']+)?(\/user\/order\/[^"'?#]+)["'][^>]*class=["']wiboost-category-card[^"']*["'][\s\S]*?<span[^>]+class=["']wiboost-subcategory-title[^"']*["'][^>]*>([^<]+)<\/span>/gi;
    const seen = new Set();
    const items = [];
    let m;
    while ((m = prodRegex.exec(html)) !== null) {
        const url = m[1];
        const slug = url.split('/').filter(Boolean).pop();
        const name = decodeHtml(m[2]);
        if (slug && !seen.has(slug)) {
            seen.add(slug);
            items.push({ slug, url, name });
        }
    }
    return items;
}

function parseVariantButtons(html) {
    const btnRegex = /<button\b([^>]*data-id=["']\d+["'][^>]*)>/gi;
    const variants = [];
    const seen = new Set();
    let m;
    while ((m = btnRegex.exec(html)) !== null) {
        const attrs = m[1];
        const getAttr = (name) => {
            const dq = attrs.match(new RegExp(`${name}="([^"]*)"`, 'i'));
            if (dq) return decodeHtml(dq[1]);
            const sq = attrs.match(new RegExp(`${name}='([^']*)'`, 'i'));
            return sq ? decodeHtml(sq[1]) : '';
        };
        const id = getAttr('data-id');
        if (!id || seen.has(id)) continue;
        seen.add(id);

        const name = getAttr('data-name') || `Produk #${id}`;
        const price = parseRupiah(getAttr('data-price'));
        const originalPrice = parseRupiah(getAttr('data-original-price')) || price;
        const discountLabel = getAttr('data-discount-label');
        const description = getAttr('data-description');
        const logoImage = getAttr('data-logo-image');
        const rawFields = getAttr('data-checkout-fields');
        let checkoutFields = [];
        if (rawFields) {
            try {
                const parsed = JSON.parse(rawFields);
                if (Array.isArray(parsed)) checkoutFields = parsed;
            } catch (_) {}
        }

        variants.push({
            id,
            name,
            price,
            priceText: formatRupiah(price),
            originalPrice,
            discountLabel,
            description,
            logoImage: logoImage ? (logoImage.startsWith('http') ? logoImage : `${BASE_URL}${logoImage.startsWith('/') ? '' : '/'}${logoImage}`) : '',
            checkoutFields
        });
    }
    return variants;
}

/**
 * Ambil isi suatu slug (/user/order/<slug>): bisa berupa daftar sub-produk ATAU langsung daftar varian harga!
 */
async function browseSlug(slug, { bypassCache = false } = {}) {
    const cleanSlug = String(slug || '').trim().replace(/^\/+|\/+$/g, '').split('/').pop();
    const cacheKey = `slug:${cleanSlug}`;
    if (!bypassCache && memCache.has(cacheKey)) {
        const hit = memCache.get(cacheKey);
        if ((Date.now() - hit.ts) < CACHE_TTL_MS) return hit.data;
    }

    const res = await fetchWithCookies(`/user/order/${cleanSlug}`);
    if (isLoginPage(res.url, res.html)) {
        throw new Error('Session Wiboostore expired. Perbarui cookie dengan .ppobcookie');
    }

    const titleMatch = res.html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    const title = titleMatch ? stripTags(titleMatch[1]) : cleanSlug;
    const subItems = parseCategoryCards(res.html);
    const variants = parseVariantButtons(res.html);
    const hasWalletOption = /name=["']payment_method["'][^>]*value=["']wallet["']/i.test(res.html)
        || /value=["']wallet["'][^>]*name=["']payment_method["']/i.test(res.html);
    const hasQrisOption = /name=["']payment_method["'][^>]*value=["']tripay["']/i.test(res.html)
        || /value=["']tripay["'][^>]*name=["']payment_method["']/i.test(res.html);

    const out = {
        slug: cleanSlug,
        title,
        subItems,
        variants,
        hasWalletOption,
        hasQrisOption
    };
    memCache.set(cacheKey, { ts: Date.now(), data: out });
    return out;
}

/**
 * Scrape detail halaman QRIS (/user/qris/WIB-xxxx) untuk ambil URL gambar QRIS, total bayar, & status.
 */
async function fetchQrisDetail(qrisPathOrUrl) {
    const res = await fetchWithCookies(qrisPathOrUrl);
    const clean = res.html.replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<script[\s\S]*?<\/script>/gi, '');

    const imgM = res.html.match(/<img[^>]+src=["']([^"']*(?:qris|qr|tripay|payment)[^"']*)["']/i)
        || res.html.match(/<img[^>]+alt=["'][^"']*qris[^"']*["'][^>]+src=["']([^"']+)["']/i)
        || res.html.match(/src=["'](data:image\/[^"']+)["']/i);
    let qrisImageUrl = imgM ? decodeHtml(imgM[1]) : '';
    if (qrisImageUrl && !qrisImageUrl.startsWith('http') && !qrisImageUrl.startsWith('data:')) {
        qrisImageUrl = `${BASE_URL}${qrisImageUrl.startsWith('/') ? '' : '/'}${qrisImageUrl}`;
    }

    const invM = clean.match(/\b(WIB-[A-Z0-9]{6,24})\b/i);
    const amtM = clean.match(/Total(?:\s+Bayar)?[\s\S]{0,160}?(Rp\s*[\d.,]+)/i)
        || clean.match(/(Rp\s*[\d.,]+)/i);
    const statusM = clean.match(/(Menunggu\s+Bayar|Menunggu\s+Pembayaran|Diproses|Pending|Sukses|Selesai|Gagal|Dibatalkan|Kadaluarsa|Expired)/i);

    let qrisBuffer = null;
    if (qrisImageUrl) {
        try {
            if (qrisImageUrl.startsWith('data:image/')) {
                const b64 = qrisImageUrl.split(',')[1];
                if (b64) qrisBuffer = Buffer.from(b64, 'base64');
            } else {
                const rImg = await fetch(qrisImageUrl, { headers: { 'User-Agent': USER_AGENT, Cookie: loadCookieJar() } });
                if (rImg.ok) {
                    const ab = await rImg.arrayBuffer();
                    if (ab.byteLength > 100) qrisBuffer = Buffer.from(ab);
                }
            }
        } catch (_) {}
    }

    return {
        url: res.url,
        invoiceId: invM ? invM[1].toUpperCase() : '',
        amountText: amtM ? amtM[1].replace(/\s+/g, ' ').trim() : '',
        status: statusM ? statusM[1].trim() : 'Menunggu Bayar',
        qrisImageUrl,
        qrisBuffer
    };
}

/**
 * Checkout produk di Wiboostore — mendukung metode 'tripay' (QRIS) dan 'wallet' (Saldo Akun)!
 */
async function checkoutProduct({ productSlug, variantId, paymentMethod = 'tripay', fieldValues = {} }) {
    const cleanMethod = (paymentMethod === 'saldo' || paymentMethod === 'wallet' || paymentMethod === 'balance')
        ? 'wallet'
        : 'tripay';

    // 1. Ambil halaman order agar dapat CSRF token + checkout_nonce terbaru!
    let orderPage = await fetchWithCookies(`/user/order/${productSlug}`);
    if (isLoginPage(orderPage.url, orderPage.html)) {
        return { success: false, error: 'Session/Cookie Wiboostore expired! Update cookie via .ppobcookie' };
    }
    let token = extractCsrf(orderPage.html);
    let nonce = extractNonce(orderPage.html);

    if (!token || !nonce) {
        orderPage = await fetchWithCookies(`/order/${productSlug}`);
        token = token || extractCsrf(orderPage.html);
        nonce = nonce || extractNonce(orderPage.html);
    }

    if (!token || !nonce) {
        return { success: false, error: 'Gagal mengambil token CSRF / checkout_nonce dari halaman produk.' };
    }

    // 2. Bangun payload form checkout
    const formData = new URLSearchParams();
    formData.append('_token', token);
    formData.append('checkout_nonce', nonce);
    formData.append('product_id', String(variantId));
    formData.append('payment_method', cleanMethod);

    for (const [k, v] of Object.entries(fieldValues || {})) {
        if (k && v !== undefined && v !== null) {
            formData.append(k, String(v));
        }
    }

    // 3. Submit POST /user/checkout/process (manual redirect agar kita tangkap URL tujuan!)
    const postRes = await fetchWithCookies('/user/checkout/process', {
        method: 'POST',
        followRedirects: false,
        headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'Origin': BASE_URL,
            'Referer': orderPage.url || `${BASE_URL}/user/order/${productSlug}`
        },
        body: formData.toString()
    });

    const loc = postRes.location || '';

    // Kasus A: Redirect ke halaman QRIS (/user/qris/WIB-xxxx)
    if (loc && loc.includes('/user/qris/')) {
        const qrisInfo = await fetchQrisDetail(loc);
        const invoiceFromLoc = loc.split('?')[0].split('/').filter(Boolean).pop();
        return {
            success: true,
            paymentMethod: 'tripay',
            invoiceId: qrisInfo.invoiceId || invoiceFromLoc,
            status: qrisInfo.status || 'Menunggu Bayar',
            amountText: qrisInfo.amountText || '',
            qrisUrl: qrisInfo.qrisImageUrl || '',
            qrisBuffer: qrisInfo.qrisBuffer || null,
            paymentPageUrl: loc
        };
    }

    // Kasus B: Pembayaran via SALDO ('wallet') — biasanya redirect ke /user/history atau halaman detail sukses!
    if (loc) {
        const followRes = await fetchWithCookies(loc);
        const followClean = followRes.html.replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<script[\s\S]*?<\/script>/gi, '');

        // Cek apakah ada pesan error flash (misal: Saldo tidak mencukupi / target salah)
        const errM = followClean.match(/(?:alert-danger|bg-red-|text-red-|border-red-)[^>]*>([\s\S]{1,350}?)<\/(?:div|p|span)>/i)
            || followClean.match(/(Saldo\s+tidak\s+mencukupi[^<.\n]*|Gagal\s+memproses[^<.\n]*|Stok\s+habis[^<.\n]*)/i);
        const errText = errM ? stripTags(errM[1]) : '';
        if (errText && /tidak\s+mencukupi|gagal|error|habis|tidak\s+valid|kurang/i.test(errText)) {
            return { success: false, paymentMethod: cleanMethod, error: errText };
        }

        // Ambil pesanan terbaru di /user/history untuk konfirmasi invoice & status!
        memCache.delete('account_info');
        const hist = await getOrderHistory({ limit: 3 });
        const latest = hist.orders?.[0] || null;

        if (cleanMethod === 'wallet' && (loc.includes('/user/history') || loc.includes('/user/order') || latest)) {
            return {
                success: true,
                paymentMethod: 'wallet',
                invoiceId: latest?.invoiceId || '',
                status: latest?.status || 'Diproses',
                amountText: latest?.totalText || '',
                productName: latest?.productName || '',
                target: latest?.target || '',
                note: latest?.note || '',
                order: latest
            };
        }

        if (errText) return { success: false, paymentMethod: cleanMethod, error: errText };
        return { success: false, paymentMethod: cleanMethod, error: `Checkout diarahkan ke ${loc} tanpa invoice baru.` };
    }

    // Tidak redirect — ekstrak pesan error dari HTML
    const errHtml = postRes.html.replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<script[\s\S]*?<\/script>/gi, '');
    const errM = errHtml.match(/(?:alert-danger|text-danger|text-red|invalid-feedback)[^>]*>([\s\S]{1,300}?)<\/(?:div|span|p)>/i);
    const errMsg = errM ? stripTags(errM[1]) : `Checkout gagal (HTTP ${postRes.status}). Cek saldo/input tujuan.`;
    return { success: false, paymentMethod: cleanMethod, error: errMsg };
}

function normalizeStatusBadge(rawStatus) {
    const s = String(rawStatus || '').trim();
    const low = s.toLowerCase();
    if (/sukses|selesai|berhasil|completed|success/i.test(low)) {
        return { code: 'SUCCESS', icon: '✅', label: s || 'Sukses' };
    }
    if (/gagal|batal|dibatalkan|kadaluarsa|expired|failed|cancel|refund/i.test(low)) {
        return { code: 'FAILED', icon: '❌', label: s || 'Gagal' };
    }
    if (/proses|diproses|processing|pending/i.test(low)) {
        return { code: 'PENDING', icon: '🔄', label: s || 'Diproses / Pending' };
    }
    if (/menunggu|unpaid|waiting|bayar/i.test(low)) {
        return { code: 'UNPAID', icon: '⏳', label: s || 'Menunggu Bayar' };
    }
    return { code: 'UNKNOWN', icon: 'ℹ️', label: s || 'Tidak Diketahui' };
}

/**
 * Scrape daftar riwayat pesanan & modal detail lengkap dari /user/history!
 */
async function getOrderHistory({ page = 1, limit = 10 } = {}) {
    const res = await fetchWithCookies(page > 1 ? `/user/history?page=${page}` : '/user/history');
    if (isLoginPage(res.url, res.html)) {
        throw new Error('Session Wiboostore expired. Perbarui cookie dengan .ppobcookie');
    }

    const clean = res.html
        .replace(/<style[\s\S]*?<\/style>/gi, '')
        .replace(/<script[\s\S]*?<\/script>/gi, '');

    // Pecah berdasarkan modal-XXXX agar kartu & modal detailnya selalu sinkron 1-to-1!
    const modalRegex = /id=["'](modal-\d+)["'][^>]*>([\s\S]*?)(?=<div[^>]+onclick=["']openModal\(|<\/main>|$)/gi;
    const modalMap = new Map();
    let mm;
    while ((mm = modalRegex.exec(clean)) !== null) {
        modalMap.set(mm[1], mm[2]);
    }

    const cardRegex = /onclick=["']openModal\(['"](modal-\d+)['"]\)["'][\s\S]*?class=["']history-order-card[\s\S]*?(?=<div[^>]+id=["']modal-\d+["'])/gi;
    const orders = [];
    let cm;
    while ((cm = cardRegex.exec(clean)) !== null) {
        const modalId = cm[1];
        const cardHtml = cm[0];
        const modalHtml = modalMap.get(modalId) || '';

        const chips = [...cardHtml.matchAll(/data-hist-chip[^>]*>([^<]+)</gi)].map((x) => stripTags(x[1]));
        const invoiceId = chips[0] || (modalHtml.match(/\b(WIB-[A-Z0-9]{6,24})\b/i)?.[1] || '');
        const dateText = chips[1] || '';
        const titleM = cardHtml.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i);
        const productName = titleM ? stripTags(titleM[1]) : '';
        const totalM = cardHtml.match(/history-order-total[^>]*>([^<]+)</i);
        const totalText = totalM ? stripTags(totalM[1]) : '';
        const statusM = cardHtml.match(/history-order-status[^>]*>([^<]+)</i);
        const rawStatus = statusM ? stripTags(statusM[1]) : '';

        // Parse detail tambahan dari modal (Metode Bayar, Target/Tujuan, SN / Catatan / Data Akun, Link QRIS)
        const modalText = stripTags(modalHtml);
        const payM = modalText.match(/Metode\s+Bayar\s+([A-Za-z0-9 _-]+?)(?=\s+(?:Total|Produk|Waktu|Status|Target|Tujuan|$))/i);
        const paymentMethod = payM ? payM[1].trim() : '';

        const targetM = modalHtml.match(/(?:Target|Tujuan|User\s*ID|Nomor\s*HP|Phone)[\s\S]{0,160}?<p[^>]*>([^<]+)<\/p>/i)
            || cardHtml.match(/<p[^>]*class=["'][^"']*text-sm[^"']*["'][^>]*>([^<]{3,60})<\/p>/i);
        const target = targetM ? stripTags(targetM[1]) : '';

        const snM = modalHtml.match(/(?:SN|Serial\s*Number|Catatan|Keterangan|Detail\s*Akun|Data\s*Akun|Info\s*Pengiriman|Resi)[\s\S]{0,200}?<(?:p|div|code|pre)[^>]*>([\s\S]{1,500}?)<\/(?:p|div|code|pre)>/i);
        const note = snM ? stripTags(snM[1]) : '';

        const qrisLinkM = modalHtml.match(/href=["']([^"']*\/user\/qris\/[^"']+)["']/i);
        const qrisPageUrl = qrisLinkM ? (qrisLinkM[1].startsWith('http') ? qrisLinkM[1] : `${BASE_URL}${qrisLinkM[1]}`) : '';

        const badge = normalizeStatusBadge(rawStatus);
        if (invoiceId) {
            orders.push({
                modalId,
                invoiceId,
                dateText,
                productName,
                totalText,
                total: parseRupiah(totalText),
                paymentMethod: paymentMethod || (qrisPageUrl ? 'QRIS' : 'Saldo'),
                target,
                note,
                status: badge.label,
                statusCode: badge.code,
                statusIcon: badge.icon,
                qrisPageUrl
            });
        }
        if (orders.length >= limit) break;
    }

    return { page, orders };
}

/**
 * Cari status detail 1 transaksi berdasarkan nomor invoice (WIB-xxxx) atau cek transaksi terbaru.
 */
async function getOrderStatus(invoiceId) {
    const cleanInv = String(invoiceId || '').trim().toUpperCase();
    for (let page = 1; page <= 3; page++) {
        const hist = await getOrderHistory({ page, limit: 25 });
        if (!hist.orders.length) break;
        const found = cleanInv
            ? hist.orders.find((o) => o.invoiceId.toUpperCase() === cleanInv || o.invoiceId.toUpperCase().includes(cleanInv))
            : hist.orders[0];
        if (found) {
            let qrisInfo = null;
            if (found.statusCode === 'UNPAID' && found.qrisPageUrl) {
                try {
                    qrisInfo = await fetchQrisDetail(found.qrisPageUrl);
                } catch (_) {}
            }
            return { found: true, order: found, qrisInfo };
        }
    }
    return { found: false, order: null, qrisInfo: null };
}

module.exports = {
    BASE_URL,
    formatRupiah,
    parseRupiah,
    setCustomCookie,
    loginWithCredentials,
    autoLoginFromSettings,
    getAccountInfo,
    getCategories,
    browseSlug,
    checkoutProduct,
    getOrderHistory,
    getOrderStatus,
    fetchQrisDetail,
    normalizeStatusBadge
};
