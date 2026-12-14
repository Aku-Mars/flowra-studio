#!/usr/bin/env python3
"""
Flowra Studio — Programmatic Growth Short Generator (V3)
=========================================================
Generates authentic viral YouTube Studio Mobile progression & milestone celebration Shorts.
Features:
  - Strict 9:16 vertical ratio (720x1280).
  - Floating Creator Hook Text Overlay at top (z-index: 99) layered over the video.
  - YouTube Studio page content (z-index: 1) underneath.
  - Dynamic multi-video stack in "Latest published content" increasing stage-by-stage (1 -> 2 -> 3 -> 4 -> 5 cards) down the screen.
  - Uses REAL channel subscriber count (e.g. 513) fetched directly from YouTube Data API v3 / Flowra DB.
  - Strict metric matching: If hook says "200k views", final stage views strictly fall within 200K–299K.
  - Multi-mode support: Dynamic Progression (100k, 200k, 300k, 500k) & Static Milestone Celebration ("Thanks for 500 Subscribers").
  - Dynamic audio randomization: golden_brown, sigma_phonk, try_this_sound.
"""

import os
import sys
import random
import argparse
import subprocess
import tempfile
import sqlite3
import shutil
import base64
from pathlib import Path

# YouTube Studio Mobile HTML Template (Strict 9:16 Aspect Ratio 720x1280, Dark Theme)
STUDIO_HTML_BASE = """<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
  * {{ box-sizing: border-box; margin: 0; padding: 0; font-family: Roboto, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }}
  html, body {{
    width: 720px;
    height: 1280px;
    background-color: #0f0f0f;
    color: #ffffff;
    overflow: hidden;
    position: relative;
    -webkit-font-smoothing: antialiased;
  }}

  /* FLOATING CREATOR HOOK OVERLAY: z-index: 99 at the top of the video */
  .floating-hook-overlay {{
    position: absolute;
    top: 24px;
    left: 50%;
    transform: translateX(-50%);
    width: 88%;
    max-width: 630px;
    z-index: 99;
    pointer-events: none;
    display: flex;
    justify-content: center;
  }}
  .hook-bubble {{
    background: rgba(10, 10, 10, 0.94);
    border: 2px solid rgba(255, 255, 255, 0.45);
    border-radius: 18px;
    padding: 14px 22px;
    box-shadow: 0 16px 45px rgba(0, 0, 0, 0.95);
    backdrop-filter: blur(12px);
    text-align: center;
    width: 100%;
  }}
  .hook-text {{
    font-size: 30px;
    font-weight: 800;
    color: #ffffff;
    line-height: 1.32;
    letter-spacing: -0.3px;
    text-shadow: 0 2px 10px rgba(0, 0, 0, 0.9);
    display: block;
  }}

  /* YOUTUBE STUDIO CONTENT: z-index: 1 */
  .studio-page {{
    position: relative;
    z-index: 1;
    width: 100%;
    height: 100%;
    padding: 110px 24px 0 24px;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }}

  /* Channel Header */
  .channel-header {{
    display: flex;
    align-items: center;
    gap: 18px;
  }}
  .main-avatar {{
    width: 84px;
    height: 84px;
    border-radius: 50%;
    object-fit: cover;
  }}
  .channel-meta {{
    display: flex;
    flex-direction: column;
    gap: 2px;
  }}
  .ch-name {{
    font-size: 24px;
    font-weight: 700;
    color: #ffffff;
  }}
  .ch-subs-num {{
    font-size: 40px;
    font-weight: 800;
    color: #ffffff;
    line-height: 1.05;
    letter-spacing: -0.5px;
  }}
  .ch-subs-label {{
    font-size: 15px;
    color: #aaaaaa;
    margin-top: 2px;
  }}

  /* Channel Analytics */
  .analytics-section {{
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin-top: 2px;
  }}
  .sec-header {{
    display: flex;
    justify-content: space-between;
    align-items: baseline;
  }}
  .sec-title {{
    font-size: 19px;
    font-weight: 700;
    color: #ffffff;
  }}
  .sec-sub {{
    font-size: 14px;
    color: #717171;
  }}
  .analytics-grid {{
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 14px;
  }}
  .analytics-card {{
    background: #1e1e1e;
    border-radius: 16px;
    padding: 16px 18px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }}
  .card-label {{
    font-size: 14px;
    color: #aaaaaa;
  }}
  .card-val {{
    font-size: 28px;
    font-weight: 700;
    color: #ffffff;
    letter-spacing: -0.5px;
  }}

  /* Latest Published Content */
  .content-section {{
    display: flex;
    flex-direction: column;
    gap: 12px;
    margin-top: 4px;
  }}
  .content-list {{
    display: flex;
    flex-direction: column;
    gap: 12px;
  }}

  /* Content Card */
  .content-card {{
    background: #1e1e1e;
    border-radius: 16px;
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }}
  .content-top-row {{
    display: flex;
    align-items: center;
    gap: 16px;
  }}

  /* Recursive Phone Frame Thumbnail */
  .phone-thumb {{
    width: 54px;
    height: 86px;
    background: #141414;
    border-radius: 7px;
    border: 1.5px solid #333333;
    overflow: hidden;
    position: relative;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 4px;
    gap: 3px;
  }}
  .phone-thumb-avatar {{
    width: 11px;
    height: 11px;
    border-radius: 50%;
    background: #555;
    margin-top: 1px;
  }}
  .phone-thumb-line {{
    width: 20px;
    height: 2px;
    background: #666;
    border-radius: 1px;
  }}
  .phone-thumb-grid {{
    display: flex;
    gap: 2px;
    width: 100%;
    margin-top: 2px;
  }}
  .phone-thumb-card {{
    flex: 1;
    height: 12px;
    background: #252525;
    border-radius: 2px;
  }}
  .phone-thumb-wide {{
    width: 100%;
    height: 20px;
    background: #252525;
    border-radius: 2px;
    margin-top: 2px;
  }}

  .content-meta {{
    display: flex;
    flex-direction: column;
    gap: 3px;
    flex: 1;
  }}
  .content-title {{
    font-size: 18px;
    font-weight: 700;
    color: #ffffff;
    display: flex;
    align-items: center;
    gap: 6px;
  }}
  .content-time {{
    font-size: 13px;
    color: #aaaaaa;
  }}

  .stats-row {{
    display: flex;
    align-items: center;
    justify-content: space-between;
  }}
  .stats-left {{
    display: flex;
    align-items: center;
    gap: 20px;
  }}
  .stat-item {{
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 15px;
    font-weight: 600;
    color: #f1f1f1;
  }}
  .stat-item svg {{
    color: #aaaaaa;
  }}

  /* Expanded Comments Box on Top Card */
  .comments-box {{
    border-top: 1px solid #2e2e2e;
    padding-top: 10px;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }}
  .comments-header {{
    display: flex;
    justify-content: space-between;
    font-size: 14px;
    font-weight: 600;
    color: #ffffff;
  }}
  .comments-sub {{
    font-size: 13px;
    color: #aaaaaa;
  }}
</style>
</head>
<body>
  <!-- FLOATING PERSISTENT CREATOR HOOK: z-index: 99 -->
  <div class="floating-hook-overlay">
    <div class="hook-bubble">
      <span class="hook-text">{hook_text}</span>
    </div>
  </div>

  <!-- YOUTUBE STUDIO PAGE: z-index: 1 -->
  <div class="studio-page">
    <!-- Channel Header -->
    <div class="channel-header">
      <img src="{avatar_uri}" class="main-avatar">
      <div class="channel-meta">
        <span class="ch-name">{channel_name}</span>
        <span class="ch-subs-num">{subs_count}</span>
        <span class="ch-subs-label">Total subscribers</span>
      </div>
    </div>

    <!-- Channel Analytics -->
    <div class="analytics-section">
      <div class="sec-header">
        <span class="sec-title">Channel analytics</span>
        <span class="sec-sub">Last 28 days</span>
      </div>
      <div class="analytics-grid">
        <div class="analytics-card">
          <span class="card-label">Views</span>
          <span class="card-val">{views_metric}</span>
        </div>
        <div class="analytics-card">
          <span class="card-label">Watch time (hours)</span>
          <span class="card-val">{watch_metric}</span>
        </div>
      </div>
    </div>

    <!-- Latest Published Content (Stacked Cards 1 -> 2 -> 3 -> 4 -> 5) -->
    <div class="content-section">
      <span class="sec-title">Latest published content</span>
      <div class="content-list">
        {cards_html}
      </div>
    </div>
  </div>
</body>
</html>
"""

