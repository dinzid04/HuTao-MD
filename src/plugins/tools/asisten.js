/**
 * Asisten Produktivitas (Todo List & Pomodoro Timer)
 * 100% Keyless, diadaptasi dari haimiya_md secara bersih untuk HuTao - MD.
 */

const fs = require('fs');
const path = require('path');

const TODO_PATH = path.join(process.cwd(), 'data', 'todo-list.json');
const ACTIVE_POMO = (global._POMODORO_TIMERS = global._POMODORO_TIMERS || new Map());

function loadTodos() {
    try {
        if (fs.existsSync(TODO_PATH)) return JSON.parse(fs.readFileSync(TODO_PATH, 'utf8')) || {};
    } catch (_) {}
    return {};
}

function saveTodos(data) {
    try {
        fs.mkdirSync(path.dirname(TODO_PATH), { recursive: true });
        fs.writeFileSync(TODO_PATH, JSON.stringify(data, null, 2), 'utf8');
    } catch (_) {}
}

module.exports = {
    name: 'asisten-produktivitas',
    category: 'tools',
    menuCommands: ['todo', 'pomodoro'],
    commands: ['todo', 'todolist', 'pomodoro', 'pomo'],

    async execute(ctx) {
        const { Dinz, m, command, args, Reply, usedPrefix = '.' } = ctx;
        const cmd = String(command || '').toLowerCase();
        const uid = String(m.sender || '').split(':')[0];

        if (cmd === 'todo' || cmd === 'todolist') {
            const db = loadTodos();
            const list = Array.isArray(db[uid]) ? db[uid] : [];
            const sub = String(args[0] || '').toLowerCase();

            if (sub === 'add' || sub === 'tambah') {
                const item = args.slice(1).join(' ').trim();
                if (!item) return Reply(`📝 Format: \`${usedPrefix}todo add <tugas>\``);
                list.push({ text: item, done: false });
                db[uid] = list.slice(-30);
                saveTodos(db);
                return Reply(`✅ Tugas ditambahkan (#${db[uid].length}): *${item}*`);
            }
            if (sub === 'done' || sub === 'selesai') {
                const idx = parseInt(args[1], 10) - 1;
                if (!list[idx]) return Reply(`❌ Nomor tugas tidak ditemukan.`);
                list[idx].done = true;
                db[uid] = list;
                saveTodos(db);
                return Reply(`🎉 Tugas #${idx + 1} ditandai selesai: *${list[idx].text}*`);
            }
            if (sub === 'del' || sub === 'hapus') {
                const idx = parseInt(args[1], 10) - 1;
                if (!list[idx]) return Reply(`❌ Nomor tugas tidak ditemukan.`);
                const removed = list.splice(idx, 1)[0];
                db[uid] = list;
                saveTodos(db);
                return Reply(`🗑️ Tugas dihapus: *${removed.text}*`);
            }
            if (sub === 'clear') {
                db[uid] = [];
                saveTodos(db);
                return Reply('🗑️ Semua daftar tugas dikosongkan.');
            }

            if (!list.length) {
                return Reply(`📝 *Daftar Tugas Kosong*\n> Tambah: \`${usedPrefix}todo add Belajar Node.js\``);
            }
            const lines = list.map((x, i) => `> ${x.done ? '✅' : '⬜'} *${i + 1}.* ${x.text}`).join('\n');
            return Reply(
                `\`📝 DAFTAR TUGAS KAMU\`\n\n${lines}\n\n` +
                `> Tambah: \`${usedPrefix}todo add <teks>\`\n` +
                `> Selesai: \`${usedPrefix}todo done <no>\` • Hapus: \`${usedPrefix}todo del <no>\``
            );
        }

        if (cmd === 'pomodoro' || cmd === 'pomo') {
            const sub = String(args[0] || '').toLowerCase();
            if (sub === 'stop' || sub === 'batal') {
                const t = ACTIVE_POMO.get(uid);
                if (!t) return Reply('⚠️ Kamu tidak memiliki timer Pomodoro aktif.');
                clearTimeout(t);
                ACTIVE_POMO.delete(uid);
                return Reply('🛑 Timer Pomodoro dibatalkan.');
            }
            const mins = Math.max(1, Math.min(120, parseInt(args[0], 10) || 25));
            const label = args.slice(1).join(' ').trim() || 'Fokus Kerja / Belajar';
            if (ACTIVE_POMO.has(uid)) {
                clearTimeout(ACTIVE_POMO.get(uid));
            }
            const timer = setTimeout(async () => {
                ACTIVE_POMO.delete(uid);
                await Dinz.sendMessage(m.chat, {
                    text: `⏰ *WAKTU POMODORO SELESAI!*\n> @${uid.split('@')[0]}, sesi *${label}* (${mins} menit) sudah selesai. Saatnya istirahat sejenak!`,
                    mentions: [m.sender]
                }).catch(() => {});
            }, mins * 60 * 1000);
            if (typeof timer.unref === 'function') timer.unref();
            ACTIVE_POMO.set(uid, timer);
            return Reply(`🍅 *Pomodoro Dimulai!*\n> ◦ *Durasi :* ${mins} menit\n> ◦ *Fokus :* ${label}\n> Batalkan: \`${usedPrefix}pomodoro stop\``);
        }

        return false;
    }
};
