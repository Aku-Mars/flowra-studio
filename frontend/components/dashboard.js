// ============================================================
// Flowra Dashboard — Premium Monitoring Redesign (v2)
// Semua koneksi API & data riil dipertahankan:
//   /tasks/stats/summary, /tasks, /channels/stats/all,
//   /settings/activity, /users/admin/stats, /settings/quota/realtime
// ============================================================

// Lucide-style inline icons (stroke, konsisten 24x24 viewBox)
const DASH_ICONS = {
  upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" x2="12" y1="3" y2="15"/></svg>',
  gauge: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/></svg>',
  queue: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>',
  tv: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="15" x="2" y="7" rx="2"/><polyline points="17 2 12 7 7 2"/></svg>',
  running: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>',
  waiting: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.801 10A10 10 0 1 1 17 3.335"/><path d="m9 11 3 3L22 4"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/></svg>',
  warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>',
  activity: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/></svg>',
  chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="m19 9-5 5-4-4-3 3"/></svg>',
  server: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="8" x="2" y="2" rx="2"/><rect width="20" height="8" x="2" y="14" rx="2"/><line x1="6" x2="6.01" y1="6" y2="6"/><line x1="6" x2="6.01" y1="18" y2="18"/></svg>',
  quota: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5.7 21a2 2 0 0 1-3.5-2l8.6-14a2 2 0 0 1 3.4 0l8.6 14a2 2 0 0 1-3.5 2Z"/></svg>',
  arrowUp: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 7-7 7 7"/><path d="M12 19V5"/></svg>',
  arrowDown: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14"/><path d="m19 12-7 7-7-7"/></svg>'
};