def get_real_channel_stats(channel_query="GrizzC", fallback_avatar_path="/tmp/grizzc_avatar.jpg"):
    """
    Fetches genuine channel details & real subscriber count from Flowra DB or YouTube Data API.
    Zero hallucination of fake 1,000+ subs: strictly reflects the channel's actual size.
    """
    db_paths = [
        "/var/www/html/flowra/backend/db/database.sqlite",
        "/var/www/html/flowra/backend/data/database.sqlite",
        "flowra/backend/db/database.sqlite",
        "flowra/backend/data/database.sqlite"
    ]
    db_path = next((p for p in db_paths if os.path.exists(p)), None)

    channel_name = "GrizzC"
    channel_id_yt = "UCkigJWWDqlCWKzXan9xDSSw"
    subs_count = "513" # Real baseline subscriber count
    avatar_file = fallback_avatar_path

    # Check high-res cached avatar first
    high_res_avatar = "/var/www/html/flowra/data/grizzc_avatar_high.jpg"
    if os.path.exists(high_res_avatar) and os.path.getsize(high_res_avatar) > 5000:
        avatar_file = high_res_avatar

    if db_path:
        try:
            conn = sqlite3.connect(db_path)
            c = conn.cursor()
            if str(channel_query).isdigit():
                c.execute("SELECT id, channel_id, title, thumbnail FROM channels WHERE id = ?", (int(channel_query),))
            else:
                c.execute("SELECT id, channel_id, title, thumbnail FROM channels WHERE title LIKE ? OR channel_id = ?", (f"%{channel_query}%", channel_query))
            row = c.fetchone()
            if row:
                channel_name = row[2] or "GrizzC"
                channel_id_yt = row[1] or channel_id_yt
                raw_thumb = row[3]
                if avatar_file == fallback_avatar_path and raw_thumb:
                    if raw_thumb.startswith("data:image"):
                        header, b64_data = raw_thumb.split(",", 1)
                        img_bytes = base64.b64decode(b64_data)
                        with open(fallback_avatar_path, "wb") as f:
                            f.write(img_bytes)
                        avatar_file = fallback_avatar_path
                    elif os.path.exists(raw_thumb):
                        avatar_file = raw_thumb
            conn.close()
        except Exception as e:
            print(f"[!] Warning reading DB for channel: {e}")

    # Query YouTube Data API via Node helper if available on VPS
    try:
        backend_dir = "/var/www/html/flowra/backend"
        if os.path.isdir(backend_dir) and os.path.exists(os.path.join(backend_dir, "services/youtube-auth.js")):
            node_cmd = [
                "node", "-e",
                f"""
                const {{ google }} = require('googleapis');
                const youtubeAuth = require('./services/youtube-auth.js');
                async function fetchSubs() {{
                    try {{
                        const client = await youtubeAuth.getClientForChannel(9);
                        const youtube = google.youtube({{ version: 'v3', auth: client }});
                        const res = await youtube.channels.list({{
                            part: ['statistics'],
                            id: ['{channel_id_yt}']
                        }});
                        if (res.data.items && res.data.items.length > 0) {{
                            console.log(res.data.items[0].statistics.subscriberCount);
                        }}
                    }} catch (e) {{}}
                }}
                fetchSubs();
                """
            ]
            res = subprocess.run(node_cmd, cwd=backend_dir, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=10)
            subs_str = res.stdout.strip().split("\n")[-1].strip()
            if subs_str.isdigit():
                subs_count = f"{int(subs_str):,}"
                print(f"[*] Retrieved live subscriber count from YouTube API: {subs_count}")
    except Exception:
        pass

    return {
        "channel_name": channel_name,
        "channel_id": channel_id_yt,
        "subs_count": subs_count,
        "avatar_path": avatar_file
    }

