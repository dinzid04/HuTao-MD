/**
 * ZelaAPI Nokos Gratis / Gacha OTP (https://smsku.zelapi.eu.cc/api)
 * Diadaptasi & diaudit penuh untuk HuTao - MD (100% Keyless, Realtime Auto-OTP Polling).
 */

const axios = require('axios');
const BASE_URL = 'https://smsku.zelapi.eu.cc/api';
const ACTIVE_ZELA_POLLS = (global._ZELA_OTP_POLLS = global._ZELA_OTP_POLLS || new Map());

function startZelaOtpPoller(Dinz, m, numClean, usedPrefix = '.', maxMinutes = 3) {
    if (ACTIVE_ZELA_POLLS.has(numClean)) {
        clearInterval(ACTIVE_ZELA_POLLS.get(numClean));
    }
    const startTs = Date.now();
    const maxMs = maxMinutes * 60 * 1000;

    const iv = setInterval(async () => {
        try {
            if (Date.now() - startTs > maxMs) {
                clearInterval(iv);
                ACTIVE_ZELA_POLLS.delete(numClean);
                await Dinz.sendMessage(m.chat, {
                    text: `⏱️ *Waktu tunggu OTP +${numClean} habis (${maxMinutes} menit).*\n> Cek manual: \`${usedPrefix}cekotp ${numClean}\` • Lepas: \`${usedPrefix}releasenokos ${numClean}\``
                }, { quoted: m }).catch(() => {});
                return;
            }
            const { data } = await axios.get(`${BASE_URL}/latest_otp`, {
                params: { number: numClean },
                timeout: 10000
            });
            if (data?.success && data?.has_otp && data?.otp_code) {
                clearInterval(iv);
                ACTIVE_ZELA_POLLS.delete(numClean);
                await Dinz.sendMessage(m.chat, {
                    text:
                        `🎉 *KODE OTP ZELAPI MASUK OTOMATIS!*\n\n` +
                        `> ◦ *Nomor :* \`+${numClean}\`\n` +
                        `> ◦ *Kode OTP :* *\`${data.otp_code}\`*\n\n` +
                        `> Lepas nomor jika selesai: \`${usedPrefix}releasenokos ${numClean}\``
                }, { quoted: m }).catch(() => {});
            }
        } catch (_) {}
    }, 6000);
    if (typeof iv.unref === 'function') iv.unref();
    ACTIVE_ZELA_POLLS.set(numClean, iv);
}

