# Game Library Hub — Steam & Epic Games Store

Dasbor inventaris game PC gabungan untuk **Steam** dan **Epic Games Store**, dibangun dengan **React + Vite** di frontend dan **Vercel Serverless Functions (`api/`) berbasis Node.js stdlib (`node:https`, `node:url`) tanpa dependency backend eksternal**.

## Fitur Utama

* **Sinkronisasi Steam Web API (`api/steam-library.js`)** — Mendukung input SteamID64 maupun URL profil / custom vanity URL, lengkap dengan opsi menyertakan game gratis.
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
* **Menghapus game Epic cloud:** game yang Anda hapus (atau lewat *Kosongkan Library*) tidak dimuat ulang otomatis. Menu **Data** menampilkan tombol untuk memulihkannya.

## Struktur Direktori

```text
game-library-hub/
├── api/
│   ├── _lib/
│   │   └── http.js              # Helper HTTP & HTTPS stdlib (zero dependency)
│   ├── steam-library.js         # Serverless proxy Steam Web API
│   ├── steam-details.js         # Serverless proxy metadata genre Steam Store
│   ├── steam-search.js          # Serverless pencarian appid & cover Steam dari judul (game Epic)
│   ├── epic-library.js          # GET library Epic dari Vercel Blob
│   └── epic-sync.js             # POST tambah game ke library Epic (Vercel Blob)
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
