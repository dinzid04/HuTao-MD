# Panduan Lengkap Daftar & Persiapan PPOB Digiflazz (Untuk Bot WhatsApp)

Dokumen ini berisi panduan **step-by-step** mendaftar akun **Buyer Digiflazz**, mengambil kredensial API, melakukan *whitelist* IP server/panel, hingga daftar **bahan yang dibutuhkan** sebelum fitur PPOB dibangun di bot WhatsApp.

---

## 1. Bahan yang Perlu Disiapkan Sebelum Mendaftar

Siapkan bahan-bahan berikut terlebih dahulu agar proses pendaftaran lancar:

### A. Bahan Pendaftaran Akun Digiflazz
1. **Email aktif** (untuk verifikasi akun, OTP, & notifikasi transaksi).
2. **Nomor HP / WhatsApp aktif** (untuk menerima kode OTP keamanan API).
3. **Nama Lengkap & Identitas (e-KTP)** — diperlukan bila sistem meminta verifikasi identitas (*KYC*) pada akun perorangan/bisnis.
4. **Rekening Bank / E-Wallet atas nama sendiri** — untuk isi saldo deposit (akun perorangan umumnya mendukung metode seperti **Flip**, **ShopeePay**, atau transfer bank sesuai opsi di dashboard).
5. **Modal Deposit Awal (Opsional saat masih tahap testing):**
   - Untuk tahap *coding & testing* (`Development Mode`), **belum wajib deposit** (bisa pakai mode `testing: true`).
   - Untuk transaksi asli (*Production Mode*), minimal deposit resmi Buyer Digiflazz adalah **Rp 200.000**.

### B. Bahan Teknis untuk Integrasi ke Bot WhatsApp
1. **IP Public Server / Panel Bot** (wajib untuk *Whitelist IP* di Digiflazz agar transaksi tidak ditolak error `RC 45`).
2. **Skema Margin / Keuntungan** — misal kamu mau tambah untung berapa per transaksi (contoh: `+Rp 500`, `+Rp 1.000`, atau `2%`, bisa dibedakan antara Member Biasa vs Reseller/Premium).
3. **Metode Pembayaran Pembeli di Bot WA** (pilih salah satu atau keduanya):
   - **Sistem Saldo Bot (Paling Praktis):** User deposit saldo ke bot dulu (konfirmasi manual owner atau via QRIS otomatis), lalu saat beli pulsa/PPOB saldo user di bot otomatis terpotong.
   - **Bayar Langsung via QRIS / Payment Gateway (Opsional):** Jika ingin setiap order PPOB langsung memunculkan QRIS otomatis yang terverifikasi tanpa konfirmasi manual (butuh akun Payment Gateway seperti Atlantic / Tripay / Pakasir / OrderKuota / Midtrans).
4. **Webhook URL (Opsional):**
   - Jika bot berjalan di Panel Pterodactyl tanpa domain/port publik, **tidak wajib** punya Webhook — bot bisa otomatis mengecek status transaksi *Pending → Sukses/Gagal* lewat **Auto-Polling** menggunakan `ref_id`.
   - Jika punya domain/endpoint HTTP publik, bisa pasang Webhook agar notifikasi status masuk *real-time*.

---

## 2. Step-by-Step Daftar & Setting API Digiflazz

### Langkah 1: Buat Akun Digiflazz (Gratis)
1. Buka situs resmi Digiflazz di browser: **https://digiflazz.com** (atau langsung ke halaman registrasi **https://member.digiflazz.com/register**).
2. Pilih daftar sebagai **Buyer** (pembeli / pemilik aplikasi / bot PPOB).
3. Isi formulir pendaftaran:
   - **Nama Lengkap**
   - **Email aktif**
   - **Nomor HP aktif**
   - **Password** yang kuat
4. Centang syarat & ketentuan, lalu klik **Daftar**.
5. Buka inbox email kamu dan klik tautan **Verifikasi Email** dari Digiflazz.

