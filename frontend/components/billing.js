// Component: Billing — Plan, Upgrade, Invoice, Admin Invoice Management
const B_GEM = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12l4 6-10 13L2 9Z"/><path d="M11 3 8 9l4 13 4-13-3-6"/><path d="M2 9h20"/></svg>';
// Ikon SVG stroke untuk kartu status plan (konsisten design system, bukan emoji).
const PS_ICONS = {
  upload:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" x2="12" y1="3" y2="15"/></svg>',
  ai:      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2"/><path d="M20 14h2"/><path d="M15 13v2"/><path d="M9 13v2"/></svg>',
  tiktok:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
  lyrics:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l10-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="16" cy="16" r="3"/></svg>',
  channel: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m22 8-6 4 6 4V8Z"/><rect width="14" height="12" x="2" y="6" rx="2"/></svg>',
  library: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m16 6 4 14"/><path d="M12 6v14"/><path d="M8 8v12"/><path d="M4 4v16"/></svg>',
  calendar:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/><path d="M8 2v4"/><path d="M16 2v4"/></svg>',
  key:     '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6"/><path d="m15.5 7.5 3 3L22 7l-3-3"/></svg>',
  webhook: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 16.98h-5.99c-1.1 0-1.95.94-2.48 1.9A4 4 0 0 1 2 17c.01-.7.2-1.4.57-2"/><path d="m6 17 3.13-5.78c.53-.97.1-2.18-.5-3.1a4 4 0 1 1 6.89-4.06"/><path d="m12 6 3.13 5.73C15.66 12.7 16.9 13 18 13a4 4 0 0 1 0 8"/></svg>',
  reset:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>',
  check:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
  cross:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>',
  image:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>',
  comment: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/></svg>'
};
window.BillingView = async function () {
  const en = window.currentLang === 'en';
  const L = (id, enStr) => (window.currentLang === 'en' ? enStr : id);
  const user = JSON.parse(localStorage.getItem('flowra_user') || '{}');
  const isAdmin = window.hasAdminAccess ? window.hasAdminAccess(user) : (user.role === 'admin' || user.role === 'super_admin');
  const root = document.getElementById('view');
  root.innerHTML = `<div class="page-loading">${L('Memuat...', 'Loading...')}</div>`;

  let me = {}, plansData = {}, bank = {}, invoices = [], adminInvoices = [];
  try {
    const [meRes, plansRes, invoicesRes] = await Promise.all([
      api('/billing/me'),
      api('/billing/plans'),
      api('/billing/invoices')
    ]);
    me = meRes || {};
    if (plansRes && plansRes.plans) {
      plansData = plansRes.plans;
      bank = plansRes.bank || {};
    } else if (plansRes) {
      plansData = plansRes;
    }
    invoices = Array.isArray(invoicesRes) ? invoicesRes : [];
    if (isAdmin) {
      try {
        adminInvoices = await api('/billing/invoices/all?status=pending');
      } catch (_) { adminInvoices = []; }
    }
  } catch (e) {
    root.innerHTML = `<div class="empty-state">Gagal memuat data billing: ${escapeHtml(e.message)}</div>`;
    return;
  }

  const plans = plansData;


  function formatRp(n) {
    return 'Rp ' + n.toLocaleString('id-ID');
  }

  function planBadge(plan) {
    const colors = { free: '#6b7280', starter: '#10b981', pro: '#6366f1', agency: '#f59e0b' };
    const c = colors[plan] || '#6b7280';
    return `<span style="background:${c}22;color:${c};border:1px solid ${c}44;padding:3px 10px;border-radius:100px;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;white-space:nowrap;display:inline-block;line-height:1.2;">${escapeHtml(plan)}</span>`;
  }

  function statusBadge(status) {
    const map = {
      pending:   ['#f59e0b', window.L('Menunggu Konfirmasi', 'Awaiting Confirmation')],
      paid:      ['#10b981', window.L('Lunas', 'Paid')],
      rejected:  ['#ef4444', window.L('Ditolak', 'Rejected')],
      cancelled: ['#6b7280', window.L('Dibatalkan', 'Cancelled')],
      expired:   ['#6b7280', window.L('Kedaluwarsa', 'Expired')]
    };
    const [c, label] = map[status] || ['#6b7280', status];
    return `<span style="background:${c}22;color:${c};padding:3px 10px;border-radius:100px;font-size:11px;font-weight:600;white-space:nowrap;display:inline-block;line-height:1.2;">${label}</span>`;
  }

  function limitLabel(val) {
    return val === -1 ? '<span style="color:#10b981;font-weight:700">∞</span>' : val;
  }

  let expiryText = '';
  if (me.plan !== 'free' && me.plan_expires_at) {
    const days = Math.ceil((me.plan_expires_at * 1000 - Date.now()) / 86400000);
    expiryText = days > 0
      ? `<span style="color:#10b981">${window.L(`Aktif ${days} hari lagi`, `Active ${days} more days`)}</span>`
      : `<span style="color:#ef4444">${window.L('Sudah expired', 'Expired')}</span>`;
  }

  const planCfg = me.planConfig || {};
  const usage = me.usage || {};
  const commentQuota = me.commentQuota || {};

  // Usage bars — kartu ringkas dengan ikon, angka besar, dan progress bar.
  const Lb = (id, en) => (window.currentLang === 'en' ? en : id);
  function usageBar(used, limit, icon, label, unitId, unitEn) {
    const unlimited = limit === -1;
    const pct = unlimited ? 0 : (limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0);
    const state = unlimited ? 'ok' : (pct >= 90 ? 'danger' : pct >= 70 ? 'warn' : 'ok');
    const valueRight = unlimited
      ? `${(used || 0).toLocaleString('id-ID')} <span class="ps-usage-inf">/ &#8734;</span>`
      : `${(used || 0).toLocaleString('id-ID')} <span class="ps-usage-lim">/ ${limit.toLocaleString('id-ID')}</span>`;
    return `
      <div class="ps-usage" data-state="${state}">
        <div class="ps-usage-head">
          <span class="ps-usage-ic">${icon}</span>
          <span class="ps-usage-label">${label}</span>
          <span class="ps-usage-unit">${Lb(unitId, unitEn)}</span>
        </div>
        <div class="ps-usage-num">${valueRight}</div>
        <div class="ps-usage-track"><div class="ps-usage-fill" style="width:${unlimited ? 100 : pct}%"></div></div>
      </div>`;
  }

  // Baris fitur paket dengan ikon + nilai.
  function psFeat(icon, label, value) {
    return `<div class="ps-feat"><span class="ps-feat-ic">${icon}</span><span class="ps-feat-label">${label}</span><span class="ps-feat-val">${value}</span></div>`;
  }
  // Badge boolean fitur (aktif/tidak) bilingual.
  function psBool(on, LL) {
    return on
      ? `<span class="ps-badge ps-badge-on">${PS_ICONS.check}${LL('Aktif', 'Active')}</span>`
      : `<span class="ps-badge ps-badge-off">${PS_ICONS.cross}${LL('Nonaktif', 'Off')}</span>`;
  }

  const planOrder = ['free', 'starter', 'pro', 'agency'];
  const chk = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';
  const feat = (label, val) => `<li>${chk}<span>${label}: <b style="color:var(--text-main)">${val}</b></span></li>`;
  const planCards = planOrder.map(planKey => {
    const p = plans[planKey];
    if (!p) return '';
    const isCurrent = me.plan === planKey;
    const isHigher = planOrder.indexOf(planKey) > planOrder.indexOf(me.plan);
    const popular = planKey === 'pro';
    const cls = 'plan-card' + (isCurrent ? ' current' : '') + (popular && !isCurrent ? ' popular' : '');
    return `
      <div class="${cls}" style="scroll-snap-align:start">
        ${isCurrent ? `<div class="plan-ribbon" style="background:var(--accent)">${L('Plan Aktif', 'Active Plan')}</div>` : (popular ? `<div class="plan-ribbon">${L('Populer', 'Popular')}</div>` : '')}
        <div class="plan-name" style="color:${p.color}">${escapeHtml(p.name)}</div>
        <div class="plan-price">${p.price === 0 ? '<span style="color:var(--text-muted)" data-en="Free" data-id="Gratis">Gratis</span>' : `${formatRp(p.price)}<span class="plan-period" data-en="/mo" data-id="/bln">/bln</span>`}</div>
        <ul class="plan-feats">
          ${feat('Upload', limitLabel(p.uploads) + ' <span data-en="/mo" data-id="/bln">/bln</span>')}
          ${feat('Channel', limitLabel(p.channels))}
           ${feat('AI Generate', limitLabel(p.ai) + ' <span data-en="/mo" data-id="/bln">/bln</span>')}
           ${feat('AI Image', limitLabel(p.ai_images ?? 0) + ' <span data-en="/mo" data-id="/bln">/bln</span>')}
           ${feat('TikTok Import', limitLabel(p.tiktok) + ' <span data-en="/mo" data-id="/bln">/bln</span>')}
           ${feat('Lyrics Video', limitLabel(p.lyrics_videos ?? 0) + ' <span data-en="/mo" data-id="/bln">/bln</span>')}
          ${feat(L('Balas Komentar', 'Comment Reply'), p.comments_per_day ? `${p.comments_per_day} <span data-en="/day" data-id="/hari">/hari</span>` : `<span data-en="Disabled" data-id="Nonaktif">${L('Nonaktif', 'Disabled')}</span>`)}
          ${feat('Library File', limitLabel(p.library))}
          ${feat('Scheduling', p.scheduling ? '<span data-en="Active" data-id="Aktif">Aktif</span>' : '—')}
          ${feat('API Key', limitLabel(p.api_keys))}
        </ul>
        <div>
          ${isHigher && p.price > 0 ? `
            <button class="btn btn-primary" style="width:100%; background:${p.color}; border-color:${p.color}"
              data-action="startUpgrade" data-id="${planKey}">
              ${window.L(`Upgrade ke ${escapeHtml(p.name)}`, `Upgrade to ${escapeHtml(p.name)}`)}
            </button>` : ''}
          ${isCurrent && planKey !== 'free' ? `<div class="text-sm text-muted mt-10 text-center">${expiryText}</div>` : ''}
          ${isCurrent && planKey === 'free' ? `<div class="text-sm text-muted mt-10 text-center">${L('Upgrade untuk fitur lebih banyak', 'Upgrade for more features')}</div>` : ''}
        </div>
      </div>`;
  }).join('');

  const pendingInv = me.pendingInvoice;
  const pendingBox = pendingInv ? `
    <div class="card" style="border:1px solid #f59e0b44;background:#f59e0b11">
      <div class="card-header"><div class="card-title">${L('⏳ Invoice Menunggu Pembayaran', '⏳ Invoice Awaiting Payment')}</div></div>
      <div style="font-size:14px;line-height:2">
        <div>${L('ID Invoice:', 'Invoice ID:')} <code style="font-family:monospace">${escapeHtml(pendingInv.id)}</code></div>
        <div>${L('Plan:', 'Plan:')} ${planBadge(pendingInv.plan)}</div>
        <div>${L('Harga dasar:', 'Base price:')} <b>${formatRp(pendingInv.amount)}</b></div>
        <div>${L('Kode unik:', 'Unique code:')} <b style="color:#f59e0b">+${pendingInv.unique_code}</b></div>
        <div style="font-size:16px;font-weight:800;margin:6px 0">
          ${L('Total transfer:', 'Total transfer:')} <span style="color:#10b981">${formatRp(pendingInv.total_amount)}</span>
        </div>
        <div style="color:var(--text-muted)">${L('Berlaku hingga:', 'Valid until:')} ${new Date(pendingInv.expires_at * 1000).toLocaleString(window.currentLang === 'en' ? 'en-US' : 'id-ID')}</div>
      </div>
      <div class="flex gap-8 mt-12">
        <button class="btn btn-primary" data-action="showPaymentDetail" data-id="${escapeHtml(pendingInv.id)}">${window.L('Lihat Detail Pembayaran', 'View Payment Details')}</button>
        <button class="btn" data-action="cancelInvoice" data-id="${escapeHtml(pendingInv.id)}">${L('Batalkan', 'Cancel')}</button>
      </div>
    </div>` : '';

  const invoiceRows = invoices.length === 0
    ? `<tr><td colspan="5" style="text-align:center;color:var(--text-muted);padding:24px">${L('Belum ada riwayat invoice', 'No invoice history yet')}</td></tr>`
    : invoices.map(inv => `
        <tr style="white-space:nowrap;">
          <td style="white-space:nowrap;"><code style="font-size:12px;font-family:monospace;letter-spacing:0.5px;">${escapeHtml(inv.id)}</code></td>
          <td style="white-space:nowrap;">${planBadge(inv.plan)}</td>
          <td style="white-space:nowrap;font-weight:600;">${formatRp(inv.total_amount)}</td>
          <td style="white-space:nowrap;">${statusBadge(inv.status)}</td>
          <td style="white-space:nowrap;color:var(--text-muted);font-size:12px;">${new Date(inv.created_at * 1000).toLocaleDateString(window.currentLang === 'en' ? 'en-US' : 'id-ID')}</td>
        </tr>`).join('');

  const adminPanel = isAdmin ? `
    <div class="card" style="grid-column:1/-1">
      <div class="card-header">
        <div class="card-title">${L('Admin — Invoice Menunggu Persetujuan', 'Admin — Invoices Awaiting Approval')}</div>
        <button class="btn btn-sm" data-action="refreshAdminInvoices">Refresh</button>
      </div>
      <div id="adminInvoiceTable">
        ${renderAdminInvoices(adminInvoices, formatRp, planBadge)}
      </div>
    </div>` : '';

  const bankSettings = isAdmin ? `
    <div class="card" style="grid-column:1/-1">
      <div class="card-header">
        <div class="card-title">${L('Pengaturan Pembayaran & QRIS Dinamis', 'Payment & Dynamic QRIS Settings')}</div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin-bottom:14px">
        <div class="form-group">
          <label class="form-label">${L('Nama Bank / E-Wallet', 'Bank / E-Wallet Name')}</label>
          <input class="input" id="bill-bank-name" value="${escapeHtml(bank.bank_name || '')}" placeholder="DANA / BCA / Mandiri">
        </div>
        <div class="form-group">
          <label class="form-label">${L('Nomor Rekening / Akun', 'Account Number')}</label>
          <input class="input input-mono" id="bill-bank-account" value="${escapeHtml(bank.bank_account || '')}" placeholder="0895332008770 / 1234567890">
        </div>
        <div class="form-group">
          <label class="form-label">${L('Nama Pemilik Akun', 'Account Holder Name')}</label>
          <input class="input" id="bill-account-name" value="${escapeHtml(bank.account_name || '')}" placeholder="${L('Nama Anda', 'Your Name')}">
        </div>
        <div class="form-group">
          <label class="form-label">${L('WhatsApp Konfirmasi', 'WhatsApp Confirmation')} <span class="text-muted text-sm">${L('(opsional)', '(optional)')}</span></label>
          <input class="input input-mono" id="bill-whatsapp" value="${escapeHtml(bank.whatsapp || '')}" placeholder="62895332008770">
        </div>
      </div>

      <div style="border-top:1px solid var(--border);padding-top:16px;margin-top:12px">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px">
          <div>
            <div style="font-weight:700;font-size:14px;color:var(--text-main)">${L('Integrasi QRIS Dinamis (EMVCo MPM)', 'Dynamic QRIS Integration')}</div>
            <div class="text-sm text-muted">${L('Otomatis mengubah QRIS statis menjadi QRIS dinamis dengan nominal tagihan persis (+kode unik).', 'Automatically generates dynamic QRIS with exact invoice amount (+unique code).')}</div>
          </div>
          <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:13px;font-weight:600">
            <input type="checkbox" id="bill-qris-active" ${bank.qris_active ? 'checked' : ''} style="width:18px;height:18px;accent-color:#10b981;cursor:pointer">
            <span>${L('Aktifkan QRIS', 'Enable QRIS')}</span>
          </label>
        </div>

        <div class="form-group" style="margin-bottom:12px">
          <label class="form-label">${L('Master String QRIS Statis (Payload EMVCo)', 'Static QRIS Master String')} <span class="text-muted text-sm">(000201...)</span></label>
          <textarea class="input input-mono" id="bill-qris-payload" rows="2" style="font-size:12px;resize:vertical" placeholder="00020101021126590014ID.LINKAJA.WWW... (Salin dari QR DANA Bisnis/BCA)">${escapeHtml(bank.qris_payload || '')}</textarea>
          <div class="text-sm text-muted" style="margin-top:4px">
            ${L('String payload QRIS statis Anda. Flowra akan menyisipkan nominal tagihan persis secara dinamis agar pengguna tidak perlu input manual.', 'Your static QRIS payload string. Flowra injects exact amount dynamically.')}
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">${L('Email Admin (Tanya Admin / Bantuan)', 'Admin Support Email')}</label>
          <input class="input" id="bill-admin-email" value="${escapeHtml(bank.admin_email || '')}" placeholder="admin@example.com">
          <div class="text-sm text-muted" style="margin-top:4px">
            ${L('Alamat email tujuan saat pengguna memilih opsi "Tanya Admin lewat Email" di modal pembayaran.', 'Recipient email when users choose "Ask Admin via Email" option.')}
          </div>
        </div>
      </div>

      <button class="btn btn-primary mt-12" data-action="saveBillingSettings">${L('Simpan Pengaturan Pembayaran & QRIS', 'Save Payment & QRIS Settings')}</button>
    </div>` : '';

  // Sisa hari sampai reset kuota: pakai siklus akun-spesifik 30 hari dari backend
  // (me.period.days_until_reset) — akurat, bukan tebakan kalender bulan.
  const daysUntilReset = (me.period && typeof me.period.days_until_reset === 'number')
    ? me.period.days_until_reset
    : (() => { const n = new Date(); return Math.ceil((new Date(n.getFullYear(), n.getMonth() + 1, 1) - n) / 86400000); })();
  const cycleHint = me.plan !== 'free' && me.plan_expires_at
    ? L('Penggunaan paket reset bersamaan saat masa plan berakhir.', 'Paid plan usage resets when the plan expires.')
    : L('Penggunaan Free reset setiap 30 hari dari tanggal akun dibuat.', 'Free usage resets every 30 days from account creation.');

  root.innerHTML = `
    <div class="page-fade">
    <div class="page-head">
      <div class="page-head-text">
        <h2>${B_GEM}<span>${L('Billing & Langganan', 'Billing & Subscription')}</span></h2>
        <p>${L('Kelola plan langganan, pantau kuota, dan lihat riwayat pembayaran Anda.', 'Manage your subscription plan, monitor quota, and view payment history.')}</p>
      </div>
    </div>

    <div class="grid-2" style="gap:20px">
      <!-- Status Plan Aktif -->
      <div class="card plan-status-card" style="grid-column:1/-1">
        <div class="ps-top">
          <div class="ps-top-left">
            <div class="ps-top-title">${B_GEM}<span>${L('Status Plan Aktif', 'Active Plan Status')}</span></div>
            ${planBadge(me.plan || 'free')}
          </div>
          ${expiryText ? `<div class="ps-expiry">${expiryText}</div>` : ''}
        </div>

        <div class="ps-grid">
          <div class="ps-col">
            <div class="ps-section-head">
              <span class="ps-section-label">${L('Penggunaan Periode Ini', 'Usage This Period')}${me.month ? ` <span class="ps-period">(${me.month})</span>` : ''}</span>
              <span class="ps-reset">${PS_ICONS.reset}${L(`Reset dalam ${daysUntilReset} hari`, `Resets in ${daysUntilReset} days`)}</span>
            </div>
            <div class="text-sm text-muted" style="margin:-4px 0 12px">${cycleHint}</div>
            <div class="ps-usage-grid">
              ${usageBar(usage.uploads || 0, planCfg.uploads ?? 0, PS_ICONS.upload, L('Upload Video', 'Video Upload'), 'video', 'videos')}
              ${usageBar(usage.ai_generates || 0, planCfg.ai ?? 0, PS_ICONS.ai, L('AI Generate', 'AI Generate'), 'kali', 'runs')}
              ${usageBar(usage.ai_images || 0, planCfg.ai_images ?? 0, PS_ICONS.image, L('AI Background Image', 'AI Background Images'), 'gambar', 'images')}
               ${usageBar(usage.tiktok_imports || 0, planCfg.tiktok ?? 0, PS_ICONS.tiktok, L('Import TikTok', 'TikTok Import'), 'impor', 'imports')}
               ${usageBar(usage.lyrics_videos || 0, planCfg.lyrics_videos ?? 0, PS_ICONS.lyrics, L('Lyrics Video', 'Lyrics Video'), 'video', 'videos')}
              ${(commentQuota.limit && (commentQuota.limit > 0 || commentQuota.limit === -1)) ? usageBar(commentQuota.used || 0, commentQuota.limit, PS_ICONS.comment, L('Balas Komentar (Hari ini)', 'Comment Reply (Today)'), 'komentar/hari', 'comments/day') : ''}
            </div>
          </div>

          <div class="ps-col">
            <div class="ps-section-head">
              <span class="ps-section-label">${L('Fitur Paket', 'Plan Features')}</span>
            </div>
            <div class="ps-feats">
              ${psFeat(PS_ICONS.channel, L('Channel', 'Channels'), limitLabel(planCfg.channels ?? 0))}
              ${psFeat(PS_ICONS.library, L('File Library', 'Library Files'), limitLabel(planCfg.library ?? 0))}
              ${psFeat(PS_ICONS.calendar, L('Penjadwalan', 'Scheduling'), psBool(planCfg.scheduling, L))}
              ${psFeat(PS_ICONS.key, L('API Key', 'API Keys'), limitLabel(planCfg.api_keys ?? 0))}
               ${psFeat(PS_ICONS.webhook, L('Webhook', 'Webhook'), psBool(planCfg.webhooks, L))}
               ${psFeat(PS_ICONS.image, L('AI Background Image', 'AI Background Images'), `${limitLabel(planCfg.ai_images ?? 0)} ${L('gambar/bulan', 'images/mo')}`)}
               ${psFeat(PS_ICONS.lyrics, L('Lyrics Video', 'Lyrics Video'), `${limitLabel(planCfg.lyrics_videos ?? 0)} ${L('video/bulan', 'videos/mo')}`)}
              ${psFeat(PS_ICONS.comment, L('Balas Komentar', 'Comment Reply'), (planCfg.comments_per_day > 0 || commentQuota.limit === -1) ? (commentQuota.limit === -1 ? L('Tak terbatas (Admin)', 'Unlimited (Admin)') : `${planCfg.comments_per_day} ${L('/hari (Reset 14:00 WIB)', '/day (Reset 14:00 WIB)')}`) : psBool(false, L))}
            </div>
          </div>
        </div>
      </div>

      ${pendingBox}

      <!-- Pilihan Plan -->
      <div style="grid-column:1/-1">
        <div style="margin-top:16px; margin-bottom:14px">
          <h2 style="font-size: 18px; font-weight: 700; color: var(--text-main);">${L('Pilihan Paket', 'Plan Options')}</h2>
        </div>
        <div class="plan-grid">
          ${planCards}
        </div>
      </div>

      <!-- Riwayat Invoice -->
      <div class="card data-panel" style="grid-column:1/-1">
        <div class="card-header" style="padding:16px 18px"><div class="card-title">${L('Riwayat Invoice', 'Invoice History')}</div></div>
        <div class="data-scroll">
          <table class="data-table">
            <thead><tr>
              <th>${L('ID Invoice', 'Invoice ID')}</th><th>${L('Plan', 'Plan')}</th><th>${L('Total', 'Total')}</th><th>${L('Status', 'Status')}</th><th>${L('Tanggal', 'Date')}</th>
            </tr></thead>
            <tbody id="invoiceTableBody">${invoiceRows}</tbody>
          </table>
        </div>
      </div>

      ${bankSettings}
      ${adminPanel}
    </div>

    <!-- Modal pembayaran -->
    <div id="paymentModalRoot"></div>
    </div>
  `;
  if (window.applyTranslations) window.applyTranslations();

  registerAction('startUpgrade', async (planKey) => {
    if (!bank.bank_account) {
      toast(window.L('Admin belum mengatur rekening pembayaran. Hubungi admin.', 'Admin has not set up a payment account. Please contact admin.'), 'error');
      return;
    }
    if (!(await confirmDialog(window.L(`Upgrade ke plan ${plans[planKey]?.name}? Invoice akan dibuat.`, `Upgrade to ${plans[planKey]?.name} plan? An invoice will be created.`), { title: window.L('Konfirmasi Upgrade', 'Confirm Upgrade') }))) return;
    try {
      const result = await api('/billing/invoice', { method: 'POST', body: { plan: planKey } });
      showPaymentModal(result.invoice, result.bank, plans, formatRp);
      window.BillingView();
    } catch (e) {
      toast(window.L('Gagal membuat invoice: ', 'Failed to create invoice: ') + e.message, 'error');
    }
  });

  registerAction('showPaymentDetail', async (id) => {
    const inv = invoices.find(i => i.id === id) || me.pendingInvoice;
    if (!inv) return toast(window.L('Invoice tidak ditemukan', 'Invoice not found'), 'error');
    showPaymentModal(inv, bank, plans, formatRp);
  });

  registerAction('cancelInvoice', async (id) => {
    if (!(await confirmDialog(window.L('Batalkan invoice ini?', 'Cancel this invoice?'), { title: window.L('Batal Invoice', 'Cancel Invoice'), danger: true }))) return;
    try {
      await api(`/billing/invoices/${id}/cancel`, { method: 'POST' });
      toast(window.L('Invoice dibatalkan', 'Invoice cancelled'), 'success');
      setTimeout(() => window.BillingView(), 600);
    } catch (e) {
      toast(e.message, 'error');
    }
  });

  registerAction('saveBillingSettings', async () => {
    try {
      const qrisActive = document.getElementById('bill-qris-active')?.checked ?? true;
      const qrisPayload = document.getElementById('bill-qris-payload')?.value.trim() || '';
      const adminEmail = document.getElementById('bill-admin-email')?.value.trim() || '';
      await api('/billing/settings', {
        method: 'PUT',
        body: {
          billing_bank_name: document.getElementById('bill-bank-name').value.trim(),
          billing_bank_account: document.getElementById('bill-bank-account').value.trim(),
          billing_account_name: document.getElementById('bill-account-name').value.trim(),
          billing_whatsapp: document.getElementById('bill-whatsapp').value.trim(),
          billing_qris_active: qrisActive,
          billing_qris_payload: qrisPayload,
          billing_admin_email: adminEmail
        }
      });
      toast(window.L('Pengaturan pembayaran & QRIS disimpan', 'Payment & QRIS settings saved'), 'success');
      setTimeout(() => window.BillingView(), 600);
    } catch (e) {
      toast(e.message, 'error');
    }
  });

  registerAction('refreshAdminInvoices', async () => {
    try {
      const fresh = await api('/billing/invoices/all?status=pending');
      document.getElementById('adminInvoiceTable').innerHTML = renderAdminInvoices(fresh, formatRp, planBadge);
    } catch (e) { toast(e.message, 'error'); }
  });

  registerAction('approveInvoice', async (id) => {
    const notes = (await promptDialog(window.L('Catatan persetujuan (opsional):', 'Approval notes (optional):'), { title: window.L('Approve Invoice', 'Approve Invoice') })) ?? '';
    try {
      await api(`/billing/invoices/${id}/approve`, { method: 'POST', body: { notes, duration_days: 30 } });
      toast(window.L('Invoice disetujui & plan aktif!', 'Invoice approved & plan activated!'), 'success');
      const fresh = await api('/billing/invoices/all?status=pending');
      document.getElementById('adminInvoiceTable').innerHTML = renderAdminInvoices(fresh, formatRp, planBadge);
    } catch (e) { toast(e.message, 'error'); }
  });

  registerAction('rejectInvoice', async (id) => {
    const notes = await promptDialog(window.L('Alasan penolakan:', 'Rejection reason:'), { title: window.L('Tolak Invoice', 'Reject Invoice') });
    if (notes === null) return;
    try {
      await api(`/billing/invoices/${id}/reject`, { method: 'POST', body: { notes } });
      toast(window.L('Invoice ditolak', 'Invoice rejected'), 'success');
      const fresh = await api('/billing/invoices/all?status=pending');
      document.getElementById('adminInvoiceTable').innerHTML = renderAdminInvoices(fresh, formatRp, planBadge);
    } catch (e) { toast(e.message, 'error'); }
  });
};

