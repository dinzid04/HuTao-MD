/**
 * Digiflazz PPOB — KHUSUS JUALAN / PEMBELI (Kategori: digiflazz)
 * Fitur lengkap:
 * - Katalog interaktif Kategori -> Brand -> Produk (support Button ON & Button OFF!)
 * - Cari produk cepat (.dgcari), Cek PLN (.dgpln), Beli cepat (.dgbeli)
 * - Simulasi Development Mode 1-klik (.dgtest) tanpa potong saldo
 * - Pembayaran: Saldo User di Bot (auto-eksekusi), QRIS Dinamis/Statis (ACC Owner 1-klik), & Owner Direct
 * - Cek status real-time + SN (.dgcek), Deposit Saldo (.dgdepo), Riwayat (.dgriwayat)
 */

const moment = require('moment-timezone');
const dg = require('../../services/digiflazz');
const qrisStore = require('../../services/qris-store');
const qrisAutoPay = require('../../services/qris-autopay');
const { toBoldSans, toMono } = require('../../utils/formatter');

const SESSION_TTL_MS = 15 * 60 * 1000;
const SHOP_SESSIONS = (global._DG_SHOP_SESSIONS = global._DG_SHOP_SESSIONS || new Map());
const CAT_INDEX_CACHE = (global._DG_CAT_INDEX = global._DG_CAT_INDEX || { categories: [], brandsByCat: new Map() });
const CHECKOUT_LOCKS = (global._DG_CHECKOUT_LOCKS = global._DG_CHECKOUT_LOCKS || new Set());

function sessionKey(m) {
    return `${m?.chat || ''}:${dg.normalizeUserKey(m?.sender || '')}`;
}

function getSession(m) {
    const key = sessionKey(m);
    const s = SHOP_SESSIONS.get(key);
    if (!s) return null;
    if (Date.now() - s.ts > SESSION_TTL_MS) {
        SHOP_SESSIONS.delete(key);
        return null;
    }
    return s;
}

function setSession(m, data) {
    SHOP_SESSIONS.set(sessionKey(m), { ...data, ts: Date.now() });
}

function clearSession(m) {
    SHOP_SESSIONS.delete(sessionKey(m));
}

function categoryEmoji(name) {
    const n = String(name || '').toLowerCase();
    if (n.includes('pulsa')) return '📱';
    if (n.includes('data') || n.includes('kuota') || n.includes('internet')) return '📶';
    if (n.includes('game')) return '🎮';
    if (n.includes('e-money') || n.includes('emoney') || n.includes('wallet')) return '💳';
    if (n.includes('pln') || n.includes('listrik')) return '⚡';
    if (n.includes('voucher')) return '🎟️';
    if (n.includes('tv') || n.includes('stream')) return '📺';
    if (n.includes('masa aktif')) return '⏳';
    if (n.includes('sms') || n.includes('telpon') || n.includes('telepon')) return '📞';
    return '🛒';
}

function statusBadge(status) {
    const s = String(status || '').toUpperCase();
    if (s === 'SUCCESS') return '✅ SUKSES';
    if (s === 'FAILED') return '❌ GAGAL';
    if (s === 'REJECTED') return '🚫 DITOLAK';
    if (s === 'WAITING_ACC') return '🟡 MENUNGGU ACC OWNER';
    if (s === 'PENDING_PAY') return '⏳ MENUNGGU PEMBAYARAN';
    return '🔄 DIPROSES';
}

function getMainOwnerJid(botCtx, Dinz) {
    const id = botCtx?.getBotIdentity ? botCtx.getBotIdentity(Dinz) : {};
    const num = String(id.owner || global.owner || '').replace(/[^0-9]/g, '');
    return num ? `${num}@s.whatsapp.net` : '';
}