### Langkah 2: Login & Lengkapi Profil Akun Buyer
1. Login ke dashboard member area: **https://member.digiflazz.com**
2. Masuk ke menu **Profil / Pengaturan Akun** dan lengkapi data diri (nama, alamat, jenis akun: **Perorangan** atau **Perusahaan**).
3. Jika ada menu **Verifikasi Identitas (KTP)** atau aktivasi keamanan (2FA / OTP), selesaikan agar fitur deposit & transaksi *Production* terbuka penuh.

### Langkah 3: Cek IP Public Server / Panel Bot Kamu
Digiflazz **mewajibkan Whitelist IP** untuk semua request API transaksi.
- Jika bot jalan di **Panel Pterodactyl / VPS**, cek IP keluar (*outbound IP*) panel/VPS kamu dengan salah satu cara:
  - Lewat terminal/console panel atau bot: jalankan perintah cek IP publik (`curl -4 ifconfig.me`).
  - Atau lihat IP node panel kamu di dashboard Pterodactyl (pastikan itu adalah **IP publik keluar / IPv4**, bukan IP lokal `172.x.x.x`).
- Catat IPv4 tersebut (contoh format: `103.xxx.xxx.xxx`).

> **Catatan Penting:** Jika IP panel kamu dinamis/berubah-ubah saat pindah node, kamu harus meng-update IP di dashboard Digiflazz atau gunakan VPS/proxy ber-IP statis agar tidak terkena error **`RC 45` (IP tidak terdaftar)**.

### Langkah 4: Aktifkan Koneksi API & Ambil Username + API Key
1. Di dashboard **member.digiflazz.com**, buka menu **Atur Koneksi**.
2. Pilih tab **API**, lalu klik tombol **Atur**.
3. Isi konfigurasi IP:
   - **Development IP:** Masukkan IPv4 server/panel kamu (untuk tahap uji coba).
   - **Production IP:** Masukkan IPv4 server/panel kamu (untuk transaksi asli/live).
4. Klik **Kirim Kode OTP** (pilih via SMS atau Email).
5. Masukkan **Kode OTP** yang diterima + **Password akun Digiflazz** kamu, lalu klik **Simpan**.
6. Setelah berhasil disimpan, Digiflazz akan menampilkan 3 data penting:
   - **`Username`** (contoh: `xuyabc12345`)
   - **`Development Key`** (contoh: `dev-xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`)
   - **`Production Key`** (contoh: `xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`)
7. **Aktifkan Status API:**
   - Saat masih *testing*, aktifkan mode **Development**.
   - Jika sudah siap jualan pakai saldo asli, pastikan toggle **Production** diaktifkan di halaman **Atur Koneksi → API**.

> **Peringatan Keamanan:** Jangan pernah membagikan `Production Key` ke publik atau meng-upload-nya ke repository GitHub publik!

### Langkah 5: (Opsional) Atur Webhook / Callback
Langkah ini **opsional** (lewati saja jika bot kamu tidak membuka port HTTP/domain publik — kita pakai Auto-Polling di bot):
1. Masuk ke **Atur Koneksi → API → Webhook**.
2. Isi:
   - **Payload URL:** URL endpoint bot/server kamu (contoh: `https://domainkamu.com/webhook/digiflazz`).
   - **Content Type:** `application/json`.
   - **Secret:** Buat kata sandi acak sendiri (digunakan untuk memverifikasi header `X-Hub-Signature`).
3. Jika server memakai firewall, izinkan/whitelist IP resmi server Digiflazz: **`52.74.250.133`**.

### Langkah 6: Cek Daftar Produk & Pilih Seller (Buyer Area)
1. Di dashboard Digiflazz, buka menu **Daftar Harga / Produk** (Prabayar & Pascabayar).
2. Pastikan produk yang ingin kamu jual (Pulsa, Paket Data, Token PLN, E-Money/DANA/OVO/GoPay, Topup Game FF/ML/PUBG, Tagihan PLN/PDAM/BPJS) sudah **aktif** dan memiliki **Buyer SKU Code** (contoh: `xld10`, `pln20`, `dana10`, `ml86`).
3. Kamu bisa mengatur filter seller (otomatis pilih harga termurah atau seller prioritas) langsung dari dashboard Digiflazz agar transaksi lebih cepat & minim gangguan.

