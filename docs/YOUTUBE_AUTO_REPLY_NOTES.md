# Catatan Arsitektur Fitur Auto-Balas Komentar YouTube (Flowra Studio)

Dokumen ini merangkum analisis teknis, perhitungan kuota resmi YouTube Data API v3, persyaratan otentikasi OAuth 2.0, serta strategi implementasi fitur Auto-Balas Komentar untuk pengembangan Flowra Studio di masa mendatang.

---

## 1. Perhitungan Biaya Kuota Resmi (YouTube Data API v3)

Google Cloud Platform (GCP) pada project `flowra-youtube` memisahkan kuota menjadi **beberapa bucket mandiri yang berdiri sendiri** (di-reset harian pada **00:00 PST / 14:00 WIB**):

| Kategori Kuota | Limit Harian Resmi GCP | Biaya Operasi | Keterangan & Karakteristik |
|---|---|---|---|
| **Video Uploads per day** | **100 video / hari** | **1 hit** / video | **Bucket Mandiri.** Khusus upload video (`videos.insert`). 1 video = 1 dari 100. **TIDAK memotong kuota Queries!** |
| **Queries per day** | **10.000 unit / hari** | Sesuai operasi | **Bucket Mandiri.** Untuk pembacaan data, kelola komentar, playlist, dsb. |
| • *Baca Komentar* | Sub-operasi Queries | 1 unit / request | `GET /youtube/v3/commentThreads` (hingga 100 komentar per request). |
| • *Kirim Balasan Komentar* | Sub-operasi Queries | 50 unit / balasan | `POST /youtube/v3/comments?part=snippet`. |
| • *Total 1 Siklus Balas* | Sub-operasi Queries | **51 unit** / komentar | 1 baca + 50 kirim balasan. |

### Alokasi & Rekomendasi Batas Harian (Daily Limit)
Karena kuota **Video Uploads** (100 video/hari) terpisah secara independen dari kuota **Queries** (10.000 unit/hari):
- **Upload Video:** Kreator bebas mengunggah hingga **100 video per hari** tanpa khawatir kehabisan kuota komentar.
- **Komentar (Queries):** Seluruh 10.000 unit kuota queries hampir 100% utuh untuk fitur komentar dan manajemen channel.
  - Dengan biaya 51 unit per balasan, Flowra secara teknis sanggup membalas hingga **~196 komentar per hari**.
  - **Rekomendasi Safe Limit:** Pasang batas **50 – 100 balasan per hari** (~2.550 – 5.100 unit) agar menyisakan sisa kuota aman untuk pembacaan metadata lainnya.

---

## 2. Persyaratan Izin & OAuth 2.0 Scope

Untuk membaca dan membalas komentar, aplikasi YouTube API membutuhkan scope khusus:
- `https://www.googleapis.com/auth/youtube.force-ssl` (atau `https://www.googleapis.com/auth/youtube`).

### Catatan Penting Re-Authentication:
- Token lama yang hanya memiliki izin `youtube.upload` dan `youtube.readonly` akan ditolak oleh Google dengan error:
  ```json
  {
    "code": 403,
    "status": "PERMISSION_DENIED",
    "reason": "ACCESS_TOKEN_SCOPE_INSUFFICIENT",
    "message": "Request had insufficient authentication scopes."
  }
  ```
- **Solusi**: Saat fitur ini diaktifkan di masa mendatang, pengguna cukup melakukan **Hubungkan Ulang (Re-connect Channel)** di halaman *Settings* Flowra Studio agar Google menampilkan pop-up consent izin kelola komentar dan memperbarui token OAuth di database.

---

## 3. Strategi Desain Fitur Auto-Reply

### A. Filter Cerdas (Smart Anti-Spam Filter)
Hindari membalas semua komentar secara membabi buta agar tidak dicap sebagai bot spam oleh audiens maupun algoritma YouTube:
1. **Filter Pertanyaan**: Prioritaskan komentar yang memiliki tanda tanya (`?`) atau kata kunci pertanyaan (*"cara"*, *"kapan"*, *"kenapa"*, *"bang"*, *"tutorial"*, *"review"*, *"rekomen"*).
2. **Filter Apresiasi**: Deteksi sentimen positif (*"keren"*, *"mantap"*, *"makasih"*, *"bermanfaat"*).
3. **Blacklist / Ignore**:
   - Abaikan komentar dari channel sendiri.
   - Abaikan komentar yang sudah memiliki balasan dari pemilik channel (`authorChannelId`).
   - Abaikan komentar berisi link luar (`http://`, `https://`, `.com`, dll) untuk mencegah spam bot.

### B. Pacing / Delay Alami (Anti-Shadowban)
- Sistem deteksi spam YouTube memantau kecepatan akun membalas komentar.
- Terapkan jeda acak (*jitter*) antara **30 detik hingga 120 detik** di setiap pengiriman balasan via cron job background worker.

### C. Variasi AI & Template (Natural Response)
- Gunakan model AI (seperti Gemini Flash via 9Router) dengan prompt singkat:
  > *"Kamu adalah kreator channel YouTube AKU MARS. Balas komentar audiens berikut dengan nada ramah, santai, apresiatif, dan ringkas (1-2 kalimat). Komentar: {komentar_user}"*
- Setiap balasan memiliki kalimat unik dan natural, bukan template kaku yang diulang-ulang.

### D. Mode Operasi (User Settings)
1. **Mode Otomatis Penuh (Auto-Pilot)**: Membalas komentar yang lolos filter secara berkala di latar belakang sesuai batas harian.
2. **Mode Review / Draf (Semi-Otomatis)**: Flowra menyiapkan draf balasan AI, kreator tinggal melihat daftar draf dan mengklik "Setujui & Kirim" dengan satu klik.

---

*Dokumen disusun pada 2 Oktober 2026 sebagai referensi teknis arsitektur Flowra Studio.*
