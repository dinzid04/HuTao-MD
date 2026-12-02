/**
 * Digiflazz PPOB — KHUSUS OWNER & PENGATURAN (Kategori Terpisah: digiflazzowner)
 * Semua command manajemen, ACC pembayaran, profit, mode button/text, mode dev/prod,
 * deposit saldo user, tiket deposit Digiflazz, & rekap omzet/profit!
 */

const dg = require('../../services/digiflazz');
const qrisAutoPay = require('../../services/qris-autopay');
const shopPlugin = require('../digiflazz/digiflazz-shop');
const axios = require('axios');
const { toBoldSans } = require('../../utils/formatter');

function extractTargetUserJid(m, args) {
    const mentioned = m.mentionedJid?.[0] || m.quoted?.sender || '';
    if (mentioned) return dg.normalizeUserKey(mentioned);
    const raw = String(args[0] || '').trim();
    if (!raw) return '';
    if (raw.startsWith('tg_') || raw.endsWith('@telegram')) return raw;
    const digits = raw.replace(/[^0-9]/g, '');
    return digits.length >= 7 ? `${digits}@s.whatsapp.net` : '';
}

function maskSecret(str) {
    const s = String(str || '').trim();
    if (!s) return '❌ Belum diisi';
    if (s.length <= 10) return '••••••';
    return `${s.slice(0, 6)}••••${s.slice(-4)}`;
}

