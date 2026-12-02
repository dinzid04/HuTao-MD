const fs = require('fs');
const path = require('path');
const wiboo = require('../../services/ppob-wiboostore');
const menuRenderer = require('../../services/menu-renderer');
const { toBoldSans, toSmallCaps, toMono } = require('../../utils/formatter');

// =========================================================================
// WIBOOSTORE (Top Up Game, Paket Data, App Premium, Sosmed)
// Mendukung: Saldo Akun & QRIS, Status Real-Time, Mode Button ON/OFF,
//            Gambar Header ppob.jpg -> Auto-Fallback ke Thumbnail Menu!
// =========================================================================

const SESSION_TTL_MS = 15 * 60 * 1000;
const USER_SESSIONS = (global._PPOB_V1_SESSIONS = global._PPOB_V1_SESSIONS || new Map());
const ACTIVE_POLLERS = (global._PPOB_V1_POLLERS = global._PPOB_V1_POLLERS || new Map());

function getPpobSettings() {
    if (!global.db) global.db = { settings: {} };
    if (!global.db.settings) global.db.settings = {};
    const sw = global.wiboostore || {};
    const cur = global.db.settings.ppobV1;
    if (!cur || typeof cur !== 'object') {
        global.db.settings.ppobV1 = {
            buttonMode: typeof sw.buttonMode === 'boolean' ? sw.buttonMode : true,
            profitMargin: Number.isFinite(Number(sw.profitPercent)) ? Number(sw.profitPercent) : 0,
            allowUserWallet: Boolean(sw.walletForUsers)
        };
    } else {
        if (typeof cur.buttonMode !== 'boolean') cur.buttonMode = typeof sw.buttonMode === 'boolean' ? sw.buttonMode : true;
        if (!Number.isFinite(Number(cur.profitMargin))) cur.profitMargin = 0;
        if (typeof cur.allowUserWallet !== 'boolean') cur.allowUserWallet = Boolean(sw.walletForUsers);
    }
    return global.db.settings.ppobV1;
}

function savePpobSettings(botCtx, patch = {}) {
    const s = getPpobSettings();
    Object.assign(s, patch);
    try {
        if (typeof botCtx?.saveSettingsNow === 'function') botCtx.saveSettingsNow().catch(() => {});
        else if (typeof botCtx?.saveRootDb === 'function') botCtx.saveRootDb();
    } catch (_) {}
    return s;
}

/**
 * Resolusi gambar header PPOB:
 * 1. Prioritas UTAMA: ppob.jpg (atau ppob.png / ppob.jpeg) di assets/media (jika ada keduanya, WAJIB pakai ppob.jpg!)
 * 2. Fallback otomatis: thumbnail menu bot (menu.jpg / global.image.menu)
 */
async function resolvePpobBannerBuffer(Dinz, botCtx) {
    const mediaDirs = [];
    if (botCtx?.getAudioMenuDir) {
        try { mediaDirs.push(botCtx.getAudioMenuDir(Dinz)); } catch (_) {}
    }
    mediaDirs.push(path.join(process.cwd(), 'assets', 'media'));
    mediaDirs.push(path.join(process.cwd(), 'assets'));

    for (const dir of [...new Set(mediaDirs)]) {
        for (const fname of ['ppob.jpg', 'ppob.jpeg', 'ppob.png']) {
            const fp = path.join(dir, fname);
            if (fs.existsSync(fp)) {
                try {
                    const buf = fs.readFileSync(fp);
                    if (buf && buf.length > 0) return { buffer: buf, source: fname, url: '' };
                } catch (_) {}
            }
        }
    }

    // Fallback ke thumbnail menu bot
    const identity = botCtx?.getBotIdentity ? botCtx.getBotIdentity(Dinz) : {};
    const fallbackUrl = identity?.image?.menu || global.image?.menu || 'https://image2url.com/r2/default/images/1773625179709-bccac35a-f5a7-4722-88a3-d2fe955d8526.jpg';
    let fallbackBuf = null;
    try {
        if (typeof menuRenderer.resolveMenuImageBuffer === 'function') {
            fallbackBuf = await menuRenderer.resolveMenuImageBuffer(Dinz, botCtx, fallbackUrl);
        }
    } catch (_) {}
    return { buffer: fallbackBuf, source: 'thumbnail', url: fallbackUrl };
}

/**
 * Kirim kartu PPOB (otomatis hormati mode Button ON vs Button OFF + fallback aman jika interactive gagal!).
 */
async function sendPpobCard({ Dinz, m, botCtx, text, footer, buttons = [] }) {
    const cfg = getPpobSettings();
    const banner = await resolvePpobBannerBuffer(Dinz, botCtx);
    const identity = botCtx?.getBotIdentity ? botCtx.getBotIdentity(Dinz) : {};
    const botFooter = footer || `© ${toSmallCaps(identity.botname || global.botname || 'HuTao - MD')} • Wiboostore`;

    if (cfg.buttonMode && Array.isArray(buttons) && buttons.length > 0 && typeof menuRenderer.sendInteractiveCard === 'function') {
        try {
            await menuRenderer.sendInteractiveCard({
                Dinz,
                m,
                text,
                footer: botFooter,
                buttons,
                imageBuffer: banner.buffer,
                imageUrl: banner.url
            });
            return true;
        } catch (err) {
            console.warn('[Wiboostore] Interactive card fallback to image/text:', err?.message || err);
        }
    }

    // Mode Button OFF atau fallback otomatis
    if (banner.buffer) {
        const sent = await Dinz.sendMessage(m.chat, { image: banner.buffer, caption: text }, { quoted: m }).catch(() => null);
        if (sent) return true;
    }
    if (banner.url) {
        const sent = await Dinz.sendMessage(m.chat, { image: { url: banner.url }, caption: text }, { quoted: m }).catch(() => null);
        if (sent) return true;
    }
    await Dinz.sendMessage(m.chat, { text }, { quoted: m }).catch(() => {});
    return true;
}

