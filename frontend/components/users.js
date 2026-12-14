// Component: Users management (Super Admin only)
(function() {
  const U_ICONS = {
    users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
    userPlus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" x2="19" y1="8" y2="14"/><line x1="22" x2="16" y1="11" y2="11"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.801 10A10 10 0 1 1 17 3.335"/><path d="m9 11 3 3L22 4"/></svg>',
    ban: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="m4.9 4.9 14.2 14.2"/></svg>',
    shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>'
  };
  const userLookup = new Map();

  async function renderUsers() {
    const root = document.getElementById('view');
    const en = () => window.currentLang === 'en';
    const Lx = (id, enStr) => en() ? enStr : id;
    root.innerHTML = `
      <div class="page-fade">
        <div class="page-head">
          <div class="page-head-text">
            <h2>${U_ICONS.users}<span>${Lx('Atur Pengguna', 'Manage Users')}</span></h2>
            <p>${Lx('Kelola akun, peran, plan langganan, dan status akses pengguna.', 'Manage accounts, roles, subscription plans, and user access status.')}</p>
          </div>
          <div class="page-head-actions">
            <button class="btn btn-primary" id="addUserBtn">
              ${U_ICONS.userPlus}<span>${Lx('Tambah User', 'Add User')}</span>
            </button>
          </div>
        </div>

        <div class="kpi-grid" id="userKpi">
          <div class="kpi-card">
            <div class="kpi-head"><span class="kpi-label">${Lx('Total User', 'Total Users')}</span><span class="kpi-icon blue">${U_ICONS.users}</span></div>
            <div class="kpi-value" id="uk-total">–</div>
            <div class="kpi-foot"><span id="uk-total-sub">${Lx('terdaftar', 'registered')}</span></div>
          </div>
          <div class="kpi-card">
            <div class="kpi-head"><span class="kpi-label">${Lx('Aktif', 'Active')}</span><span class="kpi-icon green">${U_ICONS.check}</span></div>
            <div class="kpi-value" id="uk-active">–</div>
            <div class="kpi-foot"><span>${Lx('akun aktif', 'active accounts')}</span></div>
          </div>
          <div class="kpi-card">
            <div class="kpi-head"><span class="kpi-label">${Lx('Dinonaktifkan', 'Suspended')}</span><span class="kpi-icon orange">${U_ICONS.ban}</span></div>
            <div class="kpi-value" id="uk-suspended">–</div>
            <div class="kpi-foot"><span>${Lx('dinonaktifkan', 'suspended')}</span></div>
          </div>
          <div class="kpi-card">
            <div class="kpi-head"><span class="kpi-label">${Lx('Admin', 'Admin')}</span><span class="kpi-icon purple">${U_ICONS.shield}</span></div>
            <div class="kpi-value" id="uk-admin">–</div>
            <div class="kpi-foot"><span>${Lx('hak akses penuh', 'full access')}</span></div>
          </div>
        </div>

        <div class="toolbar">
          <div class="search-field">
            ${U_ICONS.search}
            <input type="text" id="userSearchInput" placeholder="${Lx('Cari username atau email...', 'Search username or email...')}">
          </div>
        </div>

        <div class="card data-panel">
          <div class="data-scroll users-desktop-table">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Username</th>
                  <th>Email</th>
                  <th>${Lx('Peran', 'Role')}</th>
                  <th>Plan</th>
                  <th>${Lx('Masa Plan', 'Plan Duration')}</th>
                  <th>${Lx('Login Terakhir', 'Last Login')}</th>
                  <th>${Lx('Status', 'Status')}</th>
                  <th style="text-align:right">${Lx('Aksi', 'Actions')}</th>
                </tr>
              </thead>
              <tbody id="usersTableBody">
                <tr><td colspan="8" style="padding:40px;text-align:center;color:var(--text-muted);">${Lx('Memuat daftar pengguna...', 'Loading user list...')}</td></tr>
              </tbody>
            </table>
          </div>
          <div class="users-mobile-list" id="usersMobileList" aria-live="polite"></div>
        </div>
      </div>
    `;

    let users = [];
    userLookup.clear();
    try {
      const res = await api('/users/list-all', { method: 'POST' });
      users = Array.isArray(res) ? res : (res.data || []);
      users.forEach(user => userLookup.set(String(user.id), user));
      drawTable(users);
      updateKpi(users);
    } catch (err) {
      if (err.name === 'AbortError' || err.isRouteChanged) return;
      toast(window.L('Gagal memuat pengguna: ', 'Failed to load users: ') + err.message, 'error');
    }

    document.getElementById('userSearchInput').addEventListener('input', (e) => {
      const q = e.target.value.toLowerCase();
      const filtered = users.filter(u => u.username.toLowerCase().includes(q) || (u.email && u.email.toLowerCase().includes(q)));
      drawTable(filtered);
    });

    document.getElementById('addUserBtn').addEventListener('click', () => openUserModal());
    if (window.applyTranslations) window.applyTranslations();
  }

  function updateKpi(list) {
    if (!Array.isArray(list)) list = [];
    const total = list.length;
    const active = list.filter(u => u.is_active === 1).length;
    const admin = list.filter(u => u.role === 'admin' || u.role === 'super_admin').length;
    const suspended = total - active;
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    set('uk-total', total);
    set('uk-active', active);
    set('uk-suspended', suspended);
    set('uk-admin', admin);
  }

  function planBadge(plan) {
    const colors = { free: '#6b7280', starter: '#10b981', pro: '#6366f1', agency: '#f59e0b', admin: '#ef4444', super_admin: '#a855f7' };
    const c = colors[plan] || '#6b7280';
    const label = String(plan || 'free').replace(/_/g, ' ').toUpperCase();
    return `<span style="background:${c}22;color:${c};border:1px solid ${c}44;padding:2px 10px;border-radius:100px;font-size:11px;font-weight:700;text-transform:uppercase;white-space:nowrap;display:inline-block;">${label}</span>`;
  }

  function drawTable(userList) {
    const tbody = document.getElementById('usersTableBody');
    const en = window.currentLang === 'en';
    const Ld = (id, enStr) => en ? enStr : id;

    let list = userList;
    if (userList && !Array.isArray(userList)) {
      list = userList.data || [];
    }
    if (!Array.isArray(list)) list = [];

    if (list.length === 0) {
        const empty = `<div class="empty-premium"><div class="empty-ic">${U_ICONS.users}</div><h3>${Ld('Tidak ada pengguna', 'No users')}</h3><p>${Ld('Tidak ada pengguna yang cocok dengan pencarian.', 'No users match the search.')}</p></div>`;
        tbody.innerHTML = `<tr><td colspan="8">${empty}</td></tr>`;
        document.getElementById('usersMobileList').innerHTML = empty;
        return;
    }

    tbody.innerHTML = list.map(u => {
      if (u && u.data) u = u.data;
      if (!u || typeof u !== 'object') return '';

      const lastLogin = u.last_login ? formatTime(u.last_login) : Ld('Belum pernah', 'Never');
      const roleBadge = u.role === 'super_admin'
        ? `<span class="pill pill-purple">Super Admin</span>`
        : u.role === 'admin'
        ? `<span class="pill pill-red">Admin</span>`
        : `<span class="pill pill-blue">User</span>`;

      const statusBadge = u.is_active === 1
        ? `<span class="pill pill-green"><span class="pill-dot" style="background:currentColor"></span>${Ld('Aktif', 'Active')}</span>`
        : `<span class="pill pill-red"><span class="pill-dot" style="background:currentColor"></span>${Ld('Dinonaktifkan', 'Suspended')}</span>`;

      const nowSec = Math.floor(Date.now() / 1000);
      const isExpired = u.plan_expires_at && (u.plan_expires_at < nowSec);
      const userPlan = (u.role === 'admin' || u.role === 'super_admin') ? u.role : (isExpired ? 'free' : (u.plan || 'free'));
      const paidPlan = !['free', 'admin', 'super_admin'].includes(userPlan);
      const planDuration = (() => {
        if (!u.plan_expires_at || ['admin', 'super_admin'].includes(u.role)) return '-';
        const diffMs = u.plan_expires_at * 1000 - Date.now();
        const dateObj = new Date(u.plan_expires_at * 1000);
        const dateStr = !isNaN(dateObj) ? dateObj.toLocaleDateString(en ? 'en-US' : 'id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
        if (diffMs <= 0) {
          const daysAgo = Math.max(1, Math.floor(Math.abs(diffMs) / 86400000));
          return `<span style="color:var(--error, #ef4444);font-weight:600;">${Ld(`Kadaluarsa (${daysAgo} hari lalu)`, `Expired (${daysAgo}d ago)`)}</span>`;
        }
        const days = Math.ceil(diffMs / 86400000);
        return `${Ld(`${days} hari lagi`, `${days} days left`)} · <span class="td-muted">${dateStr}</span>`;
      })();

      return `
        <tr class="user-row">
          <td style="font-weight:600;">${escapeHtml(u.username)}</td>
          <td class="td-muted">${escapeHtml(u.email || '-')}</td>
          <td>${roleBadge}</td>
           <td>${planBadge(userPlan)}</td>
           <td class="td-muted">${planDuration}</td>
          <td class="td-muted">${lastLogin}</td>
          <td>${statusBadge}</td>
          <td class="td-actions">
            <div style="display:inline-flex;gap:6px;justify-content:flex-end;align-items:center;flex-wrap:wrap;">
              <button class="btn btn-sm btn-plan" data-action="change-plan" data-id="${u.id}" title="${Ld('Ganti Plan', 'Change Plan')}"><span class="action-icon action-icon-gold" aria-hidden="true"><svg viewBox="0 0 24 24"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg></span><span>Plan</span></button>
              <button class="btn-action btn-edit" data-action="edit-user" data-id="${u.id}" title="${Ld('Edit User', 'Edit User')}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-pencil"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/></svg></button>
              <button class="btn-action btn-reset" data-action="reset-password" data-id="${u.id}" title="${Ld('Reset Password', 'Reset Password')}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-key"><circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6"/><path d="m15.5 7.5 3 3L22 7l-3-3Z"/></svg></button>
              <button class="btn-action btn-delete" data-action="delete-user" data-id="${u.id}" title="${Ld('Hapus User', 'Delete User')}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-trash-2"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/></svg></button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
    document.getElementById('usersMobileList').innerHTML = list.map(u => {
      if (u && u.data) u = u.data;
      if (!u || typeof u !== 'object') return '';
      const nowSecMobile = Math.floor(Date.now() / 1000);
      const isExpiredMobile = u.plan_expires_at && (u.plan_expires_at < nowSecMobile);
      const userPlan = (u.role === 'admin' || u.role === 'super_admin') ? u.role : (isExpiredMobile ? 'free' : (u.plan || 'free'));
      const paidPlan = !['free', 'admin', 'super_admin'].includes(userPlan);
      const duration = (() => {
        if (!u.plan_expires_at || ['admin', 'super_admin'].includes(u.role)) return '-';
        const diffMs = u.plan_expires_at * 1000 - Date.now();
        const dateObj = new Date(u.plan_expires_at * 1000);
        const dateStr = !isNaN(dateObj) ? dateObj.toLocaleDateString(en ? 'en-US' : 'id-ID', { day: 'numeric', month: 'short' }) : '';
        if (diffMs <= 0) {
          const daysAgo = Math.max(1, Math.floor(Math.abs(diffMs) / 86400000));
          return `<span style="color:var(--error, #ef4444);font-weight:600;">${Ld(`Kadaluarsa (${daysAgo}h lalu)`, `Expired (${daysAgo}d ago)`)}</span>`;
        }
        const days = Math.ceil(diffMs / 86400000);
        return `${days} ${Ld('hari lagi', 'days left')} (${dateStr})`;
      })();
      const status = u.is_active === 1 ? Ld('Aktif', 'Active') : Ld('Dinonaktifkan', 'Suspended');
      const statusClass = u.is_active === 1 ? 'pill-green' : 'pill-red';
      return `<article class="user-mobile-card"><div class="user-mobile-head"><div><strong>${escapeHtml(u.username)}</strong><div class="td-muted">${escapeHtml(u.email || '-')}</div></div><span class="pill ${statusClass}">${status}</span></div><div class="user-mobile-badges">${planBadge(userPlan)}<span class="pill pill-blue">${escapeHtml(u.role)}</span></div><dl class="user-mobile-meta"><div><dt>${Ld('Masa Plan', 'Plan Duration')}</dt><dd>${duration}</dd></div><div><dt>${Ld('Login Terakhir', 'Last Login')}</dt><dd>${u.last_login ? formatTime(u.last_login) : Ld('Belum pernah', 'Never')}</dd></div></dl><div class="user-mobile-actions"><button class="btn btn-sm btn-plan" data-action="change-plan" data-id="${u.id}" title="${Ld('Ganti Plan', 'Change Plan')}"><span class="action-icon action-icon-gold" aria-hidden="true"><svg viewBox="0 0 24 24"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg></span><span>Plan</span></button><button class="btn-action btn-edit" data-action="edit-user" data-id="${u.id}" aria-label="${Ld('Edit User', 'Edit User')}" title="${Ld('Edit User', 'Edit User')}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/></svg></button><button class="btn-action btn-reset" data-action="reset-password" data-id="${u.id}" aria-label="${Ld('Reset Password', 'Reset Password')}" title="${Ld('Reset Password', 'Reset Password')}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6"/><path d="m15.5 7.5 3 3L22 7l-3-3Z"/></svg></button><button class="btn-action btn-delete" data-action="delete-user" data-id="${u.id}" aria-label="${Ld('Hapus User', 'Delete User')}" title="${Ld('Hapus User', 'Delete User')}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/></svg></button></div></article>`;
    }).join('');
    document.querySelectorAll('#usersTableBody [data-action], #usersMobileList [data-action]').forEach(button => {
      button.addEventListener('click', () => {
        const user = userLookup.get(button.dataset.id);
        if (!user) return;
        const plan = (user.role === 'admin' || user.role === 'super_admin') ? user.role : (user.plan || 'free');
        if (button.dataset.action === 'change-plan') openChangePlanModal(user.id, user.username, plan);
        if (button.dataset.action === 'edit-user') openUserModal(user.id, user.username, user.email || '', user.role, user.is_active, plan);
        if (button.dataset.action === 'reset-password') openResetPassModal(user.id, user.username);
        if (button.dataset.action === 'delete-user') window.deleteUser(user.id, user.username);
      });
    });
  }


  // Open Add/Edit Modal
  function openUserModal(id = null, username = '', email = '', role = 'user', is_active = 1, plan = 'free') {
    const isEdit = id !== null;
    const planOptions = ['free', 'starter', 'pro', 'agency'];
    const planLabels = { free: 'Free', starter: 'Starter', pro: 'Pro', agency: 'Agency' };

    const overlay = showModal(
      isEdit ? window.L('Edit Pengguna', 'Edit User') : window.L('Tambah Pengguna Baru', 'Add New User'),
      `
        <form id="userModalForm">
          <div style="margin-bottom:16px;">
            <label style="display:block;font-size:13px;font-weight:500;color:var(--text-muted);margin-bottom:6px;">Username</label>
            <input type="text" id="modalUsername" required value="${escapeHtml(username)}" ${isEdit ? 'disabled' : ''} style="width:100%;padding:10px 12px;background:rgba(255,255,255,0.03);border:1px solid var(--border);border-radius:8px;color:var(--text);outline:none;">
          </div>
          <div style="margin-bottom:16px;">
            <label style="display:block;font-size:13px;font-weight:500;color:var(--text-muted);margin-bottom:6px;">Email</label>
            <input type="email" id="modalEmail" value="${escapeHtml(email)}" style="width:100%;padding:10px 12px;background:rgba(255,255,255,0.03);border:1px solid var(--border);border-radius:8px;color:var(--text);outline:none;">
          </div>
          <div style="margin-bottom:16px;">
            <label style="display:block;font-size:13px;font-weight:500;color:var(--text-muted);margin-bottom:6px;">
              ${isEdit ? window.L('Password Baru (Kosongkan jika tidak ingin mengubah)', 'New Password (leave blank to keep unchanged)') : 'Password'}
            </label>
            <input type="password" id="modalPassword" ${isEdit ? '' : 'required'} placeholder="${isEdit ? window.L('Kosongkan jika tidak diubah', 'Leave blank to keep unchanged') : ''}" style="width:100%;padding:10px 12px;background:rgba(255,255,255,0.03);border:1px solid var(--border);border-radius:8px;color:var(--text);outline:none;">
          </div>
          <div style="margin-bottom:16px;display:flex;gap:12px;">
            <div style="flex:1;position:relative;">
              <label style="display:block;font-size:13px;font-weight:500;color:var(--text-muted);margin-bottom:6px;">${window.L('Peran (Role)', 'Role')}</label>
              <div class="custom-select-container" id="containerRole">
                <button type="button" class="custom-select-trigger" id="triggerRole">
                  <span>${role === 'super_admin' ? 'Super Admin' : role === 'admin' ? 'Admin' : 'User'}</span>
                </button>
                <div class="custom-select-menu">
                  <div class="custom-select-option ${role === 'user' ? 'selected' : ''}" data-value="user">User</div>
                  <div class="custom-select-option ${role === 'admin' ? 'selected' : ''}" data-value="admin">Admin</div>
                  <div class="custom-select-option ${role === 'super_admin' ? 'selected' : ''}" data-value="super_admin">Super Admin</div>
                </div>
              </div>
              <input type="hidden" id="modalRole" value="${role}">
            </div>
            <div style="flex:1;position:relative;">
              <label style="display:block;font-size:13px;font-weight:500;color:var(--text-muted);margin-bottom:6px;">Status</label>
              <div class="custom-select-container" id="containerActive">
                <button type="button" class="custom-select-trigger" id="triggerActive">
                  <span>${is_active === 1 ? window.L('Aktif', 'Active') : window.L('Suspended', 'Suspended')}</span>
                </button>
                <div class="custom-select-menu">
                  <div class="custom-select-option ${is_active === 1 ? 'selected' : ''}" data-value="1">${window.L('Aktif', 'Active')}</div>
                  <div class="custom-select-option ${is_active === 0 ? 'selected' : ''}" data-value="0">${window.L('Dinonaktifkan', 'Suspended')}</div>
                </div>
              </div>
              <input type="hidden" id="modalActive" value="${is_active}">
            </div>
          </div>
          ${!isEdit ? `
          <div style="margin-bottom:24px;">
            <label style="display:block;font-size:13px;font-weight:500;color:var(--text-muted);margin-bottom:6px;">${window.L('Paket Plan', 'Plan Package')}</label>
            <div class="custom-select-container" id="containerPlan">
              <button type="button" class="custom-select-trigger" id="triggerPlan">
                <span>${planLabels[plan] || 'Free'}</span>
              </button>
              <div class="custom-select-menu">
                ${planOptions.map(p => `<div class="custom-select-option ${plan === p ? 'selected' : ''}" data-value="${p}">${planLabels[p]}</div>`).join('')}
              </div>
            </div>
            <input type="hidden" id="modalPlan" value="${plan}">
            <div class="text-sm text-muted" style="margin-top:6px;">${window.L('Pilih paket langganan awal untuk user baru ini', 'Select initial subscription package for this new user')}</div>
          </div>
          ` : ''}
          <div style="display:flex;justify-content:flex-end;gap:12px;">
            <button type="button" class="btn" data-close>${window.L('Batal', 'Cancel')}</button>
            <button type="submit" class="btn btn-primary">${window.L('Simpan', 'Save')}</button>
          </div>
        </form>
      `
    );


    // Setup Custom Select Logic
    function setupCustomSelect(containerId, triggerId, hiddenInputId) {
      const container = document.getElementById(containerId);
      const trigger = document.getElementById(triggerId);
      const hiddenInput = document.getElementById(hiddenInputId);
      if (!container || !trigger || !hiddenInput) return;
      const options = container.querySelectorAll('.custom-select-option');
      const menu = container.querySelector('.custom-select-menu');

      trigger.addEventListener('click', (e) => {
        e.stopPropagation();
        const wasOpen = container.classList.contains('open');
        document.querySelectorAll('.custom-select-container').forEach(c => {
          if (c !== container) c.classList.remove('open');
        });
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
        } else {
          container.classList.remove('open');
        }
      });

      options.forEach(opt => {
        opt.addEventListener('click', (e) => {
          e.stopPropagation();
          const val = opt.dataset.value;
          hiddenInput.value = val;
          trigger.querySelector('span').textContent = opt.textContent.trim();
          
          options.forEach(o => o.classList.remove('selected'));
          opt.classList.add('selected');
          
          container.classList.remove('open');
        });
      });
    }

    setupCustomSelect('containerRole', 'triggerRole', 'modalRole');
    setupCustomSelect('containerActive', 'triggerActive', 'modalActive');
    if (!isEdit) {
      setupCustomSelect('containerPlan', 'triggerPlan', 'modalPlan');
    }


    overlay.addEventListener('click', (e) => {
      if (!e.target?.closest?.('.custom-select-container')) {
        document.querySelectorAll('.custom-select-container').forEach(c => c.classList.remove('open'));
      }
    });

    document.getElementById('userModalForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const payload = {
        username: document.getElementById('modalUsername').value.trim(),
        email: document.getElementById('modalEmail').value.trim(),
        role: document.getElementById('modalRole').value,
        is_active: parseInt(document.getElementById('modalActive').value, 10),
      };

      const planInput = document.getElementById('modalPlan');
      if (planInput) {
        payload.plan = planInput.value;
      }

      const passVal = document.getElementById('modalPassword')?.value?.trim();
      if (!isEdit) {
        if (!passVal || passVal.length < 8) {
          toast(window.L('Password minimal 8 karakter', 'Password must be at least 8 characters'), 'error');
          return;
        }
        payload.password = passVal;
      } else if (passVal) {
        if (passVal.length < 8) {
          toast(window.L('Password minimal 8 karakter', 'Password must be at least 8 characters'), 'error');
          return;
        }
        payload.password = passVal;
      }

      try {
        if (isEdit) {
          await api('/users/' + id, { method: 'PUT', body: payload });
          toast(window.L('Pengguna berhasil diperbarui', 'User updated successfully'), 'success');
        } else {
          await api('/users', { method: 'POST', body: payload });
          toast(window.L('Pengguna baru berhasil ditambahkan', 'New user added successfully'), 'success');
        }
        closeModal();
        renderUsers();
      } catch (err) {
        toast(window.L('Gagal menyimpan: ', 'Failed to save: ') + err.message, 'error');
      }
    });
  }

  // Open Reset Password Modal
  function openResetPassModal(id, username) {
    showModal(
      `Reset Password — ${username}`,
      `
        <form id="resetPassModalForm">
          <div style="margin-bottom:20px;">
            <label style="display:block;font-size:13px;font-weight:500;color:var(--text-muted);margin-bottom:6px;">${window.L('Password Baru', 'New Password')}</label>
            <input type="password" id="resetPassword" required placeholder="${window.L('Masukkan password baru', 'Enter new password')}" style="width:100%;padding:10px 12px;background:rgba(255,255,255,0.03);border:1px solid var(--border);border-radius:8px;color:var(--text);outline:none;">
          </div>
          <div style="display:flex;justify-content:flex-end;gap:12px;">
            <button type="button" class="btn" data-close>${window.L('Batal', 'Cancel')}</button>
            <button type="submit" class="btn btn-primary">${window.L('Reset Password', 'Reset Password')}</button>
          </div>
        </form>
      `
    );

    document.getElementById('resetPassModalForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const password = document.getElementById('resetPassword').value.trim();
      try {
        await api(`/users/${id}/password`, { method: 'PUT', body: { password } });
        toast(window.L(`Password untuk ${username} berhasil direset!`, `Password for ${username} reset successfully!`), 'success');
        closeModal();
      } catch (err) {
        toast(window.L('Gagal mereset: ', 'Failed to reset: ') + err.message, 'error');
      }
    });
  }

  // Open Change Plan Modal
  function openChangePlanModal(id, username, currentPlan) {
    const planOptions = ['free', 'starter', 'pro', 'agency'];
    const planLabels = { free: 'Free', starter: 'Starter', pro: 'Pro', agency: 'Agency' };
    showModal(
      window.L(`Ganti Plan — ${escapeHtml(username)}`, `Change Plan — ${escapeHtml(username)}`),
      `
        <form id="changePlanForm">
          <div id="userPlanStats" style="margin-bottom:18px;">
            <div style="display:flex;align-items:center;justify-content:center;padding:16px;color:var(--text-muted);font-size:12.5px;gap:8px;">
              <svg class="ic-spin" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
              <span>${window.L('Memuat kuota real-time user...', 'Loading user real-time quota...')}</span>
            </div>
          </div>
          <div style="margin-bottom:20px;">
            <label style="display:block;font-size:13px;font-weight:500;color:var(--text-muted);margin-bottom:8px;">${window.L('Pilih Plan Baru', 'Select New Plan')}</label>
            <select id="changePlanSelect" class="select" style="width:100%;">
              ${planOptions.map(p => `<option value="${p}" ${currentPlan === p ? 'selected' : ''}>${planLabels[p]}</option>`).join('')}
            </select>
            <div class="text-sm text-muted" style="margin-top:8px;" id="changePlanCurrentLabel">${window.L('Plan saat ini:', 'Current plan:')} <strong>${planLabels[currentPlan] || currentPlan}</strong></div>
          </div>
          <div style="display:flex;justify-content:flex-end;gap:12px;">
            <button type="button" class="btn" data-close>${window.L('Batal', 'Cancel')}</button>
            <button type="submit" class="btn btn-primary">${window.L('Simpan Plan', 'Save Plan')}</button>
          </div>
        </form>
      `
    );

    // Fetch real-time usage & limits
    api('/users/' + id + '/plan-usage').then(res => {
      const container = document.getElementById('userPlanStats');
      if (!container || !res || !res.data) return;
      const d = res.data;
      const use = d.usage;
      const lim = d.limits;
      const activePlan = d.user?.plan || 'free';

      // Sinkronkan nilai select dan label status plan terkini
      const selectEl = document.getElementById('changePlanSelect');
      const labelEl = document.getElementById('changePlanCurrentLabel');
      if (selectEl) selectEl.value = activePlan;
      if (labelEl) {
        labelEl.innerHTML = `${window.L('Plan saat ini:', 'Current plan:')} <strong>${planLabels[activePlan] || activePlan}</strong>`;
      }
      
      const formatStat = (val, max, unit = '') => {
        if (d.is_unlimited || max === -1) {
          return `
            <div style="font-size:12px;display:flex;justify-content:space-between;align-items:center;margin-top:4px;">
              <span style="color:var(--text-muted);">${val} ${unit}</span>
              <span class="pill pill-blue text-xs" style="padding:1px 6px;font-size:10.5px;">Unlimited</span>
            </div>
          `;
        }
        const sisa = Math.max(0, max - val);
        const pct = Math.min(100, Math.round((val / max) * 100));
        const color = sisa === 0 ? 'var(--error, #ef4444)' : sisa <= Math.ceil(max * 0.2) ? 'var(--warning, #f59e0b)' : 'var(--success, #10b981)';
        return `
          <div style="font-size:12px;display:flex;justify-content:space-between;align-items:center;margin-top:4px;margin-bottom:4px;">
            <span style="color:var(--text-muted);">${val} / ${max} ${unit}</span>
            <strong style="color:${color};font-weight:600;">${window.L('Sisa:', 'Left:')} ${sisa}</strong>
          </div>
          <div style="height:5px;background:rgba(255,255,255,0.08);border-radius:3px;overflow:hidden;">
            <div style="height:100%;width:${pct}%;background:${color};border-radius:3px;transition:width 0.3s ease;"></div>
          </div>
        `;
      };

      container.innerHTML = `
        <div class="card" style="background:rgba(255,255,255,0.02);border:1px solid var(--border);padding:13px 15px;border-radius:10px;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;padding-bottom:9px;border-bottom:1px solid rgba(255,255,255,0.06);">
            <div style="font-size:12.5px;font-weight:600;display:flex;align-items:center;gap:6px;color:var(--text);">
              <span>⚡ ${window.L('Sisa Kuota Real-Time', 'Real-Time Quota Remaining')}</span>
            </div>
            ${planBadge(activePlan)}
          </div>

          <div style="display:grid;grid-template-columns:repeat(2, minmax(0, 1fr));gap:10px;">
            <div style="background:rgba(0,0,0,0.18);border:1px solid rgba(255,255,255,0.04);padding:9px 11px;border-radius:8px;">
              <div style="font-size:11.5px;color:var(--text-secondary);font-weight:500;">Upload Video</div>
              ${formatStat(use.uploads, lim.uploads, 'vid')}
            </div>
            <div style="background:rgba(0,0,0,0.18);border:1px solid rgba(255,255,255,0.04);padding:9px 11px;border-radius:8px;">
              <div style="font-size:11.5px;color:var(--text-secondary);font-weight:500;">AI Metadata</div>
              ${formatStat(use.ai, lim.ai, 'x')}
            </div>
            <div style="background:rgba(0,0,0,0.18);border:1px solid rgba(255,255,255,0.04);padding:9px 11px;border-radius:8px;">
              <div style="font-size:11.5px;color:var(--text-secondary);font-weight:500;">TikTok Import</div>
              ${formatStat(use.tiktok, lim.tiktok, 'vid')}
            </div>
            <div style="background:rgba(0,0,0,0.18);border:1px solid rgba(255,255,255,0.04);padding:9px 11px;border-radius:8px;">
              <div style="font-size:11.5px;color:var(--text-secondary);font-weight:500;">Channel YouTube</div>
              ${formatStat(use.channels, lim.channels, 'ch')}
            </div>
          </div>

          <div style="margin-top:10px;padding-top:8px;border-top:1px solid rgba(255,255,255,0.06);display:flex;justify-content:space-between;align-items:center;font-size:11.5px;color:var(--text-muted);">
            <span>⏳ ${window.L('Siklus Kuota 30 Hari:', '30-Day Quota Cycle:')}</span>
            <strong style="color:var(--text-secondary);">${d.user.days_until_reset != null ? window.L(`Reset dalam ${d.user.days_until_reset} hari`, `Resets in ${d.user.days_until_reset} days`) : '—'}</strong>
          </div>
        </div>
      `;
    }).catch(err => {
      const container = document.getElementById('userPlanStats');
      if (container) container.innerHTML = `<div class="text-xs" style="color:var(--error);padding:8px 0;">${window.L('Gagal memuat status kuota: ', 'Failed to load quota status: ')}${escapeHtml(err.message)}</div>`;
    });

    document.getElementById('changePlanForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const plan = document.getElementById('changePlanSelect').value;
      try {
        await api('/users/' + id + '/plan', { method: 'PUT', body: { plan } });
        toast(window.L(`Plan ${username} diubah ke ${planLabels[plan]}`, `${username}'s plan changed to ${planLabels[plan]}`), 'success');
        closeModal();
        renderUsers();
      } catch (err) {
        toast(window.L('Gagal mengubah plan: ', 'Failed to change plan: ') + err.message, 'error');
      }
    });
  }

  window.deleteUser = async function(id, username) {
    const ok = await confirmDialog(window.L(`Apakah Anda yakin ingin menghapus akun user <strong>${escapeHtml(username)}</strong>?`, `Are you sure you want to delete user account <strong>${escapeHtml(username)}</strong>?`), { html: true });
    if (!ok) return;

    try {
      await api('/users/' + id, { method: 'DELETE' });
      toast(window.L('User berhasil dihapus', 'User deleted successfully'), 'success');
      renderUsers();
    } catch (err) {
      toast(window.L('Gagal menghapus: ', 'Failed to delete: ') + err.message, 'error');
    }
  };

  window.UsersView = renderUsers;
  window.openUserModal = openUserModal;
  window.openResetPassModal = openResetPassModal;
  window.openChangePlanModal = openChangePlanModal;
})();
