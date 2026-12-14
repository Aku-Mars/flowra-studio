# 📚 Dokumentasi API - Flowra Studio

Aplikasi ini menggunakan **REST API** berbasis Node.js (Express). Contoh lokal memakai `http://localhost:3000/api`; pada deployment gunakan base URL deployment Anda.

---

## 🏗️ Struktur Endpoint

API dibagi menjadi beberapa kelompok rute utama:
1. `/api/tasks` - Manajemen tugas (antrean upload & render)
2. `/api/channels` - Manajemen akun YouTube (OAuth)
3. `/api/settings` - Konfigurasi aplikasi & integrasi API pihak ketiga
4. `/api/metadata` - AI Metadata Generator (Gemini)
5. `/api/shorts` - Pipeline TikTok to YouTube Shorts
6. `/api/assets` - Manajemen file perpustakaan (Video, Audio, Gambar)
7. `/api/schedule` - Penjadwalan otomatis & batch
8. `/api/apikeys` - Integrasi kunci API eksternal
9. `/api/webhooks` - Integrasi Webhook (N8N / Telegram)

---

## 1. 📌 Tasks API (`/api/tasks`)

Mengelola antrean tugas, proses render, dan status upload.

### `GET /api/tasks`
Mengambil semua antrean tugas sebagai **array langsung** (tanpa wrapper `success/data` dan tanpa pagination).
- **Query Params:**
  - `status` (opsional): Filter berdasarkan status (`pending`, `rendering`, `uploading`, `completed`, `failed`).
- **Response:** Array dari objek `Task`.

### `GET /api/tasks/:id`
Mengambil detail spesifik dari satu tugas.

### `POST /api/tasks/import-url`
Mengimpor video (misalnya YouTube URL) langsung menjadi task.
- **Body:** `{ url, channel_id, privacy, category_id }`

### `POST /api/tasks/bulk-delete`
Menghapus banyak tugas sekaligus.
- **Body:** `{ ids: [1, 2, 3] }`

### `POST /api/tasks/import`
Mengimpor satu atau beberapa video sebagai `multipart/form-data` dengan field file `videos`.

### `PUT /api/tasks/:id`
Memperbarui informasi metadata, jadwal, channel, atau opsi render tugas.
- **Body:** `{ metadata_title, metadata_description, metadata_tags, status, scheduled_at, channel_id, privacy, render_options }`
  - `render_options`: Objek atau string JSON untuk pengaturan per-video (misalnya `{ custom_comment_text: "...", auto_comment_enabled: true, comment_preset_index: "custom" }`).

---

## 2. 📺 Channels API (`/api/channels`)

Berhubungan dengan otentikasi YouTube dan daftar akun yang terhubung.

### `GET /api/channels`
Mengambil daftar channel YouTube yang sudah diotorisasi.

### `GET /api/channels/oauth/start`
Memulai proses OAuth2 Google dengan scope `youtube.upload` dan `youtube`. Mengembalikan URL login Google. Scope penuh dipertahankan untuk kompatibilitas fitur YouTube lanjutan seperti komentar dan moderasi.

### `GET /api/channels/oauth/callback`
Endpoint *redirect URI* Google setelah otorisasi berhasil. Menyimpan token ke database.

### `GET /api/channels/:id/youtube/videos`
Membaca upload playlist channel secara read-only. Query opsional: `maxResults` (maksimal 50) dan `pageToken`.

### `GET /api/channels/:id/youtube/comments`
Membaca comment threads secara read-only. Query opsional: `videoId`, `maxResults` (maksimal 100), `pageToken`, dan `order=time|relevance`. Endpoint memeriksa ownership channel dan tidak dapat mengedit atau menghapus komentar.

### `DELETE /api/channels/:id`
Menghapus channel dari sistem (logout).

---

## 3. ⚙️ Settings API (`/api/settings`)

### `GET /api/settings`
Mengambil seluruh konfigurasi aplikasi sebagai objek key-value.

### `PUT /api/settings`
Memperbarui konfigurasi secara *batch*.
- **Body:** `{ gemini_api_key: "...", social_instagram: "...", default_privacy: "public" }`

### `GET /api/settings/ffmpeg/status`
Memeriksa status dan instalasi FFmpeg di dalam sistem.

### `POST /api/settings/gemini/test`
Melakukan pengujian pada kunci API Gemini yang tersimpan.

---

## 4. 🤖 Metadata AI API (`/api/metadata`)

