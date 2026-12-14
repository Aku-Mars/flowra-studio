import requests
import time
import sys
import os

BASE_URL = "http://localhost:3000"
API_KEY = os.environ.get("UPYT_API_KEY", "sk_live_xxx")

HEADERS = {"Content-Type": "application/json"}
if API_KEY:
    HEADERS["X-API-Key"] = API_KEY

def api(method, path, body=None):
    url = BASE_URL + path
    r = requests.request(method, url, headers=HEADERS, json=body)
    r.raise_for_status()
    return r.json()

# 1. Cek statistik
stats = api("GET", "/api/tasks/stats/summary")
print(f"📊 Statistik: {stats}")

# 2. Import video dari folder lokal
folder_path = r"C:\Users\Mars\Videos"
video_files = [f for f in os.listdir(folder_path) if f.endswith(('.mp4', '.mkv', '.mov'))]

if not video_files:
    print("❌ Tidak ada video ditemukan")
    sys.exit(0)

for video in video_files[:5]:  # max 5 video
    file_path = os.path.join(folder_path, video)
    with open(file_path, 'rb') as f:
        files = {'videos': (video, f, 'video/mp4')}
        r = requests.post(BASE_URL + "/api/tasks/import",
                         headers={"X-API-Key": API_KEY} if API_KEY else {},
                         files=files,
                         data={"mode": "direct"})
        result = r.json()
        print(f"✅ Import {video}: task ID {result['ids']}")

# 3. Ambil task pending
pending = api("GET", "/api/tasks?status=pending")
print(f"\n📋 Task pending: {len(pending)}")

# 4. Start semua task pending
for task in pending:
    api("POST", f"/api/tasks/{task['id']}/start")
    print(f"▶️ Task {task['id']} dimulai")

# 5. Polling sampai selesai
print("\n⏳ Menunggu selesai...")
for task in pending[:3]:  # monitor 3 task pertama
    for _ in range(30):  # max 30 polling
        t = api("GET", f"/api/tasks/{task['id']}")
        if t['status'] == 'completed':
            print(f"✅ Task {task['id']} selesai! URL: https://youtube.com/watch?v={t.get('youtube_video_id', 'N/A')}")
            break
        elif t['status'] == 'failed':
            print(f"❌ Task {task['id']} gagal: {t.get('error', '')}")
            break
        time.sleep(10)

print("\n🎉 Selesai!")
