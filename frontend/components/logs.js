// Component: System & Activity Audit Logs (Admin only)
(function() {
  const LOG_ICONS = {
    logs: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line><polyline points="10 9 9 9 8 9"></polyline></svg>',
    refresh: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.19"/></svg>',
    download: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>',
    trash: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg>',
    search: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>',
    filter: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"></polygon></svg>',
    copy: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>',
    check: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>',
    x: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>',
    info: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>',
    alertTriangle: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>',
    xCircle: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line></svg>',
    chevronDown: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>',
    eye: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>'
  };

  const CAT_SVGS = {
    ai: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2"/><path d="M20 14h2"/></svg>',
    comment: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
    upload: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" x2="12" y1="3" y2="15"/></svg>',
    render: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><rect width="20" height="20" x="2" y="2" rx="2.18" ry="2.18"/><line x1="7" y1="2" x2="7" y2="22"/><line x1="17" y1="2" x2="17" y2="22"/></svg>',
    tiktok: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><rect width="14" height="20" x="5" y="2" rx="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>',
    scheduler: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>',
    optimizer: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>',
    lyrics: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
    billing: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M6 3h12l4 6-10 13L2 9Z"/></svg>',
    auth: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
    user: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
    channel: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><rect width="20" height="15" x="2" y="7" rx="2"/><polyline points="17 2 12 7 7 2"/></svg>',
    task: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/></svg>',
    system: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
    pin: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="12" y1="17" x2="12" y2="22"/><path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z"/></svg>'
  };

  const CATEGORY_META = {
    metadata_ai: { labelId: 'AI Metadata', labelEn: 'AI Metadata', icon: CAT_SVGS.ai, color: '#6366f1' },
    ai: { labelId: 'AI Metadata', labelEn: 'AI Metadata', icon: CAT_SVGS.ai, color: '#6366f1' },
    metadata: { labelId: 'AI Metadata', labelEn: 'AI Metadata', icon: CAT_SVGS.ai, color: '#6366f1' },

    auto_comment: { labelId: 'Auto Comment', labelEn: 'Auto Comment', icon: CAT_SVGS.comment, color: '#06b6d4' },
    comments: { labelId: 'Auto Comment', labelEn: 'Auto Comment', icon: CAT_SVGS.comment, color: '#06b6d4' },
    comment: { labelId: 'Auto Comment', labelEn: 'Auto Comment', icon: CAT_SVGS.comment, color: '#06b6d4' },

    upload: { labelId: 'Upload YouTube', labelEn: 'Upload YouTube', icon: CAT_SVGS.upload, color: '#10b981' },
    render: { labelId: 'Render Video', labelEn: 'Render Video', icon: CAT_SVGS.render, color: '#ec4899' },
    tiktok: { labelId: 'TikTok Shorts', labelEn: 'TikTok Shorts', icon: CAT_SVGS.tiktok, color: '#a855f7' },
    shorts: { labelId: 'TikTok Shorts', labelEn: 'TikTok Shorts', icon: CAT_SVGS.tiktok, color: '#a855f7' },

    scheduler: { labelId: 'Penjadwal', labelEn: 'Scheduler', icon: CAT_SVGS.scheduler, color: '#f59e0b' },
    optimizer: { labelId: 'Pengoptimal', labelEn: 'Optimizer', icon: CAT_SVGS.optimizer, color: '#eab308' },
    lyrics: { labelId: 'Video Lirik', labelEn: 'Lyrics Video', icon: CAT_SVGS.lyrics, color: '#8b5cf6' },
    billing: { labelId: 'Paket & Billing', labelEn: 'Billing & Plan', icon: CAT_SVGS.billing, color: '#3b82f6' },
    auth: { labelId: 'Autentikasi', labelEn: 'Authentication', icon: CAT_SVGS.auth, color: '#64748b' },
    user: { labelId: 'User Admin', labelEn: 'User Admin', icon: CAT_SVGS.user, color: '#14b8a6' },
    users: { labelId: 'User Admin', labelEn: 'User Admin', icon: CAT_SVGS.user, color: '#14b8a6' },
    channel: { labelId: 'Channel YT', labelEn: 'YT Channel', icon: CAT_SVGS.channel, color: '#ef4444' },
    task: { labelId: 'Task Antrean', labelEn: 'Queue Task', icon: CAT_SVGS.task, color: '#38bdf8' },
    tasks: { labelId: 'Task Antrean', labelEn: 'Queue Task', icon: CAT_SVGS.task, color: '#38bdf8' },
    system: { labelId: 'Sistem', labelEn: 'System', icon: CAT_SVGS.system, color: '#94a3b8' }
  };

  function getCategoryBadge(cat) {
    const isEN = window.currentLang === 'en';
    const key = String(cat || '').toLowerCase().trim();
    const meta = CATEGORY_META[key] || { 
      labelId: cat || 'Umum', 
      labelEn: cat || 'General', 
      icon: CAT_SVGS.pin, 
      color: '#64748b' 
    };
    const label = isEN ? meta.labelEn : meta.labelId;
    return `<span class="log-cat-pill" style="--cat-color: ${meta.color}"><span class="log-cat-ico">${meta.icon}</span><span>${escapeHtml(label)}</span></span>`;
  }

  function getLevelBadge(level) {
    const isEN = window.currentLang === 'en';
    const l = (level || 'info').toLowerCase();
    switch (l) {
      case 'error':
        return `<span class="badge-level badge-level-error">${LOG_ICONS.xCircle}<span>ERROR</span></span>`;
      case 'warn':
      case 'warning':
        return `<span class="badge-level badge-level-warn">${LOG_ICONS.alertTriangle}<span>${isEN ? 'WARN' : 'PERINGATAN'}</span></span>`;
      case 'success':
        return `<span class="badge-level badge-level-success">${LOG_ICONS.check}<span>${isEN ? 'SUCCESS' : 'SUKSES'}</span></span>`;
      case 'info':
      default:
        return `<span class="badge-level badge-level-info">${LOG_ICONS.info}<span>INFO</span></span>`;
    }
  }

  function formatActionTag(action) {
    if (!action) return '';
    const isEN = window.currentLang === 'en';
    const map = {
      'comments.reply_success': { id: 'Balas Komentar', en: 'Reply Comment' },
      'comments.check_start': { id: 'Cek Komentar', en: 'Check Comments' },
      'ai.generate_success': { id: 'Generate AI', en: 'AI Generated' },
      'ai.generate_failed': { id: 'AI Gagal', en: 'AI Failed' },
      'ai.generate_primary': { id: 'AI Primer', en: 'AI Primary' },
      'ai.generate_fallback': { id: 'AI Fallback', en: 'AI Fallback' },
      'upload.success': { id: 'Upload Sukses', en: 'Upload Success' },
      'upload.completed': { id: 'Upload Selesai', en: 'Upload Completed' },
      'upload.started': { id: 'Mulai Upload', en: 'Upload Started' },
      'upload.failed': { id: 'Upload Gagal', en: 'Upload Failed' },
      'upload.attempt_failed': { id: 'Percobaan Gagal', en: 'Attempt Failed' },
      'shorts.completed': { id: 'Shorts Selesai', en: 'Shorts Completed' },
      'shorts.started': { id: 'Mulai Shorts', en: 'Shorts Started' },
      'shorts.failed': { id: 'Shorts Gagal', en: 'Shorts Failed' },
      'render.completed': { id: 'Render Selesai', en: 'Render Completed' },
      'render.started': { id: 'Mulai Render', en: 'Render Started' },
      'render.failed': { id: 'Render Gagal', en: 'Render Failed' },
      'auth.login_success': { id: 'Login', en: 'Login' },
      'auth.logout': { id: 'Logout', en: 'Logout' },
      'task.event': { id: 'Task Event', en: 'Task Event' }
    };
    const item = map[action];
    const display = item ? (isEN ? item.en : item.id) : action;
    return `<span class="log-action-tag" title="Kode: ${escapeHtml(action)}">${escapeHtml(display)}</span>`;
  }

  function formatLogMessageText(msg, isEN) {
    if (!msg) return '-';
    if (isEN) return msg;

    let text = String(msg);
    if (text.startsWith('Background generation failed:')) {
      return text.replace('Background generation failed:', 'Generasi background gagal:');
    }
    if (text.startsWith('Failed generating fallback candidate')) {
      return text.replace('Failed generating fallback candidate', 'Gagal membuat kandidat cadangan');
    }
    if (text.startsWith('Failed generating candidate')) {
      return text.replace('Failed generating candidate', 'Gagal membuat kandidat');
    }
    if (text.includes('Image generation timeout (30s) exceeded.')) {
      return text.replace('Image generation timeout (30s) exceeded.', 'Batas waktu generasi gambar (30d) terlampaui.');
    }
    if (text.startsWith('Failed to parse AI background response:')) {
      return text.replace('Failed to parse AI background response:', 'Gagal membaca respons AI background:');
    }
    if (text.startsWith('Failed to generate AI backgrounds')) {
      return text.replace('Failed to generate AI backgrounds.', 'Gagal menghasilkan gambar AI.');
    }
    if (text.startsWith('Upload completed:')) {
      return text.replace('Upload completed:', 'Upload selesai:');
    }
    if (text.startsWith('Upload failed:')) {
      return text.replace('Upload failed:', 'Upload gagal:');
    }
    if (text.startsWith('Starting YouTube upload:')) {
      return text.replace('Starting YouTube upload:', 'Memulai upload YouTube:');
    }
    if (text.startsWith('Render completed:')) {
      return text.replace('Render completed:', 'Render selesai:');
    }
    if (text.startsWith('Render failed:')) {
      return text.replace('Render failed:', 'Render gagal:');
    }
    if (text.startsWith('Starting video render:')) {
      return text.replace('Starting video render:', 'Memulai render video:');
    }
    if (text.startsWith('TikTok Shorts processing completed:')) {
      return text.replace('TikTok Shorts processing completed:', 'Pemrosesan TikTok Shorts selesai:');
    }
    if (text.startsWith('TikTok Shorts processing failed:')) {
      return text.replace('TikTok Shorts processing failed:', 'Pemrosesan TikTok Shorts gagal:');
    }
    if (text.startsWith('Processing TikTok Shorts:')) {
      return text.replace('Processing TikTok Shorts:', 'Memproses TikTok Shorts:');
    }
    if (text.startsWith('Video optimization #') && text.includes('completed')) {
      return text.replace('completed', 'selesai').replace('Video optimization', 'Optimasi video');
    }
    if (text.startsWith('Video optimization #') && text.includes('failed:')) {
      return text.replace('failed:', 'gagal:').replace('Video optimization', 'Optimasi video');
    }
    if (text.startsWith('Video optimization started')) {
      return text.replace('Video optimization started', 'Optimasi video dimulai');
    }
    if (text.includes('successfully uploaded to YouTube')) {
      return text.replace('successfully uploaded to YouTube', 'berhasil di-upload ke YouTube');
    }
    if (text.includes('logged in successfully')) {
      return text.replace('logged in successfully', 'berhasil login');
    }
    if (text.includes('logged out')) {
      return text.replace('logged out', 'keluar sesi');
    }
    if (text.includes('updated password successfully')) {
      return text.replace('updated password successfully', 'berhasil memperbarui kata sandi');
    }
    if (text.includes('Password change failed')) {
      return text.replace('Password change failed', 'Gagal mengubah kata sandi');
    }
    if (text.includes('New user registered:')) {
      return text.replace('New user registered:', 'Pengguna baru terdaftar:');
    }
    if (text.includes('created (prefix:')) {
      return text.replace('created', 'berhasil dibuat');
    }
    if (text.includes('revoked')) {
      return text.replace('revoked', 'dicabut/dihapus');
    }
    if (text.includes('purged all system logs')) {
      return text.replace('purged all system logs', 'menghapus seluruh log sistem');
    }
    if (text.includes('purged logs older than')) {
      return text.replace('purged logs older than', 'membersihkan log sistem lebih dari');
    }
    if (text.startsWith('Telegram test notification sent successfully')) {
      return 'Tes notifikasi Telegram berhasil dikirim ke topic.';
    }
    if (text.startsWith('Telegram test notification failed:')) {
      return text.replace('Telegram test notification failed:', 'Tes notifikasi Telegram gagal:');
    }
    if (text.startsWith('YouTube channel successfully connected')) {
      return 'Channel YouTube berhasil terhubung via OAuth.';
    }
    if (text.startsWith('Failed to connect YouTube channel')) {
      return text.replace('Failed to connect YouTube channel via OAuth:', 'Gagal menghubungkan channel YouTube:');
    }
    if (text.includes('disconnected')) {
      return text.replace('disconnected', 'diputus/dihapus');
    }
    if (text.includes('updated settings')) {
      return text.replace('updated settings', 'memperbarui pengaturan');
    }
    if (text.startsWith('Metadata for video') && text.includes('successfully synced to YouTube')) {
      return text.replace('Metadata for video', 'Metadata video').replace('successfully synced to YouTube', 'berhasil disinkronkan ke YouTube');
    }
    if (text.startsWith('Failed to sync metadata to YouTube:')) {
      return text.replace('Failed to sync metadata to YouTube:', 'Gagal sinkronisasi metadata ke YouTube:');
    }
    if (text.startsWith('Lyrics video render failed.')) {
      return 'Render video lirik gagal. Silakan periksa file audio dan coba lagi.';
    }
    if (text.startsWith('Lyrics Video enqueued for upload:')) {
      return text.replace('Lyrics Video enqueued for upload:', 'Video lirik siap masuk antrean upload:');
    }
    if (text.startsWith('Lyrics Video rendered successfully.')) {
      return text.replace('Lyrics Video rendered successfully. Assign a channel before upload:', 'Video lirik selesai dirender. Pilih channel sebelum upload:');
    }

    return text;
  }

  function formatWibTimestamp(ts) {
    if (!ts) return '-';
    const date = new Date(ts < 1e12 ? ts * 1000 : ts);
    const isEN = window.currentLang === 'en';
    return date.toLocaleString(isEN ? 'en-US' : 'id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });
  }

  function formatRelativeTime(ts) {
    if (!ts) return '';
    const now = Date.now();
    const millis = ts < 1e12 ? ts * 1000 : ts;
    const diff = Math.floor((now - millis) / 1000);
    const isEN = window.currentLang === 'en';
    if (diff < 5) return isEN ? 'just now' : 'baru saja';
    if (diff < 60) return isEN ? `${diff}s ago` : `${diff}d lalu`;
    if (diff < 3600) return isEN ? `${Math.floor(diff / 60)}m ago` : `${Math.floor(diff / 60)}m lalu`;
    if (diff < 86400) return isEN ? `${Math.floor(diff / 3600)}h ago` : `${Math.floor(diff / 3600)}j lalu`;
    return isEN ? `${Math.floor(diff / 86400)}d ago` : `${Math.floor(diff / 86400)}h lalu`;
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function syntaxHighlightJson(json) {
    if (typeof json !== 'string') {
      json = JSON.stringify(json, null, 2);
    }
    if (!json) return '<span class="json-empty">null</span>';
    json = escapeHtml(json);
    return json.replace(/("(\\u[a-zA-Z0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+\-]?\d+)?)/g, function (match) {
      let cls = 'json-number';
      if (/^"/.test(match)) {
        if (/:$/.test(match)) {
          cls = 'json-key';
        } else {
          cls = 'json-string';
        }
      } else if (/true|false/.test(match)) {
        cls = 'json-boolean';
      } else if (/null/.test(match)) {
        cls = 'json-null';
      }
      return '<span class="' + cls + '">' + match + '</span>';
    });
  }

  async function renderLogs() {
    const root = document.getElementById('view');
    const en = () => window.currentLang === 'en';
    const Lx = (idStr, enStr) => en() ? enStr : idStr;

    const user = JSON.parse(localStorage.getItem('flowra_user') || '{}');
    const isAdmin = ['admin', 'super_admin'].includes(user.role);
    const isSuperAdmin = user.role === 'super_admin';

    if (!isAdmin) {
      root.innerHTML = `
        <div class="empty-state" style="padding:60px 20px;">
          <h3>${Lx('Akses Ditolak', 'Access Denied')}</h3>
          <p>${Lx('Halaman ini khusus untuk Administrator.', 'This page is for Administrators only.')}</p>
        </div>
      `;
      return;
    }

    // State
    let currentPage = 1;
    let limit = 50;
    let totalLogs = 0;
    let totalPages = 1;
    let filterCategory = 'all';
    let filterLevel = 'all';
    let filterUserId = 'all';
    let filterDate = 'all';
    let searchQuery = '';
    let isLive = true;
    let activeLogs = [];
    let logLookup = new Map();

    root.innerHTML = `
      <div class="page-fade logs-page">
        <!-- Page Header -->
        <div class="page-head logs-head">
          <div class="page-head-text">
            <h2>${LOG_ICONS.logs}<span>${Lx('Log Sistem & Audit Aktivitas', 'System & Activity Audit Logs')}</span></h2>
            <p>${Lx('Audit trail lengkap aktivitas akun, background task, AI fallback, auto-comment, scheduler, hingga error sistem.', 'Comprehensive audit trail of user activity, background tasks, AI fallbacks, auto-replies, and system errors.')}</p>
          </div>
          <div class="page-head-actions logs-head-actions">
            <!-- Live toggle -->
            <button class="btn btn-outline live-toggle-btn active" id="btnLiveToggle" title="${Lx('Jeda atau jalankan pembaruan otomatis', 'Pause or resume live stream')}">
              <span class="live-dot-pulse"></span>
              <span id="liveStatusText">${Lx('Live Feed: Aktif', 'Live Feed: On')}</span>
            </button>

            <!-- Refresh button -->
            <button class="btn btn-secondary" id="btnRefreshLogs" title="${Lx('Muat ulang log', 'Refresh logs')}">
              ${LOG_ICONS.refresh}<span>${Lx('Refresh', 'Refresh')}</span>
            </button>

            <!-- Export dropdown -->
            <div class="tb-menu logs-export-menu">
              <button class="btn btn-secondary" id="btnExportMenu" aria-haspopup="true" aria-expanded="false">
                ${LOG_ICONS.download}<span>${Lx('Ekspor', 'Export')}</span>${LOG_ICONS.chevronDown}
              </button>
              <div class="tb-dropdown" id="dropdownExportLogs" role="menu">
                <button class="tb-dropdown-item" id="btnExportCsv" role="menuitem">
                  <span class="tb-dd-body">
                    <span class="tb-dd-title">${Lx('Ekspor ke CSV', 'Export to CSV')}</span>
                    <span class="tb-dd-sub">${Lx('Format spreadsheet (.csv)', 'Spreadsheet format (.csv)')}</span>
                  </span>
                </button>
                <button class="tb-dropdown-item" id="btnExportJson" role="menuitem">
                  <span class="tb-dd-body">
                    <span class="tb-dd-title">${Lx('Ekspor ke JSON', 'Export to JSON')}</span>
                    <span class="tb-dd-sub">${Lx('Data mentah terstruktur (.json)', 'Structured raw data (.json)')}</span>
                  </span>
                </button>
              </div>
            </div>

            ${isSuperAdmin ? `
              <button class="btn btn-danger" id="btnClearLogs" title="${Lx('Bersihkan riwayat log lama', 'Purge old logs')}">
                ${LOG_ICONS.trash}<span>${Lx('Bersihkan Log', 'Purge Logs')}</span>
              </button>
            ` : ''}
          </div>
        </div>

        <!-- KPI Summary Cards -->
        <div class="kpi-grid logs-kpi-grid">
          <div class="kpi-card" id="kpiCardTotal">
            <div class="kpi-head"><span class="kpi-label">${Lx('Total Log', 'Total Logs')}</span><span class="kpi-icon blue">${LOG_ICONS.logs}</span></div>
            <div class="kpi-value" id="kpiTotal">–</div>
            <div class="kpi-foot"><span>${Lx('seluruh catatan tersimpan', 'total recorded events')}</span></div>
          </div>
          <div class="kpi-card" id="kpiCardSuccess">
            <div class="kpi-head"><span class="kpi-label">${Lx('Sukses', 'Success')}</span><span class="kpi-icon green">${LOG_ICONS.check}</span></div>
            <div class="kpi-value" id="kpiSuccess">–</div>
            <div class="kpi-foot"><span>${Lx('operasi berhasil', 'successful operations')}</span></div>
          </div>
          <div class="kpi-card" id="kpiCardWarn">
            <div class="kpi-head"><span class="kpi-label">${Lx('Peringatan', 'Warnings')}</span><span class="kpi-icon orange">${LOG_ICONS.alertTriangle}</span></div>
            <div class="kpi-value" id="kpiWarn">–</div>
            <div class="kpi-foot"><span>${Lx('peringatan & fallback', 'warnings & fallbacks')}</span></div>
          </div>
          <div class="kpi-card" id="kpiCardError">
            <div class="kpi-head"><span class="kpi-label">${Lx('Error', 'Errors')}</span><span class="kpi-icon red">${LOG_ICONS.x}</span></div>
            <div class="kpi-value" id="kpiError">–</div>
            <div class="kpi-foot"><span>${Lx('kegagalan sistem/proses', 'failed processes & errors')}</span></div>
          </div>
        </div>

        <!-- Filter & Search Toolbar -->
        <div class="card logs-filter-card">
          <div class="logs-filter-toolbar">
            <!-- Search bar -->
            <div class="search-field logs-search">
              ${LOG_ICONS.search}
              <input type="text" id="logSearchInput" placeholder="${Lx('Cari pesan, aksi, IP, username, atau detail...', 'Search message, action, IP, user, details...')}">
            </div>

            <!-- Level filter -->
            <div class="logs-filter-select-wrap">
              <select id="logLevelSelect" class="select">
                <option value="all">${Lx('Semua Level', 'All Levels')}</option>
                <option value="error">Error</option>
                <option value="warn">${Lx('Peringatan', 'Warning')}</option>
                <option value="success">${Lx('Sukses', 'Success')}</option>
                <option value="info">ℹ️ Info</option>
              </select>
            </div>

            <!-- Category filter -->
            <div class="logs-filter-select-wrap">
              <select id="logCategorySelect" class="select">
                <option value="all">${Lx('Semua Kategori', 'All Categories')}</option>
                <option value="ai">AI Metadata</option>
                <option value="comments">Auto Comment</option>
                <option value="upload">${Lx('Upload YouTube', 'YouTube Upload')}</option>
                <option value="render">${Lx('Render Video', 'Video Render')}</option>
                <option value="shorts">TikTok Shorts</option>
                <option value="scheduler">${Lx('Penjadwal', 'Scheduler')}</option>
                <option value="optimizer">${Lx('Pengoptimal', 'Optimizer')}</option>
                <option value="lyrics">${Lx('Video Lirik', 'Lyrics Video')}</option>
                <option value="billing">${Lx('Paket & Billing', 'Plan & Billing')}</option>
                <option value="auth">${Lx('Autentikasi', 'Authentication')}</option>
                <option value="user">${Lx('User Admin', 'User Admin')}</option>
                <option value="channel">${Lx('Channel YouTube', 'YouTube Channel')}</option>
                <option value="task">${Lx('Task Antrean', 'Queue Task')}</option>
                <option value="system">${Lx('Sistem', 'System')}</option>
              </select>
            </div>

            <!-- User filter -->
            <div class="logs-filter-select-wrap">
              <select id="logUserSelect" class="select">
                <option value="all">${Lx('Semua Pengguna', 'All Users')}</option>
              </select>
            </div>

            <!-- Date filter -->
            <div class="logs-filter-select-wrap">
              <select id="logDateSelect" class="select">
                <option value="all">${Lx('Semua Waktu', 'All Time')}</option>
                <option value="today">${Lx('Hari Ini', 'Today')}</option>
                <option value="7d">${Lx('7 Hari Terakhir', 'Last 7 Days')}</option>
                <option value="30d">${Lx('30 Hari Terakhir', 'Last 30 Days')}</option>
              </select>
            </div>

            <!-- Reset Filters -->
            <button class="btn btn-outline" id="btnResetFilters" title="${Lx('Reset semua filter', 'Reset all filters')}">
              <span>${Lx('Reset Filter', 'Reset')}</span>
            </button>
          </div>
        </div>

        <!-- Logs Table Panel -->
        <div class="card data-panel logs-panel">
          <div class="data-scroll logs-scroll">
            <table class="data-table logs-table">
              <thead>
                <tr>
                  <th style="width: 155px;">${Lx('Waktu (WIB)', 'Timestamp (WIB)')}</th>
                  <th style="width: 115px;">Level</th>
                  <th style="width: 150px;">${Lx('Kategori', 'Category')}</th>
                  <th>${Lx('Aksi & Pesan', 'Action & Message')}</th>
                  <th style="width: 160px;">${Lx('User / Sumber', 'User / Source')}</th>
                  <th style="width: 75px; text-align: center;">${Lx('Detail', 'Details')}</th>
                </tr>
              </thead>
              <tbody id="logsTableBody">
                <tr>
                  <td colspan="6" style="padding: 40px; text-align: center; color: var(--text-muted);">
                    <div class="logs-loading-spinner">${Lx('Memuat log sistem...', 'Loading system logs...')}</div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <!-- Logs Mobile List (Fallback for mobile screens) -->
          <div class="logs-mobile-list" id="logsMobileList"></div>

          <!-- Pagination Bar -->
          <div class="logs-pagination-bar" id="logsPaginationBar">
            <div class="logs-pagination-info" id="logsPaginationInfo">
              ${Lx('Menampilkan', 'Showing')} <span id="pagShowingStart">0</span> - <span id="pagShowingEnd">0</span> ${Lx('dari', 'of')} <span id="pagTotalCount">0</span> log
            </div>
            <div class="logs-pagination-controls">
              <div class="logs-page-size-wrap">
                <label for="logPageSizeSelect" class="logs-page-size-label">${Lx('Baris:', 'Rows:')}</label>
                <select id="logPageSizeSelect" class="select select-sm custom-select-inline">
                  <option value="25">25</option>
                  <option value="50" selected>50</option>
                  <option value="100">100</option>
                </select>
              </div>
              <button class="btn btn-outline btn-sm" id="btnPrevPage" disabled>
                &larr; ${Lx('Sebelumnya', 'Prev')}
              </button>
              <span class="logs-page-indicator" id="pagIndicator">1 / 1</span>
              <button class="btn btn-outline btn-sm" id="btnNextPage" disabled>
                ${Lx('Berikutnya', 'Next')} &rarr;
              </button>
            </div>
          </div>
        </div>
      </div>
    `;

    // References
    const tableBody = document.getElementById('logsTableBody');
    const mobileList = document.getElementById('logsMobileList');
    const searchInput = document.getElementById('logSearchInput');
    const levelSelect = document.getElementById('logLevelSelect');
    const categorySelect = document.getElementById('logCategorySelect');
    const userSelect = document.getElementById('logUserSelect');
    const dateSelect = document.getElementById('logDateSelect');
    const pageSizeSelect = document.getElementById('logPageSizeSelect');
    const btnPrev = document.getElementById('btnPrevPage');
    const btnNext = document.getElementById('btnNextPage');
    const btnRefresh = document.getElementById('btnRefreshLogs');
    const btnReset = document.getElementById('btnResetFilters');
    const btnLiveToggle = document.getElementById('btnLiveToggle');
    const liveStatusText = document.getElementById('liveStatusText');

    // Export Dropdown
    const btnExportMenu = document.getElementById('btnExportMenu');
    const dropdownExport = document.getElementById('dropdownExportLogs');
    if (btnExportMenu && dropdownExport) {
      btnExportMenu.addEventListener('click', (e) => {
        e.stopPropagation();
        dropdownExport.classList.toggle('open');
        btnExportMenu.setAttribute('aria-expanded', String(dropdownExport.classList.contains('open')));
      });
      document.getElementById('btnExportCsv')?.addEventListener('click', () => {
        dropdownExport.classList.remove('open');
        exportLogs('csv');
      });
      document.getElementById('btnExportJson')?.addEventListener('click', () => {
        dropdownExport.classList.remove('open');
        exportLogs('json');
      });
    }

    // Clear Logs Button
    const btnClear = document.getElementById('btnClearLogs');
    if (btnClear) {
      btnClear.addEventListener('click', () => openClearLogsModal());
    }

    // Live toggle
    btnLiveToggle.addEventListener('click', () => {
      isLive = !isLive;
      btnLiveToggle.classList.toggle('active', isLive);
      liveStatusText.textContent = isLive ? Lx('Live Feed: Aktif', 'Live Feed: On') : Lx('Live Feed: Jeda', 'Live Feed: Paused');
    });

    // Debounced search
    let searchTimeout = null;
    searchInput.addEventListener('input', () => {
      clearTimeout(searchTimeout);
      searchTimeout = setTimeout(() => {
        searchQuery = searchInput.value.trim();
        currentPage = 1;
        fetchLogs();
      }, 350);
    });

    // Select filters
    levelSelect.addEventListener('change', () => {
      filterLevel = levelSelect.value;
      currentPage = 1;
      fetchLogs();
    });

    categorySelect.addEventListener('change', () => {
      filterCategory = categorySelect.value;
      currentPage = 1;
      fetchLogs();
    });

    userSelect.addEventListener('change', () => {
      filterUserId = userSelect.value;
      currentPage = 1;
      fetchLogs();
    });

    dateSelect.addEventListener('change', () => {
      filterDate = dateSelect.value;
      currentPage = 1;
      fetchLogs();
    });

    pageSizeSelect.addEventListener('change', () => {
      limit = parseInt(pageSizeSelect.value, 10) || 50;
      currentPage = 1;
      fetchLogs();
    });

    btnPrev.addEventListener('click', () => {
      if (currentPage > 1) {
        currentPage--;
        fetchLogs();
        const logsTable = document.getElementById('logsTableBody') || document.getElementById('logsContainer') || document.getElementById('view');
        if (window.scrollToPageTop) window.scrollToPageTop(logsTable);
      }
    });

    btnNext.addEventListener('click', () => {
      if (currentPage < totalPages) {
        currentPage++;
        fetchLogs();
        const logsTable = document.getElementById('logsTableBody') || document.getElementById('logsContainer') || document.getElementById('view');
        if (window.scrollToPageTop) window.scrollToPageTop(logsTable);
      }
    });

    btnRefresh.addEventListener('click', () => {
      fetchLogs();
      toast(Lx('Memperbarui log sistem...', 'Refreshing logs...'), 'info');
    });

    btnReset.addEventListener('click', () => {
      searchInput.value = '';
      levelSelect.value = 'all';
      categorySelect.value = 'all';
      userSelect.value = 'all';
      dateSelect.value = 'all';
      searchQuery = '';
      filterLevel = 'all';
      filterCategory = 'all';
      filterUserId = 'all';
      filterDate = 'all';
      currentPage = 1;
      fetchLogs();
    });

    // Helper to calculate date range params
    function getDateParams() {
      const now = Math.floor(Date.now() / 1000);
      if (filterDate === 'today') {
        const startOfDay = new Date();
        startOfDay.setHours(0, 0, 0, 0);
        return { date_from: Math.floor(startOfDay.getTime() / 1000) };
      }
      if (filterDate === '7d') {
        return { date_from: now - (7 * 86400) };
      }
      if (filterDate === '30d') {
        return { date_from: now - (30 * 86400) };
      }
      return {};
    }

    // Fetch logs from API
    async function fetchLogs() {
      try {
        const params = new URLSearchParams({
          page: String(currentPage),
          limit: String(limit),
          level: filterLevel,
          category: filterCategory,
          user_id: filterUserId,
          search: searchQuery
        });

        const dateRange = getDateParams();
        if (dateRange.date_from) params.set('date_from', String(dateRange.date_from));
        if (dateRange.date_to) params.set('date_to', String(dateRange.date_to));

        const res = await api(`/logs?${params.toString()}`);
        if (!res || !res.success) {
          throw new Error(res?.error || 'Gagal memuat log');
        }

        activeLogs = res.logs || [];
        totalLogs = res.pagination?.total || 0;
        totalPages = res.pagination?.totalPages || 1;

        // Populate users dropdown if empty
        if (userSelect.options.length <= 1 && Array.isArray(res.users)) {
          res.users.forEach(u => {
            const opt = document.createElement('option');
            opt.value = u.id;
            opt.textContent = `${u.username} (${u.role})`;
            userSelect.appendChild(opt);
          });
          if (window.enhanceSelect) window.enhanceSelect(userSelect);
        }

        // Update KPIs
        updateKpis(res.stats || {});

        // Render Table & Mobile
        renderTableRows(activeLogs);

        // Update Pagination controls
        updatePaginationUI();
      } catch (err) {
        console.error('[LogsView] Fetch error:', err);
        tableBody.innerHTML = `
          <tr>
            <td colspan="6" style="padding: 40px; text-align: center; color: var(--error);">
              ${escapeHtml(err.message)}
            </td>
          </tr>
        `;
        mobileList.innerHTML = `<div class="empty-state text-sm">${escapeHtml(err.message)}</div>`;
      }
    }

    function updateKpis(stats) {
      document.getElementById('kpiTotal').textContent = Number(stats.total || 0).toLocaleString('id-ID');
      document.getElementById('kpiSuccess').textContent = Number(stats.success || 0).toLocaleString('id-ID');
      document.getElementById('kpiWarn').textContent = Number(stats.warnings || 0).toLocaleString('id-ID');
      document.getElementById('kpiError').textContent = Number(stats.errors || 0).toLocaleString('id-ID');
    }

    function updatePaginationUI() {
      const start = totalLogs === 0 ? 0 : ((currentPage - 1) * limit) + 1;
      const end = Math.min(totalLogs, currentPage * limit);

      document.getElementById('pagShowingStart').textContent = start;
      document.getElementById('pagShowingEnd').textContent = end;
      document.getElementById('pagTotalCount').textContent = Number(totalLogs).toLocaleString('id-ID');
      document.getElementById('pagIndicator').textContent = `${currentPage} / ${totalPages}`;

      btnPrev.disabled = currentPage <= 1;
      btnNext.disabled = currentPage >= totalPages;
    }

    function renderTableRows(logs) {
      logLookup.clear();

      if (!logs || logs.length === 0) {
        tableBody.innerHTML = `
          <tr>
            <td colspan="6" style="padding: 50px 20px; text-align: center; color: var(--text-muted);">
              ${Lx('Tidak ada log yang cocok dengan filter.', 'No logs matching current filter.')}
            </td>
          </tr>
        `;
        mobileList.innerHTML = `
          <div class="empty-state" style="padding: 30px 10px;">
            ${Lx('Tidak ada log yang cocok dengan filter.', 'No logs matching current filter.')}
          </div>
        `;
        return;
      }

      // Desktop table
      tableBody.innerHTML = logs.map(row => {
        logLookup.set(String(row.id), row);
        const wibTime = formatWibTimestamp(row.created_at);
        const relTime = formatRelativeTime(row.created_at);
        const levelBadge = getLevelBadge(row.level);
        const catBadge = getCategoryBadge(row.category);
        const hasDetails = Boolean(row.details || row.task_id || row.ip_address);

        let userHtml = `<span class="log-user-badge log-user-system">${Lx('Sistem', 'System')}</span>`;
        if (row.username) {
          const initial = row.username.charAt(0).toUpperCase();
          userHtml = `
            <div class="log-user-badge" title="User ID: ${row.user_id || '-'}">
              <span class="log-user-avatar">${escapeHtml(initial)}</span>
              <div class="log-user-meta">
                <span class="log-user-name">${escapeHtml(row.username)}</span>
                <span class="log-user-role">${escapeHtml(row.user_role || 'user')}</span>
              </div>
            </div>
          `;
        }

        const displayMsg = formatLogMessageText(row.message || row.event || '-', window.currentLang === 'en');
        return `
          <tr class="log-table-row" data-log-id="${row.id}">
            <td class="log-col-time">
              <div class="log-time-wib">${wibTime}</div>
              <div class="log-time-rel">${relTime}</div>
            </td>
            <td class="log-col-level">${levelBadge}</td>
            <td class="log-col-cat">${catBadge}</td>
            <td class="log-col-msg">
              <div class="log-msg-wrap">
                ${formatActionTag(row.action)}
                <span class="log-msg-text" title="Machine: ${escapeHtml(row.message || '')}">${escapeHtml(displayMsg)}</span>
              </div>
              ${row.task_id ? `<div class="log-task-hint">Task #${row.task_id}${row.metadata_title ? ': ' + escapeHtml(row.metadata_title) : ''}</div>` : ''}
            </td>
            <td class="log-col-user">
              ${userHtml}
              ${row.ip_address ? `<div class="log-ip-text" title="IP Address">${escapeHtml(row.ip_address)}</div>` : ''}
            </td>
            <td class="log-col-actions" style="text-align: center;">
              <button class="btn btn-icon-only icon-btn-tone-blue btn-view-log-detail" data-log-id="${row.id}" title="${Lx('Lihat Detail', 'View Details')}">
                ${LOG_ICONS.eye}
              </button>
            </td>
          </tr>
        `;
      }).join('');

      // Mobile Card List
      mobileList.innerHTML = logs.map(row => {
        const wibTime = formatWibTimestamp(row.created_at);
        const relTime = formatRelativeTime(row.created_at);
        const levelBadge = getLevelBadge(row.level);
        const catBadge = getCategoryBadge(row.category);
        const displayMsg = formatLogMessageText(row.message || row.event || '-', window.currentLang === 'en');

        return `
          <div class="log-mobile-card log-card-${row.level || 'info'}" data-log-id="${row.id}">
            <div class="log-m-head">
              <div class="log-m-badges">
                ${levelBadge}
                ${catBadge}
              </div>
              <div class="log-m-time">${relTime}</div>
            </div>
            <div class="log-m-body">
              <div class="log-msg-wrap">
                ${formatActionTag(row.action)}
                <span class="log-m-msg" title="Machine: ${escapeHtml(row.message || '')}">${escapeHtml(displayMsg)}</span>
              </div>
              ${row.task_id ? `<div class="log-task-hint">Task #${row.task_id}${row.metadata_title ? ': ' + escapeHtml(row.metadata_title) : ''}</div>` : ''}
            </div>
            <div class="log-m-foot">
              <div class="log-m-user">
                <span>${escapeHtml(row.username || Lx('Sistem', 'System'))}</span>
                ${row.ip_address ? `<span>• ${escapeHtml(row.ip_address)}</span>` : ''}
              </div>
              <button class="btn btn-outline btn-xs btn-view-log-detail" data-log-id="${row.id}">
                ${LOG_ICONS.eye}<span>${Lx('Detail', 'Details')}</span>
              </button>
            </div>
          </div>
        `;
      }).join('');

      // Attach detail click listeners
      document.querySelectorAll('.btn-view-log-detail').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const logId = btn.getAttribute('data-log-id');
          const rowData = logLookup.get(logId);
          if (rowData) openLogDetailModal(rowData);
        });
      });
    }

    // Modal: Detail JSON & Metadata
    function openLogDetailModal(log) {
      const rootModal = document.getElementById('modalRoot');
      const wibTime = formatWibTimestamp(log.created_at);
      const levelBadge = getLevelBadge(log.level);
      const catBadge = getCategoryBadge(log.category);

      let detailsContent = log.details;
      let rawJsonString = '';
      if (detailsContent) {
        if (typeof detailsContent === 'object') {
          rawJsonString = JSON.stringify(detailsContent, null, 2);
        } else {
          try {
            const parsed = JSON.parse(detailsContent);
            rawJsonString = JSON.stringify(parsed, null, 2);
          } catch (_) {
            rawJsonString = String(detailsContent);
          }
        }
      } else {
        rawJsonString = JSON.stringify({
          id: log.id,
          level: log.level,
          category: log.category,
          action: log.action,
          message: log.message,
          timestamp: wibTime,
          user: log.username || 'System'
        }, null, 2);
      }

      const highlightedJson = syntaxHighlightJson(rawJsonString);

      const modal = document.createElement('div');
      modal.className = 'modal-overlay open';
      modal.innerHTML = `
        <div class="modal logs-detail-modal" role="dialog" aria-modal="true">
          <div class="modal-header logs-detail-modal-header">
            <div class="logs-detail-header-left">
              <div class="logs-detail-icon-badge logs-detail-icon-${log.level || 'info'}">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line></svg>
              </div>
              <div class="logs-detail-title-block">
                <div class="logs-detail-title-line">
                  <h3 class="logs-detail-title">${Lx('Detail Log Audit', 'Audit Log Details')} <span class="logs-detail-id">#${log.id}</span></h3>
                  <div class="logs-detail-badges">
                    ${levelBadge}
                    ${catBadge}
                  </div>
                </div>
                <div class="logs-detail-subtitle">${wibTime}</div>
              </div>
            </div>
            <button class="modal-close" id="modalCloseBtn" aria-label="${Lx('Tutup', 'Close')}">&times;</button>
          </div>
          <div class="modal-body logs-detail-modal-body">
            <!-- Meta Grid -->
            <div class="logs-meta-grid">
              <div class="logs-meta-item">
                <span class="logs-meta-label">${Lx('Waktu Eksekusi (WIB)', 'Executed At (WIB)')}</span>
                <span class="logs-meta-val">${wibTime}</span>
              </div>
              <div class="logs-meta-item">
                <span class="logs-meta-label">${Lx('Pengguna / Pelaku', 'Triggered By')}</span>
                <span class="logs-meta-val">${escapeHtml(log.username ? `${log.username} (${log.user_role || 'user'})` : Lx('Sistem / Background Job', 'System / Background Job'))}</span>
              </div>
              <div class="logs-meta-item">
                <span class="logs-meta-label">IP Address</span>
                <span class="logs-meta-val code-font">${escapeHtml(log.ip_address || '127.0.0.1')}</span>
              </div>
              <div class="logs-meta-item">
                <span class="logs-meta-label">${Lx('Aksi / Event', 'Action / Event')}</span>
                <span class="logs-meta-val code-font">${escapeHtml(log.action || log.event || '-')}</span>
              </div>
              ${log.task_id ? `
                <div class="logs-meta-item full-width">
                  <span class="logs-meta-label">${Lx('Terkait Task ID', 'Related Task ID')}</span>
                  <span class="logs-meta-val">Task #${log.task_id}${log.metadata_title ? ' &mdash; ' + escapeHtml(log.metadata_title) : ''}</span>
                </div>
              ` : ''}
            </div>

            <!-- Message banner -->
            <div class="logs-msg-banner logs-banner-${log.level || 'info'}">
              <div class="logs-msg-banner-head">${Lx('Pesan Aktivitas:', 'Activity Message:')}</div>
              <div class="logs-msg-banner-text">${escapeHtml(formatLogMessageText(log.message || log.event || '-', window.currentLang === 'en'))}</div>
              ${window.currentLang !== 'en' && log.message && formatLogMessageText(log.message, false) !== log.message ? `
                <div style="margin-top:8px;padding-top:6px;border-top:1px dashed rgba(255,255,255,0.15);font-size:11px;opacity:0.8;font-family:var(--font-mono, monospace);">
                  <span style="font-weight:600;">Raw machine:</span> ${escapeHtml(log.message)}
                </div>
              ` : ''}
            </div>

            <!-- Structured JSON payload -->
            <div class="logs-json-section">
              <div class="logs-json-head">
                <span>${Lx('Payload & Detail Metadata (JSON)', 'Payload & Metadata (JSON)')}</span>
                <button class="btn btn-outline btn-xs" id="btnCopyJson">
                  ${LOG_ICONS.copy}<span>${Lx('Salin JSON', 'Copy JSON')}</span>
                </button>
              </div>
              <pre class="logs-json-viewer"><code>${highlightedJson}</code></pre>
            </div>
          </div>
          <div class="modal-footer" style="padding-top:14px;margin-top:16px;border-top:1px solid var(--border);display:flex;justify-content:flex-end;">
            <button class="btn btn-secondary" id="modalCloseActionBtn">${Lx('Tutup', 'Close')}</button>
          </div>
        </div>
      `;

      rootModal.appendChild(modal);

      const closeModal = () => modal.remove();
      modal.querySelector('#modalCloseBtn')?.addEventListener('click', closeModal);
      modal.querySelector('#modalCloseActionBtn')?.addEventListener('click', closeModal);
      modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModal();
      });

      modal.querySelector('#btnCopyJson')?.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(rawJsonString);
          toast(Lx('JSON berhasil disalin ke clipboard!', 'JSON copied to clipboard!'), 'success');
        } catch (_) {
          toast(Lx('Gagal menyalin JSON', 'Failed to copy JSON'), 'error');
        }
      });
    }

    // Modal: Clear Logs (Super Admin only)
    function openClearLogsModal() {
      const rootModal = document.getElementById('modalRoot');
      const modal = document.createElement('div');
      modal.className = 'modal-overlay open';
      modal.innerHTML = `
        <div class="modal logs-clear-modal" role="dialog" aria-modal="true">
          <div class="modal-header">
            <h3 class="modal-title text-danger" style="display:inline-flex;align-items:center;gap:6px;">${LOG_ICONS.trash} <span>${Lx('Bersihkan Log Audit Sistem', 'Purge System Audit Logs')}</span></h3>
            <button class="modal-close" id="modalClearClose" aria-label="${Lx('Tutup', 'Close')}">&times;</button>
          </div>
          <div class="modal-body">
            <p class="logs-clear-desc">
              ${Lx(
                'Tindakan ini akan menghapus catatan audit aktivitas sistem secara permanen dari basis data SQLite. Pilih cakupan pembersihan yang diinginkan:',
                'This action will permanently delete audit records from SQLite. Select the purge scope:'
              )}
            </p>
            <div class="logs-clear-options">
              <label class="logs-clear-radio-label">
                <input type="radio" name="clearScope" value="7" checked>
                <div class="logs-clear-radio-content">
                  <div class="logs-clear-radio-title">${Lx('Hapus log lebih dari 7 hari', 'Delete logs older than 7 days')}</div>
                  <div class="logs-clear-radio-sub">${Lx('Rekomendasi aman untuk menjaga ukuran file DB tetap ringkas.', 'Safe recommended option to keep SQLite compact.')}</div>
                </div>
              </label>
              <label class="logs-clear-radio-label">
                <input type="radio" name="clearScope" value="30">
                <div class="logs-clear-radio-content">
                  <div class="logs-clear-radio-title">${Lx('Hapus log lebih dari 30 hari', 'Delete logs older than 30 days')}</div>
                  <div class="logs-clear-radio-sub">${Lx('Menyimpan catatan 1 bulan terakhir.', 'Keep records for the past 1 month.')}</div>
                </div>
              </label>
              <label class="logs-clear-radio-label logs-clear-danger-label">
                <input type="radio" name="clearScope" value="all">
                <div class="logs-clear-radio-content">
                  <div class="logs-clear-radio-title text-danger">${Lx('Hapus SEMUA log (Reset Total)', 'Delete ALL logs (Total Reset)')}</div>
                  <div class="logs-clear-radio-sub">${Lx('PERINGATAN: Seluruh riwayat audit akan dihapus tanpa sisa.', 'WARNING: All audit history will be permanently deleted.')}</div>
                </div>
              </label>
            </div>

            <div id="clearConfirmBox" style="display:none; margin-top:16px;">
              <label class="form-label text-danger" style="font-size:12.5px;">
                ${Lx('Ketik kata "HAPUS" untuk konfirmasi reset total:', 'Type "DELETE" to confirm total reset:')}
              </label>
              <input type="text" class="input" id="inputClearConfirm" placeholder="${Lx('HAPUS', 'DELETE')}" autocomplete="off">
            </div>
          </div>
          <div class="modal-footer" style="padding-top:14px;margin-top:16px;border-top:1px solid var(--border);display:flex;justify-content:flex-end;gap:10px;">
            <button class="btn btn-secondary" id="btnCancelClear">${Lx('Batal', 'Cancel')}</button>
            <button class="btn btn-danger" id="btnConfirmClear">${Lx('Jalankan Pembersihan', 'Execute Purge')}</button>
          </div>
        </div>
      `;

      rootModal.appendChild(modal);

      const closeModal = () => modal.remove();
      modal.querySelector('#modalClearClose')?.addEventListener('click', closeModal);
      modal.querySelector('#btnCancelClear')?.addEventListener('click', closeModal);
      modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModal();
      });

      const radios = modal.querySelectorAll('input[name="clearScope"]');
      const confirmBox = modal.querySelector('#clearConfirmBox');
      const inputConfirm = modal.querySelector('#inputClearConfirm');
      const btnConfirm = modal.querySelector('#btnConfirmClear');

      radios.forEach(r => {
        r.addEventListener('change', () => {
          if (r.value === 'all') {
            confirmBox.style.display = 'block';
          } else {
            confirmBox.style.display = 'none';
          }
        });
      });

      btnConfirm?.addEventListener('click', async () => {
        const selected = modal.querySelector('input[name="clearScope"]:checked')?.value;
        if (!selected) return;

        if (selected === 'all') {
          const val = inputConfirm.value.trim().toUpperCase();
          if (val !== 'HAPUS' && val !== 'DELETE') {
            toast(Lx('Harap ketik "HAPUS" untuk konfirmasi reset total!', 'Please type "HAPUS" or "DELETE" to confirm!'), 'error');
            inputConfirm.focus();
            return;
          }
        }

        btnConfirm.disabled = true;
        btnConfirm.textContent = Lx('Membersihkan...', 'Purging...');

        try {
          const qs = selected === 'all' ? 'all=true' : `days=${selected}`;
          const res = await api(`/logs/clear?${qs}`, { method: 'DELETE' });
          if (!res || !res.success) {
            throw new Error(res?.error || 'Gagal membersihkan log');
          }

          toast(Lx(`Berhasil menghapus ${res.deleted || 0} catatan log!`, `Successfully purged ${res.deleted || 0} log records!`), 'success');
          closeModal();
          currentPage = 1;
          fetchLogs();
        } catch (err) {
          toast(err.message, 'error');
          btnConfirm.disabled = false;
          btnConfirm.textContent = Lx('Jalankan Pembersihan', 'Execute Purge');
        }
      });
    }

    // Export Handler
    function exportLogs(format) {
      toast(Lx(`Menyiapkan berkas ekspor ${format.toUpperCase()}...`, `Preparing ${format.toUpperCase()} export...`), 'info');
      const token = localStorage.getItem('flowra_session_token');
      const exportUrl = `${basePath}api/logs/export?format=${format}&limit=5000&token=${encodeURIComponent(token || '')}`;
      
      const link = document.createElement('a');
      link.href = exportUrl;
      link.setAttribute('download', `flowra-audit-logs-${Date.now()}.${format}`);
      document.body.appendChild(link);
      link.click();
      link.remove();
    }

    // Realtime Socket.IO listener
    if (window.socket) {
      const handleLiveLog = (newLog) => {
        if (!isLive) return;
        // Hanya tambahkan di baris atas jika sedang di halaman 1 dan tidak ada filter ketat
        if (currentPage === 1 && searchQuery === '' && filterLevel === 'all' && filterCategory === 'all' && filterUserId === 'all') {
          // Prepend to activeLogs
          activeLogs.unshift(newLog);
          if (activeLogs.length > limit) activeLogs.pop();
          totalLogs++;

          renderTableRows(activeLogs);

          // Add flash animation to first row
          const firstRow = tableBody.querySelector('.log-table-row');
          if (firstRow) {
            firstRow.classList.add('log-row--pulse');
            setTimeout(() => firstRow.classList.remove('log-row--pulse'), 2500);
          }

          // Realtime increment KPI
          const kpiTotalEl = document.getElementById('kpiTotal');
          if (kpiTotalEl) {
            const cur = parseInt(kpiTotalEl.textContent.replace(/[^0-9]/g, ''), 10) || 0;
            kpiTotalEl.textContent = Number(cur + 1).toLocaleString('id-ID');
          }
          if (newLog.level === 'error') {
            const el = document.getElementById('kpiError');
            if (el) el.textContent = Number((parseInt(el.textContent.replace(/[^0-9]/g, ''), 10) || 0) + 1).toLocaleString('id-ID');
          } else if (newLog.level === 'warn') {
            const el = document.getElementById('kpiWarn');
            if (el) el.textContent = Number((parseInt(el.textContent.replace(/[^0-9]/g, ''), 10) || 0) + 1).toLocaleString('id-ID');
          } else if (newLog.level === 'success') {
            const el = document.getElementById('kpiSuccess');
            if (el) el.textContent = Number((parseInt(el.textContent.replace(/[^0-9]/g, ''), 10) || 0) + 1).toLocaleString('id-ID');
          }
        }
      };

      window.socket.off('system_log');
      window.socket.on('system_log', handleLiveLog);

      window.__logsCleanup = () => {
        if (window.socket) window.socket.off('system_log', handleLiveLog);
      };
    }

    // Initial load
    fetchLogs();
  }

  window.LogsView = renderLogs;
})();
