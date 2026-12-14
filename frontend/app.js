// ===== App utama — SPA router, state, helpers =====



const APP_PATH_SEGMENTS = new Set([

  'app.html', 'login', 'login.html', 'dashboard', 'tasks', 'assets', 'metadata',

  'comments', 'schedule', 'settings', 'billing', 'users', 'logs', 'apikeys', 'studio', 'optimizer'

]);

const pathSegments = window.location.pathname.split('/').filter(Boolean);

const appSegmentIndex = pathSegments.findIndex(segment => APP_PATH_SEGMENTS.has(segment));

const baseSegments = appSegmentIndex === -1 ? pathSegments : pathSegments.slice(0, appSegmentIndex);

const basePath = '/' + (baseSegments.length ? baseSegments.join('/') + '/' : '');

const API = basePath + 'api';

let socket = null;

let appInitialized = false;

let routeVersion = 0;

const routeRequests = new Set();

let notificationAudioUnlocked = false;

let notificationLastTimestamp = 0;

let notificationPollTimer = null;



function hasAdminAccess(user) {

  return user?.role === 'admin' || user?.role === 'super_admin';

}



function hasSuperAdminAccess(user) {

  return user?.role === 'super_admin';

}



window.hasAdminAccess = hasAdminAccess;

window.hasSuperAdminAccess = hasSuperAdminAccess;



// Robust, safe thumbnail error handler replacing thumbnail with video placeholder SVG

function handleThumbError(img) {

  if (!img) return;

  img.onerror = null;

  const wrap = img.closest('.task-thumb-wrap');

  if (wrap) {

    const title = img.getAttribute('data-fallback-title') || 'Video';

    const fallback = document.createElement('div');

    fallback.className = 'task-thumb-video';

    fallback.title = title;

    fallback.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="6 4 20 12 6 20 6 4"/></svg>';

    wrap.replaceWith(fallback);

  }

}

window.handleThumbError = handleThumbError;



// Global capture-phase error listener for image thumbnails (Zero CSP inline event handlers)

window.addEventListener('error', (e) => {

  const target = e.target;

  if (target && target.tagName === 'IMG' && target.classList.contains('task-thumb')) {

    handleThumbError(target);

  }

}, true);



// ===== Clean URL Routing (History API) =====

// Konversi pathname absolut → route key relatif (mis. "/flowra/tasks" → "/tasks")

function getRouteFromPath() {

  let p = window.location.pathname;

  // Hapus basePath (dir tempat app.html berada, mis. "/flowra/")

  if (basePath && p.startsWith(basePath)) p = p.slice(basePath.length);

  // Buang "app.html" jika masih ada ( backward compat )

  if (p.startsWith('app.html')) p = p.slice('app.html'.length);

  // Hapus leading slash & trailing slash untuk normalisasi

  p = p.replace(/^\/+/, '').replace(/\/+$/, '');

  return p ? '/' + p : '/';

}



let lastNavigateTime = 0;



// Navigasi antar-halaman SPA tanpa reload

