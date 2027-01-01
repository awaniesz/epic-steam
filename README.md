# Game Library Hub — Steam & Epic Games Store

Dasbor inventaris game PC gabungan untuk **Steam** dan **Epic Games Store**, dibangun dengan **React + Vite** di frontend dan **Vercel Serverless Functions (`api/`) berbasis Node.js stdlib (`node:https`, `node:url`) tanpa dependency backend eksternal**.

## Fitur Utama

* **Sinkronisasi Steam Web API (`api/steam-library.js`)** — Mendukung input SteamID64 maupun URL profil / custom vanity URL, lengkap dengan opsi menyertakan game gratis.
* **Library Cloud, sama di semua browser (`api/library.js`)** — Seluruh library (game, status, rating, catatan) beserta pengaturan sinkron disimpan di Vercel Blob. Browser atau perangkat lain yang diisi Kunci Akses yang sama langsung menampilkan library terbaru; perubahan disimpan otomatis. Penggabungan 3 arah memastikan dua browser tidak saling menimpa. Lihat bagian *Library Cloud* di bawah.
* **Sync Steam Otomatis (`src/utils/steamSync.js`)** — Setelah satu kali sync manual (agar SteamID tersimpan), game baru yang dibeli di Steam ditarik otomatis saat aplikasi dibuka, saat tab kembali aktif, dan berkala selama tab terbuka (paling sering sekali per 30 menit). Memakai `STEAM_API_KEY` milik server, hanya menambah game dan memperbarui waktu bermain (tidak pernah menghapus, status/rating/catatan Anda tetap), dan tidak memunculkan lagi game yang sudah Anda hapus. Bisa dimatikan, atau dijalankan langsung lewat **Data → Sinkronisasi Steam Otomatis**.
* **Enrichment Metadata Steam Store (`api/steam-details.js`)** — Mengambil genre, tahun rilis, dan gambar header resmi secara bertahap (maks. 12 app per request agar aman terhadap rate-limit).
* **Parser Epic Games Multi-Format (`src/utils/epicParser.js`)** — Mendeteksi otomatis:
  * JSON ekspor akun resmi Epic (`entitlements`, `records`)
  * Legendary / Heroic Games Launcher (`library.json`, `installed.json`)
  * File manifest Epic Games Launcher (`*.item`, tunggal atau ditempel banyak sekaligus)
  * CSV / TSV dan daftar teks baris-per-baris
  * Penyaring otomatis non-game (DLC, soundtrack, artbook, demo, server)
* **Normalisasi Judul & Deduplikasi Lintas Store (`src/utils/normalize.js`, `src/utils/dedup.js`)** — Menyeragamkan judul (hapus simbol `™/®/©`, normalisasi angka Romawi, hapus suffix edisi seperti GOTY/Deluxe/Definitive/Complete) lalu menggabungkan otomatis game yang dimiliki di kedua store sekaligus tetap memisahkan game dengan angka sekuel berbeda atau versi remake berbeda. Dilengkapi modal **Duplikat** untuk inspeksi kemiripan fuzzy serta tombol **Pisahkan (⇄)**.
* **Tabel Multi-Kolom & Mode Kartu** — Sortir berdasarkan Judul, Platform, Status Main, Genre, Playtime, Tahun Rilis, Rating, dan Terakhir Main.
* **Tag Status Main Inline** — `Belum Dimainkan`, `Backlog`, `Sedang Dimainkan`, `Tamat`, `Ditunda`, `Berhenti`.
* **Filter Lengkap** — Pencarian teks/AppID/catatan, filter Platform (Semua / Overlap Steam+Epic / Steam Saja / Epic Saja), Status Main, dan Genre dinamis.
* **Ekspor CSV & Backup/Restore JSON** — CSV ber-BOM UTF-8 agar rapi dibuka di Microsoft Excel, plus Backup JSON ber-versi (mode Gabung & Deduplikasi atau Ganti Semua).
* **Privasi & Keamanan** — Data library tersimpan lokal di `localStorage` browser; `.gitignore` mengabaikan `.env*`, `node_modules/`, `dist/`, `.vercel/`, dan file backup lokal.