function getSessionKey(m) {
    return `${m.chat}::${m.sender}`;
}

function setUserSession(m, data) {
    USER_SESSIONS.set(getSessionKey(m), { ...data, ts: Date.now() });
    if (USER_SESSIONS.size > 300) {
        USER_SESSIONS.delete(USER_SESSIONS.keys().next().value);
    }
}

function getUserSession(m) {
    const s = USER_SESSIONS.get(getSessionKey(m));
    if (!s) return null;
    if ((Date.now() - s.ts) > SESSION_TTL_MS) {
        USER_SESSIONS.delete(getSessionKey(m));
        return null;
    }
    return s;
}

function clearUserSession(m) {
    USER_SESSIONS.delete(getSessionKey(m));
}

function displayPrice(rawPrice) {
    const margin = Number(getPpobSettings().profitMargin) || 0;
    return Math.max(0, (Number(rawPrice) || 0) + margin);
}

/**
 * Auto-polling status transaksi Wiboostore (notifikasi otomatis begitu berubah dari Menunggu Bayar -> Diproses -> Sukses / Gagal!)
 */
function startAutoStatusWatcher(Dinz, chatJid, invoiceId, quotedKey) {
    if (!Dinz || !chatJid || !invoiceId) return;
    const key = `${chatJid}::${invoiceId}`;
    if (ACTIVE_POLLERS.has(key)) return;

    let attempts = 0;
    const maxAttempts = 24; // ~10 menit (setiap 25 detik)
    let lastStatusCode = 'UNPAID';

    const timer = setInterval(async () => {
        attempts++;
        if (attempts > maxAttempts) {
            clearInterval(timer);
            ACTIVE_POLLERS.delete(key);
            return;
        }
        try {
            const check = await wiboo.getOrderStatus(invoiceId);
            if (!check.found || !check.order) return;
            const o = check.order;
            if (o.statusCode !== lastStatusCode) {
                lastStatusCode = o.statusCode;
                if (o.statusCode === 'PENDING') {
                    await Dinz.sendMessage(chatJid, {
                        text:
                            `\`🔄 ${toBoldSans('PEMBAYARAN DITERIMA — DIPROSES')}\`\n` +
                            `> ◦ *Invoice :* ${toMono(o.invoiceId)}\n` +
                            `> ◦ *Produk :* ${o.productName}\n` +
                            `${o.target ? `> ◦ *Tujuan :* ${toMono(o.target)}\n` : ''}` +
                            `> ◦ *Status :* ${o.statusIcon} *${o.status}*\n` +
                            `> _Pesanan sedang diproses sistem, mohon tunggu sebentar..._`
                    }).catch(() => {});
                } else if (o.statusCode === 'SUCCESS' || o.statusCode === 'FAILED') {
                    clearInterval(timer);
                    ACTIVE_POLLERS.delete(key);
                    const title = o.statusCode === 'SUCCESS' ? 'TRANSAKSI PPOB SUKSES' : 'TRANSAKSI PPOB GAGAL';
                    await Dinz.sendMessage(chatJid, {
                        text:
                            `\`${o.statusIcon} ${toBoldSans(title)}\`\n` +
                            `> ◦ *Invoice :* ${toMono(o.invoiceId)}\n` +
                            `> ◦ *Produk :* ${o.productName}\n` +
                            `${o.target ? `> ◦ *Tujuan :* ${toMono(o.target)}\n` : ''}` +
                            `> ◦ *Total :* ${o.totalText || '-'}\n` +
                            `> ◦ *Metode :* ${o.paymentMethod || '-'}\n` +
                            `> ◦ *Status :* ${o.statusIcon} *${o.status}*` +
                            `${o.note ? `\n> ◦ *SN / Detail :* ${o.note}` : ''}`
                    }).catch(() => {});
                }
            }
        } catch (_) {}
    }, 25000);

    if (typeof timer.unref === 'function') timer.unref();
    ACTIVE_POLLERS.set(key, timer);
}

function buildCategoryEmoji(slug) {
    const s = String(slug || '').toLowerCase();
    if (s.includes('game')) return '🎮';
    if (s.includes('kuota') || s.includes('data') || s.includes('pulsa')) return '📶';
    if (s.includes('aplikasi') || s.includes('prem')) return '👑';
    if (s.includes('sosmed') || s.includes('suntik')) return '📱';
    return '🛒';
}

function buildRequiredFieldsGuide(fields = []) {
    if (!Array.isArray(fields) || fields.length === 0) return '_(Tidak perlu input tujuan tambahan)_';
    return fields.map((f, i) => {
        const label = f.label || f.placeholder || f.name || `Field ${i + 1}`;
        return `${i + 1}. *${label}* (\`${f.name}\`${f.required === false ? ', opsional' : ''})`;
    }).join('\n');
}

function mapUserInputToFields(fields = [], rawInput = '') {
    const out = {};
    if (!Array.isArray(fields) || fields.length === 0) return { ok: true, values: out };

    const trimmed = String(rawInput || '').trim();
    // Dukung format eksplisit key=value (misal: game_user_id=12345 server_id=1234)
    if (trimmed.includes('=')) {
        const tokens = trimmed.split(/\s+/);
        for (const t of tokens) {
            const idx = t.indexOf('=');
            if (idx > 0) out[t.slice(0, idx).trim()] = t.slice(idx + 1).trim();
        }
    } else {
        // Pisahkan dengan | atau spasi sesuai jumlah field
        const parts = trimmed.includes('|')
            ? trimmed.split('|').map((s) => s.trim()).filter(Boolean)
            : (fields.length === 1 ? [trimmed] : trimmed.split(/\s+/).filter(Boolean));
        fields.forEach((f, idx) => {
            if (parts[idx] !== undefined && parts[idx] !== '') {
                out[f.name] = parts[idx];
            }
        });
    }

    const missing = fields.filter((f) => f.required !== false && !out[f.name]);
    if (missing.length > 0) {
        return {
            ok: false,
            missing,
            values: out
        };
    }
    return { ok: true, values: out };
}