function navigate(route) {

  if (typeof closeAllTbMenus === 'function') closeAllTbMenus();

  const sidebar = document.querySelector('.sidebar');

  if (sidebar && sidebar.classList.contains('open')) {

    sidebar.classList.remove('open');

    const overlay = document.getElementById('sidebarOverlay');

    if (overlay) overlay.classList.remove('open');

    document.body.style.overflow = '';

    const hamBtn = document.getElementById('hamburgerBtn');

    if (hamBtn) {

      hamBtn.setAttribute('aria-expanded', 'false');

      hamBtn.setAttribute('aria-label', 'Buka menu');

    }

  }

  // Normalisasi: pastikan diawali "/"

  if (!route.startsWith('/')) route = '/' + route;

  const target = basePath + (route === '/' ? 'dashboard' : route.replace(/^\//, ''));

  const now = Date.now();



  if (window.location.pathname === target) {

    const view = document.getElementById('view');

    if (view) view.scrollTo({ top: 0, behavior: 'smooth' });

    window.scrollTo({ top: 0, behavior: 'smooth' });



    // Anti-spam debounce: abaikan klik berulang pada route aktif jika kurang dari 800ms

    if (now - lastNavigateTime < 800) {

      return;

    }

    lastNavigateTime = now;

    router();

    return;

  }



  lastNavigateTime = now;

  history.pushState({}, '', target);

  router();

  // Scroll ke atas saat pindah halaman

  const view = document.getElementById('view');

  if (view) view.scrollTop = 0;

  window.scrollTo(0, 0);

}



// Smart Scroll ke item pertama pada halaman aktif saat pagination berpindah

window.scrollToPageTop = function (container) {

  if (!container) return;

  requestAnimationFrame(() => {

    setTimeout(() => {

      const firstItem = container.querySelector(

        '.comment-card, .asset-card, .asset-item, .library-card, .log-row, tbody tr, .task-item'

      ) || container.firstElementChild || container;

      if (firstItem && typeof firstItem.scrollIntoView === 'function') {

        firstItem.scrollIntoView({ behavior: 'smooth', block: 'start' });

      }

    }, 40);

  });

};



// Klik link SPA: intercept untuk pakai navigate() alih-alih full reload.

// Mendukung 2 format: (a) link modern dengan [data-spa] + href relatif ("tasks"),

// dan (b) link legacy href="#/tasks" yang otomatis dikonversi ke clean URL.

document.addEventListener('click', (e) => {

  const a = e.target?.closest?.('a');

  if (!a) return;

  const href = a.getAttribute('href') || '';

  if (!href) return;

  // Abaikan anchor murni (#features, #pricing di landing) dan external

  if (href === '#' || href.startsWith('http') || href.startsWith('mailto:') || href.startsWith('tel:')) return;

  // Legacy hash link "#/xxx" → navigate ke route xxx

  const legacy = href.match(/^#\/([a-z]*)$/);

  if (legacy) {

    e.preventDefault();

    navigate(legacy[1] || 'dashboard');

    return;

  }

  // Link modern: hanya jika ditandai data-spa

  if (!a.hasAttribute('data-spa')) return;

  if (href.startsWith('#')) return; // anchor biasa

  e.preventDefault();

  let route = href.replace(/\.html$/, '').replace(/^\.\/+/, '');

  navigate(route.startsWith('/') ? route : '/' + route);

});



// Smart Navigation Prefetching on Hover / PointerEnter / Focus

document.addEventListener('pointerenter', (e) => {

  const a = e.target?.closest?.('a[href="tasks"], a[data-route="tasks"], a[href="/tasks"]');

  if (a && typeof window.__prefetchTasks === 'function') {

    window.__prefetchTasks();

  }

}, { capture: true, passive: true });



document.addEventListener('focusin', (e) => {

  const a = e.target?.closest?.('a[href="tasks"], a[data-route="tasks"], a[href="/tasks"]');

  if (a && typeof window.__prefetchTasks === 'function') {

    window.__prefetchTasks();

  }

}, { passive: true });



// Idle Prefetch: Warm up tasks cache quietly after page is loaded & idle

if (typeof requestIdleCallback === 'function') {

  requestIdleCallback(() => {

    if (typeof window.__prefetchTasks === 'function') window.__prefetchTasks();

  }, { timeout: 2000 });

} else {

  setTimeout(() => {

    if (typeof window.__prefetchTasks === 'function') window.__prefetchTasks();

  }, 1000);

}



// Backward compat: jika URL mengandung hash lama (#/tasks, #/settings),

// redirect ke clean URL setara

(function redirectLegacyHash() {

  const h = window.location.hash;

  const m = h && h.match(/^#\/([a-z]*)$/);

  if (m) {

    const route = m[1] || 'dashboard';

    const target = basePath + route;

    history.replaceState({}, '', target);

  }

})();



// ===== i18n Translation Engine =====

const browserLang = (navigator.language || navigator.userLanguage || 'en').startsWith('id') ? 'id' : 'en';

let currentLang = localStorage.getItem('flowra_lang') || browserLang;



const dictionary = {

  id: {

    menu: "Menu",

    account: "Akun",

    admin: "Admin",

    dashboard: "Beranda",

    tasks: "Daftar Tugas",

    assets: "Aset & Media",

    metadata: "Kamus Metadata",

    comments: "Komentar",

    schedule: "Jadwal Upload",

    settings: "Pengaturan",

    billing: "Layanan & Billing",

    users: "Atur Pengguna",

    logs: "Log Sistem",

    apikeys: "Kunci API",

    studio: "Lyrics Video",

    optimizer: "Video Optimizer",

    logout: "Keluar Sesi",

    connected: "Terhubung",

    disconnected: "Terputus"

  },

  en: {

    menu: "Menu",

    account: "Account",

    admin: "Admin",

    dashboard: "Dashboard",

    tasks: "Tasks List",

    assets: "Assets & Media",

    metadata: "Metadata Dictionary",

    comments: "Comments",

    schedule: "Upload Schedule",

    settings: "Settings",

    billing: "Service & Billing",

    users: "Manage Users",

    logs: "System Logs",

    apikeys: "API Keys",

    studio: "Lyrics Video",

    optimizer: "Video Optimizer",

    logout: "Logout Session",

    connected: "Connected",

    disconnected: "Disconnected"

  }

};



// ===== Phrase map (Indonesian source -> English) =====

// Komponen ditulis dalam Bahasa Indonesia (bahasa sumber). Saat bahasa aktif

// 'en', translator DOM (lihat translateDOM) mengganti frasa yang cocok persis.

// Pencocokan EXACT full-string agar konten dinamis (username, judul video) tidak

// ikut tertranslate. Frasa dengan nilai interpolasi ditangani via regex terpisah.

const PHRASES_EN = {

  // Navigasi & umum

  "Beranda": "Home", "Dashboard": "Dashboard", "Daftar Tugas": "Tasks", "Aset": "Assets",

  "Metadata": "Metadata", "Komentar": "Comments", "Komentar YouTube": "YouTube Comments", "Jadwal": "Schedule", "Pengaturan": "Settings", "Settings": "Settings", "Billing": "Billing",

  "Atur Pengguna": "Manage Users", "Kelola Pengguna": "Manage Users", "Log Sistem": "System Logs", "API Keys": "API Keys", "Akun": "Account", "AKUN": "ACCOUNT",

  "Import": "Import", "Keluar Sesi": "Logout Session", "Menu": "Menu", "MENU": "MENU", "Admin": "Admin", "ADMIN": "ADMIN", "Home": "Home",

  "Import Video": "Import Video", "Upload dari perangkat": "Upload from device",

  "Drag & drop video, atau klik untuk pilih": "Drag & drop videos, or click to browse",

  "Channel YouTube": "YouTube Channel", "— Belum ada channel —": "— No channels available —",

  "— Pilih channel —": "— Select channel —",

  "Draft (Simpan & Edit Metadata Dulu)": "Draft (Save & Edit Metadata First)",

  "Draft (Simpan &amp; Edit Metadata Dulu)": "Draft (Save & Edit Metadata First)",

  "Direct Upload (Langsung Upload ke YouTube)": "Direct Upload (Immediate Upload to YouTube)",

  "Direct Upload (langsung)": "Direct Upload (immediate)",

  "Render + Upload (FFmpeg)": "Render + Upload (FFmpeg)",

  "Compress (kurangi ukuran)": "Compress (reduce file size)",

  "Tanpa Hook": "No Hook", "Otomatis (AI)": "Automatic (AI)", "Manual": "Manual",

  "Footer Preset": "Footer Preset",

  "🗂️ Footer Preset (dipakai saat regenerate deskripsi)": "🗂️ Footer Preset (used when regenerating description)",

  "(dipakai saat regenerate deskripsi)": "(used when regenerating description)",

  "— Tidak ada (Tanpa disclaimer) —": "— None (No disclaimer) —",

  "— Disclaimer umum —": "— Generic disclaimer —",

  "Teks hook yang muncul di awal video (max 80 karakter)": "Hook text displayed at the start of video (max 80 chars)",

  "File Watermark": "Watermark File",

  "Kiri Atas": "Top Left", "Tengah Atas": "Top Center", "Kanan Atas": "Top Right",

  "Kiri Tengah": "Center Left", "Tengah": "Center", "Kanan Tengah": "Center Right",

  "Kiri Bawah": "Bottom Left", "Tengah Bawah": "Bottom Center", "Kanan Bawah": "Bottom Right",

  "Bahasa: ": "Language: ", "Bahasa:": "Language:", "Indonesia": "Indonesia", "English": "English",

  "Pengaturan": "Settings", "Keluar Sesi": "Logout Session", "Notifikasi": "Notifications", "Memuat...": "Loading...",

  "Import TikTok": "Import TikTok", "Konversi ke Shorts": "Convert to Shorts",

  "Notifikasi": "Notifications", "Belum ada notifikasi.": "No notifications yet.",

  "Mode terang segera hadir. Saat ini hanya tersedia mode gelap.": "Light mode coming soon. Only dark mode is available for now.",

  "Tema (mode gelap)": "Theme (dark mode)",

  "Ganti tema": "Toggle theme",

  "Buka menu": "Open menu",

  "Navigasi utama": "Main navigation",

  "Navigasi seluler": "Mobile navigation",

  "Log Sistem": "System Logs",

  "Kunci API": "API Keys",

  "Upload": "Upload",

  "Menghubungkan...": "Connecting...", "Admin": "Admin", "Flowra Studio": "Flowra Studio",

  // Aksi & tombol

  "Simpan": "Save", "Batal": "Cancel", "Batalkan": "Cancel", "Edit": "Edit", "Lihat": "View",

  "Hapus": "Delete", "Rename": "Rename", "Retry": "Retry", "Load": "Load", "Apply": "Apply",

  "Preview": "Preview", "Start": "Start", "Muat": "Load", "Simpan Settings": "Save Settings", "Pengaturan disimpan": "Settings saved",

  "Simpan Plan": "Save Plan", "Simpan Password": "Save Password", "Reset Password": "Reset Password",

  "Ganti Password": "Change Password", "Set Jadwal": "Set Schedule", "Test API Key": "Test API Key",

  "Test Quota API": "Test API Quota", "Upload Thumbnail": "Upload Thumbnail",

  "Edit User": "Edit User", "Hapus User": "Delete User", "Ganti Plan": "Change Plan",

  "Hapus preset ini": "Delete this preset",

  // Status

  "Menunggu": "Pending", "Antrian": "Queued", "Mengunggah": "Uploading", "Merender": "Rendering",

  "Selesai": "Completed", "Gagal": "Failed", "Terjadwal": "Scheduled", "Aktif": "Active", "Dinonaktifkan": "Suspended",

  "Running": "Running", "Waiting": "Waiting", "Success": "Success", "Failed": "Failed",

  "Suspended": "Suspended", "Semua status": "All statuses", "Status": "Status",

  "Berjalan": "Running", "Berhasil": "Success",

  "Beroperasi": "Operational", "Menurun": "Degraded", "Terhubung": "Connected",

  "Sibuk": "Busy", "Sehat": "Healthy", "Tidak ada": "None", "terhubung": "connected", "Terputus": "Disconnected",

  // Dashboard

  "Aktivitas Terbaru": "Recent Activity", "Aktivitas Upload (7 Hari)": "Upload Activity (7 Days)",

  "Antrian Aktif": "Active Queue", "Channel Terhubung": "Connected Channels",

  "Success Rate": "Success Rate", "Kesehatan Sistem": "System Health",

  "Statistik per Channel": "Per-Channel Stats", "Antrean Upload": "Upload Queue",

  "Ringkasan Platform": "Platform Summary", "Top Publisher Hari Ini": "Top Publisher Today",

  "Total Users": "Total Users", "User Aktif": "Active Users", "User Suspend": "Suspended Users",

  "Total Channels": "Total Channels", "task sedang diproses": "tasks in progress",

  "dari limit harian": "of daily limit", "dari limit bulanan": "of monthly limit",

  "Upload Bulan Ini": "Uploads This Month", "Upload Hari Ini (Global)": "Uploads Today (Global)",

  "Tingkat Keberhasilan": "Success Rate", "Perlu perhatian": "Needs attention", "Normal": "Normal",

  "Google API Units": "Google API Units",

  "Limit Penggunaan Paket": "Plan Usage Limit",

  "Upload / Hari": "Upload / Day", "Upload / Bulan": "Upload / Month", "Upgrade / Kelola Paket": "Upgrade / Manage Plan",

  "Memuat ringkasan aktivitas hari ini...": "Loading today's activity summary...",

  "Memuat grafik...": "Loading chart...", "Memuat preview...": "Loading preview...",

  "Memuat...": "Loading...", "Memuat daftar pengguna...": "Loading users...",

  "Belum ada aktivitas.": "No activity yet.", "Gagal memuat aktivitas": "Failed to load activity",

  "Gagal memuat channel": "Failed to load channels", "Gagal memuat queue": "Failed to load queue",

  "Gagal memuat stats": "Failed to load stats", "Belum ada channel": "No channels yet",

  "Belum ada channel terhubung": "No connected channels",

  "Upload Service": "Upload Service", "Scheduler": "Scheduler",

  "Realtime (WebSocket)": "Realtime (WebSocket)", "Antrian": "Queue", "Task Errors": "Task Errors",

  "Operational": "Operational", "Degraded": "Degraded", "Connected": "Connected",

  "Offline": "Offline", "Healthy": "Healthy", "Busy": "Busy", "None": "None",

  // Tasks

  "Belum ada task.": "No tasks yet.", "Tidak ada task": "No tasks", "Tanpa channel": "No channel",

  'Belum ada task. Klik "+ Import" untuk mulai.': 'No tasks yet. Click "+ Import" to start.',

  "Aksi": "Actions", "Channel": "Channel", "Judul": "Title", "Deskripsi": "Description",

  "Tags": "Tags", "Tags (pisah koma)": "Tags (comma separated)", "Kategori": "Category",

  "Privasi": "Privacy", "Thumbnail": "Thumbnail", "Publik": "Public", "Pribadi": "Private",

  "Unlisted": "Unlisted", "Jadwal Upload": "Upload Schedule",

  "Urutan:": "Sort:", "Urutan Cerdas (Default)": "Smart Priority (Default)",

  "Jadwal Terdekat": "Earliest Scheduled", "Terbaru Dibuat": "Newest Created",

  "Urutan Manual": "Manual Order",

  // Assets

  "Semua Library": "All Library", "Semua Library": "All Library",

  "Belum ada aset": "No assets yet",

  "Semua aset dari seluruh pustaka.": "All assets across all libraries.",

  "Semua aset dari seluruh pustaka (intro, outro, watermark, audio, shorts, source, dan rendered).": "All assets across all libraries (intro, outro, watermark, audio, shorts, source, and rendered).",

  "Hasil video Shorts yang sudah diproses.": "Rendered & processed Shorts videos.",

  "Video sumber dan rekaman mentah.": "Raw source videos and recordings.",

  "YouTube Channels": "YouTube Channels", "Watermark Library": "Watermark Library",

  "Intro Library": "Intro Library", "Outro Library": "Outro Library",

  "Belum ada video": "No videos yet", "Belum ada video rendered": "No rendered videos yet",

  "Belum ada watermark": "No watermarks yet", "Belum ada intro": "No intros yet",

  "Belum ada outro": "No outros yet", "Belum ada audio": "No audio yet",

  "Belum ada shorts": "No shorts yet", "Upload client_secret.json": "Upload client_secret.json",

  "Musik latar / background music untuk Shorts.": "Background music for Shorts.",

  "Pilih semua": "Select all", "+ Upload": "+ Upload",

  "Intro Library": "Intro Library", "Outro Library": "Outro Library",

  "Watermark Library": "Watermark Library", "Audio Library": "Audio Library",

  "Shorts Library": "Shorts Library", "Source Library": "Source Library",

  "Rendered Library": "Rendered Library",

  "Video pembuka video utama.": "Opening clip for the main video.",

  "Video penutup video utama.": "Closing clip for the main video.",

  "Logo / watermark overlay.": "Logo / watermark overlay.",

  "Musik latar / background music Shorts.": "Background music for Shorts.",

  "Hasil video Shorts.": "Generated Shorts videos.",

  "Video sumber yang di-import.": "Imported source videos.",

  "Video hasil render siap upload.": "Rendered videos ready to upload.",

  "Source, rendered, shorts, dan audio yang tersimpan lebih dari 30 hari akan dihapus otomatis; intro, outro, watermark tidak ikut dihapus, dan preview task tetap disimpan sebagai gambar.": "Source, rendered, shorts, and audio older than 30 days are auto-deleted; intro, outro, and watermark files are excluded, and task previews remain as images.",

  "asset_retention_note": "Source, rendered, shorts, and audio older than 30 days are auto-deleted; intro, outro, and watermark files are excluded, and task previews remain as images.",

  // Settings

  "AI Engine (Gemini)": "AI Engine (Gemini)", "Gemini API Key": "Gemini API Key",

  "Model Priority": "Model Priority", "Pengaturan Upload Default": "Default Upload Settings",

  "Privasi Default": "Default Privacy", "Bahasa Default": "Default Language", "Maksimum Percobaan Ulang": "Max Retries",

  "FFmpeg": "FFmpeg", "FFmpeg Path": "FFmpeg Path", "Max Retries": "Max Retries",

  "Google Cloud": "Google Cloud", "Service Account Key Path": "Service Account Key Path",

  "Kontak Disclaimer": "Disclaimer Contact", "Preview Footer (bahasa mengikuti Default Language)": "Footer Preview (language follows Default Language)",

  "Footer disisipkan secara otomatis di bawah deskripsi setiap video.": "Footer is inserted automatically below each video's description.",

  "Aktifkan/nonaktifkan footer di deskripsi": "Enable/disable footer in description",

  "Buka Pendaftaran Akun Baru": "Open New Account Registration",

  "Toggle pendaftaran akun baru": "Toggle new account registration",

  "Jika dimatikan, tidak ada pengguna baru yang dapat mendaftar.": "If disabled, no new users can register.",

  "Password Lama": "Old Password", "Password Baru": "New Password",

  "Password lama": "Old password", "Password baru": "New password",

  "Masukkan password baru": "Enter new password",

  "JSON key dari Google Cloud IAM dengan role Monitoring Viewer": "JSON key from Google Cloud IAM with Monitoring Viewer role",

  "Akun & Sesi": "Account & Session", "Keluar Sesi": "Logout Session",

  "Text-to-Speech (TTS)": "Text-to-Speech (TTS)", "mis. TikTok, YouTube, Promo": "e.g. TikTok, YouTube, Promo",

  "(untuk AI)": "(for AI)", "+ Hubungkan Channel": "+ Connect Channel",

  "(urutan dipakai, pertama = utama)": "(order used, first = primary)",

  "Model pertama digunakan sebagai prioritas utama, berikutnya sebagai fallback jika gagal/rate-limit.": "The first model is used as the main priority, the rest as fallback if it fails/is rate-limited.",

  "✅ Microsoft Edge TTS — gratis, tanpa API key": "✅ Microsoft Edge TTS — free, no API key",

  "Suara hook video Shorts menggunakan Edge TTS (Microsoft). Tersedia 13 bahasa termasuk Indonesia (Ardi).": "Shorts hook voice uses Edge TTS (Microsoft). 13 languages available including Indonesian (Ardi).",

  "(kosongkan jika sudah di PATH)": "(leave empty if already in PATH)",

  "Memeriksa FFmpeg...": "🔍 Checking FFmpeg...", "Re-check": "Re-check",

  "Keamanan & Akses": "Security & Access", "API & Integrasi": "API & Integrations",

  "Layanan & Langganan": "Service & Subscription",

  "Social Media & Description Footer": "📱 Social Media & Description Footer",

  "Media Sosial & Footer Deskripsi": "📱 Social Media & Description Footer",

  "⚡ Otomasi Cerdas & Audio Hook": "⚡ Smart Automation & Hook Audio",

  "Otomasi Cerdas & Audio Hook": "Smart Automation & Hook Audio",

  "Smart Audio Ducking (Auto-Volume)": "Smart Audio Ducking (Auto-Volume)",

  "Otomatis menurunkan volume audio video asli ke 20% saat narasi Hook (Edge-TTS) berbicara, lalu kembali normal secara halus.": "Automatically ducks original video audio to 20% while AI hook voice speaks, then smoothly restores it.",

  "Smart Quota Pacing (Hemat Kuota Cerdas)": "Smart Quota Pacing (Smart Quota Saver)",

  "Ketika sisa kuota balasan komentar harian ≤ 20%, sistem otomatis hanya membalas komentar pertanyaan agar kuota tidak cepat habis sebelum jam reset 14:00 WIB.": "When remaining daily comment replies ≤ 20%, auto-reply only answers questions to conserve quota before 14:00 WIB reset.",

  "Komentar Pertama Otomatis (Initial Engagement)": "Auto First Comment (Initial Engagement)",

  "Segera setelah video terbit di YouTube, AI otomatis mem-posting komentar pertama dari akun Mars untuk memancing interaksi & algoritma penonton awal.": "Immediately after a video is published, AI posts the first engaging comment from your channel to boost early engagement velocity.",

  "Notifikasi Telegram (Mars Assistant)": "Telegram Notifications (Mars Assistant)",

  "Notifikasi Telegram (Mars Assistant)": "Telegram Notifications (Mars Assistant)",

  "Kirim notifikasi realtime ke smartphone via bot Telegram <strong>Mars Assistant</strong> pada topic resmi Flowra.": "Send realtime notifications to your smartphone via <strong>Mars Assistant</strong> Telegram bot on the official Flowra topic.",

  "Kirim notifikasi realtime ke smartphone via bot Telegram Mars Assistant pada topic resmi Flowra.": "Send realtime notifications to your smartphone via Mars Assistant Telegram bot on the official Flowra topic.",

  "Bot Token Telegram": "Telegram Bot Token",

  "Chat ID / Grup ID": "Chat ID / Group ID",

  "Topic ID (Thread)": "Topic ID (Thread)",

  "Pilihan Pemicu Notifikasi Realtime:": "Realtime Notification Triggers:",

  "Upload Selesai / Terbit": "Upload Done / Published",

  "Upload Video Selesai / Terbit": "Video Upload Completed / Published",

  "Auto-Reply Komentar": "Auto-Reply Comments",

  "Auto-Reply Balas Komentar": "Auto-Reply Comment Activity",

  "Peringatan Kuota Menipis": "Low Quota Warning Alert",

  "Kirim Pesan Uji Coba (Test Alert)": "Send Test Alert to Telegram",

  "Simpan Pengaturan": "Save Settings",

  "Pengaturan berhasil disimpan!": "Settings saved successfully!",

  "Notifikasi berhasil dikirim ke topic Telegram!": "Notification successfully sent to Telegram topic!",

  "Smart Pacing: Hemat Pertanyaan": "Smart Pacing: Saving Questions",

  "Smart Pacing: Siaga": "Smart Pacing: Standby",

  "Smart Pacing Aktif": "Smart Pacing Active",

  "Smart Pacing: Menghemat kuota untuk pertanyaan": "Smart Pacing: Conserving quota for questions",

  "Mode Hemat Cerdas Aktif: Karena sisa kuota ≤ 20%, auto-reply hanya membalas komentar pertanyaan untuk mencegah kuota habis sebelum reset 14:00 WIB.": "Smart Quota Pacing Active: ≤ 20% quota remaining, only answering questions to conserve quota before 14:00 WIB reset.",

  "Smart Quota Pacing Siaga: Otomatis menghemat kuota jika tersisa ≤ 20%.": "Smart Quota Pacing Standby: Automatically conserves quota when ≤ 20% remains.",

  "Edit": "Edit", "Simpan Baru": "💾 Save New",

  "(email/username/nomor WA untuk copyright claim)": "(email/username/WhatsApp number for copyright claim)",

  "Refresh Preview": "Refresh Preview",

  "Akun & Sesi": "Account & Session", "Keluar Sesi": "Logout Session", "Text-to-Speech (TTS)": "Text-to-Speech (TTS)",

  "Publik": "Public", "Pribadi": "Private", "YouTube Channels": "YouTube Channels", "Re-check": "Re-check",

  "API & Integrasi": "API & Integrations", "Layanan & Langganan": "Service & Subscription", "Simpan Settings": "Save Settings",

  "Konfigurasi akun, channel YouTube, AI, rendering, dan preferensi upload.": "Configure your account, YouTube channels, AI, rendering, and upload preferences.",

  "Terakhir dipakai:": "Last used:", "Belum pernah dipakai": "Never used", "Dibuat:": "Created:",

  "Kelola plan aktif, kuota bulanan, tagihan pembayaran, dan pengguna aplikasi.": "Manage your active plan, monthly quota, payment invoices, and application users.",

  "Gunakan API Key untuk mengintegrasikan Flowra Studio dengan aplikasi eksternal.": "Use an API key to integrate Flowra Studio with external applications.",

  "Pengaturan Upload Default": "Default Upload Settings", "Bahasa Default": "Default Language", "untuk AI": "for AI",

  "Model pertama digunakan sebagai prioritas utama, berikutnya sebagai fallback jika gagal/rate-limit.": "The first model is used as the primary priority, followed by fallbacks if it fails or is rate-limited.",

  "Suara hook video Shorts menggunakan Edge TTS (Microsoft). Tersedia 13 bahasa termasuk Indonesia (Ardi).": "Shorts hook voice uses Edge TTS (Microsoft). 13 languages are available, including Indonesian (Ardi).",

  "Muat": "Load", "Simpan Baru": "Save New", "Refresh Preview": "Refresh Preview", "Preview Footer": "Footer Preview",

  "Dinonaktifkan": "Suspended", "dinonaktifkan": "suspended", "terdaftar": "registered", "akun aktif": "active accounts",

  "Peran": "Role", "Ganti Password": "Change Password", "Password Lama": "Old Password", "Password Baru": "New Password",

  "Password lama": "Old password", "Password baru": "New password", "Privasi Default": "Default Privacy", "Bahasa Default": "Default Language",

  "Publik": "Public", "Pribadi": "Private", "Maksimum Percobaan Ulang": "Max Retries", "Gemini API Key": "Gemini API Key",

  "Model Priority": "Model Priority", "urutan dipakai, pertama = utama": "order used, first = primary", "Test API Key": "Test API Key",

  "FFmpeg Path": "FFmpeg Path", "kosongkan jika sudah di PATH": "leave empty if already in PATH", "Buka Dokumentasi API": "Open API Documentation",

  "Kelola API Keys": "Manage API Keys", "Kelola Billing & Plan": "Manage Billing & Plan", "Kelola Pengguna": "Manage Users",

  "Tambah Preset": "Add Preset", "Pilih Preset": "Select Preset", "Edit preset terpilih": "Edit selected preset",

  "Simpan form saat ini sebagai preset baru": "Save current form as a new preset", "Footer Presets": "Footer Presets",

  "Pilih preset dulu": "Choose a preset first", "Nama preset:": "Preset name:", "Simpan Preset": "Save Preset",

  "Pengaturan disimpan": "Settings saved", "Gagal memuat channel": "Failed to load channels", "Belum ada channel terhubung": "No connected channels",

  "Gagal menyimpan pengaturan": "Failed to save settings", "Gagal memeriksa FFmpeg": "Failed to check FFmpeg",

  "API key hanya diterima melalui header ": "API key is only accepted through the header ",

  "API key dibuat. Salin sekarang sebelum menutup halaman.": "API key created. Copy it before closing this page.",

  "API key tersalin ke clipboard!": "API key copied to clipboard!", "API key dihapus": "API key deleted",

  "Cara pakai:": "Usage:", "Kirim header berikut di setiap request API:": "Send the following header on every API request:",

  "Belum ada API key": "No API keys yet", "Terakhir dipakai:": "Last used:", "Belum pernah dipakai": "Never used",

  "Copy Key": "Copy Key", "+ Generate Key": "+ Generate Key", "Tersalin!": "Copied!",

  "✅ client_secret.json terdeteksi": "✅ client_secret.json detected",

  "⚠️ Upload client_secret.json dari Google Cloud Console": "⚠️ Upload client_secret.json from Google Cloud Console",

  "OAuth siap": "OAuth ready", "Kelola Pengguna": "Manage Users",

  "Kelola plan aktif, kuota bulanan, tagihan pembayaran, dan pengguna aplikasi.": "Manage active plan, monthly quota, payment invoices, and app users.",

  "Gunakan API Key untuk mengintegrasikan Flowra Studio dengan aplikasi eksternal.": "Use an API Key to integrate Flowra Studio with external apps.",

  "Buka Dokumentasi API": "Open API Documentation", "Kelola API Keys": "Manage API Keys",

  "Kelola Billing & Plan": "Manage Billing & Plan",

  "Muat data preset ke form di bawah": "Load preset data into the form below",

  "Edit preset terpilih": "Edit selected preset",

  "Simpan form saat ini sebagai preset baru": "Save current form as a new preset",

  "Hapus preset terpilih": "Delete selected preset",

  "Nama Preset": "Preset Name", "Simpan Password": "💾 Save Password",

  "(WIB)": "(WIB)",

  // Schedule

  "Penjadwalan Otomatis": "Automatic Scheduling", "Interval": "Interval",

  "Jam upload": "Upload time", "Slot Jam (pisah koma)": "Time Slots (comma separated)",

  "Manual Schedule (Per Video)": "Manual Schedule (Per Video)",

  "Smart Schedule (Auto-Distribute)": "Smart Schedule (Auto-Distribute)",

  "Setiap 1 hari": "Every 1 day", "Setiap 2 hari": "Every 2 days", "Setiap 3 hari": "Every 3 days",

  "Custom (setiap X hari)": "Custom (every X days)", "Custom": "Custom",

  "Senin–Jumat (weekdays)": "Mon–Fri (weekdays)", "Sabtu & Minggu (weekend)": "Sat & Sun (weekend)",

  "Senin, Rabu, Jumat": "Mon, Wed, Fri", "Selasa, Kamis": "Tue, Thu",

  "Skip tanggal tertentu (klik untuk tambah)": "Skip specific dates (click to add)",

  "Skip tanggal tertentu": "Skip specific dates", "Waktu server (WIB) yang dipakai untuk penjadwalan": "Server time (WIB) used for scheduling",

  "Jadwal": "Schedule", "Jadwal Upload": "Upload Schedule", "Atur waktu upload video secara manual maupun otomatis dengan smart schedule.": "Set video upload times manually or automatically with smart schedule.",

  "Jadwal Manual (Per Video)": "Manual Schedule (Per Video)", "Smart Schedule (Auto-Distribute)": "Smart Schedule (Auto-Distribute)",

  "Pilih tanggal dulu": "Choose a date first", "Pilih task dulu": "Choose a task first", "— Pilih task —": "— Select task —",

  "— Pilih batch —": "— Select batch —", "— Pilih interval —": "— Select interval —",

  "Tanggal & jam": "Date & time", "Mulai dari": "Start from", "Jam upload": "Upload time", "Terapkan": "Apply",

  "Pilih interval": "Choose interval", "Skip weekend": "Skip weekend", "Preview Jadwal": "Schedule Preview",

  "Pilih batch dulu": "Choose a batch first", "Pilih interval dulu": "Choose an interval first", "Pilih tanggal mulai": "Choose a start date",

  "Jadwal di-set": "Schedule set", "Urutan disimpan": "Order saved", "Tidak ada task": "No tasks",

  "Set Jadwal": "Set Schedule", "Interval": "Interval", "Custom": "Custom", "Custom (setiap X hari)": "Custom (every X days)",

  "Slot Jam (pisah koma)": "Time slots (comma separated)", "+ Tambah": "+ Add", "Preview": "Preview", "drag untuk reorder": "drag to reorder",

  "Preview Jadwal (drag untuk reorder)": "Schedule Preview (drag to reorder)", "2x sehari": "2x daily", "3x sehari": "3x daily", "1x seminggu": "1x weekly",

  "Setiap 1 hari": "Every 1 day", "Setiap 2 hari": "Every 2 days", "Setiap 3 hari": "Every 3 days", "Senin, Rabu, Jumat": "Mon, Wed, Fri", "Selasa, Kamis": "Tue, Thu",

  "Senin–Jumat (weekdays)": "Mon–Fri (weekdays)", "Sabtu & Minggu (weekend)": "Sat & Sun (weekend)",

  "Preview Jadwal (drag untuk reorder)": "Schedule Preview (drag to reorder)",

  "Preview Jadwal": "Schedule Preview", "(drag untuk reorder)": "(drag to reorder)",

  "Urutan video dalam batch (bisa diatur awalnya)": "Video order in batch (initially adjustable)",

  "Jadwal Manual (Per Video)": "Manual Schedule (Per Video)",

  "Task": "Task", "Tanggal & jam": "Date & time", "Batch": "Batch",

  "Mulai dari": "Start from", "Setiap interval": "Interval", "Terapkan": "Apply",

  "— Pilih task —": "— Select task —", "— Pilih batch —": "— Select batch —",

  "— Pilih interval —": "— Select interval —", "2x sehari": "2x daily", "3x sehari": "3x daily",

  "1x seminggu": "1x weekly", "Skip weekend": "Skip weekend",

  // Assets tabs & preset manager

  "Footer Presets": "Footer Presets", "— Pilih Preset —": "— Select Preset —",

  "+ Tambah Preset": "+ Add Preset", "Simpan": "💾 Save",

  "Intro": "Intro", "Outro": "Outro", "Watermark": "Watermark",

  "Audio": "Audio", "Shorts": "Shorts", "Source": "Source", "Rendered": "Rendered",

  // Billing

  "Kelola plan dan riwayat pembayaran Anda": "Manage your plan and payment history",

  "Paket Plan": "Plan Package", "Plan": "Plan", "Gratis": "Free", "Harga dasar:": "Base price:",

  "Belum ada riwayat invoice": "No invoice history yet",

  "Tidak ada invoice pending": "No pending invoices", "ID Invoice": "Invoice ID",

  "ID Invoice:": "Invoice ID:", "Nama Bank": "Bank Name", "Nomor Rekening": "Account Number",

  "Nama Pemilik Rekening": "Account Holder Name", "WhatsApp Konfirmasi": "WhatsApp Confirmation",

  "Total Transfer": "Total Transfer", "TOTAL YANG HARUS DITRANSFER": "TOTAL TO TRANSFER",

  "TRANSFER KE REKENING": "TRANSFER TO ACCOUNT", "Kode Unik": "Unique Code",

  "Kode unik:": "Unique code:", "Total": "Total", "Pilih Plan Baru": "Choose New Plan",

  "Fitur Terkunci": "Feature Locked", "FITUR PLAN": "PLAN FEATURES",

  "Upgrade untuk fitur lebih banyak": "Upgrade for more features",

  "Plan saat ini:": "Current plan:", "Mulai dari": "Starting from",

  // ===== Users =====

  "Kelola akun, peran, plan langganan, dan status akses pengguna.": "Manage accounts, roles, subscription plans, and user access status.",

  "Tambah User": "Add User", "Tambah Pengguna Baru": "Add New User", "Edit Pengguna": "Edit User",

  "Total User": "Total Users", "terdaftar": "registered", "akun aktif": "active accounts", "dinonaktifkan": "suspended", "hak akses penuh": "full access",

  "Cari username atau email...": "Search username or email...", "Search username or email...": "Search username or email...",

  "Login Terakhir": "Last Login", "Belum pernah": "Never",

  "Aktif": "Active", "Dinonaktifkan": "Suspended",

  "Tidak ada pengguna": "No users", "Tidak ada pengguna yang cocok dengan pencarian.": "No users match the search.",

  "Pengguna berhasil diperbarui": "User updated successfully", "Pengguna baru berhasil ditambahkan": "New user added successfully",

  "Paket Plan": "Plan Package", "Peran (Role)": "Role", "Status": "Status",

  "Ganti plan untuk mengubah limit fitur user ini": "Change plan to adjust this user's feature limits",

  "Pilih Plan Baru": "Choose New Plan",

  "Password Baru": "New Password", "Masukkan password baru": "Enter new password",

  "Ganti Plan": "Change Plan",



  "Password": "Password", "Nama Anda": "Your Name", "User": "User", "Cari username...": "Search username...",

  "Login Terakhir": "Last Login", "Dibuat": "Created", "Nama Template": "Template Name",

  "Tidak ada pengguna ditemukan": "No users found",

  "Ganti plan untuk mengubah limit fitur user ini": "Change plan to adjust this user's feature limits",

  "Total User": "Total Users", "terdaftar": "registered", "akun aktif": "active accounts", "hak akses penuh": "full access",

  "Cari username atau email...": "Search username or email...", "Tidak ada pengguna": "No users", "Tidak ada pengguna yang cocok dengan pencarian.": "No users match the search.",

  "Belum pernah": "Never", "Dibuat:": "Created:", "Nonaktif": "Inactive", "query parameter ditolak.": "query parameters are rejected.",

  // API keys

  "Belum ada API key": "No API keys yet", "Endpoint docs:": "Endpoint docs:",

  'Klik "+ Generate Key" untuk membuat key pertama': 'Click "+ Generate Key" to create your first key',

  "Gunakan API key untuk integrasi eksternal dengan aplikasi lain": "Use API keys for external integrations with other apps",

  "Atau gunakan query param:": "Or use query param:", "Belum pernah dipakai": "Never used",

  "Sudah expired": "Expired", "Cara pakai:": "Usage:", "Penting:": "Important:",

  // Misc labels

  "Nama Preset": "Preset Name", "Nama Template": "Template Name", "Templates": "Templates",

  "Batch Apply Template": "Batch Apply Template", "Pilih Batch": "Select Batch",

  "Pilih Task": "Select Task", "Pilih Template": "Select Template", "Batch ID": "Batch ID",

  "Apply ke Semua Video di Batch": "Apply to All Videos in Batch",

  "Belum ada template": "No templates yet", "Belum ada preset.": "No presets yet.",

  "Nomor Awal": "Start Number", "AI Metadata Generator": "AI Metadata Generator",

  "Klik untuk salin / insert": "Click to copy / insert",

  "Hasil generate otomatis oleh AI sesuai konteks video": "Auto-generated by AI based on video context",

  "Dari nama file video (tanpa ekstensi)": "From video filename (without extension)",

  "Durasi video (otomatis dari file)": "Video duration (auto from file)",

  "Nama channel YouTube terpilih": "Selected YouTube channel name",

  "Tanggal hari ini (format lokal)": "Today's date (local format)",

  "Nomor urut": "Sequence number", "Dari nama file": "From filename",

  // Modal / footer preset / tiktok

  "Footer Preset": "Footer Preset", "— Tidak ada —": "— None —",

  "Buatkan metadata otomatis (AI)": "Auto-generate metadata (AI)",

  "Jika nonaktif, metadata diambil dari deskripsi asli TikTok. Proses tetap berjalan di latar belakang.":

    "If disabled, metadata is taken from the original TikTok description. The process still runs in the background.",

  "Preview Metadata": "📋 Metadata Preview", "Generate Preview": "Generate Preview",

  "Deskripsi video": "Video description", "Judul video": "Video title",

  // Placeholders

  "opsional": "optional", "Teks hook yang muncul di awal video (max 80 karakter)": "Hook text shown at the start of the video (max 80 chars)",

  "Masukkan topik/niche (mis. Gaming Minecraft, Kuliner Pedas)": "Enter topic/niche (e.g. Gaming Minecraft, Spicy Food)",

  // ===== Import Video modal =====

  "Drag & drop video, atau klik untuk pilih": "Drag & drop video, or click to select",

  "Channel YouTube": "YouTube Channel", "Mode": "Mode",

  "Direct Upload (langsung)": "Direct Upload", "Render + Upload (FFmpeg)": "Render + Upload (FFmpeg)",

  "Render Options": "Render Options", "Load Preset": "Load Preset", "Simpan Preset": "Save Preset",

  "Transcode": "Transcode", "Resize": "Resize", "Compress (kurangi ukuran)": "Compress (reduce size)",

  "Intro": "Intro", "Outro": "Outro", "Hook Teks": "Hook Text", "Teks Hook": "Hook Text",

  "Tanpa Hook": "No Hook", "Otomatis (AI)": "Automatic (AI)", "Manual": "Manual",

  "Watermark": "Watermark", "File Watermark": "Watermark File", "Posisi": "Position",

  "Margin (px)": "Margin (px)",

  // Watermark positions

  "Kiri Atas": "Top Left", "Tengah Atas": "Top Center", "Kanan Atas": "Top Right",

  "Kiri Tengah": "Middle Left", "Tengah": "Center", "Kanan Tengah": "Middle Right",

  "Kiri Bawah": "Bottom Left", "Tengah Bawah": "Bottom Center", "Kanan Bawah": "Bottom Right",

  "Ukuran:": "Size:", "— Pilih —": "— Select —", "— Pilih channel —": "— Select channel —",

  "— Belum ada channel —": "— No channels yet —",

  // ===== TikTok modal =====

  "Import TikTok → YouTube Shorts": "Import TikTok → YouTube Shorts",

  "Channel (opsional)": "Channel (optional)", "Konversi & Import": "Convert & Import",

  "— Tidak ada (Tanpa disclaimer) —": "— None (No disclaimer) —",

  "— Disclaimer umum —": "— Generic disclaimer —",

  "Judul, deskripsi & tags dibuat AI di latar belakang. Jika nonaktif, metadata diambil dari deskripsi asli TikTok (hemat limit AI).":

    "Title, description & tags are generated by AI in the background. If disabled, metadata is taken from the original TikTok description (saves AI quota).",

  "⏳ Mendownload video TikTok...": "⏳ Downloading TikTok video...",

  // ===== Edit Task modal =====

  "Edit Task": "Edit Task",

  "Bahasa AI": "AI Language", "(semua regenerasi AI mengikuti bahasa ini)": "(all AI regeneration follows this language)",

  "Belum ada": "Not set", "✅ Thumbnail set": "✅ Thumbnail set",

  // ===== Placeholders (dynamic labels) =====

  "TikTok URL": "TikTok URL",

  // ===== Page subtitles =====

  "Import video atau tambahkan dari TikTok untuk memulai antrian upload.":

    "Import a video or add from TikTok to start the upload queue.",

  "Atur waktu upload video secara manual maupun otomatis dengan smart schedule.":

    "Set video upload times manually or automatically with smart schedule.",

  "Kelola akun, peran, plan langganan, dan status akses pengguna.":

    "Manage accounts, roles, subscription plans, and user access status.",

  "Kelola plan langganan, pantau kuota, dan lihat riwayat pembayaran Anda.":

    "Manage your subscription plan, monitor quota, and view payment history.",

  "Kelola pustaka intro, outro, watermark, audio, dan video sumber untuk produksi.":

    "Manage your intro, outro, watermark, audio, and source video libraries for production.",

  "Kelola template judul, deskripsi, dan tag. Generate metadata otomatis dengan AI.":

    "Manage title, description, and tag templates. Generate metadata automatically with AI.",

  "Konfigurasi akun, channel YouTube, AI, rendering, dan preferensi upload.":

    "Configure account, YouTube channels, AI, rendering, and upload preferences.",

  "Pantau dan kelola antrian render serta upload video ke YouTube.":

    "Monitor and manage the render queue and video uploads to YouTube.",

  "Buat template pertama untuk mempercepat pengisian metadata video.":

    "Create your first template to speed up filling in video metadata.",

  // ===== Misc =====

  "Plan Aktif": "Active Plan", "Plan Terpilih": "Selected Plan",

  "✅ Simpan ke Task": "✅ Save to Task", "Belum ada task": "No tasks yet",

  "Jadwal Manual (Per Video)": "Manual Schedule (Per Video)",

  // Bulk action buttons (teks terpecah oleh <span> counter)

  "Hapus (": "Delete (", "Hapus Terpilih (": "Delete Selected (",

  "Hapus Terpilih": "Delete Selected",

  'Belum ada task. Klik "+ Upload" untuk mulai.': 'No tasks yet. Click "+ Upload" to start.',



  // ===== API Keys =====

  "API Keys": "API Keys", "Generate API Key": "Generate API Key",

  "+ Generate Key": "+ Generate Key", "Copy Key": "Copy Key", "Revoke": "Revoke",

  "● Aktif": "● Active", "⛔ Nonaktif": "⛔ Inactive",

  "⚠️ Revoke API Key": "⚠️ Revoke API Key",

  "⚠️ Simpan sekarang — tidak bisa dilihat lagi!": "⚠️ Save now — you won't be able to see it again!",

  "✅ API key dibuat! Salin sekarang sebelum menutup halaman.": "✅ API key created! Copy it now before closing this page.",

  "API key dihapus": "API key deleted",

  "API key tersalin ke clipboard!": "API key copied to clipboard!",

  "Hapus API key ini? Semua aplikasi yang memakai key ini tidak bisa akses lagi.": "Delete this API key? All apps using this key will lose access.",

  "Kirim header berikut di setiap request API:": "Send the following header on every API request:",

  "Nama untuk API key:": "Name for the API key:", "Ya, Hapus": "Yes, Delete",

  "dan": "and", "tersedia di paket": "available on the",

  "Fitur": "Feature",

  "tersedia mulai paket": "available starting from the",



  // ===== Assets =====

  "Download": "Download", "Audio di-upload": "Audio uploaded",

  "File dihapus": "File deleted", "File di-rename": "File renamed",

  "File di-upload": "File uploaded", "Hapus File": "Delete File",

  "Rename File": "Rename File", "Nama baru:": "New name:",

  "Tidak ada file dipilih": "No file selected",



  // ===== Billing =====

  "Billing & Langganan": "Billing & Subscription", "Billing & Subscription": "Billing & Subscription",

  "Pilihan Paket": "Plan Options", "Plan Options": "Plan Options",

  "Populer": "Popular", "Riwayat Invoice": "Invoice History", "Invoice History": "Invoice History",

  "Tanggal": "Date", "ID Invoice": "Invoice ID", "Total": "Total", "Status": "Status",

  "Kelola plan langganan, pantau kuota, dan lihat riwayat pembayaran Anda.": "Manage your subscription plan, monitor quota, and view payment history.",

  "ID": "ID", "User": "User", "Total Transfer": "Total Transfer", "Kode Unik": "Unique Code", "Dibuat": "Created", "Aksi": "Actions",

  "Tidak ada invoice pending": "No pending invoices",

  "Berlaku hingga:": "Valid until:", "ID Invoice:": "Invoice ID:", "Kode unik:": "Unique code:",

  "TOTAL YANG HARUS DITRANSFER": "TOTAL TO TRANSFER", "TRANSFER KE REKENING": "TRANSFER TO ACCOUNT",

  "Harga": "Price", "kode unik:": "unique code:", "agar pembayaran bisa diverifikasi otomatis (termasuk kode unik": "so payment can be auto-verified (including unique code",

  "Penting:": "Important:", "Transfer dengan nominal PERSIS": "Transfer the EXACT amount",

  "Konfirmasi via WhatsApp": "Confirm via WhatsApp",

  "Approve Invoice": "Approve Invoice", "Batal Invoice": "Cancel Invoice",

  "Tolak Invoice": "Reject Invoice", "Batalkan invoice ini?": "Cancel this invoice?",

  "Konfirmasi Upgrade": "Confirm Upgrade", "Invoice dibatalkan": "Invoice cancelled",

  "Invoice disetujui & plan aktif!": "Invoice approved & plan activated!",

  "Invoice ditolak": "Invoice rejected", "Invoice tidak ditemukan": "Invoice not found",

  "Pengaturan rekening disimpan": "Account settings saved",

  "Gagal membuat invoice:": "Failed to create invoice:",

  "Alasan penolakan:": "Rejection reason:", "Catatan persetujuan (opsional):": "Approval note (optional):",

  "(opsional)": "(optional)", "Admin belum mengatur rekening pembayaran. Hubungi admin.": "The admin hasn't set up a payment account yet. Please contact the admin.",

  "Transfer dengan nominal PERSIS": "Transfer the EXACT amount",

  "∞ Unlimited": "∞ Unlimited", "⏳ Invoice Menunggu Pembayaran": "⏳ Invoice Awaiting Payment",

  "✅ Approve": "✅ Approve", "❌ Tolak": "❌ Reject",

  "Library File:": "Library Files:", "Pengaturan Rekening Pembayaran": "🏦 Payment Account Settings",

  "Simpan Pengaturan Rekening": "💾 Save Account Settings", "Scheduling:": "Scheduling:",

  "Status Plan Aktif": "📊 Active Plan Status", "Lihat Detail Pembayaran": "📋 View Payment Details",

  "Channel:": "Channels:", "Refresh": "Refresh", "API Key:": "🔑 API Keys:",

  "Webhook:": "Webhook:", "Admin — Invoice Menunggu Persetujuan": "🛡️ Admin — Invoices Awaiting Approval",

  "/bln": "/mo",



  // ===== Dashboard =====

  "AI Generate / Bulan": "AI Generation / Month", "Import TikTok / Bulan": "TikTok Import / Month",

  "Gagal load stats:": "Failed to load stats:", "Tugas selesai!": "Task completed!", "Tugas gagal:": "Task failed:",



  // ===== Metadata =====

  "✨ Generate": "✨ Generate", "Generate Semua (AI)": "Generate All (AI)",

  "Hapus Template": "Delete Template", "Template Baru": "New Template",

  "Hapus template ini?": "Delete this template?",

  "Gagal men-generate template": "Failed to generate template",

  "Masukkan topik/niche template terlebih dahulu": "Enter the template topic/niche first",

  "Metadata di-generate! Bisa diedit sebelum simpan.": "Metadata generated! You can edit it before saving.",

  "Metadata disimpan ke task!": "Metadata saved to task!",

  "Nama kategori video (mis. People & Blogs)": "Video category name (e.g. People & Blogs)",

  "Pilih batch dulu": "Select a batch first", "Pilih task dulu": "Select a task first",

  "Pilih task dulu di dropdown": "Select a task from the dropdown first",

  "Pilih template dulu": "Select a template first",

  "Template di-generate oleh AI! Silakan edit dan simpan.": "Template generated by AI! Please edit and save.",

  "Template dihapus": "Template deleted", "Template disimpan": "Template saved",

  "Template diterapkan ke task!": "Template applied to task!",

  "— Pilih template —": "— Select template —",

  "Placeholder Tersedia": "📋 Available Placeholders",

  "Social media & disclaimer disisipkan otomatis di bawah (sesuai Settings)": "Social media & disclaimer are inserted automatically below (per Settings)",

  "Regenerate Deskripsi": "🔄 Regenerate Description", "Regenerate Judul": "🔄 Regenerate Title",

  "Regenerate Tags": "Regenerate Tags", "Auto-Generate via AI": "Auto-Generate via AI",

  "Regenerating...": "Regenerating...",



  // ===== Schedule =====

  "+ Tambah": "+ Add", "Jadwal di-set": "Schedule set",

  "Lihat Paket & Upgrade": "View Plans & Upgrade", "Pilih interval dulu": "Select an interval first",

  "Pilih tanggal dulu": "Select a date first", "Pilih tanggal mulai": "Select a start date",

  "Tanggal tidak valid": "Invalid date", "Urutan disimpan": "Order saved",

  "Waktu server (WIB) yang dipakai untuk penjadwalan": "Server time (WIB) used for scheduling",

  "Upgrade untuk mengatur jadwal upload otomatis, smart schedule, dan distribusi batch.": "Upgrade to set automatic upload schedules, smart scheduling, and batch distribution.",



  // ===== Settings (toasts & dialogs) =====

  "Channel dihapus": "Channel deleted", "FFmpeg terdeteksi!": "FFmpeg detected!",

  "FFmpeg tidak ditemukan": "FFmpeg not found", "Hapus Channel": "Delete Channel",

  "Hapus Preset": "Delete Preset", "Nama preset wajib diisi": "Preset name is required",

  "Nama preset:": "Preset name:", "Password baru minimal 8 karakter": "New password must be at least 8 characters",

  "Password berhasil diganti!": "Password changed successfully!",

  "Password lama dan baru wajib diisi": "Old and new passwords are required",

  "Pilih preset dulu": "Select a preset first", "Preset dihapus": "Preset deleted",

  "Preset disimpan": "Preset saved", "Putuskan koneksi channel ini?": "Disconnect this channel?",

  "Selesaikan otorisasi di tab baru, channel akan otomatis muncul...": "Complete the authorization in the new tab, the channel will appear automatically...",

  "Settings disimpan": "Settings saved", "client_secret.json di-upload": "client_secret.json uploaded",

  "Gagal menyimpan pengaturan:": "Failed to save settings:",

  "Pendaftaran akun dibuka": "Account registration enabled",

  "Pendaftaran akun ditutup": "Account registration disabled",



  // ===== Tasks =====

  "Hapus Task": "Delete Task", "Hapus task ini?": "Delete this task?",

  "Memproses": "Processing", "Sedang diproses": "In progress", "Semua": "All",

  "Task di-retry": "Task retried", "Task dihapus": "Task deleted",

  "Task dimulai": "Task started", "Task disimpan": "Task saved",

  "Thumbnail di-upload": "Thumbnail uploaded", "Tidak ada task dipilih": "No task selected",

  "AI": "AI", "Generating...": "Generating...",



  // ===== Users =====

  "Tambah User": "Add User", "Total User": "Total Users", "Plan": "Plan",

  "Tidak ada pengguna": "No users", "Tidak ada pengguna yang cocok dengan pencarian.": "No users match your search.",

  "Pengguna baru berhasil ditambahkan": "New user added successfully",

  "Pengguna berhasil diperbarui": "User updated successfully",

  "User berhasil dihapus": "User deleted successfully",

  "Gagal memuat pengguna:": "Failed to load users:", "Gagal menghapus:": "Failed to delete:",

  "Gagal mengubah plan:": "Failed to change plan:", "Gagal menyimpan:": "Failed to save:",

  "Gagal mereset:": "Failed to reset:", "akun aktif": "active accounts",

  "Cari username atau email...": "Search username or email...",

  "Konfirmasi": "Confirm", "Tutup": "Close", "Pilih semua task": "Select all tasks",

  "email@domain.com atau @username": "email@domain.com or @username",

  "mis. email@domain.com atau @username": "e.g. email@domain.com or @username",

  "dinonaktifkan": "disabled", "hak akses penuh": "full access", "terdaftar": "registered",

  "Kelola akun, peran, plan langganan, dan status akses pengguna.": "Manage accounts, roles, subscription plans, and user access status.",



  // ===== Plan Limit & Access Error Toasts =====

  "Fitur penjadwalan (scheduling) tidak tersedia di paket Anda saat ini. Silakan upgrade paket Anda.": "The scheduling feature is not available on your current plan. Please upgrade your plan.",

  "Fitur API & Integrasi tidak tersedia di paket Anda saat ini. Silakan upgrade paket Anda.": "The API & Integration feature is not available on your current plan. Please upgrade your plan.",

  "Fitur Webhook otomatis tidak tersedia di paket Anda saat ini. Silakan upgrade paket Anda.": "The automatic Webhook feature is not available on your current plan. Please upgrade your plan.",

  "Tidak terautentikasi": "Unauthenticated",

  "Sesi tidak valid": "Invalid session",

  "Sesi sudah kadaluarsa, silakan login kembali": "Session expired, please log in again",

  "Token sesi diperlukan. Silakan login.": "Session token required. Please log in.",

  "Akses ditolak. Khusus Admin.": "Access denied. Admin only.",

  "Akses ditolak": "Access denied",

  "Khusus admin": "Admin only",

  "API key belum di-set": "API key not set",

  "Semua model gagal diakses": "Failed to access all models",



  // ===== Extra gaps found by audit =====

  // tasks

  "Task di-retry": "Task retried", "Task dimulai": "Task started", "Task dihapus": "Task deleted",

  "Task disimpan": "Task saved", "Thumbnail di-upload": "Thumbnail uploaded",

  "Tidak ada task dipilih": "No tasks selected", "Sedang diproses": "Processing", "Memproses": "Processing",

  "Hapus task ini?": "Delete this task?", "Hapus Task": "Delete Task",

  // schedule

  "Tanggal tidak valid": "Invalid date", "Jadwal di-set": "Schedule set",

  "Urutan disimpan": "Order saved", "Pilih tanggal dulu": "Select a date first",

  "Pilih task dulu": "Select a task first", "Pilih batch dulu": "Select a batch first",

  "Pilih interval dulu": "Select an interval first", "Pilih tanggal mulai": "Select a start date",

  // settings toast/modal/oauth

  "Pendaftaran akun dibuka": "Account registration opened",

  "Pendaftaran akun ditutup": "Account registration closed",

  "(kosong)": "(empty)", "(gagal memuat preview)": "(failed to load preview)",

  "Selesaikan otorisasi di tab baru, channel akan otomatis muncul...": "Complete authorization in the new tab, the channel will appear automatically...",

  "Putuskan koneksi channel ini?": "Disconnect this channel?",

  "Hapus Channel": "Delete Channel", "Channel dihapus": "Channel deleted",

  "client_secret.json di-upload": "client_secret.json uploaded",

  "FFmpeg terdeteksi!": "FFmpeg detected!", "FFmpeg tidak ditemukan": "FFmpeg not found",

  "✅ FFmpeg terdeteksi": "✅ FFmpeg detected",

  "di PATH": "in PATH",

  "❌ FFmpeg belum ter-install atau path salah. Cek di Settings.": "❌ FFmpeg not installed or path is wrong. Check in Settings.",

  "❌ Gagal memeriksa FFmpeg": "❌ Failed to check FFmpeg",

  "❌ FFmpeg belum terdeteksi. Cek path atau install dari ffmpeg.org": "❌ FFmpeg not detected. Check path or install from ffmpeg.org",

  "⏳ Mengecek...": "⏳ Checking...",

  "Password lama dan baru wajib diisi": "Old and new password are required",

  "Password baru minimal 8 karakter": "New password must be at least 8 characters",

  "Password berhasil diganti!": "Password changed successfully!",

  "Nama preset wajib diisi": "Preset name is required",

  "Preset disimpan": "Preset saved", "Preset dihapus": "Preset deleted",

  "Preset diperbarui": "Preset updated", "Preset ditambahkan": "Preset added",

  "Pilih preset dulu": "Select a preset first",

  "— Pilih Preset —": "— Select Preset —",

  "Nama Preset": "Preset Name",

  // billing

  "Plan Aktif": "Active Plan", "Populer": "Popular",

  "Upgrade untuk fitur lebih banyak": "Upgrade for more features",

  "⏳ Menunggu Konfirmasi": "⏳ Awaiting Confirmation",

  "✅ Lunas": "✅ Paid", "❌ Ditolak": "❌ Rejected",

  "Dibatalkan": "🚫 Cancelled", "Kedaluwarsa": "⌛ Expired",

  "Invoice tidak ditemukan": "Invoice not found",

  "Invoice dibatalkan": "Invoice cancelled", "Invoice disetujui & plan aktif!": "Invoice approved & plan activated!",

  "Invoice ditolak": "Invoice rejected",

  "Batalkan invoice ini?": "Cancel this invoice?", "Batal Invoice": "Cancel Invoice",

  "Pengaturan rekening disimpan": "Account settings saved",

  "Catatan persetujuan (opsional):": "Approval note (optional):",

  "Alasan penolakan:": "Rejection reason:",

  "Nama Bank": "Bank Name", "Nomor Rekening": "Account Number",

  "Nama Pemilik Rekening": "Account Holder Name",

  "WhatsApp Konfirmasi": "WhatsApp Confirmation",

  "Simpan Pengaturan Rekening": "💾 Save Account Settings",

  "Admin belum mengatur rekening pembayaran. Hubungi admin.": "The admin has not set up a payment account. Please contact the admin.",

  "Sudah expired": "Expired",

  // users

  "Tambah User": "Add User", "Edit Pengguna": "Edit User", "Tambah Pengguna Baru": "Add New User",

  "Memuat daftar pengguna...": "Loading users...",

  "Paket Plan": "Plan Package",

  "Ganti Plan": "Change Plan", "Pilih Plan Baru": "Choose New Plan",

  "Batal": "Cancel", "Simpan": "Save", "Simpan Plan": "Save Plan",

  "Apakah Anda yakin ingin menghapus akun user": "Are you sure you want to delete user",

  "User berhasil dihapus": "User deleted successfully",

  "Gagal memuat pengguna:": "Failed to load users:",

  "Gagal mengubah plan:": "Failed to change plan:",

  "Gagal menghapus:": "Failed to delete:",

  "Gagal mereset:": "Failed to reset:",

  "Masukkan password baru": "Enter new password",

  // assets

  "File di-rename": "File renamed", "File dihapus": "File deleted", "File di-upload": "File uploaded",

  "Audio di-upload": "Audio uploaded",

  "Hapus File": "Delete File", "Hapus": "Delete",

  "Tidak ada file dipilih": "No files selected",

  "Nama baru:": "New name:", "Rename File": "Rename File",

  // metadata

  "Template Baru": "New Template", "Edit Template": "Edit Template",

  "Hapus Template": "Delete Template", "Hapus template ini?": "Delete this template?",

  "Template dihapus": "Template deleted", "Template disimpan": "Template saved",

  "Template diterapkan ke task!": "Template applied to task!",

  "Template di-generate oleh AI! Silakan edit dan simpan.": "Template generated by AI! Edit and save.",

  "Gagal men-generate template": "Failed to generate template",

  "Masukkan topik/niche template terlebih dahulu": "Enter the template topic/niche first",

  "Pilih task dulu di dropdown": "Select a task from the dropdown first",

  "Pilih batch dulu": "Select a batch first", "Pilih template dulu": "Select a template first",

  "Metadata disimpan ke task!": "Metadata saved to task!",

  "Metadata di-generate! Bisa diedit sebelum simpan": "Metadata generated! You can edit before saving.",

  "Pilih semua": "Select all", "Pilih semua task": "Select all tasks",

  "Pilih semua ${c.label}": "Select all",

  "Hapus Terpilih": "Delete Selected",

  "Tidak ada task dipilih": "No tasks selected",

  "Hapus preset ini": "Delete this preset",

  // dashboard extra

  "Aktivitas Upload (7 Hari)": "Upload Activity (7 Days)",

  "Memuat grafik...": "Loading chart...",

  "Top Publisher Hari Ini": "Top Publisher Today",

  "Ringkasan Platform": "Platform Summary",

  "User Aktif": "Active Users", "User Suspend": "Suspended Users",

  "Gagal load admin stats:": "Failed to load admin stats:",

  "Belum ada aktivitas.": "No activity yet.",

  "aktif": "active", "suspend": "suspended",

  "berhasil": "succeeded", "gagal": "failed",

  "Belum ada task. Klik \"+ Upload\" untuk mulai.": "No tasks yet. Click \"+ Upload\" to start.",

  "Gagal memuat queue": "Failed to load queue",

  // apikeys

  "Fitur Terkunci": "Feature Locked",

  "Hapus API key ini? Semua aplikasi yang memakai key ini tidak bisa akses lagi.": "Delete this API key? All apps using this key will lose access.",

  "Ya, Hapus": "Yes, Delete",

  "mis. n8n integration, python-upload, telegram-bot": "e.g. n8n integration, python-upload, telegram-bot",

  "⚠️ Simpan sekarang — tidak bisa dilihat lagi!": "⚠️ Save now — you won't be able to see it again!"

};



// Sebagian markup lama masih berbahasa Inggris. Peta balik ini memastikan

// pilihan Bahasa Indonesia tetap konsisten untuk markup tersebut.

const PHRASES_ID = Object.fromEntries(

  Object.entries(PHRASES_EN)

    .filter(([id, en]) => id !== en)

    .map(([id, en]) => [en, id])

);



// Regex-based phrases (mengandung nilai dinamis)

const PHRASE_REGEX_EN = [

  [/^dari ([\d.,]+) limit harian$/, 'of $1 daily limit'],

  [/^([\d.,]+) \/ ([\d.,]+) upload$/, '$1 / $2 uploads'],

  [/^([\d]+) upload minggu ini$/, '$1 uploads this week'],

  [/^([\d]+) aktif$/, '$1 active'],

  [/^([\d]+) suspend$/, '$1 suspended'],

  [/^([\d]+) video$/, '$1 videos'],

  [/^([\d]+) gagal$/, '$1 failed'],

  [/^(\d+) file dihapus$/, '$1 files deleted'],

  [/^(\d+) task dihapus$/, '$1 tasks deleted'],

  [/^(\d+) video dijadwalkan$/, '$1 videos scheduled'],

  [/^(\d+) video diimpor$/, '$1 videos imported'],

  [/^Mengunggah (\d+)% · ([\d.]+) MB \/ ([\d.]+) MB$/i, 'Uploading $1% · $2 MB / $3 MB'],

  [/^Mengunggah (\d+)%$/i, 'Uploading $1%'],

  [/^Mengunggah 0% · 0 MB \/ 0 MB$/i, 'Uploading 0% · 0 MB / 0 MB'],

  [/^Membuat task\.\.\.$/i, 'Creating tasks...'],

  [/^(\d+) video diberi template! \(mulai dari nomor (\d+)\)$/, '$1 videos got the template! (starting from number $2)'],

  [/^(judul|title) di-regenerate!?$/i, 'Title regenerated!'],

  [/^(deskripsi|description) di-regenerate!?$/i, 'Description regenerated!'],

  [/^(tags) di-regenerate!?$/i, 'Tags regenerated!'],

  [/^Metadata di-generate! Bisa diedit sebelum simpan$/i, 'Metadata generated! You can edit before saving'],

  [/^Preset "(.+)" dimuat$/, 'Preset "$1" loaded'],

  [/^Password untuk (.+) berhasil direset!$/, 'Password for $1 has been reset!'],

  [/^Plan (.+) diubah ke (.+)$/, 'Plan for $1 changed to $2'],

  // Plan limit error toasts (dinamis)

  [/^(?:⚠️\s*)?Batas penggunaan AI Generate Metadata \((\d+) kali\) untuk paket Anda telah habis bulan ini\. Silakan upgrade paket Anda\.?$/, (_m, n) => `Your plan's AI Generate Metadata limit (${n} ${n === '1' ? 'time' : 'times'}) has been reached this month. Please upgrade your plan.`],

  [/^(?:⚠️\s*)?Batas penggunaan AI Background Image \((\d+) gambar\) untuk paket Anda telah habis bulan ini\. Silakan upgrade paket Anda\.?$/, (_m, n) => `Your plan's AI Background Image limit (${n} ${n === '1' ? 'image' : 'images'}) has been reached this month. Please upgrade your plan.`],

  [/^(?:⚠️\s*)?Batas impor dari TikTok \((\d+) kali\) untuk paket Anda telah habis bulan ini\. Silakan upgrade paket Anda\.?$/, (_m, n) => `Your plan's TikTok import limit (${n} ${n === '1' ? 'time' : 'times'}) has been reached this month. Please upgrade your plan.`],

  [/^(?:⚠️\s*)?Batas upload video bulanan Anda \((\d+) video\) untuk paket saat ini telah habis\. Silakan upgrade paket Anda\.?$/, (_m, n) => `Your current plan's monthly video upload limit (${n} ${n === '1' ? 'video' : 'videos'}) has been reached. Please upgrade your plan.`],

  [/^(?:⚠️\s*)?Batas upload video harian\/bulanan Anda \((\d+) video\) untuk paket saat ini telah habis\. Silakan upgrade paket Anda\.?$/, (_m, n) => `Your current plan's daily/monthly video upload limit (${n} ${n === '1' ? 'video' : 'videos'}) has been reached. Please upgrade your plan.`],

  [/^(?:⚠️\s*)?Batas upload video untuk paket Anda \((\d+) video\) telah habis(?:\s+atau terlampaui)?\.?(?:\s+Kuota terpakai: \d+\/\d+\.)?\s*Silakan upgrade paket Anda\.?$/, (_m, n) => `Your plan's video upload limit (${n} ${n === '1' ? 'video' : 'videos'}) has been reached. Please upgrade your plan.`],

  [/^(?:⚠️\s*)?Batas upload harian \((\d+) video\) telah tercapai\. Coba lagi besok\.?$/, (_m, n) => `Daily upload limit (${n} ${n === '1' ? 'video' : 'videos'}) reached. Try again tomorrow.`],

  [/^(?:⚠️\s*)?Batas maksimal channel untuk paket Anda \((\d+) channel\) telah tercapai\. Silakan upgrade paket Anda\.?$/, (_m, n) => `Your plan's maximum channel limit (${n} ${n === '1' ? 'channel' : 'channels'}) has been reached. Please upgrade your plan.`],

  [/^(?:⚠️\s*)?Batas maksimal file di library Anda \((\d+) file\) telah tercapai\. Silakan upgrade paket Anda\.?$/, (_m, n) => `Your library's maximum file limit (${n} ${n === '1' ? 'file' : 'files'}) has been reached. Please upgrade your plan.`],

  [/^(?:⚠️\s*)?Batas maksimal API Key aktif untuk paket Anda \((\d+) key\) telah tercapai\. Silakan upgrade paket Anda\.?$/, (_m, n) => `Your plan's active API key limit (${n} ${n === '1' ? 'key' : 'keys'}) has been reached. Please upgrade your plan.`],

  [/^(?:⚠️\s*)?Batas Lyrics Video \((\d+) video\) untuk paket Anda telah habis\. Silakan upgrade paket Anda\.?$/, (_m, n) => `Your plan's Lyrics Video limit (${n} ${n === '1' ? 'video' : 'videos'}) has been reached. Please upgrade your plan.`],

  // Prefiks error toast dengan pesan dinamis (e.message)

  [/^Gagal membuat invoice: (.+)$/, 'Failed to create invoice: $1'],

  [/^Gagal load stats: (.+)$/, 'Failed to load stats: $1'],

  [/^Gagal menyimpan pengaturan: (.+)$/, 'Failed to save settings: $1'],

  [/^Gagal memuat pengguna: (.+)$/, 'Failed to load users: $1'],

  [/^Gagal mengubah plan: (.+)$/, 'Failed to change plan: $1'],

  [/^Gagal menghapus: (.+)$/, 'Failed to delete: $1'],

  [/^Gagal menyimpan: (.+)$/, 'Failed to save: $1'],

  [/^Gagal mereset: (.+)$/, 'Failed to reset: $1'],

  [/^Tugas gagal: (.+)$/, 'Task failed: $1']

];



window.currentLang = currentLang;

window.__ = function(key) {

  return dictionary[window.currentLang]?.[key] || key;

};

// Global bilingual helper — dipakai oleh semua komponen

// L('teks ID', 'teks EN') → kembalikan sesuai bahasa aktif

window.L = function(id, en) {

  return window.currentLang === 'en' ? en : id;

};



// ===== DOM Translator (live, MutationObserver) =====

// Menerjemahkan text node & atribut (placeholder/title) yang cocok persis.

// Pencocokan penuh menjaga konten dinamis seperti judul video tetap utuh.

const __origText = new Map(); // simpan teks asli agar bisa dipulihkan saat kembali ke Indonesia

const __origAttrs = new Map();

function translatePhrase(txt, language = window.currentLang) {

  const trimmed = txt.trim();

  if (!trimmed) return null;

  const phrases = language === 'en' ? PHRASES_EN : PHRASES_ID;

  if (phrases[trimmed]) return txt.replace(trimmed, phrases[trimmed]);

  if (language === 'en') {

    for (const [re, rep] of PHRASE_REGEX_EN) {

      if (re.test(trimmed)) return txt.replace(trimmed, trimmed.replace(re, rep));

    }

  }

  return null;

}

function translateNode(node) {

  if (node.nodeType === Node.TEXT_NODE) {

    if (!node.nodeValue || !node.nodeValue.trim()) return;

    if (__origText.has(node)) return;

    const parent = node.parentNode;

    if (parent && (parent.tagName === 'SCRIPT' || parent.tagName === 'STYLE')) return;

    const out = translatePhrase(node.nodeValue);

    if (out !== null && out !== node.nodeValue) {

      if (!__origText.has(node)) __origText.set(node, node.nodeValue);

      node.nodeValue = out;

    }

    return;

  }

  if (node.nodeType !== Node.ELEMENT_NODE) return;

  ['placeholder', 'title', 'aria-label'].forEach(attr => {

    if (node.hasAttribute && node.hasAttribute(attr)) {

      const v = node.getAttribute(attr);

      const translated = translatePhrase(v.trim(), window.currentLang);

      if (translated) {

        if (!__origAttrs.has(node)) __origAttrs.set(node, new Map());

        const attrs = __origAttrs.get(node);

        if (!attrs.has(attr)) attrs.set(attr, v);

        node.setAttribute(attr, translated);

      }

    }

  });

  for (const child of node.childNodes) translateNode(child);

}

function restoreI18nDOM() {

  for (const [node, text] of __origText) {

    if (node.isConnected) node.nodeValue = text;

    else __origText.delete(node);

  }

  for (const [node, attrs] of __origAttrs) {

    if (node.isConnected) {

      for (const [attr, value] of attrs) node.setAttribute(attr, value);

    } else {

      __origAttrs.delete(node);

    }

  }

}

let __i18nObserver = null;

function startI18nObserver() {

  if (__i18nObserver) return;

  if (window.currentLang !== 'en') return; // Indonesian is the native UI source language

  let frame = null;

  const queue = new Set();

  __i18nObserver = new MutationObserver(muts => {

    for (const m of muts) {

      if (m.type === 'childList') {

        m.addedNodes.forEach(n => queue.add(n));

      } else if (m.type === 'characterData' && m.target.nodeType === Node.TEXT_NODE) {

        queue.add(m.target);

      }

    }

    if (!frame) {

      frame = requestAnimationFrame(() => {

        frame = null;

        queue.forEach(n => translateNode(n));

        queue.clear();

      });

    }

  });

  __i18nObserver.observe(document.body, { childList: true, subtree: true, characterData: true });

}

function stopI18nObserver() {

  if (__i18nObserver) { __i18nObserver.disconnect(); __i18nObserver = null; }

}

window.applyI18nDOM = function() {

  // Set atribut lang di <html> agar native date/time picker (nama bulan, AM/PM,

  // format) mengikuti bahasa aktif. 'id' → Bahasa Indonesia, 'en' → English.

  document.documentElement.lang = window.currentLang === 'en' ? 'en' : 'id';

  stopI18nObserver();

  restoreI18nDOM();

  if (window.currentLang === 'en') {

    translateNode(document.body);

    startI18nObserver();

  }

};





// Validate user session

const sessionToken = localStorage.getItem('flowra_session_token');

if (!sessionToken && !window.location.pathname.includes('login')) {

  window.location.href = basePath + 'login';

}



// ===== HTTP helper =====

async function api(path, opts = {}) {

  const method = (opts.method || 'GET').toUpperCase();

  const routeScoped = opts.routeScoped !== false && method === 'GET' && appInitialized;

  const requestRouteVersion = routeVersion;

  const controller = new AbortController();

  const timeoutId = setTimeout(() => controller.abort('timeout'), opts.timeout || 20000);

  const externalSignal = opts.signal;

  const abortFromExternal = () => controller.abort(externalSignal.reason);

  if (externalSignal) {

    if (externalSignal.aborted) abortFromExternal();

    else externalSignal.addEventListener('abort', abortFromExternal, { once: true });

  }

  if (routeScoped) routeRequests.add(controller);

  const token = localStorage.getItem('flowra_session_token');

  const isFormData = typeof FormData !== 'undefined' && opts.body instanceof FormData;

  const headers = {

    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),

    'Authorization': token ? 'Bearer ' + token : '',

    ...opts.headers

  };



  let res;

  try {

    res = await fetch(API + path, {

      ...opts,

      headers,

      signal: controller.signal,

      body: isFormData ? opts.body : (opts.body && typeof opts.body !== 'string' ? JSON.stringify(opts.body) : opts.body)

    });

  } catch (error) {

    if (controller.signal.aborted) {

      const abortErr = new Error(requestRouteVersion !== routeVersion ? 'Route changed' : 'Request timeout. Silakan coba lagi.');

      abortErr.name = 'AbortError';

      abortErr.isRouteChanged = requestRouteVersion !== routeVersion;

      throw abortErr;

    }

    throw error;

  } finally {

    clearTimeout(timeoutId);

    routeRequests.delete(controller);

    if (externalSignal) externalSignal.removeEventListener('abort', abortFromExternal);

  }



  if (routeScoped && requestRouteVersion !== routeVersion) {

    const abortErr = new Error('Route changed');

    abortErr.name = 'AbortError';

    abortErr.isRouteChanged = true;

    throw abortErr;

  }



  if (res.status === 401) {

    localStorage.removeItem('flowra_session_token');

    localStorage.removeItem('flowra_user');

    window.location.href = basePath + 'login';

    return;

  }



  if (!res.ok) {

    const err = await res.json().catch(() => ({ error: res.statusText }));

    throw new Error(extractError(err));

  }

  return res.json();

}



// Ekstrak pesan error dari kedua bentuk respons backend:

//  - { error: "pesan" }                (string)

//  - { success:false, error:{ message } } (objek)

function extractError(err) {

  let msg = 'Request gagal';

  if (!err) msg = 'Request gagal';

  else if (typeof err === 'string') msg = err;

  else if (typeof err.error === 'string') msg = err.error;

  else if (err.error && typeof err.error === 'object' && err.error.message) msg = err.error.message;

  else if (typeof err.message === 'string') msg = err.message;



  // Bersihkan karakter emoji jika ada di awal pesan

  if (typeof cleanToastMessage === 'function') {

    msg = cleanToastMessage(msg);

  }



  if (window.currentLang === 'en' && typeof translatePhrase === 'function') {

    const translated = translatePhrase(msg, 'en');

    if (translated) return translated;

  }

  return msg;

}

window.extractError = extractError;



function apiUpload(path, formData, onProgress, options = {}) {

  let xhrRef;

  const p = new Promise((resolve, reject) => {

    const xhr = new XMLHttpRequest();

    xhrRef = xhr;

    if (options && typeof options.onInit === 'function') {

      try { options.onInit(xhr); } catch (_) {}

    }

    const token = localStorage.getItem('flowra_session_token');

    xhr.open('POST', API + path);

    if (token) xhr.setRequestHeader('Authorization', 'Bearer ' + token);

    xhr.upload.addEventListener('progress', (event) => {

      if (event.lengthComputable && onProgress) onProgress(event.loaded, event.total);

    });

    xhr.addEventListener('load', () => {

      let result;

      try { result = xhr.responseText ? JSON.parse(xhr.responseText) : {}; } catch (_) { result = {}; }

      if (xhr.status === 401) {

        localStorage.removeItem('flowra_session_token');

        localStorage.removeItem('flowra_user');

        window.location.href = basePath + 'login';

        reject(new Error('Sesi tidak valid'));

        return;

      }

      if (xhr.status < 200 || xhr.status >= 300) {

        reject(new Error(extractError(result) || 'Upload gagal'));

        return;

      }

      resolve(result);

    });

    xhr.addEventListener('error', () => reject(new Error('Upload gagal')));

    xhr.addEventListener('abort', () => reject(new Error('Upload dibatalkan')));

    xhr.send(formData);

  });

  p.xhr = xhrRef;

  p.abort = () => { if (xhrRef) xhrRef.abort(); };

  return p;

}



// ===== Toast (custom, dengan ikon & close button) =====

const TOAST_ICONS = {

  info: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="M12 10v6M12 7h.01"></path></svg>',

  success: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="m8 12 2.5 2.5L16 9"></path></svg>',

  error: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="m9 9 6 6M15 9l-6 6"></path></svg>',

  warning: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 9 16H3L12 3Z"></path><path d="M12 9v4M12 16h.01"></path></svg>'

};



function cleanToastMessage(message) {
  let str = String(message || '')
    .replace(/^(?:[\u{1F300}-\u{1FAFF}]|[\u2600-\u27BF]|[\uFE0F]|\s)+/gu, '')
    .trim();

  // Mask sensitive credentials and translate arcane OAuth/server errors
  if (/unauthorized_client|invalid_grant|refresh_token.*failed/i.test(str)) {
    return window.L
      ? window.L('Sesi YouTube kedaluwarsa. Silakan hubungkan ulang saluran di menu Saluran.', 'YouTube session expired. Please reconnect channel in Channels.')
      : 'Sesi YouTube kedaluwarsa. Silakan hubungkan ulang saluran di menu Saluran.';
  }
  if (/FLOWRA_ENC_KEY|FLOWRA_MEDIA_SECRET|token_encryption_key/i.test(str)) {
    return window.L
      ? window.L('Gangguan enkripsi internal sistem.', 'Internal system encryption error.')
      : 'Gangguan enkripsi internal sistem.';
  }
  if (/client_secret\.json/i.test(str)) {
    return window.L
      ? window.L('Kredensial saluran YouTube belum terkonfigurasi di server.', 'YouTube channel credentials are not configured on server.')
      : 'Kredensial saluran YouTube belum terkonfigurasi di server.';
  }
  if (/quotaExceeded|uploadLimitExceeded/i.test(str)) {
    return window.L
      ? window.L('Batas kuota harian YouTube API telah tercapai.', 'Daily YouTube API quota limit reached.')
      : 'Batas kuota harian YouTube API telah tercapai.';
  }

  // Mask absolute paths and hex secrets
  str = str
    .replace(/\/var\/www\/html\/[^\s:]+/g, '[APP_DIR]')
    .replace(/FLOWRA_[A-Z_]+=[^\s]+/g, '[REDACTED]')
    .replace(/([a-f0-9]{32,64})/gi, '[REDACTED_HASH]');

  return str;
}



function toast(message, type = 'info') {

  if (!message) return;

  const msgStr = String(message);

  // Jangan pernah tampilkan sinyal abort/route-changed ke user toast

  if (

    msgStr.includes('Route changed') ||

    msgStr.includes('AbortError') ||

    msgStr.includes('The user aborted a request') ||

    msgStr.includes('The operation was aborted')

  ) {

    return;

  }



  const root = document.getElementById('toastRoot');

  if (!root) return;



  // Batasi maksimal 3 toast bersamaan agar layar mobile tidak tertutup

  const existingToasts = root.querySelectorAll('.toast');

  if (existingToasts.length >= 3) {

    existingToasts[0].remove();

  }



  const el = document.createElement('div');

  el.className = 'toast ' + type;

  el.innerHTML = `

    <span class="toast-icon">${TOAST_ICONS[type] || TOAST_ICONS.info}</span>

    <span class="toast-text">${escapeHtml(cleanToastMessage(message))}</span>

    <button class="toast-close" aria-label="Tutup">×</button>

  `;

  root.appendChild(el);



  const close = () => {

    el.classList.add('toast-out');

    setTimeout(() => el.remove(), 300);

  };

  el.querySelector('.toast-close').addEventListener('click', close);

  setTimeout(close, 4500);

}



// ===== Toast AI Usage (bilingual di DOM, tanpa window.__) =====

function toastAiUsage(message, usage) {

  const usageStr = usage ? ` | AI: ${usage.ai_used}/${usage.ai_limit === -1 ? '∞' : usage.ai_limit}` : '';

  let enText = null;

  if (typeof PHRASES_EN !== 'undefined') {

    const trimmed = message.trim();

    const lookup = trimmed.endsWith('.') || trimmed.endsWith('!') ? trimmed : trimmed + '.';

    if (PHRASES_EN[lookup]) {

      enText = PHRASES_EN[lookup];

    } else if (PHRASES_EN[trimmed]) {

      enText = PHRASES_EN[trimmed];

    } else {

      for (const [re, rep] of (typeof PHRASE_REGEX_EN !== 'undefined' ? PHRASE_REGEX_EN : [])) {

        if (re.test(trimmed)) { enText = trimmed.replace(re, rep); break; }

      }

    }

  }

  const isEn = (typeof window !== 'undefined' && window.currentLang === 'en');

  const displayText = (isEn && enText) ? enText : message;



  const root = document.getElementById('toastRoot');

  const el = document.createElement('div');

  el.className = 'toast success';

  el.innerHTML = `<span class="toast-icon">${TOAST_ICONS.success}</span>

    <span class="toast-text">${escapeHtml(cleanToastMessage(displayText) + usageStr)}</span>

    <button class="toast-close" aria-label="Tutup">×</button>`;

  root.appendChild(el);

  const close = () => { el.classList.add('toast-out'); setTimeout(() => el.remove(), 300); };

  el.querySelector('.toast-close').addEventListener('click', close);

  setTimeout(close, 4500);

}



// ===== Confirm Dialog (async, custom modal) =====

function confirmDialog(message, opts = {}) {

  const defCancel = typeof window.L === 'function' ? window.L('Batal', 'Cancel') : 'Batal';
  const defConfirm = typeof window.L === 'function' ? window.L('Konfirmasi', 'Confirm') : 'Konfirmasi';
  const { title = 'Konfirmasi', confirmText = defConfirm, cancelText = defCancel, danger = false, html = false } = opts;

  return new Promise((resolve) => {

    const root = document.getElementById('modalRoot');

    const overlay = document.createElement('div');

    overlay.className = 'modal-overlay';
    overlay.style.zIndex = '10050';

    overlay.innerHTML = `

      <div class="modal" style="max-width:420px" role="dialog" aria-modal="true">

        <div class="modal-header">

          <h2 class="modal-title">${escapeHtml(title)}</h2>

          <button class="modal-close" data-cancel aria-label="Tutup">&times;</button>

        </div>

        <div class="modal-body">

          <div class="confirm-message">${html ? message : escapeHtml(message)}</div>

        </div>

        <div class="modal-footer">

          <button class="btn" data-cancel>${escapeHtml(cancelText)}</button>

          <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-confirm>${escapeHtml(confirmText)}</button>

        </div>

      </div>

    `;

    const done = (val) => { closeAccessibleModal(overlay); resolve(val); };

    overlay.addEventListener('click', (e) => {

      if (e.target === overlay || e.target.dataset.cancel !== undefined) done(false);

      else if (e.target.dataset.confirm !== undefined) done(true);

    });

    root.appendChild(overlay);

    setupAccessibleModal(overlay, { onEscape: () => done(false) });

    setTimeout(() => overlay.querySelector('[data-confirm]').focus(), 50);

  });

}



// ===== Prompt Dialog (async, custom modal dengan input) =====

function promptDialog(message, opts = {}) {

  const defCancel = typeof window.L === 'function' ? window.L('Batal', 'Cancel') : 'Batal';
  const defConfirm = typeof window.L === 'function' ? window.L('Simpan', 'Save') : 'Simpan';
  const { defaultValue = '', placeholder = '', title = 'Input', confirmText = defConfirm, cancelText = defCancel } = opts;

  return new Promise((resolve) => {

    const root = document.getElementById('modalRoot');

    const overlay = document.createElement('div');

    overlay.className = 'modal-overlay';
    overlay.style.zIndex = '10050';

    overlay.innerHTML = `

      <div class="modal" style="max-width:420px" role="dialog" aria-modal="true">

        <div class="modal-header">

          <h2 class="modal-title">${escapeHtml(title)}</h2>

          <button class="modal-close" data-cancel aria-label="Tutup">&times;</button>

        </div>

        <div class="modal-body">

          <div class="confirm-message" style="margin-bottom:12px">${escapeHtml(message)}</div>

          <input class="input" id="promptInput" value="${escapeHtml(defaultValue)}" placeholder="${escapeHtml(placeholder)}">

        </div>

        <div class="modal-footer">

          <button class="btn" data-cancel>${escapeHtml(cancelText)}</button>

          <button class="btn btn-primary" data-confirm>${escapeHtml(confirmText)}</button>

        </div>

      </div>

    `;

    const input = overlay.querySelector('#promptInput');

    const submit = () => { const v = input.value.trim(); closeAccessibleModal(overlay); resolve(v || null); };

    const cancel = () => { closeAccessibleModal(overlay); resolve(null); };

    overlay.addEventListener('click', (e) => {

      if (e.target === overlay || e.target.dataset.cancel !== undefined) cancel();

      else if (e.target.dataset.confirm !== undefined) submit();

    });

    input.addEventListener('keydown', (e) => {

      if (e.key === 'Enter') { e.preventDefault(); submit(); }

      else if (e.key === 'Escape') cancel();

    });

    root.appendChild(overlay);

    setupAccessibleModal(overlay, { onEscape: cancel });

    setTimeout(() => { input.focus(); input.select(); }, 50);

  });

}

window.confirmDialog = confirmDialog;
window.promptDialog = promptDialog;



// ===== Modal =====

const FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';



function setupAccessibleModal(overlay, options = {}) {

  const dialog = overlay.querySelector('.modal');

  const title = overlay.querySelector('.modal-title');

  const previouslyFocused = document.activeElement;

  if (!dialog) return;

  dialog.setAttribute('role', 'dialog');

  dialog.setAttribute('aria-modal', 'true');

  dialog.setAttribute('tabindex', '-1');

  if (title) {

    title.id = title.id || 'modal-title-' + Date.now();

    dialog.setAttribute('aria-labelledby', title.id);

  }



  const keyHandler = (event) => {

    if (document.querySelector('#modalRoot .modal-overlay:last-child') !== overlay) return;

    if (event.key === 'Escape') {

      event.preventDefault();

      (options.onEscape || (() => closeAccessibleModal(overlay)))();

      return;

    }

    if (event.key !== 'Tab') return;

    const focusable = Array.from(dialog.querySelectorAll(FOCUSABLE_SELECTOR)).filter(el => el.offsetParent !== null);

    if (!focusable.length) {

      event.preventDefault();

      dialog.focus();

      return;

    }

    const first = focusable[0];

    const last = focusable[focusable.length - 1];

    if (event.shiftKey && document.activeElement === first) {

      event.preventDefault();

      last.focus();

    } else if (!event.shiftKey && document.activeElement === last) {

      event.preventDefault();

      first.focus();

    }

  };

  document.addEventListener('keydown', keyHandler);

  overlay._modalCleanup = () => {

    document.removeEventListener('keydown', keyHandler);

    if (previouslyFocused && previouslyFocused.isConnected) previouslyFocused.focus();

  };

}



function closeAccessibleModal(overlay) {

  if (!overlay || !overlay.parentNode) return;

  overlay.remove();

  if (overlay._modalCleanup) overlay._modalCleanup();

  flushPendingSocketRefresh();

}



// ============================================================

// Universal Custom Select Engine (v2)

// Transforms all <select class="select"> across Flowra into

// themed dark glassmorphism dropdowns with full two-way binding.

// ============================================================

function enhanceSelect(selectEl) {

  if (!selectEl || selectEl.dataset.customEnhanced === 'true') return;

  if (selectEl.dataset.noCustom !== undefined || selectEl.dataset.noCustomSelect !== undefined) return;

  if (!selectEl.parentNode) return;



  selectEl.dataset.customEnhanced = 'true';

  selectEl.classList.add('select-replaced');



  const container = document.createElement('div');

  container.className = 'custom-select-container';

  selectEl._customSelectWrapper = container;



  if (selectEl.classList.contains('select-sm') || selectEl.classList.contains('btn-sm')) {

    container.classList.add('custom-select-sm');

  }

  if (selectEl.style.width === 'auto' || selectEl.style.minWidth || selectEl.classList.contains('custom-select-inline')) {

    container.classList.add('custom-select-inline');

  }



  if (selectEl.style.width && selectEl.style.width !== '100%') container.style.width = selectEl.style.width;

  if (selectEl.style.minWidth) container.style.minWidth = selectEl.style.minWidth;

  if (selectEl.style.maxWidth) container.style.maxWidth = selectEl.style.maxWidth;

  if (selectEl.style.flex) container.style.flex = selectEl.style.flex;

  if (selectEl.style.marginLeft) container.style.marginLeft = selectEl.style.marginLeft;

  if (selectEl.style.marginRight) container.style.marginRight = selectEl.style.marginRight;



  const trigger = document.createElement('button');

  trigger.type = 'button';

  trigger.className = 'custom-select-trigger';

  if (selectEl.title) trigger.title = selectEl.title;

  if (selectEl.getAttribute('aria-label')) trigger.setAttribute('aria-label', selectEl.getAttribute('aria-label'));

  if (selectEl.disabled) trigger.disabled = true;



  const label = document.createElement('span');

  label.className = 'custom-select-label';

  trigger.appendChild(label);



  const menu = document.createElement('div');

  menu.className = 'custom-select-menu';

  if (selectEl.classList.contains('align-right')) {

    menu.classList.add('align-right');

  }



  container.appendChild(trigger);

  container.appendChild(menu);



  selectEl.parentNode.insertBefore(container, selectEl.nextSibling);



  function syncOptions() {

    menu.innerHTML = '';

    const options = Array.from(selectEl.options);

    let selectedOption = null;



    options.forEach(opt => {

      const optEl = document.createElement('div');

      optEl.className = 'custom-select-option';

      if (opt.selected) {

        optEl.classList.add('selected');

        selectedOption = opt;

      }

      if (opt.disabled) optEl.classList.add('disabled');

      optEl.dataset.value = opt.value;



      const span = document.createElement('span');

      span.textContent = opt.textContent;

      optEl.appendChild(span);



      optEl.addEventListener('click', (e) => {

        e.stopPropagation();

        if (opt.disabled) return;

        selectEl.value = opt.value;

        label.textContent = opt.textContent;

        if (!opt.value) {

          label.classList.add('placeholder');

        } else {

          label.classList.remove('placeholder');

        }

        menu.querySelectorAll('.custom-select-option').forEach(o => o.classList.remove('selected'));

        optEl.classList.add('selected');

        container.classList.remove('open');

        selectEl.dispatchEvent(new Event('change', { bubbles: true }));

        selectEl.dispatchEvent(new Event('input', { bubbles: true }));

      });



      menu.appendChild(optEl);

    });



    if (!selectedOption && options.length > 0) {

      const selIdx = selectEl.selectedIndex >= 0 ? selectEl.selectedIndex : 0;

      selectedOption = options[selIdx] || options[0];

      if (menu.children[selIdx]) menu.children[selIdx].classList.add('selected');

    }



    label.textContent = selectedOption ? selectedOption.textContent : (selectEl.getAttribute('placeholder') || '');

    if (selectedOption && !selectedOption.value) {

      label.classList.add('placeholder');

    } else {

      label.classList.remove('placeholder');

    }

    trigger.disabled = selectEl.disabled;

  }



  syncOptions();



  trigger.addEventListener('click', (e) => {

    e.stopPropagation();

    if (trigger.disabled) return;

    const wasOpen = container.classList.contains('open');

    if (typeof closeAllTbMenus === 'function') closeAllTbMenus();

    document.querySelectorAll('.custom-select-container.open').forEach(c => c.classList.remove('open'));

    if (!wasOpen) {

      const rect = container.getBoundingClientRect();

      const spaceBelow = window.innerHeight - rect.bottom;

      const spaceAbove = rect.top;

      if (spaceBelow < 240 && spaceAbove > spaceBelow) {

        menu.classList.add('open-upwards');

      } else {

        menu.classList.remove('open-upwards');

      }

      container.classList.add('open');

    }

  });



  const obs = new MutationObserver(() => {

    syncOptions();

  });

  obs.observe(selectEl, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'selected'] });



  selectEl.addEventListener('change', () => {

    const selectedOpt = selectEl.options[selectEl.selectedIndex];

    if (selectedOpt) {

      label.textContent = selectedOpt.textContent;

      if (!selectedOpt.value) label.classList.add('placeholder');

      else label.classList.remove('placeholder');

      menu.querySelectorAll('.custom-select-option').forEach(o => {

        if (o.dataset.value === selectedOpt.value) {

          o.classList.add('selected');

        } else {

          o.classList.remove('selected');

        }

      });

    }

  });



  try {

    const origValDesc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');

    if (origValDesc && origValDesc.set) {

      Object.defineProperty(selectEl, 'value', {

        get() { return origValDesc.get.call(this); },

        set(val) {

          origValDesc.set.call(this, val);

          const selectedOpt = this.options[this.selectedIndex];

          if (selectedOpt) {

            label.textContent = selectedOpt.textContent;

            if (!selectedOpt.value) label.classList.add('placeholder');

            else label.classList.remove('placeholder');

            menu.querySelectorAll('.custom-select-option').forEach(o => {

              if (o.dataset.value === selectedOpt.value) {

                o.classList.add('selected');

              } else {

                o.classList.remove('selected');

              }

            });

          }

        },

        configurable: true

      });

    }

    const origIdxDesc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'selectedIndex');

    if (origIdxDesc && origIdxDesc.set) {

      Object.defineProperty(selectEl, 'selectedIndex', {

        get() { return origIdxDesc.get.call(this); },

        set(idx) {

          origIdxDesc.set.call(this, idx);

          const selectedOpt = this.options[idx];

          if (selectedOpt) {

            label.textContent = selectedOpt.textContent;

            if (!selectedOpt.value) label.classList.add('placeholder');

            else label.classList.remove('placeholder');

            menu.querySelectorAll('.custom-select-option').forEach(o => {

              if (o.dataset.value === selectedOpt.value) {

                o.classList.add('selected');

              } else {

                o.classList.remove('selected');

              }

            });

          }

        },

        configurable: true

      });

    }

  } catch (_) {}

}



