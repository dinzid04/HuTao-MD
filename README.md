# HuTao - MD — Multi-Device WhatsApp Bot

Base bot WhatsApp modular yang rapi, mudah dipahami pemula, dan menggunakan **1 file database terpadu** (`data/database.json`).

## Struktur Folder

```text
.
├── index.js                 # Entry point utama (auto-install modul + start bot)
├── settings.js              # Konfigurasi bot (owner, nama bot, media, payment, API)
├── data/
│   └── database.json        # Satu-satunya file database untuk semua data bot & jadibot
├── assets/
│   └── media/               # Media bawaan (menu.jpg, menu.ogg, qris.jpg)
└── src/
    ├── core/                # Mesin inti bot
    │   ├── bot.js           # Koneksi Baileys, pairing code / QR, reconnect, event grup
    │   ├── context.js       # Database terpadu & isolasi konteks main bot / jadibot
    │   ├── database.js      # Wrapper baca/tulis data/database.json + sinkron MongoDB
    │   ├── message.js       # Serialize pesan, LoadDataBase, MessagesUpsert
    │   ├── mongo.js         # Koneksi opsional MongoDB Cloud (anti-reset saat restart/pindah panel)
    │   ├── mongo-auth.js    # Session login WA ke MongoDB (anti pairing ulang saat redeploy)
    │   ├── plugins.js       # Auto-loader plugin per fitur & folder kategori (O(1) lookup + hot-reload)
    │   ├── prefix.js        # Pengatur mode prefix (1 prefix / multi / noprefix) tersimpan di DB
    │   ├── scheduler.js     # Tugas berkala (sewa grup, auto open/close, cleaner, cpanel)
    │   └── session.js       # Pembersih cache session & folder tmp
    ├── handlers/            # Router utama, menu & clone jadibot
    │   ├── command.js       # Router command & helper bersama
    │   ├── menu.js          # Teks tampilan menu
    │   └── jadibot.js       # Multi-session clone jadibot
    ├── plugins/             # Semua fitur dipecah rapi per folder kategori -> 1 fitur = 1 file (29 folder, 636 fitur!)
    │   ├── ai/              # ai.js, chatgpt.js, deepseek.js, fluxai.js, grok.js, bananaai.js, dll
    │   ├── setup/           # Rename & konfigurasi bot utama (setbotname, setowner, setthumb, setpay, setaudiomenu, dll)
    │   ├── cloner/          # Setup & rename terisolasi khusus jadibot/cloner (clonebotname, clonethumb, clonepay, dll)
    │   ├── downloader/      # tiktok.js, instagram.js, play.js, ytmp3.js, ytmp4.js, spotify.js, dll
    │   ├── group/           # on.js, kick.js, open.js, close.js, hidetag.js, giveaway.js, absen.js, dll
    │   ├── owner/           # backup.js, getcase.js, delcase.js, setprefix.js, addprem.js, dll
    │   └── ...              # am/, broadcast/, call/, clan/, cpanel/, ephoto/, extras/, fun/, game/,
    │                        # inspector/, islami/, jadibot/, maker/, menu/, obfuscator/, primbon/,
    │                        # richgame/, rpg/, search/, stalk/, sticker/, store/, tools/
    ├── services/            # Modul fitur + folder scrapers/ (12 scraper zero-dependency terverifikasi)
    ├── telegram/            # Integrasi Bot Telegram Unified (terhubung otomatis dengan fitur WA!)
    │   ├── index.js         # Entry point & long-polling Telegram Bot (jalan paralel bersama WA)
    │   ├── api.js           # Client Telegram Bot API ringan (tanpa npm tambahan)
    │   ├── config.js        # Whitelist kategori & filter fitur khusus WA agar tidak error di Telegram
    │   ├── menu.js          # Tampilan menu Telegram ala HuTao + Inline Keyboard Button
    │   ├── adapter.js       # Bridge otomatis: semua plugin WA kompatibel langsung jalan di Telegram
    │   └── plugins/         # Folder KHUSUS untuk menambah fitur manual Telegram (auto-loaded!)
    │       └── tg-core-tools.js
    └── utils/               # Utilitas (converter.js, exif.js, formatter.js, helpers.js)
```

## Cara Menjalankan

1. Edit pengaturan di `settings.js` (nomor owner, nama bot, payment, dll.).
2. Jalankan bot:
   ```bash
   npm install
   npm start
   ```
