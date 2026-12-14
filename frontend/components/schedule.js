// Schedule view — manual & smart scheduling with drag reorder
const S_ICONS = {
  calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>',
  zap: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
  gem: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12l4 6-10 13L2 9Z"/><path d="M11 3 8 9l4 13 4-13-3-6"/><path d="M2 9h20"/></svg>'
};
window.ScheduleView = async function() {
  const L = window.L;
  const view = document.getElementById('view');
  const user = JSON.parse(localStorage.getItem('flowra_user') || '{}');
  const userPlan = user.plan || 'free';
  const isAdmin = window.hasAdminAccess ? window.hasAdminAccess(user) : (user.role === 'admin' || user.role === 'super_admin');

  if (!isAdmin && userPlan === 'free') {
    view.innerHTML = `
      <div class="card locked-card page-fade">
        <div class="lock-ic">${S_ICONS.lock}</div>
        <h3>${L('Fitur Terkunci', 'Feature Locked')}</h3>
        <p>
          ${L('Fitur', 'The')} <strong>${L('Penjadwalan Otomatis', 'Auto Scheduling')}</strong> ${L('tersedia mulai paket', 'feature is available from the')} <strong>Starter</strong> ${L('ke atas.', 'plan and above.')}
          ${L('Upgrade untuk mengatur jadwal upload otomatis, smart schedule, dan distribusi batch.', 'Upgrade to set automatic upload schedules, smart schedule, and batch distribution.')}
        </p>
        <a href="billing" data-spa class="btn btn-primary" style="text-decoration:none;display:inline-flex;align-items:center;gap:8px;font-weight:700;">
          ${S_ICONS.gem}<span>${L('Lihat Paket & Upgrade', 'View Plans & Upgrade')}</span>
        </a>
      </div>
    `;
    return;
  }

  view.innerHTML = `
    <div class="page-fade">
      <div class="page-head">
        <div class="page-head-text">
          <h2>${S_ICONS.calendar}<span>${L('Jadwal', 'Schedule')}</span></h2>
          <p>${L('Atur waktu upload video secara manual maupun otomatis dengan smart schedule.', 'Set video upload times manually or automatically with smart schedule.')}</p>
        </div>
        <div class="server-clock" title="${L('Waktu server (WIB) yang dipakai untuk penjadwalan', 'Server time (WIB) used for scheduling')}">
          ${S_ICONS.clock}<span id="serverClock">--:--:--</span> <span class="server-clock-tz">WIB</span>
        </div>
      </div>

      <!-- Manual schedule -->
      <div class="card mb-24">
        <div class="card-header">
          <div class="card-title">${S_ICONS.clock}<span>${L('Jadwal Manual (Per Video)', 'Manual Schedule (Per Video)')}</span></div>
        </div>
        <div class="sched-manual-grid">
          <div class="form-group">
            <label class="form-label">${L('Task', 'Task')}</label>
            <select class="select" id="manualTaskSelect">
              <option value="" disabled selected>${L('— Pilih task —', '— Select task —')}</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">${L('Tanggal & jam', 'Date & time')} <span class="text-muted text-sm">${L('(WIB)', '(WIB)')}</span></label>
            <input type="datetime-local" class="input" id="manualDate">
          </div>
          <div class="form-group sched-manual-btn">
            <button class="btn btn-primary" data-action="setManualSchedule">${L('Set Jadwal', 'Set Schedule')}</button>
          </div>
        </div>
      </div>

      <!-- Smart schedule -->
      <div class="card">
        <div class="card-header">
          <div class="card-title">${S_ICONS.zap}<span>Smart Schedule (Auto-Distribute)</span></div>
        </div>
        <div class="sched-smart-grid">
          <div class="sched-config">
            <div class="form-group">
              <label class="form-label">${L('Batch', 'Batch')}</label>
              <select class="select" id="batchSelect">
                <option value="" disabled selected>${L('— Pilih batch —', '— Select batch —')}</option>
              </select>
            </div>
            <div class="grid-2">
              <div class="form-group">
                <label class="form-label">${L('Mulai dari', 'Start from')}</label>
                <input type="date" class="input" id="schedStart">
              </div>
              <div class="form-group">
                <label class="form-label">${L('Jam upload', 'Upload time')}</label>
                <input type="time" class="input" id="schedTime" value="15:00">
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">${L('Interval', 'Interval')}</label>
              <select class="select" id="schedInterval">
                <option value="" disabled selected>${L('— Pilih interval —', '— Select interval —')}</option>
                <option value="daily:1">${L('Setiap 1 hari', 'Every 1 day')}</option>
                <option value="daily:2">${L('Setiap 2 hari', 'Every 2 days')}</option>
                <option value="daily:3">${L('Setiap 3 hari', 'Every 3 days')}</option>
                <option value="twice_daily:1">${L('2x sehari', '2x per day')}</option>
                <option value="thrice_daily:1">${L('3x sehari', '3x per day')}</option>
                <option value="weekly_preset:mon_wed_fri">${L('Senin, Rabu, Jumat', 'Mon, Wed, Fri')}</option>
                <option value="weekly_preset:tue_thu">${L('Selasa, Kamis', 'Tue, Thu')}</option>
                <option value="weekly_preset:weekdays">${L('Senin–Jumat (weekdays)', 'Mon–Fri (weekdays)')}</option>
                <option value="weekly_preset:weekend">${L('Sabtu & Minggu (weekend)', 'Sat & Sun (weekend)')}</option>
                <option value="weekly:1">${L('1x seminggu', '1x per week')}</option>
                <option value="custom:1">Custom</option>
              </select>
            </div>
            <div class="form-group" id="customInterval" style="display:none">
              <label class="form-label">${L('Custom (setiap X hari)', 'Custom (every X days)')}</label>
              <input type="number" class="input" id="schedCustom" value="1" min="1">
            </div>
            <div class="form-group" id="slotsConfig" style="display:none">
              <label class="form-label">${L('Slot Jam (pisah koma)', 'Time Slots (comma separated)')}</label>
              <input class="input" id="schedSlots" value="10:00,18:00" placeholder="10:00,18:00">
            </div>
            <label class="check-item"><input type="checkbox" id="schedSkipWeekend"> <span>${L('Skip weekend', 'Skip weekend')}</span></label>
            <div class="form-group">
              <label class="form-label">${L('Skip tanggal tertentu', 'Skip specific dates')}</label>
              <div class="flex gap-8 flex-wrap">
                <input type="date" class="input" id="skipDatePicker" style="flex:1;min-width:150px">
                <button class="btn btn-sm" data-action="addSkipDate">${L('+ Tambah', '+ Add')}</button>
              </div>
              <div id="skipDatesList" class="flex gap-8 flex-wrap mt-8"></div>
            </div>
            <div class="flex gap-8 mt-8">
              <button class="btn" data-action="previewSchedule" style="flex:1">Preview</button>
              <button class="btn btn-primary" data-action="applySchedule" style="flex:1">${S_ICONS.calendar}<span>${L('Terapkan', 'Apply')}</span></button>
            </div>
          </div>
          <div class="sched-preview">
            <label class="form-label">${L('Preview Jadwal', 'Schedule Preview')} <span class="text-muted text-sm" style="font-weight:400">${L('(drag untuk reorder)', '(drag to reorder)')}</span></label>
            <div id="previewList" class="asset-list" style="background:var(--bg-input);border:1px solid var(--border);border-radius:var(--radius);min-height:220px;max-height:460px;padding:8px"></div>
          </div>
        </div>
      </div>
    </div>
  `;

  const tasks = await api('/tasks');
  const pendingTasks = tasks.filter(t => t.status === 'pending' || t.status === 'scheduled');
  const batches = [...new Set(tasks.map(t => t.batch_id).filter(Boolean))];
  const batchSel = document.getElementById('batchSelect');
  const manualSel = document.getElementById('manualTaskSelect');

  batches.forEach(b => {
    const count = tasks.filter(t => t.batch_id === b).length;
    batchSel.innerHTML += `<option value="${b}">${b} (${count} ${L('video', 'videos')})</option>`;
  });
  pendingTasks.forEach(t => {
    const name = t.source_path.split(/[\\\/]/).pop();
    manualSel.innerHTML += `<option value="${t.id}">${escapeHtml(name)}</option>`;
  });

  let skipDates = [];
  let sortableInstance = null;
  if (window.applyTranslations) window.applyTranslations();

  // Jam server (WIB) live — berhenti otomatis saat elemen tidak ada lagi (pindah view)
  (function tickServerClock() {
    const el = document.getElementById('serverClock');
    if (!el) return; // view sudah berganti
    const parts = new Intl.DateTimeFormat(window.currentLang === 'en' ? 'en-US' : 'id-ID', {
      hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZone: 'Asia/Jakarta'
    }).format(new Date());
    el.textContent = parts;
    setTimeout(tickServerClock, 1000);
  })();

  document.getElementById('schedInterval').addEventListener('change', (e) => {
    const val = e.target.value;
    document.getElementById('customInterval').style.display = val.startsWith('custom') ? 'block' : 'none';
    document.getElementById('slotsConfig').style.display = (val.startsWith('twice') || val.startsWith('thrice')) ? 'block' : 'none';
  });

  registerAction('addSkipDate', () => {
    const dp = document.getElementById('skipDatePicker');
    if (!dp.value) return toast(L('Pilih tanggal dulu', 'Select a date first'), 'warning');
    if (!skipDates.includes(dp.value)) {
      skipDates.push(dp.value);
      renderSkipDates();
    }
    dp.value = '';
  });

  function renderSkipDates() {
    const el = document.getElementById('skipDatesList');
    el.innerHTML = skipDates.map((d, i) =>
      `<span class="badge badge-pending">${d} <button class="btn btn-sm btn-icon btn-danger" data-action="removeSkipDate" data-id="${i}" style="padding:0 4px;font-size:10px">×</button></span>`
    ).join('');
  }

  registerAction('removeSkipDate', (id) => {
    skipDates.splice(parseInt(id, 10), 1);
    renderSkipDates();
  });

  registerAction('setManualSchedule', async () => {
    const taskId = document.getElementById('manualTaskSelect').value;
    const dateVal = document.getElementById('manualDate').value;
    if (!taskId) return toast(L('Pilih task dulu', 'Select a task first'), 'warning');
    if (!dateVal) return toast(L('Pilih tanggal dulu', 'Select a date first'), 'warning');
    const scheduledAt = wibLocalToUnix(dateVal);
    if (!scheduledAt) return toast(L('Tanggal tidak valid', 'Invalid date'), 'error');
    try {
      await api(`/schedule/manual/${taskId}`, { method: 'POST', body: { scheduledAt } });
      toast(L('Jadwal di-set', 'Schedule set'), 'success');
    } catch (e) { toast(e.message, 'error'); }
  });

  function getScheduleConfig() {
    const [intervalType, intervalValue] = document.getElementById('schedInterval').value.split(':');
    let slots = null;
    if (intervalType === 'twice_daily' || intervalType === 'thrice_daily') {
      const slotStr = document.getElementById('schedSlots').value.trim();
      slots = slotStr ? slotStr.split(',').map(s => s.trim()) : (intervalType === 'twice_daily' ? ['10:00', '18:00'] : ['10:00', '14:00', '18:00']);
    }
    const customVal = document.getElementById('schedCustom')?.value;
    return {
      batch_id: document.getElementById('batchSelect').value,
      startDate: document.getElementById('schedStart').value,
      uploadTime: document.getElementById('schedTime').value,
      intervalType,
      intervalValue: intervalType === 'custom' ? parseInt(customVal || '1', 10) : (intervalType === 'weekly_preset' ? intervalValue : parseInt(intervalValue || '1', 10)),
      slots,
      skipWeekend: document.getElementById('schedSkipWeekend').checked,
      skipDates
    };
  }

  registerAction('previewSchedule', async () => {
    const config = getScheduleConfig();
    if (!config.batch_id) return toast(L('Pilih batch dulu', 'Select a batch first'), 'warning');
    if (!config.intervalType) return toast(L('Pilih interval dulu', 'Select an interval first'), 'warning');
    if (!config.startDate) return toast(L('Pilih tanggal mulai', 'Select a start date'), 'warning');
    try {
      const result = await api('/schedule/preview', { method: 'POST', body: config });
      const list = document.getElementById('previewList');
      if (result.schedule.length === 0) {
        list.innerHTML = `<div class="empty-state text-sm">${L('Tidak ada task', 'No tasks')}</div>`;
        return;
      }
      list.innerHTML = result.schedule.map(s => {
        const task = tasks.find(t => t.id === s.taskId);
        const name = task ? task.source_path.split(/[\\\/]/).pop() : `Task ${s.taskId}`;
        return `<div class="task-item" style="padding:8px 12px;cursor:grab" data-task-id="${s.taskId}" data-sched="${s.scheduledAt}"><span class="task-icon" style="cursor:grab">⠿</span><div class="task-info"><div class="task-name">${escapeHtml(name)}</div><div class="task-meta">→ ${formatDate(s.scheduledAt)} ✅</div></div></div>`;
      }).join('');
      if (sortableInstance)
        sortableInstance.destroy();
      sortableInstance = Sortable.create(list, {
        animation: 150,
        ghostClass: 'dragging',
        onEnd: async (evt) => {
          const order = Array.from(list.querySelectorAll('[data-task-id]')).map(el => parseInt(el.dataset.taskId, 10));
          try {
            await api('/tasks/reorder', { method: 'POST', body: { orders: order } });
            toast(L('Urutan disimpan', 'Order saved'), 'success');
          } catch (e) { toast(e.message, 'error'); }
        }
      });
    } catch (e) { toast(e.message, 'error'); }
  });

  registerAction('applySchedule', async () => {
    const config = getScheduleConfig();
    if (!config.batch_id) return toast(L('Pilih batch dulu', 'Select a batch first'), 'warning');
    if (!config.intervalType) return toast(L('Pilih interval dulu', 'Select an interval first'), 'warning');
    if (!config.startDate) return toast(L('Pilih tanggal mulai', 'Select a start date'), 'warning');
    try {
      const result = await api('/schedule/apply', { method: 'POST', body: config });
      toast(`${result.applied} ${L('video dijadwalkan', 'videos scheduled')}`, 'success');
      const previewBtn = document.querySelector('[data-action="previewSchedule"]');
      if (previewBtn) previewBtn.click();
    } catch (e) { toast(e.message, 'error'); }
  });

  registerAction('closeModal', () => closeModal());
};