function buildReceiptText(order) {
    const timeStr = moment(order.updatedAt || Date.now()).tz(global.timezone || 'Asia/Jakarta').format('DD/MM/YYYY HH:mm [WIB]');
    return (
        `\`🧾 ${toBoldSans('STRUK TRANSAKSI DIGIFLAZZ')}\`\n\n` +
        `> ◦ *Ref ID :* \`${order.refId}\`\n` +
        `> ◦ *Status :* *${statusBadge(order.status)}*\n` +
        `${order.testing ? '> ◦ *Mode :* 🧪 DEVELOPMENT (Simulasi)\n' : ''}` +
        `> ◦ *Produk :* ${order.productName}\n` +
        `> ◦ *SKU :* \`${order.sku}\`\n` +
        `> ◦ *Tujuan :* \`${order.customerNo}\`\n` +
        `> ◦ *Harga :* *${dg.formatRupiah(order.sellPrice)}*\n` +
        `> ◦ *Bayar :* ${String(order.paymentMethod || '-').toUpperCase()}\n` +
        `${order.sn ? `> ◦ *SN / Token :* \`${order.sn}\`\n` : ''}` +
        `${order.message ? `> ◦ *Pesan :* ${order.message}\n` : ''}` +
        `> ◦ *Waktu :* ${timeStr}`
    );
}

/**
 * Eksekusi order ke Digiflazz + auto-refund saldo user jika GAGAL!
 */
async function processOrderToDigiflazz({ Dinz, m, botCtx, order, usedPrefix = '.' }) {
    const res = await dg.executeTransaction({
        sku: order.sku,
        customerNo: order.customerNo,
        refId: order.refId
    });

    const updated = dg.updateOrderRecord(order.refId, {
        status: res.status,
        sn: res.sn || order.sn,
        rc: res.rc,
        message: res.message,
        testing: res.testing
    }) || { ...order, ...res };

    // Auto-refund saldo user jika bayar pakai saldo user & transaksi GAGAL
    let refundNote = '';
    if (res.status === 'FAILED' && order.paymentMethod === 'saldo' && order.buyerJid && !order.refunded) {
        try {
            const newBal = dg.addUserBalance(order.buyerJid, order.sellPrice);
            dg.updateOrderRecord(order.refId, { refunded: true });
            refundNote = `\n\n💰 *Auto-Refund:* Saldo sebesar *${dg.formatRupiah(order.sellPrice)}* dikembalikan (Saldo kamu: *${dg.formatRupiah(newBal)}*).`;
        } catch (_) {}
    }

    const receipt = `${buildReceiptText(updated)}${refundNote}`;
    const buttons = [];
    if (updated.status === 'PROCESSING') {
        buttons.push({
            name: 'quick_reply',
            buttonParamsJson: JSON.stringify({
                display_text: '🔄 Cek Status & SN',
                id: `${usedPrefix}dgcek ${updated.refId}`
            })
        });
    }
    buttons.push({
        name: 'quick_reply',
        buttonParamsJson: JSON.stringify({
            display_text: '🛒 Belanja Lagi',
            id: `${usedPrefix}dg`
        })
    });

    const targetChat = order.chatJid || m?.chat;
    if (m && m.chat === targetChat) {
        await dg.sendDigiflazzCard({ Dinz, m, botCtx, text: receipt, buttons });
    } else if (targetChat) {
        await Dinz.sendMessage(targetChat, { text: receipt }).catch(() => {});
    }

    // Jika Digiflazz masih Pending/PROCESSING, jalankan auto-poller agar SN/Struk final otomatis terkirim saat Sukses/Gagal!
    if (updated.status === 'PROCESSING') {
        dg.startTransactionAutoPoller({
            refId: updated.refId,
            sku: updated.sku,
            customerNo: updated.customerNo,
            intervalMs: 6000,
            maxAttempts: 20,
            onFinal: async (finalRes) => {
                const curOrder = dg.getOrderByRef(updated.refId) || updated;
                const finalOrder = dg.updateOrderRecord(updated.refId, {
                    status: finalRes.status,
                    sn: finalRes.sn || curOrder.sn,
                    rc: finalRes.rc,
                    message: finalRes.message,
                    testing: finalRes.testing
                }) || { ...curOrder, ...finalRes };

                let autoRefundText = '';
                if (finalRes.status === 'FAILED' && curOrder.buyerJid && !curOrder.refunded && (curOrder.paymentMethod === 'saldo' || curOrder.paymentMethod === 'qris_auto')) {
                    try {
                        const newBal = dg.addUserBalance(curOrder.buyerJid, curOrder.sellPrice);
                        dg.updateOrderRecord(updated.refId, { refunded: true });
                        autoRefundText = `\n\n💰 *Auto-Refund:* Dana *${dg.formatRupiah(curOrder.sellPrice)}* dikembalikan ke Saldo Bot kamu (Saldo: *${dg.formatRupiah(newBal)}*).`;
                    } catch (_) {}
                }

                const pushChat = curOrder.chatJid || targetChat;
                if (pushChat) {
                    const finalCaption = `${buildReceiptText(finalOrder)}${autoRefundText}`;
                    await Dinz.sendMessage(pushChat, { text: finalCaption }).catch(() => {});
                }
            }
        });
    }

    return updated;
}

async function showPaymentChoice({ Dinz, m, botCtx, product, customerNo, usedPrefix = '.', isCreator = false }) {
    const sellPrice = dg.calculateSellPrice(product.price, product.sku);
    const userBal = dg.getUserBalance(m.sender);
    const cfg = dg.getApiConfig();
    const autoProvider = qrisAutoPay.getActiveProvider();
    const isAutoQris = autoProvider !== 'manual';

    setSession(m, {
        step: 'choose_payment',
        product,
        customerNo
    });

    const caption =
        `\`💳 ${toBoldSans('KONFIRMASI ORDER')}\`\n\n` +
        `> ◦ *Produk :* ${product.name}\n` +
        `> ◦ *Tujuan :* \`${customerNo}\`\n` +
        `> ◦ *Harga :* *${dg.formatRupiah(sellPrice)}*\n` +
        `> ◦ *Saldo Kamu :* ${dg.formatRupiah(userBal)}` +
        `${!dg.getSettings().buttonMode
            ? `\n\n> Ketik \`${usedPrefix}dg pay qris\` (QRIS) atau \`${usedPrefix}dg pay saldo\` (Saldo)`
            : `\n\n> Pilih metode pembayaran di bawah.`}`;

    const buttons = [
        {
            name: 'quick_reply',
            buttonParamsJson: JSON.stringify({
                display_text: `💰 Saldo (${dg.formatRupiah(userBal)})`,
                id: `${usedPrefix}dg pay saldo`
            })
        },
        {
            name: 'quick_reply',
            buttonParamsJson: JSON.stringify({
                display_text: isAutoQris ? '⚡ QRIS Otomatis' : '📲 Bayar QRIS',
                id: `${usedPrefix}dg pay qris`
            })
        }
    ];
    if (isCreator) {
        buttons.push({
            name: 'quick_reply',
            buttonParamsJson: JSON.stringify({
                display_text: '⚡ Proses Langsung (Owner)',
                id: `${usedPrefix}dg pay owner`
            })
        });
    }
    buttons.push({
        name: 'quick_reply',
        buttonParamsJson: JSON.stringify({
            display_text: '❌ Batal',
            id: `${usedPrefix}dg batal`
        })
    });

    await dg.sendDigiflazzCard({ Dinz, m, botCtx, text: caption, buttons });
}

async function sendQrisInvoice({ Dinz, m, botCtx, axios, order, usedPrefix = '.' }) {
    const autoProvider = qrisAutoPay.getActiveProvider();

    // 1. REALTIME AUTO-QRIS (OrderKuota / Pakasir / Atlantic)
    if (autoProvider !== 'manual') {
        try {
            const inv = await qrisAutoPay.createAutoQrisInvoice({
                refId: order.refId,
                amount: order.sellPrice,
                customerName: order.buyerName,
                description: order.sku,
                Dinz
            });
            if (inv && inv.qrBuffer) {
                dg.updateOrderRecord(order.refId, {
                    paymentMethod: 'qris_auto',
                    payAmount: inv.payAmount,
                    gatewayProvider: inv.provider,
                    gatewayId: inv.gatewayId
                });

                const expStr = moment(inv.expiresAt).tz(global.timezone || 'Asia/Jakarta').format('HH:mm [WIB]');
                const autoCaption =
                    `\`⚡ ${toBoldSans('QRIS OTOMATIS')}\`\n\n` +
                    `> ◦ *Ref ID :* \`${order.refId}\`\n` +
                    `> ◦ *Produk :* ${order.productName}\n` +
                    `> ◦ *Tujuan :* \`${order.customerNo}\`\n` +
                    `> ◦ *Total Bayar :* *${dg.formatRupiah(inv.payAmount)}*${inv.fee > 0 ? ` (termasuk fee ${dg.formatRupiah(inv.fee)})` : ''}\n` +
                    `> ◦ *Batas Bayar :* ${expStr}\n` +
                    `${inv.paymentLink ? `> ◦ *Link Bayar :* ${inv.paymentLink}\n` : ''}` +
                    `\n> ✅ Scan QRIS di atas. Pesanan *otomatis diproses* begitu pembayaran masuk!`;

                await Dinz.sendMessage(m.chat, { image: inv.qrBuffer, caption: autoCaption }, { quoted: m });

                qrisAutoPay.startPaymentMonitor({
                    invoice: inv,
                    onPaid: async () => {
                        const cur = dg.getOrderByRef(order.refId) || order;
                        if (cur.status === 'SUCCESS' || cur.status === 'PROCESSING') return;
                        dg.updateOrderRecord(order.refId, { status: 'PROCESSING', paymentMethod: 'qris_auto' });

                        await Dinz.sendMessage(cur.chatJid || m.chat, {
                            text:
                                `✅ *Pembayaran QRIS Terdeteksi Otomatis!*\n` +
                                `> ◦ *Ref ID :* \`${order.refId}\`\n` +
                                `> ◦ *Nominal :* *${dg.formatRupiah(inv.payAmount)}*\n` +
                                `> ⚡ Sedang memproses *${cur.productName}* ke Digiflazz...`
                        }).catch(() => {});

                        try {
                            const finalOrd = await processOrderToDigiflazz({
                                Dinz,
                                m: { chat: cur.chatJid || m.chat, sender: cur.buyerJid, key: m.key },
                                botCtx,
                                order: { ...cur, paymentMethod: 'qris_auto' },
                                usedPrefix
                            });
                            const ownerJid = getMainOwnerJid(botCtx, Dinz);
                            if (ownerJid && ownerJid !== (cur.chatJid || m.chat) && !Dinz.isTelegram) {
                                await Dinz.sendMessage(ownerJid, {
                                    text:
                                        `\`⚡ ORDER QRIS AUTO SELESAI\`\n` +
                                        `> ◦ *Ref ID :* \`${finalOrd.refId}\`\n` +
                                        `> ◦ *Pembeli :* ${cur.buyerName}\n` +
                                        `> ◦ *Produk :* ${cur.productName}\n` +
                                        `> ◦ *Bayar :* *${dg.formatRupiah(inv.payAmount)}*\n` +
                                        `> ◦ *Status :* *${statusBadge(finalOrd.status)}*`
                                }).catch(() => {});
                            }
                        } catch (procErr) {
                            dg.updateOrderRecord(order.refId, { status: 'FAILED', message: procErr?.message || 'Error proses Digiflazz' });
                            let refundMsg = '';
                            if (cur.buyerJid && !cur.refunded) {
                                try {
                                    const nb = dg.addUserBalance(cur.buyerJid, cur.sellPrice);
                                    dg.updateOrderRecord(order.refId, { refunded: true });
                                    refundMsg = `\n💰 Dana *${dg.formatRupiah(cur.sellPrice)}* otomatis dikembalikan ke Saldo Bot kamu (Saldo: *${dg.formatRupiah(nb)}*).`;
                                } catch (_) {}
                            }
                            await Dinz.sendMessage(cur.chatJid || m.chat, {
                                text: `❌ *Gagal memproses \`${order.refId}\` ke Digiflazz:*\n> ${procErr?.message || procErr}${refundMsg}`
                            }).catch(() => {});
                        }
                    },
                    onExpired: async () => {
                        const cur = dg.getOrderByRef(order.refId);
                        if (!cur || cur.status !== 'PENDING_PAY') return;
                        dg.updateOrderRecord(order.refId, { status: 'EXPIRED', message: 'Waktu pembayaran QRIS habis' });
                        await Dinz.sendMessage(cur.chatJid || m.chat, {
                            text: `⌛ *Invoice QRIS \`${order.refId}\` Kadaluarsa*\n> Silakan buat pesanan baru jika masih ingin melanjutkan.`
                        }).catch(() => {});
                    }
                });
                return;
            }
        } catch (autoErr) {
            console.warn('[Auto-QRIS] Gagal membuat invoice otomatis, fallback ke QRIS manual:', autoErr?.message || autoErr);
        }
    }

    // 2. FALLBACK: QRIS Dinamis / Statis + Konfirmasi Owner 1-Klik
    const qCfg = qrisStore.getQrisConfig ? qrisStore.getQrisConfig(Dinz) : { payload: '' };
    const caption =
        `\`📲 ${toBoldSans('INVOICE PEMBAYARAN QRIS')}\`\n\n` +
        `> ◦ *Ref ID :* \`${order.refId}\`\n` +
        `> ◦ *Produk :* ${order.productName}\n` +
        `> ◦ *Tujuan :* \`${order.customerNo}\`\n` +
        `> ◦ *Total Bayar :* *${dg.formatRupiah(order.sellPrice)}*\n\n` +
        `> 💡 Scan QRIS di atas dengan nominal pas *${dg.formatRupiah(order.sellPrice)}*.\n` +
        `> Setelah transfer, klik tombol di bawah atau ketik \`${usedPrefix}dg paid ${order.refId}\`.`;

    let qrBuf = null;
    if (qCfg?.payload && typeof qrisStore.convertStaticToDynamicQris === 'function') {
        try {
            const dyn = qrisStore.convertStaticToDynamicQris(qCfg.payload, order.sellPrice, {
                feeType: qCfg.feeType,
                feeValue: qCfg.feeValue
            });
            const rawQr = await qrisStore.fetchQrImageBuffer(axios, dyn.payload);
            const id = botCtx?.getBotIdentity ? botCtx.getBotIdentity(Dinz) : {};
            qrBuf = await qrisStore.renderDynamicQrisCard({
                qrBuffer: rawQr,
                merchantName: dyn.merchantName,
                merchantCity: dyn.merchantCity,
                amount: dyn.amount,
                feeAmount: dyn.feeAmount,
                total: dyn.total,
                note: `${order.refId} • ${order.sku}`,
                botname: id.botname || global.botname
            });
        } catch (_) {}
    }

    const staticQrisUrl = botCtx?.getBotIdentity?.(Dinz)?.payment?.qris || global.payment?.qris || global.image?.qris || '';

    if (qrBuf) {
        await Dinz.sendMessage(m.chat, { image: qrBuf, caption }, { quoted: m });
    } else if (staticQrisUrl && /^https?:\/\//i.test(staticQrisUrl)) {
        await Dinz.sendMessage(m.chat, { image: { url: staticQrisUrl }, caption }, { quoted: m });
    } else {
        await Dinz.sendMessage(m.chat, { text: caption }, { quoted: m });
    }

    // Kirim tombol konfirmasi sudah bayar jika mode button aktif
    if (dg.getSettings().buttonMode) {
        await dg.sendDigiflazzCard({
            Dinz,
            m,
            botCtx,
            text: `📌 *Sudah selesai membayar \`${order.refId}\`?*\n> Klik tombol di bawah agar Owner segera memproses pesanan kamu.`,
            buttons: [
                {
                    name: 'quick_reply',
                    buttonParamsJson: JSON.stringify({
                        display_text: '✅ Saya Sudah Bayar',
                        id: `${usedPrefix}dg paid ${order.refId}`
                    })
                },
                {
                    name: 'quick_reply',
                    buttonParamsJson: JSON.stringify({
                        display_text: '❌ Batal Order',
                        id: `${usedPrefix}dg batal`
                    })
                }
            ]
        });
    }
}

