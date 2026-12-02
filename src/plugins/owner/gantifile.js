/**
 * Owner Tool: Ganti File / Asset (.gantifile)
 * Reply audio, gambar, video, atau dokumen dengan .gantifile <path_relatif>
 * untuk mengganti file di dalam folder bot (contoh: assets/audio/menu.mp3).
 */

const fs = require('fs');
const path = require('path');

const BLOCKED_PREFIXES = ['session', 'node_modules', '.git', 'jadibot-session'];

function resolveSafeProjectPath(relInput) {
    const clean = String(relInput || '').trim().replace(/^\/+/, '').replace(/\\/g, '/');
    if (!clean || clean.includes('..')) return null;
    const firstSeg = clean.split('/')[0].toLowerCase();
    if (BLOCKED_PREFIXES.includes(firstSeg)) return null;
    const root = process.cwd();
    const abs = path.resolve(root, clean);
    if (!abs.startsWith(root + path.sep) && abs !== root) return null;
    return { abs, rel: clean };
}

module.exports = {
    name: 'gantifile',
    category: 'owner',
    isOwner: true,
    menuCommands: ['gantifile 🅞'],
    commands: ['gantifile', 'replacefile', 'ubahfile'],

    async execute(ctx) {
        const { Dinz, m, args, quoted, qmsg, isCreator, Reply, usedPrefix = '.' } = ctx;
        if (!isCreator) return Reply(global.mess.owner);

        const sub = String(args[0] || '').trim();
        if (!sub) {
            return Reply(
                `\`📂 GANTI FILE / ASSET BOT\`\n\n` +
                `*Cara Pakai:*\n` +
                `> 1. Lihat isi folder: \`${usedPrefix}gantifile list assets\`\n` +
                `> 2. Reply audio/foto/dokumen lalu ketik:\n` +
                `>    \`${usedPrefix}gantifile assets/audio/menu.mp3\`\n\n` +
                `> 💡 File lama otomatis di-backup dengan akhiran \`.bak\`.`
            );
        }

        if (sub.toLowerCase() === 'list' || sub.toLowerCase() === 'ls') {
            const folderInput = args.slice(1).join(' ').trim() || 'assets';
            const target = resolveSafeProjectPath(folderInput);
            if (!target || !fs.existsSync(target.abs)) {
                return Reply(`❌ Folder \`${folderInput}\` tidak ditemukan atau dibatasi.`);
            }
            const stat = fs.statSync(target.abs);
            if (!stat.isDirectory()) {
                return Reply(`📄 \`${target.rel}\` (${(stat.size / 1024).toFixed(1)} KB)`);
            }
            const items = fs.readdirSync(target.abs).slice(0, 40).map((name) => {
                const full = path.join(target.abs, name);
                const st = fs.statSync(full);
                return st.isDirectory()
                    ? `> 📁 \`${target.rel}/${name}/\``
                    : `> 📄 \`${target.rel}/${name}\` (${(st.size / 1024).toFixed(1)} KB)`;
            });
            return Reply(`\`📂 ISI FOLDER: ${target.rel}\`\n\n${items.join('\n') || '> (Kosong)'}`);
        }

        const targetPathRaw = args.join(' ').trim();
        const target = resolveSafeProjectPath(targetPathRaw);
        if (!target) {
            return Reply(`❌ Path \`${targetPathRaw}\` tidak valid atau termasuk folder yang dilindungi (\`session\`, \`node_modules\`, \`.git\`).`);
        }

        const hasMedia = Boolean(
            (qmsg && typeof qmsg.download === 'function') ||
            (quoted && typeof quoted.download === 'function') ||
            ['audioMessage', 'imageMessage', 'videoMessage', 'documentMessage', 'stickerMessage'].includes(m.type) ||
            ['audioMessage', 'imageMessage', 'videoMessage', 'documentMessage', 'stickerMessage'].includes(m.quoted?.type)
        );
        if (!hasMedia) {
            return Reply(`❌ Reply atau kirim media (audio/foto/video/dokumen) bersama command \`${usedPrefix}gantifile ${target.rel}\`.`);
        }

        await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
        try {
            let buf = null;
            if (typeof qmsg?.download === 'function') buf = await qmsg.download().catch(() => null);
            if (!buf && typeof quoted?.download === 'function') buf = await quoted.download().catch(() => null);
            if (!buf && typeof m.download === 'function') buf = await m.download().catch(() => null);
            if (!buf) buf = await Dinz.downloadMediaMessage(quoted || m).catch(() => null);
            if (!buf || !buf.length) {
                throw new Error('Gagal mengunduh file media dari pesan.');
            }

            fs.mkdirSync(path.dirname(target.abs), { recursive: true });
            const existed = fs.existsSync(target.abs);
            if (existed) {
                try { fs.copyFileSync(target.abs, `${target.abs}.bak`); } catch (_) {}
            }
            fs.writeFileSync(target.abs, buf);

            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            return Reply(
                `✅ *File Berhasil ${existed ? 'Diganti' : 'Disimpan'}!*\n` +
                `> ◦ *Path :* \`${target.rel}\`\n` +
                `> ◦ *Ukuran :* ${(buf.length / 1024).toFixed(1)} KB` +
                `${existed ? `\n> ◦ *Backup :* \`${target.rel}.bak\`` : ''}`
            );
        } catch (err) {
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
            return Reply(`❌ Gagal mengganti file:\n> ${err?.message || err}`);
        }
    }
};