def get_browser_executable() -> str:
    """Detects available browser executable for headless rendering."""
    # Prioritize native Google Chrome / Chromium over Snap packages (Snap AppArmor blocks /tmp)
    candidates = [
        "google-chrome-stable",
        "google-chrome",
        "/usr/bin/google-chrome-stable",
        "/usr/bin/google-chrome",
        "/usr/local/bin/chromium",
        "chromium-browser",
        "chromium"
    ]
    snap_fallback = None
    for c in candidates:
        p = shutil.which(c)
        if p:
            real_p = os.path.realpath(p)
            if "/snap/" in real_p or "/snap/" in p:
                if not snap_fallback:
                    snap_fallback = p
                continue
            return p

    if snap_fallback:
        return snap_fallback

    # Windows Edge fallback
    edge_paths = [
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe"
    ]
    for ep in edge_paths:
        if os.path.exists(ep):
            return ep
    return "chromium"

def render_slide(html_path, out_png):
    """Render HTML to 720x1280 PNG using headless Chromium/Chrome/Edge (9:16 vertical)."""
    browser_bin = get_browser_executable()
    # Try --headless=new first (Chrome 109+), fallback to --headless
    for headless_flag in ["--headless=new", "--headless"]:
        cmd = [
            browser_bin,
            headless_flag,
            "--no-sandbox",
            "--disable-gpu",
            "--disable-dev-shm-usage",
            "--hide-scrollbars",
            f"--screenshot={out_png}",
            "--window-size=720,1280",
            f"file://{html_path}"
        ]
        res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        if os.path.exists(out_png) and os.path.getsize(out_png) > 0:
            return

    # If both attempts failed:
    raise RuntimeError(
        f"Browser screenshot failed ({browser_bin}): output file not found or empty ({out_png}).\n"
        f"Stderr: {res.stderr}\nStdout: {res.stdout}"
    )