module.exports = {
    name: 'digiflazz-owner',
    category: 'digiflazzowner',
    isOwner: true,
    menuCommands: [
        'paneltoko 🅞', 'kelolaproduk 🅞', 'paymentgateway 🅞',
        'saldomeldapay 🅞', 'tarikmeldapay 🅞', 'cektarikmeldapay 🅞',
        'saldodigiflazz 🅞', 'aturprofit 🅞', 'sinkronproduk 🅞',
        'modedigiflazz 🅞', 'tampilantoko 🅞', 'rekaptransaksi 🅞',
        'tiketdeposit 🅞', 'setujuiorder 🅞', 'tolakorder 🅞',
        'setujuideposit 🅞', 'tambahsaldo 🅞', 'kurangisaldo 🅞',
        'cekipserver 🅞', 'infokonfig 🅞'
    ],
    commands: [
        'paneltoko', 'dgpanel',
        'kelolaproduk', 'dgproduk',
        'paymentgateway', 'dgpg',
        'saldomeldapay', 'mpsaldo',
        'tarikmeldapay', 'mpwd',
        'cektarikmeldapay', 'mpwdcek',
        'saldodigiflazz', 'dgsaldo',
        'aturprofit', 'dgprofit',
        'sinkronproduk', 'dgsync',
        'modedigiflazz', 'dgenv',
        'tampilantoko', 'dgmode',
        'rekaptransaksi', 'dgrekap',
        'tiketdeposit', 'dgtiket',
        'setujuiorder', 'dgacc',
        'tolakorder', 'dgtolak',
        'setujuideposit', 'dgaccdepo',
        'tambahsaldo', 'dgaddsaldo',
        'kurangisaldo', 'dgdelsaldo',
        'cekipserver', 'dgip',
        'infokonfig', 'dgconfig'
    ],

    async execute(ctx) {
        const { Dinz, m, command, args, isCreator, Reply, usedPrefix = '.', botCtx } = ctx;
        if (!isCreator) return Reply(global.mess.owner);
        if (Dinz?.isJadibot) return Reply('❌ Menu Owner Digiflazz hanya dapat diakses dari *Bot Utama*.');

        const rawCmd = String(command || '').toLowerCase();
        const OWNER_ALIAS_MAP = {
            paneltoko: 'dgpanel',
            kelolaproduk: 'dgproduk',
            paymentgateway: 'dgpg',
            saldomeldapay: 'mpsaldo',
            tarikmeldapay: 'mpwd',
            cektarikmeldapay: 'mpwdcek',
            saldodigiflazz: 'dgsaldo',
            aturprofit: 'dgprofit',
            sinkronproduk: 'dgsync',
            modedigiflazz: 'dgenv',
            tampilantoko: 'dgmode',
            rekaptransaksi: 'dgrekap',
            tiketdeposit: 'dgtiket',
            setujuiorder: 'dgacc',
            tolakorder: 'dgtolak',
            setujuideposit: 'dgaccdepo',
            tambahsaldo: 'dgaddsaldo',
            kurangisaldo: 'dgdelsaldo',
            cekipserver: 'dgip',
            infokonfig: 'dgconfig'
        };
        const cmd = OWNER_ALIAS_MAP[rawCmd] || rawCmd;
        const st = dg.getSettings();
        const cfg = dg.getApiConfig();

        // ======================== 1. DASHBOARD OWNER (.dgpanel) ========================
        if (cmd === 'dgpanel') {
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            const sum = dg.getSalesSummary();
            let balText = 'Gagal cek';
            try {
                const bal = await dg.checkBalance();
                balText = bal.depositText;
            } catch (e) {
                balText = `⚠️ ${e.message.slice(0, 60)}`;
            }

            const profitDesc = st.profitType === 'percent' ? `+${st.profitValue}%` : `+${dg.formatRupiah(st.profitValue)}`;
            const caption =
                `\`👑 ${toBoldSans('PANEL OWNER DIGIFLAZZ')}\`\n\n` +
                `> ◦ *Environment :* ${cfg.isDev ? '🧪 DEVELOPMENT (Simulasi)' : '🚀 PRODUCTION (Live)'}\n` +
                `> ◦ *Saldo Digiflazz :* *${balText}*\n` +
                `> ◦ *Mode Tampilan :* ${st.buttonMode ? '🔘 Button + Gambar' : '📝 Teks + Gambar'}\n` +
                `> ◦ *Margin Profit :* *${profitDesc}*\n` +
                `> ◦ *Transaksi Sukses :* ${sum.successCount} / ${sum.totalOrders}\n` +
                `> ◦ *Total Omzet :* *${dg.formatRupiah(sum.totalOmzet)}*\n` +
                `> ◦ *Profit Bersih :* *${dg.formatRupiah(sum.totalProfit)}*\n` +
                `> ◦ *Menunggu ACC :* ${sum.pendingAcc} order • ${sum.pendingDep} deposit\n\n` +
                `*⚙️ Perintah Pengaturan Owner:*\n` +
                `> ◦ \`${usedPrefix}dgmode button/text\` — Atur mode button\n` +
                `> ◦ \`${usedPrefix}dgenv dev/prod\` — Ganti mode Development/Production\n` +
                `> ◦ \`${usedPrefix}dgprofit 1000\` atau \`5%\` — Atur keuntungan\n` +
                `> ◦ \`${usedPrefix}dgsync\` — Refresh daftar harga Digiflazz\n` +
                `> ◦ \`${usedPrefix}dgrekap\` — Rekap omzet & order pending`;

            await dg.sendDigiflazzCard({
                Dinz, m, botCtx,
                text: caption,
                buttons: [
                    { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '🔄 Sync Harga', id: `${usedPrefix}dgsync` }) },
                    { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: st.buttonMode ? '📝 Ubah ke Mode Teks' : '🔘 Aktifkan Mode Button', id: `${usedPrefix}dgmode ${st.buttonMode ? 'text' : 'button'}` }) },
                    { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '📊 Rekap & Pending', id: `${usedPrefix}dgrekap` }) },
                    { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '🧪 Uji Simulasi Dev', id: `${usedPrefix}dgtest` }) }
                ]
            });
            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            return true;
        }

        // ======================== 2. CEK SALDO AKUN DIGIFLAZZ (.dgsaldo) ========================
        if (cmd === 'dgsaldo') {
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                const bal = await dg.checkBalance();
                await dg.sendDigiflazzCard({
                    Dinz, m, botCtx,
                    text:
                        `\`💰 ${toBoldSans('SALDO AKUN DIGIFLAZZ')}\`\n\n` +
                        `> ◦ *Username :* \`${bal.username}\`\n` +
                        `> ◦ *Mode API :* ${bal.mode.toUpperCase()}\n` +
                        `> ◦ *Saldo Deposit :* *${bal.depositText}*\n\n` +
                        `> 💡 Isi saldo Digiflazz: \`${usedPrefix}dgtiket 200000 BCA NamaPemilik\``,
                    buttons: [
                        { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '👑 Panel Owner', id: `${usedPrefix}dgpanel` }) },
                        { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '🔄 Sync Harga', id: `${usedPrefix}dgsync` }) }
                    ]
                });
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal cek saldo Digiflazz:\n> ${err?.message || err}`);
            }
            return true;
        }

        // ======================== 3. TOGGLE MODE BUTTON ON / OFF (.dgmode) ========================
        if (cmd === 'dgmode') {
            const sub = String(args[0] || '').toLowerCase();
            if (['on', 'button', 'btn', 'aktif', '1'].includes(sub)) {
                dg.updateSettings({ buttonMode: true });
                return Reply(
                    `✅ *Mode Tampilan Digiflazz: BUTTON + GAMBAR (Aktif)*\n` +
                    `> Semua menu katalog, checkout, dan panel owner akan menampilkan tombol interaktif.`
                );
            }
            if (['off', 'text', 'teks', 'nonbutton', 'normal', '0'].includes(sub)) {
                dg.updateSettings({ buttonMode: false });
                return Reply(
                    `✅ *Mode Tampilan Digiflazz: TEKS + GAMBAR (Non-Button)*\n` +
                    `> Aktifkan kembali button kapan saja dengan \`${usedPrefix}dgmode button\`.`
                );
            }
            return Reply(
                `⚙️ *Pengaturan Mode Tampilan Digiflazz*\n` +
                `> ◦ *Saat Ini :* ${st.buttonMode ? '🔘 Button + Gambar' : '📝 Teks + Gambar (Tanpa Button)'}\n` +
                `> ◦ Aktifkan Button: \`${usedPrefix}dgmode button\`\n` +
                `> ◦ Matikan Button: \`${usedPrefix}dgmode text\``
            );
        }

        // ======================== 4. GANTI DEVELOPMENT / PRODUCTION (.dgenv) ========================
        if (cmd === 'dgenv') {
            const sub = String(args[0] || '').toLowerCase();
            if (['dev', 'development', 'test', 'sandbox'].includes(sub)) {
                dg.updateSettings({ mode: 'development' });
                return Reply(
                    `🧪 *Digiflazz dialihkan ke DEVELOPMENT MODE*\n` +
                    `> Semua transaksi memakai \`Development Key\` + \`testing: true\` (aman untuk uji coba tanpa potong saldo).`
                );
            }
            if (['prod', 'production', 'live'].includes(sub)) {
                if (!cfg.hasProdKey) {
                    return Reply('❌ `prodKey` belum diisi di `settings.js` (`global.digiflazz.prodKey`).');
                }
                dg.updateSettings({ mode: 'production' });
                return Reply(
                    `🚀 *Digiflazz dialihkan ke PRODUCTION MODE*\n` +
                    `> Transaksi sekarang memakai \`Production Key\` asli (memotong saldo deposit Digiflazz).\n` +
                    `> Pastikan di dashboard Digiflazz tab *Production* sudah aktif & saldo deposit terisi!`
                );
            }
            return Reply(
                `⚙️ *Environment API Digiflazz*\n` +
                `> ◦ *Mode Saat Ini :* ${cfg.isDev ? '🧪 DEVELOPMENT' : '🚀 PRODUCTION'}\n` +
                `> ◦ Mode Simulasi: \`${usedPrefix}dgenv dev\`\n` +
                `> ◦ Mode Transaksi Asli: \`${usedPrefix}dgenv prod\``
            );
        }

        // ======================== 5. ATUR PROFIT MARGIN (.dgprofit) ========================
        if (cmd === 'dgprofit') {
            const raw = String(args[0] || '').trim();
            if (!raw) {
                const cur = st.profitType === 'percent' ? `${st.profitValue}%` : dg.formatRupiah(st.profitValue);
                return Reply(
                    `💰 *Margin Keuntungan Digiflazz*\n` +
                    `> ◦ *Saat Ini :* *+${cur}* per transaksi\n` +
                    `> ◦ Profit nominal (Rp): \`${usedPrefix}dgprofit 1500\`\n` +
                    `> ◦ Profit persen (%): \`${usedPrefix}dgprofit 5%\`\n` +
                    `> ◦ Tanpa profit (harga modal): \`${usedPrefix}dgprofit 0\``
                );
            }
            if (raw.endsWith('%')) {
                const pct = parseFloat(raw.slice(0, -1).replace(',', '.'));
                if (!Number.isFinite(pct) || pct < 0 || pct > 200) {
                    return Reply('❌ Persentase profit tidak valid (isi antara 0% sampai 200%).');
                }
                dg.updateSettings({ profitType: 'percent', profitValue: pct });
                return Reply(`✅ Margin keuntungan Digiflazz diatur ke *+${pct}%* dari harga modal.`);
            }
            const nom = dg.parseRupiah(raw);
            if (!Number.isFinite(nom) || nom < 0) {
                return Reply(`❌ Format profit tidak valid. Contoh: \`${usedPrefix}dgprofit 1000\` atau \`${usedPrefix}dgprofit 5%\`.`);
            }
            dg.updateSettings({ profitType: 'fixed', profitValue: nom });
            return Reply(`✅ Margin keuntungan Digiflazz diatur ke *+${dg.formatRupiah(nom)}* per transaksi.`);
        }

        // ======================== 6. SYNC PRICE-LIST (.dgsync) ========================
        if (cmd === 'dgsync') {
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                const list = await dg.getPriceList({ cmd: 'prepaid', force: true });
                const cats = await dg.getCategories(false);
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                return Reply(
                    `✅ *Sinkronisasi Harga Digiflazz Berhasil!*\n` +
                    `> ◦ *Produk Aktif :* ${list.length} layanan\n` +
                    `> ◦ *Total Kategori :* ${cats.length} kategori\n` +
                    `> ◦ *Mode API :* ${cfg.mode.toUpperCase()}`
                );
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal sinkronisasi harga:\n> ${err?.message || err}`);
            }
        }

        // ======================== 7. ACC & TOLAK ORDER QRIS (.dgacc / .dgtolak) ========================
        if (cmd === 'dgacc') {
            const refId = String(args[0] || '').trim().toUpperCase();
            if (!refId) return Reply(`✅ Format: \`${usedPrefix}dgacc <REF_ID>\``);
            const order = dg.getOrderByRef(refId);
            if (!order) return Reply(`❌ Order \`${refId}\` tidak ditemukan.`);
            if (order.status === 'SUCCESS') return Reply(`✅ Order \`${refId}\` sudah berstatus SUKSES.`);

            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                dg.updateOrderRecord(order.refId, { status: 'PROCESSING' });
                const updated = await shopPlugin.processOrderToDigiflazz({ Dinz, m, botCtx, order, usedPrefix });

                // Kirim struk hasil ke chat pembeli jika berbeda dengan chat owner
                if (order.chatJid && order.chatJid !== m.chat && !Dinz.isTelegram) {
                    await Dinz.sendMessage(order.chatJid, { text: shopPlugin.buildReceiptText(updated) }).catch(() => {});
                }
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal memproses order \`${refId}\`:\n> ${err?.message || err}`);
            }
            return true;
        }

        if (cmd === 'dgtolak') {
            const refId = String(args[0] || '').trim().toUpperCase();
            const reason = args.slice(1).join(' ').trim() || 'Pembayaran tidak ditemukan / dibatalkan Owner';
            if (!refId) return Reply(`❌ Format: \`${usedPrefix}dgtolak <REF_ID> [alasan]\``);
            const order = dg.getOrderByRef(refId);
            if (!order) return Reply(`❌ Order \`${refId}\` tidak ditemukan.`);

            dg.updateOrderRecord(order.refId, { status: 'REJECTED', message: reason });
            if (order.chatJid && order.chatJid !== m.chat && !Dinz.isTelegram) {
                await Dinz.sendMessage(order.chatJid, {
                    text: `🚫 *Pesanan \`${order.refId}\` Ditolak Owner*\n> ◦ *Alasan :* ${reason}`
                }).catch(() => {});
            }
            return Reply(`✅ Order \`${order.refId}\` berhasil ditolak (${reason}).`);
        }

        // ======================== 8. KELOLA SALDO USER (.dgaddsaldo / .dgdelsaldo / .dgaccdepo) ========================
        if (cmd === 'dgaddsaldo' || cmd === 'dgdelsaldo') {
            const isAdd = cmd === 'dgaddsaldo';
            const targetJid = extractTargetUserJid(m, args);
            const rawNom = m.mentionedJid?.[0] || m.quoted?.sender ? (args[1] || args[0]) : args[1];
            const amount = dg.parseRupiah(rawNom);

            if (!targetJid || !Number.isFinite(amount) || amount <= 0) {
                return Reply(
                    `💰 *Kelola Saldo User Digiflazz*\n` +
                    `> ◦ Tambah: \`${usedPrefix}dgaddsaldo 6281234567890 25000\` (atau tag/reply)\n` +
                    `> ◦ Kurangi: \`${usedPrefix}dgdelsaldo 6281234567890 10000\``
                );
            }
            try {
                const newBal = isAdd ? dg.addUserBalance(targetJid, amount) : dg.deductUserBalance(targetJid, amount);
                return Reply(
                    `✅ *Saldo User Berhasil Diperbarui*\n` +
                    `> ◦ *User :* \`${targetJid.split('@')[0]}\`\n` +
                    `> ◦ *Perubahan :* ${isAdd ? '+' : '-'}${dg.formatRupiah(amount)}\n` +
                    `> ◦ *Saldo Sekarang :* *${dg.formatRupiah(newBal)}*`
                );
            } catch (err) {
                return Reply(`❌ ${err.message}`);
            }
        }

        if (cmd === 'dgaccdepo') {
            const depId = String(args[0] || '').trim().toUpperCase();
            if (!depId) return Reply(`💳 Format: \`${usedPrefix}dgaccdepo <DEP_ID>\``);
            const dep = dg.getDepositById(depId);
            if (!dep) return Reply(`❌ Tiket deposit \`${depId}\` tidak ditemukan.`);
            if (dep.status === 'APPROVED') return Reply(`✅ Deposit \`${depId}\` sudah pernah di-ACC sebelumnya.`);

            const newBal = dg.addUserBalance(dep.userJid, dep.amount);
            dg.updateDepositRecord(dep.depId, { status: 'APPROVED' });

            if (dep.chatJid && dep.chatJid !== m.chat && !Dinz.isTelegram) {
                await Dinz.sendMessage(dep.chatJid, {
                    text:
                        `✅ *Deposit Saldo Disetujui!*\n` +
                        `> ◦ *ID :* \`${dep.depId}\`\n` +
                        `> ◦ *Masuk :* +*${dg.formatRupiah(dep.amount)}*\n` +
                        `> ◦ *Saldo Kamu :* *${dg.formatRupiah(newBal)}*`
                }).catch(() => {});
            }

            return Reply(
                `✅ *Deposit \`${dep.depId}\` Berhasil Di-ACC!*\n` +
                `> ◦ *User :* ${dep.userName} (\`${dep.userJid.split('@')[0]}\`)\n` +
                `> ◦ *Nominal :* +*${dg.formatRupiah(dep.amount)}*\n` +
                `> ◦ *Saldo Baru User :* *${dg.formatRupiah(newBal)}*`
            );
        }

        // ======================== 9. REKAP OMZET & PENDING (.dgrekap) ========================
        if (cmd === 'dgrekap') {
            const sum = dg.getSalesSummary();
            const recent = dg.listOrders({ limit: 8 });
            const recentLines = recent.length
                ? recent.map((o, i) =>
                    `> *${i + 1}.* \`${o.refId}\` [${o.status}] • ${o.sku} • *${dg.formatRupiah(o.sellPrice)}*`
                ).join('\n')
                : '> (Belum ada transaksi)';

            const textOut =
                `\`📊 ${toBoldSans('REKAP PENJUALAN DIGIFLAZZ')}\`\n\n` +
                `> ◦ *Total Order :* ${sum.totalOrders} (${sum.successCount} sukses • ${sum.pendingCount} pending • ${sum.failedCount} gagal)\n` +
                `> ◦ *Menunggu ACC :* ${sum.pendingAcc} order • ${sum.pendingDep} deposit\n` +
                `> ◦ *Total Omzet :* *${dg.formatRupiah(sum.totalOmzet)}*\n` +
                `> ◦ *Total Modal :* ${dg.formatRupiah(sum.totalModal)}\n` +
                `> ◦ *Profit Bersih :* *${dg.formatRupiah(sum.totalProfit)}*\n` +
                `> ◦ *User Dompet :* ${sum.totalWalletUsers} user\n\n` +
                `*📋 8 Transaksi Terbaru:*\n${recentLines}`;

            await dg.sendDigiflazzCard({
                Dinz, m, botCtx,
                text: textOut,
                buttons: [
                    { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '👑 Panel Owner', id: `${usedPrefix}dgpanel` }) },
                    { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '💰 Saldo Digiflazz', id: `${usedPrefix}dgsaldo` }) }
                ]
            });
            return true;
        }

        // ======================== 10. BUAT TIKET DEPOSIT KE DIGIFLAZZ (.dgtiket) ========================
        if (cmd === 'dgtiket') {
            const amount = dg.parseRupiah(args[0]);
            const bank = String(args[1] || '').toUpperCase();
            const ownerName = args.slice(2).join(' ').trim();
            if (!Number.isFinite(amount) || !bank || !ownerName) {
                return Reply(
                    `🏦 *Buat Tiket Deposit Saldo Digiflazz*\n` +
                    `> ◦ *Format :* \`${usedPrefix}dgtiket <nominal> <BCA|MANDIRI|BRI|BNI> <nama_rekening>\`\n` +
                    `> ◦ *Contoh :* \`${usedPrefix}dgtiket 200000 BCA Dinz ID\``
                );
            }
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                const t = await dg.requestDigiflazzDeposit({ amount, bank, ownerName });
                await Reply(
                    `\`🏦 TIKET DEPOSIT DIGIFLAZZ\`\n` +
                    `> ◦ *Bank Tujuan :* *${t.bank}*\n` +
                    `> ◦ *Transfer Persis :* *${dg.formatRupiah(t.amount)}*\n` +
                    `> ◦ *Catatan/Berita :* \`${t.notes}\`\n` +
                    `> ⚠️ Transfer dengan nominal PERSIS hingga 3 digit unik agar saldo masuk otomatis!`
                );
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal membuat tiket deposit:\n> ${err?.message || err}`);
            }
            return true;
        }

        // ======================== 10B. KONFIGURASI AUTO-QRIS GATEWAY (.dgpg) ========================
        if (cmd === 'dgpg') {
            const sub = String(args[0] || '').toLowerCase();
            if (sub === 'meldapay' || sub === 'mp') {
                const apiKey = String(args[1] || '').trim();
                const webhookSecret = String(args[2] || '').trim();
                if (!apiKey) {
                    return Reply(
                        `⚡ *Setup Meldapay Auto-QRIS*\n` +
                        `> Format: \`${usedPrefix}dgpg meldapay <API_KEY>\`\n` +
                        `> Ambil API Key di menu *Profil* dashboard \`https://meldapay.com\`.`
                    );
                }
                qrisAutoPay.updateAutoPayConfig({
                    provider: 'meldapay',
                    meldapay: { apiKey, ...(webhookSecret ? { webhookSecret } : {}) }
                });
                let balInfo = '';
                try {
                    const b = await qrisAutoPay.meldapayGetBalance();
                    balInfo = `\n> ◦ Akun: *${b.username}* • Saldo: *${dg.formatRupiah(b.balance)}*`;
                } catch (e) {
                    balInfo = `\n> ⚠️ Tes koneksi: ${e.message}`;
                }
                return Reply(`✅ *Meldapay Auto-QRIS AKTIF!*${balInfo}\n> Semua pembayaran QRIS sekarang otomatis realtime!`);
            }
            if (sub === 'orkut') {
                const merchantId = String(args[1] || '').trim();
                const apiKey = String(args[2] || '').trim();
                const qrisStatic = args.slice(3).join(' ').trim();
                if (!merchantId || !apiKey) {
                    return Reply(`⚡ Format: \`${usedPrefix}dgpg orkut <MERCHANT_ID> <API_KEY> [QRIS_STATIS]\``);
                }
                qrisAutoPay.updateAutoPayConfig({
                    provider: 'orkut',
                    orkut: { merchantId, apiKey, ...(qrisStatic ? { qrisStatic } : {}) }
                });
                return Reply(`✅ *Auto-QRIS OrderKuota AKTIF!* (${merchantId})`);
            }
            if (sub === 'pakasir') {
                const slug = String(args[1] || '').trim();
                const apiKey = String(args[2] || '').trim();
                if (!slug || !apiKey) return Reply(`⚡ Format: \`${usedPrefix}dgpg pakasir <SLUG> <API_KEY>\``);
                qrisAutoPay.updateAutoPayConfig({ provider: 'pakasir', pakasir: { slug, apiKey } });
                return Reply(`✅ *Auto-QRIS Pakasir AKTIF!* (${slug})`);
            }
            if (sub === 'atlantic') {
                const apiKey = String(args[1] || '').trim();
                if (!apiKey) return Reply(`⚡ Format: \`${usedPrefix}dgpg atlantic <API_KEY>\``);
                qrisAutoPay.updateAutoPayConfig({ provider: 'atlantic', atlantic: { apiKey } });
                return Reply(`✅ *Auto-QRIS Atlantic H2H AKTIF!*`);
            }
            if (sub === 'off' || sub === 'manual') {
                qrisAutoPay.updateAutoPayConfig({ provider: 'manual' });
                return Reply(`✅ Auto-QRIS dimatikan (kembali ke ACC Owner 1-klik).`);
            }

            const activeProv = qrisAutoPay.getActiveProvider();
            return Reply(
                `\`⚡ PAYMENT GATEWAY QRIS\`\n\n` +
                `> ◦ *Aktif :* *${qrisAutoPay.getProviderDisplayName(activeProv)}*\n` +
                `> ◦ *Invoice Dipantau :* ${qrisAutoPay.getActiveMonitorsCount()}\n\n` +
                `*Aktifkan Meldapay (Rekomendasi):*\n` +
                `> \`${usedPrefix}dgpg meldapay <API_KEY>\`\n\n` +
                `*Provider Lain:*\n` +
                `> \`${usedPrefix}dgpg orkut <ID> <KEY>\`\n` +
                `> \`${usedPrefix}dgpg pakasir <SLUG> <KEY>\`\n` +
                `> \`${usedPrefix}dgpg atlantic <KEY>\`\n` +
                `> \`${usedPrefix}dgpg off\` (Matikan)`
            );
        }

        // ======================== 10B2. MELDAPAY SALDO & WITHDRAW (.mpsaldo / .mpwd / .mpwdcek) ========================
        if (cmd === 'mpsaldo') {
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                const b = await qrisAutoPay.meldapayGetBalance();
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                return Reply(
                    `\`💳 SALDO MELDAPAY\`\n\n` +
                    `> ◦ *Merchant :* ${b.username}\n` +
                    `> ◦ *Saldo Aktif :* *${dg.formatRupiah(b.balance)}*\n` +
                    `> ◦ *Pending :* ${dg.formatRupiah(b.pendingBalance)}\n` +
                    `> ◦ *Total Saldo :* *${dg.formatRupiah(b.totalBalance)}*\n\n` +
                    `> Tarik saldo: \`${usedPrefix}mpwd methods\``
                );
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal cek saldo Meldapay:\n> ${err?.message || err}`);
            }
        }

        if (cmd === 'mpwd') {
            const sub = String(args[0] || '').toLowerCase();
            if (!sub || sub === 'methods' || sub === 'list') {
                await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
                try {
                    const methods = await qrisAutoPay.meldapayGetWithdrawMethods();
                    const lines = methods.length
                        ? methods.map((x) => `> ◦ *${x.name}* (\`${x.method}\`) • Fee ${dg.formatRupiah(x.fee)} • Min ${dg.formatRupiah(x.min)}`).join('\n')
                        : '> (Tidak ada metode tersedia)';
                    await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                    return Reply(
                        `\`🏦 METODE WITHDRAW MELDAPAY\`\n\n${lines}\n\n` +
                        `*Cara Tarik Saldo:*\n` +
                        `> \`${usedPrefix}mpwd <nominal> <method> <nomor> <pin6digit>\`\n` +
                        `> Contoh: \`${usedPrefix}mpwd 50000 dana 08123456789 123456\``
                    );
                } catch (err) {
                    await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                    return Reply(`❌ Gagal memuat metode withdraw:\n> ${err?.message || err}`);
                }
            }

            const amount = dg.parseRupiah(args[0]);
            const method = String(args[1] || '').toLowerCase();
            const accountNumber = String(args[2] || '').trim();
            const pin = String(args[3] || '').trim();
            if (!Number.isFinite(amount) || amount <= 0 || !method || !accountNumber || !pin) {
                return Reply(`🏦 Format: \`${usedPrefix}mpwd <nominal> <method> <nomor> <pin>\`\n> Lihat method: \`${usedPrefix}mpwd methods\``);
            }
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                const res = await qrisAutoPay.meldapayWithdraw({ amount, method, accountNumber, pin });
                const d = res.data || {};
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                return Reply(
                    `\`✅ WITHDRAW MELDAPAY DIPROSES\`\n\n` +
                    `> ◦ *ID :* \`${d.id || '-'}\`\n` +
                    `> ◦ *Tujuan :* ${d.method || method} (\`${d.account_number || accountNumber}\`)\n` +
                    `> ◦ *Nominal :* *${dg.formatRupiah(d.amount || amount)}* (Fee ${dg.formatRupiah(d.fee || 0)})\n` +
                    `> ◦ *Status :* *${String(d.status || 'pending').toUpperCase()}*\n\n` +
                    `> Cek status: \`${usedPrefix}mpwdcek ${d.id || ''}\``
                );
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Withdraw gagal:\n> ${err?.message || err}`);
            }
        }

        if (cmd === 'mpwdcek') {
            const wdId = String(args[0] || '').trim();
            if (!wdId) return Reply(`🔎 Format: \`${usedPrefix}mpwdcek <ID_WITHDRAW>\``);
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                const d = await qrisAutoPay.meldapayWithdrawStatus(wdId);
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                return Reply(
                    `\`📋 STATUS WITHDRAW MELDAPAY\`\n\n` +
                    `> ◦ *ID :* \`${d.id || wdId}\`\n` +
                    `> ◦ *Tujuan :* ${d.method || '-'} (\`${d.account_number || '-'}\`)\n` +
                    `> ◦ *Nominal :* *${dg.formatRupiah(d.amount || 0)}*\n` +
                    `> ◦ *Status :* *${String(d.status || '-').toUpperCase()}*` +
                    `${d.admin_note ? `\n> ◦ *Catatan :* ${d.admin_note}` : ''}`
                );
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal cek withdraw:\n> ${err?.message || err}`);
            }
        }

        // ======================== 10B3. KELOLA ETALASE & PRODUK DIGIFLAZZ (.dgproduk) ========================
        if (cmd === 'dgproduk') {
            const sub = String(args[0] || '').toLowerCase();

            if (sub === 'sync') {
                await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
                try {
                    const all = await dg.getPriceList({ cmd: 'prepaid', force: true });
                    const visible = dg.applyCatalogRules(all);
                    const cats = await dg.getCategories(false);
                    await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                    return Reply(
                        `✅ *Produk Digiflazz Tersinkronisasi!*\n` +
                        `> ◦ Total dari Digiflazz: *${all.length}* produk\n` +
                        `> ◦ Tampil di Toko: *${visible.length}* produk (${cats.length} kategori)`
                    );
                } catch (err) {
                    await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                    return Reply(`❌ Gagal sync: ${err?.message || err}`);
                }
            }

            if (sub === 'panduan' || sub === 'help') {
                return Reply(
                    `\`📦 CARA TAMBAH PRODUK DIGIFLAZZ\`\n\n` +
                    `*1. Tambah Game / Pulsa Baru (di Web Digiflazz):*\n` +
                    `> • Buka *member.digiflazz.com* -> menu *Produk* -> *Daftar Produk*\n` +
                    `> • Pilih kategori (*Games*, *Pulsa*, *Data*, *E-Money*, *PLN*)\n` +
                    `> • Aktifkan produk/seller yang ingin kamu jual (centang & simpan)\n` +
                    `> • Kembali ke WA lalu ketik \`${usedPrefix}dgproduk sync\` -> otomatis semua masuk ke bot!\n\n` +
                    `*2. Atur Etalase & Harga di Bot (Langsung dari WA):*\n` +
                    `> • Sembunyikan kategori: \`${usedPrefix}dgproduk cat off TV\`\n` +
                    `> • Tampilkan kategori: \`${usedPrefix}dgproduk cat on TV\`\n` +
                    `> • Set harga custom SKU: \`${usedPrefix}dgproduk add <SKU> <HARGA> [NAMA]\`\n` +
                    `> • Sembunyikan 1 SKU: \`${usedPrefix}dgproduk del <SKU>\`\n` +
                    `> • Reset semua filter: \`${usedPrefix}dgproduk reset\``
                );
            }

            if (sub === 'cat') {
                const mode = String(args[1] || '').toLowerCase();
                const catName = args.slice(2).join(' ').trim();
                if (!['on', 'off'].includes(mode) || !catName) {
                    return Reply(`⚙️ Format: \`${usedPrefix}dgproduk cat <on|off> <nama_kategori>\`\n> Contoh: \`${usedPrefix}dgproduk cat off Gas\``);
                }
                dg.setCategoryVisibility(catName, mode === 'on');
                return Reply(`✅ Kategori *${catName}* sekarang *${mode === 'on' ? 'DITAMPILKAN' : 'DISEMBUNYIKAN'}* di toko.`);
            }

            if (sub === 'add' || sub === 'harga') {
                const sku = String(args[1] || '').trim();
                const price = dg.parseRupiah(args[2]);
                const customName = args.slice(3).join(' ').trim();
                if (!sku || !Number.isFinite(price) || price <= 0) {
                    return Reply(`🏷️ Format: \`${usedPrefix}dgproduk add <SKU> <HARGA_JUAL> [NAMA_CUSTOM]\`\n> Contoh: \`${usedPrefix}dgproduk add ml86 24500 MLBB 86 Diamonds\``);
                }
                dg.setCustomProduct(sku, price, customName);
                return Reply(
                    `✅ *Produk Diperbarui di Etalase!*\n` +
                    `> ◦ SKU: \`${sku}\`\n` +
                    `> ◦ Harga Jual: *${dg.formatRupiah(price)}*` +
                    `${customName ? `\n> ◦ Nama Tampilan: ${customName}` : ''}`
                );
            }

            if (sub === 'del' || sub === 'hide') {
                const sku = String(args[1] || '').trim();
                if (!sku) return Reply(`🚫 Format: \`${usedPrefix}dgproduk del <SKU>\``);
                dg.setSkuVisibility(sku, false);
                return Reply(`✅ Produk \`${sku}\` disembunyikan dari etalase pembeli.`);
            }

            if (sub === 'show') {
                const sku = String(args[1] || '').trim();
                if (!sku) return Reply(`✅ Format: \`${usedPrefix}dgproduk show <SKU>\``);
                dg.setSkuVisibility(sku, true);
                return Reply(`✅ Produk \`${sku}\` ditampilkan kembali di etalase.`);
            }

            if (sub === 'reset') {
                dg.resetCatalogConfig();
                return Reply(`✅ Semua filter & harga custom etalase direset. Semua produk aktif Digiflazz kini tampil.`);
            }

            const catCfg = dg.getCatalogConfig();
            let totalAll = 0;
            let totalVisible = 0;
            try {
                const list = await dg.getPriceList({ cmd: 'prepaid' });
                totalAll = list.length;
                totalVisible = dg.applyCatalogRules(list).length;
            } catch (_) {}

            const textOut =
                `\`📦 KELOLA PRODUK TOKO\`\n\n` +
                `> ◦ *Produk Digiflazz :* ${totalAll} aktif\n` +
                `> ◦ *Tampil di Toko :* *${totalVisible}* produk\n` +
                `> ◦ *Kategori Disembunyikan :* ${catCfg.hiddenCategories.length ? catCfg.hiddenCategories.join(', ') : '-'}\n` +
                `> ◦ *SKU Disembunyikan :* ${catCfg.hiddenSkus.length}\n` +
                `> ◦ *Harga Custom :* ${Object.keys(catCfg.customPrices).length} SKU\n\n` +
                `> \`${usedPrefix}dgproduk sync\` - Tarik produk baru\n` +
                `> \`${usedPrefix}dgproduk add <SKU> <HARGA>\` - Custom harga\n` +
                `> \`${usedPrefix}dgproduk cat off <KAT>\` - Sembunyikan kategori\n` +
                `> \`${usedPrefix}dgproduk panduan\` - Cara tambah produk di web`;

            await dg.sendDigiflazzCard({
                Dinz, m, botCtx,
                text: textOut,
                buttons: [
                    { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '🔄 Sync Produk', id: `${usedPrefix}dgproduk sync` }) },
                    { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '📖 Panduan Tambah Produk', id: `${usedPrefix}dgproduk panduan` }) }
                ]
            });
            return true;
        }

        // ======================== 10C. CEK IP OUTBOUND SERVER (.dgip / .cekipserver) ========================
        if (cmd === 'dgip') {
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                const [v4Res, v6Res] = await Promise.allSettled([
                    axios.get('https://api.ipify.org?format=json', { timeout: 10000 }),
                    axios.get('https://api64.ipify.org?format=json', { timeout: 8000 })
                ]);
                const ip4 = v4Res.status === 'fulfilled' ? (v4Res.value.data?.ip || '') : '';
                const ip6 = v6Res.status === 'fulfilled' ? (v6Res.value.data?.ip || '') : '';
                const ips = [...new Set([ip4, ip6].filter(Boolean))];
                const whitelistLine = ips.join(', ') || 'Tidak terdeteksi';
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                return Reply(
                    `🌐 *IP SERVER BOT (SIAP COPY KE DIGIFLAZZ)*\n\n` +
                    `> ◦ *IPv4 Panel :* \`${ip4 || '-'}\`\n` +
                    `${ip6 && ip6 !== ip4 ? `> ◦ *IPv6 Panel :* \`${ip6}\`\n` : ''}` +
                    `> ◦ *Siap Paste Whitelist :*\n` +
                    `\`${whitelistLine}\`\n\n` +
                    `> 💡 Buka *member.digiflazz.com -> Atur Koneksi -> API -> IP Whitelist*, lalu paste IP di atas agar transaksi Production langsung lancar!`
                );
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal mengecek IP publik: ${err?.message || err}`);
            }
        }

        // ======================== 11. INFO KONFIGURASI (.dgconfig) ========================
        if (cmd === 'dgconfig') {
            const g = global.digiflazz || {};
            const profitStr = st.profitType === 'percent' ? `+${st.profitValue}%` : `+${dg.formatRupiah(st.profitValue)}`;
            const activePg = qrisAutoPay.getActiveProvider();
            return Reply(
                `\`⚙️ KONFIGURASI DIGIFLAZZ\`\n` +
                `> ◦ *Username :* \`${cfg.username || 'Belum diisi'}\`\n` +
                `> ◦ *Dev Key :* \`${maskSecret(g.devKey)}\`\n` +
                `> ◦ *Prod Key :* \`${maskSecret(g.prodKey)}\`\n` +
                `> ◦ *Environment :* ${cfg.isDev ? '🧪 DEVELOPMENT' : '🚀 PRODUCTION'}\n` +
                `> ◦ *Auto-QRIS :* ${qrisAutoPay.getProviderDisplayName(activePg)}\n` +
                `> ◦ *Mode Button :* ${st.buttonMode ? 'ON (Button + Gambar)' : 'OFF (Teks + Gambar)'}\n` +
                `> ◦ *Margin Profit :* *${profitStr}*\n` +
                `> ◦ *Min. Deposit User :* ${dg.formatRupiah(st.minDepositUser)}\n` +
                `> 💡 Kredensial utama tersimpan di \`settings.js\` (\`global.digiflazz\` & \`global.qrisAutoPay\`).`
            );
        }

        return false;
    }
};
