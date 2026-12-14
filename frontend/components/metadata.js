// Metadata view — template management, AI generation, batch apply
const M_ICONS = {
  tag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r=".5" fill="currentColor"/></svg>',
  file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/></svg>',
  sparkles: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/></svg>',
  layers: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="M12 5v14"/></svg>'
};
window.MetadataView = async function() {
  const L = window.L;
  const view = document.getElementById('view');
  const categories = await api('/metadata/categories').catch(() => []);
  const catOpts = categories.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');

  view.innerHTML = `
    <div class="page-fade">
      <div class="page-head">
        <div class="page-head-text">
          <h2>${M_ICONS.tag}<span>Metadata</span></h2>
          <p>${L('Kelola template judul, deskripsi, dan tag. Generate metadata otomatis dengan AI.', 'Manage title, description, and tag templates. Auto-generate metadata with AI.')}</p>
        </div>
        <div class="page-head-actions">
          <button class="btn btn-primary" data-action="newTemplate">${M_ICONS.plus}<span>${L('Template Baru', 'New Template')}</span></button>
        </div>
      </div>

      <div class="dash-row split-1-1">
        <div class="panel">
          <div class="panel-head">
            <div class="panel-title">${M_ICONS.file}<span>Templates</span></div>
          </div>
          <div id="templateList"></div>
        </div>
        <div class="flex-col" style="gap:16px">
          <div class="panel">
            <div class="panel-head">
              <div class="panel-title">${M_ICONS.sparkles}<span>AI Metadata Generator</span></div>
            </div>
            <div class="flex-col">
              <div class="form-group">
                <label class="form-label">${L('Pilih Task', 'Select Task')}</label>
                <select class="select" id="aiTaskSelect"></select>
              </div>
              <button class="btn btn-primary" data-action="generateAi" id="genBtn">${M_ICONS.sparkles}<span>${L('Generate Semua (AI)', 'Generate All (AI)')}</span></button>
              <div id="aiResult" class="mt-16"></div>
            </div>
          </div>
          <div class="panel">
            <div class="panel-head"><div class="panel-title">${M_ICONS.layers}<span>Batch Apply Template</span></div></div>
            <div class="flex-col">
              <div class="form-group">
                <label class="form-label">${L('Pilih Batch', 'Select Batch')}</label>
                <select class="select" id="batchApplySelect"><option value="" disabled selected>${L('— Pilih batch —', '— Select batch —')}</option></select>
              </div>
              <div class="form-group">
                <label class="form-label">${L('Pilih Template', 'Select Template')}</label>
                <select class="select" id="batchTemplateSelect"><option value="" disabled selected>${L('— Pilih template —', '— Select template —')}</option></select>
              </div>
              <div class="form-group">
                <label class="form-label">${L('Nomor Awal', 'Start Number')} <span class="text-muted text-sm">${L('(untuk {NUMBER})', '(for {NUMBER})')}</span></label>
                <input type="number" class="input" id="batchNomorStart" value="1" min="1">
              </div>
              <button class="btn btn-primary" data-action="batchApply">${L('Apply ke Semua Video di Batch', 'Apply to All Videos in Batch')}</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  async function loadTemplates() {
    const templates = await api('/templates');
    const list = document.getElementById('templateList');
    const batchSel = document.getElementById('batchTemplateSelect');
    batchSel.innerHTML = `<option value="" disabled selected>${L('— Pilih template —', '— Select template —')}</option>` + templates.map(t => `<option value="${t.id}">${escapeHtml(t.name)}</option>`).join('');
    if (templates.length === 0) {
      list.innerHTML = `<div class="empty-premium"><div class="empty-ic">${M_ICONS.file}</div><h3>${L('Belum ada template', 'No templates yet')}</h3><p>${L('Buat template pertama untuk mempercepat pengisian metadata video.', 'Create your first template to speed up video metadata filling.')}</p></div>`;
      return;
    }
    list.innerHTML = templates.map(t => `
      <div class="task-item">
        <div class="task-info">
          <div class="task-name">${escapeHtml(t.name)}</div>
          <div class="task-meta">${escapeHtml((t.title || '').slice(0, 50))}</div>
        </div>
        <div class="task-actions">
          <button class="btn btn-sm" data-action="applyTemplate" data-id="${t.id}">Apply</button>
          <button class="btn btn-sm btn-ghost" data-action="editTemplate" data-id="${t.id}">Edit</button>
          <button class="btn btn-sm btn-danger btn-icon" data-action="deleteTemplate" data-id="${t.id}" title="${L('Hapus', 'Delete')}">×</button>
        </div>
      </div>
    `).join('');
  }

  async function loadTasks() {
    const tasks = await api('/tasks?status=pending');
    const select = document.getElementById('aiTaskSelect');
    select.innerHTML = `<option value="" disabled selected>${L('— Pilih task —', '— Select task —')}</option>` + tasks.map(t =>
      `<option value="${t.id}">${escapeHtml(t.source_path.split(/[\\\/]/).pop())}</option>`
    ).join('');
  }

  async function loadBatches() {
    const tasks = await api('/tasks');
    const batches = [...new Set(tasks.map(t => t.batch_id).filter(Boolean))];
    const sel = document.getElementById('batchApplySelect');
    batches.forEach(b => {
      const count = tasks.filter(t => t.batch_id === b).length;
      sel.innerHTML += `<option value="${b}">${b} (${count} ${L('video', 'videos')})</option>`;
    });
  }


  loadTemplates();
  loadTasks();
  loadBatches();
  if (window.applyTranslations) window.applyTranslations();

  registerAction('generateAi', async () => {
    const taskId = document.getElementById('aiTaskSelect').value;
    if (!taskId) return toast(L('Pilih task dulu', 'Select a task first'), 'warning');
    const btn = document.getElementById('genBtn');
    btn.disabled = true; btn.textContent = L('Generating...', 'Generating...');
    try {
      const currentTitle = document.getElementById('ai-title')?.value || '';
      const currentDesc  = document.getElementById('ai-desc')?.value  || '';
      const currentTags  = document.getElementById('ai-tags')?.value  || '';
      
      const result = await api(`/metadata/generate/${taskId}`, { 
        method: 'POST',
        body: { currentTitle, currentDesc, currentTags }
      });
      document.getElementById('aiResult').innerHTML = `
        <div class="card" style="background:var(--bg-input)">
          <div class="form-group" style="margin-bottom:12px">
            <label class="form-label">${L('Judul', 'Title')}</label>
            <textarea class="textarea" id="ai-title" rows="2" style="min-height:auto">${escapeHtml(result.title)}</textarea>
            <button class="btn btn-sm mt-8" data-action="regenFieldMeta" data-id="${taskId}" data-field="title">${L('Regenerate Judul', 'Regenerate Title')}</button>
          </div>
          <div class="form-group" style="margin-bottom:12px">
            <label class="form-label">${L('Deskripsi', 'Description')}</label>
            <textarea class="textarea" id="ai-desc" rows="6">${escapeHtml(result.description)}</textarea>
            <div class="text-xs text-muted mt-4" style="padding:6px 10px;background:var(--bg-input);border-radius:var(--radius-sm);font-family:var(--font-mono);opacity:0.7">${L('Social media & disclaimer disisipkan otomatis di bawah (sesuai Settings)', 'Social media & disclaimer inserted automatically below (per Settings)')}</div>
            <button class="btn btn-sm mt-8" data-action="regenFieldMeta" data-id="${taskId}" data-field="description">${L('Regenerate Deskripsi', 'Regenerate Description')}</button>
          </div>
          <div class="form-group" style="margin-bottom:12px">
            <label class="form-label">${L('Tags', 'Tags')}</label>
            <textarea class="textarea" id="ai-tags" rows="2" style="min-height:auto">${escapeHtml(result.tags)}</textarea>
            <button class="btn btn-sm mt-8" data-action="regenFieldMeta" data-id="${taskId}" data-field="tags">${L('Regenerate Tags', 'Regenerate Tags')}</button>
          </div>
          <button class="btn btn-primary" data-action="saveAiResult" data-id="${taskId}">${L('Simpan ke Task', 'Save to Task')}</button>
        </div>
      `;
      toastAiUsage(L('Metadata di-generate! Bisa diedit sebelum simpan', 'Metadata generated! You can edit before saving'), result.usage);
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      btn.disabled = false; btn.textContent = L('Generate Semua (AI)', 'Generate All (AI)');
    }
  });

  registerAction('regenFieldMeta', async (id, btn) => {
    const field = btn.dataset.field;
    try {
      toast('Regenerating...', 'info');
      const currentTitle = document.getElementById('ai-title')?.value || '';
      const currentDesc  = document.getElementById('ai-desc')?.value  || '';
      const currentTags  = document.getElementById('ai-tags')?.value  || '';
      
      const result = await api(`/metadata/regenerate/${id}/${field}`, { 
        method: 'POST',
        body: { currentTitle, currentDesc, currentTags }
      });
      const areaId = field === 'title' ? 'ai-title' : field === 'description' ? 'ai-desc' : 'ai-tags';
      const el = document.getElementById(areaId);
      if (el) el.value = result.value;
      const label = field === 'title' ? L('Judul', 'Title') : field === 'description' ? L('Deskripsi', 'Description') : L('Tags', 'Tags');
      toastAiUsage(`${label} di-regenerate`, result.usage);
    } catch (e) { toast(e.message, 'error'); }
  });

  registerAction('saveAiResult', async (id) => {
    try {
      await api(`/tasks/${id}`, { method: 'PUT', body: {
        metadata_title: document.getElementById('ai-title').value,
        metadata_description: document.getElementById('ai-desc').value,
        metadata_tags: document.getElementById('ai-tags').value
      }});
      toast(L('Metadata disimpan ke task!', 'Metadata saved to task!'), 'success');
    } catch (e) { toast(e.message, 'error'); }
  });

  registerAction('applyTemplate', async (templateId) => {
    const taskId = document.getElementById('aiTaskSelect').value;
    if (!taskId) return toast(L('Pilih task dulu di dropdown', 'Select a task from the dropdown first'), 'warning');
    const nomorStart = parseInt(document.getElementById('batchNomorStart')?.value, 10) || 1;
    try {
      const result = await api(`/metadata/template/${taskId}`, { method: 'POST', body: { templateId: parseInt(templateId), nomorStart } });
      toast(L('Template diterapkan ke task!', 'Template applied to task!'), 'success');
    } catch (e) { toast(e.message, 'error'); }
  });

  registerAction('batchApply', async () => {
    const batchId = document.getElementById('batchApplySelect').value;
    const templateId = document.getElementById('batchTemplateSelect').value;
    const nomorStart = parseInt(document.getElementById('batchNomorStart').value, 10) || 1;
    if (!batchId) return toast(L('Pilih batch dulu', 'Select a batch first'), 'warning');
    if (!templateId) return toast(L('Pilih template dulu', 'Select a template first'), 'warning');
    try {
      const result = await api(`/metadata/template/batch/${batchId}`, { method: 'POST', body: { templateId: parseInt(templateId), nomorStart } });
      toast(`${result.applied} ${L('video diberi template! (mulai dari nomor', 'videos got template! (starting from number')} ${nomorStart})`, 'success');
    } catch (e) { toast(e.message, 'error'); }
  });

  registerAction('newTemplate', () => openTemplateModal());
  registerAction('editTemplate', async (id) => {
    const t = await api(`/templates/${id}`);
    openTemplateModal(t);
  });
  registerAction('generateTemplateAi', async () => {
    const nicheInput = document.getElementById('tpl-ai-niche');
    const niche = nicheInput.value.trim();
    if (!niche) return toast(L('Masukkan topik/niche template terlebih dahulu', 'Enter a topic/niche for the template first'), 'warning');
    const btn = document.getElementById('tpl-gen-btn');
    const origText = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '⚡ Generating...';
    try {
      const result = await api('/metadata/generate-template', { method: 'POST', body: { niche } });
      if (result.success) {
        document.getElementById('tpl-name').value = result.name || '';
        document.getElementById('tpl-title').value = result.title || '';
        document.getElementById('tpl-desc').value = result.description || '';
        document.getElementById('tpl-tags').value = result.tags || '';
        toast(L('Template di-generate oleh AI! Silakan edit dan simpan.', 'Template generated by AI! Please edit and save.'), 'success');
      } else {
        toast(L('Gagal men-generate template', 'Failed to generate template'), 'error');
      }
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      btn.disabled = false;
      btn.innerHTML = origText;
    }
  });
  registerAction('deleteTemplate', async (id) => {
    if (!(await confirmDialog(L('Hapus template ini?', 'Delete this template?'), { title: L('Hapus Template', 'Delete Template'), confirmText: L('Hapus', 'Delete'), danger: true }))) return;
    await api(`/templates/${id}`, { method: 'DELETE' });
    toast(L('Template dihapus', 'Template deleted'), 'success');
    loadTemplates();
  });
  registerAction('saveTemplate', async (id) => {
    const body = {
      name: document.getElementById('tpl-name').value,
      title: document.getElementById('tpl-title').value,
      description: document.getElementById('tpl-desc').value,
      tags: document.getElementById('tpl-tags').value,
      category_id: document.getElementById('tpl-category').value || '22',
      custom1: document.getElementById('tpl-custom1').value,
      custom2: document.getElementById('tpl-custom2').value
    };
    try {
      if (id && id !== '0') await api(`/templates/${id}`, { method: 'PUT', body });
      else await api('/templates', { method: 'POST', body });
      toast(L('Template disimpan', 'Template saved'), 'success');
      closeModal();
      loadTemplates();
    } catch (e) { toast(e.message, 'error'); }
  });
  registerAction('closeModal', () => closeModal());

  function openTemplateModal(t = {}) {
    const html = `
      <div class="flex-col">
        <div class="card mb-12" style="background:var(--bg-card);border:1px dashed var(--border);padding:12px;margin-bottom:14px">
          <label class="form-label" style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
            <span>${L('Auto-Generate via AI', 'Auto-Generate via AI')}</span>
            <button class="btn btn-sm btn-ghost" id="tpl-gen-btn" data-action="generateTemplateAi">${L('Generate', 'Generate')}</button>
          </label>
          <input class="input" id="tpl-ai-niche" placeholder="${L('Masukkan topik/niche (mis. Gaming Minecraft, Kuliner Pedas)', 'Enter topic/niche (e.g. Gaming Minecraft, Spicy Food)')}">
        </div>
        <div class="form-group"><label class="form-label">${L('Nama Template', 'Template Name')}</label><input class="input" id="tpl-name" value="${escapeHtml(t.name || '')}"></div>
        <div class="card" style="background:var(--bg-input);padding:14px;margin-bottom:14px">
          <div class="flex-between mb-8">
            <div class="text-sm text-secondary" style="font-weight:600">${L('Placeholder Tersedia', 'Available Placeholders')}</div>
            <span class="text-sm text-muted">${L('Klik untuk salin / insert', 'Click to copy / insert')}</span>
          </div>
          <div class="placeholder-grid">
            <button class="placeholder-chip" data-copy="{VIDEO_TITLE}">{VIDEO_TITLE}</button>
            <div class="placeholder-desc">${L('Dari nama file video (tanpa ekstensi)', 'From video filename (without extension)')}</div>
            <button class="placeholder-chip" data-copy="{CHANNEL_NAME}">{CHANNEL_NAME}</button>
            <div class="placeholder-desc">${L('Nama channel YouTube terpilih', 'Selected YouTube channel name')}</div>
            <button class="placeholder-chip" data-copy="{DATE}">{DATE}</button>
            <div class="placeholder-desc">${L('Tanggal hari ini (format lokal)', "Today's date (local format)")}</div>
            <button class="placeholder-chip" data-copy="{NUMBER}">{NUMBER}</button>
            <div class="placeholder-desc">${L('Urutan video dalam batch (bisa diatur awalnya)', 'Video order in batch (configurable start number)')}</div>
            <button class="placeholder-chip" data-copy="{CATEGORY}">{CATEGORY}</button>
            <div class="placeholder-desc">${L('Nama kategori video (mis. People & Blogs)', 'Video category name (e.g. People & Blogs)')}</div>
            <button class="placeholder-chip" data-copy="{DURATION}">{DURATION}</button>
            <div class="placeholder-desc">${L('Durasi video (otomatis dari file)', 'Video duration (auto from file)')}</div>
            <button class="placeholder-chip" data-copy="{CUSTOM_1}">{CUSTOM_1}</button>
            <div class="placeholder-desc">${L('Teks custom 1 (isi di Default {CUSTOM_1})', 'Custom text 1 (fill in Default {CUSTOM_1})')}</div>
            <button class="placeholder-chip" data-copy="{CUSTOM_2}">{CUSTOM_2}</button>
            <div class="placeholder-desc">${L('Teks custom 2 (isi di Default {CUSTOM_2})', 'Custom text 2 (fill in Default {CUSTOM_2})')}</div>
            <button class="placeholder-chip" data-copy="{AI_GEN}" style="background:linear-gradient(135deg, #00f5d4 0%, #00b4d8 100%);color:#000;font-weight:600">{AI_GEN}</button>
            <div class="placeholder-desc" style="font-weight:600">${L('Hasil generate otomatis oleh AI sesuai konteks video', 'Auto-generated by AI based on video context')}</div>
          </div>
        </div>
        <div class="form-group"><label class="form-label">${L('Judul', 'Title')}</label><input class="input" id="tpl-title" value="${escapeHtml(t.title || '')}" placeholder="${L('Review Jujur {VIDEO_TITLE} — Episode {NUMBER}', 'Honest Review {VIDEO_TITLE} — Episode {NUMBER}')}"></div>
        <div class="form-group"><label class="form-label">${L('Deskripsi', 'Description')}</label><textarea class="textarea" id="tpl-desc" rows="4">${escapeHtml(t.description || '')}</textarea></div>
        <div class="grid-2">
          <div class="form-group" style="margin-bottom:0"><label class="form-label">${L('Tags (pisah koma)', 'Tags (comma separated)')}</label><input class="input" id="tpl-tags" value="${escapeHtml(t.tags || '')}"></div>
          <div class="form-group" style="margin-bottom:0">
            <label class="form-label">${L('Kategori', 'Category')}</label>
            <select class="select" id="tpl-category"><option value="22">—</option>${catOpts}</select>
          </div>
        </div>
        <div class="grid-2 mt-16">
          <div class="form-group" style="margin-bottom:0"><label class="form-label">Default {CUSTOM_1}</label><input class="input" id="tpl-custom1" value="${escapeHtml(t.custom1 || '')}" placeholder="${L('opsional', 'optional')}"></div>
          <div class="form-group" style="margin-bottom:0"><label class="form-label">Default {CUSTOM_2}</label><input class="input" id="tpl-custom2" value="${escapeHtml(t.custom2 || '')}" placeholder="${L('opsional', 'optional')}"></div>
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn" data-action="closeModal">${L('Batal', 'Cancel')}</button>
        <button class="btn btn-primary" data-action="saveTemplate" data-id="${t.id || 0}">${L('Simpan', 'Save')}</button>
      </div>
    `;
    showModal(t.id ? L('Edit Template', 'Edit Template') : L('Template Baru', 'New Template'), html, { large: true });
    if (t.category_id) document.getElementById('tpl-category').value = t.category_id;
  }
};