/**
 * Tangkap balasan langsung saat user diminta mengetik Nomor HP / User ID Game.
 * Ketat: hanya memproses pesan dari pembeli pemilik sesi, dan mengabaikan obrolan biasa
 * agar user lain / chat normal di grup tidak ikut tertangkap!
 */
async function handleDigiflazzInteractiveReply(Dinz, m, body, botCtx) {
    const sess = getSession(m);
    if (!sess || sess.step !== 'awaiting_target') return false;
    const raw = String(body || '').trim();
    if (!raw) return false;
    // Abaikan jika pesan berupa command (dimulai prefix)
    if (/^[.!#/]/.test(raw)) return false;

    if (/^(batal|cancel|keluar)$/i.test(raw)) {
        clearSession(m);
        await Dinz.sendMessage(m.chat, { text: '✅ Sesi belanja dibatalkan.' }, { quoted: m }).catch(() => {});
        return true;
    }

    // Validasi ketat: target harus berupa angka / ID game (maks 2 bagian, contoh: 08123456789 atau 12345678 1234 atau 12345678(1234))
    // Jika user sedang ngobrol biasa di grup ("oke makasih bang", "siap", dll), abaikan!
    const tokens = raw.split(/\s+/).filter(Boolean);
    const cleanedCandidate = raw.replace(/[\s()\-_.]/g, '');
    const looksLikeTargetId =
        tokens.length <= 2 &&
        cleanedCandidate.length >= 5 &&
        cleanedCandidate.length <= 28 &&
        /^[0-9A-Za-z]+$/.test(cleanedCandidate) &&
        /\d{4,}/.test(cleanedCandidate);

    if (!looksLikeTargetId) {
        return false;
    }

    const customerNo = raw.replace(/[\s()\-]/g, '');
    const isOwner = Boolean(m.isDeveloper || m.fromMe);
    await showPaymentChoice({
        Dinz,
        m,
        botCtx,
        product: sess.product,
        customerNo,
        usedPrefix: '.',
        isCreator: isOwner
    });
    return true;
}

module.exports = {
    name: 'digiflazz-shop',
    category: 'digiflazz',
    menuCommands: [
        'toko', 'topupgame', 'pulsa', 'paketdata', 'tokenpln', 'ewallet',
        'cariproduk', 'beliproduk', 'isisaldo', 'saldosaya',
        'riwayatorder', 'cektransaksi', 'cekpln'
    ],
    commands: [
        'toko', 'dg', 'digiflazz', 'dgshop',
        'topupgame', 'topup', 'pulsa', 'paketdata', 'kuota', 'tokenpln', 'pln', 'ewallet',
        'beliproduk', 'beli', 'dgbeli',
        'cektransaksi', 'cekorder', 'dgcek',
        'cariproduk', 'cari', 'dgcari',
        'isisaldo', 'depo', 'dgdepo',
        'cekpln', 'dgpln', 'dgtest',
        'riwayatorder', 'riwayat', 'dgriwayat',
        'saldosaya', 'saldoku', 'dgsaldoku'
    ],
    handleDigiflazzInteractiveReply,
    processOrderToDigiflazz,
    buildReceiptText,

    async execute(ctx) {
        const { Dinz, m, command, args, text, isCreator, Reply, axios, usedPrefix = '.', botCtx } = ctx;
        const rawCmd = String(command || '').toLowerCase();
        const CMD_ALIAS_MAP = {
            saldosaya: 'dgsaldoku',
            saldoku: 'dgsaldoku',
            isisaldo: 'dgdepo',
            depo: 'dgdepo',
            cektransaksi: 'dgcek',
            cekorder: 'dgcek',
            riwayatorder: 'dgriwayat',
            riwayat: 'dgriwayat',
            cariproduk: 'dgcari',
            cari: 'dgcari',
            beliproduk: 'dgbeli',
            beli: 'dgbeli',
            cekpln: 'dgpln'
        };
        const cmd = CMD_ALIAS_MAP[rawCmd] || rawCmd;
        const cfg = dg.getApiConfig();
        const st = dg.getSettings();

        // ======================== 1. SALDO USER DI BOT ========================
        if (cmd === 'dgsaldoku') {
            const bal = dg.getUserBalance(m.sender);
            const myOrders = dg.listOrders({ buyerJid: m.sender, limit: 50 });
            const okCount = myOrders.filter((o) => o.status === 'SUCCESS').length;
            const caption =
                `\`💰 ${toBoldSans('SALDO AKUN KAMU')}\`\n\n` +
                `> ◦ *Nama :* ${m.pushName || 'User'}\n` +
                `> ◦ *Saldo Aktif :* *${dg.formatRupiah(bal)}*\n` +
                `> ◦ *Transaksi Sukses :* ${okCount}x\n\n` +
                `> 💡 Tambah saldo: \`${usedPrefix}dgdepo <nominal>\` (Min. ${dg.formatRupiah(st.minDepositUser)})`;

            await dg.sendDigiflazzCard({
                Dinz, m, botCtx,
                text: caption,
                buttons: [
                    { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '🛒 Buka Katalog', id: `${usedPrefix}dg` }) },
                    { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '📋 Riwayat Saya', id: `${usedPrefix}dgriwayat` }) }
                ]
            });
            return true;
        }

        // ======================== 2. DEPOSIT SALDO PEMBELI ========================
        if (cmd === 'dgdepo') {
            const amount = dg.parseRupiah(args[0]);
            if (!Number.isFinite(amount) || amount < st.minDepositUser) {
                return Reply(
                    `💳 *Deposit Saldo Belanja*\n` +
                    `> ◦ *Format :* \`${usedPrefix}dgdepo <nominal>\`\n` +
                    `> ◦ *Contoh :* \`${usedPrefix}dgdepo 25000\` atau \`${usedPrefix}dgdepo 50k\`\n` +
                    `> ◦ *Minimal :* ${dg.formatRupiah(st.minDepositUser)}`
                );
            }

            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            const dep = dg.createDepositRecord({
                userJid: m.sender,
                userName: m.pushName || 'User',
                chatJid: m.chat,
                amount
            });

            // Jika Auto-QRIS Gateway aktif, proses deposit saldo otomatis realtime!
            const autoProvider = qrisAutoPay.getActiveProvider();
            if (autoProvider !== 'manual') {
                try {
                    const inv = await qrisAutoPay.createAutoQrisInvoice({
                        refId: dep.depId,
                        amount: dep.amount,
                        customerName: dep.userName,
                        description: `DEPOSIT ${dep.depId}`,
                        Dinz
                    });
                    if (inv && inv.qrBuffer) {
                        const expStr = moment(inv.expiresAt).tz(global.timezone || 'Asia/Jakarta').format('HH:mm:ss [WIB]');
                        const autoCap =
                            `\`⚡ ${toBoldSans('DEPOSIT SALDO QRIS OTOMATIS')}\`\n\n` +
                            `> ◦ *ID Deposit :* \`${dep.depId}\`\n` +
                            `> ◦ *Saldo Masuk :* *${dg.formatRupiah(dep.amount)}*\n` +
                            `${inv.fee > 0 ? `> ◦ *${inv.uniqueCode ? 'Kode Unik' : 'Biaya QRIS'} :* +${dg.formatRupiah(inv.fee)}\n` : ''}` +
                            `> ◦ *TOTAL BAYAR PERSIS :* *${dg.formatRupiah(inv.payAmount)}*\n` +
                            `> ◦ *Batas Waktu :* ${expStr}\n\n` +
                            `> ✅ *OTOMATIS MASUK!* Scan QRIS dengan nominal persis di atas, saldo otomatis bertambah tanpa menunggu Owner.`;
                        await Dinz.sendMessage(m.chat, { image: inv.qrBuffer, caption: autoCap }, { quoted: m });

                        qrisAutoPay.startPaymentMonitor({
                            invoice: inv,
                            onPaid: async () => {
                                const curDep = dg.getDepositById(dep.depId);
                                if (!curDep || curDep.status === 'APPROVED') return;
                                const newBal = dg.addUserBalance(curDep.userJid, curDep.amount);
                                dg.updateDepositRecord(curDep.depId, { status: 'APPROVED', payAmount: inv.payAmount });
                                await Dinz.sendMessage(curDep.chatJid || m.chat, {
                                    text:
                                        `✅ *Deposit Saldo Otomatis Berhasil!*\n` +
                                        `> ◦ *ID :* \`${curDep.depId}\`\n` +
                                        `> ◦ *Saldo Masuk :* +*${dg.formatRupiah(curDep.amount)}*\n` +
                                        `> ◦ *Saldo Kamu :* *${dg.formatRupiah(newBal)}*`
                                }).catch(() => {});
                                const ownerJid = getMainOwnerJid(botCtx, Dinz);
                                if (ownerJid && ownerJid !== (curDep.chatJid || m.chat) && !Dinz.isTelegram) {
                                    await Dinz.sendMessage(ownerJid, {
                                        text: `⚡ *DEPOSIT AUTO MASUK* • \`${curDep.depId}\` • ${curDep.userName} • +*${dg.formatRupiah(curDep.amount)}*`
                                    }).catch(() => {});
                                }
                            },
                            onExpired: async () => {
                                const curDep = dg.getDepositById(dep.depId);
                                if (!curDep || curDep.status !== 'PENDING') return;
                                dg.updateDepositRecord(curDep.depId, { status: 'EXPIRED' });
                                await Dinz.sendMessage(curDep.chatJid || m.chat, {
                                    text: `⌛ *Tiket Deposit \`${dep.depId}\` Kadaluarsa.* Silakan buat tiket baru dengan \`${usedPrefix}dgdepo <nominal>\`.`
                                }).catch(() => {});
                            }
                        });

                        await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                        return true;
                    }
                } catch (autoDepErr) {
                    console.warn('[Auto-QRIS Depo] Fallback manual:', autoDepErr?.message || autoDepErr);
                }
            }

            const qCfg = qrisStore.getQrisConfig ? qrisStore.getQrisConfig(Dinz) : { payload: '' };
            const cap =
                `\`💳 ${toBoldSans('TIKET DEPOSIT SALDO')}\`\n\n` +
                `> ◦ *ID Deposit :* \`${dep.depId}\`\n` +
                `> ◦ *Nominal :* *${dg.formatRupiah(dep.amount)}*\n` +
                `> ◦ *Status :* ⏳ Menunggu Pembayaran\n\n` +
                `> Transfer sesuai nominal di atas, lalu kirim bukti transfer ke Owner agar saldo masuk otomatis.`;

            let sentImg = false;
            if (qCfg?.payload && typeof qrisStore.convertStaticToDynamicQris === 'function') {
                try {
                    const dyn = qrisStore.convertStaticToDynamicQris(qCfg.payload, dep.amount, { feeType: qCfg.feeType, feeValue: qCfg.feeValue });
                    const rawQr = await qrisStore.fetchQrImageBuffer(axios, dyn.payload);
                    const id = botCtx?.getBotIdentity ? botCtx.getBotIdentity(Dinz) : {};
                    const card = await qrisStore.renderDynamicQrisCard({
                        qrBuffer: rawQr,
                        merchantName: dyn.merchantName,
                        merchantCity: dyn.merchantCity,
                        amount: dyn.amount,
                        feeAmount: dyn.feeAmount,
                        total: dyn.total,
                        note: `DEPOSIT ${dep.depId}`,
                        botname: id.botname || global.botname
                    });
                    await Dinz.sendMessage(m.chat, { image: card, caption: cap }, { quoted: m });
                    sentImg = true;
                } catch (_) {}
            }
            if (!sentImg) {
                const staticQris = global.payment?.qris || global.image?.qris || '';
                if (staticQris && /^https?:\/\//i.test(staticQris)) {
                    await Dinz.sendMessage(m.chat, { image: { url: staticQris }, caption: cap }, { quoted: m });
                } else {
                    await Reply(cap);
                }
            }

            // Notifikasi Owner untuk ACC 1-klik
            const ownerJid = getMainOwnerJid(botCtx, Dinz);
            if (ownerJid && !Dinz.isTelegram) {
                const ownerMsg =
                    `\`🔔 REQUEST DEPOSIT USER\`\n` +
                    `> ◦ *ID :* \`${dep.depId}\`\n` +
                    `> ◦ *User :* ${dep.userName} (\`${dep.userJid.split('@')[0]}\`)\n` +
                    `> ◦ *Nominal :* *${dg.formatRupiah(dep.amount)}*\n` +
                    `> ◦ *ACC :* \`${usedPrefix}dgaccdepo ${dep.depId}\``;
                await Dinz.sendMessage(ownerJid, { text: ownerMsg }).catch(() => {});
            }

            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            return true;
        }

        // ======================== 3. SIMULASI DEVELOPMENT MODE (GRATIS!) ========================
        if (cmd === 'dgtest') {
            const sub = String(args[0] || '').toLowerCase();
            if (['sukses', 'gagal', 'pending'].includes(sub)) {
                if (!cfg.isDev) {
                    return Reply('⚠️ Fitur `.dgtest` hanya untuk *Development Mode*. Saat ini bot berada di *Production Mode*.');
                }
                await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
                try {
                    const testMap = {
                        sukses: { sku: 'xld10', customerNo: '087800001230', label: 'Simulasi XL 10.000 (Sukses)' },
                        gagal: { sku: 'xld10', customerNo: '087800001232', label: 'Simulasi XL 10.000 (Gagal)' },
                        pending: { sku: 'xld10', customerNo: '087800001233', label: 'Simulasi XL 10.000 (Pending)' }
                    };
                    const picked = testMap[sub];
                    const order = dg.createOrderRecord({
                        sku: picked.sku,
                        productName: picked.label,
                        brand: 'XL (TEST)',
                        category: 'Pulsa (TEST)',
                        customerNo: picked.customerNo,
                        modalPrice: 10000,
                        sellPrice: dg.calculateSellPrice(10000),
                        paymentMethod: 'dev-test',
                        status: 'PROCESSING',
                        testing: true,
                        buyerJid: m.sender,
                        buyerName: m.pushName || 'User',
                        chatJid: m.chat
                    });
                    await processOrderToDigiflazz({ Dinz, m, botCtx, order, usedPrefix });
                    await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                } catch (err) {
                    await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                    return Reply(`❌ Simulasi gagal:\n> ${err?.message || err}`);
                }
                return true;
            }

            const caption =
                `\`🧪 ${toBoldSans('SIMULASI TRANSAKSI DEVELOPMENT')}\`\n\n` +
                `> ◦ *Status API :* ${cfg.isDev ? '🧪 DEVELOPMENT (Aman, Tanpa Potong Saldo)' : '🚀 PRODUCTION (Transaksi Asli)'}\n` +
                `> ◦ *SKU Uji Resmi :* \`xld10\`\n\n` +
                `*Pilih Skenario Testing:*\n` +
                `> ◦ \`${usedPrefix}dgtest sukses\` — Simulasi Transaksi Sukses + SN\n` +
                `> ◦ \`${usedPrefix}dgtest pending\` — Simulasi Status Pending\n` +
                `> ◦ \`${usedPrefix}dgtest gagal\` — Simulasi Gagal`;

            await dg.sendDigiflazzCard({
                Dinz, m, botCtx,
                text: caption,
                buttons: [
                    { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '✅ Tes Sukses', id: `${usedPrefix}dgtest sukses` }) },
                    { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '⏳ Tes Pending', id: `${usedPrefix}dgtest pending` }) },
                    { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '❌ Tes Gagal', id: `${usedPrefix}dgtest gagal` }) }
                ]
            });
            return true;
        }

        // ======================== 4. CEK STATUS ORDER & SN ========================
        if (cmd === 'dgcek') {
            const refId = String(args[0] || '').trim().toUpperCase();
            if (!refId) {
                return Reply(`🔍 Masukkan Ref ID pesanan!\n> Contoh: \`${usedPrefix}dgcek DG123ABC\``);
            }
            const order = dg.getOrderByRef(refId);
            if (!order) {
                return Reply(`❌ Pesanan dengan Ref ID \`${refId}\` tidak ditemukan.`);
            }
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                let latest = order;
                if (order.status === 'PROCESSING') {
                    const res = await dg.executeTransaction({
                        sku: order.sku,
                        customerNo: order.customerNo,
                        refId: order.refId
                    });
                    latest = dg.updateOrderRecord(order.refId, {
                        status: res.status,
                        sn: res.sn || order.sn,
                        rc: res.rc,
                        message: res.message
                    }) || order;
                }
                await dg.sendDigiflazzCard({
                    Dinz, m, botCtx,
                    text: buildReceiptText(latest),
                    buttons: latest.status === 'PROCESSING'
                        ? [{ name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '🔄 Refresh Status', id: `${usedPrefix}dgcek ${latest.refId}` }) }]
                        : [{ name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '🛒 Katalog Digiflazz', id: `${usedPrefix}dg` }) }]
                });
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal cek status \`${refId}\`:\n> ${err?.message || err}`);
            }
            return true;
        }

        // ======================== 5. RIWAYAT PEMBELI ========================
        if (cmd === 'dgriwayat') {
            const rows = dg.listOrders({ buyerJid: m.sender, limit: 10 });
            if (!rows.length) {
                return Reply(`📋 Kamu belum memiliki riwayat transaksi Digiflazz.\n> Mulai belanja: \`${usedPrefix}dg\``);
            }
            const lines = rows.map((o, i) =>
                `> *${i + 1}.* \`${o.refId}\` • ${statusBadge(o.status)}\n` +
                `> ${o.productName} (${o.customerNo}) — *${dg.formatRupiah(o.sellPrice)}*`
            ).join('\n');

            await dg.sendDigiflazzCard({
                Dinz, m, botCtx,
                text: `\`📋 ${toBoldSans('RIWAYAT TRANSAKSI KAMU')}\`\n\n${lines}\n\n> Cek detail & SN: \`${usedPrefix}dgcek <REF_ID>\``,
                buttons: [
                    { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '🛒 Buka Katalog', id: `${usedPrefix}dg` }) },
                    { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '💰 Saldo Kamu', id: `${usedPrefix}dgsaldoku` }) }
                ]
            });
            return true;
        }

        // ======================== 6. CEK PELANGGAN PLN ========================
        if (cmd === 'dgpln') {
            const meter = String(args[0] || '').replace(/[^0-9]/g, '');
            if (!meter) return Reply(`⚡ Format: \`${usedPrefix}dgpln <nomor_meter_pln>\``);
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                const info = await dg.checkPlnSubscriber(meter);
                await Reply(
                    `\`⚡ INFO PELANGGAN PLN\`\n` +
                    `> ◦ *No. Meter :* \`${info.meterNo}\`\n` +
                    `> ◦ *ID Pelanggan :* \`${info.subscriberId}\`\n` +
                    `> ◦ *Nama :* *${info.name}*\n` +
                    `> ◦ *Daya / Tarif :* ${info.segmentPower}`
                );
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal cek PLN:\n> ${err?.message || err}`);
            }
            return true;
        }

        // ======================== 7. CARI PRODUK CEPAT ========================
        if (cmd === 'dgcari') {
            const q = String(text || '').trim();
            if (!q) return Reply(`🔎 Format: \`${usedPrefix}dgcari <kata kunci>\`\n> Contoh: \`${usedPrefix}dgcari ml 86\` atau \`${usedPrefix}dgcari telkomsel 10\``);
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                const hits = await dg.searchProducts(q, 15);
                if (!hits.length) {
                    await Dinz.sendMessage(m.chat, { react: { text: '⚠️', key: m.key } }).catch(() => {});
                    return Reply(`❌ Produk dengan kata \`${q}\` tidak ditemukan.`);
                }
                const lines = hits.map((p, i) =>
                    `> *${i + 1}.* ${p.name}\n` +
                    `> 💵 *${dg.formatRupiah(dg.calculateSellPrice(p.price))}* • SKU: \`${p.sku}\``
                ).join('\n');

                const selectRows = hits.map((p) => ({
                    title: p.name.slice(0, 58),
                    description: `${dg.formatRupiah(dg.calculateSellPrice(p.price))} • ${p.brand} • ${p.sku}`,
                    id: `${usedPrefix}dg item ${p.sku}`
                }));

                await dg.sendDigiflazzCard({
                    Dinz, m, botCtx,
                    text: `\`🔎 ${toBoldSans(`HASIL PENCARIAN: ${q.toUpperCase()}`)}\`\n\n${lines}\n\n> Beli langsung: \`${usedPrefix}dgbeli <SKU> <NOMOR_TUJUAN>\``,
                    buttons: [
                        {
                            name: 'single_select',
                            buttonParamsJson: JSON.stringify({
                                title: '🛒 Pilih Produk',
                                sections: [{ title: `Hasil "${q}" (${hits.length})`, rows: selectRows }]
                            })
                        },
                        { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '📂 Semua Kategori', id: `${usedPrefix}dg` }) }
                    ]
                });
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal mencari produk:\n> ${err?.message || err}`);
            }
            return true;
        }

        // ======================== 8. BELI LANGSUNG (.dgbeli <sku> <tujuan>) ========================
        if (cmd === 'dgbeli') {
            const sku = String(args[0] || '').trim();
            const customerNo = String(args.slice(1).join('') || '').trim();
            if (!sku) {
                return Reply(
                    `🛒 *Beli Produk Digiflazz*\n` +
                    `> ◦ *Format :* \`${usedPrefix}dgbeli <SKU> <NO_TUJUAN>\`\n` +
                    `> ◦ *Contoh :* \`${usedPrefix}dgbeli xld10 087800001230\`\n` +
                    `> ◦ *Lihat Katalog :* \`${usedPrefix}dg\` atau \`${usedPrefix}dgcari <nama>\``
                );
            }
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                let prod = await dg.findProductBySku(sku);
                // Izinkan SKU dummy xld10 saat Development Mode walau tidak muncul di price-list
                if (!prod && cfg.isDev && sku.toLowerCase() === 'xld10') {
                    prod = { sku: 'xld10', name: 'XL 10.000 (Dev Test SKU)', brand: 'XL', category: 'Pulsa', price: 10000 };
                }
                if (!prod) {
                    await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                    return Reply(`❌ Produk dengan SKU \`${sku}\` tidak ditemukan atau sedang gangguan.\n> Cari SKU aktif dengan \`${usedPrefix}dgcari <nama>\`.`);
                }
                if (!customerNo) {
                    setSession(m, { step: 'awaiting_target', product: prod });
                    await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                    return Reply(
                        `📝 *Masukkan Nomor Tujuan / ID Game*\n` +
                        `> ◦ *Produk :* ${prod.name}\n` +
                        `> ◦ *Harga :* *${dg.formatRupiah(dg.calculateSellPrice(prod.price))}*\n\n` +
                        `> Balas pesan ini dengan *Nomor HP / ID Game* tujuan (atau ketik *batal*).`
                    );
                }
                await showPaymentChoice({ Dinz, m, botCtx, product: prod, customerNo, usedPrefix, isCreator });
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal memproses pembelian:\n> ${err?.message || err}`);
            }
            return true;
        }

        // ======================== 9. ROUTER KATALOG & NAVIGASI INTERAKTIF (.dg ...) ========================
        const SHORTCUT_CAT_KEYWORDS = {
            topup: 'game',
            topupgame: 'game',
            pulsa: 'pulsa',
            paketdata: 'data',
            kuota: 'data',
            pln: 'pln',
            tokenpln: 'pln',
            ewallet: 'e-money'
        };
        const SUB_SHORTCUTS = {
            game: 'game',
            games: 'game',
            pulsa: 'pulsa',
            data: 'data',
            kuota: 'data',
            pln: 'pln',
            listrik: 'pln',
            emoney: 'e-money',
            ewallet: 'e-money',
            voucher: 'voucher'
        };

        let sub = String(args[0] || '').toLowerCase();
        const shortcutKw = SHORTCUT_CAT_KEYWORDS[cmd] || SUB_SHORTCUTS[sub] || '';
        if (shortcutKw) {
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                const categories = await dg.getCategories();
                CAT_INDEX_CACHE.categories = categories;
                const foundIdx = categories.findIndex((c) => String(c.name || '').toLowerCase().includes(shortcutKw));
                if (foundIdx >= 0) {
                    sub = 'cat';
                    args[1] = String(foundIdx);
                    args[2] = '1';
                }
            } catch (_) {}
        }

        // 9A. Batal sesi
        if (sub === 'batal' || sub === 'cancel') {
            clearSession(m);
            return Reply('✅ Sesi belanja Digiflazz dibatalkan.');
        }

        // 9B. Konfirmasi sudah bayar QRIS (.dg paid <REF_ID>)
        if (sub === 'paid') {
            const refId = String(args[1] || '').trim().toUpperCase();
            const order = dg.getOrderByRef(refId);
            if (!order) return Reply(`❌ Order \`${refId || '-'}\` tidak ditemukan.`);
            if (order.status === 'SUCCESS') return Reply(`✅ Order \`${order.refId}\` sudah selesai sukses!`);

            dg.updateOrderRecord(order.refId, { status: 'WAITING_ACC' });
            await Reply(
                `🟡 *Konfirmasi Pembayaran Diterima!*\n` +
                `> ◦ *Ref ID :* \`${order.refId}\`\n` +
                `> ◦ *Status :* Menunggu verifikasi Owner.\n` +
                `> Pesanan akan otomatis diproses ke Digiflazz begitu Owner ACC.`
            );

            // Kirim notifikasi tombol ACC 1-klik ke Owner!
            const ownerJid = getMainOwnerJid(botCtx, Dinz);
            if (ownerJid && !Dinz.isTelegram) {
                const ownerText =
                    `\`🔔 KONFIRMASI BAYAR QRIS\`\n\n` +
                    `> ◦ *Ref ID :* \`${order.refId}\`\n` +
                    `> ◦ *Pembeli :* ${order.buyerName} (\`${order.buyerJid.split('@')[0]}\`)\n` +
                    `> ◦ *Produk :* ${order.productName} (\`${order.sku}\`)\n` +
                    `> ◦ *Tujuan :* \`${order.customerNo}\`\n` +
                    `> ◦ *Total Bayar :* *${dg.formatRupiah(order.sellPrice)}*\n` +
                    `> ◦ *Modal :* ${dg.formatRupiah(order.modalPrice)} (Profit: +${dg.formatRupiah(order.profit)})\n\n` +
                    `> ACC: \`${usedPrefix}dgacc ${order.refId}\` • Tolak: \`${usedPrefix}dgtolak ${order.refId}\``;
                const ownerFakeM = { chat: ownerJid, sender: ownerJid, key: m.key };
                await dg.sendDigiflazzCard({
                    Dinz,
                    m: ownerFakeM,
                    botCtx,
                    text: ownerText,
                    buttons: [
                        { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '✅ ACC & Proses Sekarang', id: `${usedPrefix}dgacc ${order.refId}` }) },
                        { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '❌ Tolak Order', id: `${usedPrefix}dgtolak ${order.refId}` }) }
                    ]
                }).catch(() => {});
            }
            return true;
        }

        // 9C. Proses pembayaran (.dg pay saldo|qris|owner)
        if (sub === 'pay') {
            const method = String(args[1] || '').toLowerCase();
            const lockKey = dg.normalizeUserKey(m.sender);
            if (CHECKOUT_LOCKS.has(lockKey)) {
                return Reply('⏳ Transaksi sebelumnya masih diproses, tunggu beberapa detik...');
            }
            const sess = getSession(m);
            if (!sess || !sess.product || !sess.customerNo) {
                return Reply(`⚠️ Sesi belanja sudah kedaluwarsa. Mulai ulang dengan \`${usedPrefix}dg\`.`);
            }
            const prod = sess.product;
            const sellPrice = dg.calculateSellPrice(prod.price, prod.sku);

            CHECKOUT_LOCKS.add(lockKey);
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});

            try {
                if (method === 'owner') {
                    if (!isCreator) {
                        await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                        return Reply(global.mess.owner);
                    }
                    clearSession(m);
                    const order = dg.createOrderRecord({
                        sku: prod.sku,
                        productName: prod.name,
                        brand: prod.brand,
                        category: prod.category,
                        customerNo: sess.customerNo,
                        modalPrice: prod.price,
                        sellPrice,
                        paymentMethod: 'owner',
                        status: 'PROCESSING',
                        testing: cfg.isDev,
                        buyerJid: m.sender,
                        buyerName: m.pushName || 'Owner',
                        chatJid: m.chat
                    });
                    await processOrderToDigiflazz({ Dinz, m, botCtx, order, usedPrefix });
                    await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                    return true;
                }

                if (method === 'saldo') {
                    const userBal = dg.getUserBalance(m.sender);
                    if (userBal < sellPrice) {
                        await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                        return Reply(
                            `❌ *Saldo kamu tidak mencukupi!*\n` +
                            `> ◦ *Saldo Kamu :* ${dg.formatRupiah(userBal)}\n` +
                            `> ◦ *Harga Produk :* ${dg.formatRupiah(sellPrice)}\n` +
                            `> 💡 Deposit saldo dengan \`${usedPrefix}dgdepo ${sellPrice}\` atau bayar lewat \`${usedPrefix}dg pay qris\`.`
                        );
                    }
                    dg.deductUserBalance(m.sender, sellPrice);
                    clearSession(m);
                    const order = dg.createOrderRecord({
                        sku: prod.sku,
                        productName: prod.name,
                        brand: prod.brand,
                        category: prod.category,
                        customerNo: sess.customerNo,
                        modalPrice: prod.price,
                        sellPrice,
                        paymentMethod: 'saldo',
                        status: 'PROCESSING',
                        testing: cfg.isDev,
                        buyerJid: m.sender,
                        buyerName: m.pushName || 'User',
                        chatJid: m.chat
                    });
                    await processOrderToDigiflazz({ Dinz, m, botCtx, order, usedPrefix });
                    await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                    return true;
                }

                if (method === 'qris') {
                    clearSession(m);
                    const order = dg.createOrderRecord({
                        sku: prod.sku,
                        productName: prod.name,
                        brand: prod.brand,
                        category: prod.category,
                        customerNo: sess.customerNo,
                        modalPrice: prod.price,
                        sellPrice,
                        paymentMethod: 'qris',
                        status: 'PENDING_PAY',
                        testing: cfg.isDev,
                        buyerJid: m.sender,
                        buyerName: m.pushName || 'User',
                        chatJid: m.chat
                    });
                    await sendQrisInvoice({ Dinz, m, botCtx, axios, order, usedPrefix });
                    await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                    return true;
                }

                return Reply(`⚠️ Pilih metode pembayaran: \`${usedPrefix}dg pay saldo\` atau \`${usedPrefix}dg pay qris\`.`);
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Transaksi gagal:\n> ${err?.message || err}`);
            } finally {
                CHECKOUT_LOCKS.delete(lockKey);
            }
        }

        // 9D. Pilih produk per SKU (.dg item <sku>)
        if (sub === 'item') {
            const sku = String(args[1] || '').trim();
            if (!sku) return Reply(`⚠️ SKU kosong. Mulai dari \`${usedPrefix}dg\`.`);
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                const prod = await dg.findProductBySku(sku);
                if (!prod) {
                    await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                    return Reply(`❌ Produk \`${sku}\` tidak tersedia.`);
                }
                setSession(m, { step: 'awaiting_target', product: prod });
                const sellPrice = dg.calculateSellPrice(prod.price);
                const cap =
                    `\`🏷️ ${toBoldSans(prod.name)}\`\n\n` +
                    `> ◦ *Brand :* ${prod.brand} (${prod.category})\n` +
                    `> ◦ *SKU :* \`${prod.sku}\`\n` +
                    `> ◦ *Harga :* *${dg.formatRupiah(sellPrice)}*\n` +
                    `${prod.desc ? `> ◦ *Info :* ${prod.desc.slice(0, 140)}\n` : ''}\n` +
                    `📝 *Kirim Nomor HP / ID Game tujuan sekarang* (ketik langsung di chat ini)\n` +
                    `> Atau pakai format cepat: \`${usedPrefix}dgbeli ${prod.sku} <NO_TUJUAN>\``;

                await dg.sendDigiflazzCard({
                    Dinz, m, botCtx,
                    text: cap,
                    buttons: [
                        { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '❌ Batal', id: `${usedPrefix}dg batal` }) }
                    ]
                });
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal membuka detail produk:\n> ${err?.message || err}`);
            }
            return true;
        }

        // 9E. Daftar produk per Brand (.dg brand <catIdx> <brandIdx> [page])
        if (sub === 'brand') {
            const catIdx = parseInt(args[1], 10);
            const brandIdx = parseInt(args[2], 10);
            const page = Math.max(1, parseInt(args[3], 10) || 1);
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                if (!CAT_INDEX_CACHE.categories.length) {
                    CAT_INDEX_CACHE.categories = await dg.getCategories();
                }
                const catObj = CAT_INDEX_CACHE.categories[catIdx];
                if (!catObj) return Reply(`⚠️ Kategori tidak ditemukan. Buka ulang \`${usedPrefix}dg\`.`);

                let brands = CAT_INDEX_CACHE.brandsByCat.get(catObj.name);
                if (!brands) {
                    brands = await dg.getBrandsByCategory(catObj.name);
                    CAT_INDEX_CACHE.brandsByCat.set(catObj.name, brands);
                }
                const brandObj = brands[brandIdx];
                if (!brandObj) return Reply(`⚠️ Brand tidak ditemukan. Buka ulang \`${usedPrefix}dg cat ${catIdx}\`.`);

                const products = await dg.getProductsByBrand(catObj.name, brandObj.name);
                const perPage = 15;
                const totalPages = Math.max(1, Math.ceil(products.length / perPage));
                const curPage = Math.min(page, totalPages);
                const slice = products.slice((curPage - 1) * perPage, curPage * perPage);

                const lines = slice.map((p, idx) => {
                    const num = (curPage - 1) * perPage + idx + 1;
                    return `> *${num}.* ${p.name}\n> 💵 *${dg.formatRupiah(dg.calculateSellPrice(p.price))}* • SKU: \`${p.sku}\``;
                }).join('\n');

                const caption = st.buttonMode
                    ? `\`${categoryEmoji(catObj.name)} ${toBoldSans(brandObj.name)}\`\n` +
                      `> ◦ *Kategori :* ${catObj.name}\n` +
                      `> ◦ *Tersedia :* ${products.length} produk (Hal ${curPage}/${totalPages})\n\n` +
                      `> Pilih produk di bawah untuk langsung order.`
                    : `\`${categoryEmoji(catObj.name)} ${toBoldSans(`${brandObj.name} (${curPage}/${totalPages})`)}\`\n\n` +
                      `${lines}\n\n` +
                      `> Beli: \`${usedPrefix}beli <SKU> <TUJUAN>\``;

                const rows = slice.map((p) => ({
                    title: p.name.slice(0, 58),
                    description: `${dg.formatRupiah(dg.calculateSellPrice(p.price, p.sku))} • ${p.sku}`,
                    id: `${usedPrefix}dg item ${p.sku}`
                }));

                const buttons = [
                    {
                        name: 'single_select',
                        buttonParamsJson: JSON.stringify({
                            title: `🛒 Pilih Produk (${curPage}/${totalPages})`,
                            sections: [{ title: brandObj.name, rows }]
                        })
                    }
                ];
                if (curPage < totalPages) {
                    buttons.push({
                        name: 'quick_reply',
                        buttonParamsJson: JSON.stringify({ display_text: `➡️ Hal ${curPage + 1}`, id: `${usedPrefix}dg brand ${catIdx} ${brandIdx} ${curPage + 1}` })
                    });
                }
                buttons.push({
                    name: 'quick_reply',
                    buttonParamsJson: JSON.stringify({ display_text: '⬅️ Kembali', id: `${usedPrefix}dg cat ${catIdx}` })
                });

                await dg.sendDigiflazzCard({ Dinz, m, botCtx, text: caption, buttons });
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal memuat daftar produk:\n> ${err?.message || err}`);
            }
            return true;
        }

        // 9F. Daftar Brand dalam Kategori (.dg cat <catIdx> [page])
        if (sub === 'cat') {
            const catIdx = parseInt(args[1], 10);
            const page = Math.max(1, parseInt(args[2], 10) || 1);
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                if (!CAT_INDEX_CACHE.categories.length) {
                    CAT_INDEX_CACHE.categories = await dg.getCategories();
                }
                const catObj = CAT_INDEX_CACHE.categories[catIdx];
                if (!catObj) return Reply(`⚠️ Kategori tidak valid. Buka ulang \`${usedPrefix}toko\`.`);

                const brands = await dg.getBrandsByCategory(catObj.name);
                CAT_INDEX_CACHE.brandsByCat.set(catObj.name, brands);

                const perPage = 20;
                const totalPages = Math.max(1, Math.ceil(brands.length / perPage));
                const curPage = Math.min(page, totalPages);
                const slice = brands.slice((curPage - 1) * perPage, curPage * perPage);

                const lines = slice.map((b, i) => {
                    const realIdx = (curPage - 1) * perPage + i;
                    return `> *${realIdx + 1}.* *${b.name}* (${b.count} produk) • \`${usedPrefix}dg brand ${catIdx} ${realIdx}\``;
                }).join('\n');

                const caption = st.buttonMode
                    ? `\`${categoryEmoji(catObj.name)} ${toBoldSans(catObj.name)}\`\n` +
                      `> ◦ *Total Brand :* ${brands.length} (Hal ${curPage}/${totalPages})\n\n` +
                      `> Pilih brand di bawah ini.`
                    : `\`${categoryEmoji(catObj.name)} ${toBoldSans(`${catObj.name} (${curPage}/${totalPages})`)}\`\n\n${lines}`;

                const rows = slice.map((b, i) => {
                    const realIdx = (curPage - 1) * perPage + i;
                    return {
                        title: b.name.slice(0, 58),
                        description: `${b.count} produk • mulai ${dg.formatRupiah(dg.calculateSellPrice(b.minPrice))}`,
                        id: `${usedPrefix}dg brand ${catIdx} ${realIdx}`
                    };
                });

                const buttons = [
                    {
                        name: 'single_select',
                        buttonParamsJson: JSON.stringify({
                            title: `📂 Pilih Brand (${curPage}/${totalPages})`,
                            sections: [{ title: catObj.name, rows }]
                        })
                    }
                ];
                if (curPage < totalPages) {
                    buttons.push({
                        name: 'quick_reply',
                        buttonParamsJson: JSON.stringify({ display_text: `➡️ Hal ${curPage + 1}`, id: `${usedPrefix}dg cat ${catIdx} ${curPage + 1}` })
                    });
                }
                buttons.push({
                    name: 'quick_reply',
                    buttonParamsJson: JSON.stringify({ display_text: '🏠 Toko Utama', id: `${usedPrefix}toko` })
                });

                await dg.sendDigiflazzCard({ Dinz, m, botCtx, text: caption, buttons });
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal memuat brand:\n> ${err?.message || err}`);
            }
            return true;
        }

        // 9G. HALAMAN UTAMA TOKO (.toko / .dg)
        await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
        try {
            const categories = await dg.getCategories();
            CAT_INDEX_CACHE.categories = categories;
            const userBal = dg.getUserBalance(m.sender);
            const totalProds = categories.reduce((a, b) => a + b.count, 0);
            const isAutoQris = qrisAutoPay.getActiveProvider() !== 'manual';

            const catLines = categories.slice(0, 12).map((c, i) =>
                `> *${i + 1}.* ${categoryEmoji(c.name)} *${c.name}* (${c.count}) • \`${usedPrefix}dg cat ${i}\``
            ).join('\n');

            const caption = st.buttonMode
                ? `\`🛒 ${toBoldSans('TOKO TOPUP & PPOB')}\`\n\n` +
                  `> ◦ *Status :* ${cfg.isDev ? '🧪 Simulasi' : '🟢 Online 24 Jam'}\n` +
                  `> ◦ *Layanan :* ${totalProds} produk (${categories.length} kategori)\n` +
                  `> ◦ *Pembayaran :* ${isAutoQris ? '⚡ QRIS Otomatis & Saldo' : '📲 QRIS & Saldo'}\n` +
                  `> ◦ *Saldo Kamu :* *${dg.formatRupiah(userBal)}*\n\n` +
                  `> Pilih kategori di bawah, atau ketik \`${usedPrefix}cariproduk <nama>\`.`
                : `\`🛒 ${toBoldSans('TOKO TOPUP & PPOB')}\`\n` +
                  `> ◦ *Saldo Kamu :* *${dg.formatRupiah(userBal)}*\n\n` +
                  `${catLines}\n\n` +
                  `> Cepat: \`${usedPrefix}topupgame\` • \`${usedPrefix}pulsa\` • \`${usedPrefix}paketdata\` • \`${usedPrefix}cariproduk <nama>\``;

            const rows = categories.slice(0, 20).map((c, i) => ({
                title: `${categoryEmoji(c.name)} ${c.name}`,
                description: `${c.brandCount} brand • ${c.count} produk`,
                id: `${usedPrefix}dg cat ${i}`
            }));

            const buttons = [
                {
                    name: 'single_select',
                    buttonParamsJson: JSON.stringify({
                        title: '📂 Pilih Kategori',
                        sections: [{ title: 'Kategori Layanan', rows }]
                    })
                },
                {
                    name: 'quick_reply',
                    buttonParamsJson: JSON.stringify({ display_text: `💰 Saldo (${dg.formatRupiah(userBal)})`, id: `${usedPrefix}saldosaya` })
                },
                {
                    name: 'quick_reply',
                    buttonParamsJson: JSON.stringify({ display_text: '📋 Riwayat Order', id: `${usedPrefix}riwayatorder` })
                }
            ];

            await dg.sendDigiflazzCard({ Dinz, m, botCtx, text: caption, buttons });
            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
        } catch (err) {
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
            return Reply(`❌ Gagal membuka katalog Digiflazz:\n> ${err?.message || err}`);
        }
        return true;
    }
};