function enhanceAllSelects(root = document) {

  if (!root || !root.querySelectorAll) return;

  const list = root.querySelectorAll('select.select:not([data-custom-enhanced="true"])');

  list.forEach(enhanceSelect);

}



window.enhanceSelect = enhanceSelect;

window.enhanceAllSelects = enhanceAllSelects;



// Global MutationObserver to automatically enhance any dynamically added <select class="select">

let _pendingSelectEnhance = false;

function scheduleBatchEnhanceSelects() {

  if (_pendingSelectEnhance) return;

  _pendingSelectEnhance = true;

  requestAnimationFrame(() => {

    _pendingSelectEnhance = false;

    const view = document.getElementById('view');

    enhanceAllSelects(view || document.body);

  });

}



const selectBodyObserver = new MutationObserver((mutations) => {

  let hasNewSelect = false;

  for (let mIdx = 0; mIdx < mutations.length; mIdx++) {

    const m = mutations[mIdx];

    if (m.addedNodes && m.addedNodes.length > 0) {

      for (let i = 0; i < m.addedNodes.length; i++) {

        const node = m.addedNodes[i];

        if (node.nodeType === 1) {

          if (node.tagName === 'SELECT' && node.classList.contains('select')) {

            hasNewSelect = true;

            break;

          } else if (node.getElementsByTagName && node.getElementsByTagName('select').length > 0) {

            hasNewSelect = true;

            break;

          }

        }

      }

    }

    if (m.removedNodes && m.removedNodes.length > 0) {

      for (let i = 0; i < m.removedNodes.length; i++) {

        const node = m.removedNodes[i];

        if (node.nodeType === 1 && node._customSelectWrapper && node._customSelectWrapper.parentNode) {

          node._customSelectWrapper.parentNode.removeChild(node._customSelectWrapper);

        }

      }

    }

    if (hasNewSelect) break;

  }

  if (hasNewSelect) {

    scheduleBatchEnhanceSelects();

  }

});



