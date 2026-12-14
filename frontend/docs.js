// Flowra Studio - API Docs Client Controller
// Backward compat: /api-docs sudah di-redirect server-side, tidak perlu di sini.
    // Persist language; default EN untuk docs (standar developer).
    (function () {
      var saved = localStorage.getItem('flowra_docs_lang');
      if (!saved) {
        var bId = (navigator.language || 'en').startsWith('id');
        saved = bId ? 'id' : 'en';
        localStorage.setItem('flowra_docs_lang', saved);
      }
      window.__docsLang = saved;
      document.documentElement.lang = saved;
    })();

// ============================================================
     // Flowra Studio custom API docs
    // Endpoint definitions (richer than OpenAPI spec for UX)
    // ============================================================

    const BASE_URL = (function () {
      // "/flowra/api/docs/" → "/flowra"
      const p = window.location.pathname;
      const idx = p.indexOf('/api/docs');
      return idx !== -1 ? p.substring(0, idx) : '';
    })();

    // ===== Bilingual strings =====
    const I18N = {
      en: {
        home: 'Home', login: 'Login',
        searchPh: 'Search endpoints...',
        introTitle: 'Flowra Studio Public API',
        introDesc: 'Programmatically automate your video uploads, render tasks, AI metadata generation, and scheduling. Authenticate every request with an X-API-Key header.',
        version: 'Version', baseUrl: 'Base URL', auth: 'Authentication',
        authTitle: 'Authentication',
        authDesc: 'All API requests require a valid API key passed in the X-API-Key header. Generate one from the API Keys page inside your dashboard.',
         authHint: 'Your key stays in this browser and is used only to render the examples below.',
        keyPlaceholder: 'sk_live_xxxxxxxxxxxx',
        saveKey: 'Save',
        parameters: 'Parameters',
        requestBody: 'Request Body',
        responseBody: 'Example Response',
        noParams: 'This endpoint does not accept parameters.',
        noBody: 'This endpoint does not require a request body.',
        required: 'required', optional: 'optional',
        name: 'Name', type: 'Type', description: 'Description',
        copy: 'Copy', copied: 'Copied!',
        loadError: 'Failed to load API documentation. Please refresh the page.',
        endpoints: 'Endpoints',
        tryKeySaved: 'API key saved. Code examples now use your key.',
        groups: {
          tasks: 'Tasks',
          studio: 'Music & Lyrics Studio',
          shorts: 'TikTok & Shorts',
          optimizer: 'Video Optimizer',
          templates: 'Templates',
          metadata: 'Metadata AI',
          schedule: 'Smart Scheduling',
          channels: 'Channels',
          webhooks: 'Webhooks',
          billing: 'Billing & Limits',
          apikeys: 'API Keys',
          assets: 'Assets',
          misc: 'Misc'
        }
      },
      id: {
        home: 'Beranda', login: 'Masuk',
        searchPh: 'Cari endpoint...',
        introTitle: 'API Publik Flowra Studio',
        introDesc: 'Otomatisasi upload video, render task, generate metadata AI, dan penjadwalan secara terprogram. Setiap request wajib menyertakan header X-API-Key.',
        version: 'Versi', baseUrl: 'Base URL', auth: 'Otentikasi',
        authTitle: 'Otentikasi',
        authDesc: 'Seluruh request API memerlukan API key yang valid dikirim via header X-API-Key. Buat key Anda dari halaman API Keys di dashboard.',
         authHint: 'Key Anda disimpan di browser ini dan hanya digunakan untuk merender contoh kode di bawah.',
        keyPlaceholder: 'sk_live_xxxxxxxxxxxx',
        saveKey: 'Simpan',
        parameters: 'Parameter',
        requestBody: 'Request Body',
        responseBody: 'Contoh Response',
        noParams: 'Endpoint ini tidak menerima parameter.',
        noBody: 'Endpoint ini tidak memerlukan request body.',
        required: 'wajib', optional: 'opsional',
        name: 'Nama', type: 'Tipe', description: 'Deskripsi',
        copy: 'Salin', copied: 'Tersalin!',
        loadError: 'Gagal memuat dokumentasi API. Silakan refresh halaman.',
        endpoints: 'Endpoint',
        tryKeySaved: 'API key disimpan. Contoh kode kini memakai key Anda.',
        groups: {
          tasks: 'Tugas (Tasks)',
          studio: 'Studio Musik & Lirik',
          shorts: 'TikTok & Shorts',
          optimizer: 'Video Optimizer',
          templates: 'Template',
          metadata: 'Metadata AI',
          schedule: 'Penjadwalan',
          channels: 'Channel YouTube',
          webhooks: 'Webhook',
          billing: 'Paket & Kuota',
          apikeys: 'API Keys',
          assets: 'Aset',
          misc: 'Lainnya'
        }
      }
    };

    let lang = window.__docsLang || 'en';
    function t(key) {
      const parts = key.split('.');
      let v = I18N[lang];
      for (const p of parts) v = v ? v[p] : null;
      return v || key;
    }

    // ===== Endpoint definitions =====
    // Setiap endpoint diberi id unik untuk anchor, grup, method, path, deskripsi bilingual,
    // params, body schema, contoh response, dan builder code examples.
    const ENDPOINTS = [
      // ===== Tasks =====
      {
        id: 'tasks-list', group: 'tasks', method: 'GET', path: '/api/tasks',
        title: { en: 'List Tasks', id: 'Daftar Tugas' },
        desc: { en: 'Retrieve an unpaginated array of upload/render tasks for the authenticated user.', id: 'Ambil array tugas upload/render tanpa pagination untuk user terautentikasi.' },
        params: [
          { name: 'status', type: 'string', required: false, desc: { en: 'Filter by status: pending, queued, uploading, rendering, rendered, completed, failed', id: 'Filter berdasarkan status: pending, queued, uploading, rendering, rendered, completed, failed' } },
          { name: 'batch_id', type: 'string', required: false, desc: { en: 'Filter by batch ID', id: 'Filter berdasarkan Batch ID' } }
        ],
        response: {
          status: 200,
          body: `[
    {
      "id": 42,
      "source_path": "videos/source.mp4",
      "rendered_path": "videos/user_4/rendered_42.mp4",
      "status": "completed",
      "progress": 100,
      "channel_id": 1,
      "mode": "render",
      "metadata_title": "My Awesome Short #1",
      "youtube_video_id": "abc123XYZ",
      "created_at": 1737000000,
      "updated_at": 1737000120
    }
  ]`
        }
      },
      {
        id: 'tasks-import-url', group: 'tasks', method: 'POST', path: '/api/tasks/import-url',
        title: { en: 'Import Video from URL', id: 'Import Video dari URL' },
        desc: { en: 'Create a new task by importing a video from an external URL (direct download).', id: 'Buat tugas baru dengan mengimpor video dari URL eksternal (direct download).' },
        body: [
          { name: 'url', type: 'string', required: true, desc: { en: 'Direct video URL (mp4, mov, etc.)', id: 'URL video langsung (mp4, mov, dll.)' } },
          { name: 'channel_id', type: 'integer', required: false, desc: { en: 'Target YouTube channel ID', id: 'ID channel YouTube tujuan' } },
          { name: 'mode', type: 'string', required: false, desc: { en: 'Processing mode: direct or render (default: direct)', id: 'Mode pemrosesan: direct atau render (default: direct)' } },
          { name: 'privacy', type: 'string', required: false, desc: { en: 'YouTube privacy: public, unlisted, private (default: public)', id: 'Privasi YouTube: public, unlisted, private (default: public)' } },
          { name: 'metadata.title', type: 'string', required: false, desc: { en: 'Override video title', id: 'Override judul video' } }
        ],
        response: {
          status: 200,
          body: `{ "success": true, "id": 43, "path": "/data/videos/user_4/url_abc.mp4" }`
        }
      },
      {
        id: 'tasks-start', group: 'tasks', method: 'POST', path: '/api/tasks/{id}/start',
        title: { en: 'Start Task', id: 'Mulai Tugas' },
        desc: { en: 'Trigger processing of a queued or pending task.', id: 'Picu pemrosesan tugas yang queued atau pending.' },
        params: [
          { name: 'id', type: 'integer', required: true, in: 'path', desc: { en: 'Task ID', id: 'ID Tugas' } }
        ],
        response: {
          status: 200,
          body: `{ "success": true }`
        }
      },
      {
        id: 'tasks-stats', group: 'tasks', method: 'GET', path: '/api/tasks/stats/summary',
        title: { en: 'Task Statistics', id: 'Statistik Tugas' },
        desc: { en: 'Get aggregate statistics for tasks (counts by status, totals).', id: 'Ambil statistik agregat tugas (jumlah per status, total).' },
        response: {
          status: 200,
          body: `{
  "channels": 2,
  "active": 4,
  "completed": 98,
  "failed": 7,
  "successRate": 93,
  "quotaUsed": 0,
  "quotaLimit": 10000,
  "videoUploadsUsed": 5,
  "videoUploadsLimit": 100,
  "uploadsToday": 5,
  "userDailyLimit": 30,
  "planResetDays": 12,
  "aiUsed": 2,
  "aiLimit": 50,
  "tiktokUsed": 1,
  "tiktokLimit": 15
}`
        }
      },

      {
        id: 'tasks-retry', group: 'tasks', method: 'POST', path: '/api/tasks/{id}/retry',
        title: { en: 'Retry Failed Task', id: 'Ulangi Tugas Gagal' },
        desc: { en: 'Reset a failed task back to queued status for reprocessing.', id: 'Kembalikan status tugas yang gagal ke queued untuk diproses ulang.' },
        params: [
          { name: 'id', type: 'integer', required: true, in: 'path', desc: { en: 'Task ID', id: 'ID Tugas' } }
        ],
        response: { status: 200, body: `{\n  "success": true,\n  "message": "Task queued for retry"\n}` }
      },
      {
        id: 'tasks-update', group: 'tasks', method: 'PUT', path: '/api/tasks/{id}',
        title: { en: 'Update Task Metadata & Options', id: 'Perbarui Metadata & Opsi Task' },
        desc: { en: 'Update title, description, tags, schedule, privacy, channel, or render options (including per-video auto-comment).', id: 'Perbarui judul, deskripsi, tag, jadwal, privasi, channel, atau opsi render (termasuk komentar otomatis per-video).' },
        params: [
          { name: 'id', type: 'integer', required: true, in: 'path', desc: { en: 'Task ID', id: 'ID Tugas' } }
        ],
        body: [
          { name: 'custom_comment_text', type: 'string', required: false, example: 'Cek video lainnya disini!\nhttps://example.com/s/exe', desc: { en: 'First auto-comment text posted after upload (per-video, max 500 chars)', id: 'Teks komentar pertama otomatis setelah upload (khusus video ini, maks 500 karakter)' } },
          { name: 'auto_comment_enabled', type: 'boolean', required: false, example: true, desc: { en: 'Enable/disable auto-comment for this video', id: 'Aktifkan komentar otomatis khusus untuk video ini' } },
          { name: 'comment_preset_index', type: 'string', required: false, example: 'custom', desc: { en: 'Comment preset index or "none" / "custom"', id: 'Indeks preset komentar akun atau "none" / "custom"' } },
          { name: 'metadata_title', type: 'string', required: false, example: 'Momen Kocak MLBB #Shorts', desc: { en: 'Updated video title', id: 'Judul video baru' } },
          { name: 'metadata_description', type: 'string', required: false, example: 'Deskripsi lengkap video...', desc: { en: 'Updated description', id: 'Deskripsi baru' } },
          { name: 'metadata_tags', type: 'string', required: false, example: 'mlbb, shorts, gaming', desc: { en: 'Updated comma-separated tags', id: 'Tagar baru dipisah koma' } },
          { name: 'scheduled_at', type: 'integer', required: false, example: 1794351600, desc: { en: 'Updated schedule Unix timestamp (seconds)', id: 'Unix timestamp jadwal baru (detik)' } },
          { name: 'render_options', type: 'object', required: false, example: '{"footer_preset_index":"0"}', desc: { en: 'Raw render options object or JSON string (advanced)', id: 'Objek opsi render lanjutan (opsional)' } }
        ],
        response: { status: 200, body: `{\n  "success": true,\n  "message": "Task updated successfully"\n}` }
      },
      {
        id: 'tasks-delete', group: 'tasks', method: 'DELETE', path: '/api/tasks/{id}',
        title: { en: 'Delete Task', id: 'Hapus Tugas' },
        desc: { en: 'Remove a task from the queue and cleanup its rendered files from disk.', id: 'Hapus tugas dari antrean dan bersihkan file render dari penyimpanan.' },
        params: [
          { name: 'id', type: 'integer', required: true, in: 'path', desc: { en: 'Task ID', id: 'ID Tugas' } }
        ],
        response: { status: 200, body: `{\n  "success": true\n}` }
      },

      // ===== Studio (Music & Lyrics Studio) =====
      {
        id: 'studio-lyrics-render', group: 'studio', method: 'POST', path: '/api/studio/lyrics/render',
        title: { en: 'Render Lyrics Music Video', id: 'Render Video Musik & Lirik' },
        desc: { en: 'Launch an asynchronous render job for synchronized lyrics video (16:9 Long, 9:16 Shorts, or dual All). Automatically synchronizes timestamped lyrics via LRCLIB, applies AI background visuals, and queues for YouTube upload.', id: 'Jalankan render video lirik otomatis (16:9 Landscape, 9:16 Shorts, atau keduanya All). Sinkronisasi lirik LRCLIB dan langsung masuk antrean upload YouTube.' },
        body: [
          { name: 'custom_lyrics_query', type: 'string', required: true, example: 'Charlie Puth - Attention', desc: { en: 'Song title and artist for LRCLIB lyrics lookup', id: 'Judul lagu dan artis untuk lookup lirik LRCLIB' } },
          { name: 'audio_library_path', type: 'string', required: false, example: 'audio/user_1/song.mp3', desc: { en: 'Owned audio file path in library (alternative to multipart file upload)', id: 'Path audio di library user (alternatif dari upload file multipart)' } },
          { name: 'mode', type: 'string', required: false, example: 'all', desc: { en: 'Render mode: long (16:9), short (9:16), all (both 16:9 & 9:16), preview', id: 'Mode render: long (16:9), short (9:16), all (keduanya), preview' } },
          { name: 'channel_id', type: 'integer', required: false, example: 1, desc: { en: 'Target YouTube channel ID for auto upload', id: 'ID channel YouTube tujuan' } },
          { name: 'background_path', type: 'string', required: false, example: 'backgrounds/user_1/sunset.png', desc: { en: 'Custom background image path from library or AI generator', id: 'Path background gambar dari library atau AI generator' } },
          { name: 'privacy', type: 'string', required: false, example: 'public', desc: { en: 'YouTube privacy: public, unlisted, private', id: 'Privasi upload: public, unlisted, private' } },
          { name: 'offset', type: 'number', required: false, example: 0, desc: { en: 'Lyric sync timing offset in seconds (-1.0 to 1.0)', id: 'Offset sinkronisasi waktu lirik dalam detik (-1.0 s/d 1.0)' } },
          { name: 'scheduled_timestamp', type: 'integer', required: false, example: 1737086400, desc: { en: 'Unix timestamp for scheduled publishing (optional)', id: 'Timestamp Unix publikasi terjadwal (opsional)' } }
        ],
        response: {
          status: 202,
          body: `{\n  "success": true,\n  "jobId": "e1a90c42-7fa3-4cb5-8d26-728b9c48831a",\n  "status": "queued"\n}`
        }
      },
      {
        id: 'studio-lyrics-search', group: 'studio', method: 'POST', path: '/api/studio/lyrics/search',
        title: { en: 'Search Synchronized Lyrics', id: 'Cari Lirik Tersinkronisasi' },
        desc: { en: 'Search LRCLIB for timestamped lyrics lines matching track title and artist.', id: 'Cari lirik lagu ber-timestamp di LRCLIB berdasarkan judul dan artis.' },
        body: [
          { name: 'query', type: 'string', required: true, example: 'Attention', desc: { en: 'Song title or search query', id: 'Judul lagu atau kata kunci' } },
          { name: 'artist', type: 'string', required: false, example: 'Charlie Puth', desc: { en: 'Artist name (optional)', id: 'Nama artis (opsional)' } }
        ],
        response: {
          status: 200,
          body: `{\n  "trackName": "Attention",\n  "artistName": "Charlie Puth",\n  "duration": 211,\n  "syncedLyrics": "[00:00.00] You've been runnin' round...\\n[00:05.12] Throwin' that dirt on my name...",\n  "lines": [\n    { "time": 0.0, "text": "You've been runnin' round..." },\n    { "time": 5.12, "text": "Throwin' that dirt on my name..." }\n  ]\n}`
        }
      },
      {
        id: 'studio-lyrics-jobs', group: 'studio', method: 'GET', path: '/api/studio/lyrics/jobs',
        title: { en: 'List Render Jobs', id: 'Daftar Render Job' },
        desc: { en: 'List recent render jobs and their real-time progress, status, and generated video paths.', id: 'Ambil daftar antrean render, status progres real-time, dan path file video output.' },
        response: {
          status: 200,
          body: `[\n  {\n    "id": "e1a90c42-7fa3-4cb5-8d26-728b9c48831a",\n    "query": "Charlie Puth - Attention",\n    "mode": "all",\n    "status": "completed",\n    "progress": 100,\n    "stage": "done",\n    "outputFiles": [\n      "/data/rendered/user_1/attention_16x9.mp4",\n      "/data/rendered/user_1/attention_9x16.mp4"\n    ],\n    "created_at": 1737000000\n  }\n]`
        }
      },
      {
        id: 'studio-lyrics-job-detail', group: 'studio', method: 'GET', path: '/api/studio/lyrics/jobs/{id}',
        title: { en: 'Get Render Job Details', id: 'Detail Render Job' },
        desc: { en: 'Fetch detailed state, logs, and output video URLs for a specific render job.', id: 'Ambil status detail, log, dan URL video hasil render untuk job tertentu.' },
        params: [
          { name: 'id', type: 'string', required: true, in: 'path', desc: { en: 'Render job UUID', id: 'UUID Job Render' } }
        ],
        response: {
          status: 200,
          body: `{\n  "id": "e1a90c42-7fa3-4cb5-8d26-728b9c48831a",\n  "status": "completed",\n  "progress": 100,\n  "query": "Charlie Puth - Attention",\n  "mode": "all",\n  "outputFiles": [\n    "/data/rendered/user_1/attention_16x9.mp4",\n    "/data/rendered/user_1/attention_9x16.mp4"\n  ]\n}`
        }
      },
      {
        id: 'studio-lyrics-job-cancel', group: 'studio', method: 'POST', path: '/api/studio/lyrics/jobs/{id}/cancel',
        title: { en: 'Cancel Render Job', id: 'Batalkan Render Job' },
        desc: { en: 'Cancel an active rendering process and reclaim system resources.', id: 'Batalkan proses render yang sedang berjalan dan bebaskan resource sistem.' },
        params: [
          { name: 'id', type: 'string', required: true, in: 'path', desc: { en: 'Render job UUID', id: 'UUID Job Render' } }
        ],
        response: { status: 200, body: `{\n  "success": true\n}` }
      },
      {
        id: 'studio-bg-generate', group: 'studio', method: 'POST', path: '/api/studio/backgrounds/generate',
        title: { en: 'AI Generate Visual Background', id: 'Generate Background Visual AI' },
        desc: { en: 'Generate a high-resolution thematic visual background image using Gemini AI Brush.', id: 'Hasilkan gambar background visual tematik resolusi tinggi memakai AI Gemini Brush.' },
        body: [
          { name: 'prompt', type: 'string', required: true, example: 'cinematic neon city night with rain reflections, moody anime aesthetic, 4k ultra detailed', desc: { en: 'Visual description prompt for the background', id: 'Prompt deskripsi visual gambar latar' } },
          { name: 'aspectRatio', type: 'string', required: false, example: '16:9', desc: { en: 'Aspect ratio: 16:9 (Landscape) or 9:16 (Vertical Portrait)', id: 'Rasio aspek: 16:9 (Landscape) atau 9:16 (Vertikal)' } }
        ],
        response: {
          status: 200,
          body: `{\n  "success": true,\n  "path": "backgrounds/user_1/neon_city_91823.png",\n  "url": "/data/backgrounds/user_1/neon_city_91823.png"\n}`
        }
      },
      {
        id: 'studio-audio-library', group: 'studio', method: 'GET', path: '/api/studio/audio-library',
        title: { en: 'List Audio Library', id: 'Daftar Library Audio' },
        desc: { en: 'List user audio tracks available for instant video rendering.', id: 'Daftar file lagu audio user yang siap dirender menjadi video musik.' },
        response: {
          status: 200,
          body: `[\n  {\n    "name": "attention.mp3",\n    "path": "audio/user_1/attention.mp3",\n    "url": "/data/audio/user_1/attention.mp3"\n  }\n]`
        }
      },
      {
        id: 'studio-bg-list', group: 'studio', method: 'GET', path: '/api/studio/backgrounds',
        title: { en: 'List Background Images', id: 'Daftar Gambar Background' },
        desc: { en: 'List user generated or uploaded background canvas images.', id: 'Daftar gambar background hasil generate AI atau upload di library user.' },
        response: {
          status: 200,
          body: `[\n  {\n    "name": "cyberpunk_city.png",\n    "path": "backgrounds/user_1/cyberpunk_city.png",\n    "url": "/data/backgrounds/user_1/cyberpunk_city.png"\n  }\n]`
        }
      },

      // ===== Shorts (TikTok to YouTube Shorts) =====
      {
        id: 'shorts-create', group: 'shorts', method: 'POST', path: '/api/shorts/create',
        title: { en: 'Convert TikTok to Shorts', id: 'Konversi TikTok ke Shorts' },
        desc: { en: 'Download a TikTok video by URL, strip watermarks, add AI hook voiceover & subtitles, and queue for YouTube Shorts publishing.', id: 'Download video TikTok tanpa watermark, tambahkan hook voiceover AI, subtitle, dan masukkan ke antrean YouTube Shorts.' },
        body: [
          { name: 'url', type: 'string', required: true, example: 'https://www.tiktok.com/@creator/video/1234567890', desc: { en: 'TikTok video URL', id: 'URL video TikTok' } },
          { name: 'channel_id', type: 'integer', required: true, example: 1, desc: { en: 'Target YouTube channel ID', id: 'ID channel YouTube tujuan' } },
          { name: 'privacy', type: 'string', required: false, example: 'public', desc: { en: 'Privacy: public, unlisted, private (default: public)', id: 'Privasi: public, unlisted, private (default: public)' } },
          { name: 'custom_comment_text', type: 'string', required: false, example: 'Cek video lainnya disini!\nhttps://example.com/s/exe', desc: { en: 'First comment posted automatically after upload (per-video, max 500 chars)', id: 'Teks komentar pertama otomatis setelah upload (khusus video ini, maks 500 karakter)' } },
          { name: 'auto_comment_enabled', type: 'boolean', required: false, example: true, desc: { en: 'Enable/disable auto-comment for this video', id: 'Aktifkan komentar otomatis khusus untuk video ini' } },
          { name: 'comment_preset_index', type: 'string', required: false, example: '0', desc: { en: 'Saved comment preset index or "none" / "custom"', id: 'Indeks preset komentar akun atau "none" / "custom"' } },
          { name: 'scheduled_at', type: 'integer', required: false, example: 1794351600, desc: { en: 'Publication Unix timestamp in seconds (optional)', id: 'Unix timestamp jadwal tayang dalam detik (opsional)' } },
          { name: 'metadata_title', type: 'string', required: false, example: 'Momen Epik Mobile Legends #Shorts', desc: { en: 'Custom video title (optional)', id: 'Judul kustom video (opsional)' } },
          { name: 'metadata_tags', type: 'string', required: false, example: 'MLBB, Gaming, Shorts', desc: { en: 'Comma-separated tags (optional)', id: 'Tagar video dipisah koma (opsional)' } },
          { name: 'footer_preset_index', type: 'string', required: false, example: '0', desc: { en: 'Description footer preset index or "none"', id: 'Indeks preset footer deskripsi atau "none"' } },
          { name: 'hook_mode', type: 'string', required: false, example: 'none', desc: { en: 'Hook overlay: none, auto, manual (default: none)', id: 'Overlay hook: none, auto, manual (default: none)' } },
          { name: 'hook_text', type: 'string', required: false, example: 'Kamu nggak akan percaya ini!', desc: { en: 'Custom hook text (if hook_mode=manual)', id: 'Teks hook kustom (jika hook_mode=manual)' } },
          { name: 'language', type: 'string', required: false, example: 'id', desc: { en: 'TTS language: id, en (default: id)', id: 'Bahasa TTS: id, en (default: id)' } }
        ],
        response: {
          status: 200,
          body: `{\n  "success": true,\n  "message": "Proses konversi Shorts telah dimulai di latar belakang.",\n  "taskId": 44,\n  "title": "Mengimpor TikTok Shorts..."\n}`
        }
      },

      // ===== Video Optimizer =====
      {
        id: 'optimizer-inspect', group: 'optimizer', method: 'POST', path: '/api/optimizer/inspect',
        title: { en: 'Inspect Video Container', id: 'Inspeksi Kontainer Video' },
        desc: { en: 'Deeply inspect video container, codecs, color matrix (BT.709), and faststart moov atom placement.', id: 'Inspeksi mendalam kontainer video, codec, matriks warna BT.709, dan posisi moov atom faststart.' },
        body: [
          { name: 'filePath', type: 'string', required: true, example: 'videos/user_1/raw_clip.mp4', desc: { en: 'Relative path of video in assets', id: 'Path relatif file video di aset' } }
        ],
        response: {
          status: 200,
          body: `{\n  "container": "mp4",\n  "videoCodec": "h264",\n  "colorSpace": "bt709",\n  "hasMoovAtFront": true,\n  "duration": 45.2,\n  "bitrate": 4500000\n}`
        }
      },
      {
        id: 'optimizer-process', group: 'optimizer', method: 'POST', path: '/api/optimizer/process',
        title: { en: 'Execute Video Optimization', id: 'Eksekusi Optimasi Video' },
        desc: { en: 'Process video for YouTube compliance: normalize GOP, fix BT.709 color matrix, relocate moov atom to start, and apply platform bypass encoding.', id: 'Proses video agar sesuai standar YouTube: normalisasi GOP, koreksi warna BT.709, faststart moov atom, dan encoding platform bypass.' },
        body: [
          { name: 'filePath', type: 'string', required: true, example: 'videos/user_1/raw_clip.mp4', desc: { en: 'Relative path of input video', id: 'Path file video input' } },
          { name: 'preset', type: 'string', required: false, example: 'youtube_bypass', desc: { en: 'Optimization preset: youtube_bypass, faststart_only, color_fix', id: 'Preset optimasi: youtube_bypass, faststart_only, color_fix' } }
        ],
        response: {
          status: 200,
          body: `{\n  "success": true,\n  "jobId": "opt_job_81723",\n  "status": "processing"\n}`
        }
      },
      {
        id: 'optimizer-status', group: 'optimizer', method: 'GET', path: '/api/optimizer/status/{jobId}',
        title: { en: 'Poll Optimizer Status', id: 'Status Job Optimizer' },
        desc: { en: 'Poll progress and metrics for an active optimization job.', id: 'Pantau progres persentase dan metrik pekerjaan optimasi video.' },
        params: [
          { name: 'jobId', type: 'string', required: true, in: 'path', desc: { en: 'Job ID from /process', id: 'ID Job dari /process' } }
        ],
        response: {
          status: 200,
          body: `{\n  "jobId": "opt_job_81723",\n  "status": "completed",\n  "progress": 100,\n  "outputPath": "/data/rendered/user_1/optimized.mp4"\n}`
        }
      },

      // ===== Templates =====
      {
        id: 'templates-list', group: 'templates', method: 'GET', path: '/api/templates',
        title: { en: 'List Templates', id: 'Daftar Template' },
        desc: { en: 'Retrieve all metadata templates owned by the user.', id: 'Ambil semua template metadata milik user.' },
        response: {
          status: 200,
          body: `[\n  {\n    "id": 1,\n    "name": "Gaming Default",\n    "title": "{n} Epic Gaming Moments #{n}",\n    "description": "Best gaming clips compilation!",\n    "tags": "gaming,shorts,clips",\n    "category_id": "22",\n    "created_at": 1737000000\n  }\n]`
        }
      },
      {
        id: 'templates-create', group: 'templates', method: 'POST', path: '/api/templates',
        title: { en: 'Create Template', id: 'Buat Template' },
        desc: { en: 'Create a new reusable metadata template.', id: 'Buat template metadata baru yang dapat dipakai ulang.' },
        body: [
          { name: 'name', type: 'string', required: true, example: 'Epic Gaming', desc: { en: 'Template name (unique)', id: 'Nama template (unik)' } },
          { name: 'title', type: 'string', required: false, example: 'Highlights #{n}', desc: { en: 'Title pattern, supports {n} placeholder for numbering', id: 'Pola judul, mendukung placeholder {n} untuk penomoran' } },
          { name: 'description', type: 'string', required: false, example: 'Best moments ever!', desc: { en: 'Default video description', id: 'Deskripsi video default' } },
          { name: 'tags', type: 'string', required: false, example: 'gaming,highlights', desc: { en: 'Comma-separated tags', id: 'Tag dipisah koma' } },
          { name: 'category_id', type: 'string', required: false, example: '20', desc: { en: 'YouTube category ID (default: 22 = People & Blogs, 20 = Gaming)', id: 'ID kategori YouTube (default: 22 = People & Blogs, 20 = Gaming)' } }
        ],
        response: {
          status: 200,
          body: `{\n  "success": true,\n  "id": 2\n}`
        }
      },
      {
        id: 'templates-update', group: 'templates', method: 'PUT', path: '/api/templates/{id}',
        title: { en: 'Update Template', id: 'Perbarui Template' },
        desc: { en: 'Update an existing template by ID.', id: 'Perbarui template yang ada berdasarkan ID.' },
        params: [
          { name: 'id', type: 'integer', required: true, in: 'path', desc: { en: 'Template ID', id: 'ID Template' } }
        ],
        body: [
          { name: 'name', type: 'string', required: true, example: 'Updated Gaming', desc: { en: 'Template name', id: 'Nama template' } },
          { name: 'title', type: 'string', required: false, example: 'Awesome #{n}', desc: { en: 'Title pattern', id: 'Pola judul' } },
          { name: 'description', type: 'string', required: false, example: 'Updated description', desc: { en: 'Description', id: 'Deskripsi' } },
          { name: 'tags', type: 'string', required: false, example: 'gaming,viral', desc: { en: 'Tags', id: 'Tag' } }
        ],
        response: {
          status: 200,
          body: `{\n  "success": true\n}`
        }
      },
      {
        id: 'templates-delete', group: 'templates', method: 'DELETE', path: '/api/templates/{id}',
        title: { en: 'Delete Template', id: 'Hapus Template' },
        desc: { en: 'Permanently delete a template by ID.', id: 'Hapus template secara permanen berdasarkan ID.' },
        params: [
          { name: 'id', type: 'integer', required: true, in: 'path', desc: { en: 'Template ID', id: 'ID Template' } }
        ],
        response: {
          status: 200,
          body: `{\n  "success": true\n}`
        }
      },

      // ===== Metadata =====
      {
        id: 'metadata-apply-task', group: 'metadata', method: 'POST', path: '/api/metadata/template/{taskId}',
        title: { en: 'Apply Template to Task', id: 'Terapkan Template ke Tugas' },
        desc: { en: 'Apply a metadata template to a single task with auto-numbering.', id: 'Terapkan template metadata ke satu tugas dengan penomoran otomatis.' },
        params: [
          { name: 'taskId', type: 'integer', required: true, in: 'path', desc: { en: 'Task ID', id: 'ID Tugas' } }
        ],
        body: [
          { name: 'templateId', type: 'integer', required: true, example: 1, desc: { en: 'Template ID to apply', id: 'ID Template yang diterapkan' } },
          { name: 'nomorStart', type: 'integer', required: false, example: 1, desc: { en: 'Starting number for {n} placeholder (default: 1)', id: 'Nomor awal untuk placeholder {n} (default: 1)' } }
        ],
        response: {
          status: 200,
          body: `{\n  "title": "My Awesome Short #1",\n  "description": "Video description",\n  "tags": "shorts,viral"\n}`
        }
      },
      {
        id: 'metadata-apply-batch', group: 'metadata', method: 'POST', path: '/api/metadata/template/batch/{batchId}',
        title: { en: 'Apply Template to Batch', id: 'Terapkan Template ke Batch' },
        desc: { en: 'Apply a metadata template to all tasks within a batch (bulk operation).', id: 'Terapkan template metadata ke seluruh tugas dalam satu batch (operasi massal).' },
        params: [
          { name: 'batchId', type: 'string', required: true, in: 'path', desc: { en: 'Batch ID', id: 'ID Batch' } }
        ],
        body: [
          { name: 'templateId', type: 'integer', required: true, example: 1, desc: { en: 'Template ID to apply', id: 'ID Template yang diterapkan' } },
          { name: 'nomorStart', type: 'integer', required: false, example: 1, desc: { en: 'Starting number (default: 1)', id: 'Nomor awal (default: 1)' } }
        ],
        response: {
          status: 200,
          body: `{\n  "success": true,\n  "applied": 12,\n  "results": [{ "taskId": 43, "title": "Short #1", "description": "...", "tags": "shorts" }]\n}`
        }
      },
      {
        id: 'metadata-generate', group: 'metadata', method: 'POST', path: '/api/metadata/generate-template',
        title: { en: 'AI Generate Template', id: 'Generate Template AI' },
        desc: { en: 'Auto-generate a metadata template using Gemini AI based on a niche/topic.', id: 'Buat template metadata otomatis memakai Gemini AI berdasarkan niche/topik.' },
        body: [
          { name: 'niche', type: 'string', required: true, example: 'Gaming Highlights', desc: { en: 'Niche/topic, e.g. "Gaming", "Cooking", "Tech Reviews"', id: 'Niche/topik, mis. "Gaming", "Masak", "Review Teknologi"' } }
        ],
        response: {
          status: 200,
          body: `{\n  "success": true,\n  "name": "AI Gaming Template",\n  "title": "Top {n} Gaming Moments #{n}",\n  "description": "Epic gaming clips you don't want to miss!",\n  "tags": "gaming,shorts,viral,gaminghighlights"\n}`
        }
      },

      // ===== Smart Scheduling =====
      {
        id: 'schedule-preview', group: 'schedule', method: 'POST', path: '/api/schedule/preview',
        title: { en: 'Preview Batch Schedule', id: 'Pratinjau Jadwal Batch' },
        desc: { en: 'Calculate and preview scheduled publishing timestamps for tasks in a batch.', id: 'Kalkulasi dan pratinjau tanggal/jam publikasi untuk seluruh tugas dalam batch.' },
        body: [
          { name: 'batch_id', type: 'string', required: true, example: 'batch_20261019_01', desc: { en: 'Target batch ID', id: 'ID Batch target' } },
          { name: 'startDate', type: 'string', required: true, example: '2026-10-20', desc: { en: 'Start date (YYYY-MM-DD)', id: 'Tanggal mulai (YYYY-MM-DD)' } },
          { name: 'uploadTime', type: 'string', required: true, example: '18:00', desc: { en: 'Daily upload time (HH:mm)', id: 'Jam upload harian (HH:mm)' } },
          { name: 'intervalType', type: 'string', required: true, example: 'days', desc: { en: 'Interval type: days or hours', id: 'Tipe interval: days atau hours' } },
          { name: 'intervalValue', type: 'integer', required: true, example: 1, desc: { en: 'Interval step value', id: 'Nilai interval' } },
          { name: 'skipWeekend', type: 'boolean', required: false, example: false, desc: { en: 'Skip Saturday and Sunday', id: 'Lewati hari Sabtu dan Minggu' } }
        ],
        response: {
          status: 200,
          body: `{\n  "schedule": [\n    { "taskId": 42, "scheduledAt": "2026-10-20 18:00:00", "timestamp": 1737392400 },\n    { "taskId": 43, "scheduledAt": "2026-10-21 18:00:00", "timestamp": 1737478800 }\n  ]\n}`
        }
      },
      {
        id: 'schedule-apply', group: 'schedule', method: 'POST', path: '/api/schedule/apply',
        title: { en: 'Apply Batch Schedule', id: 'Terapkan Jadwal Batch' },
        desc: { en: 'Save calculated schedule timestamps into tasks and activate automated publishing.', id: 'Simpan jadwal publikasi ke database tugas dan aktifkan penerbitan otomatis.' },
        body: [
          { name: 'batch_id', type: 'string', required: true, example: 'batch_20261019_01', desc: { en: 'Target batch ID', id: 'ID Batch target' } },
          { name: 'startDate', type: 'string', required: true, example: '2026-10-20', desc: { en: 'Start date (YYYY-MM-DD)', id: 'Tanggal mulai (YYYY-MM-DD)' } },
          { name: 'uploadTime', type: 'string', required: true, example: '18:00', desc: { en: 'Daily upload time (HH:mm)', id: 'Jam upload harian (HH:mm)' } },
          { name: 'intervalType', type: 'string', required: true, example: 'days', desc: { en: 'Interval type: days or hours', id: 'Tipe interval: days atau hours' } },
          { name: 'intervalValue', type: 'integer', required: true, example: 1, desc: { en: 'Interval step value', id: 'Nilai interval' } }
        ],
        response: {
          status: 200,
          body: `{\n  "success": true,\n  "applied": 12,\n  "message": "Jadwal berhasil diterapkan ke 12 tugas."\n}`
        }
      },
      {
        id: 'schedule-manual', group: 'schedule', method: 'POST', path: '/api/schedule/manual/{taskId}',
        title: { en: 'Set Manual Schedule', id: 'Atur Jadwal Manual Tugas' },
        desc: { en: 'Assign a specific future Unix timestamp for single video upload scheduling.', id: 'Tetapkan timestamp Unix masa depan spesifik untuk jadwal publikasi tugas tunggal.' },
        params: [
          { name: 'taskId', type: 'integer', required: true, in: 'path', desc: { en: 'Task ID', id: 'ID Tugas' } }
        ],
        body: [
          { name: 'scheduledAt', type: 'integer', required: true, example: 1737400000, desc: { en: 'Future Unix timestamp in seconds', id: 'Timestamp Unix detik di masa depan' } }
        ],
        response: { status: 200, body: `{\n  "success": true\n}` }
      },

      // ===== Channels =====
      {
        id: 'channels-list', group: 'channels', method: 'GET', path: '/api/channels',
        title: { en: 'List Channels', id: 'Daftar Channel' },
        desc: { en: 'Retrieve all connected YouTube channels for the authenticated user.', id: 'Ambil semua channel YouTube yang terhubung untuk user terautentikasi.' },
        response: {
          status: 200,
          body: `[\n  {\n    "id": 1,\n    "channel_id": "UC_x5XG1OV2P6uZZ5FSM9Ftw",\n    "title": "My YouTube Channel",\n    "thumbnail": "https://yt3.ggpht.com/..."\n  }\n]`
        }
      },
      {
        id: 'channels-videos', group: 'channels', method: 'GET', path: '/api/channels/{id}/youtube/videos',
        title: { en: 'List Channel Uploads', id: 'Daftar Video Channel' },
        desc: { en: 'Fetch live uploaded videos and statistics from the connected YouTube channel.', id: 'Ambil daftar video yang telah tayang di channel YouTube beserta statistiknya.' },
        params: [
          { name: 'id', type: 'integer', required: true, in: 'path', desc: { en: 'Channel ID', id: 'ID Channel' } },
          { name: 'pageToken', type: 'string', required: false, desc: { en: 'Pagination token', id: 'Token pagination halaman' } }
        ],
        response: {
          status: 200,
          body: `{\n  "videos": [\n    {\n      "id": "dQw4w9WgXcQ",\n      "title": "My Track #1",\n      "publishedAt": "2026-10-18T10:00:00Z",\n      "views": 15400,\n      "likes": 820\n    }\n  ],\n  "nextPageToken": "CDIQAA"\n}`
        }
      },
      {
        id: 'channels-comments', group: 'channels', method: 'GET', path: '/api/channels/{id}/youtube/comments',
        title: { en: 'List Video Comments', id: 'Daftar Komentar YouTube' },
        desc: { en: 'Fetch recent comments for videos on the channel for automated or manual engagement.', id: 'Ambil komentar terbaru di video channel untuk analitik atau AI comment reply.' },
        params: [
          { name: 'id', type: 'integer', required: true, in: 'path', desc: { en: 'Channel ID', id: 'ID Channel' } },
          { name: 'videoId', type: 'string', required: false, desc: { en: 'Filter by specific YouTube video ID', id: 'Filter berdasarkan ID video YouTube' } }
        ],
        response: {
          status: 200,
          body: `{\n  "comments": [\n    {\n      "id": "Ugz123abc",\n      "author": "User Fan",\n      "text": "Lagu ini keren banget!",\n      "likeCount": 12,\n      "publishedAt": "2026-10-18T11:00:00Z"\n    }\n  ]\n}`
        }
      },

      // ===== Webhooks =====
      {
        id: 'webhooks-list', group: 'webhooks', method: 'GET', path: '/api/webhooks',
        title: { en: 'List Webhooks', id: 'Daftar Webhook' },
        desc: { en: 'Retrieve all registered outgoing webhook endpoints for automated event callbacks (n8n, Make, Slack).', id: 'Ambil semua pendaftaran webhook keluar untuk event callback otomatis (n8n, Make, Telegram).' },
        response: {
          status: 200,
          body: `[\n  {\n    "id": 1,\n    "name": "n8n Automation",\n    "url": "https://n8n.example.com/webhook/flowra",\n    "events": "task.completed,task.failed,shorts.completed",\n    "is_active": 1,\n    "created_at": 1737000000\n  }\n]`
        }
      },
      {
        id: 'webhooks-create', group: 'webhooks', method: 'POST', path: '/api/webhooks',
        title: { en: 'Register Webhook', id: 'Daftarkan Webhook Baru' },
        desc: { en: 'Subscribe an HTTP endpoint to Flowra system events.', id: 'Daftarkan endpoint HTTP untuk menerima notifikasi event Flowra secara real-time.' },
        body: [
          { name: 'name', type: 'string', required: true, example: 'n8n Dispatcher', desc: { en: 'Webhook descriptive name', id: 'Nama deskriptif webhook' } },
          { name: 'url', type: 'string', required: true, example: 'https://n8n.example.com/webhook/flowra', desc: { en: 'HTTPS callback URL', id: 'URL HTTPS tujuan callback' } },
          { name: 'events', type: 'array', required: true, example: ['task.completed', 'task.failed', 'shorts.completed'], desc: { en: 'Array of event triggers (task.completed, task.failed, task.started, shorts.completed, shorts.failed, quota.warning)', id: 'Array event pemicu' } },
          { name: 'secret', type: 'string', required: false, example: 'whsec_secret_key', desc: { en: 'HMAC SHA256 secret for signature header verification', id: 'Secret HMAC SHA256 untuk verifikasi signature' } }
        ],
        response: {
          status: 200,
          body: `{\n  "success": true,\n  "id": 2,\n  "url": "https://n8n.example.com/webhook/flowra"\n}`
        }
      },
      {
        id: 'webhooks-delete', group: 'webhooks', method: 'DELETE', path: '/api/webhooks/{id}',
        title: { en: 'Delete Webhook', id: 'Hapus Webhook' },
        desc: { en: 'Permanently remove a webhook subscription.', id: 'Hapus pendaftaran webhook secara permanen.' },
        params: [
          { name: 'id', type: 'integer', required: true, in: 'path', desc: { en: 'Webhook ID', id: 'ID Webhook' } }
        ],
        response: { status: 200, body: `{\n  "success": true\n}` }
      },
      {
        id: 'webhooks-test', group: 'webhooks', method: 'POST', path: '/api/webhooks/{id}/test',
        title: { en: 'Test Webhook Ping', id: 'Uji Coba Pengiriman Webhook' },
        desc: { en: 'Send an immediate test ping payload to verify webhook receiver connectivity.', id: 'Kirim payload uji coba untuk memverifikasi koneksi receiver webhook.' },
        params: [
          { name: 'id', type: 'integer', required: true, in: 'path', desc: { en: 'Webhook ID', id: 'ID Webhook' } }
        ],
        response: {
          status: 200,
          body: `{\n  "success": true,\n  "statusCode": 200,\n  "message": "Webhook test delivered successfully"\n}`
        }
      },

      // ===== Billing & Limits =====
      {
        id: 'billing-me', group: 'billing', method: 'GET', path: '/api/billing/me',
        title: { en: 'Get Plan & Quota Usage', id: 'Cek Paket & Pemakaian Kuota' },
        desc: { en: 'Get current subscription plan (Free, Starter, Pro, Agency), active cycle, and real-time usage meters for all features.', id: 'Ambil status paket langganan saat ini, siklus aktif, dan meteran sisa kuota fitur secara real-time.' },
        response: {
          status: 200,
          body: `{\n  "plan": "pro",\n  "features": {\n    "daily_uploads": { "used": 5, "limit": 30 },\n    "lyrics_videos": { "used": 2, "limit": 20 },\n    "ai_generations": { "used": 8, "limit": 50 },\n    "tiktok_imports": { "used": 3, "limit": 30 },\n    "api_keys": { "used": 1, "limit": 3 }\n  },\n  "plan_expires_at": null\n}`
        }
      },
      {
        id: 'billing-check', group: 'billing', method: 'GET', path: '/api/billing/check/{feature}',
        title: { en: 'Check Feature Entitlement', id: 'Cek Ketersediaan Kuota Fitur' },
        desc: { en: 'Pre-check whether a metered action is allowed under your plan before firing an expensive render or AI generation.', id: 'Cek ketersediaan kuota sebelum memicu proses render berat atau AI generation.' },
        params: [
          { name: 'feature', type: 'string', required: true, in: 'path', desc: { en: 'Feature name: uploads, ai_generates, tiktok_imports, lyrics_videos', id: 'Nama fitur: uploads, ai_generates, tiktok_imports, lyrics_videos' } }
        ],
        response: {
          status: 200,
          body: `{\n  "allowed": true,\n  "feature": "lyrics_videos",\n  "current": 2,\n  "limit": 20\n}`
        }
      },

      // ===== API Keys =====
      {
        id: 'apikeys-list', group: 'apikeys', method: 'GET', path: '/api/apikeys',
        title: { en: 'List API Keys', id: 'Daftar API Keys' },
        desc: { en: 'Retrieve all minted API keys with scopes and last used timestamps.', id: 'Ambil daftar API key aktif beserta scope dan riwayat penggunaan.' },
        response: {
          status: 200,
          body: `[\n  {\n    "id": 1,\n    "name": "n8n Automation",\n    "key_prefix": "sk_live_a1b2c3d4",\n    "scopes": "all",\n    "last_used": 1737080000,\n    "is_active": 1,\n    "created_at": 1737000000\n  }\n]`
        }
      },
      {
        id: 'apikeys-create', group: 'apikeys', method: 'POST', path: '/api/apikeys',
        title: { en: 'Generate API Key', id: 'Buat API Key Baru' },
        desc: { en: 'Generate a new API key with granular scopes (tasks, lyrics, shorts, assets, billing). Note: the raw secret key is returned only once.', id: 'Buat API key baru dengan batasan scope tertentu. Catatan: secret key mentah hanya ditampilkan sekali saat dibuat.' },
        body: [
          { name: 'name', type: 'string', required: true, example: 'Telegram Bot Assistant', desc: { en: 'Descriptive name for the key', id: 'Nama deskriptif untuk key' } },
          { name: 'scopes', type: 'string', required: false, example: 'all', desc: { en: 'Comma-separated scopes or "all" (e.g. tasks:read, tasks:write, lyrics:write)', id: 'Scope dipisah koma atau "all" (mis. tasks:read, tasks:write, lyrics:write)' } }
        ],
        response: {
          status: 200,
          body: `{\n  "id": 2,\n  "name": "Telegram Bot Assistant",\n  "key": "flw_example_key_redacted",\n  "scopes": "all"\n}`
        }
      },
      {
        id: 'apikeys-revoke', group: 'apikeys', method: 'DELETE', path: '/api/apikeys/{id}',
        title: { en: 'Revoke API Key', id: 'Cabut / Hapus API Key' },
        desc: { en: 'Permanently revoke an API key. Requests using this key will immediately be rejected.', id: 'Cabut akses API key secara permanen. Request yang memakai key ini akan langsung ditolak.' },
        params: [
          { name: 'id', type: 'integer', required: true, in: 'path', desc: { en: 'API Key ID', id: 'ID API Key' } }
        ],
        response: { status: 200, body: `{\n  "success": true\n}` }
      },

      // ===== Assets =====
      {
        id: 'assets-audio', group: 'assets', method: 'GET', path: '/api/assets/audio',
        title: { en: 'List Audio Assets', id: 'Daftar Aset Audio' },
        desc: { en: 'List background music / audio files available for rendering.', id: 'Daftar musik latar / file audio yang tersedia untuk rendering.' },
        response: {
          status: 200,
          body: `[\n  { "name": "upbeat-pop.mp3", "size": 2148576, "rel": "audio/user_4/upbeat-pop.mp3" },\n  { "name": "lofi-chill.mp3", "size": 3145728, "rel": "audio/user_4/lofi-chill.mp3" }\n]`
        }
      },
      {
        id: 'assets-bulk-delete', group: 'assets', method: 'POST', path: '/api/assets/{type}/bulk-delete',
        title: { en: 'Bulk Delete Assets', id: 'Hapus Aset Massal' },
        desc: { en: 'Delete multiple files from your storage (videos, rendered, shorts, audio).', id: 'Hapus beberapa file sekaligus dari penyimpanan akun (videos, rendered, shorts, audio).' },
        params: [
          { name: 'type', type: 'string', required: true, in: 'path', desc: { en: 'Asset type: audio, videos, rendered, shorts', id: 'Tipe aset: audio, videos, rendered, shorts' } }
        ],
        body: [
          { name: 'names', type: 'array', required: true, example: ['old_track.mp3', 'test.mp4'], desc: { en: 'Array of file names to delete', id: 'Array nama file yang akan dihapus' } }
        ],
        response: { status: 200, body: `{\n  "success": true,\n  "deleted": 2\n}` }
      },

      // ===== Misc =====
      {
        id: 'health', group: 'misc', method: 'GET', path: '/api/health',
        title: { en: 'Health Check', id: 'Cek Status Server' },
        desc: { en: 'Check if the API server is online and responsive. No authentication required.', id: 'Cek apakah server API online dan responsif. Tidak perlu otentikasi.' },
        response: {
          status: 200,
          body: `{\n  "ok": true,\n  "time": "2026-01-15T08:30:00.000Z"\n}`
        }
      }
    ];

    // ===== State =====
     let savedApiKey = localStorage.getItem('flowra_docs_apikey') || '';
     let docsScrollSpy = null;

    // ===== Language helpers =====
    function toggleLang() {
      lang = lang === 'en' ? 'id' : 'en';
      localStorage.setItem('flowra_docs_lang', lang);
      document.documentElement.lang = lang;
      renderAll();
    }

    function applyStaticI18n() {
      const T = I18N[lang];
      document.querySelectorAll('[data-en]').forEach(el => {
        const v = lang === 'id' ? el.getAttribute('data-id') : el.getAttribute('data-en');
        if (el.tagName === 'INPUT' && el.hasAttribute('data-ph-en')) {
          el.placeholder = lang === 'id' ? el.getAttribute('data-ph-id') : el.getAttribute('data-ph-en');
        } else if (v) {
          el.textContent = v;
        }
      });
      document.getElementById('langToggle').textContent = lang.toUpperCase();
    }

    // ===== Code generators =====
    function escapeHtml(s) {
      return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    // Simple JSON syntax highlighter
    function highlightJson(code) {
      let h = escapeHtml(code);
      h = h.replace(/("[^"\n]*?")\s*:/g, '<span class="tok-key">$1</span>:');
      h = h.replace(/:\s*("[^"\n]*?")/g, ': <span class="tok-str">$1</span>');
      h = h.replace(/:\s*(true|false|null)/g, ': <span class="tok-bool">$1</span>');
      h = h.replace(/:\s*(-?\d+\.?\d*)/g, ': <span class="tok-num">$1</span>');
      return h;
    }

    function buildCurl(ep) {
      const url = BASE_URL + ep.path.replace(/\{(\w+)\}/g, '{$1}');
      const hasBody = ['POST', 'PUT', 'PATCH'].includes(ep.method);
      const needsAuth = ep.id !== 'health';
      const exampleBody = buildExampleBody(ep);
      let lines = [`curl -X ${ep.method} "${url}"`];
      const headers = [];
      if (needsAuth) headers.push(`  -H "X-API-Key: ${savedApiKey || 'sk_live_xxxxxxxxxxxx'}"`);
      if (hasBody) {
        headers.push('  -H "Content-Type: application/json"');
        lines = lines.concat(headers);
        lines.push(`  -d '${exampleBody}'`);
      } else {
        lines = lines.concat(headers);
      }
      return lines.join(' \\\n');
    }

    function buildJs(ep) {
      const url = BASE_URL + ep.path;
      const hasBody = ['POST', 'PUT', 'PATCH'].includes(ep.method);
      const needsAuth = ep.id !== 'health';
      const exampleBody = buildExampleBody(ep);
      let code = '';
      if (hasBody) {
        code = `const res = await fetch("${url}", {
  method: "${ep.method}",${needsAuth ? `
  headers: {
    "X-API-Key": "${savedApiKey || 'sk_live_xxxxxxxxxxxx'}",
    "Content-Type": "application/json"
  },` : `
  headers: { "Content-Type": "application/json" },`}
  body: JSON.stringify(${exampleBody})
});
const data = await res.json();
console.log(data);`;
      } else {
        code = `const res = await fetch("${url}", {
  method: "${ep.method}",${needsAuth ? `
  headers: { "X-API-Key": "${savedApiKey || 'sk_live_xxxxxxxxxxxx'}" }` : ''}
});
const data = await res.json();
console.log(data);`;
      }
      return code;
    }

    function buildPython(ep) {
      const url = BASE_URL + ep.path;
      const hasBody = ['POST', 'PUT', 'PATCH'].includes(ep.method);
      const needsAuth = ep.id !== 'health';
      const exampleBody = buildExampleBody(ep);
      const headers = [];
      if (needsAuth) headers.push(`"X-API-Key": "${savedApiKey || 'sk_live_xxxxxxxxxxxx'}"`);
      if (hasBody) headers.push('"Content-Type": "application/json"');
      let code = 'import requests\n\n';
      code += `url = "${url}"\n`;
      code += `headers = {\n    ${headers.join(',\n    ')}\n}\n`;
      if (hasBody) {
        code += `payload = ${exampleBody.replace(/"(\w+)":/g, '"$1":').replace(/"/g, '"')}\n\n`;
        // Convert to Python dict style
        let py = exampleBody
          .replace(/"(\w+)":/g, '"$1":')  // keep keys quoted
          .replace(/true/g, 'True').replace(/false/g, 'False').replace(/null/g, 'None');
        code = 'import requests\n\n';
        code += `url = "${url}"\n`;
        code += `headers = {\n    ${headers.join(',\n    ')}\n}\n`;
        code += `payload = ${py}\n\n`;
        code += `response = requests.${ep.method.toLowerCase()}(url, headers=headers, json=payload)\n`;
      } else {
        code += `\nresponse = requests.${ep.method.toLowerCase()}(url, headers=headers)\n`;
      }
      code += 'print(response.json())';
      return code;
    }

    function buildExampleBody(ep) {
      if (!ep.body || !ep.body.length) return '{}';
      const obj = {};
      ep.body.forEach(p => {
        if (p.name.includes('.')) {
          // nested (e.g. metadata.title)
          const [k, sub] = p.name.split('.', 2);
          if (!obj[k]) obj[k] = {};
          obj[k][sub] = sampleValue(p);
        } else {
          obj[p.name] = sampleValue(p);
        }
      });
      return JSON.stringify(obj, null, 2);
    }

    function sampleValue(p) {
      if (p.example !== undefined) return p.example;
      if (p.type === 'integer') return p.name.includes('id') ? 1 : 1;
      if (p.type === 'string') {
        if (p.name === 'url') return 'https://example.com/video.mp4';
        if (p.name === 'name') return 'My Template';
        if (p.name === 'niche') return 'Gaming';
        if (p.name === 'privacy') return 'public';
        if (p.name === 'mode') return 'direct';
        if (p.name === 'language') return 'en';
        if (p.name === 'hook_mode') return 'none';
        if (p.name === 'tags') return 'shorts,viral,gaming';
        return 'string';
      }
      if (p.type === 'boolean') return true;
      return null;
    }

    // ===== Renderers =====
    function renderSidebar() {
      const T = I18N[lang];
      const grouped = {};
      ENDPOINTS.forEach(ep => {
        if (!grouped[ep.group]) grouped[ep.group] = [];
        grouped[ep.group].push(ep);
      });
      const order = ['tasks', 'studio', 'shorts', 'optimizer', 'templates', 'metadata', 'schedule', 'channels', 'webhooks', 'billing', 'apikeys', 'assets', 'misc'];
      const html = order.filter(g => grouped[g]).map(g => {
        const links = grouped[g].map(ep => {
          const pathShort = ep.path.replace('/api/', '/');
          return `<a href="#${ep.id}" class="sb-link" data-ep="${ep.id}">
            <span class="sb-method ${ep.method.toLowerCase()}">${ep.method}</span>
            <span class="sb-path">${pathShort}</span>
          </a>`;
        }).join('');
        return `<div class="sb-group">
          <div class="sb-group-title">${T.groups[g] || g}</div>
          ${links}
        </div>`;
      }).join('');
      document.getElementById('sbNav').innerHTML = html;

      // Smooth scroll & active highlight
      document.querySelectorAll('.sb-link').forEach(a => {
        a.addEventListener('click', (e) => {
          e.preventDefault();
          const id = a.getAttribute('data-ep');
          const el = document.getElementById(id);
          // Close mobile sidebar and unlock body
          const sidebar = document.getElementById('sidebar');
          const backdrop = document.getElementById('sbBackdrop');
          if (sidebar) sidebar.classList.remove('open');
          if (backdrop) backdrop.classList.remove('show');
          document.body.classList.remove('sb-locked');
          if (document.activeElement) document.activeElement.blur();

          if (el) {
            setTimeout(() => {
              const topOffset = window.innerWidth <= 560 ? 68 : 80;
              const targetY = el.getBoundingClientRect().top + window.pageYOffset - topOffset;
              window.scrollTo({ top: Math.max(0, targetY), behavior: 'smooth' });
            }, 60);
          }
        });
      });
    }

    function renderContent() {
      const T = I18N[lang];
      let html = `
        <section class="intro">
          <h1>${T.introTitle}</h1>
          <p>${T.introDesc}</p>
          <div class="intro-meta">
            <span class="meta-chip"><span class="dot"></span>v2.2.6</span>
            <span class="meta-chip">${T.baseUrl}: <code style="font-family:var(--font-mono);color:var(--accent);font-size:11px;">${BASE_URL || '/'}</code></span>
            <span class="meta-chip">${T.auth}: X-API-Key</span>
          </div>
        </section>

        <section class="auth-card">
          <h3>
            <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15.5 7.5 2.3 2.3a1 1 0 0 0 1.4 0l2.1-2.1a1 1 0 0 0 0-1.4L21 4"/><path d="m21 2-9.6 9.6"/><circle cx="7.5" cy="15.5" r="5.5"/></svg>
            ${T.authTitle}
          </h3>
          <p>${T.authDesc}</p>
           <div class="api-key-row">
             <label class="sr-only" for="apiKeyInput">API key</label>
             <input type="text" class="api-key-input" id="apiKeyInput" name="flowra_api_token_preview" placeholder="${T.keyPlaceholder}" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" data-lpignore="true" data-form-type="other" style="-webkit-text-security: disc; text-security: disc;">
             <button class="api-key-save" id="apiKeySave">${T.saveKey}</button>
           </div>
           <div class="api-key-hint" id="apiKeyHint">${T.authHint}</div>
        </section>
      `;

      ENDPOINTS.forEach(ep => {
        html += renderEndpoint(ep);
      });

      // Bounded footer
      html += `
        <footer class="docs-footer">
          <div class="docs-footer-inner">
            <div class="docs-footer-brand">
              <span>Flowra Studio API</span>
              <span class="docs-footer-version">v2.2.6</span>
            </div>
            <p class="docs-footer-desc">${lang === 'id' ? 'Dokumentasi REST API resmi Flowra Studio Creator Platform.' : 'Official REST API documentation for Flowra Studio Creator Platform.'}</p>
            <div class="docs-footer-links">
              <a href="#content" class="docs-footer-link" id="docsBackToTop">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m18 15-6-6-6 6"/></svg>
                <span>${lang === 'id' ? 'Kembali ke atas' : 'Back to top'}</span>
              </a>
              <a href="/app.html" class="docs-footer-link">Dashboard</a>
            </div>
          </div>
        </footer>
      `;

      document.getElementById('content').innerHTML = html;
      const apiKeyInput = document.getElementById('apiKeyInput');
      if (apiKeyInput) apiKeyInput.value = savedApiKey;

      // Bind back to top
      document.getElementById('docsBackToTop')?.addEventListener('click', (e) => {
        e.preventDefault();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });

      // Bind code tab switchers & copy buttons
      bindCodeTabs();
      bindCopyButtons();

      // Bind API key save
      document.getElementById('apiKeySave').addEventListener('click', () => {
        savedApiKey = document.getElementById('apiKeyInput').value.trim();
        localStorage.setItem('flowra_docs_apikey', savedApiKey);
        // Re-render code blocks
        ENDPOINTS.forEach(ep => updateCodeBlocks(ep));
        flashToast(T.tryKeySaved);
      });

      ENDPOINTS.forEach(ep => updateCodeBlocks(ep));
    }

    function renderEndpoint(ep) {
      const T = I18N[lang];
      const pathHtml = ep.path.replace(/\{(\w+)\}/g, '<span class="param">{$1}</span>');
       let html = `<section class="endpoint" id="${ep.id}" aria-labelledby="title-${ep.id}">
         <div class="endpoint-reference">
         <div class="endpoint-head">
          <span class="method-badge ${ep.method.toLowerCase()}">${ep.method}</span>
          <span class="endpoint-path">${pathHtml}</span>
        </div>
         <h2 id="title-${ep.id}">${ep.title[lang]}</h2>
        <p class="desc">${ep.desc[lang]}</p>
      `;

      // Parameters
      const pathParams = (ep.params || []).filter(p => p.in === 'path');
      const queryParams = (ep.params || []).filter(p => !p.in || p.in === 'query');
      const allParams = [...pathParams, ...queryParams];

      html += `<div class="block">
        <div class="block-title">${T.parameters}</div>`;
      if (allParams.length) {
         html += `<div class="table-scroll" tabindex="0" aria-label="${T.parameters}"><table class="params-table">
           <caption class="sr-only">${T.parameters}</caption>
           <thead><tr><th scope="col">${T.name}</th><th scope="col">${T.type}</th><th scope="col">${T.description}</th><th scope="col">${T.required}</th></tr></thead>
           <tbody>`;
        allParams.forEach(p => {
          html += `<tr>
             <th scope="row" class="pname">${p.name}</th>
            <td class="ptype">${p.type}</td>
            <td class="pdesc">${p.desc[lang]}</td>
            <td class="prequired ${p.required ? '' : 'no'}">${p.required ? T.required : T.optional}</td>
          </tr>`;
        });
         html += `</tbody></table></div>`;
      } else {
        html += `<div class="empty-block">${T.noParams}</div>`;
      }
      html += `</div>`;

      // Request body
      if (['POST', 'PUT', 'PATCH'].includes(ep.method)) {
        html += `<div class="block">
          <div class="block-title">${T.requestBody}</div>`;
        if (ep.body && ep.body.length) {
           html += `<div class="table-scroll" tabindex="0" aria-label="${T.requestBody}"><table class="params-table">
             <caption class="sr-only">${T.requestBody}</caption>
             <thead><tr><th scope="col">${T.name}</th><th scope="col">${T.type}</th><th scope="col">${T.description}</th><th scope="col">${T.required}</th></tr></thead>
             <tbody>`;
          ep.body.forEach(p => {
            html += `<tr>
               <th scope="row" class="pname">${p.name}</th>
              <td class="ptype">${p.type}</td>
              <td class="pdesc">${p.desc[lang]}</td>
              <td class="prequired ${p.required ? '' : 'no'}">${p.required ? T.required : T.optional}</td>
            </tr>`;
          });
           html += `</tbody></table></div>`;
        } else {
          html += `<div class="empty-block">${T.noBody}</div>`;
        }
        html += `</div>`;
      }

       html += `</div><aside class="endpoint-examples" aria-label="Examples for ${escapeHtml(ep.title[lang])}">`;
       // Code examples
      html += `<div class="block">
        <div class="block-title">${T.requestBody === 'Request Body' ? 'Code Example' : 'Contoh Kode'}</div>
         <div class="code-tabs" id="tabs-${ep.id}" role="tablist" aria-label="Code language">
           <button type="button" class="code-tab active" role="tab" aria-selected="true" tabindex="0" data-lang="curl">cURL</button>
           <button type="button" class="code-tab" role="tab" aria-selected="false" tabindex="-1" data-lang="js">JavaScript</button>
           <button type="button" class="code-tab" role="tab" aria-selected="false" tabindex="-1" data-lang="py">Python</button>
         </div>
        <div class="code-block">
          <div class="code-toolbar"><button class="code-copy" data-target="code-${ep.id}">${T.copy}</button></div>
           <pre id="code-${ep.id}" role="tabpanel" tabindex="0" data-lang="curl"></pre>
        </div>
      </div>`;

      // Response
      if (ep.response) {
        const okClass = ep.response.status < 400 ? 'ok' : 'err';
        html += `<div class="block">
          <div class="block-title">${T.responseBody}</div>
          <div class="resp-block">
            <div class="resp-head">
              <span class="resp-code ${okClass}">${ep.response.status}</span>
              <span class="resp-desc">${ep.response.desc ? ep.response.desc[lang] : ''}</span>
            </div>
             <pre class="resp-body"><code>${highlightJson(ep.response.body)}</code></pre>
          </div>
        </div>`;
      }

       html += `</aside></section>`;
      return html;
    }

    function updateCodeBlocks(ep) {
      const pre = document.getElementById('code-' + ep.id);
      if (!pre) return;
      const l = pre.getAttribute('data-lang');
      let code = '';
      if (l === 'curl') code = buildCurl(ep);
      else if (l === 'js') code = buildJs(ep);
      else if (l === 'py') code = buildPython(ep);
      pre.innerHTML = escapeHtml(code);
    }

    function bindCodeTabs() {
      document.querySelectorAll('.code-tab').forEach(tab => {
        const activate = () => {
          const tabsContainer = tab.parentElement;
          const epId = tabsContainer.id.replace('tabs-', '');
          // Update active
          tabsContainer.querySelectorAll('.code-tab').forEach(t => {
            t.classList.remove('active');
            t.setAttribute('aria-selected', 'false');
            t.setAttribute('tabindex', '-1');
          });
          tab.classList.add('active');
          tab.setAttribute('aria-selected', 'true');
          tab.setAttribute('tabindex', '0');
          // Update code
          const pre = document.getElementById('code-' + epId);
          const l = tab.getAttribute('data-lang');
          pre.setAttribute('data-lang', l);
          const ep = ENDPOINTS.find(e => e.id === epId);
          if (ep) updateCodeBlocks(ep);
        };
        tab.addEventListener('click', activate);
        tab.addEventListener('keydown', (event) => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
          event.preventDefault();
          const tabs = [...tab.parentElement.querySelectorAll('.code-tab')];
          const current = tabs.indexOf(tab);
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (current + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
          tabs[next].focus();
          tabs[next].click();
        });
      });
    }

    function bindCopyButtons() {
      const T = I18N[lang];
      document.querySelectorAll('.code-copy').forEach(btn => {
        btn.addEventListener('click', () => {
          const target = document.getElementById(btn.getAttribute('data-target'));
          if (!target) return;
          const text = target.textContent;
           navigator.clipboard.writeText(text).then(() => {
            const orig = btn.textContent;
            btn.textContent = T.copied;
            btn.classList.add('copied');
            setTimeout(() => {
              btn.textContent = orig;
              btn.classList.remove('copied');
            }, 1500);
           }).catch(() => flashToast('Copy failed. Select the code manually.'));
        });
      });
    }

    // ===== Search filter =====
    function bindSearch() {
      const input = document.getElementById('sbSearch');
      input.addEventListener('input', () => {
        const q = input.value.toLowerCase().trim();
        document.querySelectorAll('.sb-link').forEach(a => {
          const text = a.textContent.toLowerCase();
          const epId = a.getAttribute('data-ep');
          const ep = ENDPOINTS.find(e => e.id === epId);
          const desc = ep ? (ep.desc[lang] + ' ' + ep.title[lang]).toLowerCase() : '';
          a.style.display = (!q || text.includes(q) || desc.includes(q)) ? '' : 'none';
        });
        // Hide empty groups
        document.querySelectorAll('.sb-group').forEach(g => {
          const visible = g.querySelectorAll('.sb-link:not([style*="display: none"])').length;
          g.style.display = visible ? '' : 'none';
        });
      });
    }

    // ===== Toast =====
    function flashToast(msg) {
      let t = document.getElementById('docsToast');
      if (!t) {
        t = document.createElement('div');
        t.id = 'docsToast';
        t.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:#161A24;border:1px solid #3B82F6;color:#3B82F6;padding:10px 20px;border-radius:10px;font-size:13px;font-weight:600;z-index:100;opacity:0;transition:opacity .25s,bottom .25s;box-shadow:0 8px 24px rgba(0,0,0,.4);';
        document.body.appendChild(t);
      }
      t.textContent = msg;
      t.style.opacity = '1';
      t.style.bottom = '32px';
      clearTimeout(t._timer);
      t._timer = setTimeout(() => { t.style.opacity = '0'; t.style.bottom = '24px'; }, 2200);
    }

    // ===== Mobile sidebar toggle =====
    function bindSidebarToggle() {
      const toggle = document.getElementById('sbToggle');
      const sidebar = document.getElementById('sidebar');
      const backdrop = document.getElementById('sbBackdrop');
      if (!toggle || !sidebar || !backdrop) return;
      const setOpen = (open) => {
        sidebar.classList.toggle('open', open);
        backdrop.classList.toggle('show', open);
        document.body.classList.toggle('sb-locked', open);
        toggle.setAttribute('aria-expanded', String(open));
        toggle.setAttribute('aria-label', open ? 'Close documentation navigation' : 'Open documentation navigation');
        if (!open) {
          if (document.activeElement && document.activeElement.tagName === 'INPUT') {
            document.activeElement.blur();
          }
        }
      };
      toggle.addEventListener('click', () => {
        setOpen(!sidebar.classList.contains('open'));
      });
      backdrop.addEventListener('click', () => setOpen(false));
      backdrop.addEventListener('touchstart', (e) => {
        e.preventDefault();
        setOpen(false);
      }, { passive: false });
      document.addEventListener('keydown', (event) => { if (event.key === 'Escape') setOpen(false); });
    }

    // ===== Active sidebar highlight on scroll =====
    function bindScrollSpy() {
      if (docsScrollSpy) docsScrollSpy.disconnect();
      const links = document.querySelectorAll('.sb-link');
      docsScrollSpy = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
          if (entry.isIntersecting) {
            const id = entry.target.id;
            links.forEach(l => {
              const active = l.getAttribute('data-ep') === id;
              l.classList.toggle('active', active);
              if (active) l.setAttribute('aria-current', 'location');
              else l.removeAttribute('aria-current');
            });
          }
        });
      }, { rootMargin: '-80px 0px -70% 0px' });
      ENDPOINTS.forEach(ep => {
        const el = document.getElementById(ep.id);
        if (el) docsScrollSpy.observe(el);
      });
    }

    // ===== Render all =====
    function renderAll() {
      applyStaticI18n();
      renderSidebar();
      renderContent();
      bindSearch();
      bindScrollSpy();
    }

    // ===== Init =====
    function initDocs() {
      const lt = document.getElementById('langToggle');
      if (lt && !lt.__bound) {
        lt.__bound = true;
        lt.addEventListener('click', toggleLang);
      }
      renderAll();
      bindSidebarToggle();

      fetch(BASE_URL + '/api/docs/spec.json')
        .then(r => r.json())
        .then(spec => {
          if (spec && spec.info) {
            // console.log('Spec loaded:', spec.info.title, spec.info.version);
          }
        })
        .catch(() => {});

      if (window.location.hash) {
        const el = document.getElementById(decodeURIComponent(window.location.hash.slice(1)));
        if (el) setTimeout(() => el.scrollIntoView({ behavior: 'smooth' }), 200);
      }
    }

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initDocs);
    } else {
      initDocs();
    }
