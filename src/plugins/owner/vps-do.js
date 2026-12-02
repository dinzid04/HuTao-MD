/**
 * DigitalOcean VPS Manager (Khusus Owner)
 * Diadaptasi dari haimiya_md secara bersih & aman tanpa ketergantungan eksternal.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const axios = require('axios');

const DO_API = 'https://api.digitalocean.com/v2';
const CFG_PATH = path.join(process.cwd(), 'data', 'vps-do.json');

const PLANS = {
    ram1g: { size: 's-1vcpu-1gb', label: '1GB RAM / 1 vCPU' },
    ram2g: { size: 's-1vcpu-2gb', label: '2GB RAM / 1 vCPU' },
    ram2g2c: { size: 's-2vcpu-2gb', label: '2GB RAM / 2 vCPU' },
    ram4g: { size: 's-2vcpu-4gb', label: '4GB RAM / 2 vCPU' },
    ram8g: { size: 's-4vcpu-8gb', label: '8GB RAM / 4 vCPU' }
};

function getToken() {
    try {
        if (fs.existsSync(CFG_PATH)) {
            const d = JSON.parse(fs.readFileSync(CFG_PATH, 'utf8'));
            if (d?.token) return String(d.token).trim();
        }
    } catch (_) {}
    return String(global.digitalOceanToken || '').trim();
}

function saveToken(token) {
    fs.mkdirSync(path.dirname(CFG_PATH), { recursive: true });
    fs.writeFileSync(CFG_PATH, JSON.stringify({ token: String(token).trim() }, null, 2), 'utf8');
}

function genPass(len = 14) {
    const chars = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789@#%';
    const bytes = crypto.randomBytes(len);
    let out = '';
    for (let i = 0; i < len; i++) out += chars[bytes[i] % chars.length];
    return out;
}

module.exports = {
    name: 'vps-do',
    category: 'owner',
    isOwner: true,
    menuCommands: ['settokenvps 🅞', 'buatvps 🅞', 'listvps 🅞', 'hapusvps 🅞'],
    commands: ['settokenvps', 'buatvps', 'listvps', 'hapusvps'],

    async execute(ctx) {
        const { Dinz, m, command, args, isCreator, Reply, usedPrefix = '.' } = ctx;
        if (!isCreator) return Reply(global.mess.owner);
        const cmd = String(command || '').toLowerCase();

        if (cmd === 'settokenvps') {
            const tok = String(args[0] || '').trim();
            if (!tok) return Reply(`🔑 Format: \`${usedPrefix}settokenvps <DIGITALOCEAN_API_TOKEN>\``);
            saveToken(tok);
            return Reply('✅ Token DigitalOcean VPS berhasil disimpan.');
        }

        const token = getToken();
        if (!token) {
            return Reply(`❌ Token DigitalOcean belum diatur.\n> Ketik: \`${usedPrefix}settokenvps <API_TOKEN>\``);
        }
        const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

        if (cmd === 'listvps') {
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                const { data } = await axios.get(`${DO_API}/droplets?per_page=30`, { headers, timeout: 15000 });
                const list = data?.droplets || [];
                if (!list.length) return Reply('📭 Belum ada VPS / Droplet aktif di akun DigitalOcean kamu.');
                const lines = list.map((d, i) => {
                    const ip = d.networks?.v4?.find((x) => x.type === 'public')?.ip_address || '-';
                    return `> *${i + 1}.* *${d.name}* (\`${d.id}\`)\n>    IP: \`${ip}\` • ${d.size_slug} • ${d.region?.slug || '-'} • ${d.status}`;
                }).join('\n');
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                return Reply(`\`🖥️ DAFTAR VPS DIGITALOCEAN (${list.length})\`\n\n${lines}`);
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal mengambil daftar VPS: ${err.response?.data?.message || err.message}`);
            }
        }

        if (cmd === 'hapusvps') {
            const id = String(args[0] || '').replace(/[^0-9]/g, '');
            if (!id) return Reply(`🗑️ Format: \`${usedPrefix}hapusvps <DROPLET_ID>\`\n> Cek ID: \`${usedPrefix}listvps\``);
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                await axios.delete(`${DO_API}/droplets/${id}`, { headers, timeout: 15000 });
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                return Reply(`✅ VPS Droplet \`${id}\` berhasil dihapus permanen.`);
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal menghapus VPS: ${err.response?.data?.message || err.message}`);
            }
        }

        if (cmd === 'buatvps') {
            const name = String(args[0] || '').replace(/[^a-zA-Z0-9-]/g, '').toLowerCase();
            const planKey = String(args[1] || 'ram1g').toLowerCase();
            const region = String(args[2] || 'sgp1').toLowerCase();
            const plan = PLANS[planKey];
            if (!name || !plan) {
                return Reply(
                    `🖥️ *Buat VPS DigitalOcean*\n` +
                    `> Format: \`${usedPrefix}buatvps <nama> <ram1g|ram2g|ram2g2c|ram4g|ram8g> [region]\`\n` +
                    `> Contoh: \`${usedPrefix}buatvps botserver ram2g sgp1\``
                );
            }
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                const password = genPass(14);
                const userData = `#!/bin/bash\necho "root:${password}" | chpasswd\nsed -i 's/^#\\?PasswordAuthentication.*/PasswordAuthentication yes/' /etc/ssh/sshd_config\nPermitRootLogin yes\nsystemctl restart ssh || systemctl restart sshd\n`;
                const { data } = await axios.post(`${DO_API}/droplets`, {
                    name,
                    region,
                    size: plan.size,
                    image: 'ubuntu-22-04-x64',
                    user_data: userData
                }, { headers, timeout: 25000 });
                const id = data?.droplet?.id;
                let ip = 'Menunggu alokasi IP...';
                if (id) {
                    await new Promise((r) => setTimeout(r, 8000));
                    const check = await axios.get(`${DO_API}/droplets/${id}`, { headers, timeout: 15000 }).catch(() => null);
                    ip = check?.data?.droplet?.networks?.v4?.find((x) => x.type === 'public')?.ip_address || ip;
                }
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                return Reply(
                    `\`✅ VPS BERHASIL DIBUAT\`\n\n` +
                    `> ◦ *ID :* \`${id || '-'}\`\n` +
                    `> ◦ *Nama :* ${name}\n` +
                    `> ◦ *Spek :* ${plan.label} (${region})\n` +
                    `> ◦ *OS :* Ubuntu 22.04 x64\n` +
                    `> ◦ *IP :* \`${ip}\`\n` +
                    `> ◦ *User :* \`root\`\n` +
                    `> ◦ *Password :* \`${password}\``
                );
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal membuat VPS: ${err.response?.data?.message || err.message}`);
            }
        }
        return false;
    }
};