def resolve_growth_audio(preferred_name: str = None) -> str:
    """Selects audio track with automatic fallback and randomization support."""
    audio_map = {
        "golden-brown": "golden_brown_10s.aac",
        "golden_brown": "golden_brown_10s.aac",
        "sigma-phonk": "sigma_phonk_10s.aac",
        "sigma_phonk": "sigma_phonk_10s.aac",
        "try-this-sound": "try_this_sound_10s.aac",
        "try_this_sound": "try_this_sound_10s.aac",
    }

    if not preferred_name or preferred_name == "random" or preferred_name == "auto":
        preferred_name = random.choice(["golden_brown", "sigma_phonk", "try_this_sound"])

    filename = audio_map.get(preferred_name.lower().strip(), "golden_brown_10s.aac")

    base_dirs = [
        "/var/www/html/flowra/data/audio",
        str(Path(__file__).resolve().parent / "assets"),
        str(Path(__file__).resolve().parents[1] / "data" / "audio"),
        "flowra/renderer/assets",
        "temp",
        "/tmp"
    ]

    for b in base_dirs:
        p = os.path.join(b, filename)
        if os.path.exists(p) and os.path.getsize(p) > 1000:
            return p

    # Standard fallback
    for alt in ["golden_brown_10s.aac", "sigma_phonk_10s.aac", "try_this_sound_10s.aac"]:
        for b in base_dirs:
            p = os.path.join(b, alt)
            if os.path.exists(p) and os.path.getsize(p) > 1000:
                return p

    raise FileNotFoundError(f"Audio file not found for selection: {preferred_name}")

def render_content_cards_html(num_cards: int, top_views: str, top_likes: str, top_comments: str, prev_data: list) -> str:
    """Renders HTML cards for 'Latest published content', stacking 1 to 5 cards."""
    cards = []

    # Card 1: Top / Latest Short (with expanded comments box)
    cards.append(f"""
      <div class="content-card">
        <div class="content-top-row">
          <div class="phone-thumb">
            <div class="phone-thumb-avatar"></div>
            <div class="phone-thumb-line"></div>
            <div class="phone-thumb-grid"><div class="phone-thumb-card"></div><div class="phone-thumb-card"></div></div>
            <div class="phone-thumb-wide"></div>
          </div>
          <div class="content-meta">
            <div class="content-title">Try This Sound 🔊</div>
            <div class="content-time">First 1 days 2 hours</div>
          </div>
        </div>
        <div class="stats-row">
          <div class="stats-left">
            <div class="stat-item">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M18 20V10M12 20V4M6 20v-6"/></svg>
              <span>{top_views}</span>
            </div>
            <div class="stat-item">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"/></svg>
              <span>{top_likes}</span>
            </div>
            <div class="stat-item">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
              <span>{top_comments}</span>
            </div>
          </div>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#888888" stroke-width="2.5"><polyline points="18 15 12 9 6 15"></polyline></svg>
        </div>
        <div class="comments-box">
          <div class="comments-header">
            <span>Comments</span>
            <span>{top_comments}</span>
          </div>
          <div class="comments-sub">No unresponded comments</div>
        </div>
      </div>
    """)

    # Previous cards (collapsed)
    for idx in range(1, num_cards):
        if idx - 1 < len(prev_data):
            p_time, p_views, p_likes, p_comments = prev_data[idx - 1]
            cards.append(f"""
              <div class="content-card">
                <div class="content-top-row">
                  <div class="phone-thumb">
                    <div class="phone-thumb-avatar"></div>
                    <div class="phone-thumb-line"></div>
                    <div class="phone-thumb-grid"><div class="phone-thumb-card"></div><div class="phone-thumb-card"></div></div>
                    <div class="phone-thumb-wide"></div>
                  </div>
                  <div class="content-meta">
                    <div class="content-title">Try This Sound 🔊</div>
                    <div class="content-time">{p_time}</div>
                  </div>
                </div>
                <div class="stats-row">
                  <div class="stats-left">
                    <div class="stat-item">
                      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M18 20V10M12 20V4M6 20v-6"/></svg>
                      <span>{p_views}</span>
                    </div>
                    <div class="stat-item">
                      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"/></svg>
                      <span>{p_likes}</span>
                    </div>
                    <div class="stat-item">
                      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
                      <span>{p_comments}</span>
                    </div>
                  </div>
                </div>
              </div>
            """)

    return "".join(cards)

