/**
 * Meldapay OTP Nokos - Menu Pembeli (Saldo Per-User + ProfileNokos + Deposit Langsung ke Akun Nokos)
 * - Setiap user memiliki saldo Nokos masing-masing (default Rp0) tersimpan permanen di data/nokos-users.json
 * - Deposit user (.deponokos) langsung masuk ke akun Nokos Meldapay kita -> auto-polling -> otomatis masuk ke profilenokos user!
 * - .profilenokos tampil lengkap dalam bentuk teks bersih (tanpa gambar)
 * - Beli nokos memakai saldo profilenokos + Auto-OTP realtime + Auto-Refund kembali ke profilenokos jika batal/expired
 */

const axios = require('axios');
const moment = require('moment-timezone');
const dg = require('../../services/digiflazz');
const nokos = require('../../services/nokos-meldapay');
const { toBoldSans } = require('../../utils/formatter');

const NOKOS_SESSIONS = (global._NOKOS_SESSIONS = global._NOKOS_SESSIONS || new Map());
const NOKOS_LOCKS = (global._NOKOS_LOCKS = global._NOKOS_LOCKS || new Set());

function sessKey(m) {
    return `${m?.chat || ''}:${dg.normalizeUserKey(m?.sender || '')}`;
}

function fmtDate(ts) {
    if (!ts) return '-';
    return moment(ts).tz(global.timezone || 'Asia/Jakarta').format('DD/MM/YYYY HH:mm [WIB]');
}

async function notifyUserDepositPaid(Dinz, rec, creditAmount, newBalance) {
    const notifText =
        `\`✅ ${toBoldSans('DEPOSIT NOKOS BERHASIL!')}\`\n\n` +
        `> ◦ *ID Deposit :* \`${rec.id}\`\n` +
        `> ◦ *Username :* ${rec.username}\n` +
        `> ◦ *Saldo Masuk :* +*${dg.formatRupiah(creditAmount)}*\n` +
        `> ◦ *Saldo Nokos Sekarang :* *${dg.formatRupiah(newBalance)}*\n\n` +
        `🎉 Saldo otomatis masuk ke *Profile Nokos* kamu! Sekarang kamu sudah bisa membeli Nokos via \`.nokos\` atau cek profil via \`.profilenokos\`.`;

    const targets = new Set([rec.chatJid, rec.userJid].filter(Boolean));
    for (const jid of targets) {
        await Dinz.sendMessage(jid, { text: notifText }).catch(() => {});
    }
}

async function executeNokosPurchase({ Dinz, m, botCtx, service, country, provider, modalPrice, sellPrice, paymentMethod, usedPrefix = '.' }) {
    const res = await nokos.createOrder({ service, country, provider, qty: 1 });
    const orders = Array.isArray(res.orders) ? res.orders : [];
    if (!orders.length) {
        throw new Error('Provider tidak mengembalikan nomor (stok habis).');
    }

    const first = orders[0];
    const rec = nokos.saveOrderRecord({
        id: first.id,
        phone: first.phone,
        service,
        country,
        provider,
        modalPrice: Number(res.charged || modalPrice),
        sellPrice,
        status: 'waiting',
        buyerJid: m.sender,
        buyerName: m.pushName || 'User',
        chatJid: m.chat,
        paymentMethod
    });

    const msgText =
        `\`📱 ${toBoldSans('NOMOR NOKOS SIAP DIPAKAI')}\`\n\n` +
        `> ◦ *ID Order :* \`${rec.id}\`\n` +
        `> ◦ *Nomor :* \`${rec.phone}\`\n` +
        `> ◦ *Layanan :* ${service.toUpperCase()} (${country})\n` +
        `> ◦ *Harga :* *${dg.formatRupiah(sellPrice)}*\n` +
        `> ◦ *Status :* ⏳ Menunggu SMS OTP...\n\n` +
        `> ✅ *AUTO-OTP AKTIF!* Begitu SMS masuk, kode OTP langsung dikirim otomatis ke chat ini.`;

    await nokos.sendNokosCard({
        Dinz, m, botCtx,
        text: msgText,
        buttons: [
            { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '🔄 Cek OTP', id: `${usedPrefix}ceknokos ${rec.id}` }) },
            { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '❌ Batalkan Nomor', id: `${usedPrefix}batalnokos ${rec.id}` }) },
            { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '👤 Profile Nokos', id: `${usedPrefix}profilenokos` }) }
        ]
    });

    // Jalankan auto-poller OTP realtime setiap 6 detik
    nokos.startOtpAutoPoller({
        orderId: rec.id,
        onOtp: async (d) => {
            nokos.markUserOrderOtpSuccess(rec.buyerJid);
            await Dinz.sendMessage(rec.chatJid || m.chat, {
                text:
                    `\`✅ ${toBoldSans('KODE OTP DITERIMA!')}\`\n\n` +
                    `> ◦ *ID Order :* \`${rec.id}\`\n` +
                    `> ◦ *Nomor :* \`${d.phone || rec.phone}\`\n` +
                    `> ◦ *Layanan :* ${d.service || rec.service}\n` +
                    `> ◦ *KODE OTP :* *\`${d.otp}\`*`
            }).catch(() => {});
        },
        onFinalFailed: async (d) => {
            const cur = nokos.getOrderRecord(rec.id);
            let refundNote = '';
            if (cur && !cur.refunded && cur.buyerJid && cur.paymentMethod === 'saldo_nokos') {
                try {
                    const newBal = nokos.addNokosBalance(cur.buyerJid, cur.sellPrice, { type: 'refund', pushName: cur.buyerName });
                    nokos.updateOrderRecord(rec.id, { refunded: true });
                    refundNote = `\n> 💰 Dana *${dg.formatRupiah(cur.sellPrice)}* otomatis dikembalikan ke *Profile Nokos* kamu (Saldo: *${dg.formatRupiah(newBal)}*).`;
                } catch (_) {}
            }
            await Dinz.sendMessage(rec.chatJid || m.chat, {
                text:
                    `⚠️ *Order Nokos \`${rec.id}\` ${String(d.status || 'refunded').toUpperCase()}*\n` +
                    `> Nomor \`${rec.phone}\` tidak menerima SMS / dibatalkan.${refundNote}`
            }).catch(() => {});
        }
    });

    return rec;
}

