const moment = require('moment-timezone');
const mongo = require('../../core/mongo');
const { toMono, toBoldSans } = require('../../utils/formatter');

const COLLECTION_NAME = 'bot_state';

function formatBytes(bytes) {
    const n = Number(bytes || 0);
    if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
    return `${(n / 1024).toFixed(1)} KB`;
}

function formatRelativeTime(dateVal) {
    if (!dateVal) return 'Tidak diketahui';
    const ms = Date.now() - new Date(dateVal).getTime();
    if (ms < 0) return 'Baru saja';
    const sec = Math.floor(ms / 1000);
    if (sec < 60) return `${sec} dtk lalu`;
    const min = Math.floor(sec / 60);
    if (min < 60) return `${min} mnt lalu`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr} jam lalu`;
    const day = Math.floor(hr / 24);
    return `${day} hari lalu`;
}

function getActivityBadge(dateVal) {
    if (!dateVal) return '⚪';
    const ms = Date.now() - new Date(dateVal).getTime();
    if (ms <= 30 * 60 * 1000) return '🟢'; // aktif <= 30 menit
    if (ms <= 24 * 60 * 60 * 1000) return '🟡'; // aktif <= 24 jam
    return '⚪'; // idle > 1 hari
}

function parseSlotSummary(doc, activeSlotId) {
    const id = String(doc._id || '');
    const inferredNum = String(doc.botNumber || '').replace(/[^0-9]/g, '') ||
        (id.startsWith('bot_') ? id.slice(4).replace(/[^0-9]/g, '') : '');
    const rawStr = typeof doc.payload === 'string'
        ? doc.payload
        : (doc.data ? JSON.stringify(doc.data) : '');
    const sizeBytes = Buffer.byteLength(rawStr || '', 'utf8');

    let parsed = null;
    try {
        parsed = typeof doc.payload === 'string' ? JSON.parse(doc.payload || '{}') : (doc.data || {});
    } catch (_) {
        parsed = {};
    }

    const users = Object.keys(parsed?.users || {}).length;
    const groups = Object.keys(parsed?.groups || {}).length;
    const settings = parsed?.settings || {};
    const store = parsed?.store || {};
    const setup = store?.setup || {};
    const owners = Array.isArray(store?.owner) ? store.owner : [];
    const premActive = Array.isArray(store?.premium)
        ? store.premium.filter((u) => u && Number(u.expired) > Date.now()).length
        : 0;
    const sewaActive = Array.isArray(store?.sewagrup)
        ? store.sewagrup.filter((g) => g && Number(g.expired) > Date.now()).length
        : 0;
    const clones = Object.keys(parsed?.jadibot?.clones || {});

    const updatedAt = doc.updatedAt || (parsed?._meta?.updatedAt ? new Date(parsed._meta.updatedAt) : null);

    return {
        id,
        botNumber: inferredNum,
        isCurrentBot: id === activeSlotId,
        sizeBytes,
        updatedAt,
        botName: setup.botname || 'HuTao - MD',
        ownerName: setup.namaOwner || '-',
        ownerMain: setup.owner || '-',
        extraOwners: owners.length,
        menuStyle: settings.menuStyle || 1,
        mode: settings.isPublic === false ? 'Self' : 'Public',
        prefixMode: settings.prefixMode || 'multi',
        antidelete: settings.antidelete === true,
        anticall: settings.anticall || false,
        users,
        groups,
        premActive,
        sewaActive,
        clones
    };
}

module.exports = {
    name: 'listdb-private',
    category: 'owner',
    commands: ['listdb', 'cekdball', 'cekdbbot', 'infodbbot', 'deldbbot'],

    async execute(ctx) {
        const { Dinz, m, command, args, text, isCreator, isMainOwner, Reply, botCtx, usedPrefix } = ctx;
        if (Dinz.isJadibot || !isMainOwner || !isCreator) {
            return Reply(global.mess.owner);
        }

        const pfx = usedPrefix || '.';
        const cmd = String(command || '').toLowerCase();
        const tz = global.db?.settings?.timezone || global.timezone || 'Asia/Jakarta';

        if (!mongo.isConfigured()) {
            return Reply('❌ MongoDB belum dikonfigurasi (`global.mongoUri` kosong).');
        }

        await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
        const db = await mongo.getDb();
        if (!db) {
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
            return Reply('❌ Gagal terhubung ke MongoDB Cloud saat ini.');
        }

        const col = db.collection(COLLECTION_NAME);
        const activeSlotId = mongo.getMongoDocId();

        try {
            // 1. HAPUS SLOT DB NOMOR LAIN (.deldbbot <nomor|slot_id>)
            if (cmd === 'deldbbot') {
                const rawTarget = String(args[0] || '').trim();
                if (!rawTarget) {
                    return Reply(
                        `🗑️ *Hapus Slot DB Nomor dari MongoDB*\n` +
                        `> Contoh: ${toMono(`${pfx}deldbbot 6281234567890`)}\n` +
                        `> Cek daftar slot dulu: ${toMono(`${pfx}listdb`)}`
                    );
                }
                const cleanNum = rawTarget.replace(/[^0-9]/g, '');
                const candidateIds = rawTarget.startsWith('bot_')
                    ? [rawTarget]
                    : (cleanNum ? [`bot_${cleanNum}`, rawTarget] : [rawTarget]);

                if (candidateIds.includes(activeSlotId)) {
                    await Dinz.sendMessage(m.chat, { react: { text: '🛡️', key: m.key } }).catch(() => {});
                    return Reply(`🛡️ *Ditolak!* Slot \`${activeSlotId}\` sedang aktif dipakai oleh bot ini sendiri.`);
                }

                const existing = await col.findOne({ _id: { $in: candidateIds } }, { projection: { _id: 1, botNumber: 1 } });
                if (!existing) {
                    await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                    return Reply(`❌ Slot database \`${candidateIds[0]}\` tidak ditemukan di MongoDB.`);
                }

                await col.deleteOne({ _id: existing._id });
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                return Reply(`🗑️ Slot database \`${existing._id}\` berhasil dihapus permanen dari MongoDB.`);
            }

            // Ambil semua dokumen secara streaming (cursor) agar irit RAM
            const summaries = [];
            const cursor = col.find({}, { projection: { _id: 1, botNumber: 1, updatedAt: 1, payload: 1, data: 1 } });
            for await (const doc of cursor) {
                summaries.push(parseSlotSummary(doc, activeSlotId));
            }

            // Urutkan: bot aktif paling atas, sisanya berdasarkan updatedAt terbaru
            summaries.sort((a, b) => {
                if (a.isCurrentBot !== b.isCurrentBot) return a.isCurrentBot ? -1 : 1;
                const ta = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
                const tb = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
                return tb - ta;
            });

            if (!summaries.length) {
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                return Reply('📭 Belum ada dokumen database yang tersimpan di MongoDB.');
            }

            // 2. DETAIL 1 SLOT TERTENTU (.infodbbot <nomor|urutan> atau .listdb <nomor>)
            const queryArg = String(args[0] || '').trim();
            if (cmd === 'infodbbot' || (queryArg && queryArg !== 'all')) {
                let target = null;
                if (/^\d{1,3}$/.test(queryArg)) {
                    const idx = parseInt(queryArg, 10) - 1;
                    if (idx >= 0 && idx < summaries.length) target = summaries[idx];
                }
                if (!target) {
                    const cleanDigits = queryArg.replace(/[^0-9]/g, '');
                    target = summaries.find((s) =>
                        s.id.toLowerCase() === queryArg.toLowerCase() ||
                        (cleanDigits && (s.botNumber === cleanDigits || s.id === `bot_${cleanDigits}`))
                    );
                }

                if (!target) {
                    await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                    return Reply(
                        `❌ Slot database *"${queryArg}"* tidak ditemukan.\n` +
                        `> Ketik ${toMono(`${pfx}listdb`)} untuk melihat daftar nomor & urutannya.`
                    );
                }

                const timeWib = target.updatedAt
                    ? moment(target.updatedAt).tz(tz).format('DD/MM/YYYY HH:mm:ss [WIB]')
                    : '-';
                const antiCallLabel = target.anticall === 'block'
                    ? 'ON (Tolak + Blokir)'
                    : (target.anticall ? 'ON (Tolak)' : 'OFF');

                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
                return Reply(
                    `\`🗄️ ${toBoldSans('DETAIL DATABASE BOT')}\`\n` +
                    `> ◦ *Slot ID :* \`${target.id}\`${target.isCurrentBot ? ' *(BOT INI)*' : ''}\n` +
                    `> ◦ *Nomor Pairing :* ${target.botNumber ? `+${target.botNumber} (wa.me/${target.botNumber})` : '-'}\n` +
                    `> ◦ *Status Aktivitas :* ${getActivityBadge(target.updatedAt)} ${formatRelativeTime(target.updatedAt)}\n` +
                    `> ◦ *Terakhir Sync :* ${timeWib}\n` +
                    `> ◦ *Ukuran DB :* *${formatBytes(target.sizeBytes)}*\n\n` +
                    `\`⚙️ ${toBoldSans('PENGATURAN & DATA')}\`\n` +
                    `> ◦ *Nama Bot :* ${target.botName}\n` +
                    `> ◦ *Mode / Style :* ${target.mode} • Setmenu *${target.menuStyle}* • Prefix *${target.prefixMode}*\n` +
                    `> ◦ *AntiDelete / AntiCall :* ${target.antidelete ? 'ON' : 'OFF'} / ${antiCallLabel}\n` +
                    `> ◦ *Total Users :* ${target.users} user\n` +
                    `> ◦ *Total Grup :* ${target.groups} grup\n` +
                    `> ◦ *Owner Tambahan :* ${target.extraOwners} nomor\n` +
                    `> ◦ *Premium / Sewa Aktif :* ${target.premActive} prem • ${target.sewaActive} sewa\n` +
                    `> ◦ *Clone Jadibot :* ${target.clones.length ? target.clones.join(', ') : 'Tidak ada'}\n\n` +
                    (target.isCurrentBot
                        ? `_🛡️ Slot ini sedang aktif dipakai oleh bot ini._`
                        : `> 💡 Hapus slot ini: ${toMono(`${pfx}deldbbot ${target.botNumber || target.id}`)}`)
                );
            }

            // 3. DAFTAR SEMUA DB PER-NOMOR (.listdb / .cekdball / .cekdbbot)
            const totalSize = summaries.reduce((acc, s) => acc + s.sizeBytes, 0);
            const activeRecentCount = summaries.filter((s) => s.updatedAt && (Date.now() - new Date(s.updatedAt).getTime()) <= 30 * 60 * 1000).length;

            const lines = summaries.map((s, idx) => {
                const badge = getActivityBadge(s.updatedAt);
                const numLabel = s.botNumber ? `+${s.botNumber}` : s.id;
                const tagSelf = s.isCurrentBot ? ' ⭐ *(BOT INI)*' : '';
                return (
                    `*${idx + 1}.* ${badge} *${numLabel}*${tagSelf}\n` +
                    `   ◦ Slot: \`${s.id}\` • Size: *${formatBytes(s.sizeBytes)}*\n` +
                    `   ◦ Bot: *${s.botName}* • Menu: *v${s.menuStyle}* • ${s.mode}\n` +
                    `   ◦ Data: *${s.users}* user, *${s.groups}* grup, *${s.clones.length}* clone\n` +
                    `   ◦ Sync: _${formatRelativeTime(s.updatedAt)}_`
                );
            });

            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            return Reply(
                `\`🗄️ ${toBoldSans('DAFTAR DATABASE MONGODB PER-NOMOR')}\`\n` +
                `> ◦ *Database :* \`${global.mongoDbName || 'shiki_ai'}\`\n` +
                `> ◦ *Total Bot Terdaftar :* *${summaries.length} Nomor* (${activeRecentCount} aktif ≤30m)\n` +
                `> ◦ *Total Kapasitas :* *${formatBytes(totalSize)}*\n` +
                `> ◦ *Legenda :* 🟢 Aktif (≤30m) • 🟡 ≤24 jam • ⚪ Idle\n\n` +
                `${lines.join('\n\n')}\n\n` +
                `📌 *Perintah Lanjutan (Khusus Owner):*\n` +
                `> ◦ ${toMono(`${pfx}infodbbot <no_urut/nomor>`)} — detail lengkap 1 bot\n` +
                `> ◦ ${toMono(`${pfx}deldbbot <nomor>`)} — hapus slot DB nomor tertentu`
            );
        } catch (err) {
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
            return Reply(`❌ Gagal membaca daftar database MongoDB: ${err?.message || err}`);
        }
    }
};