### Langkah 7: Isi Saldo Deposit (Saat Siap Live / Production)
1. Masuk ke menu **Deposit / Tambah Saldo** di dashboard Digiflazz.
2. Masukkan nominal deposit (**minimal Rp 200.000**).
3. Pilih metode pembayaran yang tersedia untuk akun kamu (misal Transfer Bank / Flip / ShopeePay).
4. Transfer **persis sesuai nominal + kode unik** yang tertera di tiket deposit agar saldo masuk otomatis dalam beberapa menit.

---

## 3. Referensi Teknis API Digiflazz (Yang Akan Dipasang di Bot)

Berikut ringkasan endpoint resmi Digiflazz Buyer API v1 yang akan kita integrasikan ke bot:

| Fitur | Endpoint (`POST`, `application/json`) | Rumus `sign` (MD5) |
| :--- | :--- | :--- |
| **Cek Saldo** | `https://api.digiflazz.com/v1/cek-saldo` | `md5(username + apiKey + "depo")` |
| **Daftar Harga (Prabayar & Pasca)** | `https://api.digiflazz.com/v1/price-list` | `md5(username + apiKey + "pricelist")` |
| **Transaksi Prabayar / Cek Status** | `https://api.digiflazz.com/v1/transaction` | `md5(username + apiKey + ref_id)` |
| **Cek Tagihan Pascabayar (`inq-pasca`)** | `https://api.digiflazz.com/v1/transaction` | `md5(username + apiKey + ref_id)` |
| **Bayar Tagihan Pascabayar (`pay-pasca`)** | `https://api.digiflazz.com/v1/transaction` | `md5(username + apiKey + ref_id)` |
| **Tiket Deposit via API** | `https://api.digiflazz.com/v1/deposit` | `md5(username + apiKey + "deposit")` |

### Kode Error Umum Digiflazz yang Perlu Diketahui
- **`00`** → Transaksi Sukses.
- **`03`** → Transaksi Pending (bot otomatis cek ulang status pakai `ref_id` yang sama).
- **`41`** → Signature (`sign`) salah (cek ulang `username` / `apiKey`).
- **`44`** → Saldo Digiflazz tidak cukup.
- **`45`** → IP server belum di-whitelist di Digiflazz.
- **`49`** → `ref_id` tidak unik / bentrok.

---

## 4. Checklist Siap Coding (Kirim Ini Setelah Daftar Selesai)

Begitu langkah daftar di atas beres, siapkan data berikut untuk mulai membangun fitur PPOB di bot:

- [ ] **Username Digiflazz**
- [ ] **Development Key** (untuk tes dulu tanpa potong saldo asli)
- [ ] **Production Key** (untuk mode live, nanti disimpan aman di konfigurasi private bot — **bukan** ke GitHub publik)
- [ ] **Mode Awal:** Mulai dari `Development (Testing)` dulu atau langsung `Production`?
- [ ] **Aturan Keuntungan (Margin):** Mau untung berapa per transaksi? (Contoh: `+Rp 500` untuk Member, `+Rp 200` untuk Premium/Reseller)
- [ ] **Pembayaran User di Bot:** Pakai sistem **Saldo Deposit di Bot** dulu (`.deposit`, `.saldo`, `.beli`), atau mau sekalian integrasi **QRIS Otomatis**?
- [ ] **Kategori Produk yang Diutamakan:** Pulsa, Kuota, Token PLN, E-Wallet (DANA/OVO/GoPay/ShopeePay), Topup Game (ML/FF/PUBG), & Tagihan Pascabayar (PLN/PDAM/BPJS)?
