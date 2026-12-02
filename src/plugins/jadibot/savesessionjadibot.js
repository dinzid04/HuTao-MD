/**
 * Save & Repair Session Jadibot (Terpisah dari Backup SC Utama — Zero Extra Dependencies!)
 * - .savesessionjadibot [nomor]: Backup folder ./jadibot-session/ ke file ZIP terpisah & kirim ke owner
 * - .repairjadibot (reply ZIP atau langsung): Restore/extract ZIP hasil backup, bersihkan pre-key/sender-key korup,
 *   validasi creds.json, dan otomatis nyalakan kembali semua Jadibot!
 */

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const moment = require('moment-timezone');
const jadibotMgr = require('../../handlers/jadibot');

const SESSION_ROOT = path.join(process.cwd(), 'jadibot-session');
const BACKUP_DIR = path.join(process.cwd(), 'backups', 'jadibot');
const TMP_DIR = path.join(process.cwd(), 'tmp');

function execFileAsync(bin, args, opts = {}) {
    return new Promise((resolve, reject) => {
        execFile(bin, args, { maxBuffer: 25 * 1024 * 1024, ...opts }, (err, stdout, stderr) => {
            if (err) return reject(new Error(stderr || err.message));
            resolve({ stdout, stderr });
        });
    });
}

async function createZipArchive(outZipPath, baseDir, folderNames) {
    // 1. Coba utilitas sistem `zip` (terpasang di Pterodactyl/Linux/Termux)
    try {
        await execFileAsync('zip', ['-r', '-q', outZipPath, ...folderNames], { cwd: baseDir });
        if (fs.existsSync(outZipPath) && fs.statSync(outZipPath).size > 20) return true;
    } catch (_) {}

    // 2. Fallback: python3 zipfile (tanpa dependensi npm)
    try {
        const pyScript = [
            'import os, sys, zipfile',
            'out_zip, base_dir = sys.argv[1], sys.argv[2]',
            'folders = sys.argv[3:]',
            'with zipfile.ZipFile(out_zip, "w", zipfile.ZIP_DEFLATED) as zf:',
            '    for folder in folders:',
            '        fp = os.path.join(base_dir, folder)',
            '        for root, _, files in os.walk(fp):',
            '            for f in files:',
            '                full = os.path.join(root, f)',
            '                rel = os.path.relpath(full, base_dir)',
            '                zf.write(full, rel)'
        ].join('\n');
        await execFileAsync('python3', ['-c', pyScript, outZipPath, baseDir, ...folderNames]);
        if (fs.existsSync(outZipPath) && fs.statSync(outZipPath).size > 20) return true;
    } catch (_) {}

    // 3. Fallback: adm-zip jika tersedia
    const AdmZip = require('adm-zip');
    const zip = new AdmZip();
    for (const folder of folderNames) {
        zip.addLocalFolder(path.join(baseDir, folder), folder);
    }
    zip.writeZip(outZipPath);
    return true;
}

async function extractZipSafely(zipPath, destRoot) {
    fs.mkdirSync(destRoot, { recursive: true });
    const stagingDir = path.join(TMP_DIR, `jbot_extract_${Date.now()}`);
    fs.mkdirSync(stagingDir, { recursive: true });
    let extractedCount = 0;

    try {
        let unpacked = false;
        // 1. Coba `unzip` sistem
        try {
            await execFileAsync('unzip', ['-o', '-q', zipPath, '-d', stagingDir]);
            unpacked = true;
        } catch (_) {}

        // 2. Fallback python3 zipfile
        if (!unpacked) {
            try {
                const pyScript = [
                    'import sys, zipfile',
                    'with zipfile.ZipFile(sys.argv[1], "r") as zf:',
                    '    zf.extractall(sys.argv[2])'
                ].join('\n');
                await execFileAsync('python3', ['-c', pyScript, zipPath, stagingDir]);
                unpacked = true;
            } catch (_) {}
        }

        // 3. Fallback adm-zip jika ada
        if (!unpacked) {
            const AdmZip = require('adm-zip');
            new AdmZip(zipPath).extractAllTo(stagingDir, true);
            unpacked = true;
        }

        // Salin secara aman (anti zip-slip & normalisasi prefix jadibot-session/)
        const walkCopy = (curDir, relBase = '') => {
            for (const entry of fs.readdirSync(curDir, { withFileTypes: true })) {
                const src = path.join(curDir, entry.name);
                let rel = relBase ? `${relBase}/${entry.name}` : entry.name;
                if (rel === 'jadibot-session' && entry.isDirectory()) {
                    walkCopy(src, '');
                    continue;
                }
                if (rel.startsWith('jadibot-session/')) rel = rel.slice('jadibot-session/'.length);
                if (!rel || rel.includes('..') || path.isAbsolute(rel)) continue;

                const dst = path.resolve(destRoot, rel);
                if (!dst.startsWith(path.resolve(destRoot) + path.sep)) continue;

                if (entry.isDirectory()) {
                    fs.mkdirSync(dst, { recursive: true });
                    walkCopy(src, rel);
                } else if (entry.isFile()) {
                    fs.mkdirSync(path.dirname(dst), { recursive: true });
                    fs.copyFileSync(src, dst);
                    extractedCount++;
                }
            }
        };
        walkCopy(stagingDir);
    } finally {
        try { fs.rmSync(stagingDir, { recursive: true, force: true }); } catch (_) {}
    }
    return extractedCount;
}

