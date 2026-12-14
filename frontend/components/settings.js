// Settings view — channels, FFmpeg, Gemini, defaults, social media, footer presets
const SET_ICONS = {
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>'
};
window.SettingsView = async function() {
  const view = document.getElementById('view');
  const settings = await api('/settings');
  const user = JSON.parse(localStorage.getItem('flowra_user') || '{}');
  const isAdmin = window.hasAdminAccess ? window.hasAdminAccess(user) : (user.role === 'admin' || user.role === 'super_admin');
  const isSuperAdmin = window.hasSuperAdminAccess ? window.hasSuperAdminAccess(user) : user.role === 'super_admin';
  const en = window.currentLang === 'en';
  const L = (id, enStr) => en ? enStr : id;

  let footerPresets = [];
  try { footerPresets = JSON.parse(settings.footer_presets || '[]'); } catch (_) {}
  const footerEnabled = settings.footer_enabled !== '0';

  // Build preset options
  function buildPresetOpts(activePreset) {
    return footerPresets.map((p, i) =>
      `<option value="${i}" ${activePreset == i ? 'selected' : ''}>${escapeHtml(p.name || 'Preset ' + (i+1))}</option>`
    ).join('');
  }

  view.innerHTML = `
    <div class="page-fade">
    <div class="page-head">
      <div class="page-head-text">
        <h2>${SET_ICONS.gear}<span>${L('Pengaturan', 'Settings')}</span></h2>
        <p>${L('Konfigurasi akun, channel YouTube, dan preferensi upload.', 'Configure your account, YouTube channels, and upload preferences.')}</p>
      </div>
    </div>
    <div class="settings-grid">
      <!-- 1. Portabilitas Konfigurasi -->
      <div class="card">
        <div class="card-header"><div class="card-title">${L('Portabilitas Konfigurasi', 'Configuration Portability')}</div></div>
        <p class="text-sm text-muted" style="margin-bottom:12px">${L('Ekspor atau impor template metadata dan pengaturan pribadi. Channel, API key, task, dan kredensial tidak termasuk.', 'Export or import metadata templates and personal settings. Channels, API keys, tasks, and credentials are excluded.')}</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-sm" data-action="exportConfiguration">${L('Ekspor Konfigurasi', 'Export Configuration')}</button><label class="btn btn-sm" for="importConfiguration">${L('Impor Konfigurasi', 'Import Configuration')}</label><input id="importConfiguration" type="file" accept="application/json,.json" hidden></div>
      </div>

      <!-- 2. Akun & Sesi -->
      <div class="card">
        <div class="card-header"><div class="card-title">${L('Akun & Sesi', 'Account & Session')}</div></div>
        <div class="flex-col" style="gap:14px">
          <div>
            <div class="text-sm" style="display:flex;margin-bottom:6px;">
              <span style="display:inline-block;width:75px;font-weight:600">Username</span>
              <span style="margin-right:8px;font-weight:600">:</span>
              <span class="text-muted" id="settings-username"></span>
            </div>
            <div class="text-sm" style="display:flex;">
              <span style="display:inline-block;width:75px;font-weight:600">${L('Peran', 'Role')}</span>
              <span style="margin-right:8px;font-weight:600">:</span>
              <span id="settings-role"></span>
            </div>
          </div>

          <div style="border-top:1px solid var(--border);padding-top:12px">
            <div class="text-sm" style="font-weight:600;margin-bottom:6px">${L('Ganti Password', 'Change Password')}</div>
            <div class="form-group mb-8">
              <label class="form-label text-sm">${L('Password Lama', 'Old Password')}</label>
              <input type="password" class="input" id="change-old-pass" autocomplete="current-password" data-lpignore="true" placeholder="${L('Password lama', 'Old password')}">
            </div>
            <div class="form-group mb-8">
              <label class="form-label text-sm">${L('Password Baru', 'New Password')}</label>
              <input type="password" class="input" id="change-new-pass" autocomplete="new-password" data-lpignore="true" placeholder="${L('Password baru', 'New password')}">
            </div>
            <button class="btn btn-sm btn-primary" data-action="changePassword">${L('Simpan Password', 'Save Password')}</button>
          </div>

          <div style="border-top:1px solid var(--border);padding-top:12px">
            <button class="btn btn-sm btn-danger" style="width:100%;font-weight:600;" data-action="logoutSession">${L('Keluar Sesi', 'Logout Session')}</button>
          </div>
        </div>
      </div>

      <!-- 3. YouTube Channels -->
      <div class="card">
        <div class="card-header"><div class="card-title">YouTube Channels</div></div>
        <div id="channelList"><div class="empty-state text-sm">${L('Memuat...', 'Loading...')}</div></div>
        <div class="mt-16 flex-col" style="gap:10px">
          <div id="oauthStatus"></div>
          <button class="btn btn-primary" data-action="connectChannel">+ ${L('Hubungkan Channel', 'Connect Channel')}</button>
        </div>
      </div>

      <!-- 4. Default Upload Settings -->
      <div class="card">
        <div class="card-header"><div class="card-title">${L('Pengaturan Upload Default', 'Default Upload Settings')}</div></div>
        <div class="flex-col" style="gap:12px">
          <div class="form-group mb-0">
            <label class="form-label">${L('Privasi Default', 'Default Privacy')}</label>
            <select class="select" id="set-privacy">
              <option value="public" ${settings.default_privacy === 'public' ? 'selected' : ''}>${L('Publik', 'Public')}</option>
              <option value="unlisted" ${settings.default_privacy === 'unlisted' ? 'selected' : ''}>Unlisted</option>
              <option value="private" ${settings.default_privacy === 'private' ? 'selected' : ''}>${L('Pribadi', 'Private')}</option>
            </select>
          </div>
          <div class="form-group mb-0">
            <label class="form-label">${L('Bahasa Default (untuk AI)', 'Default Language (for AI)')}</label>
            <select class="select" id="set-language">
              <option value="id" ${settings.default_language === 'id' ? 'selected' : ''}>Indonesia</option>
              <option value="en" ${settings.default_language === 'en' ? 'selected' : ''}>English</option>
              <option value="ja" ${settings.default_language === 'ja' ? 'selected' : ''}>日本語</option>
              <option value="ko" ${settings.default_language === 'ko' ? 'selected' : ''}>한국어</option>
              <option value="es" ${settings.default_language === 'es' ? 'selected' : ''}>Español</option>
              <option value="pt" ${settings.default_language === 'pt' ? 'selected' : ''}>Português</option>
              <option value="fr" ${settings.default_language === 'fr' ? 'selected' : ''}>Français</option>
              <option value="de" ${settings.default_language === 'de' ? 'selected' : ''}>Deutsch</option>
              <option value="ar" ${settings.default_language === 'ar' ? 'selected' : ''}>العربية</option>
              <option value="hi" ${settings.default_language === 'hi' ? 'selected' : ''}>हिन्दी</option>
            </select>
          </div>
          <div class="form-group mb-0">
            <label class="form-label">${L('Maksimum Percobaan Ulang', 'Max Retries')}</label>
            <input type="number" class="input" id="set-retries" value="${settings.max_retries || '3'}" min="0" max="10">
          </div>
        </div>
      </div>

      <!-- 5. API & Integrasi -->
      <div class="card">
        <div class="card-header"><div class="card-title">${L('API & Integrasi', 'API & Integrations')}</div></div>
        <div style="display:flex;flex-direction:column;gap:12px;justify-content:center;align-items:center;height:100%;text-align:center;padding:8px 0">
          <div class="text-sm text-muted" style="max-width:260px">
            ${L('Gunakan API Key untuk mengintegrasikan Flowra Studio dengan aplikasi eksternal.', 'Use an API key to integrate Flowra Studio with external applications.')}
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;width:100%">
            <a href="${basePath}api/docs/" target="_blank" rel="noopener noreferrer" class="btn btn-primary" style="text-decoration:none;display:inline-flex;align-items:center;justify-content:center;gap:6px;width:100%;font-weight:600;">
              <span class="action-icon action-icon-white" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3V4Z"></path><path d="M8 4v16M11 8h5M11 12h5"></path></svg></span><span>${L('Buka Dokumentasi API', 'Open API Documentation')}</span>
            </a>
            <a href="apikeys" data-spa class="btn" style="text-decoration:none;display:inline-flex;align-items:center;justify-content:center;gap:6px;width:100%;font-weight:600;border:1px solid var(--border)">
              <span class="action-icon action-icon-violet" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="7.5" cy="15.5" r="4.5"></circle><path d="m11 12 9-9M15 8l3 3M17 6l2 2"></path></svg></span><span>${L('Kelola API Keys', 'Manage API Keys')}</span>
            </a>
          </div>
        </div>
      </div>

      <!-- 6. Layanan & Langganan -->
      <div class="card">
        <div class="card-header"><div class="card-title">${L('Layanan & Langganan', 'Service & Subscription')}</div></div>
        <div style="display:flex;flex-direction:column;gap:12px;justify-content:center;align-items:center;height:100%;text-align:center;padding:8px 0">
          <div class="text-sm text-muted" style="max-width:260px">
            ${L('Kelola plan aktif, kuota bulanan, tagihan pembayaran, dan pengguna aplikasi.', 'Manage your active plan, monthly quota, payment invoices, and app users.')}
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;width:100%">
            <a href="billing" data-spa class="btn btn-primary" style="text-decoration:none;display:inline-flex;align-items:center;justify-content:center;gap:6px;width:100%;font-weight:600;">
              <span class="action-icon action-icon-white" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"></rect><path d="M3 10h18M7 15h3"></path></svg></span><span>${L('Kelola Billing & Plan', 'Manage Billing & Plan')}</span>
            </a>
            ${isAdmin ? `
            <a href="users" data-spa class="btn" style="text-decoration:none;display:inline-flex;align-items:center;justify-content:center;gap:6px;width:100%;font-weight:600;border:1px solid var(--border)">
              <span class="action-icon action-icon-blue" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M16 20v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9.5 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM19 8v6M22 11h-6"></path></svg></span><span>${L('Kelola Pengguna', 'Manage Users')}</span>
            </a>` : ''}
          </div>
        </div>
      </div>

      <!-- Log Sistem & Audit (Akses Cepat) -->
      <div class="card">
        <div class="card-header"><div class="card-title">${L('Log Sistem & Audit', 'System & Audit Logs')}</div></div>
        <div style="display:flex;flex-direction:column;gap:12px;justify-content:center;align-items:center;height:100%;text-align:center;padding:8px 0">
          <div class="text-sm text-muted" style="max-width:260px">
            ${L('Lihat riwayat aktivitas, render, proses background, status upload, dan audit trail aplikasi.', 'View activity history, renders, background processes, upload status, and audit trail.')}
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;width:100%">
            <a href="logs" data-spa class="btn btn-primary" style="text-decoration:none;display:inline-flex;align-items:center;justify-content:center;gap:6px;width:100%;font-weight:600;">
              <span class="action-icon action-icon-white" aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line><polyline points="10 9 9 9 8 9"></polyline></svg></span><span>${L('Buka Log Sistem', 'Open System Logs')}</span>
            </a>
          </div>
        </div>
      </div>

      ${isAdmin ? `
      <!-- 7. Keamanan & Akses -->
      <div class="card">
        <div class="card-header"><div class="card-title">${L('Keamanan & Akses', 'Security & Access')}</div></div>
        <div class="flex-col" style="gap:14px">
          ${isSuperAdmin ? `
          <div class="flex-between" style="align-items:center">
            <div>
              <div class="text-sm" style="font-weight:600">${L('Buka Pendaftaran Akun Baru', 'Open New Account Registration')}</div>
              <div class="text-sm text-muted mt-4">${L('Jika dimatikan, tidak ada pengguna baru yang dapat mendaftar.', 'If disabled, no new users can register.')}</div>
            </div>
            <label class="toggle-switch" title="${L('Toggle pendaftaran akun baru', 'Toggle new account registration')}">
              <input type="checkbox" id="set-registration-enabled" ${settings.registration_enabled === '1' ? 'checked' : ''}>
              <span class="toggle-track"><span class="toggle-thumb"></span></span>
            </label>
          </div>
          ` : ''}
          <div class="setting-row-responsive" style="${isSuperAdmin ? 'padding-top:12px;border-top:1px solid var(--border)' : ''}">
            <div style="flex:1;min-width:200px;">
              <div class="text-sm" style="font-weight:600">${L('Limit Balas Komentar Harian Admin', 'Admin Daily Comment Limit')}</div>
              <div class="text-sm text-muted mt-4">${L('Batas jumlah komentar per hari yang dapat dibalas oleh akun Admin (Default: 100). Melindungi kuota harian YouTube API (10.000 queries/hari).', 'Max comment replies allowed for Admin accounts per day (Default: 100). Protects daily YouTube API quota (10,000 queries/day).')}</div>
            </div>
            <div style="width:110px;flex-shrink:0;">
              <input type="number" class="input" id="set-admin-comment-limit" value="${settings.admin_comment_daily_limit || '100'}" min="1" max="1000" placeholder="100">
            </div>
          </div>
          <div class="setting-row-responsive" style="padding-top:12px;border-top:1px solid var(--border)">
            <div style="flex:1;min-width:200px;">
              <div class="text-sm" style="font-weight:600">${L('Masa Simpan File Aset Library (Hari)', 'Asset Storage Retention (Days)')}</div>
              <div class="text-sm text-muted mt-4">${L('Batas jumlah hari file aset/library disimpan sebelum dihapus otomatis (Default: 30 hari). Masukkan 0 untuk menonaktifkan pembersihan otomatis.', 'Number of days asset/library files are retained before automatic deletion (Default: 30 days). Set to 0 to disable auto-cleanup.')}</div>
            </div>
            <div style="width:110px;flex-shrink:0;">
              <input type="number" class="input" id="set-asset-retention-days" value="${settings.asset_retention_days !== undefined ? settings.asset_retention_days : '30'}" min="0" max="365" placeholder="30">
            </div>
          </div>
        </div>
      </div>
      ` : ''}

      <!-- 8. Social Media & Footer -->
      <div class="card" style="grid-column:1/-1">
        <div class="card-header">
          <div class="card-title">${L('Media Sosial & Footer Deskripsi', 'Social Media & Description Footer')}</div>
          <label class="toggle-switch" title="${L('Aktifkan/nonaktifkan footer di deskripsi', 'Enable/disable footer in description')}">
            <input type="checkbox" id="set-footer-enabled" ${footerEnabled ? 'checked' : ''}>
            <span class="toggle-track"><span class="toggle-thumb"></span></span>
          </label>
        </div>
        <div id="footerSettingsBody" ${!footerEnabled ? 'style="display:none"' : ''}>
          <div class="text-sm text-muted mb-16">${L('Footer disisipkan secara otomatis di bawah deskripsi setiap video.', "Footer is inserted automatically below each video's description.")}</div>

          <div class="preset-manager">
            <div class="preset-manager-head">
              <div class="text-sm" style="font-weight:600">${L('Preset Footer Deskripsi', 'Description Footer Presets')} <span class="help-tip" data-tip="fp" tabindex="0">?<span class="tip-popover">${L('Template teks penutup otomatis untuk deskripsi video YouTube (seperti tautan media sosial, disclaimer hak cipta, atau promosi).', 'Automatic closing template for YouTube video descriptions (e.g. social media links, copyright disclaimer, promo).')}</span></span></div>
              <button class="btn btn-sm btn-primary" data-action="addFooterPreset">+ ${L('Tambah Preset', 'Add Preset')}</button>
            </div>
            <div class="preset-manager-row">
              <select class="select" id="set-preset-select">
                <option value="" disabled selected>— ${L('Pilih Preset', 'Select Preset')} —</option>
                ${buildPresetOpts(settings.footer_active_preset)}
              </select>
              <button class="btn btn-sm btn-primary" data-action="loadFooterPreset" title="${L('Muat data preset ke form di bawah', 'Load preset data into the form below')}">${L('Muat', 'Load')}</button>
              <button class="btn btn-sm" data-action="editSelectedPreset" title="${L('Edit preset terpilih', 'Edit selected preset')}">Edit</button>
              <button class="btn btn-sm" data-action="saveFooterPreset" title="${L('Simpan form saat ini sebagai preset baru', 'Save current form as a new preset')}">${L('Simpan Baru', 'Save New')}</button>
              <button class="btn btn-sm btn-danger btn-icon" data-action="deleteFooterPreset" title="${L('Hapus preset terpilih', 'Delete selected preset')}">×</button>
            </div>
          </div>

          <div class="grid-2" style="gap:16px">
            <div class="form-group">
              <label class="form-label">Instagram</label>
              <input type="text" class="input" id="set-ig" value="${escapeHtml(settings.social_instagram || '')}" placeholder="https://instagram.com/username">
            </div>
            <div class="form-group">
              <label class="form-label">TikTok</label>
              <input type="text" class="input" id="set-tiktok" value="${escapeHtml(settings.social_tiktok || '')}" placeholder="https://tiktok.com/@username">
            </div>
            <div class="form-group">
              <label class="form-label">Facebook</label>
              <input type="text" class="input" id="set-fb" value="${escapeHtml(settings.social_facebook || '')}" placeholder="https://facebook.com/username">
            </div>
            <div class="form-group">
              <label class="form-label">${L('Kontak Disclaimer', 'Disclaimer Contact')}
                <span class="text-muted text-sm">${L('(email/username/nomor WA untuk copyright claim)', '(email/username/WhatsApp for copyright claim)')}</span>
              </label>
              <input type="text" class="input" id="set-contact" value="${escapeHtml(settings.contact_info || '')}" placeholder="e.g. email@domain.com or @username">
            </div>
          </div>

          <div class="form-group mt-8">
            <label class="form-label">${L('Preview Footer (bahasa mengikuti Default Language)', 'Footer Preview (language follows Default Language)')}</label>
            <pre id="footerPreview" style="background:var(--bg-card);border:1px solid var(--border);border-radius:var(--radius);padding:12px;font-size:12px;white-space:pre-wrap;color:var(--text-secondary);overflow-x:auto">${L('Memuat preview...', 'Loading preview...')}</pre>
            <button class="btn btn-sm mt-8" data-action="refreshFooterPreview">${L('Refresh Preview', 'Refresh Preview')}</button>
          </div>
        </div>
      </div>




    </div>

    <div class="flex mt-24" style="justify-content:flex-end">
      <button class="btn btn-primary" data-action="saveSettings">${L('Simpan Pengaturan', 'Save Settings')}</button>
    </div>
    </div>
  `;

  document.getElementById('set-footer-enabled').addEventListener('change', (e) => {
    document.getElementById('footerSettingsBody').style.display = e.target.checked ? '' : 'none';
  });


  const regToggle = document.getElementById('set-registration-enabled');
  if (regToggle) {
    regToggle.addEventListener('change', async (e) => {
      const val = e.target.checked ? '1' : '0';
      try {
        await api('/settings/registration_enabled', { method: 'PUT', body: { value: val } });
        toast(e.target.checked ? window.L('Pendaftaran akun dibuka', 'Account registration opened') : window.L('Pendaftaran akun ditutup', 'Account registration closed'), 'success');
      } catch (err) {
        toast(window.L('Gagal menyimpan pengaturan: ', 'Failed to save settings: ') + err.message, 'error');
        e.target.checked = !e.target.checked;
      }
    });
  }

  const adminLimitInput = document.getElementById('set-admin-comment-limit');
  if (adminLimitInput) {
    adminLimitInput.addEventListener('change', async (e) => {
      const val = e.target.value.trim() || '100';
      try {
        await api('/settings/admin_comment_daily_limit', { method: 'PUT', body: { value: val } });
        toast(window.L('Limit komentar harian admin berhasil disimpan!', 'Admin daily comment limit saved!'), 'success');
      } catch (err) {
        toast(window.L('Gagal menyimpan limit: ', 'Failed to save limit: ') + err.message, 'error');
      }
    });
  }

  const assetRetentionInput = document.getElementById('set-asset-retention-days');
  if (assetRetentionInput) {
    assetRetentionInput.addEventListener('change', async (e) => {
      const val = e.target.value.trim() || '30';
      try {
        await api('/settings/asset_retention_days', { method: 'PUT', body: { value: val } });
        toast(window.L('Masa simpan aset library berhasil disimpan!', 'Asset library retention days saved!'), 'success');
      } catch (err) {
        toast(window.L('Gagal menyimpan masa simpan aset: ', 'Failed to save asset retention days: ') + err.message, 'error');
      }
    });
  }

  // Load footer preview dari backend
  async function loadFooterPreview() {
    const el = document.getElementById('footerPreview');
    if (!el) return;
    try {
      const lang = document.getElementById('set-language')?.value || settings.default_language || 'id';
      // Jika field kosong, pakai teks placeholder sebagai contoh preview
      const valOrPlaceholder = (id) => {
        const el = document.getElementById(id);
        if (!el) return '';
        return (el.value || '').trim() || (el.getAttribute('placeholder') || '');
      };
      const ig = valOrPlaceholder('set-ig');
      const tiktok = valOrPlaceholder('set-tiktok');
      const fb = valOrPlaceholder('set-fb');
      const contact = valOrPlaceholder('set-contact');
      const res = await api('/settings/footer-preview', {
        method: 'POST',
        body: { ig, tiktok, fb, contact, lang }
      });
      el.textContent = res.preview || window.L('(kosong)', '(empty)');
    } catch (_) {
      el.textContent = window.L('(gagal memuat preview)', '(failed to load preview)');
    }
  }

  registerAction('exportConfiguration', async () => {
    try {
      const config = await api('/settings/configuration');
      const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' });
      const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = 'flowra-configuration.json'; link.click(); URL.revokeObjectURL(link.href);
    } catch (error) { toast(error.message, 'error'); }
  });
  document.getElementById('importConfiguration').addEventListener('change', async event => {
    const file = event.target.files[0]; if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!(await confirmDialog(L('Impor akan memperbarui template dan pengaturan yang namanya sama. Lanjutkan?', 'Import updates matching templates and settings. Continue?'), { title: L('Impor Konfigurasi', 'Import Configuration'), confirmText: L('Impor', 'Import') }))) return;
      await api('/settings/configuration', { method: 'POST', body: data });
      toast(L('Konfigurasi berhasil diimpor.', 'Configuration imported.'), 'success');
      window.SettingsView();
    } catch (error) { toast(error.message || L('File konfigurasi tidak valid.', 'Invalid configuration file.'), 'error'); }
  });

  registerAction('refreshFooterPreview', loadFooterPreview);
  loadFooterPreview();

  // Refresh isi dropdown preset, pertahankan/atur item terpilih
  function refreshPresetSelect(selectedIdx = '') {
    const sel = document.getElementById('set-preset-select');
    if (!sel) return;
    sel.innerHTML = '<option value="" disabled ' + (selectedIdx === '' ? 'selected' : '') + '>— ' + window.L('Pilih Preset', 'Select Preset') + ' —</option>' + buildPresetOpts(selectedIdx);
  }

  registerAction('loadFooterPreset', () => {
    const idx = document.getElementById('set-preset-select').value;
    if (idx === '' || !footerPresets[idx]) return toast(window.L('Pilih preset dulu', 'Select a preset first'), 'warning');
    const p = footerPresets[idx];
    if (document.getElementById('set-ig')) document.getElementById('set-ig').value = p.ig || '';
    if (document.getElementById('set-tiktok')) document.getElementById('set-tiktok').value = p.tiktok || '';
    if (document.getElementById('set-fb')) document.getElementById('set-fb').value = p.fb || '';
    if (document.getElementById('set-contact')) document.getElementById('set-contact').value = p.contact || '';
    toast(window.L(`Preset "${p.name}" dimuat`, `Preset "${p.name}" loaded`), 'success');
    loadFooterPreview();
  });

  registerAction('saveFooterPreset', async () => {
    const name = await promptDialog(window.L('Nama preset:', 'Preset name:'), { defaultValue: 'Preset ' + (footerPresets.length + 1), title: window.L('Simpan Preset', 'Save Preset') });
    if (!name) return;
    const newPreset = {
      name,
      ig: document.getElementById('set-ig')?.value || '',
      tiktok: document.getElementById('set-tiktok')?.value || '',
      fb: document.getElementById('set-fb')?.value || '',
      contact: document.getElementById('set-contact')?.value || ''
    };
    footerPresets.push(newPreset);
    await api('/settings/footer_presets', { method: 'PUT', body: { value: JSON.stringify(footerPresets) } });
    toast(window.L('Preset disimpan', 'Preset saved'), 'success');
    refreshPresetSelect(footerPresets.length - 1);
  });

  registerAction('deleteFooterPreset', async () => {
    const idx = document.getElementById('set-preset-select').value;
    if (idx === '') return toast(window.L('Pilih preset dulu', 'Select a preset first'), 'warning');
    if (!(await confirmDialog(window.L(`Hapus preset "${footerPresets[idx]?.name}"?`, `Delete preset "${footerPresets[idx]?.name}"?`), { title: window.L('Hapus Preset', 'Delete Preset'), confirmText: window.L('Hapus', 'Delete'), danger: true }))) return;
    footerPresets.splice(idx, 1);
    await api('/settings/footer_presets', { method: 'PUT', body: { value: JSON.stringify(footerPresets) } });
    toast(window.L('Preset dihapus', 'Preset deleted'), 'success');
    refreshPresetSelect('');
  });

  registerAction('editSelectedPreset', () => {
    const idx = document.getElementById('set-preset-select').value;
    if (idx === '' || !footerPresets[idx]) return toast(window.L('Pilih preset dulu', 'Select a preset first'), 'warning');
    openPresetPopup(parseInt(idx, 10));
  });

  // Helper: open add/edit preset popup modal
  function openPresetPopup(editIdx = null) {
    const isEdit = editIdx !== null && footerPresets[editIdx];
    const existing = isEdit ? footerPresets[editIdx] : {};
    const popupHtml = `
      <div class="flex-col" style="gap:10px">
        <div class="form-group">
          <label class="form-label">${window.L('Nama Preset', 'Preset Name')}</label>
          <input class="input" id="pp-name" value="${escapeHtml(existing.name || '')}" placeholder="${window.L('mis. TikTok, YouTube, Promo', 'e.g. TikTok, YouTube, Promo')}">
        </div>
        <div class="form-group">
          <label class="form-label">Instagram</label>
          <input class="input" id="pp-ig" value="${escapeHtml(existing.ig || '')}" placeholder="https://instagram.com/username">
        </div>
        <div class="form-group">
          <label class="form-label">TikTok</label>
          <input class="input" id="pp-tiktok" value="${escapeHtml(existing.tiktok || '')}" placeholder="https://tiktok.com/@username">
        </div>
        <div class="form-group">
          <label class="form-label">Facebook</label>
          <input class="input" id="pp-fb" value="${escapeHtml(existing.fb || '')}" placeholder="https://facebook.com/username">
        </div>
        <div class="form-group">
          <label class="form-label">${window.L('Kontak Disclaimer', 'Disclaimer Contact')}</label>
          <input class="input" id="pp-contact" value="${escapeHtml(existing.contact || '')}" placeholder="${window.L('email@domain.com atau @username', 'email@domain.com or @username')}">
        </div>
        <div class="modal-footer" style="padding:0;border:none;margin-top:4px">
          <button class="btn" data-action="closeModal">${window.L('Batal', 'Cancel')}</button>
          <button class="btn btn-primary" id="pp-save">${window.L('Simpan', 'Save')}</button>
        </div>
      </div>
    `;
    const pm = showModal(isEdit ? `Edit Preset: ${escapeHtml(existing.name || '')}` : window.L('+ Tambah Preset', '+ Add Preset'), popupHtml);
    pm.querySelector('#pp-save').addEventListener('click', async () => {
      const name = pm.querySelector('#pp-name').value.trim();
      if (!name) return toast(window.L('Nama preset wajib diisi', 'Preset name is required'), 'error');
      const preset = {
        name,
        ig: pm.querySelector('#pp-ig').value.trim(),
        tiktok: pm.querySelector('#pp-tiktok').value.trim(),
        fb: pm.querySelector('#pp-fb').value.trim(),
        contact: pm.querySelector('#pp-contact').value.trim()
      };
      if (isEdit) {
        footerPresets[editIdx] = preset;
      } else {
        footerPresets.push(preset);
      }
      await api('/settings/footer_presets', { method: 'PUT', body: { value: JSON.stringify(footerPresets) } });
      toast(isEdit ? window.L('Preset diperbarui', 'Preset updated') : window.L('Preset ditambahkan', 'Preset added'), 'success');
      refreshPresetSelect(isEdit ? editIdx : footerPresets.length - 1);
      closeModal();
    });
  }

  registerAction('addFooterPreset', () => openPresetPopup(null));

  async function loadChannels() {
    try {
      const channels = await api('/channels');
      const list = document.getElementById('channelList');
      if (list) {
        if (channels.length === 0) {
          list.innerHTML = `<div class="empty-state text-sm">${window.L('Belum ada channel terhubung', 'No channels connected yet')}</div>`;
        } else {
          list.innerHTML = `<div class="task-list settings-channel-list">${channels.map(c => `
            <div class="task-item" style="align-items:center">
              ${c.thumbnail ? `<img src="${c.thumbnail}" style="width:32px;height:32px;border-radius:50%;flex-shrink:0">` : '<span class="task-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><rect width="20" height="15" x="2" y="7" rx="2" ry="2"/><polyline points="17 2 12 7 7 2"/></svg></span>'}
              <div class="task-info"><div class="task-name">${escapeHtml(c.title)}</div></div>
              <button class="btn btn-sm btn-danger btn-icon" data-action="deleteChannel" data-id="${c.id}" title="${window.L ? window.L('Hapus', 'Delete') : 'Delete'}">×</button>
            </div>
          `).join('')}</div>`;
        }
      }
    } catch (e) {
      const list = document.getElementById('channelList');
      if (list) list.innerHTML = `<div class="empty-state text-sm text-error">${window.L('Gagal memuat channel', 'Failed to load channels')}</div>`;
    }
  }

  let oauthPopup = null;
  let channelPollCount = 0;
  let channelPollTimer = null;
  function startChannelPoll() {
    if (channelPollTimer) clearInterval(channelPollTimer);
    channelPollCount = 0;
    channelPollTimer = setInterval(async () => {
      channelPollCount++;
      await loadChannels();
      if (channelPollCount >= 30) clearInterval(channelPollTimer);
    }, 2000);
  }

  window.addEventListener('message', (ev) => {
    if (ev.data?.type === 'FLOWRA_CHANNEL_CONNECTED') {
      if (channelPollTimer) clearInterval(channelPollTimer);
      if (oauthPopup && !oauthPopup.closed) {
        try { oauthPopup.close(); } catch (_) {}
      }
      loadChannels();
      toast(window.L('Channel YouTube berhasil terhubung!', 'YouTube channel connected successfully!'), 'success');
    }
  });

  try {
    const status = await api('/channels/oauth/status');
    const el = document.getElementById('oauthStatus');
    if (el) {
      if (isAdmin) {
        if (status.hasClientSecret) {
          el.innerHTML = `<div class="text-sm text-success">${window.L('client_secret.json terdeteksi', 'client_secret.json detected')}</div>`;
        } else {
          el.innerHTML = `<div class="text-sm" style="color:var(--warning)">${window.L('Upload client_secret.json dari Google Cloud Console', 'Upload client_secret.json from Google Cloud Console')}</div><button class="btn btn-sm" data-action="uploadSecret" style="margin-top:8px">Upload client_secret.json</button>`;
        }
      } else {
        if (status.configured || status.hasClientSecret) {
          el.innerHTML = `<div class="text-sm text-success">${window.L('OAuth siap', 'OAuth ready')}</div>`;
        }
      }
    }
  } catch (e) {}

  registerAction('connectChannel', async () => {
    try {
      const { authUrl } = await api('/channels/oauth/start');
      const isMobile = window.innerWidth <= 768 || /Android|iPhone|iPad|iPod|webOS|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
      if (isMobile) {
        window.location.href = authUrl;
        return;
      }
      const w = 520, h = 640;
      const left = Math.max(0, Math.round((screen.width - w) / 2));
      const top = Math.max(0, Math.round((screen.height - h) / 2));
      oauthPopup = window.open(authUrl, 'flowra_youtube_oauth', `width=${w},height=${h},top=${top},left=${left},status=no,menubar=no,toolbar=no`);
      toast(window.L('Selesaikan otorisasi di jendela popup...', 'Complete authorization in the popup window...'), 'info');
      startChannelPoll();
    } catch (e) { toast(e.message, 'error'); }
  });

  registerAction('deleteChannel', async (id) => {
    if (!(await confirmDialog(window.L('Putuskan koneksi channel ini?', 'Disconnect this channel?'), { title: window.L('Hapus Channel', 'Delete Channel'), confirmText: window.L('Hapus', 'Delete'), danger: true }))) return;
    await api(`/channels/${id}`, { method: 'DELETE' });
    toast(window.L('Channel dihapus', 'Channel deleted'), 'success');
    loadChannels();
  });

  registerAction('uploadSecret', () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = async () => {
      const fd = new FormData();
      fd.append('file', input.files[0]);
      try {
        await apiUpload('/channels/oauth/secret', fd);
        toast(window.L('client_secret.json di-upload', 'client_secret.json uploaded'), 'success');
        location.reload();
      } catch (e) { toast(e.message, 'error'); }
    };
    input.click();
  });




  registerAction('saveSettings', async () => {
    const body = {
      default_privacy: document.getElementById('set-privacy').value,
      default_language: document.getElementById('set-language').value,
      max_retries: document.getElementById('set-retries').value,
      footer_enabled: document.getElementById('set-footer-enabled').checked ? '1' : '0',
      social_instagram: document.getElementById('set-ig')?.value || '',
      social_tiktok: document.getElementById('set-tiktok')?.value || '',
      social_facebook: document.getElementById('set-fb')?.value || '',
      contact_info: document.getElementById('set-contact')?.value || ''
    };

    if (isAdmin) {
      if (document.getElementById('set-admin-comment-limit')) {
        body.admin_comment_daily_limit = document.getElementById('set-admin-comment-limit').value;
      }
      if (document.getElementById('set-asset-retention-days')) {
        body.asset_retention_days = document.getElementById('set-asset-retention-days').value;
      }
    }

    try {
      await api('/settings', { method: 'PUT', body });
      toast(window.L('Pengaturan berhasil disimpan!', 'Settings saved successfully!'), 'success');
      loadFooterPreview();
    } catch (e) { toast(e.message, 'error'); }
  });

  const uEl = document.getElementById('settings-username');
  const rEl = document.getElementById('settings-role');
  if (uEl) uEl.textContent = user.username || '-';
  if (rEl) {
    rEl.innerHTML = isSuperAdmin
      ? `<span style="background:rgba(168,85,247,0.12);color:#c084fc;padding:2px 6px;border-radius:4px;font-size:11px;font-weight:600">Super Admin</span>`
      : isAdmin
        ? `<span style="background:rgba(239,68,68,0.1);color:#f87171;padding:2px 6px;border-radius:4px;font-size:11px;font-weight:600">Admin</span>`
        : `<span style="background:rgba(59,130,246,0.1);color:#60a5fa;padding:2px 6px;border-radius:4px;font-size:11px;font-weight:600">User</span>`;
    
  }

  registerAction('changePassword', async () => {
    const oldPassword = document.getElementById('change-old-pass').value.trim();
    const newPassword = document.getElementById('change-new-pass').value.trim();
    if (!oldPassword || !newPassword) {
      toast(window.L('Password lama dan baru wajib diisi', 'Old and new password are required'), 'error');
      return;
    }
    if (newPassword.length < 8) {
      toast(window.L('Password baru minimal 8 karakter', 'New password must be at least 8 characters'), 'error');
      return;
    }
    try {
      await api('/auth/me/password', { method: 'PUT', body: { oldPassword, newPassword } });
      toast(window.L('Password berhasil diganti!', 'Password changed successfully!'), 'success');
      document.getElementById('change-old-pass').value = '';
      document.getElementById('change-new-pass').value = '';
    } catch (e) {
      toast(e.message, 'error');
    }
  });

  registerAction('logoutSession', async () => {
    try {
      await api('/auth/logout', { method: 'POST' });
    } catch (err) {}
    localStorage.removeItem('flowra_session_token');
    localStorage.removeItem('flowra_user');
    window.location.href = basePath + 'login';
  });

  loadChannels();
  if (window.applyTranslations) window.applyTranslations();
};