document.addEventListener('click', (e) => {

  if (!e.target?.closest?.('.custom-select-container')) {

    document.querySelectorAll('.custom-select-container.open').forEach(c => c.classList.remove('open'));

  }

});



document.addEventListener('keydown', (e) => {

  if (e.key === 'Escape') {

    document.querySelectorAll('.custom-select-container.open').forEach(c => c.classList.remove('open'));

  }

});



// Helper: Penanda geser (scroll affordance & smooth edge indicators) untuk seg-tabs

window.setupScrollHints = function(wrapEl, tabsEl) {

  if (typeof wrapEl === 'string') wrapEl = document.getElementById(wrapEl);

  if (typeof tabsEl === 'string') tabsEl = document.getElementById(tabsEl);

  if (!wrapEl || !tabsEl) return;



  const prevBtn = wrapEl.querySelector('.seg-scroll-prev');

  const nextBtn = wrapEl.querySelector('.seg-scroll-next');



  function update() {

    const scrollLeft = tabsEl.scrollLeft;

    const maxScroll = Math.max(0, tabsEl.scrollWidth - tabsEl.clientWidth);

    const canLeft = scrollLeft > 6;

    const canRight = maxScroll - scrollLeft > 6;



    wrapEl.classList.toggle('can-scroll-left', canLeft);

    wrapEl.classList.toggle('can-scroll-right', canRight);

  }



  tabsEl.addEventListener('scroll', update, { passive: true });

  window.addEventListener('resize', update, { passive: true });



  if (prevBtn) {

    prevBtn.addEventListener('click', (e) => {

      e.preventDefault();

      tabsEl.scrollBy({ left: -160, behavior: 'smooth' });

    });

  }

  if (nextBtn) {

    nextBtn.addEventListener('click', (e) => {

      e.preventDefault();

      tabsEl.scrollBy({ left: 160, behavior: 'smooth' });

    });

  }



  tabsEl.addEventListener('click', (e) => {

    const tab = e.target?.closest?.('.seg-tab');

    if (tab) {

      setTimeout(() => {

        const tabLeft = tab.offsetLeft;

        const tabWidth = tab.offsetWidth;

        const tabsWidth = tabsEl.clientWidth;

        const targetScroll = tabLeft - (tabsWidth / 2) + (tabWidth / 2);

        tabsEl.scrollTo({ left: targetScroll, behavior: 'smooth' });

      }, 50);

    }

  });



  setTimeout(update, 60);

  setTimeout(update, 250);

  setTimeout(update, 600);

};



// Global Help Tooltip Position Clamping & Touch Handler

function clampTipPopover(tip) {

  const pop = tip.querySelector('.tip-popover');

  if (!pop) return;

  pop.style.left = '50%';

  pop.style.transform = 'translateX(-50%)';

  requestAnimationFrame(() => {

    const rect = pop.getBoundingClientRect();

    const modal = tip.closest('.modal') || document.body;

    const boundary = modal.getBoundingClientRect();

    const pad = 12;



    if (rect.right > boundary.right - pad) {

      const overflow = rect.right - (boundary.right - pad);

      pop.style.left = `calc(50% - ${overflow}px)`;

    } else if (rect.left < boundary.left + pad) {

      const underflow = (boundary.left + pad) - rect.left;

      pop.style.left = `calc(50% + ${underflow}px)`;

    }

  });

}



document.addEventListener('mouseenter', (e) => {

  const tip = e.target.closest?.('.help-tip');

  if (tip) clampTipPopover(tip);

}, true);



document.addEventListener('click', (e) => {

  const tip = e.target?.closest?.('.help-tip');

  if (tip) {

    e.preventDefault();

    e.stopPropagation();

    const isActive = tip.classList.contains('active');

    document.querySelectorAll('.help-tip.active').forEach(el => el.classList.remove('active'));

    if (!isActive) {

      tip.classList.add('active');

      clampTipPopover(tip);

    }

  } else {

    document.querySelectorAll('.help-tip.active').forEach(el => el.classList.remove('active'));

  }

});



// Helper: Watermark Controls interaktif dengan 3x3 Position Pad, range sliders, Quick Presets & Live Preview