// ===== Helper: Render tabel admin invoice =====
function renderAdminInvoices(list, formatRp, planBadge) {
  const en = window.currentLang === 'en';
  const Lx = (id, enStr) => en ? enStr : id;
  if (!list || list.length === 0) {
    return `<div class="text-sm text-muted text-center p-16">${Lx('Tidak ada invoice pending', 'No pending invoices')}</div>`;
  }
  return `
    <div class="data-scroll">
      <table class="data-table">
        <thead><tr>
          <th>ID</th><th>${Lx('User', 'User')}</th><th>${Lx('Plan', 'Plan')}</th><th>${Lx('Total Transfer', 'Total Transfer')}</th><th>${Lx('Kode Unik', 'Unique Code')}</th><th>${Lx('Dibuat', 'Created')}</th><th>${Lx('Aksi', 'Actions')}</th>
        </tr></thead>
        <tbody>
          ${list.map(inv => `
            <tr style="white-space:nowrap;">
              <td style="white-space:nowrap;"><code style="font-size:12px;font-family:monospace;">${escapeHtml(inv.id)}</code></td>
              <td style="white-space:nowrap;"><div style="font-weight:500;">${escapeHtml(inv.username)}</div><div class="text-sm text-muted">${escapeHtml(inv.email || '')}</div></td>
              <td style="white-space:nowrap;">${planBadge(inv.plan)}</td>
              <td style="white-space:nowrap;"><b style="color:#10b981">${formatRp(inv.total_amount)}</b></td>
              <td style="white-space:nowrap;"><span style="color:#f59e0b;font-weight:700">+${inv.unique_code}</span></td>
              <td style="white-space:nowrap;font-size:12px;color:var(--text-muted)">${new Date(inv.created_at * 1000).toLocaleString(window.currentLang === 'en' ? 'en-US' : 'id-ID')}</td>
              <td style="white-space:nowrap;">
                <div class="flex gap-6" style="white-space:nowrap;">
                  <button class="btn btn-sm btn-primary" data-action="approveInvoice" data-id="${escapeHtml(inv.id)}" style="display:inline-flex;align-items:center;gap:4px;">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                    <span>Approve</span>
                  </button>
                  <button class="btn btn-sm" style="color:#ef4444;border-color:#ef444444;display:inline-flex;align-items:center;gap:4px;" data-action="rejectInvoice" data-id="${escapeHtml(inv.id)}">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                    <span>Tolak</span>
                  </button>
                </div>
              </td>
            </tr>`).join('')}
        </tbody>
      </table>
    </div>`;
}

