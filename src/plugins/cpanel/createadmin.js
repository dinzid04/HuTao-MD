const axios = require('axios');
const crypto = require('crypto');
const CPANEL = require('../../services/cpanel');
const { formatCard, toMono, toBoldSans } = require('../../utils/formatter');

module.exports = {
    name: 'createadmin',
    category: 'cpanel',
    menuCommands: ['createadmin', 'cadp', 'cadpv1', 'cadpv2', 'cadpv3'],
    commands: ['createadmin', 'cadp', 'addadminpanel', 'createadminv1', 'createadminv2', 'createadminv3', 'cadpv1', 'cadpv2', 'cadpv3'],

    async execute(ctx) {
        const { Dinz, m, command, text, isCreator, Reply, usedPrefix = '.' } = ctx;
        if (!isCreator) return Reply(global.mess.owner);

        const pfx = usedPrefix || '.';
        const cmd = String(command || '').toLowerCase();
        let ver = 'v1';
        if (cmd.endsWith('v2')) ver = 'v2';
        else if (cmd.endsWith('v3')) ver = 'v3';

        const raw = String(text || '').trim();
        if (!raw) {
            return Reply(formatCard({
                icon: '👑',
                title: 'CREATE ADMIN PANEL (PTERODACTYL)',
                body:
                    `Buat akun *Root Admin* Pterodactyl langsung dari WA (data login dikirim otomatis ke PC/DM):\n\n` +
                    `> ◦ ${toMono(`${pfx}cadp <username> [v1/v2/v3] [nomor_target]`)}\n` +
                    `> ◦ ${toMono(`${pfx}cadpv1 dinzadmin`)}\n` +
                    `> ◦ ${toMono(`${pfx}cadpv2 dinzadmin 628123456789`)}\n` +
                    `> ◦ ${toMono(`${pfx}createadmin dinzadmin | passwordcustom | v1`)}`,
                footer: 'Khusus Owner Bot • Kredensial dikirim via Private Chat'
            }));
        }

        let username = '';
        let customPass = '';
        let targetNum = '';

        if (raw.includes('|')) {
            const parts = raw.split('|').map((s) => s.trim());
            username = parts[0] || '';
            customPass = parts[1] || '';
            if (parts[2] && /^v[123]$/i.test(parts[2])) ver = parts[2].toLowerCase();
            if (parts[3]) targetNum = parts[3].replace(/[^0-9]/g, '');
        } else {
            const tokens = raw.split(/\s+/);
            username = tokens[0] || '';
            for (const tok of tokens.slice(1)) {
                if (/^v[123]$/i.test(tok)) ver = tok.toLowerCase();
                else if (/^\d{8,16}$/.test(tok.replace(/[^0-9]/g, ''))) targetNum = tok.replace(/[^0-9]/g, '');
            }
        }

        const cleanUser = username.toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 24);
        if (!cleanUser || cleanUser.length < 3) {
            return Reply('❌ Username minimal 3 karakter (huruf/angka tanpa spasi).');
        }

        const serverConfig = typeof CPANEL.getServerConfig === 'function'
            ? CPANEL.getServerConfig(ver)
            : (global.cpanel?.[ver] || global.cpanel);

        if (!serverConfig?.domain || !serverConfig?.apikey) {
            return Reply(`❌ Konfigurasi Pterodactyl *${ver.toUpperCase()}* belum diisi. Atur dulu via \`${pfx}setptero${ver}\`.`);
        }

        const domain = String(serverConfig.domain).replace(/\/+$/, '');
        const email = `${cleanUser}@admin.panel`;
        const password = customPass || `Adm${crypto.randomBytes(4).toString('hex')}!`;

        await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});

        try {
            const res = await axios.post(
                `${domain}/api/application/users`,
                {
                    email,
                    username: cleanUser,
                    first_name: cleanUser,
                    last_name: 'Admin',
                    password,
                    root_admin: true,
                    language: 'en'
                },
                {
                    headers: {
                        Authorization: `Bearer ${serverConfig.apikey}`,
                        'Content-Type': 'application/json',
                        Accept: 'Application/vnd.pterodactyl.v1+json'
                    },
                    timeout: 20000
                }
            );

            const u = res.data?.attributes || {};
            const credText = formatCard({
                icon: '👑',
                title: `AKUN ADMIN PANEL [${ver.toUpperCase()}]`,
                rows: [
                    { label: 'ID User', value: toMono(u.id || '-') },
                    { label: 'Panel URL', value: domain },
                    { label: 'Username', value: toMono(cleanUser) },
                    { label: 'Email', value: toMono(email) },
                    { label: 'Password', value: toMono(password) },
                    { label: 'Role', value: toBoldSans('ROOT ADMIN (FULL ACCESS)') }
                ],
                footer: 'Simpan kredensial ini baik-baik dan jangan bagikan ke sembarang orang!'
            });

            const dmJid = targetNum
                ? `${targetNum}@s.whatsapp.net`
                : (m.isGroup ? m.sender : m.chat);

            if (m.isGroup || targetNum) {
                await Dinz.sendMessage(dmJid, { text: credText });
                await Reply(`✅ *Akun Admin Panel [${ver.toUpperCase()}] berhasil dibuat!*\n> ◦ Username: \`${cleanUser}\`\n> ◦ Data login & password sudah dikirim aman ke *Private Chat* (\`${dmJid.split('@')[0]}\`).`);
            } else {
                await Reply(credText);
            }
            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
        } catch (err) {
            const detail = err.response?.data?.errors?.[0]?.detail || err.response?.data?.message || err.message;
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
            return Reply(`❌ Gagal membuat Admin Panel [${ver.toUpperCase()}]:\n> ${detail}`);
        }
        return true;
    }
};