window.bindWatermarkControls = function(modal, prefix, defaultRatio = 'landscape') {

  const check = modal.querySelector(`#${prefix}WmCheck`);

  const options = modal.querySelector(`#${prefix}WmOptions`);

  const fileSelect = modal.querySelector(`#${prefix}WmFile`);

  const opacityInput = modal.querySelector(`#${prefix}WmOpacity`);

  const opacityVal = modal.querySelector(`#${prefix}WmOpacityVal`);

  const sizeInput = modal.querySelector(`#${prefix}WmSize`);

  const sizeVal = modal.querySelector(`#${prefix}WmSizeVal`);

  const marginInput = modal.querySelector(`#${prefix}WmMargin`);

  const marginBadge = modal.querySelector(`#${prefix}WmMarginBadge`);

  const posHidden = modal.querySelector(`#${prefix}WmPosition`);

  const posPad = modal.querySelector(`#${prefix}WmPosPad`);

  const posLabel = modal.querySelector(`#${prefix}WmPosLabel`);



  const previewViewport = modal.querySelector(`#${prefix}WmPreviewViewport`);

  const previewScreen = modal.querySelector(`#${prefix}WmPreviewScreen`);

  const previewItem = modal.querySelector(`#${prefix}WmPreviewItem`);

  const ratioToggles = modal.querySelector(`#${prefix}WmRatioToggles`);

  const presetBar = modal.querySelector(`#${prefix}WmPresetBar`);



  let currentRatio = defaultRatio; // 'landscape' (16:9) or 'shorts' (9:16)



  const POS_NAMES = {

    topleft: window.L('Kiri Atas', 'Top Left'),

    topcenter: window.L('Tengah Atas', 'Top Center'),

    topright: window.L('Kanan Atas', 'Top Right'),

    centerleft: window.L('Kiri Tengah', 'Center Left'),

    center: window.L('Tengah', 'Center'),

    centerright: window.L('Kanan Tengah', 'Center Right'),

    bottomleft: window.L('Kiri Bawah', 'Bottom Left'),

    bottomcenter: window.L('Tengah Bawah', 'Bottom Center'),

    bottomright: window.L('Kanan Bawah', 'Bottom Right')

  };



  const PRESETS = {

    'clean-corner': { pos: 'bottomright', size: 18, opacity: 85, margin: 24 },

    'tiktok-safe': { pos: 'topright', size: 18, opacity: 80, margin: 45 },

    'center-protect': { pos: 'center', size: 35, opacity: 25, margin: 0 },

    'subtle-corner': { pos: 'bottomleft', size: 12, opacity: 60, margin: 20 }

  };



  function updatePreview() {

    if (!previewItem || !previewScreen) return;

    const pos = (posHidden?.value) || 'topright';

    const size = parseInt(sizeInput?.value || 25, 10);

    const opacity = parseInt(opacityInput?.value || 80, 10);

    const margin = parseInt(marginInput?.value || 20, 10);



    const isShorts = currentRatio === 'shorts';

    const screenRect = previewScreen.getBoundingClientRect();

    const screenWidth = screenRect.width > 0 ? screenRect.width : (isShorts ? 140 : 250);

    const screenHeight = screenRect.height > 0 ? screenRect.height : (isShorts ? 249 : 141);

    const baseVideoDim = isShorts ? 1080 : 1920;

    const scale = screenWidth / baseVideoDim;



    // Margin preview proporsional dengan skala video

    const pMargin = Math.max(2, Math.round(margin * scale));

    const maxAvailW = Math.max(16, screenWidth - pMargin * 2);

    const maxAvailH = Math.max(12, screenHeight - pMargin * 2);



    let pWidth, pHeight;



    if (previewItem._hasImage && previewItem._naturalWidth && previewItem._naturalHeight) {

      const nw = previewItem._naturalWidth;

      const nh = previewItem._naturalHeight;

      const realWmW = nw * (size / 100);

      const realWmH = nh * (size / 100);



      pWidth = Math.max(14, Math.round(realWmW * scale));

      pHeight = Math.max(10, Math.round(realWmH * scale));



      // Proteksi anti-overflow: jangan tembus batas aman preview

      if (pWidth > maxAvailW) {

        const factor = maxAvailW / pWidth;

        pWidth = maxAvailW;

        pHeight = Math.max(8, Math.round(pHeight * factor));

      }

      if (pHeight > maxAvailH) {

        const factor = maxAvailH / pHeight;

        pHeight = maxAvailH;

        pWidth = Math.max(8, Math.round(pWidth * factor));

      }

    } else {

      // Fallback chip bila belum ada gambar

      pWidth = Math.min(maxAvailW, Math.max(24, Math.round(screenWidth * (size / 100) * 0.45)));

      pHeight = Math.min(maxAvailH, Math.max(14, Math.round(pWidth * 0.5)));

    }



    // Pastikan margin tidak menyebabkan clipping pada resolusi apapun

    const safeMarginX = Math.max(2, Math.min(pMargin, Math.floor((screenWidth - pWidth) / 2)));

    const safeMarginY = Math.max(2, Math.min(pMargin, Math.floor((screenHeight - pHeight) / 2)));



    previewItem.style.width = pWidth + 'px';

    previewItem.style.height = pHeight + 'px';

    previewItem.style.maxWidth = maxAvailW + 'px';

    previewItem.style.maxHeight = maxAvailH + 'px';

    previewItem.style.opacity = (opacity / 100).toString();



    // Reset posisi koordinat

    previewItem.style.top = 'auto';

    previewItem.style.bottom = 'auto';

    previewItem.style.left = 'auto';

    previewItem.style.right = 'auto';

    previewItem.style.transform = 'none';



    // Anti-overflow Anchor Koordinat dengan margin aman

    switch (pos) {

      case 'topleft':

        previewItem.style.top = safeMarginY + 'px';

        previewItem.style.left = safeMarginX + 'px';

        break;

      case 'topcenter':

        previewItem.style.top = safeMarginY + 'px';

        previewItem.style.left = '50%';

        previewItem.style.transform = 'translateX(-50%)';

        break;

      case 'topright':

        previewItem.style.top = safeMarginY + 'px';

        previewItem.style.right = safeMarginX + 'px';

        break;

      case 'centerleft':

        previewItem.style.top = '50%';

        previewItem.style.left = safeMarginX + 'px';

        previewItem.style.transform = 'translateY(-50%)';

        break;

      case 'center':

        previewItem.style.top = '50%';

        previewItem.style.left = '50%';

        previewItem.style.transform = 'translate(-50%, -50%)';

        break;

      case 'centerright':

        previewItem.style.top = '50%';

        previewItem.style.right = safeMarginX + 'px';

        previewItem.style.transform = 'translateY(-50%)';

        break;

      case 'bottomleft':

        previewItem.style.bottom = safeMarginY + 'px';

        previewItem.style.left = safeMarginX + 'px';

        break;

      case 'bottomcenter':

        previewItem.style.bottom = safeMarginY + 'px';

        previewItem.style.left = '50%';

        previewItem.style.transform = 'translateX(-50%)';

        break;

      case 'bottomright':

      default:

        previewItem.style.bottom = safeMarginY + 'px';

        previewItem.style.right = safeMarginX + 'px';

        break;

    }

  }



  function updateWatermarkGraphic() {

    if (!previewItem) return;

    const selectedOpt = fileSelect?.selectedOptions?.[0];

    let rel = selectedOpt?.dataset?.rel || '';

    const fileVal = fileSelect ? fileSelect.value : '';



    if (!rel && fileVal) {

      if (fileVal.includes('watermarks/')) {

        rel = 'watermarks/' + fileVal.split('watermarks/').pop().replace(/^[\\\/]+/, '');

      } else {

        rel = 'watermarks/' + fileVal.replace(/^[\\\/]+/, '').replace(/^data[\\\/]+/, '');

      }

    }



    if (rel) {

      const cleanRel = rel.replace(/^data[\\\/]+/, '').replace(/^[\\\/]+/, '');

      const encodedRel = 'data/' + cleanRel.split('/').map(encodeURIComponent).join('/');

      const src = window.dataUrl ? window.dataUrl(encodedRel) : ('/' + encodedRel);



      const img = new Image();

      img.onload = () => {

        previewItem.innerHTML = '';

        img.alt = 'Watermark';

        img.style.width = '100%';

        img.style.height = '100%';

        img.style.objectFit = 'contain';

        img.style.pointerEvents = 'none';

        img.style.display = 'block';

        previewItem.appendChild(img);

        previewItem._naturalWidth = img.naturalWidth || 120;

        previewItem._naturalHeight = img.naturalHeight || 80;

        previewItem._hasImage = true;

        updatePreview();

      };

      img.onerror = () => {

        previewItem.innerHTML = '<span class="wm-fallback-tag">WM</span>';

        previewItem._hasImage = false;

        previewItem._naturalWidth = 0;

        previewItem._naturalHeight = 0;

        updatePreview();

      };

      img.src = src;

    } else {

      previewItem.innerHTML = '<span class="wm-fallback-tag">WM</span>';

      previewItem._hasImage = false;

      previewItem._naturalWidth = 0;

      previewItem._naturalHeight = 0;

      updatePreview();

    }

  }



  if (check && options) {

    check.addEventListener('change', (e) => {

      options.style.display = e.target.checked ? 'flex' : 'none';

      if (e.target.checked) {

        setTimeout(updatePreview, 50);

      }

    });

  }



  if (fileSelect) {

    fileSelect.addEventListener('change', updateWatermarkGraphic);

  }



  if (opacityInput && opacityVal) {

    opacityInput.addEventListener('input', (e) => {

      opacityVal.textContent = e.target.value + '%';

      updatePreview();

    });

  }

  if (sizeInput && sizeVal) {

    sizeInput.addEventListener('input', (e) => {

      sizeVal.textContent = e.target.value + '%';

      updatePreview();

    });

  }

  if (marginInput && marginBadge) {

    marginInput.addEventListener('input', (e) => {

      marginBadge.textContent = e.target.value + ' px';

      updatePreview();

    });

  }

  if (posPad && posHidden) {

    posPad.addEventListener('click', (e) => {

      const btn = e.target?.closest?.('.wm-pos-btn');

      if (!btn) return;

      const val = btn.dataset.val;

      posHidden.value = val;

      posPad.querySelectorAll('.wm-pos-btn').forEach(b => b.classList.toggle('active', b === btn));

      if (posLabel) posLabel.textContent = POS_NAMES[val] || val;

      updatePreview();

    });

  }



  // Ratio Toggles

  if (ratioToggles && previewViewport) {

    ratioToggles.addEventListener('click', (e) => {

      const btn = e.target?.closest?.('.wm-ratio-btn');

      if (!btn) return;

      const ratio = btn.dataset.ratio;

      currentRatio = ratio;

      ratioToggles.querySelectorAll('.wm-ratio-btn').forEach(b => b.classList.toggle('active', b === btn));

      previewViewport.className = `wm-preview-viewport ratio-${ratio}`;

      updatePreview();

      setTimeout(updatePreview, 50);

    });

  }



  // Quick Presets

  if (presetBar) {

    presetBar.addEventListener('click', (e) => {

      const btn = e.target?.closest?.('.wm-preset-btn');

      if (!btn) return;

      const pKey = btn.dataset.preset;

      const p = PRESETS[pKey];

      if (!p) return;



      if (posHidden) posHidden.value = p.pos;

      if (posPad) {

        posPad.querySelectorAll('.wm-pos-btn').forEach(b => b.classList.toggle('active', b.dataset.val === p.pos));

      }

      if (posLabel) posLabel.textContent = POS_NAMES[p.pos] || p.pos;



      if (sizeInput && sizeVal) {

        sizeInput.value = p.size;

        sizeVal.textContent = p.size + '%';

      }

      if (opacityInput && opacityVal) {

        opacityInput.value = p.opacity;

        opacityVal.textContent = p.opacity + '%';

      }

      if (marginInput && marginBadge) {

        marginInput.value = p.margin;

        marginBadge.textContent = p.margin + ' px';

      }



      updatePreview();

      toast(window.L(`Preset '${btn.textContent}' diterapkan!`, `Preset '${btn.textContent}' applied!`), 'success');

    });

  }



  updateWatermarkGraphic();

};



if (document.body) {

  selectBodyObserver.observe(document.body, { childList: true, subtree: true });

} else {

  document.addEventListener('DOMContentLoaded', () => {

    selectBodyObserver.observe(document.body, { childList: true, subtree: true });

  });

}



function showModal(title, contentHtml, options = {}) {

  const root = document.getElementById('modalRoot');

  const overlay = document.createElement('div');

  overlay.className = 'modal-overlay';

  // Cegah double-escaping entities seperti &quot; agar tanda kutip " tidak berubah jadi quot

  const cleanTitle = (typeof title === 'string')

    ? title.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

    : String(title || '');

  overlay.innerHTML = `

    <div class="modal ${options.large ? 'modal-large' : ''}" role="dialog" aria-modal="true">

      <div class="modal-header">

        <h2 class="modal-title">${escapeHtml(cleanTitle)}</h2>

        <button class="modal-close" data-close aria-label="Tutup">&times;</button>

      </div>

      <div class="modal-body">${contentHtml}</div>

      ${options.footer ? `<div class="modal-footer">${options.footer}</div>` : ''}

    </div>

  `;

  overlay.addEventListener('mousedown', (e) => {

    if (e.target !== overlay)

      return;

    overlay._mouseDownOnBackdrop = true;

  });

  overlay.addEventListener('mouseup', (e) => {

    if (!overlay._mouseDownOnBackdrop) return;

    overlay._mouseDownOnBackdrop = false;

    if (!options.noBackdropClose && e.target === overlay)

      closeAccessibleModal(overlay);

  });

  overlay.addEventListener('click', (e) => {

    if (e.target.dataset.close !== undefined)

      closeAccessibleModal(overlay);

  });

  root.appendChild(overlay);

  setupAccessibleModal(overlay);

  enhanceAllSelects(overlay);

  setTimeout(() => {

    const focusTarget = overlay.querySelector('[autofocus], input:not([type="hidden"]), .custom-select-trigger, textarea, button:not([data-close])');

    (focusTarget || overlay.querySelector('.modal')).focus();

  }, 0);

  return overlay;

}



function closeModal() {

  const root = document.getElementById('modalRoot');

  Array.from(root.querySelectorAll('.modal-overlay')).reverse().forEach(closeAccessibleModal);

}



// ===== Router =====

const routes = {

  '/': { title: 'Dashboard', render: () => window.DashboardView() },

  '/dashboard': { title: 'Dashboard', render: () => window.DashboardView() },

  '/tasks': { title: 'Daftar Tugas', render: () => window.TasksView() },

  '/assets': { title: 'Aset', render: () => window.AssetsView() },

  '/metadata': { title: 'Metadata', render: () => window.MetadataView() },

  '/comments': { title: 'Komentar YouTube', render: () => window.CommentsView() },

  '/schedule': { title: 'Jadwal', render: () => window.ScheduleView() },

  '/settings': { title: 'Pengaturan', render: () => window.SettingsView() },

  '/billing': { title: 'Billing', render: () => window.BillingView() },

  '/users': { title: 'Atur Pengguna', render: () => window.UsersView() },

  '/logs': { title: 'Log Sistem', render: () => window.LogsView() },

  '/log': { title: 'Log Sistem', render: () => window.LogsView() },

  '/apikeys': { title: 'API Keys', render: () => window.ApiKeysView() },

  '/studio': { title: 'Lyrics Video', render: () => window.StudioView() },

  '/optimizer': { title: 'Video Optimizer', render: () => window.OptimizerView() }

};



function router() {

  routeVersion++;

  if (window.__lyricsMonitorCleanup) window.__lyricsMonitorCleanup();

  routeRequests.forEach(controller => controller.abort('route-change'));

  routeRequests.clear();

  const hash = getRouteFromPath();

  // Mapping route lama "/" → dashboard

  const routeKey = hash === '/' ? '/dashboard' : hash;

  const route = routes[routeKey] || routes['/dashboard'];

  const titleKey = routeKey === '/dashboard' ? 'dashboard' : routeKey.replace(/^\//, '');

  document.getElementById('pageTitle').textContent = window.__(titleKey) || route.title;

  // Subtitle topbar hanya untuk dashboard; dibersihkan di halaman lain

  const subEl = document.getElementById('pageSubtitle');

  if (subEl && routeKey !== '/dashboard') subEl.textContent = '';



  document.querySelectorAll('.nav-item').forEach(n => {

    n.classList.remove('active');

    const href = n.getAttribute('href');

    const routeFromHref = href ? '/' + href.replace(/^\.?\/+/, '').replace(/\.html$/, '') : '';

    const expected = routeKey === '/dashboard' ? '/dashboard' : routeKey;

    if (routeFromHref === expected || (expected === '/dashboard' && routeFromHref === '/')) {

      n.classList.add('active');

    }

  });



  document.querySelectorAll('.bottom-nav-item').forEach(n => {

    n.classList.remove('active');

    const href = n.getAttribute('href');

    const routeFromHref = href ? '/' + href.replace(/^\.?\/+/, '').replace(/\.html$/, '') : '';

    const expected = routeKey === '/dashboard' ? '/dashboard' : routeKey;

    if (routeFromHref === expected || (expected === '/dashboard' && routeFromHref === '/')) {

      n.classList.add('active');

    }

  });



  route.render();

  // Terapkan terjemahan & custom select setelah render selesai (microtask agar DOM sudah terisi)

  Promise.resolve().then(() => {

    if (window.applyTranslations) window.applyTranslations();

    if (window.enhanceAllSelects) window.enhanceAllSelects(document.getElementById('view') || document);

  });

}



// History API: handle back/forward

window.addEventListener('popstate', router);



// ===== Socket.IO =====

let pendingSocketRefresh = false;



function hasUnsavedUiState() {

  return Boolean(document.querySelector('#modalRoot .modal-overlay, #view form[data-dirty="true"]'));

}



let socketRefreshTimer = null;

function requestSocketRefresh(allowedRoutes) {

  const route = getRouteFromPath();

  if (!allowedRoutes.includes(route)) return;

  if (hasUnsavedUiState()) {

    pendingSocketRefresh = true;

    return;

  }

  if (socketRefreshTimer) clearTimeout(socketRefreshTimer);

  socketRefreshTimer = setTimeout(() => {

    socketRefreshTimer = null;

    if (route === '/tasks' && typeof window.__reloadTasks === 'function') {

      window.__reloadTasks();

    } else if ((route === '/dashboard' || route === '/') && typeof window.__reloadDashboard === 'function') {

      window.__reloadDashboard();

    } else if (route === '/assets' && typeof window.__reloadAssets === 'function') {

      window.__reloadAssets();

    } else {

      router();

    }

  }, 400);

}



function flushPendingSocketRefresh() {

  if (!pendingSocketRefresh || hasUnsavedUiState()) return;

  pendingSocketRefresh = false;

  const route = getRouteFromPath();

  if (route === '/tasks' && typeof window.__reloadTasks === 'function') {

    window.__reloadTasks();

  } else if ((route === '/dashboard' || route === '/') && typeof window.__reloadDashboard === 'function') {

    window.__reloadDashboard();

  } else if (route === '/assets' && typeof window.__reloadAssets === 'function') {

    window.__reloadAssets();

  } else {

    router();

  }

}



document.addEventListener('input', event => {

  const form = event.target?.closest?.('#view form');

  if (form) form.dataset.dirty = 'true';

});



document.addEventListener('error', (event) => {

  const media = event.target;

  if (!(media instanceof HTMLImageElement || media instanceof HTMLVideoElement) || !media.dataset.fallbackIcon) return;

  const icon = document.createElement('span');

  icon.className = 'task-icon';

  icon.textContent = media.dataset.fallbackIcon;

  media.replaceWith(icon);

}, true);



// ===== Smart Lazy Thumbnail Video Loading =====

function initLazyVideos(container) {

  const root = container || document;

  const lazyVideos = root.querySelectorAll('video.lazy-thumb-video[data-src]');

  if (!lazyVideos.length) return;



  if ('IntersectionObserver' in window) {

    const observer = new IntersectionObserver((entries, obs) => {

      entries.forEach(entry => {

        if (entry.isIntersecting) {

          const v = entry.target;

          const src = v.dataset.src;

          if (src && !v.src) {

            v.src = src;

            v.preload = 'metadata';

            delete v.dataset.src;

          }

          obs.unobserve(v);

        }

      });

    }, { rootMargin: '120px 0px' });



    lazyVideos.forEach(v => observer.observe(v));

  } else {

    lazyVideos.forEach(v => {

      if (v.dataset.src) {

        v.src = v.dataset.src;

        v.preload = 'metadata';

        delete v.dataset.src;

      }

    });

  }

}

window.initLazyVideos = initLazyVideos;



// Hover silent mini-preview for video thumbnails

document.addEventListener('pointerenter', (e) => {

  const v = e.target?.closest?.('video.lazy-thumb-video, video.task-thumb');

  if (v && v.src) {

    v.play().catch(() => {});

  }

}, true);

document.addEventListener('pointerleave', (e) => {

  const v = e.target?.closest?.('video.lazy-thumb-video, video.task-thumb');

  if (v && v.src) {

    v.pause();

    try { v.currentTime = 0.001; } catch (_) {}

  }

}, true);

document.addEventListener('submit', event => {

  const form = event.target?.closest?.('#view form');

  if (form) {

    form.dataset.dirty = 'false';

    setTimeout(flushPendingSocketRefresh, 0);

  }

}, true);



function initSocket() {

  const token = localStorage.getItem('flowra_session_token');

  socket = io({ path: basePath + 'socket.io', transports: ['websocket', 'polling'], auth: { token } });

  socket.on('connect_error', (error) => {

    if (error && (error.message === 'Unauthorized' || error.message === 'Authentication error')) {

      localStorage.removeItem('flowra_session_token');

      localStorage.removeItem('flowra_user');

      window.location.href = basePath + 'login';

    }

  });

  socket.on('connect', () => {

    document.getElementById('wsStatus').classList.add('online');

    document.getElementById('wsStatus').classList.remove('offline');

    const t = document.getElementById('wsStatusText');

    if (t) t.textContent = window.L('Terhubung', 'Connected');

  });

  socket.on('disconnect', () => {

    document.getElementById('wsStatus').classList.remove('online');

    document.getElementById('wsStatus').classList.add('offline');

    const t = document.getElementById('wsStatusText');

    if (t) t.textContent = window.L('Terputus', 'Disconnected');

  });

  function translateProgressMsg(msg) {

    if (!msg || typeof msg !== 'string') return '';

    const isEn = (localStorage.getItem('flowra_lang') || 'en') === 'en';

    if (!isEn) return msg;

    const translations = {

      'Mendownload video TikTok...': 'Downloading TikTok video...',

      'Mengekstrak audio...': 'Extracting audio...',

      'Mendeteksi batas suara...': 'Detecting voice boundaries...',

      'Mendeteksi silence...': 'Detecting silence...',

      'Membuat filter rendering...': 'Building render filter...',

      'Rendering Shorts...': 'Rendering Shorts...',

      'Mendapatkan dimensi video...': 'Getting video dimensions...',

      'Selesai!': 'Done!',

      'Selesai': 'Done',

      'Memproses audio...': 'Processing audio...',

      'Mengunduh...': 'Downloading...',

      'Menyiapkan...': 'Preparing...'

    };

    return translations[msg] || msg;

  }



  socket.on('task:progress', (data) => {

    const bar = document.querySelector(`[data-progress="${data.taskId}"]`);

    if (bar) bar.style.width = data.progress + '%';

    const msg = document.querySelector(`[data-progress-msg="${data.taskId}"]`);

    if (msg) msg.textContent = translateProgressMsg(data.message);

  });

  socket.on('task:done', (data) => {

    toast(window.L('Tugas selesai!', 'Task completed!'), 'success');

    loadNotifications();

    requestSocketRefresh(['/tasks', '/dashboard', '/']);

  });

  socket.on('task:failed', (data) => {

    toast(window.L('Tugas gagal: ', 'Task failed: ') + data.error, 'error');

    loadNotifications();

    requestSocketRefresh(['/tasks', '/dashboard', '/']);

  });

  socket.on('render:done', (data) => {

    toast(window.L('Render selesai', 'Render completed'), 'success');

    loadNotifications();

    requestSocketRefresh(['/tasks', '/dashboard', '/']);

  });

  socket.on('shorts:progress', (data) => {

    const bar = document.getElementById('tiktokProgressFill');

    const status = document.getElementById('tiktokStatus');

    if (bar) bar.style.width = (data.pct || 0) + '%';

    if (status && data.msg) status.textContent = translateProgressMsg(data.msg);

  });

  socket.on('tasks:updated', () => {

    loadNotifications();

    requestSocketRefresh(['/', '/dashboard', '/tasks', '/metadata', '/schedule']);

  });

  socket.on('notification:new', () => {

    loadNotifications();

  });

  socket.on('billing:approved', () => {

    loadNotifications();

    requestSocketRefresh(['/billing', '/dashboard', '/']);

  });

  socket.on('assets:updated', () => {

    requestSocketRefresh(['/assets']);

  });

  socket.on('templates:updated', () => {

    requestSocketRefresh(['/metadata']);

  });

}



// ===== Helper format =====

function formatTime(ago) {

  const diff = (Date.now() - toEpochMilliseconds(ago)) / 1000;

  const isEnglish = window.currentLang === 'en';

  if (diff < 60) return isEnglish ? 'just now' : 'baru saja';

  if (diff < 3600) return Math.floor(diff / 60) + (isEnglish ? ' minutes ago' : ' menit lalu');

  if (diff < 86400) return Math.floor(diff / 3600) + (isEnglish ? ' hours ago' : ' jam lalu');

  return Math.floor(diff / 86400) + (isEnglish ? ' days ago' : ' hari lalu');

}



function unlockNotificationAudio() {

  notificationAudioUnlocked = true;

  document.removeEventListener('pointerdown', unlockNotificationAudio);

  document.removeEventListener('keydown', unlockNotificationAudio);

}



function playNotificationSound() {

  if (!notificationAudioUnlocked || document.hidden) return;

  try {

    const AudioContext = window.AudioContext || window.webkitAudioContext;

    if (!AudioContext) return;

    const context = new AudioContext();

    const oscillator = context.createOscillator();

    const gain = context.createGain();

    oscillator.type = 'sine';

    oscillator.frequency.setValueAtTime(740, context.currentTime);

    oscillator.frequency.exponentialRampToValueAtTime(940, context.currentTime + 0.12);

    gain.gain.setValueAtTime(0.0001, context.currentTime);

    gain.gain.exponentialRampToValueAtTime(0.045, context.currentTime + 0.015);

    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.18);

    oscillator.connect(gain).connect(context.destination);

    oscillator.start();

    oscillator.stop(context.currentTime + 0.2);

    oscillator.addEventListener('ended', () => context.close());

  } catch (_) { /* Audio is optional and must never interrupt notifications. */ }

}



function formatDate(ts) {

  if (!ts) return '-';

  return new Date(toEpochMilliseconds(ts)).toLocaleString(window.currentLang === 'en' ? 'en-US' : 'id-ID', {

    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',

    timeZone: 'Asia/Jakarta'

  });

}



