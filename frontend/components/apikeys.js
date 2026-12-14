// API Keys page — standalone halaman manajemen API keys
window.ApiKeysView = async function() {
  const view = document.getElementById('view');
  document.getElementById('pageTitle').textContent = 'API Keys';
  const user = JSON.parse(localStorage.getItem('flowra_user') || '{}');
  const userPlan = user.plan || 'free';
  const isAdmin = window.hasAdminAccess ? window.hasAdminAccess(user) : (user.role === 'admin' || user.role === 'super_admin');
  const en = () => window.currentLang === 'en';
  const Lx = (id, enStr) => en() ? enStr : id;

  const keySvg = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle"><path d="m21 2-2 2m-1.5 1.5L16 7l-1.5-1.5-1.4 1.4L14.5 8.3 12 10.8a6.5 6.5 0 1 0 2.4 2.4l7.6-7.6Z"/><circle cx="7.5" cy="16.5" r="1.5"/></svg>`;
  const lockSvg = `<svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`;
  const copySvg = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>`;
  const trashSvg = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>`;

  if (!isAdmin && !['pro', 'agency'].includes(userPlan)) {
    view.innerHTML = `
      <div class="card" style="text-align:center;padding:48px 24px;max-width:500px;margin:0 auto;box-sizing:border-box">
        <div style="margin-bottom:16px;color:var(--accent);display:flex;justify-content:center">${lockSvg}</div>
        <h2 style="font-size:18px;font-weight:700;margin-bottom:10px;">${window.L('Fitur Terkunci', 'Feature Locked')}</h2>
        <p class="text-muted text-sm" style="margin-bottom:24px;line-height:1.7;">
          ${window.L('Fitur', 'The')} <strong>API Keys</strong> ${window.L('tersedia di paket', 'feature is available in the')} <strong>Pro</strong> ${window.L('dan', 'and')} <strong>Agency</strong>${window.L('.', ' plans.')}<br>
          ${window.L('Integrasikan Flowra Studio dengan aplikasi eksternal, n8n, atau script otomatisasi kamu.', 'Integrate Flowra Studio with external apps, n8n, or your automation scripts.')}
        </p>
        <a href="billing" data-spa class="btn btn-primary" style="text-decoration:none;display:inline-flex;align-items:center;gap:8px;font-weight:700;">
          ${window.L('Lihat Paket & Upgrade', 'View Plans & Upgrade')}
        </a>
      </div>
    `;
    return;
  }

  view.innerHTML = `<div style="display:flex;align-items:center;justify-content:center;padding:60px"><div class="spinner"></div></div>`;

  const apiKeys = await api('/apikeys').catch(() => []);
  const scopeOptions = [
    'tasks:read', 'tasks:write', 'assets:read', 'assets:write', 'lyrics:read', 'lyrics:write',
    'shorts:create', 'metadata:read', 'metadata:write', 'billing:read', 'stats:read', 'youtube:read', 'webhooks:manage'
  ];

  function renderRow(k, revealedKey = null) {
    const maskedText = k.key_prefix ? `${escapeHtml(k.key_prefix)}${'•'.repeat(48)}` : `sk_live_${'•'.repeat(56)}`;
    const keyDisplay = revealedKey
      ? `<div style="background:var(--bg-input);border:1px solid rgba(59,130,246,0.35);border-radius:var(--radius-sm);padding:8px 12px;margin-top:8px;width:100%;box-sizing:border-box;display:flex;align-items:center;justify-content:space-between;gap:8px">
          <code class="api-key-scrollable input-mono" style="font-family:var(--font-mono);font-size:12px;color:var(--accent);letter-spacing:0.3px;flex:1;min-width:0;user-select:all">${escapeHtml(revealedKey)}</code>
          <button class="btn btn-sm btn-primary" data-action="copyKey" data-id="${escapeHtml(revealedKey)}" style="flex-shrink:0;display:inline-flex;align-items:center;gap:6px;padding:4px 10px;font-size:11.5px">
            ${copySvg} <span>Copy</span>
          </button>
        </div>
        <div class="text-sm text-warning" style="margin-top:6px;font-size:11.5px;line-height:1.4">${window.L('Simpan sekarang — key ini hanya ditampilkan sekali dan tidak dapat dilihat lagi!', 'Save now — this key is only shown once and cannot be viewed again!')}</div>`
      : `<div style="background:var(--bg-input);border:1px solid rgba(255,255,255,0.06);border-radius:var(--radius-sm);padding:8px 12px;margin-top:8px;width:100%;box-sizing:border-box">
          <code class="api-key-singleline" style="font-family:var(--font-mono);font-size:12px;color:var(--text-muted);letter-spacing:0.5px;display:block;width:100%;overflow:hidden;text-overflow:clip;white-space:nowrap">${maskedText}</code>
        </div>`;
    return `
      <div class="task-item" style="align-items:flex-start;flex-direction:column;gap:8px;max-width:100%;overflow:hidden;box-sizing:border-box;min-width:0" data-keyid="${k.id}">
        <div style="display:flex;width:100%;align-items:center;gap:10px;min-width:0">
          <div class="task-info" style="flex:1;min-width:0">
            <div class="task-name" style="font-size:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(k.name)}</div>
            <div class="task-meta" style="margin-top:6px;flex-wrap:wrap;gap:6px">
              ${k.last_used ? `<span>${Lx('Terakhir dipakai:', 'Last used:')} ${formatDate(k.last_used)}</span>` : `<span style="color:var(--text-muted)">${Lx('Belum pernah dipakai', 'Never used')}</span>`}
              <span>${Lx('Scope:', 'Scopes:')} ${escapeHtml(k.scopes || 'all')}</span>
              <span>${Lx('Dibuat:', 'Created:')} ${formatDate(k.created_at)}</span>
              ${k.is_active ? `<span style="color:var(--success)">● ${Lx('Aktif', 'Active')}</span>` : `<span style="color:var(--error)">${Lx('Nonaktif', 'Inactive')}</span>`}
            </div>
          </div>
          <button class="btn btn-sm btn-danger" data-action="revokeKey" data-id="${k.id}" style="flex-shrink:0;display:inline-flex;align-items:center;gap:6px">
            ${trashSvg} <span>Revoke</span>
          </button>
        </div>
        <div style="width:100%;max-width:100%;min-width:0;overflow:hidden;box-sizing:border-box">
          ${keyDisplay}
        </div>
      </div>
    `;
  }

  view.innerHTML = `
    <div style="max-width:100%;overflow-x:hidden;box-sizing:border-box">
      <div class="card mb-16" style="max-width:100%;overflow:hidden;box-sizing:border-box">
        <div class="card-header" style="flex-wrap:wrap;gap:12px">
          <div>
            <div class="card-title" style="display:flex;align-items:center;gap:8px">
              <span style="color:var(--accent)">${keySvg}</span>
              <span>API Keys</span>
            </div>
            <div class="text-sm text-muted mt-4">${Lx('Gunakan API key untuk integrasi eksternal dengan aplikasi lain', 'Use API keys for external integrations with other apps')}</div>
          </div>
          <button class="btn btn-primary" data-action="createKey">+ Generate Key</button>
        </div>

        <!-- Cara pakai -->
        <div style="background:var(--bg-input);border-radius:var(--radius-sm);padding:12px 14px;margin-bottom:16px;max-width:100%;overflow:hidden;box-sizing:border-box">
          <div class="text-sm text-secondary mb-8"><b>${Lx('Cara pakai:', 'Usage:')}</b> ${Lx('Kirim header berikut di setiap request API:', 'Send the following header on every API request:')}</div>
          <div style="background:rgba(0,0,0,0.25);border:1px solid rgba(59,130,246,0.25);border-radius:var(--radius-sm);padding:8px 12px;overflow:hidden;width:100%;box-sizing:border-box">
            <code class="api-key-singleline" style="font-family:var(--font-mono);font-size:12px;color:var(--accent);letter-spacing:0.4px;display:block;overflow:hidden;text-overflow:clip;white-space:nowrap">X-API-Key: sk_live_${'•'.repeat(48)}</code>
          </div>
          <div class="text-sm text-muted mt-8">${Lx('API key hanya diterima melalui header', 'API keys are only accepted via the')} <code style="font-family:var(--font-mono);font-size:12px;word-break:break-all">X-API-Key</code>${Lx('; query parameter ditolak.', ' header; query parameters are rejected.')}</div>
          <div class="text-sm text-muted mt-4">Endpoint docs: <a href="${basePath}api/docs/" target="_blank" rel="noopener noreferrer" style="color:var(--accent);word-break:break-all">/api/docs/</a></div>
        </div>
      </div>

      <!-- Key list -->
      <div class="task-list" id="keyList" style="max-width:100%;overflow:hidden;box-sizing:border-box">
        ${apiKeys.length === 0
          ? `<div class="empty-state" style="text-align:center;padding:48px 16px">
               <div style="color:var(--text-dim);margin-bottom:12px;display:flex;justify-content:center">${lockSvg}</div>
               <div style="font-weight:500;margin-bottom:6px">${Lx('Belum ada API key', 'No API keys yet')}</div>
               <div class="text-sm text-muted">${Lx('Klik "+ Generate Key" untuk membuat key pertama', 'Click "+ Generate Key" to create your first key')}</div>
             </div>`
          : apiKeys.map(k => renderRow(k)).join('')}
      </div>
    </div>
  `;

  registerAction('createKey', async () => {
    const name = await promptDialog(Lx('Nama untuk API key:', 'Name for API key:'), {
      title: 'Generate API Key',
      placeholder: Lx('mis. n8n integration, python-upload, telegram-bot', 'e.g. n8n integration, python-upload, telegram-bot')
    });
    if (!name) return;
    const selected = await promptDialog(`${Lx('Scopes dipisahkan koma. Kosongkan untuk akses penuh (all).', 'Comma-separated scopes. Leave blank for full access (all).')}\n${scopeOptions.join(', ')}`, {
      title: Lx('Scope API Key', 'API Key Scopes'), placeholder: 'tasks:read,tasks:write'
    });
    const scopes = selected ? selected.split(',').map(scope => scope.trim()).filter(Boolean) : ['all'];
    try {
      const result = await api('/apikeys', { method: 'POST', body: { name, scopes } });
      const list = document.getElementById('keyList');
      const empty = list.querySelector('.empty-state');
      if (empty) empty.remove();
      const wrapper = document.createElement('div');
      wrapper.innerHTML = renderRow({ id: result.id, name: result.name, scopes: result.scopes, is_active: 1, created_at: Math.floor(Date.now()/1000) }, result.key);
      list.prepend(wrapper.firstElementChild);
      list.scrollIntoView({ behavior: 'smooth', block: 'start' });
      toast(Lx('API key dibuat. Salin sekarang sebelum menutup halaman.', 'API key created. Copy it now before closing this page.'), 'success');
    } catch (e) { toast(e.message, 'error'); }
  });

  registerAction('copyKey', async (key, btn) => {
    try {
      await navigator.clipboard.writeText(key);
    } catch (_) {
      const ta = document.createElement('textarea');
      ta.value = key; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    const orig = btn.innerHTML;
    btn.innerHTML = `<span>${Lx('Tersalin!', 'Copied!')}</span>`; btn.disabled = true;
    setTimeout(() => { btn.innerHTML = orig; btn.disabled = false; }, 2000);
    toast(Lx('API key tersalin ke clipboard!', 'API key copied to clipboard!'), 'success');
  });

  registerAction('revokeKey', async (id) => {
    if (!(await confirmDialog(Lx('Hapus API key ini? Semua aplikasi yang memakai key ini tidak bisa akses lagi.', 'Delete this API key? All applications using this key will lose access.'), {
      title: Lx('Revoke API Key', 'Revoke API Key'), confirmText: Lx('Ya, Hapus', 'Yes, Delete'), danger: true
    }))) return;
    try {
      await api('/apikeys/' + id, { method: 'DELETE' });
      const row = document.querySelector(`[data-keyid="${id}"]`);
      if (row) { row.style.opacity = '0'; row.style.transition = 'opacity 0.3s'; setTimeout(() => row.remove(), 300); }
      const list = document.getElementById('keyList');
      setTimeout(() => {
        if (list && list.querySelectorAll('[data-keyid]').length === 0) {
          list.innerHTML = `<div class="empty-state" style="text-align:center;padding:48px 16px"><div style="color:var(--text-dim);margin-bottom:12px;display:flex;justify-content:center">${lockSvg}</div><div style="font-weight:500;margin-bottom:6px">${Lx('Belum ada API key', 'No API keys yet')}</div><div class="text-sm text-muted">${Lx('Klik "+ Generate Key" untuk membuat key pertama', 'Click "+ Generate Key" to create your first key')}</div></div>`;
        }
      }, 350);
      toast(Lx('API key dihapus', 'API key deleted'), 'success');
    } catch (e) { toast(e.message, 'error'); }
  });
  if (window.applyTranslations) window.applyTranslations();
};
