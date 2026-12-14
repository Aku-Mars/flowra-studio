// Tasks view — upload/render queue management
const T_ICONS = {
  list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 17 2 2 4-4"/><path d="m3 7 2 2 4-4"/><path d="M13 6h8"/><path d="M13 12h8"/><path d="M13 18h8"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="M12 5v14"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>',
  spin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" class="ic-spin"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>',
  calendar: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;margin-right:2px"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>',
  tiktok: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;margin-right:2px"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
  render: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;margin-right:2px"><rect x="2" y="2" width="20" height="20" rx="2.18" ry="2.18"/><line x1="7" x2="7" y1="2" y2="22"/><line x1="17" x2="17" y1="2" y2="22"/><line x1="2" x2="22" y1="12" y2="12"/></svg>',
  warn: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;margin-right:2px"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
  copy: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>',
  chat: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>'
};

// SWR in-memory cache for tasks to enable 0ms instant navigation
window.__tasksCache = window.__tasksCache || null;
window.__tasksCacheTime = window.__tasksCacheTime || 0;
window.__tasksPrefetchPromise = null;

window.__setTasksCache = function(tasks) {
  if (Array.isArray(tasks)) {
    window.__tasksCache = tasks;
    window.__tasksCacheTime = Date.now();
  }
};

window.__invalidateTasksCache = function() {
  window.__tasksCache = null;
  window.__tasksCacheTime = 0;
};

window.__prefetchTasks = function() {
  if (window.__tasksPrefetchPromise) return window.__tasksPrefetchPromise;
  if (window.__tasksCache && (Date.now() - (window.__tasksCacheTime || 0) < 8000)) {
    return Promise.resolve(window.__tasksCache);
  }
  const token = localStorage.getItem('flowra_session_token');
  if (!token) return Promise.resolve(null);

  window.__tasksPrefetchPromise = api('/tasks', { routeScoped: false })
    .then(data => {
      if (Array.isArray(data)) {
        window.__tasksCache = data;
        window.__tasksCacheTime = Date.now();
      }
      window.__tasksPrefetchPromise = null;
      return data;
    })
    .catch(() => {
      window.__tasksPrefetchPromise = null;
    });

  return window.__tasksPrefetchPromise;
};

function renderTaskSkeletons(count = 4) {
  let html = '';
  for (let i = 0; i < count; i++) {
    html += `
      <div class="task-item task-item-skeleton">
        <div class="skel skel-check"></div>
        <div class="skel skel-thumb"></div>
        <div class="task-info" style="display:flex; flex-direction:column; gap:6px;">
          <div class="skel" style="height:14px; width:${45 + (i % 3) * 15}%;"></div>
          <div class="skel" style="height:11px; width:${25 + (i % 2) * 10}%;"></div>
        </div>
        <div class="task-actions" style="display:flex; gap:6px;">
          <div class="skel skel-btn"></div>
          <div class="skel" style="width:28px; height:28px; border-radius:var(--radius-sm);"></div>
        </div>
      </div>
    `;
  }
  return html;
}

