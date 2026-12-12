const axios = require('axios');
const crypto = require('crypto');
const FormData = require('form-data');
const { formatCard, toMono, toBoldSans } = require('../../utils/formatter');

function getVtApiKey() {
    return String(
        global.db?.settings?.virustotalKey ||
        global.virustotalKey ||
        process.env.VIRUSTOTAL_API_KEY ||
        ''
    ).trim();
}

async function checkHashMalwareBazaar(sha256) {
    try {
        const body = new URLSearchParams({ query: 'get_info', hash: sha256 });
        const res = await axios.post('https://mb-api.abuse.ch/api/v1/', body.toString(), {
            headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'Mozilla/5.0' },
            timeout: 12000,
            validateStatus: () => true
        });
        if (res.data?.query_status === 'ok' && Array.isArray(res.data?.data) && res.data.data[0]) {
            const d = res.data.data[0];
            return {
                found: true,
                signature: d.signature || d.file_type_mime || 'Malware Detected',
                tags: Array.isArray(d.tags) ? d.tags.join(', ') : '-'
            };
        }
    } catch (_) {}
    return { found: false };
}

async function checkUrlhaus(url) {
    try {
        const body = new URLSearchParams({ url });
        const res = await axios.post('https://urlhaus-api.abuse.ch/v1/url/', body.toString(), {
            headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'Mozilla/5.0' },
            timeout: 12000,
            validateStatus: () => true
        });
        if (res.data?.query_status === 'ok') {
            return {
                malicious: true,
                threat: res.data.threat || 'malware_download',
                status: res.data.url_status || 'online',
                tags: Array.isArray(res.data.tags) ? res.data.tags.join(', ') : '-'
            };
        }
    } catch (_) {}
    return { malicious: false };
}