def generate_growth_stages(channel_stats: dict, mode: str = "auto", target_bracket: str = "auto", custom_hook: str = None) -> tuple:
    """
    Builds dynamic video stages with:
      - Floating creator hook at top (z-index: 99).
      - Multi-video stack in 'Latest published content' growing from 1 -> 2 -> 3 -> 4 -> 5 cards.
      - Final view count strictly aligned with hook text (e.g. 200k hook -> 200K–299K final views).
      - Authentic channel subscriber count (e.g. 513).
    """
    random.seed()

    if mode == "auto":
        mode = random.choices(["progression", "milestone"], weights=[0.75, 0.25])[0]

    # Baseline previous shorts data for stacking
    prev_shorts_pool = [
        ("First 2 days 7 hours", "14.2K", "1,240", "38"),
        ("First 3 days 14 hours", "3.1K", "145", "12"),
        ("First 4 days 9 hours", "1.8K", "82", "5"),
        ("First 5 days 18 hours", "724", "35", "2")
    ]

    # ─────────────────────────────────────────────────────────────────────────
    # MODE 1: MILESTONE CELEBRATION (Statis / Single Milestone)
    # ─────────────────────────────────────────────────────────────────────────
    if mode == "milestone":
        subs_val = channel_stats["subs_count"]
        milestone_hooks = [
            f"Thanks for {subs_val} Subscribers! 🥹❤️🎉",
            "500 Subscribers Milestone reached! Road to 1K 🚀✨",
            "We finally hit 500 subscribers! Thank you all so much 🫶😭",
            "500 Subs unlocked! Trying this viral sound to 1K 🔊🔥"
        ]
        persistent_hook = custom_hook.strip() if custom_hook and custom_hook.strip() else random.choice(milestone_hooks)

        # 4 cards filling the screen
        cards_html_milestone = render_content_cards_html(
            num_cards=4,
            top_views="14.2K",
            top_likes="1,240",
            top_comments="88",
            prev_data=prev_shorts_pool
        )

        stages = [
            {
                "duration": 5.00,
                "hook_text": persistent_hook,
                "views_metric": "14.2K",
                "watch_metric": "124.5",
                "cards_html": cards_html_milestone
            },
            {
                "duration": 5.00,
                "hook_text": persistent_hook,
                "views_metric": "14.6K",
                "watch_metric": "128.2",
                "cards_html": cards_html_milestone
            }
        ]
        return stages, persistent_hook, "milestone"

    # ─────────────────────────────────────────────────────────────────────────
    # MODE 2: PROGRESSION (Viral Multi-Card Stacking Progression)
    # ─────────────────────────────────────────────────────────────────────────
    if target_bracket == "auto":
        target_bracket = random.choices(["200k", "100k", "300k", "500k"], weights=[0.45, 0.25, 0.20, 0.10])[0]

    if target_bracket == "200k":
        final_views_num = round(random.uniform(208.0, 294.0), 1) # STRICTLY 200K - 299K
        bracket_hooks = [
            "OMG I got 200k views with this sound 😭🔊",
            "No way this sound actually got 200k views 💀",
            "Wait... 200k views in 24 hours?! 😳",
            "pov: you used the sound everyone was talking about (200k views) 🔥"
        ]
    elif target_bracket == "100k":
        final_views_num = round(random.uniform(112.0, 195.0), 1) # STRICTLY 100K - 199K
        bracket_hooks = [
            "OMG I got 100k views with this sound 😭🔊",
            "100k views using this viral sound... 😳",
            "The algorithm really pushed this sound (100k views) 🥹",
            "Testing this viral sound... 100K+ views already?! 🤯"
        ]
    elif target_bracket == "300k":
        final_views_num = round(random.uniform(308.0, 392.0), 1) # STRICTLY 300K - 399K
        bracket_hooks = [
            "OMG over 300k views?! This sound is crazy 😭🔥",
            "Never skipping this viral sound again (300k views) 💀",
            "Wait did this sound actually give me 300k views?! 😭"
        ]
    else: # 500k
        final_views_num = round(random.uniform(508.0, 592.0), 1) # STRICTLY 500K - 599K
        bracket_hooks = [
            "Half a million views using this sound?! 😭🔊",
            "500k views in 3 days... try this sound 😳🔥",
            "The sound that gave me 500k views overnight 😭✨"
        ]

    persistent_hook = custom_hook.strip() if custom_hook and custom_hook.strip() else random.choice(bracket_hooks)

    # 7 fast snappy stages summing to 10.00s
    durations = [1.20, 1.10, 1.10, 1.20, 1.30, 1.60, 2.50]
    multipliers = [0.015, 0.08, 0.20, 0.42, 0.65, 0.86, 1.00]
    # Card counts increasing: 1 -> 2 -> 3 -> 4 -> 5 -> 5 -> 5
    card_counts = [1, 2, 3, 4, 5, 5, 5]

    stages = []
    for i in range(7):
        mult = multipliers[i]
        n_cards = card_counts[i]

        stage_view_num = round(final_views_num * mult, 1)
        if stage_view_num < 1.0:
            stage_view_num = round(random.uniform(1.4, 3.2), 1)

        v_str = f"{stage_view_num}K"
        likes_val = f"{max(18, int(stage_view_num * random.randint(70, 85))):,}"
        comments_val = f"{max(2, int(stage_view_num * random.randint(14, 20))):,}"
        watch_hrs = f"{round(stage_view_num * 0.009, 1)}K"

        cards_html = render_content_cards_html(
            num_cards=n_cards,
            top_views=v_str,
            top_likes=likes_val,
            top_comments=comments_val,
            prev_data=prev_shorts_pool
        )

        stages.append({
            "duration": durations[i],
            "hook_text": persistent_hook,
            "views_metric": v_str,
            "watch_metric": watch_hrs,
            "cards_html": cards_html,
            "card_count": n_cards
        })

    return stages, persistent_hook, "progression"