function toEpochMilliseconds(value) {

  if (typeof value === 'number' || /^\d+(\.\d+)?$/.test(String(value))) {

    const numeric = Number(value);

    return numeric < 1e12 ? numeric * 1000 : numeric;

  }

  return new Date(value).getTime();

}



// ===== Zona waktu tetap WIB (Asia/Jakarta, UTC+7, tanpa DST) =====

// Input <datetime-local> tidak menyimpan zona waktu; browser default menafsirkannya

// sebagai waktu lokal browser. Agar konsisten dengan server (WIB), semua nilai

// dijadwal selalu ditafsirkan sebagai WIB via offset tetap +07:00.



// datetime-local string ("2026-07-18T14:18") -> unix detik, ditafsirkan sebagai WIB

window.wibLocalToUnix = function(val) {

  if (!val) return null;

  const withSec = val.length === 16 ? val + ':00' : val; // pastikan ada detik

  const ms = Date.parse(withSec + '+07:00');

  return Number.isNaN(ms) ? null : Math.floor(ms / 1000);

};



// unix detik -> datetime-local string dalam WIB (untuk mengisi <input datetime-local>)

window.unixToWibLocal = function(ts) {

  if (!ts) return '';

  // Geser epoch ke "wall clock" WIB lalu format komponennya sebagai UTC

  const d = new Date((ts + 7 * 3600) * 1000);

  const p = (n) => String(n).padStart(2, '0');

  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;

};



// Jam sekarang dalam WIB, string "HH:MM" atau format lengkap

window.nowWib = function() {

  return new Date().toLocaleString('id-ID', {

    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',

    timeZone: 'Asia/Jakarta'

  });

};



function formatBytes(bytes) {

  if (!bytes) return '-';

  const units = ['B', 'KB', 'MB', 'GB'];

  let i = 0;

  while (bytes >= 1024 && i < units.length - 1) { bytes /= 1024; i++; }

  return bytes.toFixed(1) + ' ' + units[i];

}



function statusBadge(status) {

  const labels = {

    pending: window.L('Menunggu', 'Pending'),

    queued: window.L('Antrian', 'Queued'),

    uploading: window.L('Mengunggah', 'Uploading'),

    rendering: window.L('Merender', 'Rendering'),

    rendered: window.L('Dirender', 'Rendered'),

    completed: window.L('Selesai', 'Completed'),

    failed: window.L('Gagal', 'Failed'),

    render_failed: window.L('Render Gagal', 'Render Failed'),

    scheduled: window.L('Terjadwal', 'Scheduled')

  };

  return `<span class="badge badge-${status}">${labels[status] || status}</span>`;

}



function escapeHtml(str) {

  if (!str) return '';

  return String(str).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

}



// Normalisasi nilai pilihan Footer Preset dari <select> menjadi bentuk yang

// dipahami backend. 'none' → tidak ada footer sama sekali. 'generic' → disclaimer umum.

// Selain itu → integer index preset custom.

function normalizeFooterPreset(val) {

  if (val === 'generic') return 'generic';

  if (val === undefined || val === null || val === '' || val === 'none') return 'none';

  const n = parseInt(val, 10);

  return Number.isNaN(n) ? 'none' : n;

}

window.normalizeFooterPreset = normalizeFooterPreset;



// ===== Event Delegation System =====

// Sistem global untuk handle klik tombol via data-action

// Lebih reliable daripada inline onclick (tidak peduli render order)

// HARUS dideklarasikan sebelum dipakai oleh komponen manapun



const actionRegistry = {};



function registerAction(name, handler) {

  actionRegistry[name] = handler;

}



// Single global click listener — handle semua tombol [data-action]

// Klik di mana saja pada box date/time/datetime membuka date picker

// (tidak perlu klik ikon kalendernya)

document.addEventListener('click', (e) => {

  const dt = e.target?.closest?.('input[type="date"], input[type="time"], input[type="datetime-local"]');

  if (dt && !dt.disabled && !dt.readOnly && typeof dt.showPicker === 'function') {

    try { dt.showPicker(); } catch (_) { /* showPicker butuh user gesture / tak didukung */ }

  }

});



document.addEventListener('click', (e) => {

  const chip = e.target?.closest?.('.placeholder-chip');

  if (chip) {

    e.preventDefault();

    const text = chip.dataset.copy;

    const activeEl = document.activeElement;

    const insertPrefix = (window.L ? window.L('Disisipkan: ', 'Inserted: ') : 'Inserted: ');

    const copyPrefix = (window.L ? window.L('Tersalin: ', 'Copied: ') : 'Copied: ');

    if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA') && activeEl !== chip) {

      const start = activeEl.selectionStart;

      const end = activeEl.selectionEnd;

      const val = activeEl.value;

      activeEl.value = val.slice(0, start) + text + val.slice(end);

      activeEl.selectionStart = activeEl.selectionEnd = start + text.length;

      activeEl.focus();

      toast(insertPrefix + text, 'success');

    } else {

      if (navigator.clipboard) {

        navigator.clipboard.writeText(text).then(() => toast(copyPrefix + text, 'success'));

      } else {

        const ta = document.createElement('textarea');

        ta.value = text; document.body.appendChild(ta); ta.select();

        document.execCommand('copy'); document.body.removeChild(ta);

        toast(copyPrefix + text, 'success');

      }

    }

    return;

  }

  const btn = e.target?.closest?.('[data-action]');

  if (!btn) return;

  const action = btn.dataset.action;

  const id = btn.dataset.id;

  const handler = actionRegistry[action];

  if (handler) {

    e.preventDefault();

    handler(id, btn);

  }

});



window.registerAction = registerAction;

registerAction('closeModal', () => closeModal());



// ===== Import Video Modal =====

async function openImportModal() {

  const channels = await api('/channels').catch(() => []);

  const channelOptions = channels.length === 0

    ? `<option value="" disabled>${window.L('— Belum ada channel —', '— No channels available —')}</option>`

    : channels.map((c, i) => `<option value="${c.id}" ${channels.length === 1 ? 'selected' : ''}>${escapeHtml(c.title)}</option>`).join('');

  const intros = await api('/assets/intros').catch(() => []);

  const outros = await api('/assets/outros').catch(() => []);

  const watermarks = await api('/assets/watermarks').catch(() => []);

  const presets = await api('/tasks/presets').catch(() => []);

  const settingsData = await api('/settings').catch(() => ({}));

  const defaultLang = settingsData.default_language || 'id';



  const introOpts = intros.map(i => `<option value="${i.path}">${escapeHtml(i.name)}</option>`).join('');

  const outroOpts = outros.map(o => `<option value="${o.path}">${escapeHtml(o.name)}</option>`).join('');

  const wmOpts = watermarks.map(w => `<option value="${w.path}" data-rel="${escapeHtml(w.rel || '')}" data-path="${escapeHtml(w.path || '')}" data-name="${escapeHtml(w.name)}">${escapeHtml(w.name)}</option>`).join('');

  const presetOpts = presets.map(p => `<option value="${p.id}" data-options="${escapeHtml(p.render_options)}">${escapeHtml(p.name)}</option>`).join('');



  let footerPresets = [];

  try { footerPresets = JSON.parse(settingsData.footer_presets || '[]'); } catch (_) {}

  const activeImportFp = settingsData.footer_active_preset !== undefined && settingsData.footer_active_preset !== null && settingsData.footer_active_preset !== ''

    ? String(settingsData.footer_active_preset)

    : 'none';

  const fpOpts = footerPresets.map((p, i) => `<option value="${i}" ${String(i) === activeImportFp ? 'selected' : ''}>${escapeHtml(p.name || window.L('Preset ', 'Preset ') + (i+1))}</option>`).join('');



  const langs = Object.entries({

    id: 'Indonesia', en: 'English', ar: 'العربية', es: 'Español',

    pt: 'Português', fr: 'Français', de: 'Deutsch', ja: '日本語',

    ko: '한국어', zh: '中文', ru: 'Русский', th: 'ไทย', vi: 'Tiếng Việt'

  });

  const langOpts = langs.map(([k, v]) => `<option value="${k}" ${k === defaultLang ? 'selected' : ''}>${v}</option>`).join('');



  const html = `

    <div id="panelUpload">

      <div class="dropzone" id="dropzone">

        <div class="dropzone-icon"><svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg></div>

        <div>${window.L('Drag & drop video, atau klik untuk pilih', 'Drag & drop videos, or click to browse')}</div>

        <input type="file" id="videoInput" multiple accept="video/*" style="display:none">

      </div>

      <div id="fileList" class="flex-col mt-16"></div>

    </div>

    <div class="grid-2 mt-16">

      <div class="form-group">

        <label class="form-label">${window.L('Channel YouTube', 'YouTube Channel')}</label>

        <select class="select" id="importChannel">

          ${channels.length !== 1 ? `<option value="" disabled selected>${window.L('— Pilih channel —', '— Select channel —')}</option>` : ''}

          ${channelOptions}

        </select>

      </div>

      <div class="form-group">

        <label class="form-label">${window.L('Mode', 'Mode')}</label>

        <select class="select" id="importMode">

          <option value="draft">${window.L('Draft (Simpan &amp; Edit Metadata Dulu)', 'Draft (Save &amp; Edit Metadata First)')}</option>

          <option value="direct">${window.L('Direct Upload (Langsung Upload ke YouTube)', 'Direct Upload (Immediate Upload to YouTube)')}</option>

          <option value="render">${window.L('Render + Upload (FFmpeg)', 'Render + Upload (FFmpeg)')}</option>

        </select>

      </div>

    </div>

    <div id="renderOptions" style="display:none">

      <div class="flex-between mb-16">

        <label class="form-label" style="margin-bottom:0">${window.L('Render Options', 'Render Options')}</label>

        <div class="flex gap-8">

          <select class="select btn-sm" id="presetSelect" style="width:auto;min-width:120px"><option value="">${window.L('Load Preset', 'Load Preset')}</option>${presetOpts}</select>

          <button class="btn btn-sm" data-action="saveRenderPreset">${window.L('Simpan Preset', 'Save Preset')}</button>

        </div>

      </div>

      <div class="check-group">

        <label class="check-item">

          <input type="checkbox" id="ro-transcode"> Transcode

          <select class="select" id="ro-transcode-val" style="margin-left:8px;width:auto;min-width:80px">

            <option value="h264">H.264</option>

            <option value="h265">H.265</option>

          </select>

        </label>

        <label class="check-item">

          <input type="checkbox" id="ro-resize"> Resize

          <select class="select" id="ro-resize-val" style="margin-left:8px;width:auto;min-width:80px">

            <option value="144p">144p</option>

            <option value="240p">240p</option>

            <option value="360p">360p</option>

            <option value="480p">480p</option>

            <option value="720p">720p</option>

            <option value="1080p">1080p</option>

            <option value="1440p">1440p</option>

            <option value="4k">4K</option>

          </select>

        </label>

        <label class="check-item"><input type="checkbox" id="ro-compress"> ${window.L('Compress (kurangi ukuran)', 'Compress (reduce file size)')}</label>

        <label class="check-item">

          <input type="checkbox" id="ro-intro"> Intro

          <select class="select" id="ro-intro-val" style="margin-left:8px;width:auto;min-width:120px"><option value="">—</option>${introOpts}</select>

        </label>

        <label class="check-item">

          <input type="checkbox" id="ro-outro"> Outro

          <select class="select" id="ro-outro-val" style="margin-left:8px;width:auto;min-width:120px"><option value="">—</option>${outroOpts}</select>

        </label>

        <label class="check-item" style="border: 1px dashed rgba(59,130,246,0.35); background: rgba(59,130,246,0.08); padding: 6px 10px; border-radius: 6px; display: flex; align-items: center; gap: 8px; cursor: pointer;">

          <input type="checkbox" id="ro-platform-bypass" checked>

          <span><strong>⚡ Platform Bypass</strong></span>

          <span class="help-tip" data-tip="bypass" tabindex="0">?<span class="tip-popover">${window.L('Memastikan profil warna BT.709 standar YouTube, GOP 2 detik tertutup, dan FastStart agar proses processing YouTube instan tanpa re-encoding lambat.', 'Ensures YouTube-standard BT.709 color profile, 2s closed GOP, and FastStart for instant YouTube processing without slow re-encoding.')}</span></span>

        </label>

      </div>

    </div>

    <div class="mt-16">

      <div class="grid-2">

        <div class="form-group">

          <label class="form-label">${window.L('Bahasa', 'Language')}</label>

          <select class="select" id="importLanguage">${langOpts}</select>

        </div>

        <div class="form-group">

          <label class="form-label">${window.L('Hook Teks', 'Hook Text')} <span class="help-tip" data-tip="hook" tabindex="0">?<span class="tip-popover">${window.L('Teks pembuka 3-5 detik di awal video untuk memikat perhatian penonton dan menaikkan retensi.', '3-5 second opening text at the beginning of video to hook viewers and boost retention.')}</span></span></label>

          <select class="select" id="importHookMode">

            <option value="none">${window.L('Tanpa Hook', 'No Hook')}</option>

            <option value="auto">${window.L('Otomatis (AI)', 'Automatic (AI)')}</option>

            <option value="manual">${window.L('Manual', 'Manual')}</option>

          </select>

        </div>

      </div>

      <div id="importHookTextGroup" style="display:none" class="form-group">

        <label class="form-label">${window.L('Teks Hook', 'Hook Text')}</label>

        <textarea class="textarea" id="importHookText" rows="2" placeholder="${window.L('Teks hook yang muncul di awal video (max 80 karakter)', 'Hook text displayed at the start of video (max 80 chars)')}"></textarea>

      </div>

      <div class="form-group" style="margin-bottom:14px">

        <label class="form-label">${window.L('Preset Footer Deskripsi', 'Description Footer Preset')} <span class="help-tip" data-tip="fp" tabindex="0">?<span class="tip-popover">${window.L('Template teks penutup otomatis untuk deskripsi video YouTube (seperti tautan media sosial, disclaimer hak cipta, atau promosi). Dapat diatur di Pengaturan > Preset Footer Deskripsi.', 'Automatic closing template for YouTube video descriptions (e.g. social media links, copyright disclaimer, promo). Configured in Settings > Description Footer Presets.')}</span></span></label>

        <select class="select" id="importFooterPreset">

          <option value="none" ${activeImportFp === 'none' ? 'selected' : ''}>${window.L('— Tidak ada (Tanpa disclaimer) —', '— None (No disclaimer) —')}</option>

          <option value="generic" ${activeImportFp === 'generic' ? 'selected' : ''}>${window.L('— Disclaimer umum —', '— Generic disclaimer —')}</option>

          ${fpOpts}

        </select>

      </div>



      <div class="wm-card-box">

        <label class="check-item" style="padding:6px 10px;margin-bottom:0;display:flex;align-items:center;gap:8px;cursor:pointer;">

          <input type="checkbox" id="importWmCheck">

          <span style="font-weight:600">${window.L('Watermark / Logo', 'Watermark / Logo')}</span>

          <span class="help-tip" data-tip="wm" tabindex="0">?<span class="tip-popover">${window.L('Menempelkan logo identitas channel pada video dengan posisi, margin, transparansi, dan proteksi batas layar yang presisi.', 'Overlays channel logo onto video with precise positioning, margin, opacity, and edge protection.')}</span></span>

        </label>

        <div id="importWmOptions" style="display:none" class="wm-controls-wrap">

          <div class="wm-preset-bar" id="importWmPresetBar">

            <span class="wm-preset-label">${window.L('Preset:', 'Presets:')}</span>

            <button type="button" class="wm-preset-btn" data-preset="clean-corner">Corner Clean</button>

            <button type="button" class="wm-preset-btn" data-preset="tiktok-safe">TikTok Safe</button>

            <button type="button" class="wm-preset-btn" data-preset="center-protect">Center Protect</button>

            <button type="button" class="wm-preset-btn" data-preset="subtle-corner">Subtle Corner</button>

          </div>



          <div class="wm-live-preview-wrap">

            <div class="wm-preview-header">

              <span class="wm-preview-title">${window.L('Live Preview Watermark', 'Watermark Live Preview')}</span>

              <div class="wm-ratio-toggles" id="importWmRatioToggles">

                <button type="button" class="wm-ratio-btn active" data-ratio="landscape">16:9 Long</button>

                <button type="button" class="wm-ratio-btn" data-ratio="shorts">9:16 Shorts</button>

              </div>

            </div>

            <div class="wm-preview-viewport ratio-landscape" id="importWmPreviewViewport">

              <div class="wm-preview-screen" id="importWmPreviewScreen">

                <div class="wm-preview-mock-play">▶</div>

                <div class="wm-preview-item" id="importWmPreviewItem">

                  <span>WATERMARK</span>

                </div>

              </div>

            </div>

          </div>



          <div class="wm-top-row">

            <div class="form-group wm-file-group">

              <label class="form-label">${window.L('File Watermark', 'Watermark File')}</label>

              <select class="select" id="importWmFile"><option value="">${window.L('— Pilih Watermark —', '— Select Watermark —')}</option>${wmOpts}</select>

            </div>

            <div class="form-group wm-position-group">

              <div class="wm-pos-header">

                <span class="wm-pos-label">${window.L('Posisi', 'Position')}</span>

                <span class="wm-pos-val" id="importWmPosLabel">${window.L('Kanan Atas', 'Top Right')}</span>

              </div>

              <input type="hidden" id="importWmPosition" value="topright">

              <div class="wm-pos-pad" id="importWmPosPad" role="radiogroup">

                <button type="button" class="wm-pos-btn" data-val="topleft" title="${window.L('Kiri Atas', 'Top Left')}">↖</button>

                <button type="button" class="wm-pos-btn" data-val="topcenter" title="${window.L('Tengah Atas', 'Top Center')}">↑</button>

                <button type="button" class="wm-pos-btn active" data-val="topright" title="${window.L('Kanan Atas', 'Top Right')}">↗</button>

                <button type="button" class="wm-pos-btn" data-val="centerleft" title="${window.L('Kiri Tengah', 'Center Left')}">←</button>

                <button type="button" class="wm-pos-btn" data-val="center" title="${window.L('Tengah', 'Center')}">•</button>

                <button type="button" class="wm-pos-btn" data-val="centerright" title="${window.L('Kanan Tengah', 'Center Right')}">→</button>

                <button type="button" class="wm-pos-btn" data-val="bottomleft" title="${window.L('Kiri Bawah', 'Bottom Left')}">↙</button>

                <button type="button" class="wm-pos-btn" data-val="bottomcenter" title="${window.L('Tengah Bawah', 'Bottom Center')}">↓</button>

                <button type="button" class="wm-pos-btn" data-val="bottomright" title="${window.L('Kanan Bawah', 'Bottom Right')}">↘</button>

              </div>

            </div>

          </div>

          <div class="wm-sliders-grid">

            <div class="wm-slider-card">

              <div class="wm-slider-header">

                <label class="form-label mb-0">${window.L('Margin', 'Margin')}</label>

                <span class="badge" id="importWmMarginBadge">20 px</span>

              </div>

              <input type="range" class="range-input" id="importWmMargin" value="20" min="0" max="150">

            </div>

            <div class="wm-slider-card">

              <div class="wm-slider-header">

                <label class="form-label mb-0">${window.L('Opacity', 'Opacity')}</label>

                <span class="badge" id="importWmOpacityVal">80%</span>

              </div>

              <input type="range" class="range-input" id="importWmOpacity" value="80" min="10" max="100">

            </div>

            <div class="wm-slider-card">

              <div class="wm-slider-header">

                <label class="form-label mb-0">${window.L('Ukuran', 'Size')}</label>

                <span class="badge" id="importWmSizeVal">25%</span>

              </div>

              <input type="range" class="range-input" id="importWmSize" value="25" min="5" max="100">

            </div>

          </div>

        </div>

      </div>

    </div>

    <div class="modal-footer">

      <button class="btn" data-action="closeModal">${window.L('Batal', 'Cancel')}</button>

      <button class="btn btn-primary" id="importSubmit" disabled>${window.L('Import', 'Import')}</button>

    </div>

  `;

  const modal = showModal(window.L('Import Video', 'Import Video'), html, { large: true });

  let selectedFiles = [];

  let uploadActive = false;

  let objectUrls = [];



  function updateSubmitState() {

    modal.querySelector('#importSubmit').disabled = selectedFiles.length === 0;

  }



  const dropzone = modal.querySelector('#dropzone');

  const input = modal.querySelector('#videoInput');

  dropzone.addEventListener('click', () => input.click());

  dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('dragover'); });

  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));

  dropzone.addEventListener('drop', (e) => {

    e.preventDefault();

    dropzone.classList.remove('dragover');

    selectedFiles = Array.from(e.dataTransfer.files).filter(f => f.type.startsWith('video/'));

    updateFileList();

  });

  input.addEventListener('change', () => {

    selectedFiles = Array.from(input.files);

    updateFileList();

  });



  function autoDetectVideoRatio(file) {

    if (!file || !file.type.startsWith('video/')) return;

    const probeVid = document.createElement('video');

    probeVid.preload = 'metadata';

    const objUrl = URL.createObjectURL(file);

    probeVid.onloadedmetadata = () => {

      URL.revokeObjectURL(objUrl);

      const isPortrait = probeVid.videoHeight > probeVid.videoWidth;

      const targetRatio = isPortrait ? 'shorts' : 'landscape';

      const ratioBtn = modal.querySelector(`#importWmRatioToggles [data-ratio="${targetRatio}"]`);

      if (ratioBtn && !ratioBtn.classList.contains('active')) {

        ratioBtn.click();

      }

    };

    probeVid.onerror = () => { URL.revokeObjectURL(objUrl); };

    probeVid.src = objUrl;

  }



  function updateFileList() {

    objectUrls.forEach(url => URL.revokeObjectURL(url));

    objectUrls = [];

    const list = modal.querySelector('#fileList');

    list.innerHTML = selectedFiles.map((f) => {

      const src = URL.createObjectURL(f);

      objectUrls.push(src);

      return `<div class="task-item"><video src="${src}" preload="metadata" muted class="task-thumb"></video><div class="task-info"><div class="task-name">${escapeHtml(f.name)}</div><div class="task-meta">${formatBytes(f.size)}</div></div></div>`;

    }).join('');

    if (selectedFiles.length > 0) {

      const probeTarget = selectedFiles.find(f => f.type.startsWith('video/')) || selectedFiles[0];

      autoDetectVideoRatio(probeTarget);

    }

    updateSubmitState();

  }



  function cleanupImport() {

    objectUrls.forEach(url => URL.revokeObjectURL(url));

    objectUrls = [];

  }



  modal.addEventListener('click', (e) => {

    if (!uploadActive) return;

    if (e.target?.closest?.('[data-close], [data-action="closeModal"]') || e.target === modal) e.stopImmediatePropagation();

  }, true);



  modal.querySelector('#importMode').addEventListener('change', (e) => {

    modal.querySelector('#renderOptions').style.display = e.target.value === 'render' ? 'block' : 'none';

  });



  modal.querySelector('#importHookMode').addEventListener('change', (e) => {

    modal.querySelector('#importHookTextGroup').style.display = e.target.value === 'manual' ? 'block' : 'none';

  });



  bindWatermarkControls(modal, 'import', 'landscape');



  modal.querySelector('#presetSelect').addEventListener('change', (e) => {

    if (!e.target.value) return;

    const opts = JSON.parse(e.target.selectedOptions[0].dataset.options || '{}');

    if (opts.transcode) { modal.querySelector('#ro-transcode').checked = true; modal.querySelector('#ro-transcode-val').value = opts.transcode; }

    if (opts.resize) { modal.querySelector('#ro-resize').checked = true; modal.querySelector('#ro-resize-val').value = opts.resize; }

    if (opts.compress) modal.querySelector('#ro-compress').checked = true;

    if (opts.intro) { modal.querySelector('#ro-intro').checked = true; modal.querySelector('#ro-intro-val').value = opts.intro; }

    if (opts.outro) { modal.querySelector('#ro-outro').checked = true; modal.querySelector('#ro-outro-val').value = opts.outro; }

    if (opts.platform_bypass !== undefined || opts.optimize_bypass !== undefined) {

      const pb = modal.querySelector('#ro-platform-bypass');

      if (pb) pb.checked = !!(opts.platform_bypass || opts.optimize_bypass);

    }

  });



  // Collect render options

  function collectRenderOpts() {

    const opts = {};

    if (modal.querySelector('#ro-transcode').checked) opts.transcode = modal.querySelector('#ro-transcode-val').value;

    if (modal.querySelector('#ro-resize').checked) opts.resize = modal.querySelector('#ro-resize-val').value;

    if (modal.querySelector('#ro-compress').checked) opts.compress = true;

    if (modal.querySelector('#ro-platform-bypass')?.checked) opts.platform_bypass = true;

    if (modal.querySelector('#ro-intro').checked) opts.intro = modal.querySelector('#ro-intro-val').value;

    if (modal.querySelector('#ro-outro').checked) opts.outro = modal.querySelector('#ro-outro-val').value;

    return opts;

  }



  function collectExtraOpts() {

    const opts = {};

    opts.language = modal.querySelector('#importLanguage').value;

    opts.metadata_language = opts.language;

    opts.hook_language = opts.language;

    const fpSel = modal.querySelector('#importFooterPreset');

    if (fpSel) opts.footer_preset_index = normalizeFooterPreset(fpSel.value);

    const hookMode = modal.querySelector('#importHookMode').value;

    if (hookMode !== 'none') {

      opts.hook_mode = hookMode;

      if (hookMode === 'manual') opts.hook_text = modal.querySelector('#importHookText').value.trim();

    }

    const wmChecked = modal.querySelector('#importWmCheck').checked;

    const wmFile = modal.querySelector('#importWmFile').value;

    if (wmChecked && wmFile) {

      opts.watermark_path = wmFile;

      opts.wm_position = modal.querySelector('#importWmPosition').value;

      opts.wm_margin = parseInt(modal.querySelector('#importWmMargin').value, 10);

      opts.wm_opacity = parseInt(modal.querySelector('#importWmOpacity').value, 10);

      opts.wm_size = parseInt(modal.querySelector('#importWmSize').value, 10);

    }

    return opts;

  }



  registerAction('saveRenderPreset', async () => {

    const name = await promptDialog(window.L('Nama preset:', 'Preset name:'), { title: window.L('Simpan Preset Render', 'Save Render Preset'), placeholder: window.L('mis. Preset 1080p', 'e.g. 1080p Preset') });

    if (!name) return;

    try {

      await api('/tasks/presets', { method: 'POST', body: { name, mode: 'render', render_options: collectRenderOpts() } });

      toast(window.L('Preset disimpan', 'Preset saved'), 'success');

    } catch (e) { toast(e.message, 'error'); }

  });



  modal.querySelector('#importSubmit').addEventListener('click', async () => {

    const channelId = modal.querySelector('#importChannel').value;

    const rawMode = modal.querySelector('#importMode').value;

    const mode = rawMode === 'draft' ? 'direct' : rawMode;

    const autoUpload = rawMode !== 'draft';

    const renderOpts = collectRenderOpts();

    const extraOpts = collectExtraOpts();



    uploadActive = true;

    modal.querySelector('#importSubmit').disabled = true;

    modal.querySelector('#importSubmit').textContent = window.L('Mengunggah 0%', 'Uploading 0%');

    const status = document.createElement('div');

    status.className = 'upload-progress mt-8';

    status.innerHTML = '<div class="progress-bar"><div class="progress-fill" style="width:0%"></div></div><div class="text-sm text-muted" data-upload-status>' + window.L('Mengunggah 0% · 0 MB / 0 MB', 'Uploading 0% · 0 MB / 0 MB') + '</div>';

    modal.querySelector('#fileList').appendChild(status);

    try {

      const fd = new FormData();

      selectedFiles.forEach(f => fd.append('videos', f));

      fd.append('channel_id', channelId);

      fd.append('mode', mode);

      fd.append('auto_upload', autoUpload ? 'true' : 'false');

      if (Object.keys(renderOpts).length) fd.append('render_options', JSON.stringify(renderOpts));

      if (Object.keys(extraOpts).length) fd.append('extra_options', JSON.stringify(extraOpts));

      const totalBytes = selectedFiles.reduce((sum, file) => sum + file.size, 0);

      const result = await apiUpload('/tasks/import', fd, (loaded, total) => {

        const percent = total ? Math.min(100, Math.round(loaded / total * 100)) : 0;

        const fill = status.querySelector('.progress-fill');

        const label = status.querySelector('[data-upload-status]');

        if (fill) fill.style.width = percent + '%';

        if (label) label.textContent = `${window.L('Mengunggah', 'Uploading')} ${percent}% · ${(loaded / 1048576).toFixed(1)} MB / ${(totalBytes / 1048576).toFixed(1)} MB`;

        modal.querySelector('#importSubmit').textContent = percent >= 100 ? window.L('Membuat task...', 'Creating tasks...') : `${window.L('Mengunggah', 'Uploading')} ${percent}%`;

      });

      toast(`${result.ids.length} ${window.L('video diimpor', 'videos imported')}`, 'success');

      cleanupImport();

      closeModal();

      if (typeof window.__invalidateTasksCache === 'function') window.__invalidateTasksCache();

      if (getRouteFromPath() === '/tasks' && typeof TasksView === 'function') {

        TasksView();

      } else {

        navigate('/tasks');

      }

    } catch (e) {

      uploadActive = false;

      toast(e.message, 'error');

      modal.querySelector('#importSubmit').disabled = false;

      modal.querySelector('#importSubmit').textContent = 'Import';

    }

  });

}