// ===== Helper: Modal detail pembayaran dengan QRIS Dinamis, Transfer Manual & Tanya Admin =====
function showPaymentModal(inv, bank, plans, formatRp) {
  const en = window.currentLang === 'en';
  const Lx = (id, enStr) => en ? enStr : id;
  const planName = plans[inv.plan]?.name || inv.plan;
  const isQrisActive = bank.qris_active !== false;

  const modalContent = `
    <div id="paymentModalContainer_${escapeHtml(inv.id)}" style="min-width:320px;max-width:440px;margin:0 auto">
      <!-- Total Ringkasan -->
      <div style="text-align:center;margin-bottom:16px">
        <div style="font-size:11px;color:var(--text-muted);font-weight:700;letter-spacing:0.5px;text-transform:uppercase;margin-bottom:2px">${Lx('TOTAL TRANSFER PERSIS', 'EXACT TRANSFER TOTAL')}</div>
        <div style="font-size:32px;font-weight:800;color:#10b981;letter-spacing:-0.5px">${formatRp(inv.total_amount)}</div>
        <div style="font-size:12px;color:var(--text-muted);margin-top:2px">
          ${Lx('Harga Plan:', 'Plan Price:')} ${formatRp(inv.amount)} + ${Lx('Kode Unik:', 'Unique Code:')} <b style="color:#f59e0b;font-weight:700">+${inv.unique_code}</b>
        </div>
      </div>

      <!-- Tab Navigasi -->
      <div style="display:flex;gap:4px;background:var(--bg-input);padding:4px;border-radius:var(--radius-sm);margin-bottom:14px;border:1px solid var(--border)">
        <button type="button" class="btn-pay-tab ${isQrisActive ? 'active' : ''}" data-pay-tab="qris" style="flex:1;padding:7px 8px;font-size:12px;font-weight:600;border:none;border-radius:6px;background:${isQrisActive ? 'var(--bg-card)' : 'transparent'};color:${isQrisActive ? 'var(--text-main)' : 'var(--text-muted)'};cursor:pointer;display:flex;align-items:center;justify-content:center;gap:5px;transition:all .15s">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="8" height="8" x="3" y="3" rx="1"/><rect width="8" height="8" x="13" y="3" rx="1"/><rect width="8" height="8" x="3" y="13" rx="1"/><path d="M14 14h.01"/><path d="M17 14h3"/><path d="M14 17v3"/><path d="M17 17h.01"/><path d="M20 20h.01"/></svg>
          <span>QRIS</span>
        </button>
        <button type="button" class="btn-pay-tab ${!isQrisActive ? 'active' : ''}" data-pay-tab="manual" style="flex:1;padding:7px 8px;font-size:12px;font-weight:600;border:none;border-radius:6px;background:${!isQrisActive ? 'var(--bg-card)' : 'transparent'};color:${!isQrisActive ? 'var(--text-main)' : 'var(--text-muted)'};cursor:pointer;display:flex;align-items:center;justify-content:center;gap:5px;transition:all .15s">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="20" height="14" x="2" y="5" rx="2"/><line x1="2" x2="22" y1="10" y2="10"/></svg>
          <span>${Lx('Transfer', 'Transfer')}</span>
        </button>
        <button type="button" class="btn-pay-tab" data-pay-tab="email" style="flex:1;padding:7px 8px;font-size:12px;font-weight:600;border:none;border-radius:6px;background:transparent;color:var(--text-muted);cursor:pointer;display:flex;align-items:center;justify-content:center;gap:5px;transition:all .15s">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>
          <span>${Lx('Tanya Admin', 'Email Support')}</span>
        </button>
      </div>

      <!-- Tab 1: QRIS Dinamis -->
      <div id="tabContentQris" style="display:${isQrisActive ? 'block' : 'none'}">
        <div style="background:#ffffff;border:1px solid var(--border);border-radius:var(--radius);padding:14px;text-align:center;margin-bottom:12px;box-shadow:0 4px 12px rgba(0,0,0,0.06)">
          <div id="qrisContainer_${escapeHtml(inv.id)}" style="min-height:220px;display:flex;flex-direction:column;align-items:center;justify-content:center">
            <div class="page-loading" style="color:#64748b;font-size:12px">${Lx('Membuat QRIS Dinamis...', 'Generating Dynamic QRIS...')}</div>
          </div>
          <div style="color:#0f172a;font-size:13px;font-weight:700;margin-top:6px">QRIS Standar Bank Indonesia (EMVCo)</div>
          <div style="color:#64748b;font-size:11px;margin-top:2px">
            ${Lx('Nominal otomatis terkunci pas:', 'Amount locked automatically:')} <b style="color:#0f172a">${formatRp(inv.total_amount)}</b>
          </div>
        </div>

        <div style="display:flex;flex-wrap:wrap;justify-content:center;gap:4px;margin-bottom:12px">
          ${['BCA', 'Mandiri', 'BRI', 'BNI', 'DANA', 'GoPay', 'OVO', 'ShopeePay'].map(n => `
            <span style="background:var(--bg-input);border:1px solid var(--border);font-size:10px;font-weight:600;padding:2px 7px;border-radius:4px;color:var(--text-muted)">${n}</span>
          `).join('')}
        </div>

        <div style="display:flex;align-items:center;justify-content:center;gap:6px;background:#10b98111;border:1px solid #10b98133;padding:8px 12px;border-radius:8px;margin-bottom:12px;font-size:11px;color:#10b981">
          <span style="width:7px;height:7px;border-radius:50%;background:#10b981;display:inline-block"></span>
          <span>${Lx('Scan QR di atas. Paket otomatis aktif instan setelah pembayaran terdeteksi.', 'Scan the QR above. Plan activates automatically right after detection.')}</span>
        </div>
      </div>

      <!-- Tab 2: Transfer Manual -->
      <div id="tabContentManual" style="display:${!isQrisActive ? 'block' : 'none'}">
        <div style="background:var(--bg-input);border:1px solid var(--border);border-radius:var(--radius);padding:14px;margin-bottom:12px">
          <div class="text-sm text-muted mb-6">${Lx('REKENING / E-WALLET TUJUAN', 'DESTINATION ACCOUNT')}</div>
          <div style="font-size:15px;font-weight:700">${escapeHtml(bank.bank_name || 'DANA')}</div>
          <div style="display:flex;align-items:center;justify-content:space-between;margin:4px 0">
            <div style="font-size:20px;font-weight:800;font-family:monospace;letter-spacing:1px">${escapeHtml(bank.bank_account || '-')}</div>
            <button type="button" class="btn btn-sm" id="btnCopyAccNum" style="padding:4px 8px;font-size:11px">📋 ${Lx('Salin', 'Copy')}</button>
          </div>
          <div style="color:var(--text-muted);font-size:12px">${escapeHtml(bank.account_name || '-')}</div>
        </div>

        <div class="text-sm" style="background:#f59e0b11;border:1px solid #f59e0b44;padding:10px 12px;border-radius:var(--radius-sm);margin-bottom:12px;font-size:11px;line-height:1.4">
          <b>${Lx('Penting:', 'Important:')}</b> ${Lx('Transfer dengan nominal PERSIS', 'Transfer the EXACT amount')} <b>${formatRp(inv.total_amount)}</b> ${Lx('(termasuk kode unik', '(including unique code')} <b style="color:#f59e0b">+${inv.unique_code}</b>) ${Lx('agar auto-approve bekerja.', 'for auto-approval to match.')}
        </div>

        ${bank.whatsapp ? `
          <a href="https://wa.me/${escapeHtml(bank.whatsapp)}?text=${encodeURIComponent(`Halo Admin, saya konfirmasi transfer untuk Invoice #${inv.id} (${planName}) sejumlah ${formatRp(inv.total_amount)}.`)}"
              target="_blank" rel="noopener noreferrer" class="btn btn-primary" style="width:100%;margin-top:4px;text-decoration:none;display:flex;align-items:center;justify-content:center;gap:6px;font-size:12px;padding:8px 12px">
            💬 ${Lx('Konfirmasi via WhatsApp', 'Confirm via WhatsApp')}
          </a>` : ''}
      </div>

      <!-- Tab 3: Tanya Admin via Email -->
      <div id="tabContentEmail" style="display:none">
        <div style="background:var(--bg-input);border:1px solid var(--border);border-radius:var(--radius);padding:14px;margin-bottom:12px">
          <div style="font-weight:700;font-size:13px;margin-bottom:4px">${Lx('Bantuan Pembayaran & Verifikasi Manual', 'Payment Support & Manual Help')}</div>
          <p class="text-sm text-muted" style="margin:0 0 10px;font-size:11px;line-height:1.4">
            ${Lx('Butuh bantuan pembayaran, invoice khusus perusahaan, atau konfirmasi bukti transfer via email? Hubungi admin resmi kami:', 'Need assistance, corporate invoice, or want to send transfer receipt via email? Contact our administrator:')}
          </p>
          <div style="display:flex;align-items:center;justify-content:space-between;background:var(--bg-card);border:1px solid var(--border);padding:8px 10px;border-radius:6px">
            <code style="font-size:12px;color:var(--text-main);font-weight:600">${escapeHtml(bank.admin_email || 'admin@example.com')}</code>
            <button type="button" class="btn btn-sm" id="btnCopyAdminEmail" style="padding:3px 7px;font-size:10px">📋 ${Lx('Salin', 'Copy')}</button>
          </div>
        </div>

        <a href="mailto:${escapeHtml(bank.admin_email || 'admin@example.com')}?subject=${encodeURIComponent(`[Flowra] Pertanyaan Pembayaran Invoice #${inv.id} (${planName})`)}&body=${encodeURIComponent(`Halo Admin Flowra,\n\nSaya ingin bertanya / konfirmasi terkait invoice pembayaran:\n- ID Invoice: ${inv.id}\n- Paket: ${planName}\n- Total: ${formatRp(inv.total_amount)}\n\nPesan / Kendala:\n\n\nTerima kasih.`)}"
            class="btn btn-primary" style="width:100%;text-decoration:none;display:flex;align-items:center;justify-content:center;gap:6px;font-size:12px;padding:8px 12px">
          ✉️ ${Lx('Kirim Email ke Admin', 'Send Email to Admin')}
        </a>
      </div>

      <!-- Footer Info -->
      <div style="margin-top:14px;padding-top:10px;border-top:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;font-size:11px;color:var(--text-muted)">
        <div>ID: <code style="font-family:monospace">${escapeHtml(inv.id)}</code></div>
        <div>${Lx('Kedaluwarsa:', 'Expires:')} ${new Date((inv.expires_at || 0) * 1000).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'})} WIB</div>
      </div>
    </div>
  `;

  const overlay = showModal(`${Lx('Pembayaran Paket', 'Plan Payment')} — ${escapeHtml(planName)}`, modalContent);

  // Tab switching handler
  const tabs = overlay.querySelectorAll('.btn-pay-tab');
  const paneQris = overlay.querySelector('#tabContentQris');
  const paneManual = overlay.querySelector('#tabContentManual');
  const paneEmail = overlay.querySelector('#tabContentEmail');

  tabs.forEach(btn => {
    btn.addEventListener('click', () => {
      tabs.forEach(b => {
        b.style.background = 'transparent';
        b.style.color = 'var(--text-muted)';
      });
      btn.style.background = 'var(--bg-card)';
      btn.style.color = 'var(--text-main)';

      const tab = btn.dataset.payTab;
      if (paneQris) paneQris.style.display = tab === 'qris' ? 'block' : 'none';
      if (paneManual) paneManual.style.display = tab === 'manual' ? 'block' : 'none';
      if (paneEmail) paneEmail.style.display = tab === 'email' ? 'block' : 'none';
    });
  });

  // Copy helper
  overlay.querySelector('#btnCopyAccNum')?.addEventListener('click', () => {
    navigator.clipboard.writeText(bank.bank_account || '');
    toast(window.L('Nomor rekening disalin!', 'Account number copied!'), 'success');
  });
  overlay.querySelector('#btnCopyAdminEmail')?.addEventListener('click', () => {
    navigator.clipboard.writeText(bank.admin_email || 'admin@example.com');
    toast(window.L('Email admin disalin!', 'Admin email copied!'), 'success');
  });

  // Load Dynamic QRIS image
  const qrisContainer = overlay.querySelector(`#qrisContainer_${inv.id}`);
  const renderQrisImage = (imgSrc, rawString) => {
    if (!qrisContainer) return;
    qrisContainer.innerHTML = `
      <img src="${imgSrc}" style="max-width:220px;width:100%;height:auto;border-radius:6px;display:block;margin:0 auto" alt="QRIS Dinamis Flowra">
      ${rawString ? `
        <div style="margin-top:8px;display:flex;gap:6px">
          <button type="button" class="btn btn-sm" id="btnCopyQrisPayload" style="font-size:10px;padding:3px 8px">${Lx('Salin String QRIS', 'Copy QR String')}</button>
          <a href="${imgSrc}" download="flowra-qris-${inv.id}.png" class="btn btn-sm" style="font-size:10px;padding:3px 8px;text-decoration:none">${Lx('Unduh QR', 'Download QR')}</a>
        </div>
      ` : ''}
    `;
    qrisContainer.querySelector('#btnCopyQrisPayload')?.addEventListener('click', () => {
      navigator.clipboard.writeText(rawString);
      toast(window.L('String QRIS disalin!', 'QRIS string copied!'), 'success');
    });
  };

  if (inv.qris && inv.qris.image) {
    renderQrisImage(inv.qris.image, inv.qris.string);
  } else {
    api(`/billing/invoices/${inv.id}/qris`).then(res => {
      if (res && res.available && res.image) {
        renderQrisImage(res.image, res.string);
      } else {
        if (qrisContainer) {
          qrisContainer.innerHTML = `
            <div style="padding:24px 12px;color:var(--text-muted);font-size:12px;text-align:center">
              ${Lx('QRIS belum diaktifkan oleh admin. Silakan gunakan metode <b>Transfer Manual</b>.', 'QRIS not configured yet. Please use <b>Manual Transfer</b> tab.')}
            </div>
          `;
        }
      }
    }).catch(err => {
      if (qrisContainer) {
        qrisContainer.innerHTML = `<div style="color:#ef4444;font-size:12px;padding:16px">${escapeHtml(err.message)}</div>`;
      }
    });
  }

  // Real-time Auto-Approval Polling
  let pollTimer = setInterval(async () => {
    try {
      const res = await api(`/billing/invoices/${inv.id}/status`);
      if (res && res.status === 'paid') {
        clearInterval(pollTimer);
        pollTimer = null;
        const rootContainer = document.getElementById(`paymentModalContainer_${inv.id}`);
        if (rootContainer) {
          rootContainer.innerHTML = `
            <div style="text-align:center;padding:24px 12px">
              <div style="width:60px;height:60px;border-radius:50%;background:#10b98122;color:#10b981;display:flex;align-items:center;justify-content:center;margin:0 auto 14px;border:2px solid #10b981">
                <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>
              </div>
              <div style="font-size:20px;font-weight:800;color:var(--text-main);margin-bottom:4px">
                ${Lx('Pembayaran Diterima & Berhasil!', 'Payment Confirmed!')}
              </div>
              <div style="font-size:13px;color:var(--text-muted);margin-bottom:20px;line-height:1.5">
                ${Lx(`Paket <b>${escapeHtml(planName)}</b> telah aktif secara otomatis di akun Anda. Fitur dan kuota Anda telah diperbarui.`, `Plan <b>${escapeHtml(planName)}</b> is now active.`)}
              </div>
              <button type="button" class="btn btn-primary" id="btnFinishPayment" style="width:100%;max-width:200px;margin:0 auto">
                ${Lx('Mulai Berkarya', 'Get Started')}
              </button>
            </div>
          `;
          rootContainer.querySelector('#btnFinishPayment')?.addEventListener('click', () => {
            closeModal();
            window.BillingView();
          });
        }
      }
    } catch (_) {}
  }, 3000);

  // Bersihkan polling timer saat modal ditutup
  overlay.addEventListener('click', (e) => {
    if (e.target.dataset.close !== undefined && pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  });
}
