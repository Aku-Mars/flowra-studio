const UpYT = require('../../sdk/upyt-client');

const client = new UpYT({
  baseUrl: 'http://localhost:3000',
  apiKey: process.env.UPYT_API_KEY || 'sk_live_xxx'
});

async function main() {
  // 1. Statistik
  const stats = await client.getStats();
  console.log('📊 Statistik:', stats);

  // 2. Import URL langsung
  const task = await client.importUrl('https://example.com/video.mp4', {
    mode: 'direct',
    channel_id: 1
  });
  console.log('✅ Import URL:', task.id);

  // 3. Cek status task
  const detail = await client.getTask(task.id);
  console.log('📋 Status:', detail.status);

  // 4. Start task
  const started = await client.startTask(task.id);
  console.log('▶️ Started:', started);

  // 5. Tunggu sampai selesai (3 detik interval, 5 menit timeout)
  try {
    const done = await client.waitUntilDone(task.id);
    console.log('✅ Selesai:', done.youtube_video_id);
  } catch (e) {
    console.error('❌ Gagal:', e.message);
  }

  // 6. Shorts TikTok → YouTube
  const shorts = await client.createShorts(
    'https://www.tiktok.com/@user/video/123456789',
    { language: 'id', hook_mode: 'auto', privacy: 'unlisted' }
  );
  console.log('🎬 Shorts:', shorts);
}

main().catch(console.error);