// ===== TikTok Import Modal =====

async function openTikTokModal() {

  const channels = await api('/channels').catch(() => []);

  const channelOpts = channels.length === 0

    ? `<option value="" disabled>${window.L('— Belum ada channel —', '— No channels available —')}</option>`

    : channels.map(c => `<option value="${c.id}" ${channels.length === 1 ? 'selected' : ''}>${escapeHtml(c.title)}</option>`).join('');

  const settings = await api('/settings');

  const watermarks = await api('/assets/watermarks').catch(() => []);

  const wmOpts = watermarks.map(w => `<option value="${escapeHtml(w.name)}" data-rel="${escapeHtml(w.rel || '')}" data-path="${escapeHtml(w.path || '')}" data-name="${escapeHtml(w.name)}">${escapeHtml(w.name)}</option>`).join('');

  const defaultPrivacy = settings.default_privacy || 'public';



  let footerPresets = [];

  try { footerPresets = JSON.parse(settings.footer_presets || '[]'); } catch (_) {}

  const activeTiktokFp = settings.footer_active_preset !== undefined && settings.footer_active_preset !== null && settings.footer_active_preset !== ''

    ? String(settings.footer_active_preset)

    : 'none';

  const fpOpts = footerPresets.map((p, i) => `<option value="${i}" ${String(i) === activeTiktokFp ? 'selected' : ''}>${escapeHtml(p.name || window.L('Preset ', 'Preset ') + (i+1))}</option>`).join('');



  const langs = Object.entries({

    id: 'Indonesia', en: 'English', ar: 'العربية', es: 'Español',

    pt: 'Português', fr: 'Français', de: 'Deutsch', ja: '日本語',

    ko: '한국어', zh: '中文', ru: 'Русский', th: 'ไทย', vi: 'Tiếng Việt'

  });

  const langOpts = langs.map(([k, v]) => `<option value="${k}" ${k === (settings.default_language || 'id') ? 'selected' : ''}>${v}</option>`).join('');

  const html = `

    <div class="flex-col">

      <div class="form-group">

        <label class="form-label">TikTok URL</label>

        <input class="input input-mono" id="tiktokUrl" placeholder="https://www.tiktok.com/@user/video/123456789">

      </div>

      <div class="grid-2">

        <div class="form-group">

          <label class="form-label">${window.L('Channel YouTube (opsional)', 'YouTube Channel (optional)')}</label>

          <select class="select" id="tiktokChannel">

            ${channels.length !== 1 ? `<option value="">${window.L('— Pilih channel —', '— Select channel —')}</option>` : ''}

            ${channelOpts}

          </select>

        </div>

        <div class="form-group">

          <label class="form-label">${window.L('Privasi', 'Privacy')}</label>

          <select class="select" id="tiktokPrivacy">

            <option value="public" ${defaultPrivacy === 'public' ? 'selected' : ''}>${window.L('Publik', 'Public')}</option>

            <option value="unlisted" ${defaultPrivacy === 'unlisted' ? 'selected' : ''}>Unlisted</option>

            <option value="private" ${defaultPrivacy === 'private' ? 'selected' : ''}>${window.L('Pribadi', 'Private')}</option>

          </select>

        </div>

      </div>

      <div class="grid-2">

        <div class="form-group">

          <label class="form-label">${window.L('Bahasa', 'Language')}</label>

          <select class="select" id="tiktokLanguage">${langOpts}</select>

        </div>

        <div class="form-group">

          <label class="form-label">${window.L('Hook Teks', 'Hook Text')} <span class="help-tip" data-tip="hook" tabindex="0">?<span class="tip-popover">${window.L('Teks pemicu perhatian 3-5 detik di awal video Shorts untuk meningkatkan retensi penonton. Dibuat manual atau otomatis via AI.', '3-5 second opening hook text at the start of Shorts to boost viewer retention. Generated manually or by AI.')}</span></span></label>

          <select class="select" id="hookMode">

            <option value="none">${window.L('Tanpa Hook', 'No Hook')}</option>

            <option value="auto">${window.L('Otomatis (AI)', 'Automatic (AI)')}</option>

            <option value="manual">${window.L('Manual', 'Manual')}</option>

          </select>

        </div>

      </div>

      <div id="hookTextGroup" style="display:none" class="form-group">

        <label class="form-label">${window.L('Teks Hook', 'Hook Text')}</label>

        <textarea class="textarea" id="hookTextInput" rows="2" placeholder="${window.L('Teks hook yang muncul di awal video (max 80 karakter)', 'Hook text displayed at the start of video (max 80 chars)')}"></textarea>

      </div>



      <!-- 1. Metadata Section (async, latar belakang) -->

      <div class="wm-card-box" style="margin-top:0;">

        <label class="check-item" style="padding:6px 10px;margin-bottom:0;display:flex;align-items:center;gap:8px;cursor:pointer;">

          <input type="checkbox" id="tiktokGenMetaToggle">

          <span style="font-weight:600">${window.L('Buatkan Metadata Otomatis', 'Generate Metadata Automatically')}</span>

          <span class="help-tip" data-tip="ttmeta" tabindex="0">?<span class="tip-popover">${window.L('Judul, deskripsi & tags dibuat AI di latar belakang. Jika nonaktif, metadata diambil dari deskripsi asli TikTok (hemat limit AI).', 'Title, description & tags generated by AI in background. If disabled, metadata is taken from original TikTok description (saves AI quota).')}</span></span>

        </label>



        <div id="tiktokMetaBox" style="display:none;margin-top:12px;padding-top:12px;border-top:1px solid var(--border);">

          <!-- Footer Preset Picker (hanya saat generate metadata) -->

          <div class="form-group" style="margin-bottom:0">

            <label class="form-label">${window.L('Preset Footer Deskripsi', 'Description Footer Preset')} <span class="help-tip" data-tip="fp" tabindex="0">?<span class="tip-popover">${window.L('Template teks penutup otomatis untuk deskripsi video YouTube (seperti tautan media sosial, disclaimer hak cipta, atau promosi). Dapat diatur di Pengaturan > Preset Footer Deskripsi.', 'Automatic closing template for YouTube video descriptions (e.g. social media links, copyright disclaimer, promo). Configured in Settings > Description Footer Presets.')}</span></span></label>

            <select class="select" id="tiktokFooterPreset">

              <option value="none" ${activeTiktokFp === 'none' ? 'selected' : ''}>${window.L('— Tidak ada (Tanpa disclaimer) —', '— None (No disclaimer) —')}</option>

              <option value="generic" ${activeTiktokFp === 'generic' ? 'selected' : ''}>${window.L('— Disclaimer umum —', '— Generic disclaimer —')}</option>

              ${fpOpts}

            </select>

          </div>

        </div>

      </div>



      <!-- 2. Overlay Header / Footer (Video) -->

      <div class="wm-card-box">

        <label class="check-item" style="padding:6px 10px;margin-bottom:0;display:flex;align-items:center;gap:8px;cursor:pointer;">

          <input type="checkbox" id="tiktokOverlayCheck">

          <span style="font-weight:600">${window.L('Overlay Header / Footer', 'Overlay Header / Footer')}</span>

          <span class="help-tip" data-tip="overlay" tabindex="0">?<span class="tip-popover">${window.L('Teks atau banner ikon di bagian atas (Header) atau bawah (Footer) video vertikal dengan animasi fade-in halus 0.8s.', 'Text or icon banner placed at the top (Header) or bottom (Footer) of vertical video with smooth 0.8s fade-in animation.')}</span></span>

        </label>

        <div id="tiktokOverlayOptions" style="display:none;margin-top:12px;padding-top:12px;border-top:1px solid var(--border);" class="flex-col gap-10">

          <div class="grid-2">

            <div class="form-group" style="margin-bottom:0">

              <label class="form-label">${window.L('Posisi Banner', 'Banner Position')}</label>

              <select class="select" id="tiktokOverlayPos">

                <option value="footer" selected>${window.L('Footer (Bawah Video)', 'Footer (Bottom of Video)')}</option>

                <option value="header">${window.L('Header (Atas Video)', 'Header (Top of Video)')}</option>

              </select>

            </div>

            <div class="form-group" style="margin-bottom:0">

              <label class="form-label">${window.L('Tipe Konten', 'Content Type')}</label>

              <select class="select" id="tiktokOverlayType">

                <option value="text" selected>${window.L('Teks Banner', 'Text Banner')}</option>

                <option value="image">${window.L('Gambar / Icon Banner', 'Image / Icon Banner')}</option>

              </select>

            </div>

          </div>

          <div id="tiktokOverlayTextGroup" class="form-group" style="margin-bottom:0">

            <label class="form-label">${window.L('Teks Banner', 'Banner Text')}</label>

            <input type="text" class="input" id="tiktokOverlayText" placeholder="${window.L('Contoh: Jangan Lupa Subscribe & Like!', 'E.g.: Don\'t forget to Subscribe & Like!')}">

          </div>

          <div id="tiktokOverlayImgGroup" class="form-group" style="display:none;margin-bottom:0">

            <label class="form-label">${window.L('Pilih Gambar / Icon', 'Select Image / Icon')}</label>

            <select class="select" id="tiktokOverlayImg">

              <option value="">${window.L('— Pilih Icon / Watermark —', '— Select Icon / Watermark —')}</option>

              ${wmOpts}

            </select>

          </div>

          <div class="form-group" style="margin-bottom:0;margin-top:2px">

            <label class="overlay-anim-pill">

              <input type="checkbox" id="tiktokOverlayAnim" checked>

              <span>${window.L('Animasi Masuk Halus (Fade-in 0.8s)', 'Smooth Entrance Animation (Fade-in 0.8s)')}</span>

            </label>

          </div>

        </div>

      </div>



      <div class="mb-8" id="tiktokProgress" style="display:none;padding:16px;background:var(--bg-card);border-radius:8px">

        <div class="text-sm mb-8" id="tiktokStatus">${window.L('Mendownload video TikTok...', 'Downloading TikTok video...')}</div>

        <div class="progress-bar"><div class="progress-fill" id="tiktokProgressFill" style="width:0%"></div></div>

      </div>

    </div>

    <div class="modal-footer">

      <button class="btn" data-action="closeModal">${window.L('Batal', 'Cancel')}</button>

      <button class="btn btn-primary" id="tiktokSubmit" disabled>${window.L('Konversi & Import', 'Convert & Import')}</button>

    </div>

  `;

  const modal = showModal(window.L('Import TikTok → YouTube Shorts', 'Import TikTok → YouTube Shorts'), html, { large: true });



  function updateSubmitState() {

    modal.querySelector('#tiktokSubmit').disabled = false;

  }

  updateSubmitState();



  modal.querySelector('#tiktokGenMetaToggle').addEventListener('change', (e) => {

    modal.querySelector('#tiktokMetaBox').style.display = e.target.checked ? 'block' : 'none';

  });



  modal.querySelector('#hookMode').addEventListener('change', (e) => {

    modal.querySelector('#hookTextGroup').style.display = e.target.value === 'manual' ? 'block' : 'none';

  });



  // Overlay Controls Handlers

  const overlayCheck = modal.querySelector('#tiktokOverlayCheck');

  const overlayOptions = modal.querySelector('#tiktokOverlayOptions');

  const overlayType = modal.querySelector('#tiktokOverlayType');

  const overlayTextGroup = modal.querySelector('#tiktokOverlayTextGroup');

  const overlayImgGroup = modal.querySelector('#tiktokOverlayImgGroup');

  if (overlayCheck && overlayOptions) {

    overlayCheck.addEventListener('change', (e) => {

      overlayOptions.style.display = e.target.checked ? 'flex' : 'none';

    });

  }

  if (overlayType && overlayTextGroup && overlayImgGroup) {

    overlayType.addEventListener('change', (e) => {

      const isText = e.target.value === 'text';

      overlayTextGroup.style.display = isText ? 'block' : 'none';

      overlayImgGroup.style.display = isText ? 'none' : 'block';

    });

  }



  modal.querySelector('#tiktokSubmit').addEventListener('click', async () => {

    const url = modal.querySelector('#tiktokUrl').value.trim();

    if (!url) return toast(window.L('Masukkan URL TikTok', 'Please enter TikTok URL'), 'error');



    const channelId = modal.querySelector('#tiktokChannel').value || null;

    const privacy = modal.querySelector('#tiktokPrivacy').value;

    const hookMode = modal.querySelector('#hookMode').value;

    const hookText = modal.querySelector('#hookTextInput')?.value?.trim() || '';

    const language = modal.querySelector('#tiktokLanguage').value;



    const btn = modal.querySelector('#tiktokSubmit');

    const progress = modal.querySelector('#tiktokProgress');

    const status = modal.querySelector('#tiktokStatus');

    const fill = modal.querySelector('#tiktokProgressFill');



    btn.disabled = true;

    btn.textContent = window.L('Memproses...', 'Processing...');

    progress.style.display = 'block';

    status.textContent = window.L('⏳ Mendownload video TikTok...', '⏳ Downloading TikTok video...');

    fill.style.width = '15%';



    try {

      status.textContent = window.L('⏳ Download + Convert ke Shorts...', '⏳ Downloading + Converting to Shorts...');

      fill.style.width = '40%';

      const body = { url, channel_id: channelId, privacy, hook_mode: hookMode, hook_text: hookText, language };

      // Cek proteksi duplikasi link TikTok
      try {
        const dupCheck = await api('/shorts/check-duplicate', { method: 'POST', body: { url } }).catch(() => null);
        if (dupCheck && dupCheck.duplicate) {
          btn.disabled = false;
          btn.textContent = window.L('Konversi & Import', 'Convert & Import');
          progress.style.display = 'none';

          const t = dupCheck.existingTask;
          const confirmMsg = window.L(
            `⚠️ Video TikTok ini sudah pernah diantrekan sebelumnya!\n\n• Task ID: #${t.id}\n• Judul: "${t.title || 'TikTok Shorts'}"\n• Status: ${t.status}\n\nApakah Anda tetap ingin melanjutkan pembuatan video ini lagi?`,
            `⚠️ This TikTok video has already been queued previously!\n\n• Task ID: #${t.id}\n• Title: "${t.title || 'TikTok Shorts'}"\n• Status: ${t.status}\n\nDo you still want to proceed and create it again?`
          );
          const dupConfirmed = await confirmDialog(confirmMsg, {
            title: window.L('Duplikasi Terdeteksi', 'Duplicate Detected'),
            confirmText: window.L('Tetap Lanjutkan', 'Proceed Anyway'),
            danger: true
          });
          if (!dupConfirmed) {
            return;
          }
          body.allow_duplicate = true;
          btn.disabled = true;
          btn.textContent = window.L('Memproses...', 'Processing...');
          progress.style.display = 'block';
        }
      } catch (_) {}



      const genMeta = modal.querySelector('#tiktokGenMetaToggle')?.checked;

      body.generate_metadata = !!genMeta;



      if (genMeta) {

        const fpSel = modal.querySelector('#tiktokFooterPreset');

        body.footer_preset_index = fpSel ? normalizeFooterPreset(fpSel.value) : 'none';

      } else {

        body.footer_preset_index = 'none';

      }



      // Overlay Banner Options

      const overlayCheckEl = modal.querySelector('#tiktokOverlayCheck');

      if (overlayCheckEl && overlayCheckEl.checked) {

        body.overlay_pos = modal.querySelector('#tiktokOverlayPos').value;

        body.overlay_type = modal.querySelector('#tiktokOverlayType').value;

        body.overlay_text = body.overlay_type === 'text' ? (modal.querySelector('#tiktokOverlayText')?.value?.trim() || '') : null;

        body.overlay_img = body.overlay_type === 'image' ? (modal.querySelector('#tiktokOverlayImg')?.value || null) : null;

        body.overlay_anim = modal.querySelector('#tiktokOverlayAnim')?.checked ? 'fade_in' : 'none';

      }



      const result = await api('/shorts/create', {

        method: 'POST',

        body

      });

      fill.style.width = '100%';

      status.innerHTML = `✅ ${window.L('Tugas berhasil ditambahkan ke antrean!', 'Task successfully queued!')}<br>

        <span class="text-sm text-muted">${window.L('Proses konversi sedang berjalan di latar belakang.', 'Conversion process is running in the background.')}<br>

        ${window.L('Anda dapat memantau progresnya secara real-time di halaman Tugas.', 'You can monitor progress in real-time on the Tasks page.')}</span>`;

      setTimeout(() => {

        closeModal();

        if (typeof window.__invalidateTasksCache === 'function') window.__invalidateTasksCache();

        if (getRouteFromPath() === '/tasks' && typeof TasksView === 'function') {

          TasksView();

        } else {

          navigate('/tasks');

        }

      }, 2500);

    } catch (e) {

      status.textContent = '❌ ' + (window.L('Gagal: ', 'Failed: ') + e.message);

      status.style.color = 'var(--error)';

      btn.disabled = false;

      btn.textContent = window.L('Konversi & Import', 'Convert & Import');

      toast(e.message, 'error');

    }

  });

}



// ===== Sidebar Footer: kuota upload harian + waktu reset =====

async function loadSidebarQuota() {

  const box = document.getElementById('sidebarQuota');

  if (!box) return;

  try {

    const stats = await api('/tasks/stats/summary', { routeScoped: false });

    const used = stats.uploadsToday || 0;

    const limit = stats.userDailyLimit || 0;

    const valEl = document.getElementById('sq-upload-val');

    const fillEl = document.getElementById('sq-upload-fill');

    const resetEl = document.getElementById('sq-reset');



    const en = window.currentLang === 'en';

    // Kuota upload pengguna berpaket ditegakkan per SIKLUS BULANAN (plan_usage),

    // reset mengikuti planResetDays (sisa hari). Untuk admin (tanpa plan) kuota

    // mengikuti reset harian 14:00 WIB (YouTube Data API). Label & countdown

    // menyesuaikan agar tidak lagi salah menandai kuota bulanan sebagai "harian".

    const isMonthly = typeof stats.planResetDays === 'number' && stats.planResetDays !== null;



    // Label unit (Upload / Bulan vs Upload / Hari) disetel dinamis dari JS.

    const nameEl = box.querySelector('.squota-name');

    if (nameEl) {

      nameEl.textContent = isMonthly

        ? (en ? 'Upload / Month' : 'Upload / Bulan')

        : (en ? 'Upload / Day' : 'Upload / Hari');

    }



    if (limit === -1 || limit === 0) {

      // Unlimited / tak terbatas

      if (valEl) valEl.textContent = used.toLocaleString() + ' / ∞';

      if (fillEl) { fillEl.style.width = '100%'; fillEl.className = 'squota-fill'; }

    } else {

      const pct = Math.min(100, Math.round((used / limit) * 100));

      if (valEl) valEl.textContent = used.toLocaleString() + ' / ' + limit.toLocaleString();

      if (fillEl) {

        fillEl.style.width = pct + '%';

        fillEl.className = 'squota-fill' + (pct >= 90 ? ' danger' : pct >= 70 ? ' warn' : '');

      }

    }



    if (resetEl) {

      if (isMonthly) {

        // Reset kuota paket: sisa hari sampai siklus 30 hari berikutnya.

        const d = stats.planResetDays;

        resetEl.textContent = en ? `Resets in ${d} days` : `Reset dalam ${d} hari`;

      } else {

        // Admin/harian: reset pukul 14:00 WIB — tampilkan sisa jam:menit.

        const now = new Date();

        let next = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 14, 0, 0);

        if (now >= next) {

          next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 14, 0, 0);

        }

        const diffMs = next - now;

        const h = Math.floor(diffMs / 3600000);

        const m = Math.floor((diffMs % 3600000) / 60000);

        resetEl.textContent = (en ? 'Resets in ' : 'Reset dalam ') + h + (en ? 'h ' : 'j ') + m + (en ? 'm' : 'm');

      }

    }

    box.style.display = 'block';

  } catch (e) {

    box.style.display = 'none';

  }

}

window.loadSidebarQuota = loadSidebarQuota;



// ===== Mobile Menu & Bottom Nav =====

function initMobileMenu() {

  const btn     = document.getElementById('hamburgerBtn');

  const sidebar = document.querySelector('.sidebar');

  const overlay = document.getElementById('sidebarOverlay');

  const bottomNav = document.getElementById('bottomNav');



  // Deteksi apakah mode mobile

  const isMobile = () => window.innerWidth <= 640;



  // Tampilkan/sembunyikan bottom nav sesuai breakpoint

  function syncBottomNav() {

    if (bottomNav) {

      bottomNav.style.display = isMobile() ? 'flex' : 'none';

    }

  }

  syncBottomNav();

  window.addEventListener('resize', syncBottomNav);



  if (!btn) return;



  btn.addEventListener('click', () => {

    if (isMobile()) {

      if (sidebar && overlay) {

        const isOpen = sidebar.classList.contains('open');

        sidebar.classList.toggle('open', !isOpen);

        overlay.classList.toggle('open', !isOpen);

        btn.setAttribute('aria-expanded', String(!isOpen));

        btn.setAttribute('aria-label', isOpen ? 'Tutup menu' : 'Buka menu');

        document.body.style.overflow = isOpen ? '' : 'hidden';

        if (!isOpen) sidebar.querySelector('.nav-item')?.focus();

      }

    } else {

      if (sidebar && overlay) {

        const isOpen = sidebar.classList.contains('open');

        if (isOpen) {

          sidebar.classList.remove('open');

          overlay.classList.remove('open');

          document.body.style.overflow = '';

        } else {

          sidebar.classList.add('open');

          overlay.classList.add('open');

          document.body.style.overflow = 'hidden';

        }

      }

    }

  });



  if (overlay) {

    overlay.addEventListener('click', () => {

      if (sidebar) sidebar.classList.remove('open');

      overlay.classList.remove('open');

      document.body.style.overflow = '';

      btn.setAttribute('aria-expanded', 'false');

      btn.setAttribute('aria-label', 'Buka menu');

    });

  }

  document.addEventListener('keydown', (event) => {

    if (event.key !== 'Escape' || !sidebar?.classList.contains('open')) return;

    sidebar.classList.remove('open');

    overlay?.classList.remove('open');

    document.body.style.overflow = '';

    btn.setAttribute('aria-expanded', 'false');

    btn.setAttribute('aria-label', 'Buka menu');

    btn.focus();

  });

}



// ===== Topbar (dropdown upload, tema, notifikasi, user menu) =====

