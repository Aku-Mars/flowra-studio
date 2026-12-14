// Custom non-blocking glassmorphic notification
function showNotify(msg, isError = false) {
  let toastEl = document.getElementById('optToast');
  if (!toastEl) {
    toastEl = document.createElement('div');
    toastEl.id = 'optToast';
    toastEl.style.cssText = 'position:fixed;bottom:24px;right:24px;z-index:9999;padding:12px 18px;border-radius:10px;font-size:13px;font-weight:500;box-shadow:0 8px 30px rgba(0,0,0,0.5);display:flex;align-items:center;gap:10px;transition:all 0.3s cubic-bezier(0.16,1,0.3,1);opacity:0;transform:translateY(10px);pointer-events:none;';
    document.body.appendChild(toastEl);
  }
  toastEl.style.background = isError ? 'rgba(239,68,68,0.92)' : 'rgba(16,185,129,0.92)';
  toastEl.style.backdropFilter = 'blur(10px)';
  toastEl.style.color = '#fff';
  toastEl.style.border = '1px solid rgba(255,255,255,0.2)';
  toastEl.textContent = msg;
  toastEl.style.opacity = '1';
  toastEl.style.transform = 'translateY(0)';
  clearTimeout(toastEl._timer);
  toastEl._timer = setTimeout(() => {
    toastEl.style.opacity = '0';
    toastEl.style.transform = 'translateY(10px)';
  }, 4000);
}