### `POST /api/metadata/generate/:taskId`
Meminta Gemini AI untuk membuatkan judul, deskripsi, dan tags berdasarkan konteks video (termasuk referensi judul saat ini, serta input sosial media dari settings).
- **Body:** `{ currentTitle, currentDesc, currentTags }`
- **Response:** `{ title, description, tags }`

### `POST /api/metadata/regenerate/:taskId/:field`
Membuat ulang (Regenerate) hanya satu bagian metadata (contoh: hanya `title`).
- **Path Param:** `field` bisa berupa `title`, `description`, atau `tags`.
- **Body:** `{ currentTitle, currentDesc, currentTags }`

---

## 5. 🎵 Shorts Pipeline (`/api/shorts`)

### `POST /api/shorts/create`
Memulai alur penuh: Download TikTok → Buat naskah hook (AI) → Buat audio hook (Edge TTS) → Render (FFmpeg) → Simpan sebagai Task.
- **Body:**
  - `url`: URL video TikTok (wajib)
  - `channel_id`: ID YouTube channel tujuan (wajib)
  - `privacy`: `public` | `unlisted` | `private` (default: `public`)
  - `metadata_title`: Judul video YouTube Shorts kustom
  - `metadata_description`: Deskripsi video
  - `metadata_tags`: Tagar/keywords dipisah koma
  - `scheduled_at`: Unix timestamp (detik) untuk menjadwalkan publikasi
  - `footer_preset_index`: Indeks preset footer deskripsi (`0`, `1`, `none`)
  - `custom_comment_text`: Teks komentar pertama otomatis setelah video berhasil dipublikasikan (Task-Level / Per-Video, maks 500 karakter)
  - `auto_comment_enabled`: `true` | `false` untuk mengaktifkan/menonaktifkan auto-comment pada task ini
  - `comment_preset_index`: Indeks preset komentar tersimpan akun (`0`, `custom`, `none`)
  - `hook_mode`: `none` | `auto` | `manual` (default: `none`)
  - `hook_text`: Teks hook kustom jika `hook_mode=manual`
  - `language`: Bahasa audio TTS (`id`, `en`, default: `id`)

---

## 6. 📁 Assets API (`/api/assets`)

Mengelola pustaka file lokal (Data directory).

### `GET /api/assets/:type`
- **Path Param:** `type` = `videos`, `rendered`, `shorts`, `audio`, `watermarks`, `intros`, `outros`.
- **Response:** Array nama file/objek dengan URL yang bisa diakses via browser.

### `POST /api/assets/:type/bulk-delete`
Menghapus banyak file sekaligus dari pustaka.
- **Body:** `{ names: ["file1.mp4", "file2.mp3"] }`

---

## 7. 📅 Schedule API (`/api/schedule`)

### `POST /api/schedule/preview`
Melihat pratinjau penyebaran jadwal tanpa menerapkannya ke tugas.
- **Body:** `{ batch_id, startDate, uploadTime, intervalType, intervalValue, slots, skipWeekend, skipDates }`
- **Response:** `{ schedule: [...] }`.

### `POST /api/schedule/apply`
Menerapkan hasil perhitungan jadwal ke database.

---

## 8. 🔑 API Keys (`/api/apikeys`)

Mengelola kunci API eksternal jika dibutuhkan secara spesifik.

### `GET /api/apikeys`
Mendapatkan kunci API yang terdaftar.

---

## 9. 🌐 Webhooks (`/api/webhooks`)

Integrasi notifikasi ke platform eksternal (n8n, Telegram) setiap kali render atau upload selesai.

### `POST /api/webhooks/test`
Menguji pengiriman webhook dengan payload simulasi.

---

## 🔌 WebSocket (Real-Time)

Aplikasi menggunakan **Socket.IO** pada port yang sama dengan HTTP untuk mengirimkan event *real-time* ke antarmuka web.

**Event yang Dikeluarkan Server (Emit):**
- `tasks:updated`: Daftar/task berubah.
- `task:progress`: Pembaruan progress render/upload, dengan `{ taskId, progress, message }`.
- `assets:updated`: Pustaka aset berubah.
- `templates:updated`: Template berubah.
- `billing:approved`: Paket/invoice disetujui.

---

## 🔒 Otentikasi & Keamanan Lokal
Rute yang dilindungi memerlukan session Bearer (`Authorization: Bearer <session_token>`) atau API key pada header `X-API-Key`. Hal ini berlaku juga pada localhost. API key pada query string `?api_key=...` ditolak.