function initTopbar(user, userPlan, isAdmin) {

  // --- Upload dropdown (gabungan Import file + TikTok) ---

  const ddImport = document.getElementById('ddImportBtn');

  const ddTiktok = document.getElementById('ddTiktokBtn');

  const ddLyrics = document.getElementById('ddLyricsBtn');

  const ddOptimizer = document.getElementById('ddOptimizerBtn');

  if (ddImport) ddImport.addEventListener('click', () => { closeAllTbMenus(); openImportModal(); });

  if (ddTiktok) ddTiktok.addEventListener('click', () => { closeAllTbMenus(); openTikTokModal(); });

  if (ddLyrics) ddLyrics.addEventListener('click', () => { closeAllTbMenus(); navigate('/studio'); });

  if (ddOptimizer) ddOptimizer.addEventListener('click', () => { closeAllTbMenus(); navigate('/optimizer'); });



  // --- Toggle helper untuk semua menu topbar ---

  const menus = [

    { btn: 'uploadMenuBtn', dd: 'uploadDropdown' },

    { btn: 'notifBtn', dd: 'notifDropdown' },

    { btn: 'userMenuBtn', dd: 'userDropdown' }

  ];

  menus.forEach(({ btn, dd }) => {

    const b = document.getElementById(btn);

    const d = document.getElementById(dd);

    if (!b || !d) return;

    b.addEventListener('click', (e) => {

      e.stopPropagation();

      const isOpen = d.classList.contains('open');

      closeAllTbMenus();

      document.querySelectorAll('.custom-select-container.open').forEach(c => c.classList.remove('open'));

      if (!isOpen) {

        d.classList.add('open');

        b.setAttribute('aria-expanded', 'true');

        if (dd === 'notifDropdown') {

          loadNotifications();

          // Reset badge saat notifikasi dibuka

          localStorage.setItem('flowra_notif_seen', Date.now().toString());

          const badge = document.getElementById('notifBadge');

          if (badge) badge.style.display = 'none';

        }

      }

    });

  });

  // Klik di luar menutup semua dropdown

  document.addEventListener('click', (e) => {

    if (!e.target?.closest?.('.tb-menu, .custom-select-container, .custom-select-menu, .tb-dropdown')) {
      closeAllTbMenus();
    }

  });

  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAllTbMenus(); });



  // --- Auto-close dropdown ketika pengguna menggeser / scroll halaman ---
  const isAnyDropdownOpen = () => {
    return !!document.querySelector('.tb-dropdown.open, .custom-select-container.open, #dropdownExportLogs.open');
  };

  const isScrollableInternal = (target) => {
    if (!target || target === window || target === document) return false;
    const scrollEl = target.closest?.('#notifList, .custom-select-menu, .custom-select-container, .custom-select-options, .tb-dropdown, .tb-menu, #dropdownExportLogs');
    return !!scrollEl;
  };

  const handlePageScroll = (e) => {
    if (!isAnyDropdownOpen()) return;
    // Jangan tutup jika scroll murni terjadi di dalam elemen menu dropdown yang scrollable
    if (e.target && (
      e.target.id === 'notifList' ||
      e.target.closest?.('#notifList, .custom-select-menu, .custom-select-container, .custom-select-options, .tb-dropdown, .tb-menu, #dropdownExportLogs')
    )) {
      return;
    }
    closeAllTbMenus();
  };

  // Tangkap scroll di window, document, dan element scrollable (.content / #view / .main) dengan capture phase
  window.addEventListener('scroll', handlePageScroll, { capture: true, passive: true });
  document.addEventListener('scroll', handlePageScroll, { capture: true, passive: true });
  const viewEl = document.getElementById('view');
  if (viewEl) viewEl.addEventListener('scroll', handlePageScroll, { capture: true, passive: true });
  const mainEl = document.querySelector('.main');
  if (mainEl) mainEl.addEventListener('scroll', handlePageScroll, { capture: true, passive: true });

  // Deteksi swipe / geser jari di layar sentuh ponsel (touchmove & touchstart di luar)
  let touchStartY = 0;
  let touchStartX = 0;
  document.addEventListener('touchstart', (e) => {
    if (e.touches && e.touches[0]) {
      touchStartY = e.touches[0].clientY;
      touchStartX = e.touches[0].clientX;
    }
    // Jika dropdown sedang terbuka dan pengguna menyentuh area luar menu, langsung tutup seketika
    if (isAnyDropdownOpen()) {
      if (e.target && !e.target.closest('.tb-menu, .custom-select-container, .custom-select-menu, .tb-dropdown, #dropdownExportLogs')) {
        closeAllTbMenus();
      }
    }
  }, { passive: true });

  document.addEventListener('touchmove', (e) => {
    if (!isAnyDropdownOpen()) return;
    if (!e.touches || !e.touches[0]) return;
    // Jika gesture swipe terjadi di dalam daftar yang memang punya scroll internal, biarkan
    if (isScrollableInternal(e.target)) return;
    const deltaY = Math.abs(e.touches[0].clientY - touchStartY);
    const deltaX = Math.abs(e.touches[0].clientX - touchStartX);
    // Jika jari bergeser > 12px di luar menu (swipe / geser halaman), langsung tutup dropdown
    if (deltaY > 12 || deltaX > 12) {
      closeAllTbMenus();
    }
  }, { passive: true });

  // Deteksi mouse wheel di desktop
  document.addEventListener('wheel', (e) => {
    if (!isAnyDropdownOpen()) return;
    if (isScrollableInternal(e.target)) return;
    closeAllTbMenus();
  }, { passive: true });



  // Tutup dropdown saat navigasi popstate (tombol back/forward HP)

  window.addEventListener('popstate', () => {

    closeAllTbMenus();

  });



  // --- User info ---

  const uname = user.username || 'User';

  const displayName = uname.charAt(0).toUpperCase() + uname.slice(1);

  const initial = uname.charAt(0).toUpperCase();

  const planColors = { free: '#6b7280', starter: '#10b981', pro: '#6366f1', agency: '#f59e0b' };

  const planLabel = userPlan.charAt(0).toUpperCase() + userPlan.slice(1);

  const roleLabel = user.role === 'super_admin' ? 'Super Admin' : (isAdmin ? 'Admin' : planLabel);

  const roleColor = isAdmin ? '#ef4444' : (planColors[userPlan] || '#6b7280');

  const set = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };

  set('userMenuName', displayName);

  set('userDropName', displayName);

  set('userAvatar', initial);

  set('userAvatarLg', initial);

  const roleEl = document.getElementById('userMenuRole');

  if (roleEl) { roleEl.textContent = roleLabel; roleEl.style.color = roleColor; }

  set('userDropEmail', user.email || '');



  // --- Language toggle di dalam user menu ---

  const ddLang = document.getElementById('ddLangBtn');

  if (ddLang) {

    ddLang.addEventListener('click', (e) => {

      e.stopPropagation();

      window.currentLang = window.currentLang === 'id' ? 'en' : 'id';

      localStorage.setItem('flowra_lang', window.currentLang);

      if (window.applyTranslations) window.applyTranslations();

      if (window.router) window.router();

    });

  }



  // --- Theme toggle (mode gelap saja untuk saat ini) ---

  const themeBtn = document.getElementById('themeToggleBtn');

  if (themeBtn) {

    themeBtn.addEventListener('click', () => {

      toast(window.L ? window.L('Mode terang segera hadir. Saat ini hanya tersedia mode gelap.', 'Light mode coming soon. Currently only dark mode is available.') : 'Light mode coming soon. Currently only dark mode is available.', 'info');

    });

  }



  // --- Pengaturan (menu user) ---

  const ddSettings = document.getElementById('ddSettingsBtn');

  if (ddSettings) {

    ddSettings.addEventListener('click', () => {

      closeAllTbMenus();

    });

  }



  // --- Logout (menu user) ---

  const ddLogout = document.getElementById('ddLogoutBtn');

  const doLogout = async () => {

    try { await api('/auth/logout', { method: 'POST' }); } catch (err) {}

    localStorage.removeItem('flowra_session_token');

    localStorage.removeItem('flowra_user');

    localStorage.removeItem('flowra_media_token');

    window.location.href = basePath + 'login';

  };

  if (ddLogout) ddLogout.addEventListener('click', doLogout);

}



function closeAllTbMenus() {

  document.querySelectorAll('.tb-dropdown.open, #dropdownExportLogs.open').forEach(d => d.classList.remove('open'));

  document.querySelectorAll('.tb-menu [aria-expanded="true"]').forEach(b => b.setAttribute('aria-expanded', 'false'));

  document.querySelectorAll('.custom-select-container.open').forEach(c => c.classList.remove('open'));

}



function formatActivityNotificationText(a, isEN) {

  let text = a.message || a.metadata_title || a.event || '';

  const ev = (a.event || a.action || '').toLowerCase();



  if (!text || text === ev || text.startsWith('task.') || text.startsWith('upload.') || text.startsWith('render.') || text.startsWith('shorts.')) {

    if (ev.includes('upload.success') || ev.includes('upload.completed')) {

      return isEN 

        ? `Video "${a.metadata_title || 'Video'}" successfully uploaded to YouTube`

        : `Video "${a.metadata_title || 'Video'}" berhasil di-upload ke YouTube`;

    }

    if (ev.includes('upload.failed')) {

      return isEN 

        ? `Upload failed for "${a.metadata_title || 'Video'}"`

        : `Upload video gagal: "${a.metadata_title || 'Video'}"`;

    }

    if (ev.includes('upload.attempt_failed')) {

      return isEN ? 'Upload attempt failed, retrying...' : 'Percobaan upload gagal, sedang mencoba ulang...';

    }

    if (ev.includes('shorts.completed')) {

      return isEN 

        ? `TikTok Shorts completed: "${a.metadata_title || 'Shorts'}"`

        : `TikTok Shorts selesai diproses: "${a.metadata_title || 'Shorts'}"`;

    }

    if (ev.includes('shorts.failed')) {

      return isEN 

        ? 'TikTok Shorts processing failed'

        : 'TikTok Shorts gagal diproses';

    }

    if (ev.includes('render.completed')) {

      return isEN 

        ? `Video rendering completed: "${a.metadata_title || 'Video'}"`

        : `Render video selesai: "${a.metadata_title || 'Video'}"`;

    }

    if (ev.includes('render.failed')) {

      return isEN 

        ? 'Video rendering failed'

        : 'Render video gagal';

    }

    if (ev.includes('channel.connected')) {

      return isEN ? 'YouTube Channel successfully connected' : 'Channel YouTube berhasil terhubung';

    }

    if (ev.includes('channel.reconnect')) {

      return isEN ? 'YouTube Channel reconnect required' : 'Channel YouTube perlu dihubungkan ulang';

    }

    if (ev.includes('billing.approved')) {

      return isEN ? 'Subscription plan approved' : 'Paket langganan berhasil disetujui';

    }

    if (ev.includes('billing.rejected')) {

      return isEN ? 'Payment proof rejected' : 'Bukti pembayaran ditolak';

    }

  }



  if (isEN) {

    text = text.replace(/^"(.+)"\s*berhasil di-upload ke YouTube$/i, '"$1" successfully uploaded to YouTube');

    text = text.replace(/^Upload selesai:\s*(.*)$/i, 'Upload completed: $1');

    text = text.replace(/^Memulai upload:\s*(.*)$/i, 'Starting upload: $1');

    text = text.replace(/^TikTok Shorts selesai diproses:\s*(.*)$/i, 'TikTok Shorts completed: $1');

    text = text.replace(/^Memproses TikTok Shorts:\s*Mengimpor TikTok Shorts\.\.\.\s*(.*)$/is, 'Processing TikTok Shorts: Importing...\n$1');

    text = text.replace(/^Memproses TikTok Shorts:\s*(.*)$/i, 'Processing TikTok Shorts: $1');

    text = text.replace(/^TikTok Shorts gagal diproses:\s*(.*)$/i, 'TikTok Shorts failed: $1');

    text = text.replace(/^Memulai render:\s*(.*)$/i, 'Starting render: $1');

    text = text.replace(/^Render selesai:\s*(.*)$/i, 'Render completed: $1');

    text = text.replace(/^Render gagal:\s*(.*)$/i, 'Render failed: $1');

    text = text.replace(/^Upload gagal:\s*(.*)$/i, 'Upload failed: $1');

    text = text.replace(/^Percobaan\s*(\d+\/\d+):\s*(.*)$/i, 'Attempt $1: $2');

    text = text.replace(/^Thumbnail gagal:\s*(.*)$/i, 'Thumbnail failed: $1');

    text = text.replace(/^Channel YouTube berhasil terhubung$/i, 'YouTube Channel successfully connected');

    text = text.replace(/^Paket langganan berhasil disetujui$/i, 'Subscription plan approved');

    text = text.replace(/^Paket langganan disetujui$/i, 'Subscription plan approved');

  } else {

    text = text.replace(/^"(.+)"\s*successfully uploaded to YouTube$/i, '"$1" berhasil di-upload ke YouTube');

    text = text.replace(/^Upload completed:\s*(.*)$/i, 'Upload selesai: $1');

    text = text.replace(/^Starting upload:\s*(.*)$/i, 'Memulai upload: $1');

    text = text.replace(/^TikTok Shorts completed:\s*(.*)$/i, 'TikTok Shorts selesai diproses: $1');

    text = text.replace(/^TikTok Shorts failed:\s*(.*)$/i, 'TikTok Shorts gagal diproses: $1');

    text = text.replace(/^Render completed:\s*(.*)$/i, 'Render selesai: $1');

    text = text.replace(/^Render failed:\s*(.*)$/i, 'Render gagal: $1');

    text = text.replace(/^Upload failed:\s*(.*)$/i, 'Upload gagal: $1');

  }

  return text;

}

window.formatActivityNotificationText = formatActivityNotificationText;



// Muat notifikasi terbaru untuk dropdown lonceng, tampilkan badge jumlah notif baru.

let notificationDebounceTimer = null;

let notificationFetchInProgress = false;



function loadNotifications() {

  if (notificationDebounceTimer) clearTimeout(notificationDebounceTimer);

  notificationDebounceTimer = setTimeout(async () => {

    notificationDebounceTimer = null;

    if (notificationFetchInProgress) return;

    notificationFetchInProgress = true;

    try {

      await fetchNotificationsInternal();

    } finally {

      notificationFetchInProgress = false;

    }

  }, 120);

}



async function fetchNotificationsInternal() {

  const list = document.getElementById('notifList');

  if (!list) return;

  const isEN = window.currentLang === 'en';

  const notifHead = document.getElementById('notifHead');

  if (notifHead) notifHead.textContent = isEN ? 'Notifications' : 'Notifikasi';



  try {

    const activity = await api('/settings/activity?limit=15', { routeScoped: false });

    const badge = document.getElementById('notifBadge');

    if (!activity.length) {

      list.innerHTML = `<div class="empty-state text-sm" style="padding:16px 0">${isEN ? 'No notifications yet.' : 'Belum ada notifikasi.'}</div>`;

      if (badge) badge.style.display = 'none';

      return;

    }

    const ACT_FEED_SVGS = {

      fail: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>',

      ok: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><polyline points="16 9 10 15 8 13"/></svg>',

      warn: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',

      channel: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="20" height="15" x="2" y="7" rx="2"/><polyline points="17 2 12 7 7 2"/></svg>',

      billing: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 3h12l4 6-10 13L2 9Z"/></svg>',

      shorts: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="14" height="20" x="5" y="2" rx="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>',

      render: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="20" height="20" x="2" y="2" rx="2.18" ry="2.18"/><line x1="7" y1="2" x2="7" y2="22"/><line x1="17" y1="2" x2="17" y2="22"/><line x1="2" y1="12" x2="22" y2="12"/></svg>',

      bell: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>'

    };

    const iconFor = (ev) => {

      const e = String(ev || '').toLowerCase();

      if (/fail|error/i.test(e)) return { ico: ACT_FEED_SVGS.fail, cls: 'fail' };

      if (/success|complete/i.test(e)) return { ico: ACT_FEED_SVGS.ok, cls: 'ok' };

      if (/warn/i.test(e)) return { ico: ACT_FEED_SVGS.warn, cls: 'warn' };

      if (/channel/i.test(e)) return { ico: ACT_FEED_SVGS.channel, cls: 'ok' };

      if (/billing/i.test(e)) return { ico: ACT_FEED_SVGS.billing, cls: 'ok' };

      if (/shorts/i.test(e)) return { ico: ACT_FEED_SVGS.shorts, cls: 'ok' };

      if (/render/i.test(e)) return { ico: ACT_FEED_SVGS.render, cls: 'ok' };

      return { ico: ACT_FEED_SVGS.bell, cls: 'wait' };

    };



    // Hitung notif baru sejak terakhir kali dropdown dibuka

    const lastSeen = parseInt(localStorage.getItem('flowra_notif_seen') || '0', 10);

    const unreadCount = activity.filter(a => toEpochMilliseconds(a.created_at) > lastSeen).length;

    const latestTimestamp = activity.reduce((latest, item) => Math.max(latest, toEpochMilliseconds(item.created_at)), 0);

    if (notificationLastTimestamp && latestTimestamp > notificationLastTimestamp && unreadCount > 0) playNotificationSound();

    notificationLastTimestamp = Math.max(notificationLastTimestamp, latestTimestamp);



    if (badge) {

      if (unreadCount > 0) {

        badge.textContent = unreadCount > 99 ? '99+' : String(unreadCount);

        badge.style.display = 'flex';

      } else {

        badge.style.display = 'none';

      }

    }



    list.innerHTML = activity.map(a => {

      const m = iconFor(a.event || a.action);

      const text = formatActivityNotificationText(a, isEN);

      const isNew = toEpochMilliseconds(a.created_at) > lastSeen;

      return `

        <div class="notif-item${isNew ? ' notif-item--new' : ''}">

          <span class="notif-ico ${m.cls}">${m.ico}</span>

          <div class="notif-body">

            <div class="notif-text">${escapeHtml(text)}</div>

            <div class="notif-time">${formatTime(a.created_at)}</div>

          </div>

        </div>`;

    }).join('');

  } catch (e) {

    list.innerHTML = `<div class="empty-state text-sm" style="padding:16px 0">${isEN ? 'Failed to load notifications' : 'Gagal memuat notifikasi'}</div>`;

  }

}



function startNotificationPolling() {

  if (notificationPollTimer) clearInterval(notificationPollTimer);

  loadNotifications();

  notificationPollTimer = setInterval(() => {

    if (!document.hidden && (!socket || !socket.connected)) loadNotifications();

  }, 20000);

}



// ===== Init =====

document.addEventListener('DOMContentLoaded', async () => {

  if (appInitialized) return;

  appInitialized = true;



  const response = await api('/auth/me').catch(() => null);

  const user = response?.data;

  if (!user) {

    localStorage.removeItem('flowra_session_token');

    localStorage.removeItem('flowra_user');

    window.location.href = basePath + 'login';

    return;

  }

  localStorage.setItem('flowra_user', JSON.stringify(user));



  initSocket();

  initMobileMenu();

  const userPlan = user.plan || 'free';

  const isAdmin = hasAdminAccess(user);

  const isSuperAdmin = hasSuperAdminAccess(user);



  initTopbar(user, userPlan, isAdmin);

  document.addEventListener('pointerdown', unlockNotificationAudio, { once: true });

  document.addEventListener('keydown', unlockNotificationAudio, { once: true });

  startNotificationPolling();



  if (isAdmin) {

    const navUsers = document.getElementById('navUsers');

    const navLogs = document.getElementById('navLogs');

    const adminSep = document.getElementById('adminSeparator');

    if (navUsers) navUsers.style.display = 'flex';

    if (navLogs) navLogs.style.display = 'flex';

    if (adminSep) adminSep.style.display = 'block';

  }



  const navApiKeys = document.getElementById('navApiKeys');

  const apiKeyPlans = ['pro', 'agency'];

  if (navApiKeys) {

    navApiKeys.style.display = (isAdmin || apiKeyPlans.includes(userPlan)) ? 'flex' : 'none';

  }



  const ddTiktok = document.getElementById('ddTiktokBtn');

  if (ddTiktok && !isAdmin && userPlan === 'free') {

    // ddTiktok.style.display = 'none';

  }



  const navSchedule = document.getElementById('navSchedule');

  if (navSchedule && !isAdmin && userPlan === 'free') {

    navSchedule.setAttribute('title', 'Scheduling tersedia di paket Starter ke atas');

    navSchedule.style.opacity = '0.55';

    const lockEl = document.createElement('span');

    lockEl.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';

    lockEl.style.cssText = 'margin-left:auto;display:inline-flex;align-items:center;opacity:0.75;';

    navSchedule.appendChild(lockEl);

  }



  // Sidebar footer: kuota penggunaan harian + waktu reset.

  loadSidebarQuota();



  // i18n Translations toggle

  const applyTranslations = () => {

    const mapping = {

      'dashboard': 'dashboard',

      'tasks': 'tasks',

      'assets': 'assets',

      'metadata': 'metadata',

      'comments': 'comments',

      'schedule': 'schedule',

      'settings': 'settings',

      'billing': 'billing',

      'studio': 'studio',

      'optimizer': 'optimizer',

      'users': 'users',

      'apikeys': 'apikeys',

      'logs': 'logs'

    };

    

    document.querySelectorAll('.nav-item').forEach(n => {

      const routeName = n.dataset.route;

      const transKey = mapping[routeName];

      if (transKey) {

        const span = n.querySelector('span:not(.nav-icon)');

        if (span) span.textContent = window.__(transKey);

      }

    });



    const secMenu = document.getElementById('navSectionMenu');

    if (secMenu) secMenu.textContent = window.__('menu');

    const secAccount = document.getElementById('navSectionAccount');

    if (secAccount) secAccount.textContent = window.__('account');

    const secAdmin = document.getElementById('adminSeparator');

    if (secAdmin) secAdmin.textContent = window.__('admin');



    const bottomMapping = {

      'bn-dashboard': 'dashboard',

      'bn-tasks': 'tasks',

      'bn-assets': 'assets',

      'bn-schedule': 'schedule',

      'bn-comments': 'comments'

    };

    for (const [id, key] of Object.entries(bottomMapping)) {

      const el = document.getElementById(id);

      if (el) {

        const span = el.querySelector('span:not(.bn-icon)');

        if (span) span.textContent = window.__(key);

      }

    }



    // Label bahasa & dropdown item di menu user/topbar

    const en = window.currentLang === 'en';

    const setTxt = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };

    setTxt('ddLangPrefix', en ? 'Language: ' : 'Bahasa: ');

    setTxt('ddLangLabel', en ? 'English' : 'Indonesia');

    setTxt('ddSettingsLabel', en ? 'Settings' : 'Pengaturan');

    setTxt('ddLogoutLabel', en ? 'Logout Session' : 'Keluar Sesi');

    setTxt('ddImportSub', en ? 'Upload from device' : 'Upload dari perangkat');

    setTxt('ddTiktokSub', en ? 'Convert to Shorts' : 'Konversi ke Shorts');

    setTxt('ddLyricsTitle', 'Lyrics Video');

    setTxt('ddLyricsSub', en ? 'Create video from audio' : 'Buat video dari audio');

    setTxt('ddOptimizerSub', en ? 'Bypass TikTok / Shorts re-encode' : 'Bypass re-encode TikTok / Shorts');

    setTxt('notifHead', en ? 'Notifications' : 'Notifikasi');

    const notifBtn = document.getElementById('notifBtn');

    if (notifBtn) {

      notifBtn.setAttribute('title', en ? 'Notifications' : 'Notifikasi');

      notifBtn.setAttribute('aria-label', en ? 'Notifications' : 'Notifikasi');

    }

    const themeBtn = document.getElementById('themeToggleBtn');

    if (themeBtn) {

      themeBtn.setAttribute('title', en ? 'Theme (dark mode)' : 'Tema (mode gelap)');

      themeBtn.setAttribute('aria-label', en ? 'Toggle theme' : 'Ganti tema');

    }

    const hamBtn = document.getElementById('hamburgerBtn');

    if (hamBtn) {

      hamBtn.setAttribute('aria-label', en ? 'Open menu' : 'Buka menu');

    }

    const wsStatusText = document.getElementById('wsStatusText');

    const wsStatusDot = document.getElementById('wsStatus');

    if (wsStatusText && wsStatusDot) {

      if (wsStatusDot.classList.contains('online')) {

        wsStatusText.textContent = window.L('Terhubung', 'Connected');

      } else if (wsStatusDot.classList.contains('offline')) {

        wsStatusText.textContent = window.L('Terputus', 'Disconnected');

      } else {

        wsStatusText.textContent = window.L('Menghubungkan...', 'Connecting...');

      }

    }

    // Terjemahkan seluruh DOM statis (topbar, sidebar) + aktifkan observer.

    if (window.applyI18nDOM) window.applyI18nDOM();

  };

  window.applyTranslations = applyTranslations;



  applyTranslations();



  router();

});



// Expose global

window.api = api;

window.apiUpload = apiUpload;

window.toast = toast;

window.toastAiUsage = toastAiUsage;

window.showModal = showModal;

window.closeModal = closeModal;

window.openImportModal = openImportModal;

window.openTikTokModal = openTikTokModal;

window.confirmDialog = confirmDialog;

window.promptDialog = promptDialog;

window.formatTime = formatTime;

window.formatDate = formatDate;

window.formatBytes = formatBytes;

window.statusBadge = statusBadge;

window.escapeHtml = escapeHtml;

window.basePath = basePath;



// Helper: buat URL ke /data/ dengan media-token bertanda-tangan sebagai query param.

// Browser tidak bisa kirim Authorization header saat load <video src> atau <img src>,

// jadi dipakai media-token HMAC berumur pendek (bukan session token mentah) via ?mt=.

let __mediaToken = localStorage.getItem('flowra_media_token') || '';

window.__mediaToken = __mediaToken;



async function refreshMediaToken() {

  const controller = new AbortController();

  const timeoutId = setTimeout(() => controller.abort(), 20000);

  try {

    const token = localStorage.getItem('flowra_session_token');

    if (!token) return '';

    const res = await fetch(API + '/auth/media-token', {

      headers: { 'Authorization': 'Bearer ' + token },

      signal: controller.signal

    });

    if (!res.ok) return __mediaToken;

    const data = await res.json();

    __mediaToken = data?.data?.token || '';

    window.__mediaToken = __mediaToken;

    if (__mediaToken) localStorage.setItem('flowra_media_token', __mediaToken);

  } catch { /* keep existing token */ }

  finally { clearTimeout(timeoutId); }

  return __mediaToken;

}

window.refreshMediaToken = refreshMediaToken;

window.getMediaToken = function() {

  return window.__mediaToken || localStorage.getItem('flowra_media_token') || '';

};



// Ambil media token saat load & refresh tiap 5 jam (TTL 7 hari)

if (localStorage.getItem('flowra_session_token')) {

  refreshMediaToken();

  setInterval(refreshMediaToken, 5 * 60 * 60 * 1000);

}



window.dataUrl = function(relativePath) {

  if (!relativePath) return '';

  const clean = String(relativePath).trim().replace(/^\/+/, '');

  const sep = clean.includes('?') ? '&' : '?';

  const sessionToken = localStorage.getItem('flowra_session_token') || '';

  const prefix = (window.basePath || '/').endsWith('/') ? (window.basePath || '/') : (window.basePath + '/');

  const fullPath = prefix + clean;

  if (__mediaToken) {

    return fullPath + sep + 'mt=' + encodeURIComponent(__mediaToken);

  }

  if (sessionToken) {

    return fullPath + sep + 'token=' + encodeURIComponent(sessionToken);

  }

  return fullPath;

};



// Auto retry media on token expiry and fallback to icon on permanent failure

window.addEventListener('error', async (e) => {

  const target = e.target;

  if (target && (target.tagName === 'IMG' || target.tagName === 'VIDEO' || target.tagName === 'SOURCE')) {

    const src = target.src || target.currentSrc;

    if (src && src.includes('/data/') && !target.__hasRetriedAuth) {

      target.__hasRetriedAuth = true;

      const newToken = await refreshMediaToken();

      const sessionToken = localStorage.getItem('flowra_session_token') || '';

      try {

        const url = new URL(src, window.location.origin);

        if (newToken) url.searchParams.set('mt', newToken);

        else if (sessionToken) url.searchParams.set('token', sessionToken);

        if (target.tagName === 'SOURCE') {

          const parent = target.parentElement;

          target.src = url.toString();

          if (parent && typeof parent.load === 'function') parent.load();

        } else {

          target.src = url.toString();

        }

      } catch (_) {}

    } else {

      const fallbackTarget = (target.tagName === 'SOURCE') ? target.parentElement : target;

      if (fallbackTarget && fallbackTarget.dataset && fallbackTarget.dataset.fallbackIcon) {

        const span = document.createElement('span');

        span.className = 'task-icon';

        span.textContent = fallbackTarget.dataset.fallbackIcon;

        fallbackTarget.replaceWith(span);

      }

    }

  }

}, true);