module.exports = {
    name: 'virustotal',
    category: 'tools',
    menuCommands: ['virustotal', 'vt', 'cekvirus'],
    commands: ['virustotal', 'vt', 'cekvirus', 'scanvirus', 'scanurl', 'setvtkey'],

    async execute(ctx) {
        const { Dinz, m, command, text, quoted, qmsg, mime, isCreator, Reply, checkLimit, addLimit, usedPrefix = '.', botCtx } = ctx;
        const pfx = usedPrefix || '.';
        const cmd = String(command || '').toLowerCase();

        if (cmd === 'setvtkey') {
            if (!isCreator) return Reply(global.mess.owner);
            const newKey = String(text || '').trim();
            if (!newKey) return Reply(`🔑 Format: \`${pfx}setvtkey <API_KEY_VIRUSTOTAL>\`\nDaftar gratis di https://www.virustotal.com/gui/join-us`);
            if (!global.db.settings) global.db.settings = {};
            global.db.settings.virustotalKey = newKey;
            if (typeof botCtx?.saveSettingsNow === 'function') await botCtx.saveSettingsNow().catch(() => {});
            return Reply('✅ API Key VirusTotal berhasil disimpan! Sekarang `.vt` menggunakan 70+ engine antivirus VirusTotal v3.');
        }

        if (checkLimit(m.sender, isCreator)) return Reply(global.mess.limit);

        const urlMatch = String(text || '').match(/https?:\/\/[^\s]+/i);
        const hasMedia = Boolean(mime && typeof qmsg?.download === 'function');

        if (!urlMatch && !hasMedia) {
            return Reply(formatCard({
                icon: '🛡️',
                title: 'VIRUSTOTAL SCANNER (URL & FILE)',
                body:
                    `Scan keamanan link website, APK, script, atau dokumen sebelum dibuka:\n\n` +
                    `> ◦ *Scan Link:* ${toMono(`${pfx}vt https://contoh.com`)}\n` +
                    `> ◦ *Scan File / APK:* Reply dokumen/file lalu ketik ${toMono(`${pfx}vt`)}\n` +
                    `> ◦ *Set API Key VT v3 (Owner):* ${toMono(`${pfx}setvtkey <apikey>`)}`,
                footer: getVtApiKey() ? 'Mode: VirusTotal v3 (70+ Antivirus Engine)' : 'Mode: Free Threat Intel (URLhaus + MalwareBazaar + Heuristic)'
            }));
        }

        await Dinz.sendMessage(m.chat, { react: { text: '🛡️', key: m.key } }).catch(() => {});
        const apiKey = getVtApiKey();

        try {
            if (hasMedia && !urlMatch) {
                const buf = await qmsg.download();
                if (!buf || !buf.length) throw new Error('Gagal mengunduh file yang di-reply.');
                const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
                const fileName = (qmsg?.fileName || quoted?.msg?.fileName || `file.${(mime.split('/')[1] || 'bin').split(';')[0]}`);
                const sizeKb = (buf.length / 1024).toFixed(1);

                if (apiKey) {
                    let report = null;
                    const lookup = await axios.get(`https://www.virustotal.com/api/v3/files/${sha256}`, {
                        headers: { 'x-apikey': apiKey },
                        timeout: 15000,
                        validateStatus: () => true
                    });
                    if (lookup.status === 200 && lookup.data?.data?.attributes?.last_analysis_stats) {
                        report = lookup.data.data.attributes;
                    } else if (buf.length <= 32 * 1024 * 1024) {
                        const fd = new FormData();
                        fd.append('file', buf, { filename: fileName });
                        const up = await axios.post('https://www.virustotal.com/api/v3/files', fd, {
                            headers: { 'x-apikey': apiKey, ...fd.getHeaders() },
                            timeout: 30000
                        });
                        const analysisId = up.data?.data?.id;
                        if (analysisId) {
                            await new Promise((r) => setTimeout(r, 4500));
                            const an = await axios.get(`https://www.virustotal.com/api/v3/analyses/${analysisId}`, {
                                headers: { 'x-apikey': apiKey },
                                timeout: 15000
                            });
                            report = { last_analysis_stats: an.data?.data?.attributes?.stats };
                        }
                    }

                    const st = report?.last_analysis_stats || {};
                    const mal = Number(st.malicious || 0);
                    const susp = Number(st.suspicious || 0);
                    const harmless = Number(st.harmless || 0) + Number(st.undetected || 0);
                    const verdict = mal > 0 ? '🔴 BERBAHAYA (MALWARE)' : (susp > 0 ? '🟡 MENCURIGAKAN' : '🟢 AMAN');

                    addLimit(m.sender, isCreator);
                    await Dinz.sendMessage(m.chat, { react: { text: mal > 0 ? '⚠️' : '✅', key: m.key } }).catch(() => {});
                    return Reply(formatCard({
                        icon: '🛡️',
                        title: 'HASIL SCAN VIRUSTOTAL (FILE)',
                        rows: [
                            { label: 'Status', value: toBoldSans(verdict) },
                            { label: 'Nama File', value: fileName },
                            { label: 'Ukuran', value: `${sizeKb} KB` },
                            { label: 'Malicious', value: toMono(String(mal)) },
                            { label: 'Suspicious', value: toMono(String(susp)) },
                            { label: 'Aman/Clean', value: toMono(String(harmless)) },
                            { label: 'SHA-256', value: toMono(sha256.slice(0, 24) + '...') }
                        ],
                        body: `🔗 Detail: https://www.virustotal.com/gui/file/${sha256}`,
                        footer: 'Powered by VirusTotal v3'
                    }));
                }

                const mb = await checkHashMalwareBazaar(sha256);
                const isApkOrExe = /\.(apk|exe|bat|scr|vbs|cmd|msi|dll|sh)$/i.test(fileName);
                const verdict = mb.found ? `🔴 TERDETEKSI MALWARE (${mb.signature})` : (isApkOrExe ? '🟡 EKSTENSI BERISIKO (Belum ditemukan di database malware)' : '🟢 TIDAK DITEMUKAN DI DATABASE MALWARE');

                addLimit(m.sender, isCreator);
                await Dinz.sendMessage(m.chat, { react: { text: mb.found ? '⚠️' : '✅', key: m.key } }).catch(() => {});
                return Reply(formatCard({
                    icon: '🛡️',
                    title: 'HASIL SCAN FILE (SHA-256)',
                    rows: [
                        { label: 'Status', value: toBoldSans(verdict) },
                        { label: 'Nama File', value: fileName },
                        { label: 'Ukuran', value: `${sizeKb} KB` },
                        { label: 'SHA-256', value: toMono(sha256.slice(0, 24) + '...') }
                    ],
                    body: `🔗 Cek VirusTotal: https://www.virustotal.com/gui/file/${sha256}`,
                    footer: 'Owner bisa pakai .setvtkey untuk aktifkan full 70+ antivirus VirusTotal v3'
                }));
            }

            const targetUrl = urlMatch[0];
            const urlId = Buffer.from(targetUrl).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

            if (apiKey) {
                let stats = null;
                const getRes = await axios.get(`https://www.virustotal.com/api/v3/urls/${urlId}`, {
                    headers: { 'x-apikey': apiKey },
                    timeout: 15000,
                    validateStatus: () => true
                });
                if (getRes.status === 200 && getRes.data?.data?.attributes?.last_analysis_stats) {
                    stats = getRes.data.data.attributes.last_analysis_stats;
                } else {
                    const submit = await axios.post('https://www.virustotal.com/api/v3/urls', new URLSearchParams({ url: targetUrl }).toString(), {
                        headers: { 'x-apikey': apiKey, 'Content-Type': 'application/x-www-form-urlencoded' },
                        timeout: 15000
                    });
                    const anId = submit.data?.data?.id;
                    if (anId) {
                        await new Promise((r) => setTimeout(r, 3500));
                        const an = await axios.get(`https://www.virustotal.com/api/v3/analyses/${anId}`, {
                            headers: { 'x-apikey': apiKey },
                            timeout: 15000
                        });
                        stats = an.data?.data?.attributes?.stats;
                    }
                }

                const mal = Number(stats?.malicious || 0);
                const susp = Number(stats?.suspicious || 0);
                const clean = Number(stats?.harmless || 0) + Number(stats?.undetected || 0);
                const verdict = mal > 0 ? '🔴 BERBAHAYA / PHISHING' : (susp > 0 ? '🟡 MENCURIGAKAN' : '🟢 AMAN');

                addLimit(m.sender, isCreator);
                await Dinz.sendMessage(m.chat, { react: { text: mal > 0 ? '⚠️' : '✅', key: m.key } }).catch(() => {});
                return Reply(formatCard({
                    icon: '🛡️',
                    title: 'HASIL SCAN VIRUSTOTAL (URL)',
                    rows: [
                        { label: 'Status', value: toBoldSans(verdict) },
                        { label: 'URL', value: targetUrl.slice(0, 60) },
                        { label: 'Malicious', value: toMono(String(mal)) },
                        { label: 'Suspicious', value: toMono(String(susp)) },
                        { label: 'Aman/Clean', value: toMono(String(clean)) }
                    ],
                    body: `🔗 Laporan VT: https://www.virustotal.com/gui/url/${urlId}`,
                    footer: 'Powered by VirusTotal v3'
                }));
            }

            const uh = await checkUrlhaus(targetUrl);
            const phishHeuristic = /(dana[\-_.]?kaget|claim[\-_.]?hadiah|login[\-_.]?wa|free[\-_.]?diamond|apk[\-_.]?undangan|\.xyz\/|\.top\/|\.icu\/)/i.test(targetUrl);
            const verdict = uh.malicious
                ? `🔴 BERBAHAYA (${uh.threat})`
                : (phishHeuristic ? '🟡 MENCURIGAKAN (Indikasi Phishing/Shortlink Berisiko)' : '🟢 AMAN (Tidak terdeteksi di URLhaus)');

            addLimit(m.sender, isCreator);
            await Dinz.sendMessage(m.chat, { react: { text: uh.malicious || phishHeuristic ? '⚠️' : '✅', key: m.key } }).catch(() => {});
            return Reply(formatCard({
                icon: '🛡️',
                title: 'HASIL SCAN URL KEAMANAN',
                rows: [
                    { label: 'Status', value: toBoldSans(verdict) },
                    { label: 'URL', value: targetUrl.slice(0, 65) },
                    { label: 'URLhaus', value: uh.malicious ? `Terdaftar (${uh.status})` : 'Bersih' }
                ],
                body: `🔗 Cek di VirusTotal: https://www.virustotal.com/gui/url/${urlId}`,
                footer: 'Owner bisa set .setvtkey untuk aktifkan full 70+ engine VirusTotal v3'
            }));
        } catch (err) {
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
            return Reply(`❌ Gagal memindai: ${err?.message || err}`);
        }
    }
};