/**
 * Handler lanjutan interaktif saat user sedang berada di langkah input target PPOB (opsional, agar makin mulus).
 */
async function handlePpobInteractiveReply(Dinz, m, body, botCtx) {
    const sess = getUserSession(m);
    if (!sess || sess.step !== 'awaiting_target') return false;
    const raw = String(body || '').trim();
    if (!raw) return false;
    if (/^(batal|cancel|keluar)$/i.test(raw)) {
        clearUserSession(m);
        await Dinz.sendMessage(m.chat, { text: '✅ Sesi transaksi PPOB dibatalkan.' }, { quoted: m }).catch(() => {});
        return true;
    }

    const mapped = mapUserInputToFields(sess.variant.checkoutFields, raw);
    if (!mapped.ok) {
        const missText = mapped.missing.map((f) => `*${f.label || f.name}*`).join(', ');
        await Dinz.sendMessage(m.chat, {
            text: `⚠️ Input belum lengkap (${missText}).\nKirim ulang data tujuan dipisah \`|\` (atau ketik *batal* untuk membatalkan).`
        }, { quoted: m }).catch(() => {});
        return true;
    }

    // Simpan fieldValues & tampilkan pilihan pembayaran (QRIS vs Saldo)!
    setUserSession(m, { ...sess, step: 'choose_payment', fieldValues: mapped.values });
    const pfx = '.';
    const isOwner = Boolean(m.isDeveloper || m.fromMe);
    await showPaymentChoiceCard({ Dinz, m, botCtx, sess: getUserSession(m), usedPrefix: pfx, isCreator: isOwner });
    return true;
}

async function showPaymentChoiceCard({ Dinz, m, botCtx, sess, usedPrefix = '.', isCreator = false }) {
    const cfg = getPpobSettings();
    const acc = await wiboo.getAccountInfo().catch(() => ({ authenticated: false, balance: 0, balanceText: 'Rp 0' }));
    const v = sess.variant;
    const sellPrice = displayPrice(v.price);
    const canWallet = isCreator || cfg.allowUserWallet;
    const fieldSummary = Object.entries(sess.fieldValues || {}).length
        ? Object.entries(sess.fieldValues).map(([k, val]) => `> ◦ *${k} :* ${toMono(val)}`).join('\n') + '\n'
        : '';

    const text =
        `\`💳 ${toBoldSans('KONFIRMASI & METODE PEMBAYARAN')}\`\n\n` +
        `> ◦ *Produk :* ${v.name}\n` +
        `> ◦ *Harga Modal :* ${v.priceText}\n` +
        `${cfg.profitMargin > 0 ? `> ◦ *Harga Jual :* ${wiboo.formatRupiah(sellPrice)}\n` : ''}` +
        fieldSummary +
        `> ◦ *Saldo Akun :* ${acc.authenticated ? `*${acc.balanceText}*` : '⚠️ Belum terhubung'}\n\n` +
        `*Pilih metode pembayaran:*\n` +
        `• *QRIS* — \`${usedPrefix}wbpay qris\`\n` +
        `${canWallet ? `• *Saldo Akun* — \`${usedPrefix}wbpay saldo\`\n` : ''}` +
        `• *Batal* — \`${usedPrefix}wbbatal\``;

    const buttons = [
        {
            name: 'quick_reply',
            buttonParamsJson: JSON.stringify({
                display_text: '📲 Bayar QRIS',
                id: `${usedPrefix}wbpay qris`
            })
        }
    ];
    if (canWallet) {
        buttons.push({
            name: 'quick_reply',
            buttonParamsJson: JSON.stringify({
                display_text: `💰 Bayar Saldo (${acc.balanceText})`,
                id: `${usedPrefix}wbpay saldo`
            })
        });
    }
    buttons.push({
        name: 'quick_reply',
        buttonParamsJson: JSON.stringify({
            display_text: '❌ Batal',
            id: `${usedPrefix}wbbatal`
        })
    });

    await sendPpobCard({ Dinz, m, botCtx, text, buttons });
}