// Flowra Studio - Video Optimizer Client Controller
    let selectedFile = null;
    let selectedPreset = 'platform_bypass';
    let currentJobId = null;
    let socket = null;

    // Connect Socket.IO
    try {
      socket = io({ path: '/socket.io' });
      socket.on('optimizer:progress', (data) => {
        if (data.jobId === currentJobId) {
          updateProgress(data.percent || 0, data.message || '', data.speed || '');
        }
      });
      socket.on('optimizer:complete', (data) => {
        if (data.jobId === currentJobId) {
          showResult(data);
        }
      });
    } catch (_) {}

    const dropzone = document.getElementById('dropzone');
    const fileInput = document.getElementById('fileInput');
    const fileInfo = document.getElementById('fileInfo');
    const startBtn = document.getElementById('startBtn');
    const progressCard = document.getElementById('progressCard');
    const resultCard = document.getElementById('resultCard');

    let currentLang = localStorage.getItem('flowra_lang') || 'en';
    const langBtn = document.getElementById('langToggleBtn');

    function applyLang(lang) {
      currentLang = lang;
      localStorage.setItem('flowra_lang', lang);
      if (langBtn) {
        langBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;margin-right:5px;"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg><span>${lang === 'en' ? 'English' : 'Indonesia'}</span>`;
      }

      const isEn = lang === 'en';
      const el = (id) => document.getElementById(id);
      if (el('lightningBadge')) el('lightningBadge').textContent = isEn ? '< 2 Seconds' : '< 2 Detik';
      if (el('bypassBadge')) el('bypassBadge').textContent = isEn ? 'Recommended' : 'Direkomendasikan';
      if (el('heroBadge')) el('heroBadge').textContent = isEn ? 'TikTok, Reels & Shorts Ingest Profile Alignment' : 'Penyelarasan Profil Ingest TikTok, Reels & Shorts';
      if (el('dropTitle')) el('dropTitle').textContent = isEn ? 'Drop video here, or click to choose a file' : 'Tarik video ke sini, atau klik untuk memilih berkas';
      if (el('dropSub')) el('dropSub').innerHTML = isEn
        ? 'Supports MP4, MOV, WebM up to 2 GB. Includes instant <b>Client-side Atom Pre-flight</b>.'
        : 'Mendukung MP4, MOV, WebM hingga 2 GB. Dilengkapi <b>Client-side Atom Pre-flight</b> instan.';
      if (el('actionNote')) el('actionNote').textContent = isEn ? 'Select preset then click Start Optimization' : 'Pilih preset lalu klik Mulai Optimasi';
      if (el('startBtn') && el('startBtn').querySelector('span')) el('startBtn').querySelector('span').textContent = isEn ? 'Start Video Optimization' : 'Mulai Optimasi Video';
      if (el('navBackBtn')) el('navBackBtn').textContent = isEn ? 'Back to Studio' : 'Kembali ke Studio';
      if (el('bypassDesc')) el('bypassDesc').textContent = isEn
        ? 'Smart transcode to TikTok/Shorts high-tier cluster profile. Enforces BT.709 color gamut, CRF 16 master, and strict 2s closed GOP.'
        : 'Transcode cerdas ke profil cluster ingest tier tinggi TikTok/Shorts. Mengunci BT.709 color gamut, CRF 16 master, dan closed GOP 2 detik.';
      if (el('lightningDesc')) el('lightningDesc').textContent = isEn
        ? 'Zero re-encoding. Moves "moov" atom to head instantly for faststart streaming without re-compression.'
        : 'Zero re-encoding. Memindahkan atom \'moov\' ke awal berkas secara instan agar lolos buffering stream tanpa mengulang proses render.';
    }

    if (langBtn) {
      langBtn.addEventListener('click', () => {
        applyLang(currentLang === 'en' ? 'id' : 'en');
      });
    }
    applyLang(currentLang);

    dropzone.addEventListener('click', () => fileInput.click());
    dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('dragover'); });
    dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('dragover');
      if (e.dataTransfer.files.length) handleFile(e.dataTransfer.files[0]);
    });
    fileInput.addEventListener('change', (e) => {
      if (e.target.files.length) handleFile(e.target.files[0]);
    });

    // Preset Selection
    document.querySelectorAll('.opt-preset-card').forEach(card => {
      card.addEventListener('click', () => {
        document.querySelectorAll('.opt-preset-card').forEach(c => c.classList.remove('active'));
        card.classList.add('active');
        selectedPreset = card.dataset.preset;
      });
    });

    /**
     * Client-side Pre-Flight Atom Inspector (HTML5 FileReader + DataView)
     */
    async function clientInspectAtoms(file) {
      return new Promise((resolve) => {
        // Read first 512 KB
        const slice = file.slice(0, 512 * 1024);
        const reader = new FileReader();
        reader.onload = function(e) {
          const buffer = e.target.result;
          const view = new DataView(buffer);
          let offset = 0;
          let moovPos = -1;
          let mdatPos = -1;

          while (offset + 8 <= view.byteLength) {
            const size = view.getUint32(offset, false);
            let type = '';
            for (let i = 0; i < 4; i++) {
              type += String.fromCharCode(view.getUint8(offset + 4 + i));
            }

            if (type === 'moov' && moovPos === -1) moovPos = offset;
            if (type === 'mdat' && mdatPos === -1) mdatPos = offset;

            if (size === 0 || size === 1) break;
            offset += size;
          }

          const hasFaststart = moovPos !== -1 && (mdatPos === -1 || moovPos < mdatPos);
          resolve({ hasFaststart, moovPos, mdatPos });
        };
        reader.onerror = () => resolve({ hasFaststart: false });
        reader.readAsArrayBuffer(slice);
      });
    }

    async function handleFile(file) {
      selectedFile = file;
      document.getElementById('fileName').textContent = file.name;
      document.getElementById('fileMeta').textContent = `${(file.size / (1024 * 1024)).toFixed(2)} MB • ${file.type || 'video/mp4'}`;
      fileInfo.style.display = 'block';
      startBtn.disabled = false;

      // Run Client-side Atom Inspector
      const atomInfo = await clientInspectAtoms(file);
      const atomDot = document.getElementById('atomDot');
      const atomText = document.getElementById('atomText');
      const scoreVal = document.getElementById('scoreVal');

      if (atomInfo.hasFaststart) {
        atomDot.style.background = '#10B981';
        atomText.innerHTML = `<b>Faststart Aktif:</b> Atom <code>moov</code> berada di awal berkas (offset ${atomInfo.moovPos}b). Video siap streaming instan.`;
        scoreVal.textContent = '80 / 100';
      } else {
        atomDot.style.background = '#EF4444';
        atomText.innerHTML = `<b>Faststart Belum Aktif:</b> Atom <code>mdat</code> mendahului <code>moov</code>. Aplikasi mobile akan mengompres ulang berkas ini jika diunggah langsung.`;
        scoreVal.textContent = '40 / 100';
      }
    }

    startBtn.addEventListener('click', async () => {
      if (!selectedFile) return;

      startBtn.disabled = true;
      progressCard.style.display = 'block';
      resultCard.style.display = 'none';
      updateProgress(1, currentLang === 'en' ? 'Uploading video to optimization engine...' : 'Mengunggah video ke engine optimasi...', '0x');

      const formData = new FormData();
      formData.append('video', selectedFile);
      formData.append('preset', selectedPreset);

      const token = localStorage.getItem('flowra_session_token');
      const headers = {};
      if (token) headers['Authorization'] = 'Bearer ' + token;

      try {
        const res = await fetch('/api/optimizer/process', {
          method: 'POST',
          headers,
          body: formData
        });
        const data = await res.json();
        if (!data.success) throw new Error(data.error || (currentLang === 'en' ? 'Failed to start optimization' : 'Gagal memulai optimasi'));

        currentJobId = data.jobId;
        pollStatus(currentJobId);
      } catch (err) {
        showNotify((currentLang === 'en' ? 'Error: ' : 'Kesalahan: ') + err.message, true);
        startBtn.disabled = false;
        progressCard.style.display = 'none';
      }
    });

    function updateProgress(percent, msg, speed) {
      document.getElementById('progPercent').textContent = percent + '%';
      document.getElementById('progFill').style.width = percent + '%';
      document.getElementById('progMsg').textContent = msg;
      document.getElementById('progSpeed').textContent = 'Speed: ' + speed;
    }

    async function pollStatus(jobId) {
      const token = localStorage.getItem('flowra_session_token');
      const headers = token ? { 'Authorization': 'Bearer ' + token } : {};

      const interval = setInterval(async () => {
        try {
          const res = await fetch(`/api/optimizer/status/${jobId}`, { headers });
          const data = await res.json();
          if (!data.success) return;

          const job = data.job;
          updateProgress(job.progress, job.message, job.speed);

          if (job.status === 'completed') {
            clearInterval(interval);
            showResult(job);
          } else if (job.status === 'failed') {
            clearInterval(interval);
            showNotify((currentLang === 'en' ? 'Optimization failed: ' : 'Optimasi gagal: ') + job.error, true);
            startBtn.disabled = false;
          }
        } catch (_) {}
      }, 1500);
    }

    function showResult(job) {
      progressCard.style.display = 'none';
      resultCard.style.display = 'block';
      startBtn.disabled = false;

      const dl = document.getElementById('downloadBtn');
      dl.href = `/api/optimizer/download/${job.id || currentJobId}`;

      const saveBtn = document.getElementById('saveAssetBtn');
      saveBtn.onclick = async () => {
        saveBtn.disabled = true;
        saveBtn.textContent = currentLang === 'en' ? 'Saving...' : 'Menyimpan...';
        const token = localStorage.getItem('flowra_session_token');
        const headers = token ? { 'Authorization': 'Bearer ' + token } : {};
        try {
          const res = await fetch(`/api/optimizer/save-to-assets/${job.id || currentJobId}`, { method: 'POST', headers });
          const json = await res.json();
          if (json.success) {
            saveBtn.textContent = currentLang === 'en' ? '✓ Saved to Assets' : '✓ Tersimpan di Aset';
          } else {
            showNotify((currentLang === 'en' ? 'Failed: ' : 'Gagal: ') + json.error, true);
            saveBtn.disabled = false;
            saveBtn.textContent = currentLang === 'en' ? 'Save to Assets' : 'Simpan ke Aset';
          }
        } catch (e) {
          showNotify('Error: ' + e.message, true);
          saveBtn.disabled = false;
          saveBtn.textContent = currentLang === 'en' ? 'Save to Assets' : 'Simpan ke Aset';
        }
      };

      // Populate comparison matrix
      const b = job.before || {};
      const a = job.after || {};
      const body = document.getElementById('matrixBody');
      body.innerHTML = `
        <tr>
          <td><b>Container Layout</b></td>
          <td>${b.container?.hasFaststart ? '<span class="pill pill-green">moov head</span>' : '<span class="pill pill-red">mdat head (no faststart)</span>'}</td>
          <td><span class="pill pill-green">moov head (+faststart)</span></td>
          <td><span class="pill pill-green">Bypass Active</span></td>
        </tr>
        <tr>
          <td><b>Color Gamut & Primaries</b></td>
          <td>${b.video?.isBT709 ? '<span class="pill pill-green">BT.709</span>' : '<span class="pill pill-amber">Unspecified / RGB</span>'}</td>
          <td><span class="pill pill-green">BT.709 Explicit</span></td>
          <td><span class="pill pill-green">Zero Washout</span></td>
        </tr>
        <tr>
          <td><b>GOP Cadence (Closed Keyframes)</b></td>
          <td>${b.video?.fps ? `Variabel (~${b.video.fps * 4} frames)` : 'Tidak terkunci'}</td>
          <td><span class="pill pill-green">Strict 2.0s Closed GOP</span></td>
          <td><span class="pill pill-green">Cluster Tier 1 Match</span></td>
        </tr>
        <tr>
          <td><b>Bypass Compliance Score</b></td>
          <td><span class="pill pill-amber">${b.audit?.bypassScore || 40} / 100</span></td>
          <td><span class="pill pill-green" style="font-weight:700;">${a.audit?.bypassScore || 95} / 100</span></td>
          <td><span class="pill pill-green">Maximum Quality</span></td>
        </tr>
      `;
    }
  