## Epic Cloud (Vercel Blob) & Keamanan

Library Epic bisa disimpan di **Vercel Blob** dan dimuat otomatis setiap aplikasi dibuka:

| Endpoint | Fungsi | Variabel environment |
| --- | --- | --- |
| `POST /api/epic-sync` | Menambah game ke library cloud (hanya menambah, tidak pernah menghapus). Dikirim dengan header `Authorization: Bearer <SYNC_SECRET>`. | `SYNC_SECRET`, `BLOB_READ_WRITE_TOKEN` |
| `GET /api/epic-library` | Membaca library cloud untuk aplikasi. | `BLOB_READ_WRITE_TOKEN`, opsional `ACCESS_KEY` |

* **Keamanan penulisan:** jika file di Blob gagal dibaca atau rusak, `epic-sync` berhenti dan tidak menulis apa pun. Penulisan memakai ETag (`ifMatch`) sehingga tidak menimpa perubahan yang masuk bersamaan.
* **Kunci Akses (`ACCESS_KEY`)**: bila di-set di Vercel, `GET /api/epic-library` dan pemakaian `STEAM_API_KEY` milik server hanya melayani permintaan yang membawa header `x-access-key` yang sama. Isi kunci itu di aplikasi lewat menu **Data → Kunci Akses**. Jika `ACCESS_KEY` tidak di-set, kedua endpoint tetap terbuka seperti sebelumnya. Mengetik Steam Web API Key sendiri di modal Sync Steam selalu diperbolehkan.
* **Game Steam yang salah tercatat di Epic:** bila daftar Epic Anda ternyata ikut memuat judul game Steam, buka filter **Steam + Epic (Overlap)** lalu klik **Lepas label Epic...**. Centang game yang sebenarnya hanya ada di Steam (tersedia *Pilih semua* dan *Unduh backup dulu*). Game tidak dihapus: status, rating, dan catatan tetap, hanya sisi Epic-nya yang dilepas dan judulnya disembunyikan dari muat ulang Epic cloud supaya tidak tergabung lagi. Tombol **Pulihkan ... game Epic cloud yang disembunyikan** di menu Data membatalkannya. Mengimpor ulang file Epic yang sama lewat **Import Epic** akan menggabungkannya lagi.
* **Menghapus game Epic cloud:** game yang Anda hapus (atau lewat *Kosongkan Library*) tidak dimuat ulang otomatis. Menu **Data** menampilkan tombol untuk memulihkannya.

## Sinkron Epic Otomatis (PC Windows, lewat Legendary)

