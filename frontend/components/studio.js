// Lyrics Video view — browser workflow for the OpenClaw Python renderer.
window.StudioView = async function () {
  const view = document.getElementById('view');
  const L = window.L;
  const [channels, library] = await Promise.all([
    api('/channels').catch(() => []),
    api('/studio/audio-library').catch(() => [])
  ]);
  const channelOptions = channels.map(channel => `<option value="${channel.id}">${escapeHtml(channel.title)}</option>`).join('');
  const audioOptions = library.map(file => `<option value="${escapeHtml(file.path)}">${escapeHtml(file.name)}</option>`).join('');
  const text = {
    noFile: L('Belum ada file dipilih', 'No file selected'),
    searchPrompt: L('Cari lirik untuk melihat timestamp dari LRCLIB.', 'Search for lyrics to preview LRCLIB timestamps.'),
    searching: L('Mencari lirik...', 'Searching lyrics...'),
    rendering: L('Merender video...', 'Rendering video...'),
    titleRequired: L('Masukkan judul lagu terlebih dahulu.', 'Enter the song title first.'),
    audioRequired: L('Pilih audio lokal atau audio dari library.', 'Choose a local audio file or one from the library.'),
    startError: L('Gagal memulai render.', 'Could not start rendering.'),
    queueReady: L('Video masuk antrean upload.', 'Video added to the upload queue.'),
    queueLink: L('Lihat di Antrean Upload', 'View Upload Queue'),
    retry: L('Coba Lagi', 'Retry'),
    cancel: L('Batalkan Render', 'Cancel Render'),
    failed: L('Render gagal', 'Render failed'),
    metadataError: L('Metadata audio tidak dapat dibaca.', 'Audio metadata could not be read.'),
    elapsed: L('Waktu berjalan', 'Elapsed time'),
    renderStarted: L('Render dimulai. Anda boleh berpindah halaman atau menutup aplikasi; proses tetap berjalan di server.', 'Rendering has started. You can navigate away or close the app; processing continues on the server.'),
    statuses: {
      preparing: L('Menyiapkan render...', 'Preparing render...'),
      waiting: L('Menunggu render...', 'Waiting to render...'),
      starting_generator: L('Memulai generator video lirik...', 'Starting lyrics video generator...'),
      searching_lyrics: L('Mencari lirik tersinkronisasi...', 'Searching synced lyrics...'),
      lyrics_found: L('Lirik tersinkronisasi ditemukan.', 'Synced lyrics found.'),
      preparing_audio: L('Menyiapkan audio...', 'Preparing audio...'),
      preparing_subtitles: L('Menyiapkan subtitle dan timing...', 'Preparing subtitles and timing...'),
      rendering_video: L('Merender video lirik...', 'Rendering lyrics video...'),
      validating_render: L('Memvalidasi hasil render...', 'Validating render output...'),
      finalizing_render: L('Finalisasi hasil render...', 'Finalizing render output...'),
      completed: L('Render selesai dan video masuk antrean upload.', 'Render completed and video added to the upload queue.')
    }
  };
  const statusText = (code, fallback = text.rendering) => text.statuses[code] || fallback;

  view.innerHTML = `
    <div class="page-fade lyrics-page">
      <div class="page-head">
        <div class="page-head-text">
          <h2>
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="margin-right:8px;vertical-align:text-bottom;color:var(--accent)"><path d="M9 18V5l10-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="16" cy="16" r="3"></circle></svg>
            <span>${L('Lyrics Video', 'Lyrics Video')}</span>
          </h2>
          <p>${L('Buat video lirik dari audio, cek sinkronisasi lirik, lalu kirim hasilnya ke antrean YouTube.', 'Create lyric videos from audio, review lyric timing, then send the result to your YouTube queue.')}</p>
        </div>
      </div>
      <form id="lyricsVideoForm" class="lyrics-grid">
        <div class="lyrics-col-main">
          <section class="card lyrics-card">
            <div class="card-header"><div class="card-title"><span class="card-title-step">01</span><span class="card-title-text">${L('Audio & Lirik', 'Audio & Lyrics')}</span></div></div>
            <div class="card-body lyrics-card-body">
              <div class="form-group">
                <label class="lyrics-drop" id="lyricsDrop" for="lyricsAudio">
                  <input id="lyricsAudio" type="file" accept="audio/mpeg,audio/mp4,.mp3,.m4a" hidden>
                  <div class="lyrics-drop-icon">
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18V5l10-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="16" cy="16" r="3"></circle></svg>
                  </div>
                  <strong>${L('Tarik audio MP3 atau M4A ke sini', 'Drop an MP3 or M4A audio file here')}</strong>
                  <span>${L('atau klik untuk memilih file dari perangkat', 'or click to choose a file from your device')}</span>
                  <small id="lyricsAudioName">${text.noFile}</small>
                </label>
              </div>
              <div class="form-group">
                <label class="form-label" for="lyricsLibrary">${L('Audio Library', 'Audio Library')} <span class="text-muted text-sm">${L('(opsional)', '(optional)')}</span></label>
                <select class="select" id="lyricsLibrary"><option value="">${L('Unggah file baru', 'Upload a new file')}</option>${audioOptions}</select>
              </div>
              <div id="lyricsAudioPreviewWrap" class="lyrics-audio-preview-wrap" style="display:none">
                <div class="lyrics-audio-preview-head">
                  <span class="lyrics-audio-preview-badge">
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"></path></svg>
                    ${L('Audio Preview', 'Audio Preview')}
                  </span>
                  <span id="lyricsAudioPreviewTitle" class="lyrics-audio-preview-title">-</span>
                  <span id="lyricsAudioPreviewTime" class="lyrics-audio-preview-time">00:00 / 00:00</span>
                </div>
                <audio id="lyricsAudioPlayer" class="lyrics-audio-player" controls preload="metadata"></audio>
                <div class="lyrics-audio-preview-hint">
                  ${L('Dengarkan audio untuk memeriksa tempo, vokal, dan kesesuaian lirik sebelum render.', 'Listen to the audio to check tempo, vocals, and lyric sync before rendering.')}
                </div>
              </div>
              <div class="grid-2">
                <div class="form-group"><label class="form-label" for="lyricsArtist">${L('Artis', 'Artist')}</label><input class="input" id="lyricsArtist" maxlength="120" placeholder="${L('Contoh: Coldplay', 'Example: Coldplay')}"></div>
                <div class="form-group"><label class="form-label" for="lyricsTitle">${L('Judul lagu', 'Song title')}</label><input class="input" id="lyricsTitle" maxlength="160" required placeholder="${L('Contoh: Yellow', 'Example: Yellow')}"></div>
              </div>
              <div class="lyrics-action-row"><button type="button" class="btn" id="lyricsSearch">${L('Cari Lirik', 'Find Lyrics')}</button><span class="text-muted text-sm">LRCLIB</span></div>
              <div id="lyricsPreview" class="lyrics-preview empty-state">${text.searchPrompt}</div>
            </div>
          </section>

          <section class="card lyrics-card lyrics-bg-card">
            <div class="card-header">
              <div class="card-title">
                <span class="card-title-step">02</span>
                <span class="card-title-text">${L('Background Video', 'Video Background')}</span>
                <span class="badge-ai">
                  <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2"><path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3z"/></svg>
                  AI Studio
                </span>
              </div>
            </div>
            <div class="card-body lyrics-card-body">
              <div class="lyrics-bg-toolbar">
                <div class="lyrics-bg-count-group">
                  <label class="form-label">
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7"></rect><rect x="14" y="3" width="7" height="7"></rect><rect x="14" y="14" width="7" height="7"></rect><rect x="3" y="14" width="7" height="7"></rect></svg>
                    ${L('Variasi Gambar', 'Variations')} <span class="text-muted text-xs">(1–2)</span>
                  </label>
                  <div class="lyrics-bg-count-selector" id="bgCountSelector">
                    <button type="button" class="btn-pill" data-count="1">1</button>
                    <button type="button" class="btn-pill active" data-count="2">2</button>
                  </div>
                </div>
                <div class="lyrics-bg-style-group">
                  <label class="form-label">
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><path d="m4.93 4.93 4.24 4.24"></path><path d="m14.83 9.17 4.24-4.24"></path><path d="m14.83 14.83 4.24 4.24"></path><path d="m9.17 14.83-4.24 4.24"></path></svg>
                    ${L('Gaya Visual', 'Visual Style')}
                  </label>
                  <select class="select select-sm" id="bgStyleSelect">
                    <option value="realistic" selected>${L('Fotografi Realistis (Rekomendasi)', 'Realistic Photography (Recommended)')}</option>
                    <option value="cinematic">${L('Cinematic Atmospheric', 'Cinematic Atmospheric')}</option>
                    <option value="anime">${L('Anime / Makoto Shinkai Vibe', 'Anime / Makoto Shinkai Vibe')}</option>
                    <option value="lofi">${L('Lofi Cozy Sunset / Night', 'Lofi Cozy Sunset / Night')}</option>
                    <option value="synthwave">${L('Synthwave / Cyberpunk Neon City', 'Synthwave / Cyberpunk Neon City')}</option>
                    <option value="procedural">${L('Visual Kustom Prosedural (Bebas Kuota)', 'Procedural Scenic Visual (Free Quota)')}</option>
                  </select>
                </div>
              </div>

              <div class="lyrics-bg-actions">
                <button type="button" class="btn btn-primary btn-sm lyrics-btn-generate" id="btnGenerateBg">
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="margin-right:4px"><path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3z"></path></svg>
                  <span>${L('Generate Background AI', 'Generate AI Background')}</span>
                  <span id="bgQuotaBadge" class="badge text-xs" style="margin-left:6px;background:rgba(255,255,255,0.12);border:1px solid rgba(255,255,255,0.2);display:none"></span>
                </button>
                <label class="btn btn-sm btn-outline lyrics-btn-upload" for="bgUploadInput" style="cursor:pointer;margin:0">
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="margin-right:4px"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="17 8 12 3 7 8"></polyline><line x1="12" y1="3" x2="12" y2="15"></line></svg>
                  <span>${L('Upload File', 'Upload Image')}</span>
                </label>
                <input type="file" id="bgUploadInput" accept="image/png,image/jpeg,image/webp" hidden>
                <button type="button" class="btn btn-sm btn-ghost lyrics-btn-saved" id="btnLibraryBg">
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="margin-right:4px"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"></rect><circle cx="9" cy="9" r="2"></circle><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"></path></svg>
                  <span>${L('Galeri Tersimpan', 'Saved Gallery')}</span>
                </button>
              </div>

              <!-- AI Cooldown Fallback Banner -->
              <div class="lyrics-bg-fallback-banner" id="bgFallbackBanner" style="display:none" hidden>
                <div class="lyrics-bg-fallback-icon">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                </div>
                <div class="lyrics-bg-fallback-text">
                  <strong id="bgFallbackTitle">${L('Generator Visual AI Sedang Cooldown', 'AI Visual Generator in Cooldown')}</strong>
                  <span id="bgFallbackDesc">${L('Kapasitas visual AI sedang mencapai batas cooldown. Menggunakan visual latar pemandangan prosedural yang selaras mood lagu.', 'AI visual capacity in cooldown. Using procedural scenic background.')}</span>
                </div>
              </div>

              <!-- Selection Indicator -->
              <div class="lyrics-bg-selected-bar" id="bgSelectedBar" style="display:none" hidden>
                <div class="lyrics-bg-selected-info">
                  <span class="badge badge-success text-xs lyrics-bg-selected-badge">✓ ${L('Terpilih', 'Selected')}</span>
                  <span id="bgSelectedName" class="lyrics-bg-selected-title" title=""></span>
                </div>
                <button type="button" class="btn btn-xs btn-outline" id="btnResetBg">
                  ${L('Gunakan Gradient Default', 'Use Default Gradient')}
                </button>
              </div>

              <!-- Candidates Container -->
              <div id="bgCandidatesContainer" class="lyrics-bg-container">
                <div class="lyrics-bg-empty-state">
                  <div class="lyrics-bg-empty-icon">
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>
                  </div>
                  <div class="lyrics-bg-empty-content">
                    <div class="lyrics-bg-empty-title">
                      ${L('Mode Gradien Animasi Aktif (Default)', 'Procedural Animated Gradient Active')}
                    </div>
                    <div class="lyrics-bg-empty-desc">
                      ${L('Secara default video menggunakan gradien dinamis yang bergerak halus. Pilih gaya visual di atas lalu klik <strong>Generate Background AI</strong> untuk membuat visual yang sesuai lirik lagu.', 'Default videos render with dynamic procedural gradients. Choose a visual style above and click <strong>Generate AI Background</strong> to create song-matching visuals.')}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>
        </div>

        <div class="lyrics-col-side">
          <section class="card lyrics-card">
            <div class="card-header"><div class="card-title"><span class="card-title-step">03</span><span class="card-title-text">${L('Render & Upload', 'Render & Upload')}</span></div></div>
            <div class="card-body lyrics-card-body">
              <div class="form-group">
                <label class="form-label" for="lyricsOffset">${L('Offset timing', 'Timing offset')} <strong id="lyricsOffsetValue">0.0s</strong></label>
                <input class="lyrics-range" id="lyricsOffset" type="range" min="-1" max="1" step="0.1" value="0" aria-describedby="lyricsOffsetHint">
                <div id="lyricsOffsetHint" class="form-hint">${L('Geser untuk menyesuaikan posisi lirik hingga 1 detik.', 'Adjust lyric timing by up to one second.')}</div>
              </div>
              <div class="form-group"><label class="form-label" id="lyricsModeLabel">${L('Format video', 'Video format')}</label><div class="lyrics-mode" id="lyricsModes" role="radiogroup" aria-labelledby="lyricsModeLabel"><button class="seg-tab" type="button" role="radio" tabindex="-1" aria-checked="false" data-mode="short"><strong>Shorts</strong><span>9:16</span></button><button class="seg-tab active" type="button" role="radio" tabindex="0" aria-checked="true" data-mode="long"><strong>${L('Full Video', 'Full Video')}</strong><span>16:9</span></button><button class="seg-tab" type="button" role="radio" tabindex="-1" aria-checked="false" data-mode="all"><strong>${L('Keduanya', 'Both')}</strong><span>9:16 + 16:9</span></button><button class="seg-tab" type="button" role="radio" tabindex="-1" aria-checked="false" data-mode="preview"><strong>Preview</strong><span>15s</span></button></div></div>
              <div class="grid-2">
                <div class="form-group"><label class="form-label" for="lyricsChannel">YouTube Channel</label><select class="select" id="lyricsChannel"><option value="">${L('Tanpa channel', 'No channel')}</option>${channelOptions}</select></div>
                <div class="form-group"><label class="form-label" for="lyricsPrivacy">${L('Privasi', 'Privacy')}</label><select class="select" id="lyricsPrivacy"><option value="public">${L('Publik', 'Public')}</option><option value="unlisted">Unlisted</option><option value="private">${L('Pribadi', 'Private')}</option></select></div>
              </div>
              <div class="form-group"><label class="form-label" for="lyricsSchedule">${L('Jadwal tayang', 'Publish schedule')} <span class="text-muted text-sm">${L('(WIB, opsional)', '(WIB, optional)')}</span></label><input class="input" id="lyricsSchedule" type="datetime-local"></div>
              <button class="btn btn-primary lyrics-submit" type="submit" id="lyricsRender">${L('Render & Masukkan Antrean', 'Render & Add to Queue')}</button>
              <div class="lyrics-monitor" id="lyricsMonitor" hidden aria-live="polite"><div class="progress-bar"><div class="progress-fill" id="lyricsProgress"></div></div><div class="lyrics-monitor-meta"><div id="lyricsStatus" class="progress-text">${L('Menunggu render...', 'Waiting to render...')}</div><div id="lyricsElapsed" class="lyrics-elapsed">${text.elapsed}: 00:00</div></div><pre id="lyricsLog" class="lyrics-log"></pre><div id="lyricsResult"></div></div>
            </div>
          </section>
        </div>
      </form>
    </div>`;

  const fileInput = document.getElementById('lyricsAudio');
  const drop = document.getElementById('lyricsDrop');
  const librarySelect = document.getElementById('lyricsLibrary');
  const artistInput = document.getElementById('lyricsArtist');
  const titleInput = document.getElementById('lyricsTitle');
  const audioPreviewWrap = document.getElementById('lyricsAudioPreviewWrap');
  const audioPlayer = document.getElementById('lyricsAudioPlayer');
  const audioPreviewTitle = document.getElementById('lyricsAudioPreviewTitle');
  const audioPreviewTime = document.getElementById('lyricsAudioPreviewTime');
  let currentAudioObjectUrl = null;

  function formatAudioTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function updateAudioPreview(src, title) {
    if (!audioPlayer) return;
    if (currentAudioObjectUrl) {
      try { URL.revokeObjectURL(currentAudioObjectUrl); } catch (_) {}
      currentAudioObjectUrl = null;
    }
    if (!src) {
      audioPlayer.pause();
      audioPlayer.removeAttribute('src');
      if (audioPreviewWrap) audioPreviewWrap.style.display = 'none';
      return;
    }
    audioPlayer.src = src;
    if (audioPreviewTitle) audioPreviewTitle.textContent = title || 'Audio Preview';
    if (audioPreviewTime) audioPreviewTime.textContent = '00:00 / 00:00';
    if (audioPreviewWrap) audioPreviewWrap.style.display = 'flex';
  }

  if (audioPlayer) {
    audioPlayer.addEventListener('timeupdate', () => {
      if (audioPreviewTime) {
        const cur = formatAudioTime(audioPlayer.currentTime);
        const dur = formatAudioTime(audioPlayer.duration || 0);
        audioPreviewTime.textContent = `${cur} / ${dur}`;
      }
    });
    audioPlayer.addEventListener('loadedmetadata', () => {
      if (audioPreviewTime) {
        const cur = formatAudioTime(audioPlayer.currentTime);
        const dur = formatAudioTime(audioPlayer.duration || 0);
        audioPreviewTime.textContent = `${cur} / ${dur}`;
      }
    });
  }

  let metadataRequestVersion = 0;
  function filenameMetadata(name) {
    const base = String(name || '').replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim();
    const match = base.match(/^(.+?)\s+-\s+(.+)$/);
    return match ? { artist: match[1].trim(), title: match[2].trim() } : { artist: '', title: base };
  }
  function applyMetadata(metadata) {
    if (metadata?.artist && (!artistInput.value.trim() || artistInput.dataset.autoFilled === 'true')) {
      artistInput.value = metadata.artist;
      artistInput.dataset.autoFilled = 'true';
    }
    if (metadata?.title && (!titleInput.value.trim() || titleInput.dataset.autoFilled === 'true')) {
      titleInput.value = metadata.title;
      titleInput.dataset.autoFilled = 'true';
    }
  }
  const setFile = file => {
    if (!file) return;
    const transfer = new DataTransfer();
    transfer.items.add(file);
    fileInput.files = transfer.files;
    document.getElementById('lyricsAudioName').textContent = file.name;
    librarySelect.value = '';
    currentAudioObjectUrl = URL.createObjectURL(file);
    updateAudioPreview(currentAudioObjectUrl, file.name);
    applyMetadata(filenameMetadata(file.name));
    fillMetadata(file);
  };
  drop.addEventListener('dragover', event => { event.preventDefault(); drop.classList.add('dragging'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('dragging'));
  drop.addEventListener('drop', event => { event.preventDefault(); drop.classList.remove('dragging'); setFile(event.dataTransfer.files[0]); });
  fileInput.addEventListener('change', () => setFile(fileInput.files[0]));
  librarySelect.addEventListener('change', () => {
    if (!librarySelect.value) {
      updateAudioPreview(null);
      return;
    }
    fileInput.value = '';
    const selectedName = librarySelect.options[librarySelect.selectedIndex].text;
    document.getElementById('lyricsAudioName').textContent = selectedName;
    const selectedItem = library.find(item => item.path === librarySelect.value);
    const audioSrc = selectedItem?.url
      ? (window.dataUrl ? window.dataUrl(selectedItem.url) : selectedItem.url)
      : (window.dataUrl ? window.dataUrl(selectedName) : selectedName);
    updateAudioPreview(audioSrc, selectedName);
    applyMetadata(filenameMetadata(selectedName));
    fillMetadata();
  });
  [artistInput, titleInput].forEach(input => input.addEventListener('input', () => { delete input.dataset.autoFilled; }));
  document.getElementById('lyricsOffset').addEventListener('input', event => { document.getElementById('lyricsOffsetValue').textContent = `${Number(event.target.value).toFixed(1)}s`; });

  let mode = 'long';
  document.getElementById('lyricsModes').addEventListener('click', event => {
    const button = event.target?.closest?.('[data-mode]');
    if (!button) return;
    mode = button.dataset.mode;
    document.querySelectorAll('#lyricsModes button').forEach(item => {
      item.classList.toggle('active', item === button);
      item.setAttribute('aria-checked', String(item === button));
      item.tabIndex = item === button ? 0 : -1;
    });
    if (typeof renderBgCandidates === 'function' && currentBgCandidates.length) {
      renderBgCandidates(currentBgCandidates);
    }
  });
  document.getElementById('lyricsModes').addEventListener('keydown', event => {
    const buttons = [...event.currentTarget.querySelectorAll('[data-mode]')];
    const current = buttons.indexOf(document.activeElement);
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End', ' '].includes(event.key)) return;
    event.preventDefault();
    const index = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : event.key === 'ArrowLeft' ? (current - 1 + buttons.length) % buttons.length : event.key === 'ArrowRight' ? (current + 1) % buttons.length : current;
    buttons[index].click(); buttons[index].focus();
  });

  async function fillMetadata(file) {
    const requestVersion = ++metadataRequestVersion;
    const form = new FormData();
    if (file) form.append('audio', file);
    else form.append('audio_library_path', librarySelect.value);
    try {
      const response = await fetch(API + '/studio/audio/metadata', {
        method: 'POST',
        headers: { Authorization: `Bearer ${localStorage.getItem('flowra_session_token')}` },
        body: form
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error?.message || payload.error || text.metadataError);
      if (requestVersion !== metadataRequestVersion) return;
      applyMetadata(payload.metadata);
    } catch (_) {
      // Metadata is optional; rendering remains available with manually entered text.
    }
  }

  document.getElementById('lyricsSearch').addEventListener('click', async () => {
    const title = document.getElementById('lyricsTitle').value.trim();
    const artist = document.getElementById('lyricsArtist').value.trim();
    if (!title) return toast(text.titleRequired, 'error');
    const panel = document.getElementById('lyricsPreview');
    panel.textContent = text.searching;
    try {
      const result = await api('/studio/lyrics/search', { method: 'POST', body: JSON.stringify({ title, artist }) });
      panel.classList.remove('empty-state');
      panel.innerHTML = `<strong>${escapeHtml(result.track.artist || '')} - ${escapeHtml(result.track.title || title)}</strong>${result.lyrics.map(line => `<div><span>${line.time.toFixed(2)}s</span>${escapeHtml(line.text)}</div>`).join('')}`;
      if (result.lyrics && result.lyrics.length) {
        lastLyricsSnippet = result.lyrics.slice(0, 12).map(l => l.text).join(' ');
      }
    } catch (error) { panel.textContent = error.message || text.searchPrompt; }
  });

  // ---------------------------------------------------------------------------
  // AI Background Generator & Selector
  // ---------------------------------------------------------------------------
  let bgCount = 2;
  let selectedBackground = null;
  let lastLyricsSnippet = '';
  let currentBgCandidates = [];

  const bgCountSelector = document.getElementById('bgCountSelector');
  const bgContainer = document.getElementById('bgCandidatesContainer');
  const btnGenBg = document.getElementById('btnGenerateBg');

  bgCountSelector.addEventListener('click', event => {
    const btn = event.target?.closest?.('[data-count]');
    if (!btn) return;
    bgCount = Math.max(1, Math.min(2, Number(btn.dataset.count) || 2));
    bgCountSelector.querySelectorAll('.btn-pill').forEach(item => item.classList.toggle('active', item === btn));
  });

  function renderBgCandidates(images) {
    if (!images || !images.length) {
      bgContainer.innerHTML = `
        <div class="lyrics-bg-empty-state">
          <div class="lyrics-bg-empty-icon">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>
          </div>
          <div class="lyrics-bg-empty-content">
            <div class="lyrics-bg-empty-title">
              ${L('Mode Gradien Animasi Aktif (Default)', 'Procedural Animated Gradient Active')}
            </div>
            <div class="lyrics-bg-empty-desc">
              ${L('Secara default video menggunakan gradien dinamis yang bergerak halus. Pilih gaya visual di atas lalu klik <strong>Generate Background AI</strong> untuk membuat visual yang sesuai lirik lagu.', 'Default videos render with dynamic procedural gradients. Choose a visual style above and click <strong>Generate AI Background</strong> to create song-matching visuals.')}
            </div>
          </div>
        </div>
      `;
      return;
    }
    const isLong = mode === 'long';
    bgContainer.innerHTML = `
      <div class="lyrics-bg-grid">
        ${images.map(img => `
          <div class="lyrics-bg-item ${selectedBackground?.path === img.path ? 'active' : ''}" data-bg-path="${escapeHtml(img.path)}" data-bg-url="${escapeHtml(img.url)}" data-bg-name="${escapeHtml(img.name || img.theme || 'AI Background')}">
            <div class="lyrics-bg-thumb-wrap ${isLong ? 'mode-long' : ''}">
              <img class="lyrics-bg-thumb" src="${dataUrl(img.url)}" alt="${escapeHtml(img.name || 'AI Background')}" loading="lazy">
              ${selectedBackground?.path === img.path ? '<span class="lyrics-bg-badge-check">✓</span>' : ''}
              ${(img.isFallback || img.model === 'procedural-scenic' || img.isProcedural) ? `<span class="badge text-xs" style="position:absolute;bottom:6px;left:6px;background:rgba(16,185,129,0.92);color:#fff;backdrop-filter:blur(4px);padding:2px 6px;border-radius:4px;font-size:10px;font-weight:600">${L('Visual Kustom', 'Custom Visual')}</span>` : ''}
            </div>
            <div class="lyrics-bg-item-meta">
              <span class="lyrics-bg-item-title" title="${escapeHtml(img.theme || img.name)}">${escapeHtml(img.theme || img.name)}</span>
              <button type="button" class="btn btn-xs btn-ghost btn-bg-zoom" data-zoom-url="${escapeHtml(img.url)}" title="${L('Lihat Resolusi Penuh', 'View Full Resolution')}"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg></button>
            </div>
          </div>
        `).join('')}
      </div>
    `;
  }

  function selectBg(img) {
    selectedBackground = img;
    const bar = document.getElementById('bgSelectedBar');
    const nameEl = document.getElementById('bgSelectedName');
    if (img) {
      bar.hidden = false;
      bar.style.display = 'flex';
      const displayName = img.theme || img.name || 'AI Background';
      nameEl.textContent = displayName;
      nameEl.title = displayName;

      const isFallback = img.isFallback || img.model === 'procedural-scenic' || img.isProcedural;
      const badgeEl = bar.querySelector('.lyrics-bg-selected-badge');
      if (badgeEl) {
        bar.classList.remove('is-fallback-selected');
        badgeEl.className = 'badge badge-success text-xs lyrics-bg-selected-badge';
        if (isFallback) {
          badgeEl.textContent = `✓ ${L('Terpilih (Visual Kustom)', 'Selected (Custom Visual)')}`;
        } else {
          badgeEl.textContent = `✓ ${L('Terpilih', 'Selected')}`;
        }
      }
    } else {
      bar.hidden = true;
      bar.style.display = 'none';
      bar.classList.remove('is-fallback-selected');
      nameEl.textContent = '';
      const fallbackBanner = document.getElementById('bgFallbackBanner');
      if (fallbackBanner) {
        fallbackBanner.hidden = true;
        fallbackBanner.style.display = 'none';
      }
    }
    renderBgCandidates(currentBgCandidates);
  }

  bgContainer.addEventListener('click', event => {
    const zoomBtn = event.target?.closest?.('.btn-bg-zoom');
    if (zoomBtn) {
      event.stopPropagation();
      const zoomUrl = dataUrl(zoomBtn.dataset.zoomUrl);
      window.open(zoomUrl, '_blank');
      return;
    }
    const card = event.target?.closest?.('.lyrics-bg-item');
    if (!card) return;
    const path = card.dataset.bgPath;
    const found = currentBgCandidates.find(c => c.path === path);
    if (found) {
      selectBg(found);
    }
  });

  document.getElementById('btnResetBg').addEventListener('click', () => {
    selectBg(null);
    toast(L('Kembali ke gradient dinamis default.', 'Reverted to default procedural gradient.'), 'info');
  });

  function showCooldownConfirmationModal(cooldownData, onConfirm, onCancel) {
    const modalRoot = document.getElementById('modalRoot') || document.body;
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay open cooldown-modal-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');

    const durationStr = cooldownData.resetDuration || '~2-3 jam';
    const estimateTimeStr = cooldownData.resetEstimateTime || '';

    overlay.innerHTML = `
      <div class="modal cooldown-confirm-modal">
        <div class="cooldown-modal-header">
          <h4 class="cooldown-modal-title">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
            <span>${L('Kapasitas AI Generator Penuh (Cooldown)', 'AI Visual Generator in Cooldown')}</span>
          </h4>
          <button type="button" class="cooldown-modal-close" id="btnCooldownClose" aria-label="Tutup">&times;</button>
        </div>

        <div class="cooldown-modal-body">
          <div class="cooldown-status-banner">
            <div class="cooldown-status-icon">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
            </div>
            <div class="cooldown-status-info">
              <div class="cooldown-status-label">${L('Estimasi Kuota Pulih', 'Estimated Recovery Time')}</div>
              <div class="cooldown-status-timer">
                <span>${durationStr}</span>
                ${estimateTimeStr ? `<span class="cooldown-clock-badge">${estimateTimeStr}</span>` : ''}
              </div>
              <div class="cooldown-status-desc">
                ${L(
                  'Kapasitas visual model AI saat ini sedang mencapai limit sesi dari server pusat. Kuota paket Anda <strong>tetap utuh dan tidak berkurang</strong>.',
                  'AI visual capacity is currently at server session limit. Your plan tokens <strong>remain completely intact (0 tokens used)</strong>.'
                )}
              </div>
            </div>
          </div>

          <div class="cooldown-options-grid">
            <!-- Option 1: Procedural Engine (Free) -->
            <div class="cooldown-option-card primary-option">
              <div class="cooldown-option-head">
                <div class="cooldown-option-badge-wrap">
                  <span class="cooldown-option-badge badge-free">
                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>
                    ${L('Bebas Kuota (0 Token)', 'Free Quota (0 Tokens)')}
                  </span>
                </div>
                <h5 class="cooldown-option-title">${L('Lanjut Buat Visual Kustom', 'Generate Procedural Visual')}</h5>
                <p class="cooldown-option-desc">
                  ${L(
                    'Buat visual pemandangan artistik beresolusi tinggi (1024x1792) yang diselaraskan secara otomatis dengan suasana lirik lagu Anda.',
                    'Generate high-resolution artistic scenic visuals (1024x1792) tailored to song mood & lyrics.'
                  )}
                </p>
                <ul class="cooldown-option-features">
                  <li>
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>
                    <span>${L('Render instan (< 1 detik)', 'Instant render (< 1s)')}</span>
                  </li>
                  <li>
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>
                    <span>${L('100% bebas biaya & tanpa potong kuota', '100% free with 0 quota deducted')}</span>
                  </li>
                </ul>
              </div>
              <div class="cooldown-option-footer">
                <button type="button" class="btn btn-primary w-full btn-sm" id="btnActionProcedural">
                  ${L('Gunakan Visual Kustom', 'Use Procedural Visual')}
                </button>
              </div>
            </div>

            <!-- Option 2: Cancel / Wait for AI Reset -->
            <div class="cooldown-option-card">
              <div class="cooldown-option-head">
                <div class="cooldown-option-badge-wrap">
                  <span class="cooldown-option-badge badge-wait">
                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                    ${L('Simpan Kuota', 'Preserve Quota')}
                  </span>
                </div>
                <h5 class="cooldown-option-title">${L('Batal & Tunggu Kuota Pulih', 'Cancel & Wait for Quota')}</h5>
                <p class="cooldown-option-desc">
                  ${L(
                    'Batalkan proses saat ini tanpa memotong kuota sama sekali. Anda dapat mencoba kembali setelah estimasi waktu cooldown berakhir.',
                    'Cancel current generation without losing any tokens. You can retry after the cooldown period ends.'
                  )}
                </p>
                <ul class="cooldown-option-features">
                  <li>
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>
                    <span>${L('Kuota paket Anda tetap utuh', 'Your tokens remain intact')}</span>
                  </li>
                  <li>
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>
                    <span>${L('Gunakan gradient default sementara', 'Use default gradient in the meantime')}</span>
                  </li>
                </ul>
              </div>
              <div class="cooldown-option-footer">
                <button type="button" class="btn btn-outline w-full btn-sm" id="btnActionCancel">
                  ${L('Batal / Tunggu Kuota', 'Cancel / Wait')}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    function cleanup() {
      overlay.remove();
    }

    overlay.querySelector('#btnCooldownClose').addEventListener('click', () => {
      cleanup();
      if (typeof onCancel === 'function') onCancel();
    });

    overlay.querySelector('#btnActionCancel').addEventListener('click', () => {
      cleanup();
      if (typeof onCancel === 'function') onCancel();
    });

    overlay.querySelector('#btnActionProcedural').addEventListener('click', () => {
      cleanup();
      if (typeof onConfirm === 'function') onConfirm();
    });

    modalRoot.appendChild(overlay);
  }

  async function generateBackgroundsInternal(options = {}) {
    const title = titleInput.value.trim();
    const artist = artistInput.value.trim();
    if (!title && !artist) return toast(text.titleRequired, 'error');

    btnGenBg.disabled = true;
    const isLong = mode === 'long';
    const skeletonItems = Array.from({ length: bgCount }).map(() => `
      <div class="lyrics-bg-skeleton ${isLong ? 'mode-long' : ''}"></div>
    `).join('');
    bgContainer.innerHTML = `
      <div class="lyrics-bg-skeleton-grid">${skeletonItems}</div>
      <div class="lyrics-bg-loading-text">
        <span class="spinner spinner-sm"></span>
        <span>${options.confirmProcedural ? L('Membuat visual kustom prosedural...', 'Rendering procedural visual...') : L(`Menggubah konsep visual & memproses ${bgCount} background AI...`, `Generating ${bgCount} custom AI backgrounds...`)} <strong id="bgGenTimer" style="font-family:var(--font-mono);margin-left:4px">(0s)</strong></span>
      </div>
    `;

    let elapsedSec = 0;
    const timerInterval = setInterval(() => {
      elapsedSec++;
      const timerEl = document.getElementById('bgGenTimer');
      if (timerEl) timerEl.textContent = `(${elapsedSec}s)`;
    }, 1000);

    try {
      const selectedStyle = document.getElementById('bgStyleSelect').value;
      const requestPayload = {
        title,
        artist,
        lyrics: lastLyricsSnippet,
        mode,
        count: bgCount,
        style: selectedStyle,
        confirmProcedural: Boolean(options.confirmProcedural)
      };

      const result = await api('/studio/backgrounds/generate', {
        method: 'POST',
        timeout: 180000,
        body: JSON.stringify(requestPayload)
      });

      // Check if server indicated AI cooldown and requested interactive confirmation
      if (result.status === 'cooldown' || result.needsConfirmation) {
        clearInterval(timerInterval);
        btnGenBg.disabled = false;
        renderBgCandidates(currentBgCandidates);

        showCooldownConfirmationModal(result, () => {
          // User chose to proceed with procedural visual!
          generateBackgroundsInternal({ confirmProcedural: true });
        }, () => {
          // User chose to cancel / wait
          toast(L('Pembuatan background dibatalkan. Kuota paket Anda tetap utuh.', 'Background generation canceled. Your quota remains intact.'), 'info');
        });
        return;
      }

      if (result.images && result.images.length) {
        currentBgCandidates = result.images;
        selectBg(currentBgCandidates[0]);
        const isProcedural = Boolean(result.isProcedural || selectedStyle === 'procedural' || options.confirmProcedural);
        const fallbackBanner = document.getElementById('bgFallbackBanner');
        if (fallbackBanner) {
          fallbackBanner.hidden = true;
          fallbackBanner.style.display = 'none';
        }

        if (isProcedural) {
          toast(L('Visual kustom prosedural berhasil dibuat tanpa memotong kuota.', 'Procedural visual generated successfully with 0 quota deducted.'), 'success');
        } else {
          toast(L(`Berhasil membuat ${result.images.length} variasi background AI.`, `Generated ${result.images.length} AI background variations.`), 'success');
        }
      } else {
        renderBgCandidates(currentBgCandidates);
      }
    } catch (err) {
      renderBgCandidates(currentBgCandidates);
      toast(err.message || L('Gagal membuat background AI.', 'Failed generating AI background.'), 'error');
    } finally {
      clearInterval(timerInterval);
      btnGenBg.disabled = false;
      updateAiBgQuota();
    }
  }

  btnGenBg.addEventListener('click', () => {
    generateBackgroundsInternal();
  });

  async function updateAiBgQuota() {
    const badge = document.getElementById('bgQuotaBadge');
    if (!badge) return;
    try {
      const me = await api('/billing/me');
      if (me?.isAdmin) {
        badge.style.display = 'inline-flex';
        badge.textContent = `♾️ ${L('Bebas Kuota (Admin)', 'Unlimited (Admin)')}`;
        badge.className = 'badge text-xs badge-success';
        badge.title = L('Akses Administrator: Pembuatan background AI tanpa batas kuota', 'Admin Access: Unlimited AI image generation');
        return;
      }
      const limit = me?.planConfig?.ai_images;
      const used = me?.usage?.ai_images || 0;
      if (limit === undefined || limit === null) return;
      badge.style.display = 'inline-flex';
      if (limit === -1) {
        badge.textContent = `♾️ ${L('Unlimited', 'Unlimited')}`;
        badge.className = 'badge text-xs badge-success';
        badge.title = L('Kuota gambar AI tak terbatas', 'Unlimited AI images');
      } else {
        const remaining = Math.max(0, limit - used);
        badge.textContent = `${remaining}/${limit} ${L('gambar', 'images')}`;
        badge.className = `badge text-xs ${remaining === 0 ? 'badge-danger' : 'badge-subtle'}`;
        badge.title = L(`Sisa kuota gambar AI bulan ini: ${remaining} dari ${limit}`, `Remaining AI images this period: ${remaining} of ${limit}`);
      }
    } catch (_) {}
  }
  updateAiBgQuota();

  document.getElementById('bgUploadInput').addEventListener('change', async event => {
    const file = event.target.files[0];
    if (!file) return;
    const form = new FormData();
    form.append('image', file);
    try {
      const response = await fetch(API + '/studio/backgrounds/upload', {
        method: 'POST',
        headers: { Authorization: `Bearer ${localStorage.getItem('flowra_session_token')}` },
        body: form
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Gagal upload background');
      currentBgCandidates.unshift(payload.background);
      selectBg(payload.background);
      toast(L('Background kustom berhasil diunggah dan dipilih.', 'Custom background uploaded and selected.'), 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      event.target.value = '';
    }
  });

  document.getElementById('btnLibraryBg').addEventListener('click', async () => {
    try {
      const result = await api('/studio/backgrounds');
      if (result.backgrounds && result.backgrounds.length) {
        currentBgCandidates = result.backgrounds;
        renderBgCandidates(currentBgCandidates);
        toast(L(`Memuat ${result.backgrounds.length} gambar tersimpan.`, `Loaded ${result.backgrounds.length} saved backgrounds.`), 'info');
      } else {
        toast(L('Belum ada background tersimpan di galeri.', 'No saved backgrounds in gallery yet.'), 'info');
      }
    } catch (err) { toast(err.message, 'error'); }
  });

  function renderCompleted(data, button) {
    const progress = document.getElementById('lyricsProgress');
    const status = document.getElementById('lyricsStatus');
    progress.style.width = '100%';
    status.textContent = statusText(data.statusCode, data.status);
    const preview = data.outputPaths?.[0] ? `<video class="lyrics-preview-video" controls src="${dataUrl(data.outputPaths[0])}"></video>` : '';
    document.getElementById('lyricsResult').innerHTML = `${preview}<a class="btn btn-sm" href="tasks" data-spa>${text.queueLink} (${data.taskIds.join(', ')})</a>`;
    if (button) {
      button.disabled = false;
      button.innerHTML = L('Render & Masukkan Antrean', 'Render & Add to Queue');
    }
    localStorage.removeItem('flowra_lyrics_active_job');
  }

  function attachMonitor(job, button) {
    if (window.__lyricsMonitorCleanup) window.__lyricsMonitorCleanup();
    const monitor = document.getElementById('lyricsMonitor');
    const progress = document.getElementById('lyricsProgress');
    const status = document.getElementById('lyricsStatus');
    const log = document.getElementById('lyricsLog');
    const elapsed = document.getElementById('lyricsElapsed');
    monitor.hidden = false;
    let cancelButton = document.getElementById('lyricsCancel');
    if (!cancelButton) {
      cancelButton = document.createElement('button');
      cancelButton.type = 'button'; cancelButton.className = 'btn btn-sm btn-danger'; cancelButton.id = 'lyricsCancel';
      cancelButton.textContent = text.cancel;
      document.getElementById('lyricsMonitor').append(cancelButton);
    }
    progress.style.width = `${job.progress || 0}%`;
    status.textContent = statusText(job.statusCode);
    const startedAt = job.startedAt || Date.now();
    const updateElapsed = () => {
      const seconds = Math.floor((Date.now() - startedAt) / 1000);
      elapsed.textContent = `${text.elapsed}: ${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
    };
    updateElapsed();
    const elapsedTimer = setInterval(updateElapsed, 1000);
    const cleanup = () => {
      clearInterval(elapsedTimer);
      socket.off('studio:progress', onProgress);
      socket.off('studio:completed', onDone);
      socket.off('studio:failed', onFailed);
      if (window.__lyricsMonitorCleanup === cleanup) window.__lyricsMonitorCleanup = null;
      cancelButton.remove();
    };
    cancelButton.onclick = async () => {
      if (!(await confirmDialog(L('Batalkan render yang sedang berjalan?', 'Cancel the active render?'), { title: text.cancel, confirmText: text.cancel, danger: true }))) return;
      cancelButton.disabled = true;
      try { await api(`/studio/lyrics/jobs/${encodeURIComponent(job.id)}/cancel`, { method: 'POST' }); }
      catch (error) { cancelButton.disabled = false; toast(error.message || text.startError, 'error'); }
    };
    const onProgress = data => {
      if (data.jobId !== job.id) return;
      progress.style.width = `${data.progress || 0}%`;
      const message = statusText(data.statusCode, data.status || text.rendering);
      status.textContent = message;
      log.textContent = `${message}\n${log.textContent}`.slice(0, 8000);
    };
    const onDone = data => {
      if (data.jobId !== job.id) return;
      cleanup();
      renderCompleted(data, button);
      toast(text.queueReady, 'success');
    };
    const onFailed = data => {
      if (data.jobId !== job.id) return;
      cleanup();
      status.textContent = data.error;
      if (button) {
        button.disabled = false;
        button.innerHTML = L('Render & Masukkan Antrean', 'Render & Add to Queue');
      }
      localStorage.removeItem('flowra_lyrics_active_job');
      toast(data.error, 'error');
    };
    window.__lyricsMonitorCleanup = cleanup;
    socket.emit('studio:join', job.id);
    socket.on('studio:progress', onProgress);
    socket.on('studio:completed', onDone);
    socket.on('studio:failed', onFailed);
  }

  const savedJobId = localStorage.getItem('flowra_lyrics_active_job');
  if (savedJobId) {
    api(`/studio/lyrics/jobs/${encodeURIComponent(savedJobId)}`).then(result => {
      const job = result.job;
      if (job.status === 'completed') renderCompleted(job, document.getElementById('lyricsRender'));
      else if (job.status === 'failed') {
        document.getElementById('lyricsMonitor').hidden = false;
        document.getElementById('lyricsStatus').textContent = job.error || text.startError;
        localStorage.removeItem('flowra_lyrics_active_job');
      } else {
        document.getElementById('lyricsRender').disabled = true;
        attachMonitor(job, document.getElementById('lyricsRender'));
      }
    }).catch(() => localStorage.removeItem('flowra_lyrics_active_job'));
  }

  document.getElementById('lyricsVideoForm').addEventListener('submit', async event => {
    event.preventDefault();
    const title = document.getElementById('lyricsTitle').value.trim();
    const artist = document.getElementById('lyricsArtist').value.trim();
    const libraryPath = librarySelect.value;
    if (!fileInput.files[0] && !libraryPath) return toast(text.audioRequired, 'error');
    const form = new FormData();
    if (fileInput.files[0]) form.append('audio', fileInput.files[0]);
    form.append('audio_library_path', libraryPath);
    form.append('custom_lyrics_query', [artist, title].filter(Boolean).join(' - '));
    form.append('mode', mode);
    form.append('channel_id', document.getElementById('lyricsChannel').value);
    form.append('privacy', document.getElementById('lyricsPrivacy').value);
    form.append('offset', document.getElementById('lyricsOffset').value);
    if (selectedBackground?.path) {
      form.append('background_path', selectedBackground.path);
    }
    const scheduled = document.getElementById('lyricsSchedule').value;
    if (scheduled) form.append('scheduled_timestamp', String(wibLocalToUnix(scheduled)));
    const button = document.getElementById('lyricsRender');
    const originalButtonHtml = button.innerHTML;
    button.disabled = true;
    button.innerHTML = `<span class="spinner spinner-xs" style="margin-right:6px"></span><span>${L('Mengunggah & Memulai Render...', 'Uploading & Starting Render...')}</span>`;

    const monitor = document.getElementById('lyricsMonitor');
    const progress = document.getElementById('lyricsProgress');
    const status = document.getElementById('lyricsStatus');
    const log = document.getElementById('lyricsLog');
    const elapsed = document.getElementById('lyricsElapsed');
    if (monitor) {
      monitor.hidden = false;
      if (progress) progress.style.width = '6%';
      if (status) status.textContent = L('Mengunggah audio ke server...', 'Uploading audio to server...');
      if (log) log.textContent = `[Flowra Studio] ${new Date().toLocaleTimeString()} WIB: Mengirim audio & parameter render ke server...`;
      if (elapsed) elapsed.textContent = `${text.elapsed}: 00:00`;
      monitor.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    try {
      const result = await new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', API + '/studio/lyrics/render');
        xhr.setRequestHeader('Authorization', `Bearer ${localStorage.getItem('flowra_session_token')}`);
        xhr.upload.onprogress = (evt) => {
          if (evt.lengthComputable && progress && status) {
            const pct = Math.round((evt.loaded / evt.total) * 100);
            progress.style.width = `${Math.min(90, Math.max(6, Math.round(pct * 0.4)))}%`;
            status.textContent = `${L('Mengunggah audio', 'Uploading audio')} (${pct}%)...`;
          }
        };
        xhr.onload = () => {
          try {
            const json = JSON.parse(xhr.responseText);
            if (xhr.status >= 200 && xhr.status < 300) resolve(json);
            else reject(new Error(json.error?.message || json.error || text.startError));
          } catch (_) { reject(new Error(text.startError)); }
        };
        xhr.onerror = () => reject(new Error(L('Gagal terhubung ke server saat mengunggah file.', 'Network error while uploading audio.')));
        xhr.send(form);
      });

      toast(text.renderStarted, 'success');
      const job = { id: result.jobId, status: result.status, progress: 0, statusCode: 'starting_generator', startedAt: Date.now() };
      localStorage.setItem('flowra_lyrics_active_job', job.id);
      attachMonitor(job, button);
    } catch (error) {
      button.disabled = false;
      button.innerHTML = originalButtonHtml;
      if (status) status.textContent = error.message || text.startError;
      toast(error.message || text.startError, 'error');
    }
  });
};