module.exports = {
    name: 'zela-nokos',
    category: 'gachanokos',
    menuCommands: ['gachanokos', 'cekotp', 'releasenokos', 'statzelapi'],
    commands: ['gachanokos', 'nokosgratis', 'cekotp', 'releasenokos', 'lepasnokos', 'statzelapi'],

    async execute(ctx) {
        const { Dinz, m, command, args, isCreator, Reply, checkLimit, addLimit, usedPrefix = '.' } = ctx;
        if (checkLimit(m.sender, isCreator)) return Reply(global.mess.limit);
        const cmd = String(command || '').toLowerCase();

        // 1. STATISTIK ZELAPI (.statzelapi)
        if (cmd === 'statzelapi') {
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                const [statRes, countryRes] = await Promise.allSettled([
                    axios.get(`${BASE_URL}/stats/detailed`, { params: { period: 'daily' }, timeout: 10000 }),
                    axios.get(`${BASE_URL}/countries`, { params: { service: 'WhatsApp' }, timeout: 10000 })
                ]);
                const stats = statRes.status === 'fulfilled' ? statRes.value.data : null;
                const countries = (countryRes.status === 'fulfilled' && Array.isArray(countryRes.value.data?.countries))
                    ? countryRes.value.data.countries
                    : [];

                let out = `\`📊 STATISTIK ZELAPI NOKOS\`\n\n`;
                if (stats && stats.otp_count !== undefined) {
                    out += `> ◦ *OTP Harian :* ${stats.otp_count}\n`;
                    out += `> ◦ *Negara Aktif :* ${stats.countries_count}\n`;
                    out += `> ◦ *Layanan :* ${stats.services_count}\n`;
                    out += `> ◦ *Nomor Tersedia :* ${stats.available_numbers}\n`;
                }
                if (countries.length) {
                    const top = [...countries].sort((a, b) => (b.count || 0) - (a.count || 0)).slice(0, 12);
                    out += `\n*🌍 Top Negara WhatsApp:*\n` + top.map((c, i) => `> ${i + 1}. ${c.name || c.code} (${c.count ?? 0} nomor)`).join('\n');
                    out += `\n\n> Gacha nomor: \`${usedPrefix}gachanokos <negara>\``;
                }
                await Reply(out);
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal mengambil statistik ZelaAPI: ${err?.message || err}`);
            }
            return true;
        }

        // 2. CEK OTP MANUAL (.cekotp <nomor>)
        if (cmd === 'cekotp') {
            const num = String(args[0] || '').replace(/[^0-9]/g, '');
            if (!num) return Reply(`🔎 Format: \`${usedPrefix}cekotp <nomor>\`\n> Contoh: \`${usedPrefix}cekotp 628123456789\``);
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                const { data } = await axios.get(`${BASE_URL}/latest_otp`, { params: { number: num }, timeout: 10000 });
                if (data?.success && data?.has_otp && data?.otp_code) {
                    await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                    return Reply(`🎉 *OTP Ditemukan!*\n> ◦ *Nomor :* \`+${num}\`\n> ◦ *Kode OTP :* *\`${data.otp_code}\`*`);
                }
                await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
                return Reply(`⏳ Belum ada OTP masuk untuk \`+${num}\`. Coba cek lagi beberapa detik lagi.`);
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal cek OTP: ${err?.message || err}`);
            }
        }

        // 3. LEPAS NOMOR (.releasenokos <nomor>)
        if (cmd === 'releasenokos' || cmd === 'lepasnokos') {
            const num = String(args[0] || '').replace(/[^0-9]/g, '');
            if (!num) return Reply(`🗑️ Format: \`${usedPrefix}releasenokos <nomor>\``);
            if (ACTIVE_ZELA_POLLS.has(num)) {
                clearInterval(ACTIVE_ZELA_POLLS.get(num));
                ACTIVE_ZELA_POLLS.delete(num);
            }
            try {
                await axios.post(`${BASE_URL}/release_number`, { number: num }, { timeout: 10000 }).catch(() => {});
            } catch (_) {}
            return Reply(`✅ Nomor \`+${num}\` berhasil dilepas dan pemantauan OTP dihentikan.`);
        }

        // 4. GACHA NOMOR (.gachanokos [negara])
        const country = args.join(' ').trim() || '';
        await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
        try {
            const payload = { service: 'WhatsApp' };
            if (country) payload.country = country;
            const { data } = await axios.post(`${BASE_URL}/request_number`, payload, { timeout: 15000 });
            const rawNum = data?.number || data?.phone || data?.data?.number || '';
            const numClean = String(rawNum).replace(/[^0-9]/g, '');
            if (!data?.success || !numClean) {
                throw new Error(data?.message || data?.error || 'Stok nomor ZelaAPI sedang kosong. Cek negara lain di .statzelapi');
            }
            await Reply(
                `\`🎲 GACHA NOKOS ZELAPI\`\n\n` +
                `> ◦ *Nomor :* \`+${numClean}\`\n` +
                `> ◦ *Negara :* ${data.country || country || 'Random'}\n` +
                `> ◦ *Layanan :* WhatsApp\n` +
                `> ◦ *Status :* ⏳ Auto-pantau OTP (3 menit)\n\n` +
                `> Cek manual: \`${usedPrefix}cekotp ${numClean}\`\n` +
                `> Lepas nomor: \`${usedPrefix}releasenokos ${numClean}\``
            );
            startZelaOtpPoller(Dinz, m, numClean, usedPrefix, 3);
            addLimit(m.sender, isCreator);
            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
        } catch (err) {
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
            return Reply(`❌ Gagal gacha nomor ZelaAPI:\n> ${err?.message || err}`);
        }
        return true;
    }
};