module.exports = {
    name: 'ppob-v1',
    category: 'ppob',
    menuCommands: [
        'wb', 'wiboo', 'wbcek', 'wbbeli', 'wbsaldo', 'wbriwayat',
        'wbmode 🅞', 'wblogin 🅞', 'wbcookie 🅞', 'wbprofit 🅞', 'wbwallet 🅞'
    ],
    commands: [
        'wb', 'wiboo', 'wiboostore', 'ppob', 'ppobv1',
        'wbcat', 'wbprod', 'wbvar', 'wbbeli', 'wbpay', 'wbbatal',
        'wbsaldo', 'wbcek', 'wbriwayat', 'wbmode', 'wblogin', 'wbcookie', 'wbprofit', 'wbwallet',
        'ppobcat', 'ppobproduk', 'ppobvarian', 'ppobbeli', 'ppobpay', 'ppobbatal',
        'saldoppob', 'ppobsaldo', 'ceksaldoppob',
        'ppobstatus', 'cekorder', 'cekppob', 'riwayatppob', 'ppobhistory',
        'ppobmode', 'ppobbtn', 'ppobcookie', 'ppobprofit', 'ppobwalletuser'
    ],
    handlePpobInteractiveReply,

    async execute(ctx) {
        const { Dinz, m, command, args, text, isCreator, Reply, usedPrefix = '.', botCtx } = ctx;
        const cmd = String(command || '').toLowerCase();
        const cfg = getPpobSettings();

        // ======================== LOGIN AKUN WIBOOSTORE ========================
        if (cmd === 'wblogin') {
            if (!isCreator) return Reply(global.mess.owner);
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                let email = '';
                let password = '';
                if (text && text.includes('|')) {
                    const [e, ...p] = text.split('|');
                    email = e.trim();
                    password = p.join('|').trim();
                } else {
                    email = String(global.wiboostore?.email || '').trim();
                    password = String(global.wiboostore?.password || '').trim();
                }
                if (!email || !password) {
                    await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                    return Reply(
                        `🔐 *Login Akun Wiboostore*\n` +
                        `> Set email & password di \`settings.js\` (\`global.wiboostore\`), lalu ketik \`${usedPrefix}wblogin\`\n` +
                        `> Atau langsung: \`${usedPrefix}wblogin email@kamu.com|passwordkamu\``
                    );
                }
                const acc = await wiboo.loginWithCredentials(email, password);
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                return Reply(
                    `✅ *Login Wiboostore Berhasil!*\n` +
                    `> ◦ *Akun :* ${acc.name}\n` +
                    `> ◦ *Saldo :* *${acc.balanceText}*\n` +
                    `> ◦ *Poin :* ${acc.pointsText}`
                );
            } catch (e) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ ${e.message}`);
            }
        }

        // ======================== OWNER SETTINGS ========================
        if (cmd === 'wbmode' || cmd === 'ppobmode' || cmd === 'ppobbtn') {
            if (!isCreator) return Reply(global.mess.owner);
            const sub = String(args[0] || '').toLowerCase();
            if (['on', 'button', 'btn', 'aktif', '1'].includes(sub)) {
                savePpobSettings(botCtx, { buttonMode: true });
                return Reply(`✅ *Mode Tampilan Wiboostore:* *BUTTON + GAMBAR* (aktif)\n> Header otomatis pakai \`assets/media/ppob.jpg\` (fallback ke thumbnail menu jika tidak ada).`);
            }
            if (['off', 'text', 'teks', 'nonbutton', 'normal', '0'].includes(sub)) {
                savePpobSettings(botCtx, { buttonMode: false });
                return Reply(`✅ *Mode Tampilan Wiboostore:* *TEKS + GAMBAR (Tanpa Button)*\n> Aktifkan kembali button kapan saja dengan \`${usedPrefix}wbmode button\`.`);
            }
            return Reply(
                `⚙️ *Mode Tampilan Wiboostore*\n` +
                `> ◦ *Status Sekarang :* ${cfg.buttonMode ? '🔘 Button + Gambar' : '📝 Teks + Gambar (Non-Button)'}\n\n` +
                `• \`${usedPrefix}wbmode button\` — aktifkan mode button\n` +
                `• \`${usedPrefix}wbmode text\` — matikan mode button`
            );
        }

        if (cmd === 'wbcookie' || cmd === 'ppobcookie') {
            if (!isCreator) return Reply(global.mess.owner);
            if (!text || !text.trim()) {
                return Reply(`🍪 *Update Cookie Wiboostore*\n> Contoh: \`${usedPrefix}wbcookie XSRF-TOKEN=...; remember_web_...=...\``);
            }
            try {
                wiboo.setCustomCookie(text.trim());
                const acc = await wiboo.getAccountInfo({ bypassCache: true });
                if (!acc.authenticated) {
                    return Reply(`⚠️ Cookie tersimpan tapi gagal login ke Wiboostore (${acc.error || 'session tidak valid'}). Pastikan menyertakan cookie \`remember_web_...\`.`);
                }
                return Reply(`✅ *Cookie Wiboostore Diperbarui!*\n> ◦ *Akun :* ${acc.name}\n> ◦ *Saldo :* *${acc.balanceText}*\n> ◦ *Poin :* ${acc.pointsText}`);
            } catch (e) {
                return Reply(`❌ Gagal update cookie: ${e.message}`);
            }
        }

        if (cmd === 'wbprofit' || cmd === 'ppobprofit') {
            if (!isCreator) return Reply(global.mess.owner);
            const nominal = parseInt(String(args[0] || '').replace(/[^0-9]/g, ''), 10);
            if (isNaN(nominal)) {
                return Reply(`💰 *Margin Keuntungan Wiboostore*\n> ◦ *Saat Ini :* ${wiboo.formatRupiah(cfg.profitMargin)}\n> ◦ *Ubah :* \`${usedPrefix}wbprofit 1000\` (isi \`0\` untuk harga asli)`);
            }
            savePpobSettings(botCtx, { profitMargin: nominal });
            return Reply(`✅ Margin tampilan harga jual Wiboostore diatur ke *+${wiboo.formatRupiah(nominal)}*.`);
        }

        if (cmd === 'wbwallet' || cmd === 'ppobwalletuser') {
            if (!isCreator) return Reply(global.mess.owner);
            const sub = String(args[0] || '').toLowerCase();
            if (sub === 'on') {
                savePpobSettings(botCtx, { allowUserWallet: true });
                return Reply(`⚠️ Pembayaran via *Saldo Akun Wiboostore* sekarang diizinkan untuk semua user.`);
            }
            if (sub === 'off') {
                savePpobSettings(botCtx, { allowUserWallet: false });
                return Reply(`🔒 Pembayaran via *Saldo Akun Wiboostore* dikunci khusus *Owner* (user lain tetap bisa bayar via *QRIS*).`);
            }
            return Reply(`🔒 Status izin bayar Saldo untuk non-owner: *${cfg.allowUserWallet ? 'ON' : 'OFF (Khusus Owner)'}*\nUbah: \`${usedPrefix}wbwallet on/off\``);
        }

        if (cmd === 'wbbatal' || cmd === 'ppobbatal') {
            clearUserSession(m);
            return Reply('✅ Sesi order Wiboostore dibatalkan.');
        }

        // ======================== CEK SALDO AKUN ========================
        if (cmd === 'wbsaldo' || cmd === 'saldoppob' || cmd === 'ppobsaldo' || cmd === 'ceksaldoppob') {
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                const acc = await wiboo.getAccountInfo({ bypassCache: true });
                if (!acc.authenticated) {
                    await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                    return Reply(`❌ ${acc.error || 'Gagal cek saldo akun Wiboostore.'}`);
                }
                const mutasiText = acc.recentMutations?.length
                    ? `\n\n*Mutasi Terakhir:*\n${acc.recentMutations.map((x) => `> ◦ ${x}`).join('\n')}`
                    : '';
                const caption =
                    `\`💰 ${toBoldSans('SALDO WIBOOSTORE')}\`\n\n` +
                    `> ◦ *Provider :* Wiboostore\n` +
                    `> ◦ *Akun :* ${acc.name}\n` +
                    `> ◦ *Saldo Aktif :* *${acc.balanceText}*\n` +
                    `> ◦ *Poin :* ${acc.pointsText}\n` +
                    `> ◦ *Min. Deposit :* ${acc.minDeposit}${mutasiText}`;

                await sendPpobCard({
                    Dinz, m, botCtx,
                    text: caption,
                    buttons: [
                        { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '🛒 Buka Katalog PPOB', id: `${usedPrefix}wb` }) },
                        { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '📋 Riwayat & Status', id: `${usedPrefix}wbriwayat` }) }
                    ]
                });
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal mengecek saldo PPOB: ${err?.message || err}`);
            }
            return true;
        }

        // ======================== RIWAYAT & STATUS TRANSAKSI ========================
        if (cmd === 'wbriwayat' || cmd === 'riwayatppob' || cmd === 'ppobhistory') {
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                const page = Math.max(1, parseInt(args[0], 10) || 1);
                const [{ orders }, acc] = await Promise.all([
                    wiboo.getOrderHistory({ page, limit: 10 }),
                    wiboo.getAccountInfo().catch(() => ({ authenticated: false, balanceText: '-' }))
                ]);
                if (!orders.length) {
                    return Reply(`📋 Belum ada riwayat transaksi PPOB di halaman ${page}.`);
                }

                const lines = orders.map((o, i) =>
                    `*${i + 1}. ${o.productName || '-'}*\n` +
                    `> ◦ Invoice : ${toMono(o.invoiceId)}\n` +
                    `${o.target ? `> ◦ Tujuan : ${toMono(o.target)}\n` : ''}` +
                    `> ◦ Total : *${o.totalText}* (${o.paymentMethod})\n` +
                    `> ◦ Status : ${o.statusIcon} *${o.status}*` +
                    `${o.dateText ? `\n> ◦ Waktu : ${o.dateText}` : ''}`
                ).join('\n\n');

                const caption =
                    `\`📋 ${toBoldSans(`RIWAYAT Wiboostore (HAL ${page})`)}\`\n` +
                    `> ◦ *Saldo Akun :* *${acc.balanceText || '-'}*\n\n` +
                    `${lines}\n\n` +
                    `> 💡 Cek detail / QRIS: \`${usedPrefix}wbcek <INVOICE>\``;

                const rows = orders.map((o) => ({
                    title: `${o.statusIcon} ${o.invoiceId}`,
                    description: `${o.productName} • ${o.totalText} • ${o.status}`,
                    id: `${usedPrefix}wbcek ${o.invoiceId}`
                }));

                await sendPpobCard({
                    Dinz, m, botCtx,
                    text: caption,
                    buttons: [
                        {
                            name: 'single_select',
                            buttonParamsJson: JSON.stringify({
                                title: '🔍 Cek Detail Transaksi',
                                sections: [{ title: 'Pilih Invoice', rows }]
                            })
                        },
                        { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '🛒 Katalog PPOB', id: `${usedPrefix}wb` }) }
                    ]
                });
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal mengambil riwayat PPOB: ${err?.message || err}`);
            }
            return true;
        }

        if (cmd === 'wbcek' || cmd === 'ppobstatus' || cmd === 'cekorder' || cmd === 'cekppob') {
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                const inv = String(args[0] || '').trim();
                const res = await wiboo.getOrderStatus(inv);
                if (!res.found || !res.order) {
                    await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                    return Reply(`❌ Invoice *${inv || 'terbaru'}* tidak ditemukan di riwayat Wiboostore.`);
                }
                const o = res.order;
                const statusExplain =
                    o.statusCode === 'SUCCESS' ? 'Transaksi sudah *BERHASIL / SELESAI*.' :
                    o.statusCode === 'PENDING' ? 'Pembayaran masuk, pesanan sedang *DIPROSES / PENDING*.' :
                    o.statusCode === 'UNPAID' ? 'Pesanan *MENUNGGU PEMBAYARAN* (silakan scan QRIS).' :
                    o.statusCode === 'FAILED' ? 'Transaksi *GAGAL / DIBATALKAN / KADALUARSA*.' :
                    'Status sedang diperbarui.';

                const caption =
                    `\`🔎 ${toBoldSans('STATUS TRANSAKSI Wiboostore')}\`\n\n` +
                    `> ◦ *Invoice :* ${toMono(o.invoiceId)}\n` +
                    `> ◦ *Produk :* ${o.productName || '-'}\n` +
                    `${o.target ? `> ◦ *Tujuan :* ${toMono(o.target)}\n` : ''}` +
                    `> ◦ *Total Bayar :* *${o.totalText || '-'}*\n` +
                    `> ◦ *Metode :* ${o.paymentMethod || '-'}\n` +
                    `> ◦ *Waktu :* ${o.dateText || '-'}\n` +
                    `> ◦ *Status :* ${o.statusIcon} *${o.status}*\n` +
                    `> ◦ *Keterangan :* ${statusExplain}` +
                    `${o.note ? `\n> ◦ *SN / Data Akun :* ${o.note}` : ''}`;

                if (o.statusCode === 'UNPAID' && res.qrisInfo?.qrisBuffer) {
                    await Dinz.sendMessage(m.chat, {
                        image: res.qrisInfo.qrisBuffer,
                        caption: `${caption}\n\n📲 *Scan QRIS di atas untuk menyelesaikan pembayaran!*`
                    }, { quoted: m });
                } else {
                    await sendPpobCard({
                        Dinz, m, botCtx,
                        text: caption,
                        buttons: [
                            { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '🔄 Refresh Status', id: `${usedPrefix}wbcek ${o.invoiceId}` }) },
                            { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '📋 Semua Riwayat', id: `${usedPrefix}wbriwayat` }) }
                        ]
                    });
                }
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal mengecek status pesanan: ${err?.message || err}`);
            }
            return true;
        }

        // ======================== MENU UTAMA Wiboostore ========================
        if (cmd === 'wb' || cmd === 'wiboo' || cmd === 'wiboostore' || cmd === 'ppob' || cmd === 'ppobv1') {
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                const [{ categories, balanceText }, acc] = await Promise.all([
                    wiboo.getCategories(),
                    wiboo.getAccountInfo().catch(() => ({ authenticated: false, balanceText: '-' }))
                ]);

                const saldoShow = acc.authenticated ? acc.balanceText : (balanceText || '-');
                const catLines = categories.map((c, i) =>
                    `> *${i + 1}.* ${buildCategoryEmoji(c.slug)} *${c.title}* — \`${usedPrefix}wbcat ${c.slug}\``
                ).join('\n');

                const caption =
                    `\`🛒 ${toBoldSans('WIBOOSTORE')}\`\n\n` +
                    `> ◦ *Saldo Akun :* *${saldoShow}*\n` +
                    `${acc.authenticated ? `> ◦ *Poin Akun :* ${acc.pointsText}\n` : ''}` +
                    `> ◦ *Pembayaran :* 📲 QRIS & 💰 Saldo Akun\n` +
                    `> ◦ *Mode Tampilan :* ${cfg.buttonMode ? 'Button + Gambar' : 'Teks + Gambar'}\n\n` +
                    `*📂 Kategori Layanan (${categories.length}):*\n` +
                    `${catLines || '> (Kategori tidak ditemukan)'}\n\n` +
                    `*📌 Perintah Cepat:*\n` +
                    `> ◦ \`${usedPrefix}wbsaldo\` — Cek saldo & mutasi akun\n` +
                    `> ◦ \`${usedPrefix}wbriwayat\` — Riwayat & status pesanan\n` +
                    `> ◦ \`${usedPrefix}wbcek <WIB-...>\` — Cek status / QRIS order\n` +
                    `> ◦ \`${usedPrefix}wbmode button/text\` — Toggle mode button`;

                const rows = categories.map((c) => ({
                    title: `${buildCategoryEmoji(c.slug)} ${c.title}`,
                    description: `Lihat daftar produk ${c.title}`,
                    id: `${usedPrefix}wbcat ${c.slug}`
                }));

                await sendPpobCard({
                    Dinz, m, botCtx,
                    text: caption,
                    buttons: [
                        {
                            name: 'single_select',
                            buttonParamsJson: JSON.stringify({
                                title: '📂 Pilih Kategori Wiboostore',
                                sections: [{ title: 'Kategori Layanan Wiboostore', rows }]
                            })
                        },
                        { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: `💰 Saldo (${saldoShow})`, id: `${usedPrefix}wbsaldo` }) },
                        { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '📋 Riwayat & Status', id: `${usedPrefix}wbriwayat` }) }
                    ]
                });
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal membuka Wiboostore: ${err?.message || err}`);
            }
            return true;
        }

        // ======================== BROWSE KATEGORI / SUB-PRODUK / VARIAN ========================
        if (cmd === 'wbcat' || cmd === 'wbprod' || cmd === 'ppobcat' || cmd === 'ppobproduk') {
            const slug = String(args[0] || '').trim();
            const page = Math.max(1, parseInt(args[1], 10) || 1);
            if (!slug) return Reply(`📂 Masukkan slug kategori/produk! Contoh: \`${usedPrefix}ppob\``);

            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                const data = await wiboo.browseSlug(slug);

                // Jika punya daftar varian harga langsung -> tampilkan daftar varian!
                if (data.variants.length > 0) {
                    const perPage = 20;
                    const totalPages = Math.max(1, Math.ceil(data.variants.length / perPage));
                    const curPage = Math.min(page, totalPages);
                    const slice = data.variants.slice((curPage - 1) * perPage, curPage * perPage);

                    const varLines = slice.map((v, idx) => {
                        const num = (curPage - 1) * perPage + idx + 1;
                        const pTxt = wiboo.formatRupiah(displayPrice(v.price));
                        return `> *${num}.* ${v.name}\n> 💵 *${pTxt}* • ID: \`${v.id}\``;
                    }).join('\n');

                    const caption =
                        `\`🏷️ ${toBoldSans(data.title || slug)}\`\n` +
                        `> ◦ *Total Varian :* ${data.variants.length} (Hal ${curPage}/${totalPages})\n` +
                        `> ◦ *Pembayaran :* ${data.hasQrisOption ? '📲 QRIS' : ''}${data.hasQrisOption && data.hasWalletOption ? ' & ' : ''}${data.hasWalletOption ? '💰 Saldo' : ''}\n\n` +
                        `${varLines}\n\n` +
                        `> 💡 Beli cepat: \`${usedPrefix}wbvar ${slug} <ID_VARIAN>\`\n` +
                        `${totalPages > 1 ? `> 📄 Halaman lain: \`${usedPrefix}wbcat ${slug} ${curPage < totalPages ? curPage + 1 : 1}\`` : ''}`;

                    const rows = slice.map((v) => ({
                        title: `${v.name.slice(0, 60)}`,
                        description: `${wiboo.formatRupiah(displayPrice(v.price))}${v.description ? ' • ' + v.description.slice(0, 45) : ''}`,
                        id: `${usedPrefix}wbvar ${slug} ${v.id}`
                    }));

                    const buttons = [
                        {
                            name: 'single_select',
                            buttonParamsJson: JSON.stringify({
                                title: `🛒 Pilih Varian (${curPage}/${totalPages})`,
                                sections: [{ title: data.title || slug, rows }]
                            })
                        }
                    ];
                    if (curPage < totalPages) {
                        buttons.push({
                            name: 'quick_reply',
                            buttonParamsJson: JSON.stringify({ display_text: `➡️ Halaman ${curPage + 1}`, id: `${usedPrefix}wbcat ${slug} ${curPage + 1}` })
                        });
                    }
                    buttons.push({
                        name: 'quick_reply',
                        buttonParamsJson: JSON.stringify({ display_text: '🔙 Menu PPOB', id: `${usedPrefix}wb` })
                    });

                    await sendPpobCard({ Dinz, m, botCtx, text: caption, buttons });
                    await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                    return true;
                }

                // Jika berupa daftar sub-kategori / produk -> tampilkan daftar produk!
                if (data.subItems.length > 0) {
                    const perPage = 25;
                    const totalPages = Math.max(1, Math.ceil(data.subItems.length / perPage));
                    const curPage = Math.min(page, totalPages);
                    const slice = data.subItems.slice((curPage - 1) * perPage, curPage * perPage);

                    const itemLines = slice.map((p, idx) => {
                        const num = (curPage - 1) * perPage + idx + 1;
                        return `> *${num}.* ${p.name} — \`${usedPrefix}wbcat ${p.slug}\``;
                    }).join('\n');

                    const caption =
                        `\`📦 ${toBoldSans(data.title || slug)}\`\n` +
                        `> ◦ *Total Produk :* ${data.subItems.length} (Hal ${curPage}/${totalPages})\n\n` +
                        `${itemLines}\n\n` +
                        `${totalPages > 1 ? `> 📄 Halaman berikutnya: \`${usedPrefix}wbcat ${slug} ${curPage < totalPages ? curPage + 1 : 1}\`` : '> 💡 Pilih produk lewat tombol atau ketik perintah di atas.'}`;

                    const rows = slice.map((p) => ({
                        title: p.name.slice(0, 65),
                        description: `Buka daftar harga ${p.name}`,
                        id: `${usedPrefix}wbcat ${p.slug}`
                    }));

                    const buttons = [
                        {
                            name: 'single_select',
                            buttonParamsJson: JSON.stringify({
                                title: `📦 Pilih Produk (${curPage}/${totalPages})`,
                                sections: [{ title: data.title || slug, rows }]
                            })
                        }
                    ];
                    if (curPage < totalPages) {
                        buttons.push({
                            name: 'quick_reply',
                            buttonParamsJson: JSON.stringify({ display_text: `➡️ Halaman ${curPage + 1}`, id: `${usedPrefix}wbcat ${slug} ${curPage + 1}` })
                        });
                    }
                    buttons.push({
                        name: 'quick_reply',
                        buttonParamsJson: JSON.stringify({ display_text: '🔙 Menu PPOB', id: `${usedPrefix}wb` })
                    });

                    await sendPpobCard({ Dinz, m, botCtx, text: caption, buttons });
                    await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                    return true;
                }

                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Belum ada produk/varian tersedia di kategori *${slug}*.`);
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal memuat kategori *${slug}*: ${err?.message || err}`);
            }
        }

        // ======================== PILIH VARIAN -> INPUT TUJUAN / PILIH METODE BAYAR ========================
        if (cmd === 'wbvar' || cmd === 'wbbeli' || cmd === 'ppobvarian' || cmd === 'ppobbeli') {
            const slug = String(args[0] || '').trim();
            const variantId = String(args[1] || '').trim();
            const inlineTarget = args.slice(2).join(' ').trim();

            if (!slug || !variantId) {
                return Reply(
                    `🛒 *Cara Beli Wiboostore*\n` +
                    `> ◦ Ketik \`${usedPrefix}ppob\` untuk pilih dari katalog\n` +
                    `> ◦ Atau langsung: \`${usedPrefix}wbbeli <slug> <id_varian> [data_tujuan]\``
                );
            }

            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                const data = await wiboo.browseSlug(slug);
                const variant = data.variants.find((v) => String(v.id) === variantId);
                if (!variant) {
                    await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                    return Reply(`❌ Varian ID \`${variantId}\` tidak ditemukan pada produk *${slug}*.`);
                }

                const fields = variant.checkoutFields || [];
                // Jika tidak butuh input tujuan (misal App Premium) ATAU user sudah isi inline target
                if (fields.length === 0 || inlineTarget) {
                    const mapped = mapUserInputToFields(fields, inlineTarget);
                    if (mapped.ok) {
                        setUserSession(m, {
                            step: 'choose_payment',
                            slug,
                            variant,
                            fieldValues: mapped.values
                        });
                        await showPaymentChoiceCard({ Dinz, m, botCtx, sess: getUserSession(m), usedPrefix, isCreator });
                        await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                        return true;
                    }
                }

                // Butuh input tujuan (misal User ID Game / Zone ID / Nomor HP)
                setUserSession(m, {
                    step: 'awaiting_target',
                    slug,
                    variant,
                    fieldValues: {}
                });

                const sampleInput = fields.map((f) => `<${f.label || f.name}>`).join(fields.length > 1 ? ' | ' : '');
                const caption =
                    `\`📝 ${toBoldSans('MASUKKAN DATA TUJUAN')}\`\n\n` +
                    `> ◦ *Produk :* ${variant.name}\n` +
                    `> ◦ *Harga :* *${wiboo.formatRupiah(displayPrice(variant.price))}*\n` +
                    `${variant.description ? `> ◦ *Info :* ${variant.description}\n` : ''}\n` +
                    `*Data yang diperlukan:*\n${buildRequiredFieldsGuide(fields)}\n\n` +
                    `👉 *Langsung balas chat ini dengan data tujuan kamu:*\n` +
                    `Contoh: \`${sampleInput}\`\n` +
                    `_(Atau ketik \`batal\` untuk membatalkan)_`;

                await sendPpobCard({
                    Dinz, m, botCtx,
                    text: caption,
                    buttons: [
                        { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '❌ Batal', id: `${usedPrefix}wbbatal` }) }
                    ]
                });
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal membuka detail produk: ${err?.message || err}`);
            }
            return true;
        }

        // ======================== EKSEKUSI PEMBAYARAN (QRIS / SALDO) ========================
        if (cmd === 'wbpay' || cmd === 'ppobpay') {
            const methodRaw = String(args[0] || '').toLowerCase();
            const isWallet = ['saldo', 'wallet', 'balance'].includes(methodRaw);
            const isQris = ['qris', 'tripay'].includes(methodRaw);
            if (!isWallet && !isQris) {
                return Reply(`💳 Pilih metode pembayaran:\n• \`${usedPrefix}wbpay qris\`\n• \`${usedPrefix}wbpay saldo\``);
            }

            const sess = getUserSession(m);
            if (!sess || !sess.variant) {
                return Reply(`⚠️ Belum ada produk yang dipilih atau sesi sudah expired.\nSilakan mulai dari \`${usedPrefix}ppob\`.`);
            }

            if (isWallet && !isCreator && !cfg.allowUserWallet) {
                return Reply(`🔒 Pembayaran via *Saldo Akun Wiboostore* hanya untuk *Owner*.\nSilakan pilih pembayaran *QRIS* dengan \`${usedPrefix}wbpay qris\`.`);
            }

            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                if (isWallet) {
                    const acc = await wiboo.getAccountInfo({ bypassCache: true });
                    if (!acc.authenticated) {
                        return Reply(`❌ ${acc.error || 'Akun Wiboostore belum login.'}`);
                    }
                    if (acc.balance < sess.variant.price) {
                        await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                        return Reply(
                            `❌ *Saldo Akun Wiboostore Tidak Cukup!*\n` +
                            `> ◦ *Saldo Kamu :* *${acc.balanceText}*\n` +
                            `> ◦ *Harga Produk :* *${sess.variant.priceText}*\n` +
                            `> 💡 Silakan isi saldo di Wiboostore atau bayar pakai *QRIS* (\`${usedPrefix}wbpay qris\`).`
                        );
                    }
                }

                const res = await wiboo.checkoutProduct({
                    productSlug: sess.slug,
                    variantId: sess.variant.id,
                    paymentMethod: isWallet ? 'wallet' : 'tripay',
                    fieldValues: sess.fieldValues || {}
                });

                clearUserSession(m);

                if (!res.success) {
                    await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                    return Reply(`❌ *Transaksi Gagal:*\n> ${res.error || 'Terjadi kesalahan saat checkout.'}`);
                }

                // === HASIL PEMBAYARAN QRIS ===
                if (res.paymentMethod === 'tripay') {
                    const caption =
                        `\`📲 ${toBoldSans('INVOICE QRIS Wiboostore')}\`\n\n` +
                        `> ◦ *Invoice :* ${toMono(res.invoiceId || '-')}\n` +
                        `> ◦ *Produk :* ${sess.variant.name}\n` +
                        `> ◦ *Total Bayar :* *${res.amountText || sess.variant.priceText}*\n` +
                        `> ◦ *Status :* ⏳ *${res.status || 'Menunggu Bayar'}*\n\n` +
                        `✅ *Scan QRIS ini sekarang.* Bot akan memantau status otomatis & memberi notif begitu *Sukses*!\n` +
                        `> Cek manual kapan saja: \`${usedPrefix}wbcek ${res.invoiceId || ''}\``;

                    if (res.qrisBuffer) {
                        await Dinz.sendMessage(m.chat, { image: res.qrisBuffer, caption }, { quoted: m });
                    } else if (res.qrisUrl) {
                        await Dinz.sendMessage(m.chat, { image: { url: res.qrisUrl }, caption }, { quoted: m });
                    } else {
                        await Reply(`${caption}\n> 🔗 Link QRIS: ${res.paymentPageUrl || '-'}`);
                    }

                    if (res.invoiceId) {
                        startAutoStatusWatcher(Dinz, m.chat, res.invoiceId, m.key);
                    }
                    await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                    return true;
                }

                // === HASIL PEMBAYARAN SALDO AKUN ===
                const accAfter = await wiboo.getAccountInfo({ bypassCache: true }).catch(() => null);
                const badge = wiboo.normalizeStatusBadge(res.status);
                const caption =
                    `\`${badge.icon} ${toBoldSans('CHECKOUT SALDO Wiboostore')}\`\n\n` +
                    `> ◦ *Invoice :* ${toMono(res.invoiceId || '-')}\n` +
                    `> ◦ *Produk :* ${res.productName || sess.variant.name}\n` +
                    `${res.target ? `> ◦ *Tujuan :* ${toMono(res.target)}\n` : ''}` +
                    `> ◦ *Total :* *${res.amountText || sess.variant.priceText}*\n` +
                    `> ◦ *Metode :* 💰 Saldo Akun\n` +
                    `> ◦ *Status :* ${badge.icon} *${badge.label}*` +
                    `${res.note ? `\n> ◦ *SN / Detail :* ${res.note}` : ''}` +
                    `${accAfter?.authenticated ? `\n> ◦ *Sisa Saldo :* *${accAfter.balanceText}*` : ''}`;

                await sendPpobCard({
                    Dinz, m, botCtx,
                    text: caption,
                    buttons: [
                        ...(res.invoiceId ? [{ name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '🔄 Cek Status', id: `${usedPrefix}wbcek ${res.invoiceId}` }) }] : []),
                        { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '🛒 Beli Lagi', id: `${usedPrefix}wb` }) }
                    ]
                });

                if (res.invoiceId && badge.code !== 'SUCCESS' && badge.code !== 'FAILED') {
                    startAutoStatusWatcher(Dinz, m.chat, res.invoiceId, m.key);
                }
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal memproses pembayaran: ${err?.message || err}`);
            }
            return true;
        }

        return false;
    }
};