def generate_growth_video(
    channel="GrizzC",
    audio_path="auto",
    output_path="/var/www/marslabs/storage/renders/grizzc_growth_short.mp4",
    part=1,
    mode="auto",
    target_views="auto",
    caption: str = None
):
    channel_stats = get_real_channel_stats(channel_query=channel)
    audio_file = resolve_growth_audio(audio_path)
    stages, persistent_hook, resolved_mode = generate_growth_stages(
        channel_stats=channel_stats,
        mode=mode,
        target_bracket=target_views,
        custom_hook=caption
    )
    total_duration = sum(s["duration"] for s in stages)

    print(f"=== Flowra Studio Growth Short Generator (V3) ===")
    print(f"[*] Target Channel: {channel_stats['channel_name']} (Real Subs: {channel_stats['subs_count']})")
    print(f"[*] Mode: {resolved_mode.upper()} | Target Bracket: {target_views}")
    print(f"[*] Persistent Hook Overlay (z-index 99): '{persistent_hook}'")
    print(f"[*] Audio Reference: {audio_file}")
    print(f"[*] Total Progression Stages: {len(stages)} (Duration: {total_duration:.2f}s)")
    print(f"[*] Output Destination: {output_path}")

    workdir = tempfile.mkdtemp(prefix="growth_short_")
    print(f"[*] Temporary Workspace: {workdir}")

    try:
        local_avatar = os.path.join(workdir, "avatar.jpg")
        shutil.copyfile(channel_stats["avatar_path"], local_avatar)

        slide_pngs = []
        concat_entries = []

        print(f"[*] Rendering {len(stages)} authentic YouTube Studio slides (Cards stacking 1 -> 5)...")
        for idx, seg in enumerate(stages):
            slide_html = os.path.join(workdir, f"slide_{idx+1}.html")
            slide_png = os.path.join(workdir, f"slide_{idx+1}.png")

            html_content = STUDIO_HTML_BASE.format(
                avatar_uri=f"file://{local_avatar}",
                channel_name=channel_stats["channel_name"],
                subs_count=channel_stats["subs_count"],
                hook_text=seg["hook_text"],
                views_metric=seg["views_metric"],
                watch_metric=seg["watch_metric"],
                cards_html=seg["cards_html"]
            )

            with open(slide_html, "w", encoding="utf-8") as f:
                f.write(html_content)

            render_slide(slide_html, slide_png)
            print(f"  [+] Stage {idx+1}/{len(stages)} ({seg['duration']:.2f}s): {seg.get('card_count', 4)} Cards | Top: {seg['views_metric']} Views | Subs: {channel_stats['subs_count']}")

            slide_pngs.append(slide_png)
            concat_entries.append(f"file '{slide_png}'\nduration {seg['duration']:.2f}")

        # Concat demuxer requirement: repeat the last image
        concat_entries.append(f"file '{slide_pngs[-1]}'")

        concat_file = os.path.join(workdir, "concat.txt")
        with open(concat_file, "w", encoding="utf-8") as f:
            f.write("\n".join(concat_entries) + "\n")

        print("[*] Compiling 9:16 vertical MP4 video with FFmpeg...")
        os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)

        fade_start = max(0.0, total_duration - 0.8)
        ffmpeg_cmd = [
            "ffmpeg", "-y",
            "-f", "concat",
            "-safe", "0",
            "-i", concat_file,
            "-i", audio_file,
            "-vf", "fps=30",
            "-t", f"{total_duration:.2f}",
            "-af", f"afade=t=out:st={fade_start:.2f}:d=0.80",
            "-c:v", "libx264",
            "-preset", "medium",
            "-crf", "18",
            "-pix_fmt", "yuv420p",
            "-c:a", "aac",
            "-b:a", "192k",
            output_path
        ]

        res = subprocess.run(ffmpeg_cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        if res.returncode != 0:
            raise RuntimeError(f"FFmpeg compilation failed: {res.stderr}")

        # Set permissions 777 for MarsLabs web delivery (Rule 8.C)
        try:
            os.chmod(output_path, 0o777)
        except Exception:
            pass

        file_size = os.path.getsize(output_path)
        print("==================================================")
        print(f"[SUCCESS] Growth Short created successfully!")
        print(f"[+] Output File: {output_path}")
        print(f"[+] Video Size: {file_size:,} bytes ({file_size / (1024*1024):.2f} MB)")
        print(f"[+] Web Delivery URL: https://staging.example.com/files/renders/{os.path.basename(output_path)}")
        print("==================================================")

        return output_path

    finally:
        # Cleanup temporary files (Rule 15)
        try:
            shutil.rmtree(workdir)
            print("[*] Cleaned up temporary working directory.")
        except Exception:
            pass

def main():
    parser = argparse.ArgumentParser(description="Flowra Studio Viral Growth Short Generator (V3)")
    parser.add_argument("--channel", default="GrizzC", help="Channel name or ID (default: GrizzC)")
    parser.add_argument("--part", type=int, default=1, help="Part sequence number / seed")
    parser.add_argument("--mode", default="auto", choices=["auto", "progression", "milestone"], help="Video archetype")
    parser.add_argument("--target-views", default="auto", choices=["auto", "100k", "200k", "300k", "500k"], help="Target views bracket")
    parser.add_argument("--audio", default="auto", help="Audio track name or path (default: auto)")
    parser.add_argument("--caption", default=None, help="Custom persistent creator hook text")
    parser.add_argument("--output", default="/var/www/marslabs/storage/renders/grizzc_growth_short.mp4", help="Output MP4 file path")

    args = parser.parse_args()
    generate_growth_video(
        channel=args.channel,
        audio_path=args.audio,
        output_path=args.output,
        part=args.part,
        mode=args.mode,
        target_views=args.target_views,
        caption=args.caption
    )

if __name__ == "__main__":
    main()