3. Pilih metode login di terminal (**1. Pairing Code** atau **2. Scan QR**).

## Struktur `data/database.json` & Sinkronisasi MongoDB

Seluruh data yang sebelumnya terpecah menjadi banyak file `.json` sekarang digabung rapi ke dalam satu file `data/database.json`:
- `users`, `groups`, `database`, `settings`, `cpanel`
- `store`: `owner`, `premium`, `lists`, `list_settings`, `welcome`, `left`, `badwords`, `sewagrup`, `sewa_notified`, `sistemsewa`, `afk`, `claim`, `limit_config`, `limit_usage`, `limit_bonus`, `amroles`
- `jadibot`: `registry` dan `clones` (database terisolasi tiap clone jadibot)

### Agar Progres Tidak Hilang Saat Restart / Ganti Panel (MongoDB Atlas Gratis)

Secara bawaan bot menyimpan progres otomatis setiap 10 detik + langsung flush saat stop/restart (`SIGINT`/`SIGTERM`/`.restart`). Agar progres tetap aman **100% walaupun disk panel ter-reset atau pindah server**, isi `global.mongoUri` di `settings.js`:

```js
global.mongoUri = 'mongodb+srv://user:pass@cluster.mongodb.net/?retryWrites=true&w=majority';
global.mongoDbName = 'shiki_ai';
```

Saat pertama kali aktif, progres lama di `data/database.json` akan otomatis di-upload ke MongoDB dan tersinkronisasi secara otomatis.

## Integrasi Bot Telegram (Unified dengan WhatsApp)

Bot WhatsApp dan Bot Telegram berjalan **paralel dalam 1 proses**. Seluruh fitur yang kompatibel (AI, Downloader, Maker, Wiboostore, Search, Stalk, Tools, Anime, Fun, Primbon, Islami, RPG, Audio Studio, dll.) **otomatis tersedia di Telegram** dengan menu **Inline Keyboard Button**, sementara fitur khusus WhatsApp (Grup WA, Saluran WA, Jadibot, Call, RVO, Status WA, ClearChat WA) otomatis disaring agar tidak tampil di Telegram.

### 1. Konfigurasi di `settings.js`
```js
global.telegram = {
    enabled: true,
    token: 'TOKEN_BOT_DARI_BOTFATHER',
    ownerIds: [6229183607] // ID Telegram Owner (cek via /myid)
};
```

### 2. Struktur Folder `src/telegram/`
- `src/telegram/index.js` — Mesin utama polling & router `/start`, `/menu`, callback button.
- `src/telegram/config.js` — Atur kategori/command mana yang diizinkan di Telegram (`TG_ALLOWED_CATEGORIES`, `WA_ONLY_COMMANDS`).
- `src/telegram/menu.js` — Renderer tampilan menu Telegram + Inline Keyboard Button.
- `src/telegram/adapter.js` — Bridge kompatibilitas agar plugin di `src/plugins/` langsung jalan di Telegram.
- `src/telegram/plugins/` — **Folder khusus untuk menambah fitur manual Telegram.**

### 3. Cara Menambah Fitur Manual Khusus Telegram
Buat file baru di `src/telegram/plugins/halo.js`:

```js
module.exports = {
    name: 'halo-tg',
    category: 'tools',            // Kategori di menu Telegram
    menuCommands: ['halo'],       // Yang ditampilkan di daftar menu
    commands: ['halo', 'hai'],    // Semua trigger command

    async execute({ api, chatId, from, args, text, isCreator, Reply }) {
        await api.sendMessage(
            chatId,
            `Halo <b>${from.first_name}</b>! Pesan kamu: <code>${text || '-'}</code>`,
            {
                parse_mode: 'HTML',
                reply_markup: {
                    inline_keyboard: [[{ text: '🏠 Buka Menu', callback_data: 'tgmenu:main' }]]
                }
            }
        );
        return true;
    }
};
```
Setelah file disimpan, cukup restart bot — command `/halo` otomatis muncul di menu Telegram dan langsung aktif!

### 4. Konfigurasi Akun Wiboostore di `settings.js`
User/Owner bisa mengganti akun Wiboostore masing-masing di `settings.js`:
```js
global.wiboostore = {
    email: 'email@kamu.com',
    password: 'passwordkamu',
    cookie: '',
    profitPercent: 0,
    walletForUsers: false,
    buttonMode: true
};
```
Lalu jalankan `.wblogin` di bot untuk login otomatis dengan akun tersebut.