window.DashboardView = async function() {
  const L = window.L;
  const view = document.getElementById('view');
  const user = JSON.parse(localStorage.getItem('flowra_user') || '{}');
  const isAdmin = window.hasAdminAccess ? window.hasAdminAccess(user) : (user.role === 'admin' || user.role === 'super_admin');

  // Greeting berdasarkan jam lokal (Asia/Jakarta)
  const isEN = window.currentLang === 'en';
  const hourNow = parseInt(new Date().toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: 'Asia/Jakarta' }), 10);
  let greet = isEN ? 'Good Evening' : 'Selamat Malam';
  if (hourNow >= 5 && hourNow < 11) greet = isEN ? 'Good Morning' : 'Selamat Pagi';
  else if (hourNow >= 11 && hourNow < 15) greet = isEN ? 'Good Afternoon' : 'Selamat Siang';
  else if (hourNow >= 15 && hourNow < 19) greet = isEN ? 'Good Afternoon' : 'Selamat Sore';
  const displayName = user.username ? (user.username.charAt(0).toUpperCase() + user.username.slice(1)) : 'there';

  // Topbar subtitle (jam realtime)
  const subEl = document.getElementById('pageSubtitle');
  if (subEl) subEl.textContent = new Date().toLocaleString(isEN ? 'en-US' : 'id-ID', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' });

  view.innerHTML = `
    <div class="dash-fade">
      <div class="dash-greeting">
        <h2>${greet}, ${escapeHtml(displayName)}</h2>
        <p id="dashSubline">${isEN ? "Loading today's activity summary..." : 'Memuat ringkasan aktivitas hari ini...'}</p>
      </div>

      <!-- KPI 4 kartu utama -->
      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-head">
            <span class="kpi-label">${isAdmin ? (isEN ? 'Uploads Today (Global)' : 'Upload Hari Ini (Global)') : (isEN ? 'Uploads This Month' : 'Upload Bulan Ini')}</span>
            <span class="kpi-icon blue">${DASH_ICONS.upload}</span>
          </div>
          <div class="kpi-value" id="kpi-uploads">–</div>
          <div class="kpi-foot"><span id="kpi-uploads-trend"></span><span id="kpi-uploads-sub">${isAdmin ? (isEN ? 'of daily limit' : 'dari limit harian') : (isEN ? 'of monthly limit' : 'dari limit bulanan')}</span></div>
        </div>
        <div class="kpi-card">
          <div class="kpi-head">
            <span class="kpi-label">${isEN ? 'Success Rate' : 'Tingkat Keberhasilan'}</span>
            <span class="kpi-icon green">${DASH_ICONS.gauge}</span>
          </div>
          <div class="kpi-value" id="kpi-rate">–</div>
          <div class="kpi-foot"><span id="kpi-rate-badge"></span></div>
        </div>
        <div class="kpi-card">
          <div class="kpi-head">
            <span class="kpi-label">${isEN ? 'Active Queue' : 'Antrian Aktif'}</span>
            <span class="kpi-icon orange">${DASH_ICONS.queue}</span>
          </div>
          <div class="kpi-value" id="kpi-queue">–</div>
          <div class="kpi-foot"><span id="kpi-queue-sub">${isEN ? 'tasks processing' : 'task sedang diproses'}</span></div>
        </div>
        <div class="kpi-card">
          <div class="kpi-head">
            <span class="kpi-label">${isEN ? 'Connected Channels' : 'Channel Terhubung'}</span>
            <span class="kpi-icon purple">${DASH_ICONS.tv}</span>
          </div>
          <div class="kpi-value" id="kpi-channels">–</div>
          <div class="kpi-foot"><span id="kpi-channels-sub">${isEN ? 'connected' : 'terhubung'}</span></div>
        </div>
      </div>

      <!-- Chart aktivitas 7 hari + System health -->
      <div class="dash-row split-2-1">
        <div class="panel">
          <div class="panel-head">
            <div class="panel-title">${DASH_ICONS.chart}<span>${L('Aktivitas Upload (7 Hari)', 'Upload Activity (7 Days)')}</span></div>
            <span class="panel-sub" id="chartTotal"></span>
          </div>
          <div class="chart-wrap" id="weeklyChart">
            <div class="empty-state text-sm" style="padding:40px 0">${L('Memuat grafik...', 'Loading chart...')}</div>
          </div>
        </div>
        <div class="panel">
          <div class="panel-head">
            <div class="panel-title">${DASH_ICONS.server}<span>${L('Kesehatan Sistem', 'System Health')}</span></div>
          </div>
          <div class="health-list" id="healthList"></div>
        </div>
      </div>

      <!-- Task monitoring 4 status -->
      <div class="status-grid">
        <div class="status-card">
          <span class="status-ring running">${DASH_ICONS.running}</span>
          <div class="status-info"><div class="status-num" id="st-running">–</div><div class="status-lbl">${L('Berjalan', 'Running')}</div></div>
        </div>
        <div class="status-card">
          <span class="status-ring waiting">${DASH_ICONS.waiting}</span>
          <div class="status-info"><div class="status-num" id="st-waiting">–</div><div class="status-lbl">${L('Menunggu', 'Waiting')}</div></div>
        </div>
        <div class="status-card">
          <span class="status-ring success">${DASH_ICONS.check}</span>
          <div class="status-info"><div class="status-num" id="st-success">–</div><div class="status-lbl">${L('Berhasil', 'Successful')}</div></div>
        </div>
        <div class="status-card">
          <span class="status-ring failed">${DASH_ICONS.x}</span>
          <div class="status-info"><div class="status-num" id="st-failed">–</div><div class="status-lbl">${L('Gagal', 'Failed')}</div></div>
        </div>
      </div>

      <!-- Quota + Recent activity -->
      <div class="dash-row split-1-1">
        <div class="panel">
          <div class="panel-head">
            <div class="panel-title">${DASH_ICONS.quota}<span>${isAdmin ? 'YouTube API Quota' : (isEN ? 'Plan Usage Limit' : 'Limit Penggunaan Paket')}</span></div>
          </div>
          <div class="quota-list" id="quotaList">
            ${isAdmin ? `
            <div class="quota-row">
              <div class="quota-top"><span class="quota-name">${isEN ? 'Video Uploads per day' : 'Upload Video / Hari'}</span><span class="quota-pct" id="q-uploads-pct">–</span></div>
              <div class="quota-track"><div class="quota-fill blue" id="q-uploads-fill"></div></div>
              <div class="quota-meta" id="q-uploads-meta">–</div>
            </div>
            <div class="quota-row">
              <div class="quota-top"><span class="quota-name">${isEN ? 'Queries per day' : 'Kueri API / Hari'}</span><span class="quota-pct" id="q-api-pct">–</span></div>
              <div class="quota-track"><div class="quota-fill green" id="q-api-fill"></div></div>
              <div class="quota-meta" id="q-api-meta">–</div>
            </div>` : `
            <div class="quota-row">
              <div class="quota-top"><span class="quota-name">${isEN ? 'Upload / Month' : 'Upload / Bulan'}</span><span class="quota-pct" id="q-uploads-pct">–</span></div>
              <div class="quota-track"><div class="quota-fill blue" id="q-uploads-fill"></div></div>
              <div class="quota-meta" id="q-uploads-meta">–</div>
            </div>
            <div class="quota-row">
              <div class="quota-top"><span class="quota-name">${isEN ? 'AI Generate / Month' : 'AI Generate / Bulan'}</span><span class="quota-pct" id="q-ai-pct">–</span></div>
              <div class="quota-track"><div class="quota-fill purple" id="q-ai-fill"></div></div>
              <div class="quota-meta" id="q-ai-meta">–</div>
            </div>
            <div class="quota-row">
              <div class="quota-top"><span class="quota-name">${isEN ? 'TikTok Import / Month' : 'Import TikTok / Bulan'}</span><span class="quota-pct" id="q-tiktok-pct">–</span></div>
              <div class="quota-track"><div class="quota-fill orange" id="q-tiktok-fill"></div></div>
              <div class="quota-meta" id="q-tiktok-meta">–</div>
            </div>`}
          </div>
          ${!isAdmin ? `<div style="margin-top:18px"><a href="billing" data-spa style="font-size:13px;color:var(--accent);text-decoration:none;font-weight:600;display:inline-flex;align-items:center;gap:5px;">${isEN ? 'Upgrade / Manage Plan' : 'Upgrade / Kelola Paket'} <span>→</span></a></div>` : ''}
        </div>
        <div class="panel">
          <div class="panel-head">
            <div class="panel-title">${DASH_ICONS.activity}<span>${L('Aktivitas Terbaru', 'Recent Activity')}</span></div>
          </div>
          <div class="recent-list dash-scroll" id="activityList">
            <div class="empty-state text-sm" style="padding:20px 0">${L('Memuat...', 'Loading...')}</div>
          </div>
        </div>
      </div>

      <!-- Upload Queue -->
      <div class="panel" style="margin-bottom:16px">
        <div class="panel-head">
          <div class="panel-title">${DASH_ICONS.upload}<span>${L('Antrean Upload', 'Upload Queue')}</span></div>
        </div>
        <div class="task-list dash-scroll" id="queueList">
          <div class="empty-state text-sm" style="padding:20px 0">${L('Memuat...', 'Loading...')}</div>
        </div>
      </div>

      <!-- Per-channel stats -->
      <div class="panel">
        <div class="panel-head">
          <div class="panel-title">${DASH_ICONS.tv}<span>${L('Statistik per Channel', 'Per-Channel Stats')}</span></div>
        </div>
        <div id="channelStats" class="dash-scroll"></div>
      </div>

      ${isAdmin ? `
      <!-- Statistik sekunder (admin) -->
      <div class="dash-row split-1-1" style="margin-top:16px">
        <div class="panel">
          <div class="panel-head"><div class="panel-title">${DASH_ICONS.server}<span>${L('Ringkasan Platform', 'Platform Summary')}</span></div></div>
          <div class="health-list">
            <div class="health-item"><span class="health-name">Total Users</span><span class="health-status ok" id="admin-total-users">–</span></div>
            <div class="health-item"><span class="health-name">${L('User Aktif', 'Active Users')}</span><span class="health-status ok" id="admin-active-users">–</span></div>
            <div class="health-item"><span class="health-name">${L('User Suspend', 'Suspended Users')}</span><span class="health-status down" id="admin-suspended-users">–</span></div>
            <div class="health-item"><span class="health-name">Total Channels</span><span class="health-status" id="admin-channels-total" style="color:var(--text-secondary)">–</span></div>
          </div>
        </div>
        <div class="panel">
          <div class="panel-head"><div class="panel-title"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin-right:6px;vertical-align:middle;color:#f59e0b"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/></svg><span>${L('Top Publisher Hari Ini', 'Top Publisher Today')}</span></div></div>
          <div class="health-list" id="topUsersList">
            <div class="empty-state text-sm" style="padding:20px 0">${L('Memuat...', 'Loading...')}</div>
          </div>
        </div>
      </div>` : ''}
    </div>
  `;

  // ---- Helper animasi angka ----
  function animateNum(el, target, suffix = '') {
    if (!el) return;
    const dur = 700, start = performance.now();
    const from = 0;
    function step(now) {
      const p = Math.min(1, (now - start) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      const val = Math.round(from + (target - from) * eased);
      el.textContent = val.toLocaleString('id-ID') + suffix;
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  // ============================================================
  // 1) Summary stats — /tasks/stats/summary
  // ============================================================
  let summary = null;
  try {
    const stats = await api('/tasks/stats/summary');
    summary = stats;
    const uploads = isAdmin ? (stats.videoUploadsUsed ?? stats.uploadsToday ?? 0) : (stats.uploadsToday || 0);
    const uploadsLimit = isAdmin ? (stats.videoUploadsLimit || stats.userDailyLimit || 100) : (stats.userDailyLimit || 100);
    const uploadPct = uploadsLimit > 0 ? Math.min(100, Math.round((uploads / uploadsLimit) * 100)) : 100;

    animateNum(document.getElementById('kpi-uploads'), uploads);
    // Label periode: admin = harian (reset 14:00), user berpaket = bulanan (siklus 30 hari).
    const periodWord = isAdmin ? (isEN ? 'daily' : 'harian') : (isEN ? 'monthly' : 'bulanan');
    document.getElementById('kpi-uploads-sub').textContent = uploadsLimit === -1
      ? (isEN ? 'unlimited' : 'tanpa batas')
      : (isEN
          ? `of ${uploadsLimit.toLocaleString('en-US')} ${periodWord} limit`
          : `dari ${uploadsLimit.toLocaleString('id-ID')} limit ${periodWord}`);
    const upTrend = document.getElementById('kpi-uploads-trend');
    if (upTrend) {
      upTrend.className = 'kpi-trend ' + (uploads > 0 ? 'up' : 'flat');
      upTrend.innerHTML = (uploads > 0 ? DASH_ICONS.arrowUp : '') + `${uploadPct}%`;
    }

    const rate = stats.successRate ?? 0;
    animateNum(document.getElementById('kpi-rate'), rate, '%');
    const rateBadge = document.getElementById('kpi-rate-badge');
    if (rateBadge) {
      const healthy = rate >= 90;
      rateBadge.className = 'kpi-trend ' + (healthy ? 'up' : rate >= 60 ? 'flat' : 'down');
      rateBadge.textContent = healthy
        ? (isEN ? 'Healthy' : 'Sehat')
        : rate >= 60 ? (isEN ? 'Normal' : 'Normal') : (isEN ? 'Needs attention' : 'Perlu perhatian');
    }

    animateNum(document.getElementById('kpi-queue'), stats.active || 0);
    animateNum(document.getElementById('kpi-channels'), stats.channels || 0);

    // Task status monitoring
    animateNum(document.getElementById('st-running'), stats.active || 0);
    animateNum(document.getElementById('st-success'), stats.completed || 0);
    animateNum(document.getElementById('st-failed'), stats.failed || 0);

    // Admin melihat quota Video Upload harian; user melihat limit paket 30 hari.
    const displayedUploads = isAdmin ? (stats.videoUploadsUsed ?? stats.uploadsToday ?? uploads) : uploads;
    const displayedUploadsLimit = isAdmin ? (stats.videoUploadsLimit || 100) : uploadsLimit;
    setQuota('q-uploads', displayedUploads, displayedUploadsLimit,
      displayedUploadsLimit === -1
        ? `${displayedUploads.toLocaleString(isEN ? 'en-US' : 'id-ID')} / ∞ ${isEN ? 'uploads' : 'upload'}`
        : `${displayedUploads.toLocaleString(isEN ? 'en-US' : 'id-ID')} / ${displayedUploadsLimit.toLocaleString(isEN ? 'en-US' : 'id-ID')} ${isEN ? 'uploads' : 'upload'}`,
      false, 'blue');

    if (!isAdmin) {
      // AI Generate & Import TikTok (kuota bulanan). Limit -1 = unlimited.
      const aiUsed = stats.aiUsed || 0;
      const aiLimit = stats.aiLimit ?? -1;
      setQuota('q-ai', aiUsed, aiLimit,
        aiLimit === -1
          ? `${aiUsed.toLocaleString(isEN ? 'en-US' : 'id-ID')} / ∞ ${isEN ? 'generations' : 'generate'}`
          : `${aiUsed.toLocaleString(isEN ? 'en-US' : 'id-ID')} / ${aiLimit.toLocaleString(isEN ? 'en-US' : 'id-ID')} ${isEN ? 'generations' : 'generate'}`,
        false, 'purple');

      const tkUsed = stats.tiktokUsed || 0;
      const tkLimit = stats.tiktokLimit ?? -1;
      setQuota('q-tiktok', tkUsed, tkLimit,
        tkLimit === -1
          ? `${tkUsed.toLocaleString(isEN ? 'en-US' : 'id-ID')} / ∞ ${isEN ? 'imports' : 'import'}`
          : `${tkUsed.toLocaleString(isEN ? 'en-US' : 'id-ID')} / ${tkLimit.toLocaleString(isEN ? 'en-US' : 'id-ID')} ${isEN ? 'imports' : 'import'}`,
        false, 'orange');
    }

    if (isAdmin) {
      const used = stats.quotaUsed || 0;
      const limit = (stats.quotaLimit && stats.quotaLimit >= 1000) ? stats.quotaLimit : 10000;
      setQuota('q-api', used, limit, `${used.toLocaleString(isEN ? 'en-US' : 'id-ID')} / ${limit.toLocaleString(isEN ? 'en-US' : 'id-ID')} ${isEN ? 'queries' : 'kueri'}`, true, 'green');
    }

    // Subline greeting
    const sub = document.getElementById('dashSubline');
    if (sub) {
      const failed = stats.failed || 0;
      if (failed > 0) sub.innerHTML = isEN
        ? `There ${failed === 1 ? 'is' : 'are'} <strong style="color:var(--error)">${failed}</strong> failed task${failed === 1 ? '' : 's'} that need attention.`
        : `Ada <strong style="color:var(--error)">${failed}</strong> task gagal yang perlu perhatian.`;
      else if ((stats.active || 0) > 0) sub.innerHTML = isEN
        ? `<strong style="color:var(--warning)">${stats.active}</strong> task${stats.active === 1 ? '' : 's'} running. Everything's smooth.`
        : `<strong style="color:var(--warning)">${stats.active}</strong> task sedang berjalan. Semuanya lancar.`;
      else sub.textContent = isEN ? 'All running smoothly today.' : 'Semua berjalan lancar hari ini.';
    }
  } catch (e) {
    if (e.name === 'AbortError' || e.message === 'Route changed' || e.isRouteChanged) return;
    toast(L('Gagal load stats: ', 'Failed to load stats: ') + e.message, 'error');
    const sub = document.getElementById('dashSubline');
    if (sub) sub.textContent = isEN ? 'Failed to load summary.' : 'Gagal memuat ringkasan.';
  }

  function setQuota(prefix, used, limit, metaText, isFloat, baseColor) {
    const unlimited = limit === -1;
    const pct = (limit > 0) ? (used / limit * 100) : 0;
    let pctDisplay = unlimited ? '∞' : Math.round(pct) + '%';
    if (isFloat && !unlimited) {
      if (pct === 0) pctDisplay = '0%';
      else if (pct < 1) pctDisplay = pct.toFixed(2) + '%';
      else {
        const oneDec = pct.toFixed(1);
        pctDisplay = (oneDec.endsWith('.0') ? pct.toFixed(0) : oneDec) + '%';
      }
    }
    const pctEl = document.getElementById(prefix + '-pct');
    const fillEl = document.getElementById(prefix + '-fill');
    const metaEl = document.getElementById(prefix + '-meta');
    if (pctEl) pctEl.textContent = pctDisplay;
    if (metaEl) metaEl.textContent = metaText;
    if (fillEl) {
      const base = baseColor || 'blue';
      fillEl.className = 'quota-fill ' + (!unlimited && pct >= 90 ? 'danger' : !unlimited && pct >= 70 ? 'warn' : base);
      requestAnimationFrame(() => { fillEl.style.width = (unlimited ? 100 : Math.min(100, pct)) + '%'; });
    }
  }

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
  function resolveTaskThumb(t) {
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

    // 2. Pre-cached thumbnail dari backend (thumb_rel / thumbRel)
    const cachedRel = t.thumb_rel || t.thumbRel;
    if (cachedRel) {
      return `<div class="task-thumb-wrap" data-preview-task="${t.id}" style="cursor:pointer" title="${L('Klik untuk tonton preview', 'Click to preview video')}">
        <img src="${mediaFromRel(cachedRel)}" loading="lazy" class="task-thumb" data-fallback-title="${titleAttr}" alt="">
        ${playOverlay}
      </div>`;
    }

    // 3. Fallback video: otomatis ambil poster frame via /api/assets/thumbnail?rel=... (hanya jika video fisik masih ada)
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

    // 4. Default video placeholder
    return fallbackSvg;
  }

  function renderWeeklyChart(tasks) {
    const wrap = document.getElementById('weeklyChart');
    if (!wrap) return;
    wrap.__lastTasks = tasks;

    const days = [];
    const now = new Date();
    const isEn = window.currentLang === 'en';
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString(isEn ? 'en-US' : 'id-ID', { weekday: 'short' });
      const dateFormatted = d.toLocaleDateString(isEn ? 'en-US' : 'id-ID', {
        weekday: 'short',
        day: 'numeric',
        month: 'short'
      });
      days.push({ key, label, dateFormatted, count: 0 });
    }
    tasks.forEach(t => {
      if (t.status !== 'completed' || !t.updated_at) return;
      const dkey = new Date(t.updated_at * 1000).toISOString().slice(0, 10);
      const slot = days.find(d => d.key === dkey);
      if (slot) slot.count++;
    });

    const total = days.reduce((s, d) => s + d.count, 0);
    const totalEl = document.getElementById('chartTotal');
    if (totalEl) totalEl.textContent = `${total} ${L('upload minggu ini', 'uploads this week')}`;

    const rect = wrap.getBoundingClientRect();
    const isMobile = window.innerWidth <= 640;
    const clientW = Math.round(rect.width || wrap.clientWidth || (isMobile ? 330 : 600));
    const W = Math.max(280, clientW);
    const H = isMobile ? 175 : 210;

    const padTop = isMobile ? 26 : 30;
    const padBottom = isMobile ? 26 : 30;
    const padX = isMobile ? 22 : 28;
    const graphH = H - padTop - padBottom;
    const maxV = Math.max(1, ...days.map(d => d.count));
    const stepX = (W - padX * 2) / (days.length - 1);

    const pts = days.map((d, i) => {
      const x = padX + i * stepX;
      const y = padTop + graphH * (1 - d.count / maxV);
      return { x, y, ...d, index: i };
    });

    const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const areaPath = `${linePath} L${pts[pts.length - 1].x.toFixed(1)},${(H - padBottom).toFixed(1)} L${pts[0].x.toFixed(1)},${(H - padBottom).toFixed(1)} Z`;

    let grid = '';
    for (let g = 0; g <= 3; g++) {
      const gy = padTop + graphH * (g / 3);
      grid += `<line class="chart-grid-line" x1="${padX}" y1="${gy.toFixed(1)}" x2="${(W - padX).toFixed(1)}" y2="${gy.toFixed(1)}"/>`;
    }

    const hitCols = pts.map((p, i) => {
      const colW = stepX;
      const colX = Math.max(0, p.x - colW / 2);
      return `<rect class="chart-col-hit" data-idx="${i}" x="${colX.toFixed(1)}" y="0" width="${colW.toFixed(1)}" height="${H}" fill="transparent"/>`;
    }).join('');

    const dots = pts.map(p => `
      <circle class="chart-dot" data-idx="${p.index}" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4.5"/>
    `).join('');

    const labels = pts.map(p => `
      <text class="chart-label" data-idx="${p.index}" x="${p.x.toFixed(1)}" y="${H - 8}" text-anchor="middle">${p.label}</text>
    `).join('');

    wrap.innerHTML = `
      <div class="chart-tooltip" id="chartTooltip">
        <div class="chart-tooltip-inner">
          <span class="chart-tip-count" id="chartTipVal">0</span>
          <span class="chart-tip-unit" id="chartTipUnit">${L('upload', 'uploads')}</span>
          <span class="chart-tip-sep">•</span>
          <span class="chart-tip-date" id="chartTipDate"></span>
        </div>
      </div>
      <svg viewBox="0 0 ${W} ${H}" style="width:100%; height:${H}px; display:block; overflow:visible;">
        <defs>
          <linearGradient id="chartGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#3B82F6" stop-opacity="0.28"/>
            <stop offset="100%" stop-color="#3B82F6" stop-opacity="0"/>
          </linearGradient>
        </defs>
        ${grid}
        <path class="chart-area" d="${areaPath}"/>
        <path class="chart-line" d="${linePath}"/>
        <g id="chartActiveGroup"></g>
        ${dots}
        ${labels}
        ${hitCols}
      </svg>`;

    function selectDay(idx) {
      if (idx < 0 || idx >= pts.length) return;
      const p = pts[idx];
      const tip = wrap.querySelector('#chartTooltip');
      const tipVal = wrap.querySelector('#chartTipVal');
      const tipUnit = wrap.querySelector('#chartTipUnit');
      const tipDate = wrap.querySelector('#chartTipDate');
      const activeGroup = wrap.querySelector('#chartActiveGroup');

      if (tipVal) tipVal.textContent = p.count;
      if (tipUnit) {
        tipUnit.textContent = isEn ? (p.count === 1 ? 'upload' : 'uploads') : 'upload';
      }
      if (tipDate) {
        tipDate.textContent = p.dateFormatted;
      }

      if (activeGroup) {
        activeGroup.innerHTML = `
          <line class="chart-guide" x1="${p.x.toFixed(1)}" y1="${padTop}" x2="${p.x.toFixed(1)}" y2="${(H - padBottom).toFixed(1)}"/>
          <circle class="chart-dot-pulse" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="11"/>
          <circle class="chart-dot active" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="5.5"/>
        `;
      }

      wrap.querySelectorAll('.chart-label').forEach((el, i) => {
        if (i === idx) el.classList.add('active');
        else el.classList.remove('active');
      });

      if (tip) {
        const clampedX = Math.max(68, Math.min(W - 68, p.x));
        const isFlipped = p.y < 46;
        tip.style.left = `${clampedX.toFixed(1)}px`;
        tip.style.top = isFlipped ? `${(p.y + 14).toFixed(1)}px` : `${(p.y - 12).toFixed(1)}px`;
        tip.style.transform = isFlipped ? 'translate(-50%, 0)' : 'translate(-50%, -100%)';
        tip.style.opacity = '1';
      }
    }

    function onPointerAction(e) {
      const b = wrap.getBoundingClientRect();
      const clientX = e.clientX !== undefined && e.clientX !== 0 ? e.clientX : (e.touches && e.touches[0] ? e.touches[0].clientX : null);
      if (clientX === null) return;
      const relX = clientX - b.left;
      let closestIdx = 0;
      let minDist = Infinity;
      pts.forEach((pt, idx) => {
        const dist = Math.abs(pt.x - relX);
        if (dist < minDist) {
          minDist = dist;
          closestIdx = idx;
        }
      });
      selectDay(closestIdx);
    }

    wrap.onpointerdown = (e) => {
      onPointerAction(e);
    };

    wrap.onpointermove = (e) => {
      if (e.buttons > 0 || e.pointerType === 'mouse') {
        onPointerAction(e);
      }
    };

    // Select peak day if it has uploads, otherwise default to today (last index)
    const peakIdx = days.reduce((best, d, i) => d.count > days[best].count ? i : best, days.length - 1);
    const defaultIdx = days[days.length - 1].count > 0 ? (days.length - 1) : (days[peakIdx].count > 0 ? peakIdx : days.length - 1);
    selectDay(defaultIdx);

    if (!wrap.__hasResizeObserver && window.ResizeObserver) {
      wrap.__hasResizeObserver = true;
      let lastWidth = clientW;
      const ro = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const newW = Math.round(entry.contentRect.width);
          if (Math.abs(newW - lastWidth) > 12) {
            lastWidth = newW;
            if (wrap.__lastTasks) {
              renderWeeklyChart(wrap.__lastTasks);
            }
          }
        }
      });
      ro.observe(wrap);
    }
  }

  function renderHealth(failed = 0, active = 0, rate = 100) {
    const el = document.getElementById('healthList');
    if (!el) return;
    const wsOnline = document.getElementById('wsStatus')?.classList.contains('online');
    const items = [
      { name: L('Layanan Upload', 'Upload Service'), state: rate >= 60 ? 'ok' : 'warn', label: rate >= 60 ? L('Beroperasi', 'Operational') : L('Menurun', 'Degraded') },
      { name: L('Penjadwal', 'Scheduler'), state: 'ok', label: L('Berjalan', 'Running') },
      { name: L('Realtime (WebSocket)', 'Realtime (WebSocket)'), state: wsOnline ? 'ok' : 'down', label: wsOnline ? L('Terhubung', 'Connected') : L('Offline', 'Offline') },
      { name: L('Antrian', 'Queue'), state: active > 20 ? 'warn' : 'ok', label: active > 20 ? L('Sibuk', 'Busy') : L('Sehat', 'Healthy') },
      { name: L('Task Errors', 'Task Errors'), state: failed === 0 ? 'ok' : failed > 5 ? 'down' : 'warn', label: failed === 0 ? L('Tidak ada', 'None') : `${failed} ${L('gagal', 'failed')}` }
    ];
    el.innerHTML = items.map(i => `
      <div class="health-item">
        <span class="health-dot ${i.state}"></span>
        <span class="health-name">${i.name}</span>
        <span class="health-status ${i.state}">${i.label}</span>
      </div>`).join('');
  }

  // ============================================================
  // 1) Summary stats — /tasks/stats/summary
  // ============================================================
  async function loadSummary() {
    try {
      const stats = await api('/tasks/stats/summary');
      const uploads = isAdmin ? (stats.videoUploadsUsed ?? stats.uploadsToday ?? 0) : (stats.uploadsToday || 0);
      const uploadsLimit = isAdmin ? (stats.videoUploadsLimit || stats.userDailyLimit || 100) : (stats.userDailyLimit || 100);
      const uploadPct = uploadsLimit > 0 ? Math.min(100, Math.round((uploads / uploadsLimit) * 100)) : 100;

      animateNum(document.getElementById('kpi-uploads'), uploads);
      const periodWord = isAdmin ? (isEN ? 'daily' : 'harian') : (isEN ? 'monthly' : 'bulanan');
      const subEl = document.getElementById('kpi-uploads-sub');
      if (subEl) {
        subEl.textContent = uploadsLimit === -1
          ? (isEN ? 'unlimited' : 'tanpa batas')
          : (isEN
              ? `of ${uploadsLimit.toLocaleString('en-US')} ${periodWord} limit`
              : `dari ${uploadsLimit.toLocaleString('id-ID')} limit ${periodWord}`);
      }
      const upTrend = document.getElementById('kpi-uploads-trend');
      if (upTrend) {
        upTrend.className = 'kpi-trend ' + (uploads > 0 ? 'up' : 'flat');
        upTrend.innerHTML = (uploads > 0 ? DASH_ICONS.arrowUp : '') + `${uploadPct}%`;
      }

      const rate = stats.successRate ?? 0;
      animateNum(document.getElementById('kpi-rate'), rate, '%');
      const rateBadge = document.getElementById('kpi-rate-badge');
      if (rateBadge) {
        const healthy = rate >= 90;
        rateBadge.className = 'kpi-trend ' + (healthy ? 'up' : rate >= 60 ? 'flat' : 'down');
        rateBadge.textContent = healthy
          ? (isEN ? 'Healthy' : 'Sehat')
          : rate >= 60 ? (isEN ? 'Normal' : 'Normal') : (isEN ? 'Needs attention' : 'Perlu perhatian');
      }

      animateNum(document.getElementById('kpi-queue'), stats.active || 0);
      animateNum(document.getElementById('kpi-channels'), stats.channels || 0);

      animateNum(document.getElementById('st-running'), stats.active || 0);
      animateNum(document.getElementById('st-success'), stats.completed || 0);
      animateNum(document.getElementById('st-failed'), stats.failed || 0);

      renderHealth(stats.failed || 0, stats.active || 0, rate);

      const displayedUploads = isAdmin ? (stats.videoUploadsUsed ?? stats.uploadsToday ?? uploads) : uploads;
      const displayedUploadsLimit = isAdmin ? (stats.videoUploadsLimit || 100) : uploadsLimit;
      setQuota('q-uploads', displayedUploads, displayedUploadsLimit,
        displayedUploadsLimit === -1
          ? `${displayedUploads.toLocaleString(isEN ? 'en-US' : 'id-ID')} / ∞ ${isEN ? 'uploads' : 'upload'}`
          : `${displayedUploads.toLocaleString(isEN ? 'en-US' : 'id-ID')} / ${displayedUploadsLimit.toLocaleString(isEN ? 'en-US' : 'id-ID')} ${isEN ? 'uploads' : 'upload'}`,
        false, 'blue');

      if (!isAdmin) {
        const aiUsed = stats.aiUsed || 0;
        const aiLimit = stats.aiLimit ?? -1;
        setQuota('q-ai', aiUsed, aiLimit,
          aiLimit === -1
            ? `${aiUsed.toLocaleString(isEN ? 'en-US' : 'id-ID')} / ∞ ${isEN ? 'generations' : 'generate'}`
            : `${aiUsed.toLocaleString(isEN ? 'en-US' : 'id-ID')} / ${aiLimit.toLocaleString(isEN ? 'en-US' : 'id-ID')} ${isEN ? 'generations' : 'generate'}`,
          false, 'purple');

        const tkUsed = stats.tiktokUsed || 0;
        const tkLimit = stats.tiktokLimit ?? -1;
        setQuota('q-tiktok', tkUsed, tkLimit,
          tkLimit === -1
            ? `${tkUsed.toLocaleString(isEN ? 'en-US' : 'id-ID')} / ∞ ${isEN ? 'imports' : 'import'}`
            : `${tkUsed.toLocaleString(isEN ? 'en-US' : 'id-ID')} / ${tkLimit.toLocaleString(isEN ? 'en-US' : 'id-ID')} ${isEN ? 'imports' : 'import'}`,
          false, 'orange');
      }

      if (isAdmin) {
        const used = stats.quotaUsed || 0;
        const limit = (stats.quotaLimit && stats.quotaLimit >= 1000) ? stats.quotaLimit : 10000;
        setQuota('q-api', used, limit, `${used.toLocaleString(isEN ? 'en-US' : 'id-ID')} / ${limit.toLocaleString(isEN ? 'en-US' : 'id-ID')} ${isEN ? 'queries' : 'kueri'}`, true, 'green');
      }

      const sub = document.getElementById('dashSubline');
      if (sub) {
        const failed = stats.failed || 0;
        if (failed > 0) sub.innerHTML = isEN
          ? `There ${failed === 1 ? 'is' : 'are'} <strong style="color:var(--error)">${failed}</strong> failed task${failed === 1 ? '' : 's'} that need attention.`
          : `Ada <strong style="color:var(--error)">${failed}</strong> task gagal yang perlu perhatian.`;
        else if ((stats.active || 0) > 0) sub.innerHTML = isEN
          ? `<strong style="color:var(--warning)">${stats.active}</strong> task${stats.active === 1 ? '' : 's'} running. Everything's smooth.`
          : `<strong style="color:var(--warning)">${stats.active}</strong> task sedang berjalan. Semuanya lancar.`;
        else sub.textContent = isEN ? 'All running smoothly today. ✨' : 'Semua berjalan lancar hari ini. ✨';
      }
    } catch (e) {
      if (e.name === 'AbortError' || e.message === 'Route changed') return;
      const sub = document.getElementById('dashSubline');
      if (sub) sub.textContent = isEN ? 'Failed to load summary.' : 'Gagal memuat ringkasan.';
    }
  }

  // ============================================================
  // 2) Admin stats — /users/admin/stats
  // ============================================================
  async function loadAdminStats() {
    if (!isAdmin) return;
    try {
      const adminRes = await api('/users/admin/stats');
      const ad = adminRes.data;
      const totalEl = document.getElementById('admin-total-users');
      if (totalEl) totalEl.textContent = ad.users.total;
      const actEl = document.getElementById('admin-active-users');
      if (actEl) actEl.textContent = ad.users.active + ' ' + L('aktif', 'active');
      const suspEl = document.getElementById('admin-suspended-users');
      if (suspEl) suspEl.textContent = ad.users.suspended + ' ' + L('suspend', 'suspended');
      const chanEl = document.getElementById('admin-channels-total');
      if (chanEl) chanEl.textContent = ad.channels.total;

      const topList = document.getElementById('topUsersList');
      const top = (ad.topUsersToday && ad.topUsersToday.length ? ad.topUsersToday : ad.topUsers) || [];
      if (topList) {
        if (!top.length) {
          topList.innerHTML = '<div class="empty-state text-sm" style="padding:20px 0">' + L('Belum ada aktivitas.', 'No activity yet.') + '</div>';
        } else {
          topList.innerHTML = top.slice(0, 5).map((u, i) => `
            <div class="health-item">
              <span class="rank-badge rank-${i === 0 ? '1' : i === 1 ? '2' : i === 2 ? '3' : 'other'}">${i + 1}</span>
              <span class="health-name">${escapeHtml(u.username)}</span>
              <span class="health-status ok">${u.task_count} ${L('video', u.task_count === 1 ? 'video' : 'videos')}</span>
            </div>`).join('');
        }
      }
    } catch (e) {
      if (e.name === 'AbortError' || e.message === 'Route changed') return;
      console.warn('Failed to load admin stats:', e.message);
    }

    api('/settings/quota/realtime').then(q => {
      if (!q || !q.available) return;
      if (q.uploadsUsed !== undefined) {
        const uploadsCount = q.uploadsUsed;
        const lim = q.uploadsLimit || 100;
        setQuota('q-uploads', uploadsCount, lim, `${uploadsCount.toLocaleString(isEN ? 'en-US' : 'id-ID')} / ${lim.toLocaleString(isEN ? 'en-US' : 'id-ID')} ${isEN ? 'uploads' : 'upload'}`);
      }
      if (q.queriesUsed !== undefined) {
        const lim = q.queriesLimit || 10000;
        setQuota('q-api', q.queriesUsed, lim, `${q.queriesUsed.toLocaleString(isEN ? 'en-US' : 'id-ID')} / ${lim.toLocaleString(isEN ? 'en-US' : 'id-ID')} ${isEN ? 'queries' : 'kueri'}`, true);
      }
    }).catch(() => {});
  }

  // ============================================================
  // 3) Upload queue + weekly chart + waiting count — /tasks
  // ============================================================
  async function loadQueueAndChart() {
    try {
      const tasks = await api('/tasks');
      if (typeof window.__setTasksCache === 'function') window.__setTasksCache(tasks);
      else window.__tasksCache = tasks;

      const waitingCount = tasks.filter(t => ['queued', 'pending', 'scheduled'].includes(t.status)).length;
      animateNum(document.getElementById('st-waiting'), waitingCount);

      renderWeeklyChart(tasks);

      const queue = tasks.filter(t => ['queued', 'uploading', 'rendering', 'rendered', 'pending', 'scheduled'].includes(t.status));
      const list = document.getElementById('queueList');
      if (list) {
        if (queue.length === 0) {
          list.innerHTML = '<div class="empty-state"><div class="empty-icon"><svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/></svg></div><div>' + L('Belum ada task. Klik \"+ Upload\" untuk mulai.', 'No tasks yet. Click \"+ Upload\" to start.') + '</div></div>';
        } else {
          list.innerHTML = queue.map(t => {
            const displayName = (t.metadata_title && t.metadata_title.trim() && !/^Mengimpor TikTok/i.test(t.metadata_title))
              ? t.metadata_title
              : (t.source_path ? t.source_path.split(/[/\\]/).pop() : 'Task #' + t.id);
            return `
            <div class="task-item">
              ${resolveTaskThumb(t)}
              <div class="task-info">
                <div class="task-name">${escapeHtml(displayName)}</div>
                <div class="task-meta">
                  <span>${escapeHtml(t.channel_title || 'No channel')}</span>
                  ${t.scheduled_at ? `<span class="task-date">${formatDate(t.scheduled_at)}</span>` : ''}
                  ${statusBadge(t.status)}
                </div>
                ${['uploading', 'rendering'].includes(t.status) ? `<div class="progress-bar"><div class="progress-fill" data-progress="${t.id}" style="width:${t.progress || 0}%"></div></div><div class="progress-text" data-progress-msg="${t.id}">${t.progress || 0}%</div>` : ''}
              </div>
            </div>
          `;
          }).join('');
          if (!list.__hasPreviewListener) {
            list.__hasPreviewListener = true;
            list.addEventListener('click', (e) => {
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
              showModal(title, `<video src="${escapeHtml(previewSrc)}" controls autoplay style="width:100%;max-height:72vh;border-radius:8px;background:#000;display:block;"></video>`, { large: true });
            });
          }
        }
      }
    } catch (e) {
      if (e.name === 'AbortError' || e.message === 'Route changed') return;
      const list = document.getElementById('queueList');
      if (list) list.innerHTML = '<div class="empty-state">' + L('Gagal memuat queue', 'Failed to load queue') + '</div>';
    }
  }

  // ============================================================
  // 4) Per-channel stats — /channels/stats/all
  // ============================================================
  async function loadChannelStats() {
    try {
      const channelStats = await api('/channels/stats/all').catch(() => []);
      const el = document.getElementById('channelStats');
      if (!el) return;
      if (!channelStats.length) {
        el.innerHTML = '<div class="empty-state text-sm">' + L('Belum ada channel', 'No channels yet') + '</div>';
      } else {
        el.innerHTML = channelStats.map(ch => {
          const rate = ch.successRate || 0;
          const rateCls = rate >= 90 ? 'green' : rate >= 60 ? 'warn' : 'danger';
          const total = (ch.completed || 0) + (ch.failed || 0);
          return `
          <div class="channel-stat-item">
             ${ch.thumbnail ? `<img src="${escapeHtml(ch.thumbnail)}" class="channel-stat-avatar" alt="">` : '<span class="task-icon"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect width="20" height="15" x="2" y="7" rx="2"/><polyline points="17 2 12 7 7 2"/></svg></span>'}
            <div class="channel-stat-body">
              <div class="channel-stat-head">
                <span class="channel-stat-name">${escapeHtml(ch.title)}</span>
                <span class="channel-stat-rate ${rateCls}">${rate}%</span>
              </div>
              <div class="quota-track" style="margin:6px 0 5px"><div class="quota-fill ${rateCls === 'green' ? 'green' : rateCls}" style="width:${rate}%"></div></div>
              <div class="channel-stat-meta">
                <span style="color:var(--success)">✅ ${ch.completed || 0} ${L('berhasil', 'successful')}</span>
                <span style="color:var(--error)">❌ ${ch.failed || 0} ${L('gagal', 'failed')}</span>
                <span class="text-muted">${total} total</span>
              </div>
            </div>
          </div>`;
        }).join('');
      }
    } catch (e) {
      if (e.name === 'AbortError' || e.message === 'Route changed') return;
      const el = document.getElementById('channelStats');
      if (el) el.innerHTML = '<div class="empty-state text-sm">' + L('Gagal memuat stats', 'Failed to load stats') + '</div>';
    }
  }

  // ============================================================
  // 5) Recent activity — /settings/activity
  // ============================================================
  async function loadRecentActivity() {
    try {
      const activity = await api('/settings/activity?limit=25');
      const list = document.getElementById('activityList');
      if (!list) return;
      if (!activity.length) {
        list.innerHTML = '<div class="empty-state text-sm" style="padding:20px 0">' + L('Belum ada aktivitas.', 'No activity yet.') + '</div>';
      } else {
        const map = {
          'upload.success': { ico: DASH_ICONS.check, cls: 'ok' },
          'upload.completed': { ico: DASH_ICONS.check, cls: 'ok' },
          'upload.failed': { ico: DASH_ICONS.x, cls: 'fail' },
          'upload.attempt_failed': { ico: DASH_ICONS.warn, cls: 'warn' },
          'render.completed': { ico: DASH_ICONS.check, cls: 'ok' },
          'render.failed': { ico: DASH_ICONS.x, cls: 'fail' },
          'shorts.completed': { ico: DASH_ICONS.check, cls: 'ok' },
          'shorts.failed': { ico: DASH_ICONS.x, cls: 'fail' },
          'channel.connected': { ico: DASH_ICONS.check, cls: 'ok' },
          'billing.approved': { ico: DASH_ICONS.check, cls: 'ok' },
          'thumbnail.failed': { ico: DASH_ICONS.warn, cls: 'warn' }
        };

        list.innerHTML = activity.map(a => {
          const evKey = a.event || a.action || '';
          const m = map[evKey] || (evKey.includes('fail') || evKey.includes('error') ? { ico: DASH_ICONS.x, cls: 'fail' } : (evKey.includes('success') || evKey.includes('complete') ? { ico: DASH_ICONS.check, cls: 'ok' } : { ico: DASH_ICONS.activity, cls: 'wait' }));
          let text = window.formatActivityNotificationText ? window.formatActivityNotificationText(a, isEN) : (a.message || a.metadata_title || a.event || '');
          return `
            <div class="recent-item">
              <span class="recent-ico ${m.cls}">${m.ico}</span>
              <div class="recent-body">
                <div class="recent-text">${escapeHtml(text)}</div>
                ${a.metadata_title && a.message && !a.message.includes(a.metadata_title) ? `<div class="recent-sub">${escapeHtml(a.metadata_title)}</div>` : ''}
              </div>
              <span class="recent-time">${formatTime(a.created_at)}</span>
            </div>`;
        }).join('');
      }
    } catch (e) {
      if (e.name === 'AbortError' || e.message === 'Route changed') return;
      const list = document.getElementById('activityList');
      if (list) list.innerHTML = '<div class="empty-state text-sm" style="padding:20px 0">' + L('Gagal memuat aktivitas', 'Failed to load activity') + '</div>';
    }
  }

  // Initial health render
  renderHealth();

  // Trigger all 5 dashboard sections concurrently in parallel
  loadSummary();
  if (isAdmin) loadAdminStats();
  loadQueueAndChart();
  loadChannelStats();
  loadRecentActivity();

  // Expose for in-place background socket refreshes without router teardown
  window.__reloadDashboard = () => {
    loadSummary();
    if (isAdmin) loadAdminStats();
    loadQueueAndChart();
    loadChannelStats();
    loadRecentActivity();
  };

  if (window.applyTranslations) window.applyTranslations();
};
