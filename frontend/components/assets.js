// Assets view — file browser (admin) & library with CRUD + bulk delete
const A_ICONS = {
  folder: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;margin-right:2px"><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg>',
  film: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;margin-right:2px"><rect width="20" height="20" x="2" y="2" rx="2.18" ry="2.18"/><line x1="7" x2="7" y1="2" y2="22"/><line x1="17" x2="17" y1="2" y2="22"/><line x1="2" x2="22" y1="12" y2="12"/></svg>',
  droplet: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;margin-right:2px"><path d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z"/></svg>',
  image: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;margin-right:2px"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>',
  music: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;margin-right:2px"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
  globe: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;margin-right:2px"><circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/></svg>',
  user: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;margin-right:2px"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
  audio: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>',
  video: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m22 8-6 4 6 4V8Z"/><rect width="14" height="12" x="2" y="6" rx="2" ry="2"/></svg>'
};
// Ikon aksi baris aset — SVG stroke (bukan emoji) agar konsisten dengan design system.
const ACT_ICONS = {
  download: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg>',
  upload: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V3"/><path d="m7 8 5-5 5 5"/><path d="M5 21h14"/></svg>',
  rename: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
  trash: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/></svg>'
};
window.AssetsView = async function() {
  const L = window.L;
  const view = document.getElementById('view');
  const user = JSON.parse(localStorage.getItem('flowra_user') || '{}');
  const isAdmin = window.hasSuperAdminAccess ? window.hasSuperAdminAccess(user) : user.role === 'super_admin';
  const isAnyAdmin = user.role === 'admin' || user.role === 'super_admin';
  const userPlan = user.plan || 'free';

  // Konfigurasi kategori aset — satu sumber kebenaran untuk tab + panel
  const CATS = [
    { key: 'intros',     list: 'introList',    label: 'Intro',     icon: A_ICONS.film,    desc: L('Video pembuka video utama.', 'Intro video for main content.'),            upload: 'uploadIntro' },
    { key: 'outros',     list: 'outroList',    label: 'Outro',     icon: A_ICONS.film,    desc: L('Video penutup video utama.', 'Outro video for main content.'),            upload: 'uploadOutro' },
    { key: 'watermarks', list: 'wmList',       label: 'Watermark', icon: A_ICONS.droplet, desc: L('Logo / watermark overlay.', 'Logo / watermark overlay.'),             upload: 'uploadWatermark' },
    { key: 'backgrounds', list: 'bgList',      label: L('Gambar', 'Images'), icon: A_ICONS.image, desc: L('Wallpaper, latar belakang video studio, dan gambar AI.', 'Wallpapers, video studio backgrounds, and AI generated images.'), upload: 'uploadBg' },
    { key: 'audio',       list: 'audioList',   label: L('Audio & Suara', 'Audio & Sounds'), icon: A_ICONS.audio, desc: L('Pustaka audio: suara viral GrizzC, audio watermark, dan musik.', 'Audio library: GrizzC viral sounds, audio watermarks, and music.'), upload: 'uploadAudio' },
    { key: 'shorts',     list: 'shortsList',   label: 'Shorts',    icon: A_ICONS.music,   desc: L('Hasil video Shorts yang sudah diproses.', 'Rendered & processed Shorts videos.'), upload: null },
    { key: 'videos',     list: 'videoList',    label: 'Source',    icon: A_ICONS.folder,  desc: L('Video sumber dan rekaman mentah.', 'Raw source videos and recordings.'), upload: null },
    { key: 'rendered',   list: 'renderedList', label: 'Rendered',  icon: A_ICONS.folder,  desc: L('Video hasil render siap upload.', 'Rendered videos ready to upload.'),       upload: null },
    { key: 'all',        list: 'allList',      label: L('Semua', 'All'), icon: A_ICONS.globe, desc: L('Semua aset dari seluruh pustaka.', 'All assets across all libraries.'), upload: null }
  ];

  const tabsHtml = CATS.map((c, i) => `
    <button class="seg-tab${i === 0 ? ' active' : ''}" data-cat="${c.key}">
      <span>${c.icon} ${c.label}</span>
      <span class="seg-count" id="assetCount-${c.key}" style="display:none">0</span>
    </button>`).join('');

  const panelsHtml = CATS.map((c, i) => `
    <div class="asset-panel${i === 0 ? ' active' : ''}" data-cat="${c.key}">
      <div class="asset-panel-head">
        <div class="asset-panel-title">
          <span class="asset-panel-name">${c.icon} ${c.label} Library</span>
          <span class="asset-panel-desc">${c.desc}</span>
        </div>
        <div class="asset-panel-actions">
          <label class="checkbox-custom pick-all" title="${L('Pilih semua', 'Select all')} ${c.label}">
            <input type="checkbox" id="selectAll-${c.key}"><span class="checkmark"></span>
            <span class="pick-all-label">${L('Pilih semua', 'Select all')}</span>
          </label>
          <button class="btn btn-sm btn-danger asset-bulk-delete-btn" id="bulkDelete-${c.key}" style="display:none" data-action="bulkDeleteAssets" data-type="${c.key}">
            ${ACT_ICONS.trash} <span>${L('Hapus', 'Delete')} (<span id="bulkCount-${c.key}">0</span>)</span>
          </button>
          ${c.upload ? `<button class="btn btn-sm btn-primary" data-action="${c.upload}">+ Upload</button>` : ''}
        </div>
      </div>
      <div class="asset-body"><div id="${c.list}" class="asset-list"></div></div>
    </div>`).join('');

  function renderOwnerBadge(item) {
    if (!isAdmin || !item || !item.owner) return '';
    if (item.owner.isGlobal || !item.owner.id) {
      return `<span class="badge-owner system" title="${L('Aset global / sistem', 'Global / system asset')}">${A_ICONS.globe} ${L('Global / Sistem', 'Global / System')}</span>`;
    }
    return `<span class="badge-owner" title="${L('Pemilik file', 'File owner')}: ${escapeHtml(item.owner.username)}">${A_ICONS.user} ${escapeHtml(item.owner.username)}</span>`;
  }

  function renderRetentionBadge(item) {
    if (!item || !item.retention || !item.retention.managed) return '';
    const r = item.retention;
    if (r.daysTotal === 0) return ''; // Retensi dinonaktifkan / permanen

    // Status Protected (Terikat pada task yang belum selesai)
    if (r.isProtected) {
      const shieldIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path></svg>`;
      const statusLabel = r.activeTaskStatus === 'scheduled'
        ? L('Terjadwal', 'Scheduled')
        : L('Aktif', 'Active');
      const tooltip = r.activeTaskTitle
        ? `${L('Dilindungi task', 'Protected by task')}: "${escapeHtml(r.activeTaskTitle)}" (${r.activeTaskStatus})`
        : L('Dilindungi: masih digunakan task aktif / terjadwal', 'Protected: in use by active or scheduled task');
      return `<span class="badge-retention protected" title="${tooltip}">${shieldIcon}<span>${L('Aman', 'Safe')} (${statusLabel})</span></span>`;
    }

    // Status Normal / Countdown
    const timerIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>`;

    // Kurang dari 24 jam (Warning / Danger)
    if (typeof r.remainingHours === 'number' && r.remainingHours <= 24) {
      const hours = Math.max(1, r.remainingHours);
      const text = L(`Hapus dlm ${hours}j`, `Expires in ${hours}h`);
      const tooltip = L(`Akan dibersihkan otomatis dalam sekitar ${hours} jam`, `Will be automatically cleaned up in about ${hours} hours`);
      const warnClass = hours <= 6 ? 'badge-retention danger' : 'badge-retention warning';
      return `<span class="${warnClass}" title="${tooltip}">${timerIcon}<span>${text}</span></span>`;
    }

    // Lebih dari 24 jam (Normal / Subtle)
    const days = Math.max(1, r.remainingDays || 1);
    const text = L(`Sisa ${days}h`, `${days}d left`);
    const tooltip = L(`Masa simpan tersisa sekitar ${days} hari`, `Remaining retention about ${days} days`);
    return `<span class="badge-retention" title="${tooltip}">${timerIcon}<span>${text}</span></span>`;
  }

  view.innerHTML = `
    <div class="page-fade">
      <div class="page-head page-head-assets">
        <div class="page-head-text">
          <h2>${A_ICONS.folder}<span>${L('Aset', 'Assets')}</span></h2>
          <p>${L('Kelola pustaka intro, outro, watermark, audio, dan video sumber untuk produksi.', 'Manage your intro, outro, watermark, audio, and source video library for production.')}</p>
        </div>
      </div>

      <div class="toolbar">
        <div class="seg-tabs-scroll-wrap" id="assetTabsWrap">
          <button type="button" class="seg-scroll-hint seg-scroll-prev" aria-label="${L('Geser tab ke kiri', 'Scroll tabs left')}" tabindex="-1">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>
          </button>
          <div class="seg-tabs" id="assetTabs">${tabsHtml}</div>
          <button type="button" class="seg-scroll-hint seg-scroll-next" aria-label="${L('Geser tab ke kanan', 'Scroll tabs right')}" tabindex="-1">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>
          </button>
        </div>
      </div>

      ${isAdmin ? `
        <div class="asset-owner-filter-bar">
          <span class="asset-filter-label">${A_ICONS.user} ${L('Filter Pemilik:', 'Filter Owner:')}</span>
          <select id="assetOwnerFilter" class="select select-sm asset-owner-select">
            <option value="all">${L('Semua Pengguna & Global', 'All Users & Global')}</option>
            <option value="global">${L('Global / Sistem', 'Global / System')}</option>
          </select>
        </div>
      ` : ''}

      <div class="asset-retention-box">
        <p class="asset-retention-note" data-i18n="asset_retention_note" style="margin:0;font-size:12.5px;color:var(--text-muted);line-height:1.5;flex:1;">${L('Source, rendered, shorts, dan audio yang tersimpan lebih dari 30 hari akan dihapus otomatis; intro, outro, watermark tidak ikut dihapus, dan preview task tetap disimpan sebagai gambar.', 'Source, rendered, shorts, and audio stored for more than 30 days will be auto-deleted; intros, outros, and watermarks are excluded, and task previews remain saved as images.')}</p>
        ${isAnyAdmin ? `
        <button type="button" class="btn btn-sm" id="btnManageRetention" style="flex-shrink:0;white-space:nowrap;display:inline-flex;align-items:center;gap:6px;font-size:12px;padding:6px 12px;">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg>
          <span>${L('Atur Retensi', 'Configure Retention')}</span>
        </button>
        ` : ''}
      </div>

      <div class="card data-panel" style="padding:0">
        ${panelsHtml}
      </div>
    </div>
  `;

  // Tab switching with on-demand loading
  const loadedTabs = new Set();
  const assetTabs = document.getElementById('assetTabs');
  assetTabs.addEventListener('click', (e) => {
    const tab = e.target?.closest?.('.seg-tab');
    if (!tab) return;
    const cat = tab.dataset.cat;
    assetTabs.querySelectorAll('.seg-tab').forEach(t => t.classList.toggle('active', t === tab));
    view.querySelectorAll('.asset-panel').forEach(p => p.classList.toggle('active', p.dataset.cat === cat));
    loadTab(cat);
  });

  if (window.setupScrollHints) window.setupScrollHints('assetTabsWrap', 'assetTabs');

  // Update retention notice dynamically based on backend settings
  async function refreshRetentionNotice() {
    try {
      const res = await api('/assets/retention-notice');
      const noteEl = view.querySelector('.asset-retention-note');
      if (noteEl && res) {
        if (res.days === 0) {
          noteEl.textContent = window.L(
            'Penghapusan otomatis dinonaktifkan: source, rendered, shorts, dan audio disimpan permanen; intro, outro, watermark, dan preview task tetap aman.',
            'Auto-cleanup disabled: source, rendered, shorts, and audio are stored permanently; intros, outros, watermarks, and task previews remain safe.'
          );
        } else {
          noteEl.textContent = window.L(
            `Source, rendered, shorts, dan audio yang tersimpan lebih dari ${res.days} hari akan dihapus otomatis; intro, outro, watermark tidak ikut dihapus, dan preview task tetap disimpan sebagai gambar WebP ultra-ringan.`,
            `Source, rendered, shorts, and audio stored for more than ${res.days} days will be auto-deleted; intros, outros, and watermarks are excluded, and task previews remain saved as ultra-lightweight WebP images.`
          );
        }
      }
    } catch (_) {}
  }
  refreshRetentionNotice();

  // Modal Atur Retensi untuk Admin
  const btnManageRetention = document.getElementById('btnManageRetention');
  if (btnManageRetention) {
    btnManageRetention.addEventListener('click', async () => {
      let currentDays = 30;
      try {
        const res = await api('/assets/retention-notice');
        if (res && res.days !== undefined) currentDays = res.days;
      } catch (_) {}

      openModal(
        window.L('Atur Masa Simpan Aset (Retensi)', 'Configure Asset Retention'),
        `
          <form id="retentionModalForm">
            <p class="text-sm text-muted" style="margin-bottom:14px;line-height:1.5;">
              ${window.L(
                'Tentukan batas hari file aset (source, rendered, shorts, audio) disimpan sebelum dibersihkan otomatis. Masukkan <strong>0</strong> untuk menonaktifkan pembersihan otomatis (simpan permanen).',
                'Specify the number of days asset files (source, rendered, shorts, audio) are retained before auto-cleanup. Enter <strong>0</strong> to disable auto-cleanup (store permanently).'
              )}
            </p>
            <div class="form-group" style="margin-bottom:18px;">
              <label class="form-label">${window.L('Masa Simpan File Aset (Hari)', 'Asset Storage Retention (Days)')}</label>
              <input type="number" class="input" id="modalRetentionDays" min="0" max="365" value="${currentDays}" required placeholder="30" autofocus>
            </div>
            <div style="display:flex;justify-content:flex-end;gap:10px;">
              <button type="button" class="btn" data-close>${window.L('Batal', 'Cancel')}</button>
              <button type="submit" class="btn btn-primary">${window.L('Simpan Perubahan', 'Save Changes')}</button>
            </div>
          </form>
        `
      );

      document.getElementById('retentionModalForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const val = document.getElementById('modalRetentionDays')?.value?.trim() || '30';
        try {
          await api('/settings/asset_retention_days', { method: 'PUT', body: { value: val } });
          toast(window.L('Masa simpan aset berhasil diperbarui!', 'Asset retention updated successfully!'), 'success');
          closeModal();
          refreshRetentionNotice();
        } catch (err) {
          toast(window.L('Gagal menyimpan masa simpan aset: ', 'Failed to save asset retention: ') + err.message, 'error');
        }
      });
    });
  }


  // ===== Bulk update helper =====
  const categoryTotals = {};
  function updateBulkBtn(type, totalCount) {
    if (typeof totalCount === 'number') {
      categoryTotals[type] = totalCount;
    }
    const listIdMap = {
      videos: 'videoList', rendered: 'renderedList', shorts: 'shortsList',
      intros: 'introList', outros: 'outroList', watermarks: 'wmList', backgrounds: 'bgList', audio: 'audioList', all: 'allList'
    };
    const el = document.getElementById(listIdMap[type] || (type + 'List'));
    const checked = el ? el.querySelectorAll('.asset-check:checked').length : 0;
    const btn = document.getElementById('bulkDelete-' + type);
    const cnt = document.getElementById('bulkCount-' + type);
    const selAll = document.getElementById('selectAll-' + type);
    const pageTotal = el ? el.querySelectorAll('.asset-check').length : 0;
    if (btn) {
      if (checked > 0 && pageTotal > 0) {
        btn.style.setProperty('display', 'inline-flex', 'important');
        if (cnt) cnt.textContent = checked;
      } else {
        btn.style.setProperty('display', 'none', 'important');
      }
    }
    if (selAll) {
      selAll.disabled = pageTotal === 0;
      selAll.checked = pageTotal > 0 && checked === pageTotal;
      selAll.indeterminate = checked > 0 && checked < pageTotal;
    }
    const displayTotal = categoryTotals[type] !== undefined ? categoryTotals[type] : pageTotal;
    setAssetCount(type, displayTotal);
  }

  // Update badge jumlah pada tab
  function setAssetCount(type, n) {
    const badge = document.getElementById('assetCount-' + type);
    if (!badge) return;
    badge.textContent = n;
    badge.style.display = n > 0 ? '' : 'none';
  }

  // Muat jumlah aset semua tab di awal secara cepat (upfront)
  async function loadAssetCounts() {
    try {
      const counts = await api('/assets/counts');
      if (counts && typeof counts === 'object') {
        for (const [key, n] of Object.entries(counts)) {
          categoryTotals[key] = n;
          setAssetCount(key, n);
        }
      }
    } catch (e) {
      console.warn('[assets:counts upfront load failed]', e);
    }
  }

  // ===== Load functions =====
  function itemCheckbox(type, name, assetType = type) {
    return `<label class="checkbox-custom" style="margin-right:4px"><input type="checkbox" class="asset-check" data-type="${assetType}" data-name="${escapeHtml(name)}"><span class="checkmark"></span></label>`;
  }
  // rel = path relatif terhadap DATA_DIR (mis. 'videos/user_4/foo.mp4') dari backend.
  function mediaUrl(rel, type, name) {
    const relPath = rel || (type + '/' + name);
    return dataUrl('data/' + relPath.split('/').map(encodeURIComponent).join('/'));
  }
  function itemIcon(type, name, rel, thumbRel) {
    if (/\.(png|jpg|jpeg|gif|webp)$/i.test(name)) {
      return `<img src="${mediaUrl(rel, type, name)}" loading="lazy" class="task-thumb" alt="">`;
    }
    if (/\.(mp4|webm|mov|m4v|3gp)$/i.test(name)) {
      const authQuery = window.__mediaToken ? ('&mt=' + encodeURIComponent(window.__mediaToken)) : (localStorage.getItem('flowra_session_token') ? ('&token=' + encodeURIComponent(localStorage.getItem('flowra_session_token'))) : '');
      const thumbSrc = thumbRel ? mediaUrl(thumbRel) : ((window.basePath || '/') + 'api/assets/thumbnail?rel=' + encodeURIComponent(rel) + authQuery);
      return `<div class="task-thumb-wrap">
        <img src="${thumbSrc}" loading="lazy" class="task-thumb" data-fallback-title="${escapeHtml(name)}" alt="">
        <span class="task-thumb-play-overlay"><svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg></span>
      </div>`;
    }
    if (/\.(mp3|wav|m4a|aac|flac)$/i.test(name)) {
      return `<span class="task-icon">${A_ICONS.audio}</span>`;
    }
    return `<span class="task-icon">${A_ICONS.video}</span>`;
  }
  // Map tipe aset -> folder di /data untuk keperluan download
  const DATA_FOLDER = {
    videos: 'videos', rendered: 'rendered', shorts: 'shorts',
    intros: 'intros', outros: 'outros', watermarks: 'watermarks', backgrounds: 'backgrounds', audio: 'audio'
  };
  function itemActions(type, name, rel) {
    const relAttr = rel ? ` data-rel="${escapeHtml(rel)}"` : '';
    const canReupload = ['videos', 'rendered', 'shorts'].includes(type);
    return `<div class="task-actions">
      ${canReupload ? `<button class="btn btn-sm btn-ghost btn-icon" data-action="reuploadAsset" data-type="${type}" data-id="${escapeHtml(name)}"${relAttr} title="${L('Upload ulang', 'Upload again')}">${ACT_ICONS.upload}</button>` : ''}
      <button class="btn btn-sm btn-ghost btn-icon" data-action="downloadAsset" data-type="${type}" data-id="${escapeHtml(name)}"${relAttr} title="Download">${ACT_ICONS.download}</button>
      <button class="btn btn-sm btn-ghost btn-icon" data-action="renameAsset" data-type="${type}" data-id="${escapeHtml(name)}"${relAttr} title="Rename">${ACT_ICONS.rename}</button>
      <button class="btn btn-sm btn-danger btn-icon" data-action="deleteAsset" data-type="${type}" data-id="${escapeHtml(name)}"${relAttr} title="${L('Hapus', 'Delete')}">${ACT_ICONS.trash}</button>
    </div>`;
  }

  const assetData = {};
  const assetRenderTemplates = {};

  function getFilteredItems(type) {
    const rawItems = assetData[type] || [];
    if (!isAdmin) return rawItems;
    const filterVal = document.getElementById('assetOwnerFilter')?.value || 'all';
    if (filterVal === 'all') return rawItems;
    return rawItems.filter(item => {
      if (!item) return false;
      const isGlobal = !item.owner || item.owner.isGlobal || !item.owner.id;
      if (filterVal === 'global') return isGlobal;
      return !isGlobal && String(item.owner.id) === String(filterVal);
    });
  }

  function applyOwnerFilter() {
    if (!isAdmin) return;
    const filterVal = document.getElementById('assetOwnerFilter')?.value || 'all';

    // Clear all loaded tabs so they re-render with new filter on next visit
    loadedTabs.clear();

    // Update counts for all cached categories and disable Select All immediately
    Object.keys(assetData).forEach(cat => {
      const filtered = getFilteredItems(cat);
      categoryTotals[cat] = filtered.length;
      setAssetCount(cat, filtered.length);
      // Disable Select All for tabs with 0 filtered items right now
      const selAll = document.getElementById('selectAll-' + cat);
      if (selAll) {
        selAll.checked = false;
        selAll.indeterminate = false;
        selAll.disabled = filtered.length === 0;
      }
      const bulkBtn = document.getElementById('bulkDelete-' + cat);
      if (bulkBtn) bulkBtn.style.setProperty('display', 'none', 'important');
    });

    // If filter is reset to 'all', restore categoryTotals from backend upfront counts
    if (filterVal === 'all') {
      loadAssetCounts();
    } else {
      // For categories not yet loaded in assetData, hide their badge until visited
      CATS.forEach(c => {
        if (!assetData[c.key]) {
          const badge = document.getElementById('assetCount-' + c.key);
          if (badge) badge.style.display = 'none';
        }
      });
    }

    // Re-render currently active tab from page 1
    const activeTab = assetTabs ? (assetTabs.querySelector('.seg-tab.active')?.dataset.cat || 'intros') : 'intros';
    assetPages[activeTab] = 1;
    loadedTabs.add(activeTab); // mark active tab as loaded so renderCategoryView uses cached data
    renderCategoryView(activeTab);
  }

  // Helper Pagination untuk List Aset (25 item per halaman)
  const assetPages = {};
  function renderPaginatedAssetList(containerEl, type, items, renderItemFn, pageSize = 25) {
    if (!containerEl) return;
    if (!items || items.length === 0) {
      containerEl.innerHTML = '';
      return;
    }

    const total = items.length;
    const totalPages = Math.ceil(total / pageSize) || 1;
    if (!assetPages[type] || assetPages[type] > totalPages) {
      assetPages[type] = 1;
    }
    const curPage = assetPages[type];
    const startIdx = (curPage - 1) * pageSize;
    const endIdx = Math.min(startIdx + pageSize, total);
    const pageItems = items.slice(startIdx, endIdx);

    const itemsHtml = pageItems.map(renderItemFn).join('');

    let paginationHtml = '';
    if (totalPages > 1) {
      paginationHtml = `
        <div class="asset-pagination-bar">
          <div class="asset-pagination-info">${L(`Menampilkan ${startIdx + 1}–${endIdx} dari ${total} aset`, `Showing ${startIdx + 1}–${endIdx} of ${total} assets`)}</div>
          <div class="asset-pagination-controls">
            <button class="btn btn-sm ${curPage <= 1 ? 'disabled' : ''}" data-page-action="prev" data-cat="${type}" ${curPage <= 1 ? 'disabled' : ''}>
              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>
              <span>${L('Sebelumnya', 'Prev')}</span>
            </button>
            <div class="asset-page-quickjump" title="${L('Ketik nomor halaman untuk lompat cepat', 'Type page number to quick-jump')}">
              <span class="asset-page-label-prefix">${L('Halaman', 'Page')}</span>
              <div class="asset-page-input-wrapper">
                <input type="number" 
                       class="asset-page-input" 
                       min="1" 
                       max="${totalPages}" 
                       value="${curPage}" 
                       aria-label="${L('Nomor halaman', 'Page number')}"
                       data-total="${totalPages}"
                       data-cur="${curPage}"
                       data-cat="${type}">
              </div>
              <span class="asset-page-label-suffix">${L(`dari ${totalPages}`, `of ${totalPages}`)}</span>
            </div>
            <button class="btn btn-sm ${curPage >= totalPages ? 'disabled' : ''}" data-page-action="next" data-cat="${type}" ${curPage >= totalPages ? 'disabled' : ''}>
              <span>${L('Berikutnya', 'Next')}</span>
              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>
            </button>
          </div>
        </div>
      `;
    }

    containerEl.innerHTML = itemsHtml + paginationHtml;

    containerEl.querySelectorAll('[data-page-action]').forEach(btn => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const act = btn.dataset.pageAction;
        if (act === 'prev' && assetPages[type] > 1) {
          assetPages[type]--;
          renderPaginatedAssetList(containerEl, type, items, renderItemFn, pageSize);
          updateBulkBtn(type, total);
          if (window.scrollToPageTop) window.scrollToPageTop(containerEl);
        } else if (act === 'next' && assetPages[type] < totalPages) {
          assetPages[type]++;
          renderPaginatedAssetList(containerEl, type, items, renderItemFn, pageSize);
          updateBulkBtn(type, total);
          if (window.scrollToPageTop) window.scrollToPageTop(containerEl);
        }
      };
    });

    const jumpInput = containerEl.querySelector('.asset-page-input');
    if (jumpInput) {
      jumpInput.onclick = (e) => {
        e.stopPropagation();
        jumpInput.select();
      };
      const handleJump = () => {
        let val = parseInt(jumpInput.value, 10);
        if (isNaN(val) || val < 1) val = 1;
        if (val > totalPages) val = totalPages;
        if (val !== assetPages[type]) {
          assetPages[type] = val;
          renderPaginatedAssetList(containerEl, type, items, renderItemFn, pageSize);
          updateBulkBtn(type, total);
          if (window.scrollToPageTop) window.scrollToPageTop(containerEl);
        } else {
          jumpInput.value = val;
        }
      };
      jumpInput.onkeydown = (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          handleJump();
        } else if (e.key === 'Escape') {
          jumpInput.value = curPage;
          jumpInput.blur();
        }
      };
      jumpInput.onblur = () => {
        handleJump();
      };
    }
  }

  function renderCategoryView(type) {
    const listIdMap = {
      videos: 'videoList', rendered: 'renderedList', shorts: 'shortsList',
      intros: 'introList', outros: 'outroList', watermarks: 'wmList', backgrounds: 'bgList', audio: 'audioList', all: 'allList'
    };
    const containerEl = document.getElementById(listIdMap[type] || (type + 'List'));
    if (!containerEl) return;
    const rawItems = assetData[type];
    if (!rawItems) return;

    const filtered = getFilteredItems(type);
    const total = filtered.length;

    // Update tab badge dynamically to filtered total
    setAssetCount(type, total);

    const selAll = document.getElementById('selectAll-' + type);
    const bulkBtn = document.getElementById('bulkDelete-' + type);

    if (total === 0) {
      const filterVal = document.getElementById('assetOwnerFilter')?.value || 'all';
      const emptyMsg = rawItems.length === 0
        ? L('Belum ada aset di kategori ini', 'No assets in this category yet')
        : L('Tidak ada aset untuk filter pemilik ini', 'No assets found for this owner filter');
      containerEl.innerHTML = `<div class="empty-state text-sm" style="padding:40px 16px;text-align:center;color:var(--text-muted);">${emptyMsg}</div>`;
      if (selAll) {
        selAll.checked = false;
        selAll.indeterminate = false;
        selAll.disabled = true;
      }
      if (bulkBtn) bulkBtn.style.setProperty('display', 'none', 'important');
      return;
    }

    if (selAll) {
      selAll.disabled = false;
      selAll.checked = false;
      selAll.indeterminate = false;
    }

    const renderFn = assetRenderTemplates[type];
    if (renderFn) {
      renderPaginatedAssetList(containerEl, type, filtered, renderFn, 25);
    }
    if (window.initLazyVideos) window.initLazyVideos(containerEl);
    containerEl.onchange = () => updateBulkBtn(type, total);
    updateBulkBtn(type, total);
  }

  async function loadVideos() {
    const videos = await api('/assets/videos');
    assetData['videos'] = videos || [];
    assetRenderTemplates['videos'] = v => `<div class="task-item asset-item" data-owner-id="${v.owner?.id || 'global'}" data-preview="${mediaUrl(v.rel, v.assetType, v.name)}">
      ${itemCheckbox('videos', v.name, v.assetType)}${itemIcon('videos', v.name, v.rel, v.thumbRel)}
      <div class="task-info"><div class="task-name" title="${escapeHtml(v.name)}">${escapeHtml(v.name)}</div><div class="task-meta"><span class="task-meta-sub">${formatBytes(v.size)} · ${v.assetType === 'shorts' ? 'TikTok / Shorts' : v.assetType === 'rendered' ? 'Rendered' : 'Source upload'}</span><span class="task-meta-badges">${renderOwnerBadge(v)}${renderRetentionBadge(v)}</span></div></div>
      ${itemActions(v.assetType, v.name, v.rel)}
    </div>`;
    renderCategoryView('videos');
  }

  async function loadRendered() {
    const items = await api('/assets/rendered');
    assetData['rendered'] = items || [];
    assetRenderTemplates['rendered'] = v => `<div class="task-item asset-item" data-owner-id="${v.owner?.id || 'global'}" data-preview="${mediaUrl(v.rel, 'rendered', v.name)}">
      ${itemCheckbox('rendered', v.name)}${itemIcon('rendered', v.name, v.rel, v.thumbRel)}
      <div class="task-info"><div class="task-name" title="${escapeHtml(v.name)}">${escapeHtml(v.name)}</div><div class="task-meta"><span class="task-meta-sub">${formatBytes(v.size)} · ${L('Rendered', 'Rendered')}</span><span class="task-meta-badges">${renderOwnerBadge(v)}${renderRetentionBadge(v)}</span></div></div>
      ${itemActions('rendered', v.name, v.rel)}
    </div>`;
    renderCategoryView('rendered');
  }

  async function loadIntros() {
    const items = await api('/assets/intros');
    assetData['intros'] = items || [];
    assetRenderTemplates['intros'] = i => `<div class="task-item asset-item" data-owner-id="${i.owner?.id || 'global'}" data-preview="${mediaUrl(i.rel, 'intros', i.name)}">
      ${itemCheckbox('intros', i.name)}${itemIcon('intros', i.name, i.rel, i.thumbRel)}
      <div class="task-info"><div class="task-name" title="${escapeHtml(i.name)}">${escapeHtml(i.name)}</div><div class="task-meta"><span class="task-meta-sub">${i.size ? formatBytes(i.size) + ' · Intro' : 'Intro'}</span><span class="task-meta-badges">${renderOwnerBadge(i)}${renderRetentionBadge(i)}</span></div></div>
      ${itemActions('intros', i.name, i.rel)}
    </div>`;
    renderCategoryView('intros');
  }

  async function loadOutros() {
    const items = await api('/assets/outros');
    assetData['outros'] = items || [];
    assetRenderTemplates['outros'] = o => `<div class="task-item asset-item" data-owner-id="${o.owner?.id || 'global'}" data-preview="${mediaUrl(o.rel, 'outros', o.name)}">
      ${itemCheckbox('outros', o.name)}${itemIcon('outros', o.name, o.rel, o.thumbRel)}
      <div class="task-info"><div class="task-name" title="${escapeHtml(o.name)}">${escapeHtml(o.name)}</div><div class="task-meta"><span class="task-meta-sub">${o.size ? formatBytes(o.size) + ' · Outro' : 'Outro'}</span><span class="task-meta-badges">${renderOwnerBadge(o)}${renderRetentionBadge(o)}</span></div></div>
      ${itemActions('outros', o.name, o.rel)}
    </div>`;
    renderCategoryView('outros');
  }

  async function loadShorts() {
    const items = await api('/assets/shorts');
    assetData['shorts'] = items || [];
    assetRenderTemplates['shorts'] = v => `<div class="task-item asset-item" data-owner-id="${v.owner?.id || 'global'}" data-preview="${mediaUrl(v.rel, 'shorts', v.name)}">
      ${itemCheckbox('shorts', v.name)}${itemIcon('shorts', v.name, v.rel, v.thumbRel)}
      <div class="task-info"><div class="task-name" title="${escapeHtml(v.name)}">${escapeHtml(v.name)}</div><div class="task-meta"><span class="task-meta-sub">${formatBytes(v.size)} · Shorts</span><span class="task-meta-badges">${renderOwnerBadge(v)}${renderRetentionBadge(v)}</span></div></div>
      ${itemActions('shorts', v.name, v.rel)}
    </div>`;
    renderCategoryView('shorts');
  }

  async function loadBackgrounds() {
    const items = await api('/assets/backgrounds');
    assetData['backgrounds'] = items || [];
    assetRenderTemplates['backgrounds'] = b => `<div class="task-item asset-item" data-owner-id="${b.owner?.id || 'global'}" data-preview="${mediaUrl(b.rel, 'backgrounds', b.name)}">
      ${itemCheckbox('backgrounds', b.name)}${itemIcon('backgrounds', b.name, b.rel, b.thumbRel)}
      <div class="task-info"><div class="task-name" title="${escapeHtml(b.name)}">${escapeHtml(b.name)}</div><div class="task-meta"><span class="task-meta-sub">${formatBytes(b.size)} · ${L('Background', 'Background')}</span><span class="task-meta-badges">${renderOwnerBadge(b)}${renderRetentionBadge(b)}</span></div></div>
      ${itemActions('backgrounds', b.name, b.rel)}
    </div>`;
    renderCategoryView('backgrounds');
  }

  async function loadAudio() {
    const items = await api('/assets/audio');
    assetData['audio'] = items || [];
    assetRenderTemplates['audio'] = a => `<div class="task-item asset-item" data-owner-id="${a.owner?.id || 'global'}" data-preview="${mediaUrl(a.rel, 'audio', a.name)}">
      ${itemCheckbox('audio', a.name)}${itemIcon('audio', a.name, a.rel, a.thumbRel)}
      <div class="task-info"><div class="task-name" title="${escapeHtml(a.name)}">${escapeHtml(a.name)}</div><div class="task-meta"><span class="task-meta-sub">${a.size ? formatBytes(a.size) + ' · Audio' : 'Audio'}</span><span class="task-meta-badges">${renderOwnerBadge(a)}${renderRetentionBadge(a)}</span></div></div>
      ${itemActions('audio', a.name, a.rel)}
    </div>`;
    renderCategoryView('audio');
  }

  async function loadWatermarks() {
    const items = await api('/assets/watermarks');
    assetData['watermarks'] = items || [];
    assetRenderTemplates['watermarks'] = w => `<div class="task-item asset-item" data-owner-id="${w.owner?.id || 'global'}" data-preview="${mediaUrl(w.rel, 'watermarks', w.name)}">
      ${itemCheckbox('watermarks', w.name)}${itemIcon('watermarks', w.name, w.rel, w.thumbRel)}
      <div class="task-info"><div class="task-name" title="${escapeHtml(w.name)}">${escapeHtml(w.name)}</div><div class="task-meta"><span class="task-meta-sub">${w.size ? formatBytes(w.size) + ' · Watermark' : 'Watermark'}</span><span class="task-meta-badges">${renderOwnerBadge(w)}${renderRetentionBadge(w)}</span></div></div>
      ${itemActions('watermarks', w.name, w.rel)}
    </div>`;
    renderCategoryView('watermarks');
  }

  async function loadAll() {
    const items = await api('/assets/all').catch(() => []);
    assetData['all'] = items || [];
    assetRenderTemplates['all'] = v => `<div class="task-item asset-item" data-owner-id="${v.owner?.id || 'global'}" data-preview="${mediaUrl(v.rel, v.categoryKey || v.assetType, v.name)}">
      ${itemCheckbox('all', v.name, v.categoryKey || v.assetType)}${itemIcon(v.categoryKey || v.assetType, v.name, v.rel, v.thumbRel)}
      <div class="task-info">
        <div class="task-name" title="${escapeHtml(v.name)}">${escapeHtml(v.name)}</div>
        <div class="task-meta">
          <span class="task-meta-sub">
            <span class="badge" style="font-size:10px;padding:1px 6px;border-radius:4px;background:rgba(255,255,255,0.08);color:var(--text);display:inline-flex;align-items:center;gap:4px">${v.categoryIcon || A_ICONS.folder} ${escapeHtml(v.categoryLabel || v.categoryKey)}</span>
            <span>${formatBytes(v.size)}</span>
          </span>
          <span class="task-meta-badges">${renderOwnerBadge(v)}${renderRetentionBadge(v)}</span>
        </div>
      </div>
      ${itemActions(v.categoryKey || v.assetType, v.name, v.rel)}
    </div>`;
    renderCategoryView('all');
  }

  const reloadMap = { intros: loadIntros, outros: loadOutros, watermarks: loadWatermarks, audio: loadAudio, videos: loadVideos, rendered: loadRendered, shorts: loadShorts, backgrounds: loadBackgrounds, all: loadAll };
  async function loadTab(cat, force = false) {
    if (!force && loadedTabs.has(cat)) {
      renderCategoryView(cat);
      return;
    }
    loadedTabs.add(cat);
    if (reloadMap[cat]) {
      try {
        await reloadMap[cat]();
      } catch (err) {
        if (err.name === 'AbortError' || err.isRouteChanged) return;
        console.error(`[loadTab error: ${cat}]`, err);
      }
    }
  }
  function reloadAsset(type) {
    loadedTabs.delete(type);
    loadedTabs.delete('all');
    if (['videos', 'rendered', 'shorts'].includes(type)) {
      loadedTabs.delete('videos');
      loadedTabs.delete('shorts');
      loadedTabs.delete('rendered');
    }
    const activeTab = assetTabs.querySelector('.seg-tab.active')?.dataset.cat || 'intros';
    loadTab(activeTab, true);
  }

  registerAction('uploadIntro', () => uploadAssetWithProgress({
    type: 'intros',
    label: 'Intro Video',
    icon: A_ICONS.film,
    accept: 'video/*',
    endpoint: '/assets/intros',
    reload: loadIntros
  }));
  registerAction('uploadOutro', () => uploadAssetWithProgress({
    type: 'outros',
    label: 'Outro Video',
    icon: A_ICONS.film,
    accept: 'video/*',
    endpoint: '/assets/outros',
    reload: loadOutros
  }));
  registerAction('uploadAudio', () => uploadAssetWithProgress({
    type: 'audio',
    label: L('Audio & Suara', 'Audio & Sound'),
    icon: A_ICONS.audio,
    accept: 'audio/*',
    endpoint: '/assets/audio/upload',
    reload: loadAudio
  }));
  registerAction('uploadWatermark', () => uploadAssetWithProgress({
    type: 'watermarks',
    label: 'Watermark',
    icon: A_ICONS.droplet,
    accept: 'image/*',
    endpoint: '/assets/watermarks',
    reload: loadWatermarks
  }));
  registerAction('uploadBg', () => uploadAssetWithProgress({
    type: 'backgrounds',
    label: L('Gambar', 'Image'),
    icon: A_ICONS.image,
    accept: 'image/*',
    endpoint: '/assets/backgrounds/upload',
    reload: loadBackgrounds
  }));

  registerAction('renameAsset', async (oldName, btn) => {
    const type = btn.dataset.type;
    const lastDot = oldName.lastIndexOf('.');
    const ext = lastDot > 0 ? oldName.slice(lastDot) : '';
    const baseName = lastDot > 0 ? oldName.slice(0, lastDot) : oldName;

    const inputVal = await promptDialog(
      L(`Nama baru (ekstensi ${ext || 'file'} tersimpan otomatis):`, `New name (${ext || 'file'} extension is kept automatically):`),
      { defaultValue: baseName, title: `Rename File ${ext ? '(' + ext + ')' : ''}` }
    );
    if (inputVal === null || inputVal === undefined) return;
    let cleanVal = String(inputVal).trim();
    if (!cleanVal) return;

    let finalNewName = cleanVal;
    if (ext) {
      if (finalNewName.toLowerCase().endsWith(ext.toLowerCase())) {
        // user already typed the correct extension
      } else {
        const dotIdx = finalNewName.lastIndexOf('.');
        if (dotIdx > 0 && (finalNewName.length - dotIdx) <= 6) {
          finalNewName = finalNewName.slice(0, dotIdx) + ext;
        } else {
          finalNewName = finalNewName + ext;
        }
      }
    }
    if (finalNewName === oldName) return;

    try {
      await api(`/assets/${type}/${encodeURIComponent(oldName)}`, { method: 'PUT', body: { newName: finalNewName } });
      toast(L('File di-rename', 'File renamed'), 'success');
      reloadAsset(type);
    } catch (e) { toast(e.message, 'error'); }
  });

  registerAction('downloadAsset', (name, btn) => {
    const type = btn.dataset.type;
    const rel = btn.dataset.rel;
    const folder = DATA_FOLDER[type] || type;
    // Media token disematkan via dataUrl agar request terautentikasi.
    // Pakai rel (mis. 'videos/user_4/foo.mp4') agar file di subfolder per-user terunduh benar.
    const url = mediaUrl(rel, folder, name);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  });

  registerAction('reuploadAsset', async (name, btn) => {
    const rel = btn.dataset.rel;
    if (!rel) return toast(L('Path aset tidak tersedia.', 'Asset path is unavailable.'), 'error');
    const channels = await api('/channels').catch(() => []);
    if (!channels.length) return toast(L('Hubungkan channel YouTube terlebih dahulu.', 'Connect a YouTube channel first.'), 'error');
    const channelOptions = channels.map(channel => `<option value="${channel.id}">${escapeHtml(channel.title)}</option>`).join('');
    const overlay = showModal(L('Upload Ulang Video', 'Upload Video Again'), `
      <form id="reuploadAssetForm">
        <div class="form-group"><label class="form-label">${L('Video', 'Video')}</label><div class="input" style="background:var(--bg-hover);pointer-events:none">${escapeHtml(name)}</div></div>
        <div class="form-group"><label class="form-label">YouTube Channel</label><select class="select" id="reuploadChannel">${channelOptions}</select></div>
        <div class="grid-2"><div class="form-group"><label class="form-label">${L('Privasi', 'Privacy')}</label><select class="select" id="reuploadPrivacy"><option value="public">${L('Publik', 'Public')}</option><option value="unlisted">Unlisted</option><option value="private">${L('Pribadi', 'Private')}</option></select></div><div class="form-group"><label class="form-label">${L('Jadwal', 'Schedule')} <span class="text-muted text-sm">${L('(opsional)', '(optional)')}</span></label><input class="input" id="reuploadSchedule" type="datetime-local"></div></div>
        <div class="modal-footer" style="padding:8px 0 0"><button type="button" class="btn" data-close>${L('Batal', 'Cancel')}</button><button class="btn btn-primary" type="submit">${L('Masukkan Antrean', 'Add to Queue')}</button></div>
      </form>`, { large: false });
    overlay.querySelector('#reuploadAssetForm').addEventListener('submit', async event => {
      event.preventDefault();
      const scheduled = overlay.querySelector('#reuploadSchedule').value;
      try {
        const result = await api('/assets/videos/reupload', { method: 'POST', body: {
          rel,
          channel_id: overlay.querySelector('#reuploadChannel').value,
          privacy: overlay.querySelector('#reuploadPrivacy').value,
          scheduled_timestamp: scheduled ? wibLocalToUnix(scheduled) : null,
          title: name.replace(/\.[^.]+$/, '')
        } });
        closeModal();
        toast(result.status === 'scheduled' ? L('Video dijadwalkan ulang.', 'Video scheduled again.') : L('Video masuk antrean upload.', 'Video added to the upload queue.'), 'success');
      } catch (error) { toast(error.message, 'error'); }
    });
  });

  registerAction('deleteAsset', async (name, btn) => {
    const type = btn.dataset.type;
    if (!(await confirmDialog(`${L('Hapus', 'Delete')} "${name}"?`, { title: L('Hapus File', 'Delete File'), confirmText: L('Hapus', 'Delete'), danger: true }))) return;
    try {
      await api(`/assets/${type}/${encodeURIComponent(name)}`, { method: 'DELETE' });
      toast('File deleted', 'success');
      reloadAsset(type);
    } catch (e) { toast(e.message, 'error'); }
  });

  registerAction('bulkDeleteAssets', async (_, btn) => {
    const type = btn.dataset.type;
    const listIdMap2 = {
      videos: 'videoList', rendered: 'renderedList', shorts: 'shortsList',
      intros: 'introList', outros: 'outroList', watermarks: 'wmList', backgrounds: 'bgList', audio: 'audioList', all: 'allList'
    };
    const listId = listIdMap2[type] || (type + 'List');
    const checked = [...document.querySelectorAll(`#${listId} .asset-check:checked`)]
      .map(cb => ({ type: cb.dataset.type, name: cb.dataset.name }));
    if (checked.length === 0) return toast(L('Tidak ada file dipilih', 'No files selected'), 'error');
    if (!(await confirmDialog(`${L('Hapus', 'Delete')} ${checked.length} ${L('file?', 'files?')}`, { title: L('Hapus Terpilih', 'Delete Selected'), confirmText: L('Hapus', 'Delete'), danger: true }))) return;
    try {
      const groups = {};
      checked.forEach(item => (groups[item.type] ||= []).push(item.name));
      await Promise.all(Object.entries(groups).map(([assetType, names]) =>
        api(`/assets/${assetType}/bulk-delete`, { method: 'POST', body: { names } })));
      toast(`${checked.length} ${L('file dihapus', 'files deleted')}`, 'success');
      reloadAsset(type);
    } catch (e) { toast(e.message, 'error'); }
  });

  async function uploadAssetWithProgress({ type, endpoint, accept, label, icon, reload }) {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = true;
    input.onchange = async () => {
      const files = Array.from(input.files || []);
      if (!files.length) return;

      const modalRoot = document.getElementById('modalRoot') || document.body;
      const overlay = document.createElement('div');
      overlay.className = 'asset-upload-overlay';
      overlay.setAttribute('role', 'dialog');
      overlay.setAttribute('aria-modal', 'true');

      let isAborted = false;
      let activeXhr = null;

      overlay.innerHTML = `
        <div class="modal asset-upload-modal">
          <div class="modal-header">
            <div class="asset-upload-head-left">
              <span class="asset-upload-type-badge">${icon || A_ICONS.folder}</span>
              <div class="asset-upload-head-text">
                <h2 class="modal-title">${L('Upload', 'Upload')} ${label}</h2>
                <div class="asset-upload-subtitle" id="assetUpSubtitle">${L('Menyiapkan berkas...', 'Preparing file...')}</div>
              </div>
            </div>
            <button class="modal-close" id="assetUpCloseBtn" aria-label="${L('Tutup', 'Close')}">&times;</button>
          </div>

          <div class="modal-body asset-upload-body">
            <div class="asset-file-card">
              <div class="asset-file-icon-box">${icon || A_ICONS.folder}</div>
              <div class="asset-file-meta-col">
                <div class="asset-file-title" id="assetUpFileName">...</div>
                <div class="asset-file-sub" id="assetUpFileSize">...</div>
              </div>
            </div>

            <div class="asset-progress-section">
              <div class="asset-progress-row">
                <span class="asset-progress-meta" id="assetUpMeta">0 B / 0 B</span>
                <span class="asset-progress-pct" id="assetUpPct">0%</span>
              </div>
              <div class="progress-bar asset-progress-track">
                <div class="progress-fill asset-upload-fill" id="assetUpBar" style="width:0%"></div>
              </div>
              <div class="asset-progress-stats">
                <span class="asset-stat-speed" id="assetUpSpeed">
                  <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="opacity:0.75"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
                  <span id="assetUpSpeedVal">0 KB/s</span>
                </span>
                <span class="asset-stat-eta" id="assetUpEta">
                  <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="opacity:0.75"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                  <span id="assetUpEtaVal">—</span>
                </span>
              </div>
            </div>
          </div>

          <div class="modal-footer asset-upload-footer">
            <button type="button" class="btn btn-sm btn-secondary" id="assetUpCancelBtn">${L('Batal', 'Cancel')}</button>
          </div>
        </div>
      `;

      modalRoot.appendChild(overlay);

      const subtitle = overlay.querySelector('#assetUpSubtitle');
      const pctEl = overlay.querySelector('#assetUpPct');
      const metaEl = overlay.querySelector('#assetUpMeta');
      const barEl = overlay.querySelector('#assetUpBar');
      const speedVal = overlay.querySelector('#assetUpSpeedVal');
      const etaVal = overlay.querySelector('#assetUpEtaVal');
      const fileNameEl = overlay.querySelector('#assetUpFileName');
      const fileSizeEl = overlay.querySelector('#assetUpFileSize');
      const cancelBtn = overlay.querySelector('#assetUpCancelBtn');
      const closeBtn = overlay.querySelector('#assetUpCloseBtn');

      const doClose = () => {
        isAborted = true;
        if (activeXhr) {
          try { activeXhr.abort(); } catch (_) {}
        }
        overlay.remove();
        toast(L('Upload dibatalkan', 'Upload cancelled'), 'info');
      };

      cancelBtn.addEventListener('click', doClose);
      if (closeBtn) closeBtn.addEventListener('click', doClose);

      const fmt = typeof formatBytes === 'function' ? formatBytes : (bytes) => {
        if (!bytes || bytes <= 0) return '0 B';
        if (bytes < 1024) return bytes + ' B';
        if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
        return (bytes / 1048576).toFixed(1) + ' MB';
      };

      const formatEta = (sec) => {
        if (sec < 60) {
          return `~${sec} ${L('dtk', 'sec')}`;
        }
        const m = Math.ceil(sec / 60);
        return `~${m} ${L('mnt', 'min')}`;
      };

      try {
        let uploadedCount = 0;
        for (let idx = 0; idx < files.length; idx++) {
          if (isAborted) break;
          const file = files[idx];
          const fileNumberStr = files.length > 1 ? ` (${idx + 1}/${files.length})` : '';

          fileNameEl.textContent = file.name;
          fileSizeEl.textContent = `${fmt(file.size)}${files.length > 1 ? ` · ${L('Berkas', 'File')} ${idx + 1} ${L('dari', 'of')} ${files.length}` : ''}`;
          subtitle.textContent = `${L('Mengunggah berkas', 'Uploading file')}${fileNumberStr}...`;
          pctEl.textContent = '0%';
          metaEl.textContent = `0 B / ${fmt(file.size)}`;
          barEl.style.width = '0%';
          barEl.className = 'progress-fill asset-upload-fill';
          speedVal.textContent = '0 KB/s';
          etaVal.textContent = '—';

          const fd = new FormData();
          fd.append('file', file);

          let startTime = Date.now();
          let lastLoaded = 0;
          let lastTime = startTime;
          let speed = 0;

          await apiUpload(endpoint, fd, (loaded, total) => {
            if (isAborted) return;
            const now = Date.now();
            const dt = (now - lastTime) / 1000;
            if (dt >= 0.25) {
              const dLoaded = loaded - lastLoaded;
              speed = dLoaded / dt;
              lastLoaded = loaded;
              lastTime = now;
            }

            const pct = total ? Math.min(100, Math.round((loaded / total) * 100)) : 0;
            pctEl.textContent = `${pct}%`;
            metaEl.textContent = `${fmt(loaded)} / ${fmt(total || file.size)}`;
            barEl.style.width = `${pct}%`;

            if (speed > 0) {
              speedVal.textContent = `${fmt(speed)}/s`;
              const remainingBytes = (total || file.size) - loaded;
              const etaSec = Math.max(0, Math.ceil(remainingBytes / speed));
              etaVal.textContent = formatEta(etaSec);
            }

            if (pct >= 100) {
              subtitle.textContent = L('Memverifikasi & menyimpan berkas...', 'Verifying & saving file...');
              speedVal.textContent = '100%';
              etaVal.textContent = L('Selesai', 'Done');
            }
          }, {
            onInit: (xhr) => { activeXhr = xhr; }
          });

          uploadedCount++;
        }

        if (!isAborted) {
          barEl.style.width = '100%';
          barEl.classList.add('complete');
          pctEl.textContent = '100%';
          pctEl.style.color = 'var(--success, #10b981)';
          subtitle.textContent = `${files.length > 1 ? `${uploadedCount} ${L('berkas berhasil di-unggah!', 'files uploaded successfully!')}` : L('File berhasil di-unggah!', 'File uploaded successfully!')}`;
          subtitle.style.color = 'var(--success, #10b981)';
          cancelBtn.style.display = 'none';
          if (closeBtn) closeBtn.style.display = 'none';

          toast(files.length > 1 ? `${uploadedCount} ${L('file di-upload', 'files uploaded')}` : L('File di-upload', 'File uploaded'), 'success');
          if (typeof reload === 'function') reload();

          setTimeout(() => {
            if (overlay.parentNode) {
              overlay.style.transition = 'opacity 0.2s ease';
              overlay.style.opacity = '0';
              setTimeout(() => overlay.remove(), 200);
            }
          }, 900);
        }
      } catch (err) {
        if (isAborted) return;
        barEl.classList.add('error');
        pctEl.style.color = 'var(--danger, #ef4444)';
        if (speedVal) speedVal.textContent = '—';
        if (etaVal) etaVal.textContent = L('Gagal', 'Failed');
        const errMsg = (typeof extractError === 'function' ? extractError(err) : (err?.message || L('Upload gagal', 'Upload failed')));
        subtitle.textContent = errMsg;
        subtitle.title = errMsg;
        subtitle.style.color = 'var(--danger, #ef4444)';
        cancelBtn.textContent = L('Tutup', 'Close');
        cancelBtn.className = 'btn btn-sm btn-secondary';
        cancelBtn.onclick = () => overlay.remove();
        if (closeBtn) closeBtn.onclick = () => overlay.remove();
        toast(errMsg, 'error');
      }
    };
    input.click();
  }

  ['videos', 'rendered', 'intros', 'outros', 'watermarks', 'backgrounds', 'audio', 'shorts', 'all'].forEach(type => {
    const selAll = document.getElementById('selectAll-' + type);
    if (selAll) {
      selAll.addEventListener('change', (e) => {
        const listIdMap = {
          videos: 'videoList', rendered: 'renderedList', shorts: 'shortsList',
          intros: 'introList', outros: 'outroList', watermarks: 'wmList', backgrounds: 'bgList', audio: 'audioList', all: 'allList'
        };
        const list = document.getElementById(listIdMap[type] || (type + 'List'));
        if (list) list.querySelectorAll('.asset-check').forEach(cb => cb.checked = e.target.checked);
        updateBulkBtn(type);
      });
    }
  });

  document.querySelectorAll('#fileBrowser, #videoList, #renderedList, #shortsList, #introList, #outroList, #wmList, #bgList, #allList').forEach(container => {
    container.addEventListener('click', (e) => {
      const item = e.target?.closest?.('.task-item');
      if (!item) return;
      if (e.target?.closest?.('.task-actions, .checkbox-custom')) return;
      const src = item.dataset.preview;
      if (!src) return;
      const name = item.querySelector('.task-name')?.textContent || 'File';
      const isVideo = /\.(mp4|webm|mov|m4v|3gp)$/i.test(name);
      const isImage = /\.(png|jpg|jpeg|gif|webp|bmp)$/i.test(name);
      const isAudio = /\.(mp3|wav|m4a|aac|flac|ogg)$/i.test(name);
      if (isVideo) {
        showModal(`▶️ ${escapeHtml(name)}`, `<video src="${escapeHtml(src)}" controls autoplay class="asset-preview-media asset-preview-video"></video>`, { large: true });
      } else if (isImage) {
        showModal(`${escapeHtml(name)}`, `<img src="${escapeHtml(src)}" class="asset-preview-media asset-preview-image">`, { large: true });
      } else if (isAudio) {
        showModal(`${escapeHtml(name)}`, `<audio src="${escapeHtml(src)}" controls autoplay class="asset-preview-audio"></audio>`, { large: false });
      }
    });
  });

  if (isAdmin) {
    const ownerFilterEl = document.getElementById('assetOwnerFilter');
    if (ownerFilterEl) {
      ownerFilterEl.addEventListener('change', applyOwnerFilter);
      api('/assets/users').then(res => {
        if (!res || !res.users) return;
        const opts = res.users.map(u => `<option value="${u.id}">${escapeHtml(u.username)} (${u.role})</option>`).join('');
        ownerFilterEl.insertAdjacentHTML('beforeend', opts);
      }).catch(() => {});
    }
  }

  // Load upfront counts & initial tab on demand
  loadAssetCounts();
  const initialTab = assetTabs ? (assetTabs.querySelector('.seg-tab.active')?.dataset.cat || 'intros') : 'intros';
  loadTab(initialTab);

  window.__reloadAssets = () => {
    loadAssetCounts();
    const activeTab = assetTabs ? (assetTabs.querySelector('.seg-tab.active')?.dataset.cat || 'intros') : 'intros';
    loadedTabs.delete(activeTab);
    loadTab(activeTab, true);
  };

  if (window.applyTranslations) window.applyTranslations();
};
