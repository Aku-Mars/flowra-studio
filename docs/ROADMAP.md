# Flowra Studio — Feature Roadmap & Development Status

Dokumen ini adalah catatan resmi status implementasi fitur dan roadmap pengembangan untuk **Flowra Studio**. Terakhir diperbarui: **06 Oktober 2026**.

---

## 📊 Status Ringkasan Roadmap (10 Inisiatif)

| No | Inisiatif Fitur | Kategori | Status | Keterangan |
|---|---|---|---|---|
| 1 | **Smart Quota Pacing Komentar** | Intelligence | ✅ **Selesai** | Hardcoded di worker, hemat kuota cerdas (<20% hanya pertanyaan). |
| 2 | **Auto-Pin & Initial Engagement** | Intelligence | 🚫 **Dihapus** | Dieliminasi karena YouTube Data API v3 tidak mendukung pin komentar via API. |
| 3 | **Webhooks Notifikasi Telegram** | Companion Bot | ✅ **Selesai** | Realtime alert via bot Mars Assistant di Topic Flowra (#206). |
| 4 | **Bot Telegram Companion (Fase 1)** | Companion Bot | ✅ **Selesai** | Respons `/status` (kuota global 100 upload & 10.000 query, antrean, RAM), `ping`, `help`. |
| 5 | **Smart Audio Ducking & BGM** | Media Engine | 🚫 **Dibatalkan** | Dihapus sesuai keputusan Mars (model TTS Hook sequential tanpa BGM terpisah). |
| 6 | **AI Auto-Thumbnail & Frame Picker** | Media Engine | ✅ **Selesai** | Ekstraksi 4 frame via FFmpeg + UI visual picker + teks hook overlay + upload custom. |
| 7 | **Bot Companion Kontrol (Fase 2)** | Companion Bot | ✅ **Selesai** | Auto-enqueue link TikTok via chat Telegram, kontrol `/queue`, `/pause`, `/resume`, `/latest`. |
| 8 | **Dynamic Word-by-Word Hook Captions** | Media Engine | ✅ **Selesai** | Sudah terintegrasi di Hook Engine (kata per kata presisi fonetik + freeze frame). |
| 9 | **A/B Testing Judul & Deskripsi** | Intelligence | 🚫 **Dibatalkan** | Dibatalkan sesuai instruksi Mars (fokus pada alur publikasi inti). |
| 10 | **Multi-Platform Omnichannel Distribution** | Distribution | 📋 **Rancangan Induk Siap** | Master Blueprint Fan-Out (YouTube, IG Reels, TikTok) selesai dirancang. |

---

## ✅ Fitur yang Sudah Selesai Diimplementasikan

### 1. 📈 Smart Quota Pacing (Hemat Kuota Komentar Cerdas)
- Otomatis aktif saat sisa kuota balasan komentar harian YouTube $\le 20\%$ (atau $\le 10$ balasan).
- Memfilter komentar agar hanya membalas kategori **Pertanyaan** berbobot tinggi.
- Komentar apresiasi/umum ditunda hingga reset harian pukul 14:00 WIB.

### 2. 🔔 Notifikasi Realtime Telegram (Mars Assistant)
- Bot resmi: **Mars Assistant** (`YOUR_TELEGRAM_BOT_TOKEN`).
- Topic resmi: **Flowra (#206)** di grup `YOUR_TELEGRAM_CHAT_ID`.
- Notifikasi otomatis untuk:
  - 🚀 Video terbit di YouTube (lengkap dengan judul, status, dan link).
  - 💬 Ringkasan auto-reply komentar tiap siklus.
  - ⚠️ Peringatan dini kuota upload atau query menipis.

### 4. 🤖 Companion Bot Telegram Interaktif (Fase 1)
- Berjalan 24/7 di topic Flowra (#206) dengan long-polling dan batasan anti-flood (delay 1.2 detik).
- Menanggapi perintah `status`, `/status`, atau `cek status` dengan rincian:
  - 🎬 Antrean task (berjalan, pending, selesai, link video terakhir).
  - 🌐 Kuota Global YouTube: Video Uploads (0/100) dan Queries/API (102/10.000) dengan penanda reset 14:00 WIB.
  - 💬 Kuota balasan komentar per channel dan status smart pacing.
  - 🖥️ Kesehatan server: Penggunaan memori RSS dan uptime.
- Menanggapi perintah `ping` dan `help`.

### 5. 🎬 AI Auto-Thumbnail & Visual Frame Picker
- **Backend Service (`thumbnail-picker.js`):**
  - Mengambil snapshot 4 frame visual pada 10%, 35%, 60%, dan 85% durasi video via FFmpeg.
  - Menghasilkan thumbnail resolusi tinggi 9:16 portrait.
  - Fitur **AI Hook Overlay**: menempelkan teks hook/headline bergaya viral Shorts (warna kuning tebal, outline hitam, posisi tengah atas) dengan filter `drawtext` FFmpeg.
- **Frontend UI (`components/tasks.js` & `style.css`):**
  - Kartu Thumbnail interaktif di Modal Edit Task dengan preview thumbnail aktif yang sedang dipakai.
  - Tombol `⚡ Ekstrak 4 Frame Terbaik (FFmpeg)` yang menampilkan 4 kandidat frame berstempel waktu.
  - 1-klik pilih frame dengan visual centang aktif.
  - Input & tombol `✨ Tempel Hook di Thumbnail`.
  - Tombol manual `📁 Upload Sendiri` dan `🗑️ Hapus Thumbnail`.
- **Integrasi API (`routes/tasks.js`):**
  - `POST /api/tasks/:id/extract-frames`
  - `POST /api/tasks/:id/hook-thumbnail`
  - Otomatis diset ke YouTube via `youtubeAuth.getAuthenticatedClient()` & `yt.thumbnails.set()` saat upload selesai.

### 6. 📱 Interactive Telegram Companion Bot (Fase 2)
- **Direct Enqueue TikTok:** Mars cukup kirim link TikTok (`vt.tiktok.com` atau `tiktok.com`) langsung ke Topic Flowra #206 dari smartphone, bot otomatis membuat task baru di antrean studio dan mengirim pesan konfirmasi ID & judul.
- **Kontrol Antrean Jarak Jauh:**
  - `/queue`: Menampilkan daftar hingga 6 task antrean saat ini (status emoji, render type, waktu jadwal).
  - `/pause`: Menjeda eksekusi antrean rendering & upload secara instan tanpa mengorbankan integritas database.
  - `/resume`: Melanjutkan kembali eksekusi antrean yang tertunda.
  - `/latest`: Menampilkan rincian video Shorts terakhir yang sukses di-publish ke YouTube beserta link tontonnya.

### 7. 🗣️ Dynamic Word-by-Word Hook Captions
- **Status:** Sudah terintegrasi penuh di Media Engine ([`shorts-processor.js`](file:///D:/Coding/Web/page/flowra/backend/services/shorts-processor.js)).
- Teks hook intro di awal video muncul kata-per-kata di tengah layar yang tersinkronisasi presisi dengan audio AI narasi via `silencedetect` dan bobot fonetik kata, dengan efek freeze frame awal.

---

## 🚫 Fitur yang Dibatalkan / Dieliminasi

### 2. 📌 Auto-Pin & Initial Engagement Comment
- **Alasan Eliminasi:** Google YouTube Data API v3 secara resmi tidak memiliki endpoint atau parameter untuk mem-pin komentar (*pin to top*). Karena pinning hanya dapat dilakukan secara manual lewat YouTube Studio Web/App dan API hanya mampu membuat komentar biasa yang tidak ter-pin, fitur ini dihapus sepenuhnya dari frontend dan backend sesuai arahan Mars untuk menjaga kesederhanaan dan kepastian fungsionalitas sistem.

### 5. 🎵 Smart Audio Ducking & BGM Library
- **Alasan Pembatalan:** Pada arsitektur rendering Flowra Shorts, visual video di-*freeze* pada frame 0 sepanjang audio TTS Hook berbunyi, kemudian video asli dan audio aslinya berjalan normal secara berurutan (*sequential*). Karena tidak ada track background music sekunder independen, audio ducking tidak diperlukan dan telah dibersihkan sepenuhnya dari sistem.

### 9. 🧪 A/B Testing Judul & Deskripsi Otomatis
- **Alasan Pembatalan:** Dibatalkan sesuai arahan Mars guna menjaga kesederhanaan operasional dan memfokuskan sumber daya arsitektur ke pipeline penerbitan multi-platform.

---

## ⏳ Inisiatif Roadmap Besar Masa Depan

### 10. 🌐 Multi-Platform Omnichannel Distribution (Master Blueprint Siap)
- **Konsep:** Single-Render Fan-Out publishing engine ke **YouTube Shorts**, **Instagram Reels** (Meta Graph API), dan **TikTok** (Content Posting API v2).
- **Dokumentasi Lengkap:** Telah disusun Master Blueprint komprehensif yang mencakup skema relasional `platform_accounts` & `publish_dispatches`, Signed Temporary Proxy Media untuk Meta Ingestion, AI Adaptive Metadata Engine, serta notifikasi terpadu Telegram Companion.
- **Rujukan:** Dokumen Master Blueprint arsitektur multi-platform dapat diakses di repositori / artifacts workspace.