---

## 🧩 Arsitektur Plugin Multi-Bahasa (CJS, ESM, TS/TSX, Go, Python, Bash) & Sistem Case

HuTao-MD mendukung **hot-reload otomatis** untuk plugin di dalam folder `src/plugins/<kategori>/` dalam **berbagai bahasa pemrograman**, sekaligus menyediakan sistem **`case` terpisah** di `src/cases/index.js`.

### 1. Plugin CommonJS (`.js` / `.cjs`) — Default & Tercepat
Simpan di `src/plugins/tools/contoh.js`:
```js
module.exports = {
    name: 'contoh',
    category: 'tools',
    menuCommands: ['contoh'],
    commands: ['contoh', 'tescjs'],
    async execute(ctx) {
        const { Reply, text } = ctx;
        await Reply(`Halo dari CJS! Input: ${text || '-'}`);
        return true;
    }
};
```

### 2. Plugin ES Module (`.mjs`)
Simpan di `src/plugins/tools/contoh-esm.mjs`:
```js
// @plugin {"name":"contoh-esm","category":"tools","commands":["tesesm"]}
export default {
    name: 'contoh-esm',
    category: 'tools',
    commands: ['tesesm'],
    async execute({ Reply, text }) {
        await Reply(`Halo dari ESM (.mjs)! Input: ${text || '-'}`);
        return true;
    }
};
```

### 3. Plugin TypeScript / TSX (`.ts` / `.tsx`)
Simpan di `src/plugins/tools/contoh-ts.ts`:
```ts
// @plugin {"name":"contoh-ts","category":"tools","commands":["tests"]}
export default {
    name: 'contoh-ts',
    category: 'tools',
    commands: ['tests'],
    async execute(ctx: any) {
        await ctx.Reply(`Halo dari TypeScript! Input: ${ctx.text || '-'}`);
        return true;
    }
};
```

### 4. Plugin Golang (`.go`)
Bot mengirim konteks JSON via `stdin` dan membaca balasan JSON (`{"reply":"...","react":"✅"}`) atau teks biasa dari `stdout`.
Simpan di `src/plugins/tools/contoh-go.go`:
```go
// @plugin {"name":"contoh-go","category":"tools","commands":["tesgo"]}
package main

import (
	"encoding/json"
	"fmt"
	"os"
)

type Ctx struct {
	Command  string `json:"command"`
	Text     string `json:"text"`
	PushName string `json:"pushName"`
}

func main() {
	var c Ctx
	_ = json.NewDecoder(os.Stdin).Decode(&c)
	out := map[string]string{
		"react": "🐹",
		"reply": fmt.Sprintf("Halo %s dari Golang! Argumen: %s", c.PushName, c.Text),
	}
	_ = json.NewEncoder(os.Stdout).Encode(out)
}
```

### 5. Plugin Python (`.py`)
Simpan di `src/plugins/tools/contoh-py.py`:
```python
# @plugin {"name":"contoh-py","category":"tools","commands":["tespy"]}
import json, sys

ctx = json.loads(sys.stdin.read() or "{}")
print(json.dumps({
    "react": "🐍",
    "reply": f"Halo {ctx.get('pushName', 'User')} dari Python! Input: {ctx.get('text', '-')}"
}))
```

### 6. Plugin Bash / Shell (`.sh`)
Simpan di `src/plugins/tools/contoh-sh.sh`:
```bash
# @plugin {"name":"contoh-sh","category":"tools","commands":["tessh"]}
echo "Halo dari Bash Shell! Uptime server: $(uptime -p)"
```

### 7. Struktur `case` Terpisah (`src/cases/index.js`)
Selain plugin per-file, kamu juga bisa menambah fitur gaya `switch (cmd)` langsung di `src/cases/index.js`:
```js
const CASE_COMMANDS = ['testcase', 'caseinfo', 'fiturbaru'];

async function handleCase(ctx) {
    const { command, text, Reply } = ctx;
    switch (String(command).toLowerCase()) {
        case 'fiturbaru':
            await Reply(`Halo dari case! ${text}`);
            return true;
        default:
            return false;
    }
}
```
Setiap file plugin baru di `src/plugins/<kategori>/` otomatis terdeteksi tanpa perlu restart manual (hot-reload), sedangkan command `case` baru cukup didaftarkan di `CASE_COMMANDS`.
