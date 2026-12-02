/**
 * Meldapay OTP Nokos - Menu Owner & Pengaturan (Khusus Owner)
 * Tombol khusus pengaturan Nokos + kembali ke Menu Utama.
 */

const axios = require('axios');
const dg = require('../../services/digiflazz');
const nokos = require('../../services/nokos-meldapay');
const { toBoldSans } = require('../../utils/formatter');

module.exports = {
    name: 'nokos-owner',
    category: 'nokosowner',
    isOwner: true,
    menuCommands: [
        'panelnokos 🅞', 'setapikeynokos 🅞', 'saldonokos 🅞',
        'profitnokos 🅞', 'depositnokos 🅞', 'modenokos 🅞', 'rekapnokos 🅞'
    ],
    commands: [
        'panelnokos', 'setapikeynokos', 'saldonokos',
        'profitnokos', 'depositnokos', 'modenokos', 'rekapnokos'
    ],

    async execute(ctx) {
        const { Dinz, m, command, args, isCreator, Reply, usedPrefix = '.', botCtx } = ctx;
        if (!isCreator) return Reply(global.mess.owner);

        const cmd = String(command || '').toLowerCase();
        const st = nokos.getSettings();

        if (cmd === 'setapikeynokos') {
            const key = String(args[0] || '').trim();
            if (!key) return Reply(`🔑 Format: \`${usedPrefix}setapikeynokos <API_KEY_MELDAPAY_OTP>\`\n> Ambil API Key di menu Profil \`https://nokos.meldapay.com\`.`);
            nokos.updateSettings({ apiKey: key });
            let info = '';
            try {
                const p = await nokos.getProfile();
                info = `\n> ◦ Akun: *${p.username}* • Saldo: *${dg.formatRupiah(p.balance)}*`;
            } catch (e) {
                info = `\n> ⚠️ Tes koneksi: ${e.message}`;
            }
            return Reply(`✅ *API Key Meldapay OTP Tersimpan!*${info}`);
        }

        if (cmd === 'saldonokos') {
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                const p = await nokos.getProfile();
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                return Reply(
                    `\`💰 SALDO MELDAPAY OTP\`\n\n` +
                    `> ◦ *Username :* ${p.username}\n` +
                    `> ◦ *Saldo Aktif :* *${dg.formatRupiah(p.balance)}*\n` +
                    `> ◦ *Total Sukses :* ${p.totalSuccess}x\n\n` +
                    `> Isi saldo via QRIS: \`${usedPrefix}depositnokos 20000\``
                );
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal cek saldo Nokos: ${err?.message || err}`);
            }
        }

        if (cmd === 'profitnokos') {
            const raw = String(args[0] || '').trim();
            if (!raw) {
                const cur = st.profitType === 'percent' ? `+${st.profitValue}%` : `+${dg.formatRupiah(st.profitValue)}`;
                return Reply(`💰 *Profit Nokos Saat Ini:* *${cur}*\n> Ubah nominal: \`${usedPrefix}profitnokos 1500\`\n> Ubah persen: \`${usedPrefix}profitnokos 15%\``);
            }
            if (raw.endsWith('%')) {
                const pct = parseFloat(raw.slice(0, -1).replace(',', '.'));
                if (!Number.isFinite(pct) || pct < 0 || pct > 200) return Reply('❌ Persentase tidak valid (0-200%).');
                nokos.updateSettings({ profitType: 'percent', profitValue: pct });
                return Reply(`✅ Profit Nokos diatur ke *+${pct}%*.`);
            }
            const nom = dg.parseRupiah(raw);
            if (!Number.isFinite(nom) || nom < 0) return Reply('❌ Nominal tidak valid.');
            nokos.updateSettings({ profitType: 'fixed', profitValue: nom });
            return Reply(`✅ Profit Nokos diatur ke *+${dg.formatRupiah(nom)}* per nomor.`);
        }

        if (cmd === 'modenokos') {
            const sub = String(args[0] || '').toLowerCase();
            if (['button', 'on', '1'].includes(sub)) {
                nokos.updateSettings({ buttonMode: true });
                return Reply('✅ Mode tampilan Nokos diubah ke *BUTTON*.');
            }
            if (['text', 'teks', 'off', '0'].includes(sub)) {
                nokos.updateSettings({ buttonMode: false });
                return Reply('✅ Mode tampilan Nokos diubah ke *TEKS (Non-Button)*.');
            }
            return Reply(`⚙️ Mode Nokos saat ini: *${st.buttonMode ? 'BUTTON' : 'TEKS'}*\n> Ubah: \`${usedPrefix}modenokos button\` atau \`${usedPrefix}modenokos text\``);
        }

        if (cmd === 'depositnokos') {
            const amount = dg.parseRupiah(args[0]);
            if (!Number.isFinite(amount) || amount < 5000) {
                return Reply(`💳 Format: \`${usedPrefix}depositnokos <nominal>\`\n> Contoh: \`${usedPrefix}depositnokos 25000\``);
            }
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                const d = await nokos.createDeposit(amount);
                const cap =
                    `\`⚡ ${toBoldSans('DEPOSIT MODAL NOKOS (QRIS)')}\`\n\n` +
                    `> ◦ *ID Deposit :* \`${d.id}\`\n` +
                    `> ◦ *Saldo Masuk :* *${dg.formatRupiah(d.amount)}*\n` +
                    `> ◦ *Total Bayar :* *${dg.formatRupiah(d.total_pay || d.amount)}* (Fee ${dg.formatRupiah(d.fee || 0)})\n` +
                    `> ◦ *Link :* ${d.pay_url || '-'}\n\n` +
                    `> ✅ Scan QRIS di atas. Bot otomatis memberitahu saat saldo sudah masuk!`;
                if (d.qris_url) {
                    const img = await axios.get(d.qris_url, { responseType: 'arraybuffer', timeout: 15000 }).then((r) => Buffer.from(r.data)).catch(() => null);
                    if (img) await Dinz.sendMessage(m.chat, { image: img, caption: cap }, { quoted: m });
                    else await Reply(cap);
                } else {
                    await Reply(cap);
                }

                nokos.startDepositAutoPoller({
                    depId: d.id,
                    onPaid: async (info) => {
                        await Dinz.sendMessage(m.chat, {
                            text: `✅ *Deposit Nokos \`${d.id}\` BERHASIL!*\n> Saldo masuk: +*${dg.formatRupiah(info.amount || amount)}*\n> Saldo Meldapay OTP sekarang: *${dg.formatRupiah(info.balance || 0)}*`
                        }).catch(() => {});
                    },
                    onExpired: async () => {
                        await Dinz.sendMessage(m.chat, { text: `⌛ Deposit Nokos \`${d.id}\` kadaluarsa/dibatalkan.` }).catch(() => {});
                    }
                });
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal membuat deposit Nokos: ${err?.message || err}`);
            }
            return true;
        }

        if (cmd === 'rekapnokos') {
            const s = nokos.getSummary();
            return Reply(
                `\`📊 REKAP PENJUALAN NOKOS\`\n\n` +
                `> ◦ *Total Order :* ${s.total} (${s.otpCount} sukses • ${s.waitingCount} tunggu • ${s.refundedCount} refund)\n` +
                `> ◦ *Total Omzet :* *${dg.formatRupiah(s.omzet)}*\n` +
                `> ◦ *Profit Bersih :* *${dg.formatRupiah(s.profit)}*`
            );
        }

        // DASHBOARD OWNER NOKOS (.panelnokos) - KHUSUS TOMBOL OWNER NOKOS + MENU UTAMA
        let balStr = 'Belum diisi API Key';
        if (nokos.getApiKey()) {
            try {
                const p = await nokos.getProfile();
                balStr = dg.formatRupiah(p.balance);
            } catch (e) {
                balStr = `⚠️ ${e.message.slice(0, 45)}`;
            }
        }
        const sum = nokos.getSummary();
        const profStr = st.profitType === 'percent' ? `+${st.profitValue}%` : `+${dg.formatRupiah(st.profitValue)}`;

        await nokos.sendNokosCard({
            Dinz, m, botCtx,
            text:
                `\`👑 ${toBoldSans('PANEL OWNER NOKOS OTP')}\`\n\n` +
                `> ◦ *Saldo Meldapay OTP :* *${balStr}*\n` +
                `> ◦ *Profit Jual :* *${profStr}*\n` +
                `> ◦ *Tampilan :* ${st.buttonMode ? '🔘 Button' : '📝 Teks'}\n` +
                `> ◦ *Sukses / Profit :* ${sum.otpCount} order • *${dg.formatRupiah(sum.profit)}*\n\n` +
                `> Set API Key: \`${usedPrefix}setapikeynokos <KEY>\`\n` +
                `> Atur Profit: \`${usedPrefix}profitnokos 1500\`\n` +
                `> Isi Modal QRIS: \`${usedPrefix}depositnokos 20000\``,
            buttons: [
                { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '💰 Cek Saldo', id: `${usedPrefix}saldonokos` }) },
                { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '📊 Rekap Nokos', id: `${usedPrefix}rekapnokos` }) },
                { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: st.buttonMode ? '📝 Mode Teks' : '🔘 Mode Button', id: `${usedPrefix}modenokos ${st.buttonMode ? 'text' : 'button'}` }) },
                { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '🏠 Menu Utama', id: `${usedPrefix}menu` }) }
            ]
        });
        return true;
    }
};
