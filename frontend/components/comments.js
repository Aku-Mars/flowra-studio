// YouTube Comments View — Browse, Filter & Reply to YouTube Comments
// Features: Quota Gating (14:00 WIB reset), Smart Priority Scoring, Few-Shot AI Persona Drafting & Auto-Reply
window.CommentsView = async function () {
  const view = document.getElementById('view');
  const L = window.L;

  view.innerHTML = `
    <div class="page-fade">
      <div class="page-head">
        <div class="page-head-text">
          <h2>
            <span class="page-head-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg></span>
            <span>${L('Komentar YouTube', 'YouTube Comments')}</span>
          </h2>
          <p>${L('Pantau, prioritaskan, dan balas komentar video YouTube langsung dari Flowra Studio', 'Monitor, prioritize, and reply to YouTube video comments directly from Flowra Studio')}</p>
        </div>
      </div>

      <div class="comments-container">
        <!-- Interactive Quota Widget & Auto-Reply Header -->
        <div id="commentsQuotaSection"></div>

        <!-- Controls & Filter Toolbar -->
        <div class="comments-toolbar-card">
          <div class="comments-channel-wrap">
            <label class="form-label" style="margin-bottom:0;font-size:12.5px;color:var(--text-muted);display:flex;align-items:center;gap:6px;white-space:nowrap;">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="color:#ef4444;"><path d="M22.54 6.42a2.78 2.78 0 0 0-1.94-2C18.88 4 12 4 12 4s-6.88 0-8.6.46a2.78 2.78 0 0 0-1.94 2A29 29 0 0 0 1 11.75a29 29 0 0 0 .46 5.33A2.78 2.78 0 0 0 3.4 19c1.72.46 8.6.46 8.6.46s6.88 0 8.6-.46a2.78 2.78 0 0 0 1.94-2 29 29 0 0 0 .46-5.25 29 29 0 0 0-.46-5.33z"/><polygon points="9.75 15.02 15.5 11.75 9.75 8.48 9.75 15.02" fill="currentColor"/></svg>
              <span>Channel:</span>
            </label>
            <div class="custom-select-container" id="commChannelDropdown" style="flex:1;min-width:180px;">
              <button type="button" class="custom-select-trigger" id="commChannelTrigger" aria-label="${L('Pilih Channel', 'Select Channel')}">
                <span class="custom-select-label" id="commChannelLabel">${L('Memuat channel...', 'Loading channels...')}</span>
              </button>
              <div class="custom-select-menu" id="commChannelMenu"></div>
              <input type="hidden" id="commChannelSelect" value="">
            </div>
            <button class="btn btn-icon-only icon-btn-tone-blue" id="commRefreshBtn" title="${L('Muat Ulang', 'Refresh')}" aria-label="${L('Muat Ulang', 'Refresh')}">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 2v6h-6M3 12a9 9 0 0 1 15-6.7L21 8M3 22v-6h6M21 12a9 9 0 0 1-15 6.7L3 16"></path></svg>
            </button>
          </div>

          <div class="comments-filter-wrap">
            <div class="comments-search-box">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
              <input type="text" class="input comments-search-input" id="commSearchInput" placeholder="${L('Cari komentar atau pembuat...', 'Search comments or authors...')}">
            </div>
            <div class="comments-filter-actions" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
              <div class="custom-select-container custom-select-inline" id="commPriorityDropdown" style="min-width:165px;">
                <button type="button" class="custom-select-trigger" id="commPriorityTrigger" title="${L('Filter Prioritas', 'Priority Filter')}">
                  <span class="custom-select-label" id="commPriorityLabel">${L('Semua Komentar', 'All Comments')}</span>
                </button>
                <div class="custom-select-menu" id="commPriorityMenu">
                  <div class="custom-select-option selected" data-value="all"><span>${L('Semua Komentar', 'All Comments')}</span></div>
                  <div class="custom-select-option" data-value="question"><span>❓ ${L('Pertanyaan (Prioritas)', 'Questions (Priority)')}</span></div>
                  <div class="custom-select-option" data-value="appreciation"><span>${L('Apresiasi', 'Appreciation')}</span></div>
                  <div class="custom-select-option" data-value="unreplied"><span>${L('Belum Dibalas', 'Unreplied')}</span></div>
                </div>
                <input type="hidden" id="commPriorityFilter" value="all">
              </div>

              <div class="custom-select-container custom-select-inline" id="commTimeRangeDropdown" style="min-width:150px;">
                <button type="button" class="custom-select-trigger" id="commTimeRangeTrigger" title="${L('Rentang Waktu', 'Time Range')}">
                  <span class="custom-select-label" id="commTimeRangeLabel">${L('Semua Waktu', 'All Time')}</span>
                </button>
                <div class="custom-select-menu" id="commTimeRangeMenu">
                  <div class="custom-select-option selected" data-value="all"><span>${L('Semua Waktu', 'All Time')}</span></div>
                  <div class="custom-select-option" data-value="24h"><span>${L('24 Jam Terakhir', 'Last 24 Hours')}</span></div>
                  <div class="custom-select-option" data-value="7d"><span>${L('7 Hari Terakhir', 'Last 7 Days')}</span></div>
                  <div class="custom-select-option" data-value="30d"><span>${L('30 Hari Terakhir', 'Last 30 Days')}</span></div>
                </div>
                <input type="hidden" id="commTimeRangeFilter" value="all">
              </div>

              <div class="custom-select-container custom-select-inline" id="commOrderDropdown" style="min-width:130px;">
                <button type="button" class="custom-select-trigger" id="commOrderTrigger" title="${L('Urutan Komentar', 'Comment Order')}">
                  <span class="custom-select-label" id="commOrderLabel">${L('Terbaru', 'Newest First')}</span>
                </button>
                <div class="custom-select-menu align-right" id="commOrderMenu">
                  <div class="custom-select-option selected" data-value="time"><span>${L('Terbaru', 'Newest First')}</span></div>
                  <div class="custom-select-option" data-value="relevance"><span>${L('Relevansi', 'Top Relevance')}</span></div>
                </div>
                <input type="hidden" id="commOrderSelect" value="time">
              </div>
              <span class="comments-badge-count" id="commTotalBadge" style="display:none;">0 ${L('komentar', 'comments')}</span>
            </div>
          </div>
        </div>

        <!-- Comments Feed Container -->
        <div id="commentsFeed" class="comments-feed-card" style="min-height:260px;">
          <div class="empty-state text-sm" style="padding:48px 0;"><div class="spinner" style="margin-bottom:12px;"></div>${L('Memuat komentar...', 'Loading comments...')}</div>
        </div>
      </div>
    </div>
  `;

  let channels = [];
  let currentChannelId = null;
  let allComments = [];
  let currentQuota = null;
  const COMMENT_PAGE_SIZE = 25;
  let commentCurrentPage = 1;

  const quotaSection = document.getElementById('commentsQuotaSection');
  const channelSelect = document.getElementById('commChannelSelect');
  const orderSelect = document.getElementById('commOrderSelect');
  const priorityFilter = document.getElementById('commPriorityFilter');
  const searchInput = document.getElementById('commSearchInput');
  const refreshBtn = document.getElementById('commRefreshBtn');
  const feed = document.getElementById('commentsFeed');

  function bindCustomDropdown(containerId, triggerId, menuId, inputId, labelId) {
    const container = document.getElementById(containerId);
    const trigger = document.getElementById(triggerId);
    const menu = document.getElementById(menuId);
    const input = document.getElementById(inputId);
    const label = document.getElementById(labelId);
    if (!container || !trigger || !menu || !input) return;

    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      const wasOpen = container.classList.contains('open');
      document.querySelectorAll('.custom-select-container.open').forEach(c => c.classList.remove('open'));
      if (!wasOpen) {
        if (menu) {
          const rect = container.getBoundingClientRect();
          const spaceBelow = window.innerHeight - rect.bottom;
          const spaceAbove = rect.top;
          if (spaceBelow < 220 && spaceAbove > spaceBelow) {
            menu.classList.add('open-upwards');
          } else {
            menu.classList.remove('open-upwards');
          }
        }
        container.classList.add('open');
      }
    });

    menu.addEventListener('click', (e) => {
      const opt = e.target?.closest?.('.custom-select-option');
      if (!opt || opt.classList.contains('disabled')) return;
      e.stopPropagation();
      const val = opt.dataset.value;
      input.value = val;
      if (label) {
        label.innerHTML = opt.querySelector('span') ? opt.querySelector('span').innerHTML : opt.innerHTML;
      }
      menu.querySelectorAll('.custom-select-option').forEach(o => o.classList.remove('selected'));
      opt.classList.add('selected');
      container.classList.remove('open');
      input.dispatchEvent(new Event('change'));
    });
  }

  bindCustomDropdown('commPriorityDropdown', 'commPriorityTrigger', 'commPriorityMenu', 'commPriorityFilter', 'commPriorityLabel');
  bindCustomDropdown('commTimeRangeDropdown', 'commTimeRangeTrigger', 'commTimeRangeMenu', 'commTimeRangeFilter', 'commTimeRangeLabel');
  bindCustomDropdown('commOrderDropdown', 'commOrderTrigger', 'commOrderMenu', 'commOrderSelect', 'commOrderLabel');
  bindCustomDropdown('commChannelDropdown', 'commChannelTrigger', 'commChannelMenu', 'commChannelSelect', 'commChannelLabel');

  const closeAllCustomSelects = (e) => {
    if (!e.target?.closest?.('.custom-select-container')) {
      document.querySelectorAll('.custom-select-container.open').forEach(c => c.classList.remove('open'));
    }
  };
  document.removeEventListener('click', window._closeCustomSelectsHandler);
  window._closeCustomSelectsHandler = closeAllCustomSelects;
  document.addEventListener('click', window._closeCustomSelectsHandler);

  try {
    channels = await api('/channels').catch(() => []);
    const channelMenu = document.getElementById('commChannelMenu');
    const channelLabel = document.getElementById('commChannelLabel');
    if (!channels.length) {
      if (channelLabel) channelLabel.textContent = L('— Belum ada channel terhubung —', '— No connected channels —');
      if (channelMenu) channelMenu.innerHTML = `<div class="custom-select-option disabled" data-value=""><span>${L('— Belum ada channel terhubung —', '— No connected channels —')}</span></div>`;
      channelSelect.value = '';
      feed.innerHTML = `
        <div class="empty-state text-sm" style="padding:48px 0;">
          <div style="font-size:32px;margin-bottom:12px;"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect width="20" height="15" x="2" y="7" rx="2"/><polyline points="17 2 12 7 7 2"/></svg></div>
          <h4 style="font-size:15px;margin-bottom:6px;">${L('Belum ada channel terhubung', 'No connected channels')}</h4>
          <p class="text-muted" style="max-width:440px;line-height:1.5;margin-bottom:16px;">${L('Hubungkan akun YouTube Anda melalui menu Pengaturan agar dapat memantau dan membalas komentar.', 'Connect your YouTube account in Settings to monitor and reply to comments.')}</p>
          <a href="settings" data-spa class="btn btn-primary btn-sm">${L('Buka Pengaturan Channel', 'Open Channel Settings')}</a>
        </div>`;
      return;
    }

    if (channelMenu) {
      channelMenu.innerHTML = channels.map((c, idx) => `
        <div class="custom-select-option ${idx === 0 ? 'selected' : ''}" data-value="${c.id}">
          <span>${escapeHtml(c.title)}</span>
        </div>
      `).join('');
    }
    currentChannelId = channels[0].id;
    channelSelect.value = currentChannelId;
    if (channelLabel) channelLabel.textContent = channels[0].title;
    window.__reloadComments = loadComments;
    loadComments();
  } catch (err) {
    if (err.name === 'AbortError' || err.isRouteChanged) return;
    feed.innerHTML = `<div class="empty-state text-sm text-error" style="padding:32px 0;">${L('Gagal memuat channel: ', 'Failed to load channels: ') + escapeHtml(err.message)}</div>`;
  }

  channelSelect.addEventListener('change', (e) => {
    currentChannelId = e.target.value;
    loadComments();
  });

  orderSelect.addEventListener('change', () => {
    loadComments();
  });

  priorityFilter.addEventListener('change', () => {
    commentCurrentPage = 1;
    renderFiltered();
  });

  const timeRangeFilter = document.getElementById('commTimeRangeFilter');
  if (timeRangeFilter) {
    timeRangeFilter.addEventListener('change', () => {
      commentCurrentPage = 1;
      renderFiltered();
    });
  }

  refreshBtn.addEventListener('click', () => {
    loadComments();
  });

  searchInput.addEventListener('input', () => {
    commentCurrentPage = 1;
    renderFiltered();
  });

  // Render Quota Widget Card
  function renderQuota(quota) {
    if (!quotaSection) return;
    if (!quota) {
      quotaSection.innerHTML = '';
      return;
    }

    if (quota.limit === 0) {
      quotaSection.innerHTML = `
        <div class="comments-quota-card" style="border-left-color: #6b7280;">
          <div class="comments-quota-left">
            <div class="comments-quota-icon-box" style="background:rgba(107,114,128,0.12);border-color:rgba(107,114,128,0.25);color:#9ca3af;">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
            </div>
            <div class="comments-quota-details">
              <div class="comments-quota-title-row">
                <span class="comments-quota-label">${L('Fitur Balas Komentar:', 'Comment Replies:')}</span>
                <strong style="color:var(--text-muted);">${L('Nonaktif', 'Disabled')}</strong>
                <span class="pill pill-muted" style="font-size:10.5px;padding:1px 7px;">Free</span>
              </div>
              <div class="comments-quota-meta">
                <span>${L('Tingkatkan paket ke Pro (10/hari) atau Agency (30/hari) untuk membalas.', 'Upgrade to Pro (10/day) or Agency (30/day) to reply.')}</span>
              </div>
            </div>
          </div>
          <div class="comments-quota-actions">
            <a href="billing" data-spa class="btn btn-sm btn-primary" style="white-space:nowrap;">${L('Upgrade Paket', 'Upgrade Plan')}</a>
          </div>
        </div>
      `;
      return;
    }

    const planLabel = quota.limit === -1 ? 'Admin' : (quota.limit === 30 ? 'Agency' : 'Pro');
    const badgeColor = quota.limit === 30 ? 'pill-orange' : 'pill-blue';
    const remainingText = quota.limit === -1 ? 'Unlimited' : `${quota.remaining} / ${quota.limit} ${L('Tersisa', 'Remaining')}`;
    const usedPercent = quota.limit === -1 ? 0 : Math.min(100, Math.round(((quota.limit - quota.remaining) / quota.limit) * 100));
    const countdown = quota.nextReset ? L(`${quota.nextReset.hoursRemaining}j ${quota.nextReset.minutesRemaining}m menuju reset`, `${quota.nextReset.hoursRemaining}h ${quota.nextReset.minutesRemaining}m until reset`) : '';

    quotaSection.innerHTML = `
      <div class="comments-quota-card">
        <div class="comments-quota-left">
          <div class="comments-quota-icon-box">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon>
            </svg>
          </div>
          <div class="comments-quota-details">
            <div class="comments-quota-title-row">
              <span class="comments-quota-label">${L('Kuota Balas Hari Ini:', 'Daily Reply Quota:')}</span>
              <strong class="comments-quota-value">${remainingText}</strong>
              <span class="pill ${badgeColor}" style="font-size:10.5px;padding:1px 7px;">${planLabel}</span>
            </div>
            <div class="comments-quota-meta">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>
              <span>${L('Reset 14:00 WIB', 'Reset 14:00 WIB')}</span>
              ${countdown ? `<span style="opacity:0.5;">•</span><span>${countdown}</span>` : ''}
              <span style="opacity:0.5;">•</span>
              ${(quota.limit > 0 && (quota.remaining <= 10 || (quota.remaining / quota.limit <= 0.20))) ? `
                <span class="pill pill-warning" style="font-size:10px;padding:1px 6px;font-weight:600;display:inline-flex;align-items:center;gap:3px;" title="${L('Mode Hemat Cerdas Aktif: Karena sisa kuota ≤ 20%, auto-reply hanya membalas komentar pertanyaan untuk mencegah kuota habis sebelum reset 14:00 WIB.', 'Smart Quota Pacing Active: ≤ 20% quota remaining, only answering questions to conserve quota before 14:00 WIB reset.')}">
                  ⚡ ${L('Smart Pacing: Hemat Pertanyaan', 'Smart Pacing: Saving Questions')}
                </span>
              ` : `
                <span class="pill pill-muted" style="font-size:10px;padding:1px 6px;display:inline-flex;align-items:center;gap:3px;" title="${L('Smart Quota Pacing Siaga: Otomatis menghemat kuota jika tersisa ≤ 20%.', 'Smart Quota Pacing Standby: Automatically conserves quota when ≤ 20% remains.')}">
                  ⚡ ${L('Smart Pacing: Siaga', 'Smart Pacing: Standby')}
                </span>
              `}
            </div>
          </div>
        </div>

        <div class="comments-quota-actions">
          ${quota.limit !== -1 ? `
            <div class="comments-quota-bar-wrap" title="${L(`${quota.used} terpakai dari ${quota.limit}`, `${quota.used} used of ${quota.limit}`)}">
              <div class="comments-quota-bar" style="width:${usedPercent}%;"></div>
            </div>
          ` : ''}
          <button class="btn btn-sm" id="commAutoReplySettingsBtn" style="display:inline-flex;align-items:center;gap:6px;">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
            <span>${L('Auto-Reply & Persona', 'Auto-Reply & Persona')}</span>
          </button>
        </div>
      </div>
    `;

    document.getElementById('commAutoReplySettingsBtn')?.addEventListener('click', openAutoReplyModal);
  }

  // Open Auto-Reply Modal
  async function openAutoReplyModal() {
    if (!currentChannelId) return;
    let config = { auto_reply_enabled: 0, auto_reply_style_sample: '', auto_reply_tone: 'friendly', auto_reply_length: 'adaptive', auto_reply_language: 'auto', auto_reply_mode: 'auto' };
    try {
      config = await api(`/channels/${currentChannelId}/auto-reply-config`);
    } catch (_) {}

    const modalHtml = `
      <div style="font-size:13px;color:var(--text-secondary);margin-bottom:14px;line-height:1.5;">
        ${L('Konfigurasi fitur auto-reply dan gaya persona kreator. AI akan menirukan gaya bahasa Anda saat meracik balasan.', 'Configure auto-reply and creator persona. AI will mimic your voice and style when crafting replies.')}
      </div>

      <div class="form-group" style="margin-bottom:14px;">
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;user-select:none;">
          <input type="checkbox" id="modalAutoReplyEnabled" ${config.auto_reply_enabled ? 'checked' : ''} style="width:16px;height:16px;">
          <strong style="color:var(--text-main);font-size:13.5px;">${L('Aktifkan Auto-Reply Latar Belakang (Tiap 1 Jam)', 'Enable Background Auto-Reply (Hourly)')}</strong>
        </label>
        <div class="text-muted text-sm" style="margin-left:24px;margin-top:2px;">
          ${L('Memeriksa komentar baru setiap 1 jam dan membalas komentar prioritas tertinggi sesuai sisa kuota harian.', 'Checks new comments every hour and replies to highest priority comments up to daily limit.')}
        </div>
      </div>

      <div class="form-group" style="margin-bottom:14px;">
        <label class="form-label">${L('Panjang & Gaya Balasan (Reply Length)', 'Reply Length & Style')}</label>
        <select class="select" id="modalAutoReplyLength">
          <option value="adaptive" ${(config.auto_reply_length || 'adaptive') === 'adaptive' ? 'selected' : ''}>${L('Fleksibel & Adaptif (Singkat untuk celetukan, lebih detail jika menjawab pertanyaan — Direkomendasikan)', 'Adaptive & Flexible (Short for remarks, detailed for questions — Recommended)')}</option>
          <option value="short" ${config.auto_reply_length === 'short' ? 'selected' : ''}>${L('Sangat Singkat (1 Baris / 2–8 Kata)', 'Ultra-Short (1 Line / 2–8 Words)')}</option>
          <option value="medium" ${config.auto_reply_length === 'medium' ? 'selected' : ''}>${L('Sedang & Santai (1–2 Kalimat Santai)', 'Medium & Casual (1–2 Casual Sentences)')}</option>
          <option value="detailed" ${config.auto_reply_length === 'detailed' ? 'selected' : ''}>${L('Panjang & Lengkap (2–3 Kalimat Penjelasan)', 'Detailed & Informative (2–3 Sentences)')}</option>
        </select>
        <div class="text-muted text-sm" style="margin-top:4px;">
          ${L('Menyesuaikan panjang balasan agar terasa wajar dan manusiawi.', 'Adjusts reply length to feel natural and human.')}
        </div>
      </div>

      <div class="form-group" style="margin-bottom:14px;">
        <label class="form-label">${L('Bahasa Balasan (Reply Language)', 'Reply Language')}</label>
        <select class="select" id="modalAutoReplyLanguage">
          <option value="auto" ${(config.auto_reply_language || 'auto') === 'auto' ? 'selected' : ''}>${L('Otomatis (Ikuti Bahasa Komentar Penonton)', 'Auto (Match Commenter Language)')}</option>
          <option value="id" ${config.auto_reply_language === 'id' ? 'selected' : ''}>${L('Bahasa Indonesia (Santai / Gaul)', 'Indonesian (Casual & Slang)')}</option>
          <option value="en" ${config.auto_reply_language === 'en' ? 'selected' : ''}>${L('English (Casual & Friendly)', 'English (Casual & Friendly)')}</option>
          <option value="ja" ${config.auto_reply_language === 'ja' ? 'selected' : ''}>日本語 (Japanese)</option>
          <option value="ko" ${config.auto_reply_language === 'ko' ? 'selected' : ''}>한국어 (Korean)</option>
          <option value="zh" ${config.auto_reply_language === 'zh' ? 'selected' : ''}>中文 (Chinese)</option>
          <option value="es" ${config.auto_reply_language === 'es' ? 'selected' : ''}>Español (Spanish)</option>
          <option value="pt" ${config.auto_reply_language === 'pt' ? 'selected' : ''}>Português (Portuguese)</option>
          <option value="fr" ${config.auto_reply_language === 'fr' ? 'selected' : ''}>Français (French)</option>
          <option value="de" ${config.auto_reply_language === 'de' ? 'selected' : ''}>Deutsch (German)</option>
          <option value="ru" ${config.auto_reply_language === 'ru' ? 'selected' : ''}>Русский (Russian)</option>
          <option value="ar" ${config.auto_reply_language === 'ar' ? 'selected' : ''}>العربية (Arabic)</option>
          <option value="hi" ${config.auto_reply_language === 'hi' ? 'selected' : ''}>हिन्दी (Hindi)</option>
          <option value="th" ${config.auto_reply_language === 'th' ? 'selected' : ''}>ไทย (Thai)</option>
          <option value="vi" ${config.auto_reply_language === 'vi' ? 'selected' : ''}>Tiếng Việt (Vietnamese)</option>
          <option value="jv" ${config.auto_reply_language === 'jv' ? 'selected' : ''}>${L('Basa Jawa (Santai / Guyub)', 'Javanese (Casual)')}</option>
          <option value="sunda" ${config.auto_reply_language === 'sunda' ? 'selected' : ''}>${L('Basa Sunda (Santai / Akrab)', 'Sundanese (Casual)')}</option>
        </select>
        <div class="text-muted text-sm" style="margin-top:4px;">
          ${L('Pilih "Otomatis" agar AI menyesuaikan bahasa penonton, atau pilih bahasa tertentu agar semua komentar dibalas dengan bahasa tersebut.', 'Select "Auto" to match commenter language, or pick a specific language for all replies.')}
        </div>
      </div>

      <div class="form-group" style="margin-bottom:14px;">
        <label class="form-label">${L('Nada Bicara (Persona Tone)', 'Persona Tone')}</label>
        <select class="select" id="modalAutoReplyTone">
          <option value="friendly" ${config.auto_reply_tone === 'friendly' ? 'selected' : ''}>${L('Santai & Ramah (Friendly & Casual)', 'Friendly & Casual')}</option>
          <option value="formal" ${config.auto_reply_tone === 'formal' ? 'selected' : ''}>${L('Sopan & Profesional (Formal & Polite)', 'Formal & Polite')}</option>
          <option value="enthusiastic" ${config.auto_reply_tone === 'enthusiastic' ? 'selected' : ''}>${L('Ceria & Penuh Energi (Enthusiastic)', 'Enthusiastic')}</option>
          <option value="witty" ${config.auto_reply_tone === 'witty' ? 'selected' : ''}>${L('Cerdas & Jenaka (Witty & Humorous)', 'Witty & Humorous')}</option>
        </select>
      </div>

      <div class="form-group" style="margin-bottom:14px;">
        <label class="form-label">${L('Rentang Waktu Komentar yang Dibalas', 'Reply Time Range')}</label>
        <select class="select" id="modalAutoReplyTimeRange">
          <option value="24h" ${(config.auto_reply_time_range || '24h') === '24h' ? 'selected' : ''}>${L('24 Jam Terakhir (Direkomendasikan)', 'Last 24 Hours (Recommended)')}</option>
          <option value="7d" ${config.auto_reply_time_range === '7d' ? 'selected' : ''}>${L('7 Hari Terakhir (1 Minggu)', 'Last 7 Days (1 Week)')}</option>
          <option value="30d" ${config.auto_reply_time_range === '30d' ? 'selected' : ''}>${L('30 Hari Terakhir (1 Bulan)', 'Last 30 Days (1 Month)')}</option>
          <option value="all" ${config.auto_reply_time_range === 'all' ? 'selected' : ''}>${L('Semua Komentar (Tanpa Batasan Waktu)', 'All Time (No Date Limit)')}</option>
        </select>
        <div class="text-muted text-sm" style="margin-top:4px;">
          ${L('Membatasi usia komentar yang dibalas AI. Mencegah AI membalas komentar lawas yang sudah berlalu berbulan-bulan/tahun lalu.', 'Limits the age of comments AI will reply to, preventing replies to old comments from months/years ago.')}
        </div>
      </div>

      <div class="form-group" style="margin-bottom:18px;">
        <label class="form-label" for="modalAutoReplySample" style="display:block;margin-bottom:6px;">
          <span style="display:block;font-weight:600;color:var(--text-main);">${L('Contoh Gaya Bahasa Kreator (Few-Shot Persona)', 'Creator Voice Sample (Few-Shot Persona)')}</span>
          <span class="text-muted text-xs" style="display:block;margin-top:2px;font-weight:normal;">${L('(Opsional tapi sangat disarankan)', '(Optional but highly recommended)')}</span>
        </label>
        <textarea class="textarea" id="modalAutoReplySample" rows="3" placeholder="${L('Contoh:\nKelas 😂\nSabar bang, namanya juga solo 🤣\nBetul bang, lagi testing aplikasi buatan sendiri 😂', 'Example:\nAwesome 😂\nTake it easy bro, that is solo queue 🤣\nExactly bro, testing our own app 😂')}">${escapeHtml(config.auto_reply_style_sample || '')}</textarea>
        <div class="text-muted text-xs" style="margin-top:5px;line-height:1.4;">
          ${L('Tulis 1-3 contoh balasan khas channel Anda. AI akan menirukan panjang, diksi, dan vibenya persis seperti gaya Anda.', 'Provide 1-3 typical replies from your channel. AI will mirror your length, wording, and vibe.')}
        </div>
      </div>

      <div style="margin-top:16px;padding:14px;border-radius:10px;background:rgba(255,255,255,0.02);border:1px dashed var(--border);">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
          <span style="font-size:12.5px;font-weight:600;color:var(--text-main);display:flex;align-items:center;gap:6px;">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
            ${L('Uji Coba 1 Siklus Auto-Reply', 'Test 1 Auto-Reply Cycle')}
          </span>
        </div>
        <p class="text-muted text-xs" style="margin:0 0 10px 0;line-height:1.4;">
          ${L('Jalankan 1 siklus langsung untuk memverifikasi balasan AI penonton sesuai persona tanpa menunggu cron otomatis 1 jam.', 'Run 1 cycle immediately to verify AI replies matching your persona without waiting for the 1-hour cron.')}
        </p>
        <button type="button" class="btn btn-sm" id="modalTestRunBtn" style="width:100%;justify-content:center;gap:8px;font-weight:600;">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
          <span id="modalTestRunBtnText">${L('Jalankan 1 Siklus Sekarang', 'Run 1 Cycle Now')}</span>
        </button>

        <div id="modalDrainConfirmBox" style="display:none;margin-top:10px;padding:11px 12px;border-radius:8px;background:rgba(59,130,246,0.08);border:1px solid rgba(59,130,246,0.25);">
          <div style="font-size:12px;color:var(--text-main);margin-bottom:8px;line-height:1.4;" id="modalDrainConfirmText">
            ${L('Masih ada sisa komentar penonton. Habiskan sekarang?', 'Remaining comments exist. Reply to all now?')}
          </div>
          <div style="display:flex;gap:8px;justify-content:flex-end;">
            <button type="button" class="btn btn-xs" id="modalDrainCancelBtn">${L('Nanti Saja', 'Later')}</button>
            <button type="button" class="btn btn-xs btn-primary" id="modalDrainConfirmBtn" style="gap:4px;">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
              <span>${L('Ya, Habiskan Sisa', 'Yes, Reply to All')}</span>
            </button>
          </div>
        </div>

        <div id="modalCycleProgress" style="display:none;margin-top:10px;padding:8px 12px;border-radius:8px;background:var(--bg-card);border:1px solid var(--border);font-size:12px;">
          <div style="display:flex;align-items:center;gap:8px;white-space:nowrap;overflow:hidden;">
            <div class="spinner" id="modalCycleSpinner" style="width:13px;height:13px;border-width:2px;flex-shrink:0;"></div>
            <span id="modalCycleProgressText" style="color:var(--text-main);font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"></span>
          </div>
        </div>
      </div>

      <div style="display:flex;justify-content:flex-end;align-items:center;gap:8px;padding-top:14px;margin-top:14px;border-top:1px solid var(--border);">
        <button class="btn btn-sm" data-action="closeModal">${L('Batal', 'Cancel')}</button>
        <button class="btn btn-sm btn-primary" id="modalSaveAutoReplyBtn">${L('Simpan Pengaturan', 'Save Settings')}</button>
      </div>
    `;

    const modal = showModal(`${L('Pengaturan Auto-Reply & Persona', 'Auto-Reply & Persona Settings')}`, modalHtml);

    // Wire cancel button
    modal?.querySelectorAll('[data-action="closeModal"], .modal-close-btn').forEach(btn => {
      btn.onclick = () => closeModal();
    });

    document.getElementById('modalSaveAutoReplyBtn')?.addEventListener('click', async () => {
      const enabled = document.getElementById('modalAutoReplyEnabled')?.checked ? 1 : 0;
      const length = document.getElementById('modalAutoReplyLength')?.value || 'adaptive';
      const language = document.getElementById('modalAutoReplyLanguage')?.value || 'auto';
      const tone = document.getElementById('modalAutoReplyTone')?.value || 'friendly';
      const timeRange = document.getElementById('modalAutoReplyTimeRange')?.value || '24h';
      const sample = (document.getElementById('modalAutoReplySample')?.value || '').trim();

      try {
        await api(`/channels/${currentChannelId}/auto-reply-config`, {
          method: 'PUT',
          body: { auto_reply_enabled: enabled, auto_reply_length: length, auto_reply_language: language, auto_reply_tone: tone, auto_reply_time_range: timeRange, auto_reply_style_sample: sample }
        });
        toast(L('Pengaturan persona & auto-reply berhasil disimpan!', 'Auto-reply & persona settings saved!'), 'success');
        closeModal();
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    let remainingCommentsCount = 0;

    async function executeCycle(isDrainAll = false) {
      const btn = document.getElementById('modalTestRunBtn');
      const btnText = document.getElementById('modalTestRunBtnText');
      const progressBox = document.getElementById('modalCycleProgress');
      const progressText = document.getElementById('modalCycleProgressText');
      const spinner = document.getElementById('modalCycleSpinner');
      const drainConfirm = document.getElementById('modalDrainConfirmBox');

      if (drainConfirm) drainConfirm.style.display = 'none';

      if (btn) btn.disabled = true;
      if (btnText) btnText.textContent = isDrainAll ? L('Menghabiskan...', 'Draining...') : L('Memproses...', 'Processing...');

      if (progressBox && progressText) {
        progressBox.style.display = 'block';
        progressBox.style.borderColor = 'var(--border)';
        if (spinner) spinner.style.display = 'inline-block';
        progressText.textContent = isDrainAll
          ? L('Membalas sisa komentar...', 'Replying remaining...')
          : L('Mengambil komentar...', 'Fetching comments...');
      }

      const stepTimer1 = setTimeout(() => {
        if (progressText && btn?.disabled) {
          progressText.textContent = L('Meracik balasan AI...', 'Crafting AI replies...');
        }
      }, 2500);

      const stepTimer2 = setTimeout(() => {
        if (progressText && btn?.disabled) {
          progressText.textContent = L('Menerbitkan ke YouTube...', 'Posting to YouTube...');
        }
      }, 6000);

      try {
        const res = await api(`/channels/${currentChannelId}/youtube/comments/auto-run`, {
          method: 'POST',
          body: { drainAll: isDrainAll },
          timeout: isDrainAll ? 75000 : 45000
        });
        clearTimeout(stepTimer1);
        clearTimeout(stepTimer2);

        if (spinner) spinner.style.display = 'none';

        if (res.processed !== undefined && res.processed > 0) {
          remainingCommentsCount = res.remainingEligible || 0;
          if (res.quota) renderQuota(res.quota);
          setTimeout(loadComments, 1200);

          if (progressBox && progressText) {
            progressBox.style.borderColor = 'var(--success, #22c55e)';
            if (remainingCommentsCount > 0) {
              progressText.innerHTML = `✅ ${L(`Selesai: ${res.processed} terbalas • Sisa ${remainingCommentsCount}`, `Done: ${res.processed} replied • ${remainingCommentsCount} left`)}`;
            } else {
              progressText.innerHTML = `✅ ${L(`Selesai: Seluruh ${res.processed} komentar terbalas!`, `Done: All ${res.processed} replied!`)}`;
            }
          }

          toast(L(`Selesai: ${res.processed} komentar terbalas`, `Done: ${res.processed} replied`), 'success');

          if (btnText) {
            btnText.textContent = remainingCommentsCount > 0
              ? L(`Habiskan Sisa ${remainingCommentsCount} Komentar`, `Reply All ${remainingCommentsCount} Left`)
              : L('Jalankan 1 Siklus Sekarang', 'Run 1 Cycle Now');
          }
        } else if (res.processed === 0) {
          remainingCommentsCount = 0;
          const infoMsg = L('Tidak ada komentar baru', 'No new comments');
          toast(infoMsg, 'info');
          if (progressBox && progressText) {
            progressBox.style.borderColor = 'var(--border)';
            progressText.textContent = `ℹ️ ${infoMsg}`;
          }
        } else if (res.skipped || res.reason) {
          const skipMsg = res.reason || L('Siklus dilewati', 'Cycle skipped');
          toast(skipMsg, 'info');
          if (progressBox && progressText) {
            progressBox.style.borderColor = 'var(--warning, #eab308)';
            progressText.textContent = `⚠️ ${skipMsg}`;
          }
        } else if (res.error) {
          const errMsg = L(`Gagal: ${res.error}`, `Failed: ${res.error}`);
          toast(errMsg, 'error');
          if (progressBox && progressText) {
            progressBox.style.borderColor = 'var(--danger, #ef4444)';
            progressText.textContent = `❌ ${errMsg}`;
          }
        }
      } catch (err) {
        clearTimeout(stepTimer1);
        clearTimeout(stepTimer2);
        if (spinner) spinner.style.display = 'none';
        const errMsg = err.message || L('Gagal memproses', 'Failed to process');
        toast(errMsg, 'error');
        if (progressBox && progressText) {
          progressBox.style.borderColor = 'var(--danger, #ef4444)';
          progressText.textContent = `❌ ${errMsg}`;
        }
      } finally {
        if (btn) btn.disabled = false;
        if (remainingCommentsCount === 0 && btnText) {
          btnText.textContent = L('Jalankan 1 Siklus Sekarang', 'Run 1 Cycle Now');
        }
      }
    }

    document.getElementById('modalTestRunBtn')?.addEventListener('click', () => {
      if (remainingCommentsCount > 0) {
        const drainBox = document.getElementById('modalDrainConfirmBox');
        const drainText = document.getElementById('modalDrainConfirmText');
        if (drainBox) {
          if (drainText) {
            drainText.textContent = L(`Masih ada sisa ${remainingCommentsCount} komentar penonton. Habiskan semua sekarang?`, `There are ${remainingCommentsCount} comments left. Reply to all now?`);
          }
          drainBox.style.display = drainBox.style.display === 'none' ? 'block' : 'none';
          return;
        }
      }
      executeCycle(false);
    });

    document.getElementById('modalDrainConfirmBtn')?.addEventListener('click', () => {
      executeCycle(true);
    });

    document.getElementById('modalDrainCancelBtn')?.addEventListener('click', () => {
      const drainBox = document.getElementById('modalDrainConfirmBox');
      if (drainBox) drainBox.style.display = 'none';
    });
  }

  async function loadComments() {
    if (!currentChannelId) return;
    refreshBtn.disabled = true;
    const origRefreshHTML = refreshBtn.innerHTML;
    refreshBtn.innerHTML = `<div class="spinner" style="width:14px;height:14px;border-width:2px;"></div>`;

    feed.innerHTML = `
      <div class="empty-state text-sm" style="padding:48px 0;">
        <div class="spinner" style="margin-bottom:12px;"></div>
        <div style="font-weight:600;color:var(--text-main);margin-bottom:4px;">${L('Mengambil komentar dari YouTube...', 'Fetching comments from YouTube...')}</div>
        <div class="text-muted" style="font-size:12px;">${L('Mengambil hingga 100 komentar terbaru...', 'Fetching up to 100 recent comments...')}</div>
      </div>`;

    const order = orderSelect.value || 'time';
    try {
      const res = await api(`/channels/${currentChannelId}/youtube/comments?order=${order}&maxResults=100`);
      allComments = res.items || [];
      commentCurrentPage = 1;
      currentQuota = res.quota || null;
      renderQuota(currentQuota);

      if (res.notice === 'comments_disabled') {
        feed.innerHTML = `
          <div class="empty-state text-sm" style="padding:48px 0;">
            <div style="font-size:32px;margin-bottom:10px;"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg></div>
            <h4 style="font-size:15px;margin-bottom:6px;">${L('Komentar Dinonaktifkan', 'Comments are Turned Off')}</h4>
            <p class="text-muted" style="max-width:440px;line-height:1.5;">${L('Fitur komentar pada channel ini dinonaktifkan atau video disetel untuk anak-anak (Made for Kids).', 'Comments are disabled on this channel, or videos are marked as Made for Kids.')}</p>
          </div>`;
        const badge = document.getElementById('commTotalBadge');
        if (badge) badge.style.display = 'none';
        return;
      }
      renderFiltered();
    } catch (err) {
      if (err.name === 'AbortError' || err.isRouteChanged) return;
      console.error('[loadComments error]', err);
      const isAuth = err.code === 'AUTH_EXPIRED' || (err.message && (err.message.includes('Sesi YouTube') || err.message.includes('expired') || err.message.includes('authorization')));
      const errorMsg = err.errorEn && window.currentLang === 'en' ? err.errorEn : (err.message || L('Terjadi kesalahan saat menghubungi server YouTube.', 'An error occurred while communicating with YouTube.'));
      feed.innerHTML = `
        <div class="empty-state text-sm" style="padding:40px 0;">
          <div style="font-size:28px;margin-bottom:10px;display:flex;justify-content:center;">${isAuth ? '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6"/><path d="m15.5 7.5 3 3L22 7l-3-3"/></svg>' : '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="var(--warning)" stroke-width="2"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>'}</div>
          <div class="text-error" style="font-weight:600;font-size:14px;margin-bottom:6px;">${L('Gagal mengambil komentar', 'Failed to fetch comments')}</div>
          <div class="text-muted" style="font-size:12.5px;max-width:500px;line-height:1.5;margin-bottom:14px;">${escapeHtml(errorMsg)}</div>
          <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
            ${isAuth ? `<a href="settings" data-spa class="btn btn-primary btn-sm">${L('Hubungkan Ulang di Settings', 'Reconnect Channel in Settings')}</a>` : ''}
            <button class="btn btn-sm" id="commRetryBtn">${L('Coba Lagi', 'Retry')}</button>
          </div>
        </div>`;
      document.getElementById('commRetryBtn')?.addEventListener('click', loadComments);
      const badge = document.getElementById('commTotalBadge');
      if (badge) badge.style.display = 'none';
    } finally {
      refreshBtn.disabled = false;
      refreshBtn.innerHTML = origRefreshHTML;
    }
  }

  function renderFiltered() {
    const q = (searchInput.value || '').trim().toLowerCase();
    const pFilter = priorityFilter.value || 'all';
    const trFilter = document.getElementById('commTimeRangeFilter')?.value || 'all';

    const filtered = allComments.filter(item => {
      const top = item.snippet?.topLevelComment?.snippet;
      const author = (top?.authorDisplayName || '').toLowerCase();
      const text = (top?.textDisplay || '').toLowerCase();

      // Search match
      if (q && !(author.includes(q) || text.includes(q))) return false;

      // Priority match
      const pCat = item.priority?.category || 'general';
      if (pFilter === 'question' && pCat !== 'question') return false;
      if (pFilter === 'appreciation' && pCat !== 'appreciation') return false;
      if (pFilter === 'unreplied' && (item.alreadyReplied || pCat === 'replied' || pCat === 'owner')) return false;

      // Time Range match
      if (trFilter !== 'all') {
        const pubStr = top?.publishedAt;
        if (pubStr) {
          const pubTime = new Date(pubStr).getTime();
          const hoursAgo = (Date.now() - pubTime) / (1000 * 60 * 60);
          if (trFilter === '24h' && hoursAgo > 24) return false;
          if (trFilter === '7d' && hoursAgo > 24 * 7) return false;
          if (trFilter === '30d' && hoursAgo > 24 * 30) return false;
        }
      }

      return true;
    });

    const totalBadge = document.getElementById('commTotalBadge');
    if (totalBadge) {
      totalBadge.style.display = 'inline-flex';
      totalBadge.textContent = `${filtered.length} ${L('komentar', 'comments')}`;
    }

    if (!filtered.length) {
      feed.innerHTML = `
        <div class="empty-state text-sm" style="padding:48px 0;">
          <div style="font-size:28px;margin-bottom:10px;"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg></div>
          <h4 style="font-size:15px;margin-bottom:6px;">${L('Tidak ada komentar ditemukan', 'No comments found')}</h4>
          <p class="text-muted" style="max-width:420px;line-height:1.5;">${q || pFilter !== 'all' ? L('Tidak ada komentar yang cocok dengan filter yang dipilih.', 'No comments match the selected filter.') : L('Belum ada komentar pada video channel ini.', 'No comments on this channel videos yet.')}</p>
        </div>`;
      return;
    }

    const totalCount = filtered.length;
    const totalPages = Math.ceil(totalCount / COMMENT_PAGE_SIZE) || 1;
    if (commentCurrentPage > totalPages) commentCurrentPage = 1;
    if (commentCurrentPage < 1) commentCurrentPage = 1;

    const startIdx = (commentCurrentPage - 1) * COMMENT_PAGE_SIZE;
    const endIdx = Math.min(startIdx + COMMENT_PAGE_SIZE, totalCount);
    const pageItems = filtered.slice(startIdx, endIdx);

    const canReply = currentQuota?.canReply !== false && (currentQuota?.limit !== 0);

    const itemsHtml = pageItems.map(item => {
      const top = item.snippet?.topLevelComment?.snippet;
      if (!top) return '';
      const commentId = item.id;
      const videoId = item.snippet?.videoId;
      const authorName = top.authorDisplayName || 'YouTube User';
      const authorThumb = top.authorProfileImageUrl || '';
      const text = top.textDisplay || '';
      const published = top.publishedAt ? formatTime(new Date(top.publishedAt).getTime() / 1000) : '';
      const likeCount = top.likeCount || 0;
      const totalReplyCount = item.snippet?.totalReplyCount || 0;
      const replies = item.replies?.comments || [];
      const priority = item.priority || { score: 30, category: 'general' };

      // Priority Badge pill
      let priorityBadgeHtml = '';
      if (item.isOwner) {
        priorityBadgeHtml = `<span class="pill pill-priority-low" title="${L('Komentar pemilik channel', 'Channel owner comment')}">${L('Owner', 'Owner')}</span>`;
      } else if (item.alreadyReplied) {
        priorityBadgeHtml = `<span class="pill pill-replied" title="${L('Sudah pernah dibalas', 'Already replied')}">${L('Sudah Dibalas', 'Replied')}</span>`;
      } else if (priority.category === 'question') {
        priorityBadgeHtml = `<span class="pill pill-priority-high" title="${L('Pertanyaan penonton (prioritas utama)', 'Audience question (highest priority)')}">${L('Pertanyaan', 'Question')} (${priority.score})</span>`;
      } else if (priority.category === 'appreciation') {
        priorityBadgeHtml = `<span class="pill pill-priority-med" title="${L('Pujian / apresiasi penonton', 'Audience appreciation / feedback')}">${L('Apresiasi', 'Appreciation')} (${priority.score})</span>`;
      }

      return `
        <div class="comment-thread" data-thread-id="${commentId}">
          <div style="flex-shrink:0;">
            ${authorThumb ? `<img src="${escapeHtml(authorThumb)}" alt="${escapeHtml(authorName)}" class="comment-avatar">` : `<div class="comment-avatar-fallback">${escapeHtml(authorName.charAt(0).toUpperCase())}</div>`}
          </div>
          <div style="flex:1;min-width:0;">
            <div class="comment-meta">
              <strong class="comment-author-name">${escapeHtml(authorName)}</strong>
              <span class="comment-time">${published}</span>
              ${priorityBadgeHtml}
              ${videoId ? `<a href="https://youtu.be/${encodeURIComponent(videoId)}" target="_blank" rel="noopener noreferrer" class="comment-video-badge" title="${L('Tonton di YouTube', 'Watch on YouTube')}"><svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg> <span>Video</span></a>` : ''}
            </div>

            <div class="comment-body">
              ${escapeHtml(text).replace(/\\n/g, '<br>')}
            </div>

            <div class="comment-actions">
              <span class="comment-likes" title="${L('Jumlah like', 'Likes')}">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"></path></svg>
                <span>${likeCount}</span>
              </span>

              ${canReply ? `
                <button class="comment-reply-toggle reply-toggle-btn" data-id="${commentId}">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>
                  <span>${L('Balas', 'Reply')}</span>
                </button>
                <button class="ai-draft-btn" data-id="${commentId}" data-name="${escapeHtml(authorName)}" data-video="${escapeHtml(videoId || '')}" data-text="${escapeHtml(text)}" title="${L('Buat draf balasan dengan AI persona', 'Draft reply with AI persona')}">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/></svg>
                  <span>${L('Draf AI', 'AI Draft')}</span>
                </button>
              ` : `
                <button class="comment-reply-toggle" disabled style="opacity:0.5;cursor:not-allowed;" title="${L('Upgrade ke Pro untuk membalas', 'Upgrade to Pro to reply')}">
                  <span>${L('Balas (Pro)', 'Reply (Pro)')}</span>
                </button>
              `}

              ${totalReplyCount > 0 ? `<span style="color:var(--text-muted);font-size:11.5px;font-weight:500;">${totalReplyCount} ${L('balasan', 'replies')}</span>` : ''}
            </div>

            <!-- Inline Reply Form -->
            <div id="replyBox-${commentId}" class="comment-reply-box" style="display:none;">
              <textarea class="textarea reply-textarea" id="replyText-${commentId}" rows="2" placeholder="${L('Tulis balasan publik ke ' + authorName + '...', 'Write a public reply to ' + authorName + '...')}" style="font-size:12.5px;margin-bottom:10px;"></textarea>
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
                <span class="text-muted text-sm" style="font-size:11.5px;">${L('Memakan 1 kuota balasan harian', 'Costs 1 daily reply quota')}</span>
                <div style="display:flex;gap:8px;">
                  <button class="btn btn-sm cancel-reply-btn" data-id="${commentId}">${L('Batal', 'Cancel')}</button>
                  <button class="btn btn-sm btn-primary send-reply-btn" data-id="${commentId}">${L('Kirim Balasan', 'Post Reply')}</button>
                </div>
              </div>
            </div>

            <!-- Nested Replies if any -->
            ${replies.length ? `
              <div class="nested-replies">
                ${replies.map(r => {
                  const rSnippet = r.snippet || {};
                  const rAuthor = rSnippet.authorDisplayName || 'YouTube User';
                  const rThumb = rSnippet.authorProfileImageUrl || '';
                  const rText = rSnippet.textDisplay || '';
                  const rPublished = rSnippet.publishedAt ? formatTime(new Date(rSnippet.publishedAt).getTime() / 1000) : '';
                  return `
                    <div class="nested-reply-item">
                      ${rThumb ? `<img src="${escapeHtml(rThumb)}" alt="${escapeHtml(rAuthor)}" class="nested-reply-avatar">` : `<div style="width:26px;height:26px;border-radius:50%;background:rgba(96,165,250,0.2);color:#93c5fd;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:11px;flex-shrink:0;">${escapeHtml(rAuthor.charAt(0).toUpperCase())}</div>`}
                      <div style="flex:1;min-width:0;">
                        <div style="display:flex;align-items:center;gap:6px;margin-bottom:2px;">
                          <strong style="color:var(--text-main);font-size:12px;">${escapeHtml(rAuthor)}</strong>
                          <span style="color:var(--text-muted);font-size:11px;">${rPublished}</span>
                        </div>
                        <div style="color:var(--text-secondary);line-height:1.45;word-break:break-word;">${escapeHtml(rText).replace(/\\n/g, '<br>')}</div>
                      </div>
                    </div>`;
                }).join('')}
              </div>` : ''}
          </div>
        </div>
      `;
    }).join('');

    let paginationHtml = '';
    if (totalPages > 1) {
      paginationHtml = `
        <div class="comments-pagination-bar">
          <div class="comments-pagination-info">${L(`Menampilkan ${startIdx + 1}–${endIdx} dari ${totalCount} komentar`, `Showing ${startIdx + 1}–${endIdx} of ${totalCount} comments`)}</div>
          <div class="comments-pagination-controls">
            <button class="btn btn-sm ${commentCurrentPage <= 1 ? 'disabled' : ''}" id="commPagePrev" ${commentCurrentPage <= 1 ? 'disabled' : ''}>
              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>
              <span>${L('Sebelumnya', 'Prev')}</span>
            </button>
            <span class="comments-page-indicator">${L(`Halaman ${commentCurrentPage} dari ${totalPages}`, `Page ${commentCurrentPage} of ${totalPages}`)}</span>
            <button class="btn btn-sm ${commentCurrentPage >= totalPages ? 'disabled' : ''}" id="commPageNext" ${commentCurrentPage >= totalPages ? 'disabled' : ''}>
              <span>${L('Berikutnya', 'Next')}</span>
              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>
            </button>
          </div>
        </div>
      `;
    }

    feed.innerHTML = itemsHtml + paginationHtml;

    const prevBtn = document.getElementById('commPagePrev');
    if (prevBtn) {
      prevBtn.onclick = () => {
        if (commentCurrentPage > 1) {
          commentCurrentPage--;
          renderFiltered();
          if (window.scrollToPageTop) window.scrollToPageTop(feed);
        }
      };
    }
    const nextBtn = document.getElementById('commPageNext');
    if (nextBtn) {
      nextBtn.onclick = () => {
        if (commentCurrentPage < totalPages) {
          commentCurrentPage++;
          renderFiltered();
          if (window.scrollToPageTop) window.scrollToPageTop(feed);
        }
      };
    }

    // Wire reply toggle buttons
    feed.querySelectorAll('.reply-toggle-btn').forEach(btn => {
      btn.onclick = () => {
        const id = btn.dataset.id;
        const box = document.getElementById(`replyBox-${id}`);
        if (box) {
          const isHidden = box.style.display === 'none';
          box.style.display = isHidden ? 'block' : 'none';
          if (isHidden) {
            const ta = document.getElementById(`replyText-${id}`);
            if (ta) ta.focus();
          }
        }
      };
    });

    // Wire AI Draft buttons
    feed.querySelectorAll('.ai-draft-btn').forEach(btn => {
      btn.onclick = async () => {
        const id = btn.dataset.id;
        const authorName = btn.dataset.name;
        const commentText = btn.dataset.text;
        const videoId = btn.dataset.video;

        const box = document.getElementById(`replyBox-${id}`);
        const ta = document.getElementById(`replyText-${id}`);
        if (box) box.style.display = 'block';
        if (ta) {
          ta.value = L('Meracik balasan dengan persona kreator...', 'Crafting reply with creator persona...');
          ta.disabled = true;
        }

        btn.disabled = true;
        try {
          const res = await api(`/channels/${currentChannelId}/youtube/comments/ai-draft`, {
            method: 'POST',
            body: { commentText, authorName, videoTitle: videoId ? `Video ${videoId}` : '' }
          });
          if (ta) {
            ta.disabled = false;
            ta.value = res.replyText || '';
            ta.focus();
          }
          toast(L('Draf balasan AI siap! Periksa lalu klik Kirim.', 'AI draft ready! Review and click Post.'), 'success');
        } catch (err) {
          if (ta) {
            ta.disabled = false;
            ta.value = '';
          }
          toast(L('Gagal membuat draf AI: ', 'Failed to generate AI draft: ') + err.message, 'error');
        } finally {
          btn.disabled = false;
        }
      };
    });

    feed.querySelectorAll('.cancel-reply-btn').forEach(btn => {
      btn.onclick = () => {
        const id = btn.dataset.id;
        const box = document.getElementById(`replyBox-${id}`);
        if (box) box.style.display = 'none';
      };
    });

    feed.querySelectorAll('.send-reply-btn').forEach(btn => {
      btn.onclick = async () => {
        const id = btn.dataset.id;
        const ta = document.getElementById(`replyText-${id}`);
        const text = (ta?.value || '').trim();
        if (!text) {
          toast(L('Tulis balasan terlebih dahulu', 'Please type a reply first'), 'warning');
          return;
        }

        btn.disabled = true;
        btn.textContent = L('Mengirim...', 'Posting...');
        try {
          const res = await api(`/channels/${currentChannelId}/youtube/comments/reply`, {
            method: 'POST',
            body: { parentId: id, text }
          });
          if (res && res.success) {
            toast(L('Balasan berhasil dikirim ke YouTube!', 'Reply posted to YouTube successfully!'), 'success');
            const box = document.getElementById(`replyBox-${id}`);
            if (box) box.style.display = 'none';
            if (ta) ta.value = '';
            if (res.quota) {
              currentQuota = res.quota;
              renderQuota(currentQuota);
            }
            setTimeout(loadComments, 800);
          } else {
            throw new Error(res?.error || L('Gagal mengirim balasan', 'Failed to post reply'));
          }
        } catch (e) {
          toast(e.message, 'error');
          btn.disabled = false;
          btn.textContent = L('Kirim Balasan', 'Post Reply');
        }
      };
    });
  }
};