function listCloneFolders(filterNum = '') {
    if (!fs.existsSync(SESSION_ROOT)) return [];
    const cleanFilter = String(filterNum || '').replace(/[^0-9]/g, '');
    return fs.readdirSync(SESSION_ROOT).filter((name) => {
        const full = path.join(SESSION_ROOT, name);
        if (!fs.statSync(full).isDirectory()) return false;
        if (cleanFilter && !name.includes(cleanFilter)) return false;
        return true;
    });
}

function inspectCloneFolder(dirPath) {
    const credsPath = path.join(dirPath, 'creds.json');
    let credsOk = false;
    let registered = false;
    let fileCount = 0;
    try {
        fileCount = fs.readdirSync(dirPath).length;
        if (fs.existsSync(credsPath)) {
            const parsed = JSON.parse(fs.readFileSync(credsPath, 'utf8'));
            credsOk = Boolean(parsed && parsed.noiseKey && parsed.signedIdentityKey);
            registered = Boolean(parsed?.registered && parsed?.me?.id);
        }
    } catch (_) {}
    return { credsOk, registered, fileCount };
}

function repairCloneFolder(dirPath) {
    const report = { validCreds: false, cleanedFiles: 0, totalFiles: 0 };
    if (!fs.existsSync(dirPath)) return report;
    const files = fs.readdirSync(dirPath);
    report.totalFiles = files.length;

    const credsPath = path.join(dirPath, 'creds.json');
    if (fs.existsSync(credsPath)) {
        try {
            const parsed = JSON.parse(fs.readFileSync(credsPath, 'utf8'));
            if (parsed && parsed.noiseKey && parsed.signedIdentityKey) {
                report.validCreds = true;
            }
        } catch (_) {}
    }

    // Hapus file 0-byte atau JSON korup yang bikin clone gagal reconnect
    for (const f of files) {
        if (f === 'creds.json') continue;
        const fp = path.join(dirPath, f);
        try {
            const st = fs.statSync(fp);
            if (st.isDirectory()) continue;
            if (st.size === 0) {
                fs.unlinkSync(fp);
                report.cleanedFiles++;
                continue;
            }
            if (f.endsWith('.json')) {
                try {
                    JSON.parse(fs.readFileSync(fp, 'utf8'));
                } catch (_) {
                    fs.unlinkSync(fp);
                    report.cleanedFiles++;
                }
            }
        } catch (_) {}
    }
    return report;
}

