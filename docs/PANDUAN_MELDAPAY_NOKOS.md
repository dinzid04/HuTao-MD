# Panduan Lengkap Digiflazz, Meldapay Payment Gateway, & Meldapay OTP Nokos

Panduan ringkas ini membantu Owner mengaktifkan toko Topup Game, PPOB, QRIS Otomatis, dan Nokos OTP 100% realtime di bot HuTao - MD.

---

## 1. Setup Digiflazz (Topup Game, Pulsa, Kuota, PLN, E-Money)

1. Buka `https://member.digiflazz.com` dan login ke akun Buyer kamu.
2. Masuk ke menu **Atur Koneksi -> API**:
   - Salin **Username**, **Development Key**, dan **Production Key** ke `settings.js` bagian `global.digiflazz`.
   - Pastikan `mode: 'production'` (atau ketik `.modedigiflazz prod` dari WA Owner).
3. Cek IP publik server bot dari WA Owner:
   - Ketik `.cekipserver`
   - Salin IP yang muncul, lalu masukkan ke **IP Whitelist** di dashboard Digiflazz.
4. Tambah produk yang ingin dijual di web Digiflazz:
   - Buka menu **Produk -> Prabayar -> Pilih Kategori & Brand -> Aktifkan produk + pilih 2-3 seller -> Simpan**.
   - Kembali ke WA Owner, ketik `.kelolaproduk sync` (semua produk langsung muncul di `.toko`).
5. Atur profit & etalase dari WA Owner:
   - `.aturprofit 1000` (untung Rp 1.000/transaksi) atau `.aturprofit 3%`
   - `.kelolaproduk add <SKU> <HARGA> [NAMA]` (harga custom per SKU)
   - `.kelolaproduk cat off <KATEGORI>` (sembunyikan kategori tertentu)
6. Isi saldo modal Digiflazz:
   - Minimal deposit Rp 200.000 via Transfer Bank (BCA/Mandiri/BRI/BNI) lewat web atau `.tiketdeposit 200000 BCA NamaKamu`.

---

## 2. Setup Meldapay Payment Gateway (QRIS Otomatis Realtime)

1. Daftar & login di `https://meldapay.com`.
2. Buka menu **Profil** lalu salin **API Key** kamu.
3. Di WA Owner, ketik:
   - `.paymentgateway meldapay <API_KEY>`
4. **Apakah perlu setting Webhook?**
   - **TIDAK PERLU.** Bot otomatis mengecek status pembayaran setiap 5 detik (`/api/invoice/status`), sehingga di panel Pterodactyl tanpa domain publik pun pembayaran langsung terdeteksi otomatis dan langsung diproses ke Digiflazz/Nokos!
5. Kelola saldo & penarikan Meldapay dari WA Owner:
   - `.saldomeldapay` : Cek saldo aktif & pending
   - `.tarikmeldapay methods` : Lihat metode withdraw & biaya
   - `.tarikmeldapay <nominal> <method> <nomor> <pin6digit>` : Tarik saldo instan
   - `.cektarikmeldapay <id>` : Cek status penarikan

---

## 3. Setup Meldapay OTP Nokos (Nomor Virtual OTP Otomatis)

1. Login di `https://nokos.meldapay.com` -> buka menu **Profil** -> buat & salin **API Key**.
2. Di WA Owner, ketik:
   - `.setapikeynokos <API_KEY>`
   - `.profitnokos 1500` (atur profit jual per nomor)
   - `.depositnokos 20000` (isi modal saldo Meldapay OTP langsung via QRIS!)
3. **Apakah perlu setting Webhook Nokos?**
   - **TIDAK PERLU.** Bot otomatis memantau `/order/status` dan `/deposit/status` setiap 6 detik secara realtime. Begitu SMS OTP masuk, bot langsung mengirim kode OTP ke chat pembeli; jika dibatalkan/gagal, saldo pembeli otomatis dikembalikan!
4. Command Pembeli Nokos:
   - `.nokos` : Menu utama Nokos
   - `.belinokos wa indonesia` : Beli nomor WhatsApp Indonesia
   - `.layanannokos` / `.negaranokos` : Daftar layanan & negara
   - `.ceknokos <id>` / `.batalnokos <id>` / `.riwayatnokos`
5. Bonus Nokos Gratis (ZelaAPI, tanpa API Key):
   - `.gachanokos [negara]`, `.cekotp <nomor>`, `.releasenokos <nomor>`, `.statzelapi`
