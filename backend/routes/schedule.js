// Routes: Schedule (smart scheduling)
const express = require('express');
const router = express.Router();
const db = require('../db/database');
const scheduler = require('../services/scheduler');
const { checkSchedulingLimit } = require('../middleware/planCheck');
const { effectiveUserId } = require('../middleware/ownership');

router.use(checkSchedulingLimit);

// Preview jadwal tanpa apply
router.post('/preview', (req, res) => {
  const { batch_id, startDate, uploadTime, intervalType, intervalValue, slots, skipWeekend, skipDates } = req.body;
  
  const userId = effectiveUserId(req);
  let query = "SELECT id, source_path FROM tasks WHERE batch_id=?";
  const params = [batch_id];
  if (userId) {
    query += " AND user_id=?";
    params.push(userId);
  }
  query += " ORDER BY sort_order ASC, id ASC";
  
  const tasks = db.prepare(query).all(...params);
  if (tasks.length === 0) return res.json({ schedule: [] });

  const schedule = scheduler.generateSchedule(tasks, {
    startDate, uploadTime, intervalType, intervalValue, slots, skipWeekend, skipDates
  });
  res.json({ schedule });
});

// Terapkan smart schedule ke batch
router.post('/apply', (req, res) => {
  const { batch_id, startDate, uploadTime, intervalType, intervalValue, slots, skipWeekend, skipDates } = req.body;
  
  const userId = effectiveUserId(req);
  const task = userId
    ? db.prepare('SELECT id FROM tasks WHERE batch_id=? AND user_id=? LIMIT 1').get(batch_id, userId)
    : db.prepare('SELECT id FROM tasks WHERE batch_id=? LIMIT 1').get(batch_id);
  if (!task) return res.status(404).json({ error: 'Batch tidak ditemukan atau kosong' });

  try {
    const schedule = scheduler.applySchedule(batch_id, {
      startDate, uploadTime, intervalType, intervalValue, slots, skipWeekend, skipDates
    }, userId);
    res.json({ success: true, applied: schedule.length, schedule });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Set manual schedule per task
router.post('/manual/:taskId', (req, res) => {
  const { scheduledAt } = req.body;
  const timestamp = Number(scheduledAt);
  if (!Number.isInteger(timestamp) || timestamp <= Math.floor(Date.now() / 1000)) {
    return res.status(400).json({ error: 'Jadwal harus berupa timestamp Unix di masa depan' });
  }
  
  const task = db.prepare('SELECT * FROM tasks WHERE id=?').get(req.params.taskId);
  if (!task) return res.status(404).json({ error: 'Task tidak ditemukan' });
  const userId = effectiveUserId(req);
  if (userId && task.user_id !== userId) {
    return res.status(403).json({ error: 'Akses ditolak' });
  }

  // Validasi: Pastikan task memiliki channel yang valid sebelum dijadwalkan
  if (!task.channel_id || !db.prepare('SELECT id FROM channels WHERE id=?').get(Number(task.channel_id))) {
    return res.status(400).json({ error: 'Pilih channel YouTube untuk task ini terlebih dahulu sebelum menjadwalkan upload.' });
  }

  if (userId) {
    db.prepare('UPDATE tasks SET scheduled_at=?, status=?, error=NULL WHERE id=? AND user_id=?')
      .run(timestamp, 'scheduled', req.params.taskId, userId);
  } else {
    db.prepare('UPDATE tasks SET scheduled_at=?, status=?, error=NULL WHERE id=?')
      .run(timestamp, 'scheduled', req.params.taskId);
  }
  res.json({ success: true });
});

// Hapus jadwal batch
router.delete('/batch/:batchId', (req, res) => {
  const userId = effectiveUserId(req);
  const result = userId
    ? db.prepare("UPDATE tasks SET scheduled_at=NULL, status='pending' WHERE batch_id=? AND user_id=?").run(req.params.batchId, userId)
    : db.prepare("UPDATE tasks SET scheduled_at=NULL, status='pending' WHERE batch_id=?").run(req.params.batchId);
  if (result.changes === 0) return res.status(404).json({ error: 'Batch tidak ditemukan atau kosong' });
  res.json({ success: true });
});

module.exports = router;