window.TasksView = async function() {
  const L = window.L;
  const view = document.getElementById('view');

  view.innerHTML = `
    <div class="page-fade">
      <div class="page-head">
        <div class="page-head-text">
          <h2>${T_ICONS.list}<span>${L('Daftar Tugas', 'Tasks')}</span></h2>
          <p>${L('Pantau dan kelola antrian render serta upload video ke YouTube.', 'Monitor and manage your render queue and YouTube video uploads.')}</p>
        </div>
        <div class="page-head-actions">
          <button class="btn btn-primary" data-action="importVideo">
            ${T_ICONS.plus}<span>Import Video</span>
          </button>
        </div>
      </div>

      <div class="toolbar task-status-toolbar">
        <div class="seg-tabs-scroll-wrap" id="statusTabsWrap">
          <button type="button" class="seg-scroll-hint seg-scroll-prev" aria-label="${L('Geser tab ke kiri', 'Scroll tabs left')}" tabindex="-1">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>
          </button>
          <div class="seg-tabs" id="statusTabs">
            <button class="seg-tab active" data-status="">${L('Semua', 'All')} <span class="seg-count" data-count=""></span></button>
            <button class="seg-tab" data-status="pending">${L('Menunggu', 'Pending')} <span class="seg-count" data-count="pending"></span></button>
            <button class="seg-tab" data-status="queued">${L('Antrian', 'Queued')} <span class="seg-count" data-count="queued"></span></button>
            <button class="seg-tab" data-status="uploading">${L('Mengunggah', 'Uploading')} <span class="seg-count" data-count="uploading"></span></button>
            <button class="seg-tab" data-status="rendering">${L('Merender', 'Rendering')} <span class="seg-count" data-count="rendering"></span></button>
            <button class="seg-tab" data-status="scheduled">${L('Terjadwal', 'Scheduled')} <span class="seg-count" data-count="scheduled"></span></button>
            <button class="seg-tab" data-status="completed">${L('Selesai', 'Completed')} <span class="seg-count" data-count="completed"></span></button>
            <button class="seg-tab" data-status="failed">${L('Gagal', 'Failed')} <span class="seg-count" data-count="failed"></span></button>
          </div>
          <button type="button" class="seg-scroll-hint seg-scroll-next" aria-label="${L('Geser tab ke kanan', 'Scroll tabs right')}" tabindex="-1">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>
          </button>
        </div>
      </div>

      <div class="task-controls-bar">
        <div class="task-controls-left">
          <label class="checkbox-custom pick-all" title="${L('Pilih semua task', 'Select all tasks')}">
            <input type="checkbox" id="selectAllTasks">
            <span class="checkmark"></span>
            <span class="pick-all-label">${L('Pilih semua', 'Select all')}</span>
          </label>
          <button class="btn btn-sm btn-danger task-bulk-delete-btn" id="bulkDeleteBtn" style="display:none" data-action="bulkDeleteTasks">
            ${T_ICONS.trash}<span>${L('Hapus Terpilih', 'Delete Selected')} (<span id="bulkCount">0</span>)</span>
          </button>
        </div>
        <div class="task-controls-right">
          <div class="task-sort-wrap" style="display:inline-flex; align-items:center; gap:6px;">
            <select id="taskSortSelect" class="select select-sm task-sort-select" aria-label="${L('Urutan Tugas', 'Sort Tasks')}">
              <option value="smart">${L('Urutan Cerdas (Default)', 'Smart Priority (Default)')}</option>
              <option value="scheduled_asc">${L('Jadwal Terdekat', 'Earliest Scheduled')}</option>
              <option value="created_desc">${L('Terbaru Dibuat', 'Newest Created')}</option>
              <option value="manual">${L('Urutan Manual', 'Manual Order')}</option>
            </select>
            <span class="help-tip" data-tip="smart-sort" tabindex="0">?<span class="tip-popover">${L('Urutan cerdas: tugas aktif & belum terjadwal di atas, diikuti jadwal terdekat, lalu selesai.', 'Smart order: active & unscheduled tasks first, followed by earliest schedule, then completed.')}</span></span>
          </div>
        </div>
      </div>

      <input type="hidden" id="filterStatus" value="">

      <div class="card data-panel" style="padding:14px">
        <div class="task-list" id="taskList"></div>
      </div>
    </div>
    <button id="scrollBottomBtn" class="scroll-fab" title="${L('Scroll ke bawah', 'Scroll to bottom')}" aria-label="${L('Scroll ke bawah', 'Scroll to bottom')}" style="display:none">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14"/><path d="m19 12-7 7-7-7"/></svg>
    </button>
  `;

  // Tombol melayang untuk scroll ke paling bawah. Muncul hanya bila konten
  // bisa di-scroll dan user belum berada di dasar. Scroll container = #view.
  (function initScrollFab() {
    const fab = document.getElementById('scrollBottomBtn');
    if (!fab) return;
    const atBottom = () => (view.scrollHeight - view.scrollTop - view.clientHeight) < 40;
    const sync = () => {
      // Bila view sudah pindah halaman, tombol tak lagi di DOM → lepas listener.
      if (!fab.isConnected) {
        view.removeEventListener('scroll', sync);
        if (view.__scrollFabHandler === sync) view.__scrollFabHandler = null;
        return;
      }
      const scrollable = view.scrollHeight - view.clientHeight > 80;
      fab.style.display = (scrollable && !atBottom()) ? 'flex' : 'none';
    };
    // Hapus listener lama bila view di-render ulang, agar tidak menumpuk.
    if (view.__scrollFabHandler) view.removeEventListener('scroll', view.__scrollFabHandler);
    view.__scrollFabHandler = sync;
    view.addEventListener('scroll', sync, { passive: true });
    fab.addEventListener('click', () => {
      view.scrollTo({ top: view.scrollHeight, behavior: 'smooth' });
    });
    // Sinkron awal & setelah daftar termuat (tinggi konten bisa berubah).
    setTimeout(sync, 100);
    view.__scrollFabSync = sync;
  })();

  if (window.setupScrollHints) window.setupScrollHints('statusTabsWrap', 'statusTabs');

  function renderOptsSummary(opts) {
    if (!opts) return '';
    const o = typeof opts === 'string' ? JSON.parse(opts) : opts;
    const parts = [];
    if (o.platform_bypass || o.optimize_bypass) parts.push('BYPASS (BT.709)');
    if (o.transcode) parts.push(o.transcode.toUpperCase());
    if (o.resize) parts.push(o.resize);
    if (o.compress) parts.push('compress');
    if (o.intro) parts.push('intro');
    if (o.outro) parts.push('outro');
    if (o.watermark) parts.push('watermark');
    return parts.length ? parts.join(' • ') : '';
  }

  // FIX: Normalisasi path preview video agar benar.
  // Mendukung path absolut server (.../data/videos/user_4/foo.mp4), path relatif /data/...,
  // maupun bare filename dengan fallback folder.
  function relFromDataPath(absPath, fallbackFolder) {
    if (!absPath) return null;
    let norm = String(absPath).replace(/\\/g, '/').trim();
    const idx = norm.indexOf('/data/');
    if (idx !== -1) return norm.slice(idx + 6).replace(/^\/+/, '');
    if (norm.startsWith('data/')) return norm.slice(5).replace(/^\/+/, '');
    if (fallbackFolder && !norm.includes('/')) return fallbackFolder + '/' + norm;
    return norm.replace(/^\/+/, '');
  }
  function mediaFromRel(rel) {
    return dataUrl('data/' + rel.split('/').map(encodeURIComponent).join('/'));
  }
  function resolveVideoSrc(t) {
    const playOverlay = `<span class="task-thumb-play-overlay"><svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg></span>`;
    const fallbackSvg = `<div class="task-thumb-video" title="${escapeHtml(t.metadata_title || 'Video')}"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="6 4 20 12 6 20 6 4"/></svg></div>`;
    const titleAttr = escapeHtml(t.metadata_title || 'Video');

    // 1. Explicit / Custom YouTube thumbnail
    if (t.thumbnail_path) {
      const rel = relFromDataPath(t.thumbnail_path, 'thumbnails');
      if (rel) {
        return `<div class="task-thumb-wrap" data-preview-task="${t.id}" style="cursor:pointer" title="${L('Klik untuk tonton preview', 'Click to preview video')}">
          <img src="${mediaFromRel(rel)}" loading="lazy" class="task-thumb" data-fallback-title="${titleAttr}" alt="">
          ${playOverlay}
        </div>`;
      }
    }

    // 2. Pre-cached thumbnail dari backend (thumb_rel / thumbRel dari asset_thumbs)
    const cachedRel = t.thumb_rel || t.thumbRel;
    if (cachedRel) {
      return `<div class="task-thumb-wrap" data-preview-task="${t.id}" style="cursor:pointer" title="${L('Klik untuk tonton preview', 'Click to preview video')}">
        <img src="${mediaFromRel(cachedRel)}" loading="lazy" class="task-thumb" data-fallback-title="${titleAttr}" alt="">
        ${playOverlay}
      </div>`;
    }

    // 3. Fallback video: otomatis ambil poster frame dari server via /api/assets/thumbnail?rel=... (hanya jika video fisik masih ada)
    const videoTarget = t.rendered_path || t.source_path;
    if (videoTarget && t.video_exists !== false) {
      const videoRel = relFromDataPath(videoTarget, 'videos');
      if (videoRel) {
        const mt = (window.getMediaToken && window.getMediaToken()) || window.__mediaToken || localStorage.getItem('flowra_media_token') || '';
        const authQuery = mt ? ('&mt=' + encodeURIComponent(mt)) : (localStorage.getItem('flowra_session_token') ? ('&token=' + encodeURIComponent(localStorage.getItem('flowra_session_token'))) : '');
        const thumbSrc = (window.basePath || '/') + 'api/assets/thumbnail?rel=' + encodeURIComponent(videoRel) + authQuery;
        return `<div class="task-thumb-wrap" data-preview-task="${t.id}" style="cursor:pointer" title="${L('Klik untuk tonton preview', 'Click to preview video')}">
          <img src="${thumbSrc}" loading="lazy" class="task-thumb" data-fallback-title="${titleAttr}" alt="">
          ${playOverlay}
        </div>`;
      }
    }

    // 4. Default video placeholder jika tidak ada file video sama sekali
    return fallbackSvg;
  }

  function updateTabCounts(allTasks) {
    const counts = {};
    allTasks.forEach(t => { counts[t.status] = (counts[t.status] || 0) + 1; });
    document.querySelectorAll('#statusTabs .seg-count').forEach(el => {
      const key = el.dataset.count;
      const n = key ? (counts[key] || 0) : allTasks.length;
      el.textContent = n;
      el.style.display = n > 0 ? '' : 'none';
    });
  }

  function sortTasksList(taskList, sortMode = 'smart') {
    const arr = [...taskList];
    if (sortMode === 'smart') {
      return arr.sort((a, b) => {
        // Tier 1: Belum terjadwal & proses aktif (pending, queued, rendering, uploading, failed, rendered tanpa jadwal)
        // Tier 2: Terjadwal (scheduled / scheduled_at ada) -> diurutkan dari hari yang paling dekat (scheduled_at ASC)
        // Tier 3: Selesai (completed)
        const getTier = (t) => {
          if (t.status === 'completed') return 3;
          if (t.status === 'scheduled' || (t.scheduled_at && t.status !== 'completed')) return 2;
          return 1;
        };
        const tierA = getTier(a);
        const tierB = getTier(b);
        if (tierA !== tierB) return tierA - tierB;

        // Dalam Tier 2: hari paling dekat dulu (scheduled_at ASC)
        if (tierA === 2) {
          const sa = Number(a.scheduled_at) || 0;
          const sb = Number(b.scheduled_at) || 0;
          if (sa !== sb) return sa - sb;
        }

        // Dalam Tier 3: selesai / rilis terbaru dulu (scheduled_at DESC / updated_at DESC)
        if (tierA === 3) {
          const timeA = Number(a.scheduled_at || a.updated_at || a.created_at) || 0;
          const timeB = Number(b.scheduled_at || b.updated_at || b.created_at) || 0;
          if (timeA !== timeB) return timeB - timeA;

          const upA = Number(a.updated_at || a.created_at) || 0;
          const upB = Number(b.updated_at || b.created_at) || 0;
          if (upA !== upB) return upB - upA;

          return (b.id || 0) - (a.id || 0);
        }

        // Tier 1: ID terbaru
        return (b.id || 0) - (a.id || 0);
      });
    }
    if (sortMode === 'scheduled_asc') {
      return arr.sort((a, b) => {
        const sa = a.scheduled_at ? Number(a.scheduled_at) : Infinity;
        const sb = b.scheduled_at ? Number(b.scheduled_at) : Infinity;
        if (sa !== sb) return sa - sb;
        return (b.id || 0) - (a.id || 0);
      });
    }
    if (sortMode === 'created_desc') {
      return arr.sort((a, b) => (b.id || 0) - (a.id || 0));
    }
    if (sortMode === 'manual') {
      return arr.sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0) || (a.id || 0) - (b.id || 0));
    }
    return arr;
  }

  let defaultLang = 'id';

  function formatTaskError(rawError) {
    if (!rawError) return null;
    const str = String(rawError).trim();
    const user = JSON.parse(localStorage.getItem('flowra_user') || '{}');
    const isAdmin = window.hasAdminAccess ? window.hasAdminAccess(user) : (user.role === 'admin' || user.role === 'super_admin');

    // 1. Sesi YouTube kedaluwarsa / unauthorized_client / oauth
    if (/unauthorized_client|invalid_grant|refresh_token|token expired|invalid_token|oauth/i.test(str)) {
      return {
        badgeText: L('Perlu Relog Kanal', 'Reconnect Channel'),
        shortTitle: L('Sesi YouTube kedaluwarsa, silakan hubungkan ulang saluran di menu Saluran / Settings', 'YouTube session expired, please reconnect channel in Channels / Settings'),
        isAuthError: true
      };
    }

    // 2. Kredensial / Kunci Enkripsi (FLOWRA_ENC_KEY, FLOWRA_MEDIA_SECRET)
    if (/FLOWRA_ENC_KEY|FLOWRA_MEDIA_SECRET|token_encryption_key|Gagal dekripsi token/i.test(str)) {
      if (!isAdmin) {
        return {
          badgeText: L('Gangguan Autentikasi', 'Auth System Error'),
          shortTitle: L('Gangguan autentikasi internal. Silakan hubungi admin.', 'Internal auth error. Please contact admin.')
        };
      }
      return {
        badgeText: L('Kunci Enkripsi Belum Diatur', 'Encryption Key Missing'),
        shortTitle: L('FLOWRA_ENC_KEY belum diatur pada environment production', 'FLOWRA_ENC_KEY is not configured in production environment')
      };
    }

    // 3. Konfigurasi Client Secret (client_secret.json)
    if (/client_secret/i.test(str)) {
      if (!isAdmin) {
        return {
          badgeText: L('Kanal Belum Siap', 'Channel Not Ready'),
          shortTitle: L('Konfigurasi kanal belum lengkap. Silakan hubungi admin.', 'Channel setup incomplete. Please contact admin.')
        };
      }
      return {
        badgeText: L('Client Secret Belum Ada', 'Client Secret Missing'),
        shortTitle: L('client_secret.json belum ditemukan di data/config/', 'client_secret.json not found in data/config/')
      };
    }

    // 4. Kuota YouTube / Limit paket
    if (/quotaExceeded|uploadLimitExceeded|dailyLimitExceeded|Batas upload paket/i.test(str)) {
      return {
        badgeText: L('Batas Kuota Tercapai', 'Quota Limit Exceeded'),
        shortTitle: L('Batas kuota upload harian atau paket telah habis', 'Daily upload or plan quota limit has been exhausted')
      };
    }

    // 5. Video File Not Found / ENOENT
    if (/Video file not found|ENOENT|file not found/i.test(str)) {
      return {
        badgeText: L('File Video Tidak Ada', 'Video File Missing'),
        shortTitle: L('File video sumber tidak ditemukan di server', 'Source video file not found on server')
      };
    }

    // 6. Network Timeout
    if (/ETIMEDOUT|ECONNRESET|network timeout|timeout/i.test(str)) {
      return {
        badgeText: L('Koneksi Timeout', 'Connection Timeout'),
        shortTitle: L('Koneksi jaringan ke YouTube timeout / terputus', 'Network connection to YouTube timed out')
      };
    }

    // 7. Database / SQLite error
    if (/sqlite|database|syntaxerror|referenceerror|typeerror|eacces|err_/i.test(str)) {
      if (!isAdmin) {
        return {
          badgeText: L('Gangguan Sistem', 'System Error'),
          shortTitle: L('Terjadi kendala pada sistem. Silakan coba sesaat lagi.', 'A system error occurred. Please try again shortly.')
        };
      }
      return {
        badgeText: L('Kesalahan Basis Data', 'Database Error'),
        shortTitle: L('Terjadi kesalahan query atau struktur database', 'Database query or structure error')
      };
    }

    // Fallback bersih: mask path absolut dan hex
    let safeStr = str
      .replace(/\/var\/www\/html\/[^\s:]+/g, '[APP_DIR]')
      .replace(/FLOWRA_[A-Z_]+=[^\s]+/g, '[REDACTED]')
      .replace(/([a-f0-9]{32,64})/gi, '[REDACTED_HASH]');

    const lines = safeStr.split('\n').map(l => l.trim()).filter(Boolean);
    let meaningful = lines[lines.length - 1] || safeStr;
    meaningful = meaningful.replace(/^Error:\s*/i, '').replace(/^FFmpeg (shorts )?error \(code \d+\):\s*/i, '').trim();
    if (meaningful.length > 40) meaningful = meaningful.slice(0, 37) + '...';

    return {
      badgeText: meaningful || L('Gagal', 'Failed'),
      shortTitle: (meaningful || L('Terjadi kesalahan', 'An error occurred')).slice(0, 100)
    };
  }

  const PROCESSING = ['queued', 'uploading', 'rendering'];
  const PAGE_SIZE = 25;
  let displayedCount = PAGE_SIZE;

  function renderTaskList(allTasks, isSilent = false) {
    const list = document.getElementById('taskList');
    if (!list) return;
    updateTabCounts(allTasks);

    const status = document.getElementById('filterStatus') ? document.getElementById('filterStatus').value : '';
    const filtered = status ? allTasks.filter(t => t.status === status) : allTasks;
    const savedSort = localStorage.getItem('flowra_task_sort') || 'smart';
    const sortSelect = document.getElementById('taskSortSelect');
    if (sortSelect && sortSelect.value !== savedSort) sortSelect.value = savedSort;
    const currentSort = sortSelect ? sortSelect.value : savedSort;
    const tasks = sortTasksList(filtered, currentSort);

    const selectAll = document.getElementById('selectAllTasks');
    const bulkBtn = document.getElementById('bulkDeleteBtn');
    if (bulkBtn) bulkBtn.style.setProperty('display', 'none', 'important');

    if (tasks.length === 0) {
      list.innerHTML = `<div class="empty-premium"><div class="empty-ic">${T_ICONS.list}</div><h3>${L('Belum ada task', 'No tasks yet')}</h3><p>${L('Import video atau tambahkan dari TikTok untuk memulai antrian upload.', 'Import a video or add from TikTok to start the upload queue.')}</p></div>`;
      if (selectAll) {
        selectAll.checked = false;
        selectAll.indeterminate = false;
        selectAll.disabled = true;
      }
      if (view.__scrollFabSync) view.__scrollFabSync();
      return;
    }

    if (selectAll) {
      selectAll.disabled = false;
      selectAll.checked = false;
      selectAll.indeterminate = false;
    }

    displayedCount = Math.min(tasks.length, PAGE_SIZE);

    function renderTasksBatch() {
      const slice = tasks.slice(0, displayedCount);
      const itemsHtml = slice.map(t => {
        const isProcessing = PROCESSING.includes(t.status);
        const optsSummary = renderOptsSummary(t.render_options);
        const errInfo = formatTaskError(t.error);
        return `
        <div class="task-item" data-task-id="${t.id}">
          <label class="checkbox-custom">
            <input type="checkbox" class="task-checkbox" data-id="${t.id}">
            <span class="checkmark"></span>
          </label>
          ${resolveVideoSrc(t)}
          <div class="task-info" data-action="editTask" data-id="${t.id}" title="${L('Klik untuk edit task', 'Click to edit task')}">
            <div class="task-name">${escapeHtml(t.metadata_title || t.source_path.split(/[\/\\]/).pop())}</div>
            <div class="task-meta">
              <span>${escapeHtml(t.channel_title || L('Tanpa channel', 'No channel'))}</span>
              ${t.scheduled_at ? `<span class="task-date">${T_ICONS.calendar} ${formatDate(t.scheduled_at)}</span>` : ''}
              <span>${t.source === 'tiktok' ? `${T_ICONS.tiktok} TikTok` : t.mode === 'render' ? `${T_ICONS.render} Render+Upload` : 'Direct'}</span>
              ${statusBadge(t.status)}
              ${errInfo ? `<span class="task-error-badge" data-action="showTaskError" data-id="${t.id}" title="${escapeHtml(errInfo.shortTitle)}"><span class="task-err-icon">${T_ICONS.warn}</span><span class="task-err-text">${escapeHtml(errInfo.badgeText)}</span><span class="task-err-more">(${L('Detail', 'Detail')})</span></span>` : ''}
            </div>
            ${optsSummary ? `<div class="task-meta text-muted">${optsSummary}</div>` : ''}
            ${isProcessing ? `<div class="progress-bar"><div class="progress-fill" data-progress="${t.id}" style="width:${t.progress||0}%"></div></div><div class="progress-text" data-progress-msg="${t.id}">${t.progress||0}%</div>` : ''}
          </div>
          ${(() => {
            const btns = [];
            if (t.status === 'failed' || t.status === 'render_failed') {
              btns.push(`<button class="btn btn-sm btn-ghost" data-action="retryTask" data-id="${t.id}">Retry</button>`);
            }
            if (t.status === 'pending') {
              btns.push(`<button class="btn btn-sm btn-primary" data-action="startTask" data-id="${t.id}">Start</button>`);
            }
            if (t.status === 'rendered' && t.channel_id) {
              btns.push(`<button class="btn btn-sm btn-primary" data-action="startTask" data-id="${t.id}">Upload</button>`);
            }
            if (t.youtube_video_id) {
              btns.push(`<a class="btn btn-sm btn-ghost" href="https://youtube.com/watch?v=${encodeURIComponent(t.youtube_video_id)}" target="_blank" rel="noopener noreferrer">${L('Lihat', 'View')}</a>`);
            }
            if (isProcessing) {
              btns.push(`<span class="task-processing-badge" title="${L('Sedang diproses', 'Processing')}">${T_ICONS.spin}<span>${L('Memproses', 'Processing')}</span></span>`);
            }
            return btns.length > 0 ? `<div class="task-actions">${btns.join('')}</div>` : '';
          })()}
        </div>
      `;
      }).join('');

      const moreHtml = displayedCount < tasks.length
        ? `<div class="load-more-wrap text-center" style="padding:14px 0;text-align:center"><button class="btn btn-ghost btn-sm" id="loadMoreTasksBtn">${L('Muat Lebih Banyak', 'Load More')} (${tasks.length - displayedCount} ${L('tersisa', 'remaining')})</button></div>`
        : '';

      list.innerHTML = itemsHtml + moreHtml;
      if (window.initLazyVideos) window.initLazyVideos(list);

      const loadMoreBtn = list.querySelector('#loadMoreTasksBtn');
      if (loadMoreBtn) {
        loadMoreBtn.onclick = () => {
          displayedCount = Math.min(tasks.length, displayedCount + PAGE_SIZE);
          renderTasksBatch();
        };
      }
      if (view.__scrollFabSync) setTimeout(view.__scrollFabSync, 50);
    }
    renderTasksBatch();
  }

  async function load(isSilent = false) {
    const list = document.getElementById('taskList');
    if (!isSilent && !window.__tasksCache && list) {
      list.innerHTML = renderTaskSkeletons(4);
    }
    try {
      const allTasks = await api('/tasks');
      window.__tasksCache = allTasks;
      window.__tasksCacheTime = Date.now();
      renderTaskList(allTasks, isSilent);
    } catch (err) {
      if (err.name === 'AbortError' || err.isRouteChanged) return;
      if (!isSilent && list) {
        list.innerHTML = `<div class="empty-premium"><div class="empty-ic">${T_ICONS.warn}</div><h3>${L('Gagal memuat daftar tugas', 'Failed to load task list')}</h3><p style="color:var(--text-muted);font-size:13px;margin:8px 0;">${escapeHtml(err.message || 'Error')}</p><button class="btn btn-sm btn-secondary" data-action="reloadTasks">${L('Coba Lagi', 'Retry')}</button></div>`;
      }
    }
  }

  const sortSel = document.getElementById('taskSortSelect');
  if (sortSel && !sortSel.__hasSortListener) {
    sortSel.__hasSortListener = true;
    sortSel.value = localStorage.getItem('flowra_task_sort') || 'smart';
    sortSel.addEventListener('change', (e) => {
      localStorage.setItem('flowra_task_sort', e.target.value);
      if (window.__tasksCache) {
        renderTaskList(window.__tasksCache, true);
      } else {
        load(false);
      }
    });
  }

  registerAction('retryTask', async (id) => {
    try {
      await api(`/tasks/${id}/retry`, { method: 'POST' });
      toast(L('Task di-retry', 'Task retried'), 'success');
      window.__invalidateTasksCache();
      load(false);
    } catch (e) { toast(e.message, 'error'); }
  });
  registerAction('startTask', async (id) => {
    try {
      await api(`/tasks/${id}/start`, { method: 'POST' });
      toast(L('Task dimulai', 'Task started'), 'success');
      window.__invalidateTasksCache();
      load(false);
    } catch (e) { toast(e.message, 'error'); }
  });
  registerAction('deleteTask', async (id) => {
    if (!(await confirmDialog(L('Hapus task ini?', 'Delete this task?'), { title: L('Hapus Task', 'Delete Task'), confirmText: L('Hapus', 'Delete'), danger: true }))) return;
    try {
      await api(`/tasks/${id}`, { method: 'DELETE' });
      toast(L('Task dihapus', 'Task deleted'), 'success');
      closeModal();
      window.__invalidateTasksCache();
      load(false);
    } catch (e) { toast(e.message, 'error'); }
  });

  registerAction('editTask', async (id) => {
    const cachedTask = (window.__tasksCache || []).find(t => String(t.id) === String(id));
    if (cachedTask && PROCESSING.includes(cachedTask.status)) {
      return toast(L('Task sedang diproses, tidak dapat diedit saat ini', 'Task is currently processing and cannot be edited right now'), 'info');
    }
    try {
      const [task, channels, categories, settings] = await Promise.all([
        api(`/tasks/${id}`),
        api('/channels').catch(() => []),
        api('/metadata/categories').catch(() => []),
        api('/settings').catch(() => ({}))
      ]);
      defaultLang = settings?.default_language || 'id';
      const catOpts = (categories || []).map(c => `<option value="${c.id}" ${String(c.id) === String(task.category_id) ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('');
      const channelOpts = channels.length === 0
        ? `<option value="" disabled>${L('— Belum ada channel —', '— No channels available —')}</option>`
        : channels.map(c => `<option value="${c.id}" ${(c.id == task.channel_id || channels.length === 1) ? 'selected' : ''}>${escapeHtml(c.title)}</option>`).join('');
      let schedVal = '';
      if (task.scheduled_at) {
        schedVal = unixToWibLocal(task.scheduled_at);
      }

      let renderOpts = {};
      try {
        if (task.render_options) renderOpts = JSON.parse(task.render_options);
      } catch (_) {}

      let activePresetIdx = 'none';
      if (renderOpts.footer_preset_index !== undefined && renderOpts.footer_preset_index !== null && renderOpts.footer_preset_index !== '') {
        activePresetIdx = renderOpts.footer_preset_index;
      }
      // Normalisasi ke string agar perbandingan strict (String(i) === activePresetIdx)
      // tidak keliru memilih preset index 0 saat nilai aktif adalah 'none'/kosong.
      const activePresetStr = String(activePresetIdx);

      let footerPresets = [];
      try { footerPresets = JSON.parse(settings?.footer_presets || '[]'); } catch (_) {}
      const fpOpts = footerPresets.map((p, i) => `<option value="${i}" ${String(i) === activePresetStr ? 'selected' : ''}>${escapeHtml(p.name || 'Preset ' + (i+1))}</option>`).join('');

      // Auto-Comment Presets & Logika Auto-Select Cerdas
      let commentPresets = [];
      try { commentPresets = JSON.parse(settings?.comment_presets || '[]'); } catch (_) {}

      let activeCommentPresetIdx = 'none';
      let activeCommentText = '';

      if (renderOpts.comment_preset_index !== undefined && renderOpts.comment_preset_index !== null && renderOpts.comment_preset_index !== '') {
        activeCommentPresetIdx = String(renderOpts.comment_preset_index);
        activeCommentText = renderOpts.custom_comment_text !== undefined ? String(renderOpts.custom_comment_text) : '';
      } else {
        // Selalu default 'none' (Tanpa Komentar Otomatis) — user memilih sendiri secara manual
        activeCommentPresetIdx = 'none';
        activeCommentText = '';
      }

      if (!['none', 'custom'].includes(activeCommentPresetIdx)) {
        const cpNum = parseInt(activeCommentPresetIdx, 10);
        if (!isNaN(cpNum) && commentPresets[cpNum] && !activeCommentText) {
          activeCommentText = commentPresets[cpNum].text || '';
        }
      }

      const cpOpts = commentPresets.map((p, i) => `<option value="${i}" ${String(i) === activeCommentPresetIdx ? 'selected' : ''}>${escapeHtml(p.name || 'Preset ' + (i+1))}</option>`).join('');

      const langOpts = [
        { code: 'id', label: 'Indonesia' },
        { code: 'en', label: 'English' },
        { code: 'ja', label: '日本語' },
        { code: 'ko', label: '한국어' },
        { code: 'es', label: 'Español' },
        { code: 'pt', label: 'Português' },
        { code: 'fr', label: 'Français' },
        { code: 'de', label: 'Deutsch' },
        { code: 'ar', label: 'العربية' },
        { code: 'hi', label: 'हिन्दी' }
      ].map(l => `<option value="${l.code}" ${(task.metadata_language || defaultLang) === l.code ? 'selected' : ''}>${l.label}</option>`).join('');

      const html = `
        <div class="flex-col">
          <div class="form-group">
            <label class="form-label">${L('Bahasa AI', 'AI Language')}</label>
            <select class="select" id="et-lang">${langOpts}</select>
          </div>
          <div class="form-group">
            <label class="form-label">${L('Judul', 'Title')}</label>
            <div style="display:flex; gap:8px; align-items:center;">
              <input class="input" id="et-title" value="${escapeHtml(task.metadata_title || '')}" style="flex:1;">
              <button class="btn btn-sm" data-action="regenFieldTask" data-id="${id}" data-field="title" title="AI" style="height:38px; width:38px; padding:0; display:inline-flex; align-items:center; justify-content:center; flex-shrink:0;"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="display:block;"><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2M20 14h2M15 13v2M9 13v2M12 8V4H8"/></svg></button>
            </div>
          </div>
          <div class="form-group">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
              <label class="form-label" style="margin:0;">${L('Preset Footer Deskripsi', 'Description Footer Preset')} <span class="help-tip" data-tip="fp" tabindex="0">?<span class="tip-popover">${L('Template teks penutup otomatis untuk deskripsi video YouTube (seperti tautan media sosial, disclaimer hak cipta, atau promosi).', 'Automatic closing template for YouTube video descriptions (e.g. social media links, copyright disclaimer, promo).')}</span></span></label>
              <a href="#settings" id="et-link-manage-footer" style="font-size:11.5px; color:var(--accent); text-decoration:none; display:inline-flex; align-items:center; gap:4px; cursor:pointer;">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>
                <span>${L('Kelola di Pengaturan', 'Manage in Settings')} &rarr;</span>
              </a>
            </div>
            <select class="select" id="et-footer-preset">
              <option value="none" ${activePresetStr === 'none' ? 'selected' : ''}>${L('— Tidak ada (Tanpa disclaimer) —', '— None (No disclaimer) —')}</option>
              <option value="generic" ${activePresetStr === 'generic' ? 'selected' : ''}>${L('— Disclaimer umum —', '— Generic disclaimer —')}</option>
              ${fpOpts}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">${L('Deskripsi', 'Description')}</label>
            <div style="display:flex; gap:8px; align-items:flex-start;">
              <textarea class="textarea" id="et-desc" rows="4" style="flex:1;">${escapeHtml(task.metadata_description || '')}</textarea>
              <button class="btn btn-sm" data-action="regenFieldTask" data-id="${id}" data-field="description" title="AI" style="height:38px; width:38px; padding:0; display:inline-flex; align-items:center; justify-content:center; flex-shrink:0;"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="display:block;"><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2M20 14h2M15 13v2M9 13v2M12 8V4H8"/></svg></button>
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">${L('Tags (pisah koma)', 'Tags (comma separated)')}</label>
            <div style="display:flex; gap:8px; align-items:center;">
              <input class="input" id="et-tags" value="${escapeHtml(task.metadata_tags || '')}" style="flex:1;">
              <button class="btn btn-sm" data-action="regenFieldTask" data-id="${id}" data-field="tags" title="AI" style="height:38px; width:38px; padding:0; display:inline-flex; align-items:center; justify-content:center; flex-shrink:0;"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="display:block;"><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2M20 14h2M15 13v2M9 13v2M12 8V4H8"/></svg></button>
            </div>
          </div>
          <div class="form-group" style="padding:12px 14px; border:1px solid var(--border); border-radius:10px; background:rgba(255,255,255,0.02); margin-top:8px; margin-bottom:8px;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
              <label class="form-label" style="margin:0; display:flex; align-items:center; gap:6px;">
                ${T_ICONS.chat}
                <span><strong>${L('Komentar Otomatis YouTube', 'YouTube Auto-Comment')}</strong></span>
                <span class="help-tip" data-tip="ac" tabindex="0">?<span class="tip-popover">${L('Komentar pertama otomatis yang diposting ke video ini saat upload selesai. Tersedia preset atau teks kustom.', 'First comment automatically posted to this video once upload completes. Supports presets or custom text.')}</span></span>
              </label>
              <div style="display:flex; gap:6px;">
                <button type="button" class="btn btn-xs" id="et-btn-save-preset" title="${L('Simpan teks saat ini sebagai preset akun baru', 'Save current text as new account preset')}" style="height:28px; padding:0 10px; font-size:11.5px; line-height:1; display:inline-flex; align-items:center; justify-content:center; gap:5px; border-radius:6px; box-sizing:border-box;">
                  ${T_ICONS.plus} <span>${L('Simpan Preset', 'Save Preset')}</span>
                </button>
                <button type="button" class="btn btn-xs btn-danger" id="et-btn-delete-preset" title="${L('Hapus preset ini dari akun', 'Delete this preset from account')}" style="height:28px; padding:0 10px; font-size:11.5px; line-height:1; display:${(!['none', 'custom'].includes(activeCommentPresetIdx) && commentPresets[parseInt(activeCommentPresetIdx, 10)]) ? 'inline-flex' : 'none'}; align-items:center; justify-content:center; gap:5px; border-radius:6px; box-sizing:border-box;">
                  ${T_ICONS.trash} <span>${L('Hapus', 'Delete')}</span>
                </button>
              </div>
            </div>

            <div class="form-group" style="margin-bottom:8px;">
              <select class="select" id="et-comment-preset">
                <option value="none" ${activeCommentPresetIdx === 'none' ? 'selected' : ''}>${L('— Tanpa Komentar Otomatis —', '— No Auto-Comment —')}</option>
                <option value="custom" ${activeCommentPresetIdx === 'custom' ? 'selected' : ''}>${L('— Komentar Kustom (Khusus Video Ini) —', '— Custom Comment (This Video Only) —')}</option>
                ${cpOpts}
              </select>
            </div>

            <div id="et-comment-textarea-wrap" style="display:${activeCommentPresetIdx === 'none' ? 'none' : 'block'};">
              <textarea class="textarea" id="et-comment-text" rows="3" maxlength="500" placeholder="${L('Tulis teks komentar otomatis...', 'Write auto-comment text...')}">${escapeHtml(activeCommentText)}</textarea>
              <div style="display:flex; justify-content:space-between; align-items:center; font-size:11px; color:var(--text-muted); margin-top:4px;">
                <span>${L('Mendukung link https:// & baris baru.', 'Supports https:// links & newlines.')}</span>
                <span id="et-comment-counter">${activeCommentText.length}/500</span>
              </div>
            </div>
          </div>
          <div class="grid-2">
            <div class="form-group">
              <label class="form-label">${L('Channel', 'Channel')}</label>
              <select class="select" id="et-channel">
                ${channels.length !== 1 ? '<option value="">—</option>' : ''}
                ${channelOpts}
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">${L('Privasi', 'Privacy')}</label>
              <select class="select" id="et-privacy">
                <option value="public" ${task.privacy === 'public' ? 'selected' : ''}>${L('Publik', 'Public')}</option>
                <option value="unlisted" ${task.privacy === 'unlisted' ? 'selected' : ''}>Unlisted</option>
                <option value="private" ${task.privacy === 'private' ? 'selected' : ''}>${L('Pribadi', 'Private')}</option>
              </select>
            </div>
          </div>
          <div class="grid-2">
            <div class="form-group">
              <label class="form-label">${L('Kategori', 'Category')}</label>
              <select class="select" id="et-category">
                <option value="">—</option>${catOpts}
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">
                <span>${L('Jadwal Upload', 'Upload Schedule')}</span>
                <span class="badge text-xs" style="font-weight:normal;padding:1px 6px;line-height:1.2;">WIB</span>
              </label>
              <input type="datetime-local" class="input" id="et-schedule" value="${schedVal}">
            </div>
          </div>

          ${task.mode === 'render' ? `
          <div class="form-group">
            <label class="check-item" style="border: 1px dashed rgba(59,130,246,0.35); padding: 8px 12px; border-radius: 8px; background: rgba(59,130,246,0.06); display: inline-flex; align-items: center; gap: 8px;">
              <input type="checkbox" id="et-platform-bypass" ${(() => {
                try {
                  const ro = JSON.parse(task.render_options || '{}');
                  return (ro.platform_bypass || ro.optimize_bypass) ? 'checked' : '';
                } catch (_) { return ''; }
              })()}>
              <span><strong>⚡ Platform Bypass</strong> (BT.709, strict 2s GOP, faststart)</span>
            </label>
          </div>` : ''}
        </div>
        <div class="modal-footer" style="display:flex; justify-content:space-between; align-items:center;">
          <button class="btn btn-sm btn-danger" data-action="deleteTask" data-id="${id}" style="display:inline-flex; align-items:center; gap:6px;">
            ${T_ICONS.trash} <span>${L('Hapus Task', 'Delete Task')}</span>
          </button>
          <div style="display:flex; gap:8px;">
            <button class="btn btn-sm" data-action="closeModal">${L('Batal', 'Cancel')}</button>
            <button class="btn btn-sm btn-primary" data-action="saveTask" data-id="${id}">${L('Simpan', 'Save')}</button>
          </div>
        </div>
      `;
      showModal(L('Edit Task', 'Edit Task'), html, { large: true, noBackdropClose: true });
      if (task.category_id) document.getElementById('et-category').value = task.category_id;

      // Comment Presets Interactive Handlers
      const cpSel = document.getElementById('et-comment-preset');
      const ctArea = document.getElementById('et-comment-text');
      const ctWrap = document.getElementById('et-comment-textarea-wrap');
      const ctCounter = document.getElementById('et-comment-counter');
      const btnSavePreset = document.getElementById('et-btn-save-preset');
      const btnDelPreset = document.getElementById('et-btn-delete-preset');

      const updatePresetControls = () => {
        if (!cpSel) return;
        const val = cpSel.value;
        if (val === 'none') {
          if (ctWrap) ctWrap.style.display = 'none';
          if (btnDelPreset) btnDelPreset.style.display = 'none';
        } else if (val === 'custom') {
          if (ctWrap) ctWrap.style.display = 'block';
          if (btnDelPreset) btnDelPreset.style.display = 'none';
        } else {
          if (ctWrap) ctWrap.style.display = 'block';
          const idx = parseInt(val, 10);
          if (btnDelPreset) btnDelPreset.style.display = (!isNaN(idx) && commentPresets[idx]) ? 'inline-flex' : 'none';
        }
      };

      if (cpSel && ctArea) {
        cpSel.addEventListener('change', () => {
          const val = cpSel.value;
          if (val === 'none') {
            ctArea.value = '';
          } else if (val !== 'custom') {
            const idx = parseInt(val, 10);
            if (!isNaN(idx) && commentPresets[idx]) {
              ctArea.value = commentPresets[idx].text || '';
            }
          }
          if (ctCounter) ctCounter.textContent = `${ctArea.value.length}/500`;
          updatePresetControls();
        });

        ctArea.addEventListener('input', () => {
          if (ctCounter) ctCounter.textContent = `${ctArea.value.length}/500`;
        });
      }

      const linkManageFooter = document.getElementById('et-link-manage-footer');
      if (linkManageFooter) {
        linkManageFooter.addEventListener('click', (e) => {
          e.preventDefault();
          closeModal();
          const navSettings = document.querySelector('a[href="settings"], a[data-route="settings"], a[href="/settings"]');
          if (navSettings) {
            navSettings.click();
          } else {
            window.location.hash = 'settings';
          }
        });
      }

      if (btnSavePreset && ctArea && cpSel) {
        btnSavePreset.addEventListener('click', async () => {
          const text = ctArea.value.trim();
          if (!text) {
            return toast(L('Teks komentar tidak boleh kosong untuk dijadikan preset', 'Comment text cannot be empty to save as preset'), 'error');
          }
          const promptFn = typeof window.promptDialog === 'function' ? window.promptDialog : (typeof promptDialog === 'function' ? promptDialog : null);
          const name = promptFn
            ? await promptFn(L('Masukkan nama untuk template preset komentar ini:', 'Enter a name for this comment preset template:'), {
                title: L('Simpan Preset Komentar', 'Save Comment Preset'),
                placeholder: L('Contoh: Link Video Lain', 'e.g. Other Video Links'),
                defaultValue: 'Preset ' + (commentPresets.length + 1)
              })
            : null;
          if (!name || !name.trim()) return;

          try {
            commentPresets.push({ name: name.trim(), text: text });
            await api('/settings', {
              method: 'PUT',
              body: { comment_presets: JSON.stringify(commentPresets) }
            });
            toast(L('Preset komentar berhasil disimpan!', 'Comment preset saved successfully!'), 'success');

            const newIdx = String(commentPresets.length - 1);
            let optsHtml = `<option value="none">${L('— Tanpa Komentar Otomatis —', '— No Auto-Comment —')}</option>`;
            optsHtml += `<option value="custom">${L('— Komentar Kustom (Khusus Video Ini) —', '— Custom Comment (This Video Only) —')}</option>`;
            optsHtml += commentPresets.map((p, i) => `<option value="${i}" ${String(i) === newIdx ? 'selected' : ''}>${escapeHtml(p.name || 'Preset ' + (i+1))}</option>`).join('');
            cpSel.innerHTML = optsHtml;
            cpSel.value = newIdx;
            updatePresetControls();
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      }

      if (btnDelPreset && cpSel) {
        btnDelPreset.addEventListener('click', async () => {
          const val = cpSel.value;
          const idx = parseInt(val, 10);
          if (isNaN(idx) || !commentPresets[idx]) return;

          const pName = commentPresets[idx].name || 'Preset ' + (idx + 1);
          const confirmFn = typeof window.confirmDialog === 'function' ? window.confirmDialog : (typeof confirmDialog === 'function' ? confirmDialog : null);
          const confirmed = confirmFn
            ? await confirmFn(L(`Apakah Anda yakin ingin menghapus preset "${pName}"? Tindakan ini tidak dapat dibatalkan.`, `Are you sure you want to delete preset "${pName}"? This action cannot be undone.`), {
                title: L('Hapus Preset Komentar', 'Delete Comment Preset'),
                confirmText: L('Hapus', 'Delete'),
                danger: true
              })
            : false;
          if (!confirmed) return;

          try {
            commentPresets.splice(idx, 1);
            await api('/settings', {
              method: 'PUT',
              body: { comment_presets: JSON.stringify(commentPresets) }
            });
            toast(L('Preset berhasil dihapus', 'Preset deleted'), 'success');

            let nextVal = 'none';
            if (ctArea) ctArea.value = '';
            if (ctCounter && ctArea) ctCounter.textContent = `0/500`;

            let optsHtml = `<option value="none" ${nextVal === 'none' ? 'selected' : ''}>${L('— Tanpa Komentar Otomatis —', '— No Auto-Comment —')}</option>`;
            optsHtml += `<option value="custom">${L('— Komentar Kustom (Khusus Video Ini) —', '— Custom Comment (This Video Only) —')}</option>`;
            optsHtml += commentPresets.map((p, i) => `<option value="${i}" ${String(i) === nextVal ? 'selected' : ''}>${escapeHtml(p.name || 'Preset ' + (i+1))}</option>`).join('');
            cpSel.innerHTML = optsHtml;
            cpSel.value = nextVal;
            updatePresetControls();
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      }
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  registerAction('regenFieldTask', async (id, btn) => {
    const field = btn.dataset.field;
    try {
      toast('Generating...', 'info');
      const currentTitle = document.getElementById('et-title').value;
      const currentDesc = document.getElementById('et-desc').value;
      const currentTags = document.getElementById('et-tags').value;
      const language = document.getElementById('et-lang')?.value || defaultLang;
      const fpSel = document.getElementById('et-footer-preset');
      const footerPresetIndex = fpSel ? normalizeFooterPreset(fpSel.value) : undefined;

      const result = await api(`/metadata/regenerate/${id}/${field}`, { 
        method: 'POST',
        body: { currentTitle, currentDesc, currentTags, language, footer_preset_index: footerPresetIndex }
      });
      const inputId = field === 'title' ? 'et-title' : field === 'description' ? 'et-desc' : 'et-tags';
      document.getElementById(inputId).value = result.value;
      const label = field === 'title' ? L('Judul', 'Title') : field === 'description' ? L('Deskripsi', 'Description') : 'Tags';
      // Hasil baru hanya di form — belum tersimpan. Ingatkan user untuk Simpan.
      toastAiUsage(`${label} ${L('di-regenerate', 'regenerated')}`, result.usage);
    } catch (e) { toast(e.message, 'error'); }
  });

  registerAction('saveTask', async (id) => {
    const schedVal = document.getElementById('et-schedule').value;
    const scheduledAt = schedVal ? wibLocalToUnix(schedVal) : null;
    try {
      const task = await api(`/tasks/${id}`);
      
      let renderOpts = {};
      try {
        if (task.render_options) renderOpts = JSON.parse(task.render_options);
      } catch (_) {}
      const fpSel = document.getElementById('et-footer-preset');
      if (fpSel) {
        renderOpts.footer_preset_index = normalizeFooterPreset(fpSel.value);
      }
      const pbCheck = document.getElementById('et-platform-bypass');
      if (pbCheck) {
        renderOpts.platform_bypass = pbCheck.checked;
      }
      const cpSel = document.getElementById('et-comment-preset');
      const ctArea = document.getElementById('et-comment-text');
      if (cpSel) {
        const cpVal = cpSel.value;
        renderOpts.comment_preset_index = cpVal;
        if (cpVal === 'none') {
          renderOpts.auto_comment_enabled = false;
          renderOpts.custom_comment_text = '';
        } else {
          renderOpts.auto_comment_enabled = true;
          renderOpts.custom_comment_text = ctArea ? ctArea.value.trim() : '';
        }
      }

      const body = {
        metadata_title: document.getElementById('et-title').value,
        metadata_description: document.getElementById('et-desc').value,
        metadata_tags: document.getElementById('et-tags').value,
        channel_id: document.getElementById('et-channel').value || null,
        privacy: document.getElementById('et-privacy').value,
        category_id: document.getElementById('et-category').value || null,
        scheduled_at: scheduledAt,
        metadata_language: document.getElementById('et-lang')?.value || defaultLang,
        render_options: JSON.stringify(renderOpts)
      };
      if (task.status !== 'completed' && task.status !== 'failed') {
        body.status = scheduledAt ? 'scheduled' : (task.status === 'scheduled' ? 'pending' : task.status);
      }
      const res = await api(`/tasks/${id}`, { method: 'PUT', body });
      if (res && res.syncedToYouTube) {
        toast(L('Task disimpan & metadata YouTube disinkronisasi!', 'Task saved & YouTube metadata synced!'), 'success');
      } else {
        toast(L('Task disimpan', 'Task saved'), 'success');
      }
      closeModal();
      window.__invalidateTasksCache();
      load(false);
    } catch (e) { toast(e.message, 'error'); }
  });
  registerAction('closeModal', () => closeModal());
  registerAction('importVideo', () => openImportModal());

  registerAction('showTaskError', async (id) => {
    try {
      const task = await api(`/tasks/${id}`);
      const user = JSON.parse(localStorage.getItem('flowra_user') || '{}');
      const isAdmin = window.hasAdminAccess ? window.hasAdminAccess(user) : (user.role === 'admin' || user.role === 'super_admin');
      const rawError = String(task.error || '').trim();

      const isAuthError = /unauthorized_client|invalid_grant|refresh_token|token expired|invalid_token|oauth/i.test(rawError);
      const isEncError = /FLOWRA_ENC_KEY|FLOWRA_MEDIA_SECRET|token_encryption_key|Gagal dekripsi token/i.test(rawError);
      const isClientSecretError = /client_secret/i.test(rawError);
      const isQuotaError = /quotaExceeded|uploadLimitExceeded|dailyLimitExceeded|Batas upload paket/i.test(rawError);
      const isFileError = /Video file not found|ENOENT/i.test(rawError);

      let userExplanation = '';
      let actionRecommendation = '';

      if (isAuthError) {
        userExplanation = L(
          'Sesi autentikasi kanal YouTube ini telah kedaluwarsa atau ditolak oleh Google OAuth.',
          'The authentication session for this YouTube channel has expired or was rejected by Google OAuth.'
        );
        actionRecommendation = L(
          'Silakan buka menu <b>Kanal / Saluran</b>, klik tombol <b>Hubungkan Ulang</b> pada kanal ini, lalu kembali dan klik tombol <b>Retry</b>.',
          'Please navigate to <b>Channels / Settings</b>, click <b>Reconnect</b> for this channel, and then return here and click <b>Retry</b>.'
        );
      } else if (isEncError) {
        userExplanation = isAdmin
          ? L('Kunci enkripsi sistem (FLOWRA_ENC_KEY) belum dikonfigurasi di environment production server.', 'System encryption key (FLOWRA_ENC_KEY) is not configured in production environment.')
          : L('Terjadi kendala autentikasi internal pada sistem Flowra.', 'An internal authentication error occurred in Flowra system.');
        actionRecommendation = isAdmin
          ? L('Pastikan file <code>/etc/mars/production.env</code> memuat <code>FLOWRA_ENC_KEY</code> yang valid.', 'Ensure <code>/etc/mars/production.env</code> contains a valid <code>FLOWRA_ENC_KEY</code>.')
          : L('Silakan hubungi administrator sistem untuk bantuan lebih lanjut.', 'Please contact a system administrator for further assistance.');
      } else if (isClientSecretError) {
        userExplanation = isAdmin
          ? L('File kredensial client_secret.json belum ditemukan di data/config/.', 'client_secret.json credential file not found in data/config/.')
          : L('Konfigurasi kanal YouTube belum lengkap di server.', 'YouTube channel configuration is incomplete on server.');
        actionRecommendation = isAdmin
          ? L('Pasang client_secret.json dari Google Cloud Console di menu Settings.', 'Place client_secret.json from Google Cloud Console in Settings.')
          : L('Silakan hubungi administrator sistem.', 'Please contact a system administrator.');
      } else if (isQuotaError) {
        userExplanation = L(
          'Batas kuota upload video harian YouTube atau paket akun telah tercapai.',
          'Daily YouTube video upload quota or plan quota limit has been reached.'
        );
        actionRecommendation = L(
          'Kuota otomatis di-reset oleh YouTube pada pukul 14:00 WIB (Midnight Pacific Time). Tugas dapat diulang setelah kuota di-reset.',
          'Quota resets automatically by YouTube at 14:00 WIB (Midnight PT). Tasks can be retried once quota resets.'
        );
      } else if (isFileError) {
        userExplanation = L(
          'Berkas video sumber yang akan diunggah tidak ditemukan pada penyimpanan server.',
          'The source video file for upload was not found in server storage.'
        );
        actionRecommendation = L(
          'Silakan render ulang video atau periksa direktori penyimpanan aset.',
          'Please re-render the video or check asset storage directory.'
        );
      } else {
        userExplanation = L(
          'Tugas upload video mengalami kegagalan proses.',
          'Video upload task encountered a processing failure.'
        );
        actionRecommendation = L(
          'Silakan klik tombol <b>Retry</b> untuk mencoba kembali, atau hubungi administrator jika kendala berlanjut.',
          'Please click <b>Retry</b> to try again, or contact administrator if the issue persists.'
        );
      }

      // Sanitize technical error trace (strip paths, keys, secrets)
      const sanitizedTrace = rawError
        .replace(/\/var\/www\/html\/[^\s:]+/g, '[APP_DIR]')
        .replace(/FLOWRA_[A-Z_]+=[^\s]+/g, '[REDACTED_SECRET]')
        .replace(/([a-f0-9]{32,64})/gi, '[REDACTED_HASH]');

      const copyPayload = isAdmin ? sanitizedTrace : userExplanation;

      const html = `
        <div class="task-error-modal" style="display:flex; flex-direction:column; gap:16px;">
          <div style="background:rgba(239,68,68,0.08); border:1px solid rgba(239,68,68,0.25); border-radius:12px; padding:16px;">
            <div style="font-weight:600; color:#f87171; margin-bottom:8px; font-size:14px; display:flex; align-items:center; gap:8px;">
              <span>${T_ICONS.warn}</span>
              <span>${escapeHtml(userExplanation)}</span>
            </div>
            <div style="font-size:13px; color:var(--text-muted, #94a3b8); line-height:1.5;">
              ${actionRecommendation}
            </div>
          </div>

          ${isAdmin ? `
            <div>
              <div style="font-size:12px; font-weight:600; text-transform:uppercase; letter-spacing:0.5px; color:var(--text-muted, #94a3b8); margin-bottom:6px;">
                ${L('Diagnosa Teknis (Khusus Admin)', 'Technical Diagnostics (Admin Only)')}
              </div>
              <div class="task-error-box" style="background:rgba(15,23,42,0.8); border:1px solid rgba(255,255,255,0.08); border-radius:8px; padding:12px;">
                <pre class="task-error-pre" style="margin:0; font-family:monospace; font-size:12px; color:#e2e8f0; white-space:pre-wrap; word-break:break-all;">${escapeHtml(sanitizedTrace)}</pre>
              </div>
            </div>
          ` : ''}

          <div class="modal-footer" style="margin-top:8px; display:flex; justify-content:space-between; align-items:center;">
            ${isAdmin ? `
              <button type="button" class="btn btn-secondary btn-sm" id="btnCopyTaskError">
                ${T_ICONS.copy}<span>${L('Salin Diagnosa', 'Copy Diagnostics')}</span>
              </button>
            ` : '<div></div>'}
            <button type="button" class="btn btn-primary btn-sm" data-action="closeModal">${L('Tutup', 'Close')}</button>
          </div>
        </div>
      `;
      showModal(L('Detail Kendala Tugas', 'Task Issue Details'), html, { large: true });
      const copyBtn = document.getElementById('btnCopyTaskError');
      if (copyBtn) {
        copyBtn.addEventListener('click', () => {
          if (navigator.clipboard) {
            navigator.clipboard.writeText(copyPayload).then(() => {
              toast(L('Pesan error disalin ke clipboard', 'Error message copied to clipboard'), 'success');
            }).catch(() => {
              toast(L('Gagal menyalin error', 'Failed to copy error'), 'error');
            });
          } else {
            const ta = document.createElement('textarea');
            ta.value = copyPayload;
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            document.body.removeChild(ta);
            toast(L('Pesan error disalin ke clipboard', 'Error message copied to clipboard'), 'success');
          }
        });
      }
    } catch (e) {
      toast(e.message, 'error');
    }
  });

  registerAction('bulkDeleteTasks', async () => {
    const checked = [...document.querySelectorAll('.task-checkbox:checked')].map(cb => cb.dataset.id);
    if (checked.length === 0) return toast(L('Tidak ada task dipilih', 'No tasks selected'), 'error');
    if (!(await confirmDialog(L(`Hapus ${checked.length} task yang dipilih?`, `Delete ${checked.length} selected task(s)?`), { title: L('Hapus Terpilih', 'Delete Selected'), confirmText: L('Hapus', 'Delete'), danger: true }))) return;
    try {
      await api('/tasks/bulk-delete', { method: 'POST', body: { ids: checked.map(Number) } });
      toast(`${checked.length} ${L('task dihapus', 'task(s) deleted')}`, 'success');
      window.__invalidateTasksCache();
      load(false);
      document.getElementById('bulkDeleteBtn').style.display = 'none';
      document.getElementById('selectAllTasks').checked = false;
      document.getElementById('selectAllTasks').indeterminate = false;
    } catch (e) { toast(e.message, 'error'); }
  });

  registerAction('reloadTasks', () => {
    load(false);
  });

  function updateTaskBulkBtn() {
    const allCb = document.querySelectorAll('.task-checkbox');
    const checked = document.querySelectorAll('.task-checkbox:checked').length;
    const selectAll = document.getElementById('selectAllTasks');
    if (selectAll) {
      selectAll.checked = allCb.length > 0 && checked === allCb.length;
      selectAll.indeterminate = checked > 0 && checked < allCb.length;
    }
    const btn = document.getElementById('bulkDeleteBtn');
    const cnt = document.getElementById('bulkCount');
    if (btn) {
      if (checked > 0) {
        btn.style.setProperty('display', 'inline-flex', 'important');
        if (cnt) cnt.textContent = checked;
      } else {
        btn.style.setProperty('display', 'none', 'important');
      }
    }
  }

  document.getElementById('selectAllTasks').addEventListener('change', (e) => {
    document.querySelectorAll('.task-checkbox').forEach(cb => cb.checked = e.target.checked);
    updateTaskBulkBtn();
  });

  document.getElementById('taskList').addEventListener('change', () => {
    updateTaskBulkBtn();
  });

  const statusTabs = document.getElementById('statusTabs');
  if (statusTabs) {
    statusTabs.addEventListener('click', (e) => {
      const tab = e.target?.closest?.('.seg-tab');
      if (!tab) return;
      statusTabs.querySelectorAll('.seg-tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      document.getElementById('filterStatus').value = tab.dataset.status || '';
      if (window.__tasksCache) {
        renderTaskList(window.__tasksCache, true);
      } else {
        load(false);
      }
    });
  }
  const taskListEl = document.getElementById('taskList');
  if (taskListEl) {
    taskListEl.addEventListener('click', (e) => {
      const trigger = e.target?.closest('[data-preview-task]');
      if (!trigger) return;
      const taskId = trigger.dataset.previewTask;
      const task = (window.__tasksCache || []).find(t => String(t.id) === String(taskId));
      if (!task) return;
      if (task.video_exists === false) {
        toast(L('File video asli sudah tidak tersedia di server (dibersihkan oleh retensi).', 'Original video file is no longer available on server (cleaned up by retention).'), 'info');
        return;
      }
      const videoTarget = task.rendered_path || task.source_path;
      if (!videoTarget) return;
      const videoRel = relFromDataPath(videoTarget, 'videos');
      if (!videoRel) return;
      const previewSrc = mediaFromRel(videoRel);
      const title = task.metadata_title || task.source_path.split(/[\/\\]/).pop() || `Task #${taskId}`;
      showModal(escapeHtml(title), `<video src="${escapeHtml(previewSrc)}" controls autoplay style="width:100%;max-height:72vh;border-radius:8px;background:#000;display:block;"></video>`, { large: true });
    });
  }

  window.__reloadTasks = () => load(true);

  // ⚡ 0ms SWR Initial Paint:
  if (window.__tasksCache && Array.isArray(window.__tasksCache)) {
    renderTaskList(window.__tasksCache, true);
    load(true); // background silent revalidation
  } else {
    const list = document.getElementById('taskList');
    if (list) list.innerHTML = renderTaskSkeletons(4);
    load(false);
  }

  if (window.applyTranslations) window.applyTranslations();
};