Epic tidak punya API resmi untuk membaca library pribadi, jadi sinkronnya berjalan **dari PC Anda**: skrip `scripts/epic-sync.ps1` membaca daftar game lewat [Legendary](https://github.com/legendary-gl/legendary) (CLI pihak ketiga yang sudah login ke akun Epic Anda), lalu mengirim **judul** game ke `POST /api/epic-sync`. Aplikasi menariknya otomatis: saat dibuka, saat tab kembali aktif, dan tiap beberapa menit selama tab terbuka.

Persiapan (sekali saja):

1. **Vercel:** isi `SYNC_SECRET` (bebas, panjang, acak) dan pastikan Blob Store terhubung (`BLOB_READ_WRITE_TOKEN`), lalu **Redeploy**.
2. **Pasang Legendary:** `pip install legendary-gl` (butuh Python 3.10+ 64-bit) atau unduh `legendary.exe` dari halaman rilisnya dan taruh di folder yang ada di `PATH`.
3. **Login:** jalankan `legendary auth`, login lewat browser seperti biasa. **Jangan memakai `legendary auth --import`**: itu mengambil sesi Epic Games Launcher dan akan membuat Launcher Anda logout.
4. **Pasang sinkron otomatis:** buka PowerShell di folder repo ini, lalu
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\epic-sync.ps1 -Setup
   ```
   Skrip menanyakan alamat situs dan `SYNC_SECRET` (ketik di jendela itu; tidak ditampilkan). Ia menguji koneksi, menyimpan konfigurasi (rahasia dienkripsi DPAPI Windows, hanya terbaca oleh akun Windows Anda), menjalankan sinkron pertama, lalu memasang tugas di Windows Task Scheduler: tiap hari jam 09:00 dan diulang tiap 6 jam, saat Anda login, serta menyusul bila PC sempat mati. Jadwal baru dipasang setelah sinkron pertama berhasil.

Pemakaian sehari-hari tidak perlu apa-apa. Perintah lain:

| Perintah | Fungsi |
| --- | --- |
| `.\scripts\epic-sync.ps1` | Sinkron sekarang (sama seperti yang dijalankan jadwal). |
| `.\scripts\epic-sync.ps1 -DryRun` | Hanya menampilkan game yang akan dikirim. Tidak mengirim apa pun. |
| `.\scripts\epic-sync.ps1 -Uninstall` | Menghapus tugas terjadwal, konfigurasi, dan log lokal. Game yang sudah terkirim tetap ada. |
| `-Legendary <path>` | Lokasi `legendary.exe` bila tidak ada di `PATH`. |
| `-JsonFile <file>` | Membaca daftar dari file JSON (`legendary list --json` atau ekspor serupa) alih-alih menjalankan Legendary. |
| `-NoThirdParty` | Jangan sertakan game yang diluncurkan lewat launcher lain (EA, Ubisoft, dll.). Secara bawaan ikut (`--third-party`). |
| `-At 20:00`, `-EveryHours 3` (`0` = sekali sehari), `-NoTask` | Dengan `-Setup`: ubah jam/ulangan, atau lewati pemasangan jadwal. |

Catatan:

* **Hanya menambah.** Skrip tidak pernah menghapus game di cloud. DLC, soundtrack, demo, dan entri tanpa judul dilewati (daftar yang dilewati ditulis di log, jadi game asli yang kebetulan berjudul mirip bisa Anda lihat).
* **Hanya jalan saat PC menyala** dan tersambung ke internet. Sinkron berikutnya menyusul sendiri.
* **Log:** `%LOCALAPPDATA%\epic-steam-sync\epic-sync.log`. Status terakhir juga terlihat di Task Scheduler (tugas `EpicSteamLibrarySync`, "Last Run Result": 0 = berhasil).
* **Jendela PowerShell sekilas muncul** tiap kali tugas berjalan. Kurangi dengan `-EveryHours 0` saat `-Setup`.
* **Jumlah bisa beda dengan aplikasi Epic.** Legendary menyembunyikan konten Unreal Engine, dan beberapa entri katalog bukan game.
* **Login Epic kedaluwarsa** (log menulis "Jalankan: legendary auth"): jalankan `legendary auth` lagi. Jadwal tidak perlu dipasang ulang.
* **Legendary memakai API Epic yang tidak resmi.** Pakai atas kebijakan Anda sendiri. Ganti `SYNC_SECRET` di Vercel bila Anda menduga rahasianya bocor, lalu jalankan `-Setup` lagi.
* Jadwal otomatis hanya untuk Windows. Di macOS/Linux, jalankan skrip dengan PowerShell 7 (`pwsh`) dan jadwalkan lewat cron/launchd.

## Library Cloud (semua browser)

Secara default seluruh data hanya ada di `localStorage` browser. Dengan **Kunci Akses** terisi, aplikasi juga menyimpan library lengkap di Vercel Blob lewat `GET/PUT /api/library`:

1. Di Vercel, isi `ACCESS_KEY` (wajib untuk fitur ini; tanpa itu endpoint menjawab 503 dan sync cloud tidak aktif), pastikan Blob Store terhubung (`BLOB_READ_WRITE_TOKEN`), lalu **Redeploy**.
2. Di aplikasi: **Data → Kunci Akses** → isi kunci yang sama → **Simpan Kunci**. Library di browser ini langsung diunggah.
3. Di browser/perangkat lain: buka situs, isi Kunci Akses yang sama. Library dimuat dari cloud; data contoh bawaan tidak ikut dan tidak pernah menimpa cloud.

Perilaku:

* **Kapan sinkron:** saat aplikasi dibuka, saat tab kembali aktif, tiap beberapa menit selama terbuka, dan 2 detik setelah Anda mengubah sesuatu. Status terlihat di menu **Data → Penyimpanan Cloud** dan di footer.
* **Tidak saling menimpa:** setiap browser mengingat kondisi cloud saat sinkron terakhir, lalu menggabungkan perubahan lokal dan cloud per game. Perubahan di game berbeda sama-sama tersimpan; bila game yang sama diubah di dua tempat, yang lebih baru menang. Game yang diedit tidak ikut terhapus oleh penghapusan di tempat lain (edit mengalahkan hapus).
* **Bukan duplikat:** tombol **Duplikat** mengusulkan pasangan game yang judulnya mirip (kemiripan huruf, bukan pengetahuan soal game), jadi game berbeda dalam satu seri bisa ikut terusulkan. Pilih **Bukan duplikat** agar pasangan itu tidak diusulkan lagi; tanda ini ikut tersinkron ke browser lain dan bisa dibatalkan lewat **Tampilkan lagi** di jendela yang sama. Untuk game Steam, tanda mengikuti AppID sehingga tetap berlaku walau judulnya diedit.
* **Penghapusan massal ditahan:** bila gabungan akan menghapus 10 game atau lebih (dan lebih dari separuh library), sinkron berhenti dan menunggu konfirmasi di menu Data. Ini melindungi dari data browser yang hilang atau direset. *Kosongkan Library* dan *Restore (ganti semua)* adalah penghapusan yang disengaja, jadi tidak ditahan di browser tempat Anda melakukannya.
* **Game Epic tidak dobel:** game Epic (tanpa sisi Steam) berjudul sama dianggap satu game saat dua browser digabung, dan duplikat yang sudah terlanjur ada dirapikan otomatis pada sinkron berikutnya. Status, rating, dan catatan dari salinan mana pun dipertahankan. Dua produk Epic dengan ID berbeda tetap terpisah.
* **Yang disinkronkan:** semua game serta pengaturan SteamID, pilihan sync Steam, daftar game yang disembunyikan, dan waktu sync Steam terakhir. **Kunci Akses tidak pernah dikirim ke cloud.**
* **Akses Blob:** default memakai store **Public**; nama file library lengkap dibuat tak tertebak dari token Blob. Bila store Anda bertipe **Private**, set `BLOB_ACCESS=private` (berlaku juga untuk library Epic).
* **Batas:** maksimal 5000 game dan sekitar 4 MB per library.
* **Offline:** perubahan tetap aman di browser dan dikirim otomatis saat tersambung.

## Struktur Direktori

```text
game-library-hub/
├── api/
│   ├── _lib/
│   │   └── http.js              # Helper HTTP & HTTPS stdlib (zero dependency)
│   ├── steam-library.js         # Serverless proxy Steam Web API
│   ├── steam-details.js         # Serverless proxy metadata genre Steam Store
│   ├── steam-search.js          # Serverless pencarian appid & cover Steam dari judul (game Epic)
│   ├── library.js               # GET/PUT library lengkap di cloud (wajib ACCESS_KEY)
│   ├── epic-library.js          # GET library Epic dari Vercel Blob
│   └── epic-sync.js             # POST tambah game ke library Epic (Vercel Blob)
├── scripts/
│   └── epic-sync.ps1            # Sinkron Epic otomatis dari PC Windows (Legendary + Task Scheduler)
├── public/
│   └── favicon.svg
├── src/
│   ├── components/
│   │   ├── AddEditGameModal.jsx
│   │   ├── DataModal.jsx
│   │   ├── DuplicatesModal.jsx
│   │   ├── EpicImportModal.jsx
│   │   ├── FilterBar.jsx
│   │   ├── GameCardGrid.jsx
│   │   ├── GameTable.jsx
│   │   ├── HeaderBar.jsx
│   │   ├── Icons.jsx
│   │   ├── StatsCards.jsx
│   │   └── SteamSyncModal.jsx
│   ├── data/
│   │   └── sampleLibrary.js
│   ├── styles/
│   │   └── global.css
│   ├── utils/
│   │   ├── dedup.js
│   │   ├── epicParser.js
│   │   ├── exportImport.js
│   │   ├── format.js
│   │   ├── normalize.js
│   │   └── storage.js
│   ├── App.jsx
│   └── main.jsx
├── .env.example
├── .gitignore
├── index.html
├── package.json
├── README.md
├── vercel.json
└── vite.config.js
```

## Menjalankan Secara Lokal

Prasyarat: **Node.js 18+**

```bash
npm install
npm run dev
```

Buka `http://localhost:5173`. Endpoint `/api/steam-library` dan `/api/steam-details` sudah terpasang ke middleware Vite (`vite.config.js`) sehingga langsung berfungsi di mode lokal tanpa konfigurasi tambahan.

## Commit ke GitHub & Deploy ke Vercel

1. **Inisialisasi Git & Push ke GitHub:**
   ```bash
   git init
   git add .
   git commit -m "Initial commit: Game Library Hub (Steam & Epic)"
   git branch -M main
   git remote add origin https://github.com/<username>/<repo-name>.git
   git push -u origin main
   ```
2. **Deploy di Vercel:**
   * Buka dashboard Vercel → **Add New Project** → impor repository GitHub tersebut.
   * Framework preset akan terdeteksi otomatis sebagai **Vite** (`buildCommand: npm run build`, `outputDirectory: dist`, konfigurasi sudah ada di `vercel.json`).
   * Tambahkan Environment Variable `STEAM_API_KEY` di **Settings → Environment Variables** (nama persis itu, tanpa awalan `VITE_`, centang environment **Production**, lalu **Redeploy**). Wajib bila ingin **sync Steam otomatis** — sync otomatis tidak meminta Anda mengetik API Key.
   * *(Disarankan)* Tambahkan `ACCESS_KEY` agar orang lain tidak bisa memakai `STEAM_API_KEY` Anda lewat `/api/steam-library`, lalu isi kunci yang sama di **Data → Kunci Akses**.
   * Klik **Deploy**.

## Cara Mendapatkan Data Platform

* **Steam:**
  1. Buka profil Steam → **Edit Profile → Privacy Settings** → ubah **Game details** ke **Public**.
  2. Dapatkan API Key di [steamcommunity.com/dev/apikey](https://steamcommunity.com/dev/apikey) (isi nama domain sembarang seperti `localhost` atau URL Vercel).
  3. Klik **Sync Steam** sekali dan masukkan SteamID/URL profil. SteamID tersimpan di browser, dan sejak itu **sync otomatis** menarik game baru. Kegagalan sync otomatis tidak mengganggu: galat konfigurasi (`401`/`403`) ditampilkan sekali per sesi, sisanya hanya terlihat di **Data → Sinkronisasi Steam Otomatis**.
* **Epic Games Store:**
  * **Dari Launcher Windows:** salin isi file JSON berekstensi `.item` di `C:\ProgramData\Epic\EpicGamesLauncher\Data\Manifests\` (untuk game terpasang).
  * **Dari Heroic / Legendary Launcher:** ekspor/pilih file `library.json` atau `installed.json`.
  * **Dari Ekspor Akun Epic / Daftar Manual:** unggah JSON ekspor atau tempel daftar judul per baris langsung di modal **Import Epic**.
