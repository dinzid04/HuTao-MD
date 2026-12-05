/**
 * Ping & Server Telemetry Lengkap (.ping / .botstatus / .infoserver)
 * Menampilkan latency WA, event loop lag, uptime bot & OS, CPU, RAM server & Node.js,
 * Disk/Storage (monitor ENOSPC), status modul, database, & statistik bot secara rapi.
 */

const os = require('os');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    const units = ['KB', 'MB', 'GB', 'TB'];
    let val = n / 1024;
    let idx = 0;
    while (val >= 1024 && idx < units.length - 1) {
        val /= 1024;
        idx++;
    }
    return `${val.toFixed(2)} ${units[idx]}`;
}

function formatDuration(totalSec) {
    const sec = Math.max(0, Math.floor(Number(totalSec) || 0));
    const d = Math.floor(sec / 86400);
    const h = Math.floor((sec % 86400) / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    const parts = [];
    if (d > 0) parts.push(`${d}h`);
    if (h > 0 || d > 0) parts.push(`${h}j`);
    if (m > 0 || h > 0 || d > 0) parts.push(`${m}m`);
    parts.push(`${s}d`);
    return parts.join(' ');
}

function makeBar(percent, size = 10) {
    const p = Math.max(0, Math.min(100, Number(percent) || 0));
    const filled = Math.round((p / 100) * size);
    return `${'▓'.repeat(filled)}${'░'.repeat(size - filled)} ${p.toFixed(1)}%`;
}

function getDiskUsage() {
    try {
        if (typeof fs.statfsSync === 'function') {
            const st = fs.statfsSync(process.cwd());
            const total = st.blocks * st.bsize;
            const free = st.bavail * st.bsize;
            const used = Math.max(0, total - free);
            const pct = total > 0 ? (used / total) * 100 : 0;
            return { total, used, free, pct };
        }
    } catch (_) {}
    try {
        const out = execSync('df -k .', { encoding: 'utf8', timeout: 2500 });
        const lines = out.trim().split('\n');
        if (lines.length >= 2) {
            const cols = lines[lines.length - 1].trim().split(/\s+/);
            const total = Number(cols[1]) * 1024;
            const used = Number(cols[2]) * 1024;
            const free = Number(cols[3]) * 1024;
            const pct = total > 0 ? (used / total) * 100 : 0;
            if (Number.isFinite(total) && total > 0) return { total, used, free, pct };
        }
    } catch (_) {}
    return null;
}

function countDirFiles(dir) {
    try {
        if (!fs.existsSync(dir)) return 0;
        return fs.readdirSync(dir).length;
    } catch (_) {
        return 0;
    }
}

function checkModule(name) {
    try {
        require.resolve(name);
        return '🟢';
    } catch (_) {
        return '🔴';
    }
}

module.exports = {
    name: 'ping',
    category: 'owner',
    menuCommands: ['ping', 'botstatus'],
    commands: ['ping', 'botstatus', 'infoserver', 'serverinfo'],

    async execute(ctx) {
        const { Dinz, m, Reply, database, pluginLoader, validCommandsList, store } = ctx;

        // Ukur Event Loop Lag + WA React Latency
        const hrLoopStart = process.hrtime.bigint();
        await new Promise((r) => setImmediate(r));
        const eventLoopLag = Number(process.hrtime.bigint() - hrLoopStart) / 1e6;

        const t0 = process.hrtime.bigint();
        await Dinz.sendMessage(m.chat, { react: { text: '🏓', key: m.key } }).catch(() => {});
        const waLatencyMs = Number(process.hrtime.bigint() - t0) / 1e6;

        const speedLabel = waLatencyMs < 350 ? '🟢 Sangat Cepat' : (waLatencyMs < 900 ? '🟡 Normal' : '🔴 Lambat');

        // CPU Info
        const cpus = os.cpus() || [];
        const cpuModel = (cpus[0]?.model || 'Unknown CPU').replace(/\s+/g, ' ').trim();
        const cpuCores = cpus.length || 1;
        const cpuSpeed = cpus[0]?.speed || 0;
        const loadAvg = os.loadavg ? os.loadavg().map((v) => v.toFixed(2)) : ['0.00', '0.00', '0.00'];
        const cpuLoadPct = Math.min(100, (Number(loadAvg[0]) / cpuCores) * 100);

        // RAM Server & Node.js
        const totalRam = os.totalmem();
        const freeRam = os.freemem();
        const usedRam = Math.max(0, totalRam - freeRam);
        const ramPct = totalRam > 0 ? (usedRam / totalRam) * 100 : 0;
        const mem = process.memoryUsage();

        // Disk & Temp
        const disk = getDiskUsage();
        const tmpFiles = countDirFiles(path.join(process.cwd(), 'tmp'));
        const sessFiles = countDirFiles(path.join(process.cwd(), 'session'));

        // Bot Stats
        const dbMode = String(database?.getMode ? database.getMode() : 'local').toUpperCase();
        const botMode = global.db?.settings?.isPublic === false ? 'Self' : 'Public';
        const totalUsers = Object.keys(global.db?.users || {}).length;
        const totalGroups = Object.keys(global.db?.groups || {}).length;
        const totalPlugins = typeof pluginLoader?.getLoadedPlugins === 'function' ? pluginLoader.getLoadedPlugins().length : 0;
        const totalCommands = Array.isArray(validCommandsList) ? validCommandsList.length : 0;
        const cachedChats = store?.messages ? Object.keys(store.messages).length : 0;

        let tgStatus = '🔴 Off';
        try {
            const tg = require('../../telegram');
            const st = tg.getTelegramStatus ? tg.getTelegramStatus() : null;
            if (st?.running) tgStatus = `🟢 @${st.username || 'Online'}`;
        } catch (_) {}

        const diskLines = disk
            ? [
                `> ◦ *Terpakai :* ${formatBytes(disk.used)} / ${formatBytes(disk.total)}`,
                `> ◦ *Tersisa :* ${formatBytes(disk.free)} ${disk.pct > 90 ? '(⚠️ Hampir Penuh!)' : '(🟢 Aman)'}`,
                `> ◦ *Penggunaan :* \`${makeBar(disk.pct)}\``
            ]
            : ['> ◦ *Disk :* Tidak terbaca di container'];

        const textOut = [
            `\`🏓 SERVER & BOT TELEMETRY\``,
            ``,
            `*⚡ Koneksi & Respon*`,
            `> ◦ *WA Latency :* *${waLatencyMs.toFixed(1)} ms* (${speedLabel})`,
            `> ◦ *Event Loop :* ${eventLoopLag.toFixed(2)} ms`,
            `> ◦ *Uptime Bot :* ${formatDuration(process.uptime())}`,
            `> ◦ *Uptime OS :* ${formatDuration(os.uptime())}`,
            ``,
            `*💻 Prosesor (CPU)*`,
            `> ◦ *Model :* ${cpuModel.slice(0, 42)}`,
            `> ◦ *Cores :* ${cpuCores} Core${cpuSpeed ? ` @ ${cpuSpeed} MHz` : ''}`,
            `> ◦ *Load Avg :* ${loadAvg.join(' / ')} (~${cpuLoadPct.toFixed(1)}%)`,
            ``,
            `*🧠 Memori (RAM)*`,
            `> ◦ *Server :* ${formatBytes(usedRam)} / ${formatBytes(totalRam)}`,
            `> ◦ *Bar RAM :* \`${makeBar(ramPct)}\``,
            `> ◦ *Node RSS :* ${formatBytes(mem.rss)} | *Heap :* ${formatBytes(mem.heapUsed)} / ${formatBytes(mem.heapTotal)}`,
            ``,
            `*💾 Penyimpanan (Disk)*`,
            ...diskLines,
            `> ◦ *Cache Tmp :* ${tmpFiles} file | *Session :* ${sessFiles} file`,
            ``,
            `*🤖 Informasi Bot & Sistem*`,
            `> ◦ *Versi Bot :* v${global.versi || '1.8.0'} (${botMode})`,
            `> ◦ *Platform :* ${os.type()} ${os.release()} (${os.arch()})`,
            `> ◦ *Runtime :* Node ${process.version} | PID ${process.pid}`,
            `> ◦ *Database :* ${dbMode} (User: ${totalUsers} • Grup: ${totalGroups} • Cache: ${cachedChats})`,
            `> ◦ *Fitur :* ${totalPlugins} Plugin (${totalCommands} Command)`,
            `> ◦ *Telegram :* ${tgStatus}`,
            `> ◦ *Modul :* Canvas ${checkModule('canvas')} | Sharp ${checkModule('sharp')} | FFmpeg ${checkModule('fluent-ffmpeg')}`
        ].join('\n');

        return Reply(textOut);
    }
};