module.exports = {
    name: 'nokos-shop',
    category: 'nokos',
    menuCommands: [
        'nokos', 'profilenokos', 'deponokos', 'cekdeponokos', 'bataldeponokos',
        'belinokos', 'layanannokos', 'negaranokos',
        'ceknokos', 'batalnokos', 'riwayatnokos'
    ],
    commands: [
        'nokos', 'profilenokos', 'profilnokos', 'akunnokos',
        'deponokos', 'topupnokos', 'isnokos', 'isiulangnokos',
        'cekdeponokos', 'bataldeponokos',
        'belinokos', 'layanannokos', 'negaranokos',
        'ceknokos', 'batalnokos', 'riwayatnokos'
    ],

    async execute(ctx) {
        const { Dinz, m, command, args, isCreator, Reply, usedPrefix = '.', botCtx } = ctx;
        const cmd = String(command || '').toLowerCase();
        const st = nokos.getSettings();

        // 0. PROFILE NOKOS (TEKS SAJA, TANPA IMAGE)
        if (['profilenokos', 'profilnokos', 'akunnokos'].includes(cmd)) {
            const sub = String(args[0] || '').toLowerCase();
            if (sub === 'nama' || sub === 'setnama' || sub === 'username') {
                const newName = args.slice(1).join(' ').trim();
                if (!newName) {
                    return Reply(`✏️ Format ganti username: \`${usedPrefix}profilenokos nama <username_baru>\``);
                }
                const updated = nokos.setNokosUsername(m.sender, newName);
                return Reply(`✅ Username Profile Nokos berhasil diubah menjadi *${updated.username}*!`);
            }

            const user = nokos.getNokosUser(m.sender, m.pushName || 'User');
            const recentDeps = nokos.listUserDeposits(m.sender, 3);
            const recentOrders = nokos.listOrders({ buyerJid: m.sender, limit: 3 });

            const depLines = recentDeps.length
                ? recentDeps.map((d, i) => `> ${i + 1}. \`${d.id}\` • ${dg.formatRupiah(d.amount)} [${String(d.status).toUpperCase()}]`).join('\n')
                : '> _Belum ada riwayat deposit._';

            const ordLines = recentOrders.length
                ? recentOrders.map((o, i) => `> ${i + 1}. \`${o.id}\` • ${String(o.service || '-').toUpperCase()} (${String(o.status).toUpperCase()})${o.otp ? ` • OTP: \`${o.otp}\`` : ''}`).join('\n')
                : '> _Belum ada riwayat pembelian._';

            const profileText =
                `\`👤 ${toBoldSans('PROFILE AKUN NOKOS')}\`\n\n` +
                `*📋 Informasi Akun:*\n` +
                `> ◦ *Username :* ${user.username}\n` +
                `> ◦ *ID / Nomor :* \`${user.userKey}\`\n` +
                `> ◦ *Status Akun :* ${user.balance > 0 ? '🟢 Aktif (Siap Beli)' : '🟡 Saldo Kosong (Perlu Deposit)'}\n` +
                `> ◦ *Terdaftar :* ${fmtDate(user.registeredAt)}\n` +
                `> ◦ *Aktivitas Terakhir :* ${fmtDate(user.lastActiveAt)}\n\n` +
                `*💰 Ringkasan Saldo & Transaksi:*\n` +
                `> ◦ *Saldo Nokos :* *${dg.formatRupiah(user.balance)}*\n` +
                `> ◦ *Total Deposit :* ${dg.formatRupiah(user.totalDeposit)}\n` +
                `> ◦ *Total Belanja :* ${dg.formatRupiah(user.totalSpent)}\n` +
                `> ◦ *Total Refund :* ${dg.formatRupiah(user.totalRefunded)}\n` +
                `> ◦ *Total Order :* ${user.totalOrders}x (OTP Sukses: ${user.totalOtpSuccess}x)\n\n` +
                `*💳 3 Deposit Terakhir:*\n${depLines}\n\n` +
                `*📱 3 Order Nokos Terakhir:*\n${ordLines}\n\n` +
                `*⚡ Perintah Cepat:*\n` +
                `> ◦ Isi Saldo : \`${usedPrefix}deponokos <nominal>\` (cth: \`${usedPrefix}deponokos 10000\`)\n` +
                `> ◦ Beli Nokos : \`${usedPrefix}nokos\` atau \`${usedPrefix}belinokos wa indonesia\`\n` +
                `> ◦ Ganti Nama : \`${usedPrefix}profilenokos nama <nama_baru>\``;

            // Wajib teks saja (tanpa gambar) sesuai permintaan
            return Reply(profileText);
        }

        // 0B. DEPOSIT SALDO NOKOS USER (LANGSUNG MASUK KE AKUN NOKOS MELDAPAY -> AUTO KREDIT KE PROFILENOKOS)
        if (['deponokos', 'topupnokos', 'isnokos', 'isiulangnokos'].includes(cmd)) {
            const rawNom = args.join('').trim();
            const amount = dg.parseRupiah(rawNom);
            if (!Number.isFinite(amount) || amount < 1000) {
                return Reply(
                    `\`💳 ${toBoldSans('DEPOSIT SALDO NOKOS')}\`\n\n` +
                    `> ◦ *Format :* \`${usedPrefix}deponokos <nominal>\`\n` +
                    `> ◦ *Minimal :* Rp1.000 (atau sesuai ketentuan QRIS)\n` +
                    `> ◦ *Contoh :* \`${usedPrefix}deponokos 5000\` atau \`${usedPrefix}deponokos 10k\`\n\n` +
                    `_Pembayaran QRIS langsung masuk ke sistem Nokos. Begitu lunas, saldo otomatis masuk ke Profile Nokos kamu!_`
                );
            }

            const user = nokos.getNokosUser(m.sender, m.pushName || 'User');
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                const d = await nokos.createDeposit(amount);
                const depId = String(d.id || '').trim();
                if (!depId) throw new Error('Server Nokos tidak mengembalikan ID deposit.');

                const rec = nokos.saveUserDepositRecord({
                    id: depId,
                    userJid: m.sender,
                    chatJid: m.chat,
                    username: user.username,
                    amount: Number(d.amount || amount),
                    totalPay: Number(d.total_pay || d.amount || amount),
                    fee: Number(d.fee || 0),
                    payUrl: d.pay_url || '',
                    status: 'pending'
                });

                const cap =
                    `\`⚡ ${toBoldSans('DEPOSIT SALDO NOKOS (QRIS OTOMATIS)')}\`\n\n` +
                    `> ◦ *ID Deposit :* \`${rec.id}\`\n` +
                    `> ◦ *Username :* ${user.username}\n` +
                    `> ◦ *Saldo Diterima :* *${dg.formatRupiah(rec.amount)}*\n` +
                    `> ◦ *Total Bayar :* *${dg.formatRupiah(rec.totalPay)}* (Fee ${dg.formatRupiah(rec.fee)})\n` +
                    `${rec.payUrl ? `> ◦ *Link Bayar :* ${rec.payUrl}\n` : ''}` +
                    `\n> ✅ *AUTO-DETEKSI AKTIF!* Scan QRIS di atas. Begitu pembayaran diterima, saldo otomatis masuk ke \`${usedPrefix}profilenokos\` kamu!\n` +
                    `> 🔎 Cek manual: \`${usedPrefix}cekdeponokos ${rec.id}\` | Batal: \`${usedPrefix}bataldeponokos ${rec.id}\``;

                let sentQr = false;
                if (d.qris_url) {
                    const img = await axios.get(d.qris_url, {
                        responseType: 'arraybuffer',
                        timeout: 15000,
                        headers: { 'User-Agent': 'Mozilla/5.0' }
                    }).then((r) => (r.status === 200 && r.data?.byteLength > 200 ? Buffer.from(r.data) : null)).catch(() => null);
                    if (img) {
                        await Dinz.sendMessage(m.chat, { image: img, caption: cap }, { quoted: m });
                        sentQr = true;
                    }
                }
                if (!sentQr) {
                    await Reply(cap);
                }

                nokos.startDepositAutoPoller({
                    depId: rec.id,
                    onPaid: async (info) => {
                        const resCredit = nokos.creditUserDepositOnce(rec.id, info?.amount || rec.amount);
                        if (resCredit.ok) {
                            await notifyUserDepositPaid(Dinz, resCredit.record, resCredit.creditAmount, resCredit.balance);
                        }
                    },
                    onExpired: async () => {
                        nokos.updateUserDepositRecord(rec.id, { status: 'expired' });
                        await Dinz.sendMessage(rec.chatJid || m.chat, {
                            text: `⌛ Deposit Nokos \`${rec.id}\` telah kedaluwarsa / dibatalkan.`
                        }).catch(() => {});
                    }
                });

                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal membuat deposit Nokos:\n> ${err?.message || err}`);
            }
            return true;
        }

        // 0C. CEK STATUS DEPOSIT NOKOS USER
        if (cmd === 'cekdeponokos') {
            const depId = String(args[0] || '').trim();
            if (!depId) return Reply(`🔎 Format: \`${usedPrefix}cekdeponokos <ID_DEPOSIT>\``);
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                const d = await nokos.getDepositStatus(depId);
                const status = String(d.status || 'pending').toLowerCase();
                const rec = nokos.getUserDepositRecord(depId);
                let extra = '';
                if (status === 'paid' && rec) {
                    const resCredit = nokos.creditUserDepositOnce(depId, d.amount || rec.amount);
                    if (resCredit.ok) {
                        extra = `\n> 💰 Saldo +*${dg.formatRupiah(resCredit.creditAmount)}* berhasil masuk ke Profile Nokos (Saldo: *${dg.formatRupiah(resCredit.balance)}*)!`;
                    } else if (resCredit.reason === 'already_credited') {
                        extra = `\n> ✅ Saldo sudah masuk sebelumnya (Saldo: *${dg.formatRupiah(resCredit.balance)}*).`;
                    }
                } else if (rec && ['expired', 'canceled'].includes(status)) {
                    nokos.updateUserDepositRecord(depId, { status });
                }
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                return Reply(
                    `\`💳 ${toBoldSans('STATUS DEPOSIT NOKOS')}\`\n\n` +
                    `> ◦ *ID Deposit :* \`${depId}\`\n` +
                    `> ◦ *Nominal :* ${dg.formatRupiah(d.amount || rec?.amount || 0)}\n` +
                    `> ◦ *Status :* *${status.toUpperCase()}*${extra}`
                );
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal cek deposit \`${depId}\`: ${err?.message || err}`);
            }
        }

        // 0D. BATALKAN DEPOSIT NOKOS USER
        if (cmd === 'bataldeponokos') {
            const depId = String(args[0] || '').trim();
            if (!depId) return Reply(`❌ Format: \`${usedPrefix}bataldeponokos <ID_DEPOSIT>\``);
            const rec = nokos.getUserDepositRecord(depId);
            if (rec && !isCreator && rec.userKey !== dg.normalizeUserKey(m.sender)) {
                return Reply('❌ Kamu hanya bisa membatalkan deposit milikmu sendiri.');
            }
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                await nokos.cancelDeposit(depId);
                if (rec) nokos.updateUserDepositRecord(depId, { status: 'canceled' });
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                return Reply(`✅ Deposit Nokos \`${depId}\` berhasil dibatalkan.`);
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal membatalkan deposit \`${depId}\`: ${err?.message || err}`);
            }
        }

        // 1. CEK OTP MANUAL (.ceknokos <ID>)
        if (cmd === 'ceknokos') {
            const id = String(args[0] || '').trim();
            if (!id) return Reply(`🔎 Format: \`${usedPrefix}ceknokos <ID_ORDER>\``);
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                const d = await nokos.getOrderStatus(id);
                nokos.updateOrderRecord(id, { status: d.status, otp: d.otp || '' });
                await nokos.sendNokosCard({
                    Dinz, m, botCtx,
                    text:
                        `\`📱 ${toBoldSans('STATUS ORDER NOKOS')}\`\n\n` +
                        `> ◦ *ID :* \`${d.id || id}\`\n` +
                        `> ◦ *Nomor :* \`${d.phone || '-'}\`\n` +
                        `> ◦ *Layanan :* ${d.service || '-'} (${d.country || '-'})\n` +
                        `> ◦ *Status :* *${String(d.status || '-').toUpperCase()}*\n` +
                        `${d.otp ? `> ◦ *KODE OTP :* *\`${d.otp}\`*\n` : ''}` +
                        `${d.status === 'waiting' ? `> ◦ *Bisa Batal Dalam :* ${d.cancel_in || 0} detik` : ''}`,
                    buttons: [
                        ...(d.status === 'waiting'
                            ? [
                                { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '🔄 Refresh OTP', id: `${usedPrefix}ceknokos ${id}` }) },
                                { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '❌ Batalkan', id: `${usedPrefix}batalnokos ${id}` }) }
                            ]
                            : []),
                        { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '📱 Menu Nokos', id: `${usedPrefix}nokos` }) }
                    ]
                });
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal cek nokos: ${err?.message || err}`);
            }
            return true;
        }

        // 2. BATALKAN ORDER (.batalnokos <ID>)
        if (cmd === 'batalnokos') {
            const id = String(args[0] || '').trim();
            if (!id) return Reply(`❌ Format: \`${usedPrefix}batalnokos <ID_ORDER>\``);
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                const d = await nokos.cancelOrder(id);
                nokos.stopOtpAutoPoller(id);
                const rec = nokos.getOrderRecord(id);
                let refundText = '';
                if (rec && !rec.refunded && rec.buyerJid && rec.paymentMethod === 'saldo_nokos') {
                    const newBal = nokos.addNokosBalance(rec.buyerJid, rec.sellPrice, { type: 'refund', pushName: rec.buyerName });
                    nokos.updateOrderRecord(id, { status: 'refunded', refunded: true });
                    refundText = `\n> 💰 Dana *${dg.formatRupiah(rec.sellPrice)}* dikembalikan ke *Profile Nokos* kamu (Saldo: *${dg.formatRupiah(newBal)}*).`;
                } else {
                    nokos.updateOrderRecord(id, { status: d.status || 'refunded' });
                }
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                return Reply(`✅ Order Nokos \`${id}\` berhasil dibatalkan.${refundText}`);
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal membatalkan order \`${id}\`:\n> ${err?.message || err}`);
            }
        }

        // 3. RIWAYAT NOKOS (.riwayatnokos)
        if (cmd === 'riwayatnokos') {
            const rows = nokos.listOrders({ buyerJid: m.sender, limit: 10 });
            if (!rows.length) return Reply(`📋 Kamu belum pernah membeli Nokos.\n> Cek profil: \`${usedPrefix}profilenokos\` atau mulai di \`${usedPrefix}nokos\``);
            const lines = rows.map((o, i) =>
                `> *${i + 1}.* \`${o.id}\` • \`${o.phone}\` [${String(o.status).toUpperCase()}]${o.otp ? ` • OTP: \`${o.otp}\`` : ''}`
            ).join('\n');
            await nokos.sendNokosCard({
                Dinz, m, botCtx,
                text: `\`📋 ${toBoldSans('RIWAYAT NOKOS KAMU')}\`\n\n${lines}`,
                buttons: [
                    { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '👤 Profile Nokos', id: `${usedPrefix}profilenokos` }) },
                    { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '📱 Menu Nokos', id: `${usedPrefix}nokos` }) }
                ]
            });
            return true;
        }

        // 4. DAFTAR LAYANAN (.layanannokos)
        if (cmd === 'layanannokos') {
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                const list = await nokos.getServices();
                const slice = list.slice(0, 15);
                const textOut = st.buttonMode
                    ? `\`📱 ${toBoldSans('DAFTAR LAYANAN NOKOS')}\`\n> Total ${list.length} layanan tersedia. Pilih di bawah untuk cek harga Indonesia.`
                    : `\`📱 ${toBoldSans('DAFTAR LAYANAN NOKOS')}\`\n\n` +
                      slice.map((s, i) => `> *${i + 1}.* ${s.name} (\`${s.code}\`)`).join('\n') +
                      `\n\n> Beli: \`${usedPrefix}belinokos <kode> indonesia\``;
                const rows = slice.map((s) => ({
                    title: `${String(s.name || s.code).slice(0, 16)} (${s.code})`.slice(0, 24),
                    description: `Cek stok & harga ${s.name} (ID)`.slice(0, 60),
                    id: `${usedPrefix}belinokos ${s.code} indonesia`
                }));
                await nokos.sendNokosCard({
                    Dinz, m, botCtx,
                    text: textOut,
                    buttons: [
                        { name: 'single_select', buttonParamsJson: JSON.stringify({ title: '📱 Pilih Layanan', sections: [{ title: 'Layanan OTP', rows }] }) },
                        { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '🌍 Pilih Negara', id: `${usedPrefix}negaranokos` }) },
                        { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '📱 Menu Nokos', id: `${usedPrefix}nokos` }) }
                    ]
                });
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal memuat layanan: ${err?.message || err}`);
            }
            return true;
        }

        // 5. DAFTAR NEGARA (.negaranokos)
        if (cmd === 'negaranokos') {
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                const list = await nokos.getCountries();
                const slice = list.slice(0, 25);
                const textOut = st.buttonMode
                    ? `\`🌍 ${toBoldSans('DAFTAR NEGARA NOKOS')}\`\n> Total ${list.length} negara tersedia. Pilih negara di bawah untuk WhatsApp.`
                    : `\`🌍 ${toBoldSans('DAFTAR NEGARA NOKOS')}\`\n\n` +
                      slice.map((c, i) => `> *${i + 1}.* ${c.flag || '🏳️'} ${c.name} (\`${c.key}\`)`).join('\n') +
                      `\n\n> Beli: \`${usedPrefix}belinokos wa <key_negara>\``;
                const rows = slice.map((c) => ({
                    title: `${c.flag || '🌍'} ${c.name}`,
                    description: `Key: ${c.key} • Cek harga WhatsApp`,
                    id: `${usedPrefix}belinokos wa ${c.key}`
                }));
                await nokos.sendNokosCard({
                    Dinz, m, botCtx,
                    text: textOut,
                    buttons: [
                        { name: 'single_select', buttonParamsJson: JSON.stringify({ title: '🌍 Pilih Negara', sections: [{ title: 'Negara OTP', rows }] }) },
                        { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '📱 Menu Nokos', id: `${usedPrefix}nokos` }) }
                    ]
                });
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal memuat negara: ${err?.message || err}`);
            }
            return true;
        }

        // 6. BELI NOKOS (.belinokos <service> [country] [provider] [pay])
        if (cmd === 'belinokos') {
            const sub = String(args[0] || '').toLowerCase();

            // Eksekusi bayar dari sesi pilihan server (.belinokos pay <saldo|owner>)
            if (sub === 'pay') {
                const method = String(args[1] || 'saldo').toLowerCase();
                const lockKey = dg.normalizeUserKey(m.sender);
                if (NOKOS_LOCKS.has(lockKey)) return Reply('⏳ Order sebelumnya sedang diproses...');
                const sess = NOKOS_SESSIONS.get(sessKey(m));
                if (!sess) return Reply(`⚠️ Sesi expired. Mulai ulang lewat \`${usedPrefix}nokos\`.`);

                NOKOS_LOCKS.add(lockKey);
                await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
                try {
                    if (method === 'owner') {
                        if (!isCreator) return Reply(global.mess.owner);
                        NOKOS_SESSIONS.delete(sessKey(m));
                        await executeNokosPurchase({ Dinz, m, botCtx, ...sess, paymentMethod: 'owner', usedPrefix });
                        await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                        return true;
                    }

                    // Pembelian user wajib menggunakan Saldo Profile Nokos masing-masing
                    const bal = nokos.getNokosBalance(m.sender);
                    if (bal < sess.sellPrice) {
                        const kurang = Math.max(5000, sess.sellPrice - bal);
                        await Dinz.sendMessage(m.chat, { react: { text: '⚠️', key: m.key } }).catch(() => {});
                        return Reply(
                            `❌ *Saldo Profile Nokos kamu tidak cukup!*\n\n` +
                            `> ◦ *Harga Nokos :* *${dg.formatRupiah(sess.sellPrice)}*\n` +
                            `> ◦ *Saldo Nokos Kamu :* *${dg.formatRupiah(bal)}*\n\n` +
                            `💳 Deposit dulu ke akun Nokos dengan ketik:\n` +
                            `> \`${usedPrefix}deponokos ${kurang}\`\n` +
                            `_Begitu dibayar, saldo otomatis masuk ke \`${usedPrefix}profilenokos\` kamu!_`
                        );
                    }

                    nokos.deductNokosBalance(m.sender, sess.sellPrice, m.pushName || 'User');
                    NOKOS_SESSIONS.delete(sessKey(m));
                    try {
                        await executeNokosPurchase({ Dinz, m, botCtx, ...sess, paymentMethod: 'saldo_nokos', usedPrefix });
                    } catch (orderErr) {
                        nokos.addNokosBalance(m.sender, sess.sellPrice, { type: 'refund', pushName: m.pushName || 'User' });
                        throw orderErr;
                    }
                    await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                    return true;
                } catch (err) {
                    await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                    return Reply(`❌ Gagal memproses order Nokos:\n> ${err?.message || err}`);
                } finally {
                    NOKOS_LOCKS.delete(lockKey);
                }
            }

            const service = sub;
            const country = String(args[1] || 'indonesia').toLowerCase();
            const pickProvider = String(args[2] || '').trim();
            if (!service) {
                return Reply(`📱 Format: \`${usedPrefix}belinokos <layanan> [negara]\`\n> Contoh: \`${usedPrefix}belinokos wa indonesia\` atau \`${usedPrefix}belinokos tg indonesia\``);
            }

            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                const { items } = await nokos.getPrices(service, country);
                const avail = items.filter((x) => Number(x.stock || 0) > 0);
                if (!avail.length) {
                    await Dinz.sendMessage(m.chat, { react: { text: '⚠️', key: m.key } }).catch(() => {});
                    return Reply(`❌ Stok untuk *${service.toUpperCase()}* (${country}) sedang kosong.`);
                }

                // Jika user sudah memilih server/provider -> tampilkan konfirmasi bayar pakai Saldo Profile Nokos
                if (pickProvider) {
                    const chosen = avail.find((x) => String(x.provider) === pickProvider) || avail[0];
                    const sellPrice = nokos.calculateSellPrice(chosen.price);
                    const userBal = nokos.getNokosBalance(m.sender);
                    const needDepo = Math.max(5000, sellPrice - userBal);
                    NOKOS_SESSIONS.set(sessKey(m), {
                        service,
                        country,
                        provider: String(chosen.provider),
                        modalPrice: Number(chosen.price),
                        sellPrice
                    });
                    const buttons = [
                        { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: `💰 Beli (Saldo ${dg.formatRupiah(userBal)})`, id: `${usedPrefix}belinokos pay saldo` }) }
                    ];
                    if (userBal < sellPrice) {
                        buttons.push({ name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: `💳 Deposit ${dg.formatRupiah(needDepo)}`, id: `${usedPrefix}deponokos ${needDepo}` }) });
                    }
                    if (isCreator) {
                        buttons.push({ name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '⚡ Langsung (Owner)', id: `${usedPrefix}belinokos pay owner` }) });
                    }
                    await nokos.sendNokosCard({
                        Dinz, m, botCtx,
                        text:
                            `\`💳 ${toBoldSans('KONFIRMASI BELI NOKOS')}\`\n\n` +
                            `> ◦ *Layanan :* ${service.toUpperCase()} (${country})\n` +
                            `> ◦ *Server :* #${chosen.server || chosen.provider} (Rate ${chosen.success_rate || 0}% • Stok ${chosen.stock})\n` +
                            `> ◦ *Harga :* *${dg.formatRupiah(sellPrice)}*\n` +
                            `> ◦ *Saldo Nokos Kamu :* *${dg.formatRupiah(userBal)}*` +
                            `${userBal < sellPrice ? `\n\n> ⚠️ Saldo kurang! Deposit dulu via \`${usedPrefix}deponokos ${needDepo}\`` : ''}` +
                            `${!st.buttonMode ? `\n\n> Ketik \`${usedPrefix}belinokos pay saldo\` untuk melanjutkan` : ''}`,
                        buttons
                    });
                    await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                    return true;
                }

                // Tampilkan pilihan server
                const slice = avail.slice(0, 12);
                const rows = slice.map((x) => ({
                    title: `Srv ${x.server || x.provider} - ${dg.formatRupiah(nokos.calculateSellPrice(x.price))}`.slice(0, 24),
                    description: `Stok ${x.stock} • Rate ${x.success_rate || 0}%`,
                    id: `${usedPrefix}belinokos ${service} ${country} ${x.provider}`
                }));
                const textOut = st.buttonMode
                    ? `\`📱 ${toBoldSans(`NOKOS ${service.toUpperCase()} (${country.toUpperCase()})`)}\`\n> Tersedia *${avail.length}* server aktif. Pilih server di bawah.`
                    : `\`📱 ${toBoldSans(`NOKOS ${service.toUpperCase()} (${country.toUpperCase()})`)}\`\n\n` +
                      slice.map((x, i) => `> *${i + 1}.* Server ${x.server || x.provider} • *${dg.formatRupiah(nokos.calculateSellPrice(x.price))}* (Stok ${x.stock}) • \`${usedPrefix}belinokos ${service} ${country} ${x.provider}\``).join('\n');

                await nokos.sendNokosCard({
                    Dinz, m, botCtx,
                    text: textOut,
                    buttons: [
                        { name: 'single_select', buttonParamsJson: JSON.stringify({ title: '🛒 Pilih Server', sections: [{ title: `${service.toUpperCase()} - ${country}`, rows }] }) },
                        { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '👤 Profile Nokos', id: `${usedPrefix}profilenokos` }) },
                        { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '📱 Menu Nokos', id: `${usedPrefix}nokos` }) }
                    ]
                });
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal memuat harga Nokos:\n> ${err?.message || err}`);
            }
            return true;
        }

        // 7. MENU UTAMA NOKOS (.nokos)
        const user = nokos.getNokosUser(m.sender, m.pushName || 'User');
        const caption =
            `\`📱 ${toBoldSans('TOKO NOKOS OTP OTOMATIS')}\`\n\n` +
            `> ◦ *Status :* 🟢 Online 24 Jam (Auto-OTP Realtime)\n` +
            `> ◦ *Akun :* ${user.username}\n` +
            `> ◦ *Saldo Nokos Kamu :* *${dg.formatRupiah(user.balance)}*\n` +
            `> ◦ *Layanan Populer :* WhatsApp, Telegram, Google, TikTok, IG\n` +
            `${!st.buttonMode
                ? `\n> ◦ \`${usedPrefix}profilenokos\` - Cek profil & saldo Nokos kamu\n` +
                  `> ◦ \`${usedPrefix}deponokos <nominal>\` - Deposit saldo Nokos otomatis\n` +
                  `> ◦ \`${usedPrefix}belinokos wa indonesia\` - Beli Nokos WA\n` +
                  `> ◦ \`${usedPrefix}layanannokos\` - Semua layanan\n` +
                  `> ◦ \`${usedPrefix}negaranokos\` - Semua negara\n` +
                  `> ◦ \`${usedPrefix}riwayatnokos\` - Riwayat order`
                : `\n> Deposit saldo dulu via *\`${usedPrefix}deponokos 10000\`*, lalu pilih layanan di bawah.`}`;

        await nokos.sendNokosCard({
            Dinz, m, botCtx,
            text: caption,
            buttons: [
                {
                    name: 'single_select',
                    buttonParamsJson: JSON.stringify({
                        title: '📱 Menu Nokos OTP',
                        sections: [{
                            title: 'Akun & Layanan Cepat',
                            rows: [
                                { title: '👤 Profile Nokos Saya', description: `Saldo: ${dg.formatRupiah(user.balance)} • Info lengkap`, id: `${usedPrefix}profilenokos` },
                                { title: '💳 Deposit Saldo Rp10.000', description: 'QRIS otomatis langsung masuk profilenokos', id: `${usedPrefix}deponokos 10000` },
                                { title: '💬 WhatsApp (Indonesia)', description: 'Cek harga & beli Nokos WA', id: `${usedPrefix}belinokos wa indonesia` },
                                { title: '✈️ Telegram (Indonesia)', description: 'Cek harga & beli Nokos Telegram', id: `${usedPrefix}belinokos tg indonesia` },
                                { title: '📋 Semua Layanan', description: 'Lihat seluruh layanan aplikasi', id: `${usedPrefix}layanannokos` },
                                { title: '🌍 Pilih Negara Lain', description: 'Lihat daftar negara tersedia', id: `${usedPrefix}negaranokos` },
                                { title: '🧾 Riwayat Nokos Saya', description: 'Lihat nomor & OTP kamu', id: `${usedPrefix}riwayatnokos` }
                            ]
                        }]
                    })
                },
                { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '👤 Profile Nokos', id: `${usedPrefix}profilenokos` }) },
                { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '🏠 Menu Utama', id: `${usedPrefix}menu` }) }
            ]
        });
        return true;
    }
};