module.exports = {
    name: 'savesessionjadibot',
    category: 'jadibot',
    isOwner: true,
    menuCommands: ['savesessionjadibot 🅞', 'repairjadibot 🅞'],
    commands: ['savesessionjadibot', 'backupjadibot', 'savejbot', 'repairjadibot', 'restoresessionjadibot', 'restorejadibot'],

    async execute(ctx) {
        const { Dinz, m, command, args, quoted, qmsg, isCreator, Reply, usedPrefix = '.' } = ctx;
        if (!isCreator) return Reply(global.mess.owner);
        if (Dinz?.isJadibot) return Reply('❌ Fitur ini hanya dapat dijalankan dari *Bot Utama*!');

        const cmd = String(command || '').toLowerCase();
        await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});

        // ======================== 1. BACKUP / SAVE SESSION JADIBOT ========================
        if (['savesessionjadibot', 'backupjadibot', 'savejbot'].includes(cmd)) {
            try {
                const filterNum = args[0] || '';
                const folders = listCloneFolders(filterNum);
                if (!folders.length) {
                    await Dinz.sendMessage(m.chat, { react: { text: '⚠️', key: m.key } }).catch(() => {});
                    return Reply(
                        `⚠️ Tidak ada folder sesi di \`jadibot-session/\`${filterNum ? ` untuk nomor \`${filterNum}\`` : ''}.`
                    );
                }

                const summaryLines = [];
                for (const folder of folders) {
                    const info = inspectCloneFolder(path.join(SESSION_ROOT, folder));
                    const statusIcon = info.credsOk && info.registered ? '✅ Aktif' : info.credsOk ? '🟡 Unpaired' : '❌ Korup';
                    summaryLines.push(`> ◦ \`${folder}\` — ${statusIcon} (${info.fileCount} file)`);
                }

                const ts = moment().tz(global.timezone || 'Asia/Jakarta').format('YYYYMMDD_HHmmss');
                const fileName = `jadibot-session_${filterNum ? filterNum.replace(/[^0-9]/g, '') + '_' : 'all_'}${ts}.zip`;
                fs.mkdirSync(BACKUP_DIR, { recursive: true });
                const outPath = path.join(BACKUP_DIR, fileName);

                await createZipArchive(outPath, SESSION_ROOT, folders);
                const zipBuf = fs.readFileSync(outPath);
                const sizeKb = (zipBuf.length / 1024).toFixed(1);

                const caption =
                    `\`💾 BACKUP SESSION JADIBOT\`\n` +
                    `> ◦ *Total Clone :* ${folders.length} sesi\n` +
                    `> ◦ *Ukuran ZIP :* ${sizeKb} KB\n` +
                    `> ◦ *Lokasi Lokal :* \`backups/jadibot/${fileName}\`\n\n` +
                    `*Daftar Sesi Terbackup:*\n` +
                    `${summaryLines.join('\n')}\n\n` +
                    `> 💡 *Cara Restore/Repair:* Reply file ZIP ini lalu ketik \`${usedPrefix}repairjadibot\` — otomatis terpasang & langsung menyala kembali!`;

                await Dinz.sendMessage(
                    m.chat,
                    {
                        document: zipBuf,
                        mimetype: 'application/zip',
                        fileName,
                        caption
                    },
                    { quoted: m }
                );
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            } catch (err) {
                console.error('[savesessionjadibot]', err?.message || err);
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal membackup session Jadibot:\n> ${err?.message || err}`);
            }
            return true;
        }

        // ======================== 2. RESTORE & REPAIR SESSION JADIBOT ========================
        let tmpZip = '';
        try {
            let restoredFromZip = false;
            const hasDoc = m.quoted?.type === 'documentMessage' || m.type === 'documentMessage';

            if (hasDoc) {
                const zipBuf = typeof qmsg?.download === 'function'
                    ? await qmsg.download()
                    : await Dinz.downloadMediaMessage(quoted || m);

                if (!Buffer.isBuffer(zipBuf) || zipBuf.length < 22) {
                    throw new Error('File ZIP backup kosong atau gagal diunduh.');
                }

                fs.mkdirSync(TMP_DIR, { recursive: true });
                tmpZip = path.join(TMP_DIR, `jbot_restore_${Date.now()}.zip`);
                fs.writeFileSync(tmpZip, zipBuf);

                const extractedCount = await extractZipSafely(tmpZip, SESSION_ROOT);
                if (!extractedCount) {
                    throw new Error('Tidak ada file sesi valid di dalam arsip ZIP tersebut.');
                }
                restoredFromZip = true;
            }

            const folders = listCloneFolders(args[0] || '');
            if (!folders.length) {
                await Dinz.sendMessage(m.chat, { react: { text: '⚠️', key: m.key } }).catch(() => {});
                return Reply(
                    `⚠️ Belum ada folder sesi Jadibot.\n` +
                    `> Reply file ZIP hasil \`${usedPrefix}savesessionjadibot\` lalu ketik \`${usedPrefix}repairjadibot\` untuk memasang & memperbaiki otomatis!`
                );
            }

            const lines = [];
            let validCount = 0;
            for (const folder of folders) {
                const rep = repairCloneFolder(path.join(SESSION_ROOT, folder));
                if (rep.validCreds) validCount++;
                lines.push(
                    `> ◦ \`${folder}\` — ${rep.validCreds ? '✅ Creds Valid' : '❌ Creds Rusak'} • dibersihkan: ${rep.cleanedFiles} file korup`
                );
            }

            let resumeNote = 'Menyalakan ulang Jadibot valid di latar belakang...';
            try {
                if (typeof jadibotMgr.resumeAllJadibot === 'function') {
                    jadibotMgr.resumeAllJadibot().catch((e) => console.error('[RepairJadibot Resume]', e?.message || e));
                    resumeNote = 'Semua Jadibot valid langsung dijalankan ulang otomatis!';
                }
            } catch (e) {
                resumeNote = `Catatan resume: ${e.message}`;
            }

            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            return Reply(
                `\`🛠️ REPAIR & RESTORE JADIBOT\`\n` +
                `> ◦ *Mode :* ${restoredFromZip ? 'Restore ZIP + Auto-Repair' : 'Auto-Repair Lokal'}\n` +
                `> ◦ *Sesi Valid :* ${validCount}/${folders.length}\n` +
                `> ◦ *Status :* ${resumeNote}\n\n` +
                `*Detail Pemeriksaan:*\n` +
                `${lines.join('\n')}`
            );
        } catch (err) {
            console.error('[repairjadibot]', err?.message || err);
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
            return Reply(`❌ Gagal repair/restore Jadibot:\n> ${err?.message || err}`);
        } finally {
            try { if (tmpZip && fs.existsSync(tmpZip)) fs.unlinkSync(tmpZip); } catch (_) {}
        }
    }
};
