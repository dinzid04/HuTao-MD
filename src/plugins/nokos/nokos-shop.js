/**
 * Meldapay OTP Nokos - Menu Pembeli (Serba Otomatis Realtime)
 * Mendukung Mode Button ON/OFF, khusus tombol Nokos + kembali ke Menu Utama,
 * Bayar pakai Saldo Bot atau QRIS Otomatis Meldapay -> langsung kirim Nomor + Auto-OTP!
 */

const dg = require('../../services/digiflazz');
const nokos = require('../../services/nokos-meldapay');
const qrisAutoPay = require('../../services/qris-autopay');
const { toBoldSans } = require('../../utils/formatter');

const NOKOS_SESSIONS = (global._NOKOS_SESSIONS = global._NOKOS_SESSIONS || new Map());
const NOKOS_LOCKS = (global._NOKOS_LOCKS = global._NOKOS_LOCKS || new Set());

function sessKey(m) {
    return `${m?.chat || ''}:${dg.normalizeUserKey(m?.sender || '')}`;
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
            { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '📱 Menu Nokos', id: `${usedPrefix}nokos` }) }
        ]
    });

    // Jalankan auto-poller OTP realtime setiap 6 detik
    nokos.startOtpAutoPoller({
        orderId: rec.id,
        onOtp: async (d) => {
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
            if (cur && !cur.refunded && cur.buyerJid && (cur.paymentMethod === 'saldo' || cur.paymentMethod === 'qris_auto')) {
                try {
                    const newBal = dg.addUserBalance(cur.buyerJid, cur.sellPrice);
                    nokos.updateOrderRecord(rec.id, { refunded: true });
                    refundNote = `\n> 💰 Dana *${dg.formatRupiah(cur.sellPrice)}* otomatis dikembalikan ke saldo kamu (Saldo: *${dg.formatRupiah(newBal)}*).`;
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
        'nokos', 'belinokos', 'layanannokos', 'negaranokos',
        'ceknokos', 'batalnokos', 'riwayatnokos'
    ],
    commands: [
        'nokos', 'belinokos', 'layanannokos', 'negaranokos',
        'ceknokos', 'batalnokos', 'riwayatnokos'
    ],

    async execute(ctx) {
        const { Dinz, m, command, args, isCreator, Reply, usedPrefix = '.', botCtx } = ctx;
        const cmd = String(command || '').toLowerCase();
        const st = nokos.getSettings();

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
                if (rec && !rec.refunded && rec.buyerJid && (rec.paymentMethod === 'saldo' || rec.paymentMethod === 'qris_auto')) {
                    const newBal = dg.addUserBalance(rec.buyerJid, rec.sellPrice);
                    nokos.updateOrderRecord(id, { status: 'refunded', refunded: true });
                    refundText = `\n> 💰 Dana *${dg.formatRupiah(rec.sellPrice)}* dikembalikan ke saldo kamu (Saldo: *${dg.formatRupiah(newBal)}*).`;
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
            if (!rows.length) return Reply(`📋 Kamu belum pernah membeli Nokos.\n> Mulai di \`${usedPrefix}nokos\``);
            const lines = rows.map((o, i) =>
                `> *${i + 1}.* \`${o.id}\` • \`${o.phone}\` [${String(o.status).toUpperCase()}]${o.otp ? ` • OTP: \`${o.otp}\`` : ''}`
            ).join('\n');
            await nokos.sendNokosCard({
                Dinz, m, botCtx,
                text: `\`📋 ${toBoldSans('RIWAYAT NOKOS KAMU')}\`\n\n${lines}`,
                buttons: [
                    { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '📱 Menu Nokos', id: `${usedPrefix}nokos` }) },
                    { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '🏠 Menu Utama', id: `${usedPrefix}menu` }) }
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

            // Eksekusi bayar dari sesi pilihan server (.belinokos pay <saldo|qris|owner>)
            if (sub === 'pay') {
                const method = String(args[1] || '').toLowerCase();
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
                    if (method === 'saldo') {
                        const bal = dg.getUserBalance(m.sender);
                        if (bal < sess.sellPrice) {
                            return Reply(`❌ Saldo kurang! Harga *${dg.formatRupiah(sess.sellPrice)}*, saldo kamu *${dg.formatRupiah(bal)}*.\n> Isi saldo: \`${usedPrefix}isisaldo ${sess.sellPrice - bal}\``);
                        }
                        dg.deductUserBalance(m.sender, sess.sellPrice);
                        NOKOS_SESSIONS.delete(sessKey(m));
                        try {
                            await executeNokosPurchase({ Dinz, m, botCtx, ...sess, paymentMethod: 'saldo', usedPrefix });
                        } catch (orderErr) {
                            dg.addUserBalance(m.sender, sess.sellPrice);
                            throw orderErr;
                        }
                        await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                        return true;
                    }
                    if (method === 'qris') {
                        if (qrisAutoPay.getActiveProvider() === 'manual') {
                            return Reply(`⚠️ Pembayaran QRIS otomatis belum diaktifkan Owner. Silakan bayar pakai *Saldo* (\`${usedPrefix}isisaldo ${sess.sellPrice}\`).`);
                        }
                        NOKOS_SESSIONS.delete(sessKey(m));
                        const refId = `NKS${Date.now().toString(36).toUpperCase()}`;
                        const inv = await qrisAutoPay.createAutoQrisInvoice({
                            refId,
                            amount: sess.sellPrice,
                            customerName: m.pushName || 'User',
                            description: `NOKOS ${sess.service.toUpperCase()}`,
                            Dinz
                        });
                        const cap =
                            `\`⚡ ${toBoldSans('QRIS OTOMATIS NOKOS')}\`\n\n` +
                            `> ◦ *Layanan :* ${sess.service.toUpperCase()} (${sess.country})\n` +
                            `> ◦ *Total Bayar :* *${dg.formatRupiah(inv.payAmount)}*\n` +
                            `${inv.paymentLink ? `> ◦ *Link :* ${inv.paymentLink}\n` : ''}` +
                            `\n> ✅ Scan QRIS di atas. Begitu bayar, nomor langsung keluar & OTP dikirim otomatis!`;
                        await Dinz.sendMessage(m.chat, { image: inv.qrBuffer, caption: cap }, { quoted: m });

                        qrisAutoPay.startPaymentMonitor({
                            invoice: inv,
                            onPaid: async () => {
                                await Dinz.sendMessage(m.chat, { text: `✅ *Pembayaran QRIS Diterima!* Mengambil nomor ${sess.service.toUpperCase()}...` }).catch(() => {});
                                try {
                                    await executeNokosPurchase({ Dinz, m, botCtx, ...sess, paymentMethod: 'qris_auto', usedPrefix });
                                } catch (e) {
                                    const nb = dg.addUserBalance(m.sender, sess.sellPrice);
                                    await Dinz.sendMessage(m.chat, {
                                        text: `❌ Gagal ambil nomor (${e.message}). Dana *${dg.formatRupiah(sess.sellPrice)}* otomatis masuk ke Saldo Bot kamu (Saldo: *${dg.formatRupiah(nb)}*).`
                                    }).catch(() => {});
                                }
                            },
                            onExpired: async () => {
                                await Dinz.sendMessage(m.chat, { text: `⌛ Invoice QRIS Nokos \`${refId}\` kadaluarsa.` }).catch(() => {});
                            }
                        });
                        await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                        return true;
                    }
                } catch (err) {
                    await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                    return Reply(`❌ Gagal memproses order Nokos:\n> ${err?.message || err}`);
                } finally {
                    NOKOS_LOCKS.delete(lockKey);
                }
                return true;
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

                // Jika user sudah memilih server/provider -> tampilkan pilihan bayar
                if (pickProvider) {
                    const chosen = avail.find((x) => String(x.provider) === pickProvider) || avail[0];
                    const sellPrice = nokos.calculateSellPrice(chosen.price);
                    const userBal = dg.getUserBalance(m.sender);
                    NOKOS_SESSIONS.set(sessKey(m), {
                        service,
                        country,
                        provider: String(chosen.provider),
                        modalPrice: Number(chosen.price),
                        sellPrice
                    });
                    const buttons = [
                        { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: `💰 Saldo (${dg.formatRupiah(userBal)})`, id: `${usedPrefix}belinokos pay saldo` }) },
                        { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '⚡ QRIS Otomatis', id: `${usedPrefix}belinokos pay qris` }) }
                    ];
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
                            `> ◦ *Saldo Kamu :* ${dg.formatRupiah(userBal)}` +
                            `${!st.buttonMode ? `\n\n> Ketik \`${usedPrefix}belinokos pay qris\` atau \`${usedPrefix}belinokos pay saldo\`` : ''}`,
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

        // 7. MENU UTAMA NOKOS (.nokos) - KHUSUS TOMBOL NOKOS + KEMBALI KE MENU UTAMA
        const userBal = dg.getUserBalance(m.sender);
        const caption =
            `\`📱 ${toBoldSans('TOKO NOKOS OTP OTOMATIS')}\`\n\n` +
            `> ◦ *Status :* 🟢 Online 24 Jam (Auto-OTP Realtime)\n` +
            `> ◦ *Saldo Kamu :* *${dg.formatRupiah(userBal)}*\n` +
            `> ◦ *Layanan Populer :* WhatsApp, Telegram, Google, TikTok, IG\n` +
            `${!st.buttonMode
                ? `\n> ◦ \`${usedPrefix}belinokos wa indonesia\` - Beli Nokos WA\n` +
                  `> ◦ \`${usedPrefix}layanannokos\` - Semua layanan\n` +
                  `> ◦ \`${usedPrefix}negaranokos\` - Semua negara\n` +
                  `> ◦ \`${usedPrefix}riwayatnokos\` - Riwayat order`
                : `\n> Pilih layanan cepat di bawah atau klik *Semua Layanan*.`}`;

        await nokos.sendNokosCard({
            Dinz, m, botCtx,
            text: caption,
            buttons: [
                {
                    name: 'single_select',
                    buttonParamsJson: JSON.stringify({
                        title: '📱 Menu Nokos OTP',
                        sections: [{
                            title: 'Beli Cepat (Indonesia)',
                            rows: [
                                { title: '💬 WhatsApp (Indonesia)', description: 'Cek harga & beli Nokos WA', id: `${usedPrefix}belinokos wa indonesia` },
                                { title: '✈️ Telegram (Indonesia)', description: 'Cek harga & beli Nokos Telegram', id: `${usedPrefix}belinokos tg indonesia` },
                                { title: '📋 Semua Layanan', description: 'Lihat seluruh layanan aplikasi', id: `${usedPrefix}layanannokos` },
                                { title: '🌍 Pilih Negara Lain', description: 'Lihat daftar negara tersedia', id: `${usedPrefix}negaranokos` },
                                { title: '🧾 Riwayat Nokos Saya', description: 'Lihat nomor & OTP kamu', id: `${usedPrefix}riwayatnokos` }
                            ]
                        }]
                    })
                },
                { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '💬 Beli WA ID', id: `${usedPrefix}belinokos wa indonesia` }) },
                { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '🏠 Menu Utama', id: `${usedPrefix}menu` }) }
            ]
        });
        return true;
    }
};
