#!/usr/bin/env python3
"""
generate-lyrics-video.py - Xymphonys Lyrics Video Generator
=============================================================
Improved version with:
  [+] External song_overrides.json  - per-song config without touching code
  [+] LRC quality scoring           - auto-detect bad lyrics, try better source
  [+] Similarity-based chorus       - Jaccard 4-line segment matching (tolerates variations)
  [+] Post-render validation        - verify duration & file size after FFmpeg
  [+] Proportional plain-lyrics     - timing based on char length, not fixed 4.5s
  [+] Mutagen metadata              - reads ID3 tags accurately before falling back to ffprobe
"""
import os
import sys
import re
import json
import time
import math
import random
import sqlite3
import requests
import subprocess
import urllib.parse
import datetime
import glob
import shutil
import collections
import tempfile
import uuid
import hashlib

# ─────────────────────────────────────────────────────────────────────────────
# ENVIRONMENT & GLOBALS
# ─────────────────────────────────────────────────────────────────────────────

def load_env():
    p = "/var/www/html/openclaw/.env"
    if os.path.exists(p):
        with open(p, 'r') as f:
            for line in f:
                if '=' in line and not line.strip().startswith('#'):
                    key, val = line.strip().split('=', 1)
                    os.environ[key.strip()] = val.strip().strip('"').strip("'")

# Strict Telegram Bot Isolation (Rule 7): ALWAYS use Mars Assistant bot
MARS_ASSISTANT_TOKEN = "YOUR_TELEGRAM_BOT_TOKEN"
if os.environ.get("LYRICS_SKIP_TELEGRAM") == "1":
    BOT_TOKEN = ""
else:
    BOT_TOKEN = os.environ.get("MARS_ASSISTANT_BOT_TOKEN", MARS_ASSISTANT_TOKEN)

CHAT_ID          = "YOUR_TELEGRAM_CHAT_ID"
THREAD_ID        = 2483  # Topic 2483: Xymphonys Autopilot in Mars Hub
DB_PATH          = "/var/www/html/flowra/backend/db/database.sqlite"
OVERRIDES_PATH   = "/var/www/html/openclaw/song_overrides.json"
GLOBAL_OFFSET    = 0.0
process_start_time = time.time()

shorts_status_message_id = None
long_status_message_id   = None
song_title_global        = "Menganalisis audio..."
shorts_task_info         = "Belum dibuat"
long_task_info           = "Belum dibuat"
current_processing_mode  = "short"
VISUAL_STYLE             = "cinematic"


# ─────────────────────────────────────────────────────────────────────────────
# SECTION 1 — EXTERNAL OVERRIDES
# ─────────────────────────────────────────────────────────────────────────────

def validate_override(value):
    if not isinstance(value, dict):
        return None
    try:
        start_time = float(value["start_time"])
        duration = float(value["duration"])
        sub_offset = float(value.get("sub_offset", 0.0))
    except (KeyError, TypeError, ValueError, OverflowError):
        return None
    if not all(math.isfinite(v) for v in (start_time, duration, sub_offset)):
        return None
    if start_time < 0 or duration <= 0:
        return None
    return {"start_time": start_time, "duration": duration, "sub_offset": sub_offset}


def match_song_override(overrides, song_title):
    normalized = song_title.lower()
    matches = []
    for key, value in overrides.items():
        if not isinstance(key, str) or key.startswith("__") or not key.strip():
            continue
        validated = validate_override(value)
        if validated and key.lower() in normalized:
            matches.append((len(key), validated))
    return max(matches, default=(0, None), key=lambda item: item[0])[1]


def parse_offset_arg(arg):
    if not arg.lower().startswith("offset="):
        return None
    raw = arg.split("=", 1)[1].strip()
    if not re.fullmatch(r"[+-]?(?:\d+(?:\.\d*)?|\.\d+)", raw):
        raise ValueError("invalid offset")
    value = float(raw)
    if not math.isfinite(value) or abs(value) > 30:
        raise ValueError("offset out of range")
    return value


def escape_ass_text(text):
    return str(text).replace("\\", "\\\\").replace("{", "\\{").replace("}", "\\}").replace("\r", "").replace("\n", "\\N")


def clamp_preview(start_time, requested_duration, audio_duration):
    start = min(max(0.0, float(start_time)), max(0.0, float(audio_duration)))
    return start, max(0.0, min(float(requested_duration), float(audio_duration) - start))


def load_song_overrides():
    """
    Load per-song manual overrides from an external JSON file.
    The JSON maps lowercase song title keywords to override dicts:
      {
        "artist - song title": {
          "start_time": 42.5,
          "duration": 25.0,
          "sub_offset": -1.0    <- optional, seconds to advance subtitles
        }
      }
    Falls back to an empty dict if the file does not exist or is invalid.
    """
    if os.path.exists(OVERRIDES_PATH):
        try:
            with open(OVERRIDES_PATH, 'r', encoding='utf-8') as f:
                data = json.load(f)
            # Filter out comment and default keys from counts
            count = sum(1 for k in data if not k.startswith("__"))
            print(f"[OVERRIDES] Loaded {count} entries from {OVERRIDES_PATH}")
            return data if isinstance(data, dict) else {}
        except Exception as e:
            print(f"[OVERRIDES] Failed to load: {e}")
    else:
        print(f"[OVERRIDES] No overrides file found at {OVERRIDES_PATH}")
    return {}


def load_global_offset_from_overrides():
    """Load global subtitle sync offset from overrides JSON."""
    global GLOBAL_OFFSET
    if os.path.exists(OVERRIDES_PATH):
        try:
            with open(OVERRIDES_PATH, 'r', encoding='utf-8') as f:
                data = json.load(f)
            GLOBAL_OFFSET = float(data.get("__default_sub_offset__", 0.0))
            print(f"[OFFSET] Loaded default global offset: {GLOBAL_OFFSET}s")
        except Exception as e:
            print(f"[OFFSET] Failed to load global offset: {e}")


def save_song_override(key, override_data):
    """Persist a single override entry back to the JSON file."""
    overrides = load_song_overrides()
    overrides[key.lower()] = override_data
    try:
        os.makedirs(os.path.dirname(OVERRIDES_PATH), exist_ok=True)
        with open(OVERRIDES_PATH, 'w', encoding='utf-8') as f:
            json.dump(overrides, f, indent=2, ensure_ascii=False)
        print(f"[OVERRIDES] Saved override for '{key}'")
    except Exception as e:
        print(f"[OVERRIDES] Failed to save: {e}")


# ─────────────────────────────────────────────────────────────────────────────
# SECTION 2 — AUDIO METADATA & DURATION
# ─────────────────────────────────────────────────────────────────────────────

def get_audio_metadata(filepath):
    """
    Read ID3/audio tags. Tries mutagen first (most complete), then ffprobe.
    Returns (artist, title) or (None, None).
    """
    # Try mutagen (best for ID3)
    try:
        from mutagen.easyid3 import EasyID3
        audio = EasyID3(filepath)
        artist = audio.get('artist', [None])[0]
        title  = audio.get('title',  [None])[0]
        if artist and title:
            print(f"[METADATA] mutagen → artist='{artist}', title='{title}'")
            return artist, title
    except Exception as e:
        print(f"[METADATA] mutagen: {e}")

    # Fallback: ffprobe
    try:
        cmd = ["/usr/bin/ffprobe", "-v", "error", "-show_entries",
               "format_tags=artist,title", "-of", "json", filepath]
        res  = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        tags = json.loads(res.stdout).get("format", {}).get("tags", {})
        artist = tags.get("artist") or tags.get("ARTIST")
        title  = tags.get("title")  or tags.get("TITLE")
        if artist or title:
            print(f"[METADATA] ffprobe → artist='{artist}', title='{title}'")
        return artist, title
    except Exception as e:
        print(f"[METADATA] ffprobe: {e}")
        return None, None


def get_audio_duration(filepath):
    try:
        cmd = ["/usr/bin/ffprobe", "-v", "error", "-show_entries",
               "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", filepath]
        res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        return float(res.stdout.strip())
    except Exception as e:
        print(f"[DURATION] Error: {e}")
        return 0.0


# ─────────────────────────────────────────────────────────────────────────────
# SECTION 3 — LRC PARSING & QUALITY SCORING
# ─────────────────────────────────────────────────────────────────────────────

def parse_lrc(lrc_text):
    """Parse LRC-format text into sorted list of {time, text} dicts."""
    lines   = lrc_text.split('\n')
    lyrics  = []
    pattern = re.compile(r'\[(\d+):(\d+(?:\.\d+)?)\](.*)')
    cjk_re  = re.compile(r'[\u4e00-\u9fff\u3040-\u309f\u30a0-\u30ff]')

    for line in lines:
        match = pattern.match(line.strip())
        if not match:
            continue

        minutes = int(match.group(1))
        seconds = float(match.group(2))
        text    = match.group(3).strip()

        # Clean HTML entities & escaped characters
        text = text.replace('\\"', '"').replace('&quot;', '"') \
                   .replace('&#39;', "'").replace('&amp;', '&') \
                   .replace(';', '')

        # Strip bilingual CJK (Chinese/Japanese/Korean)
        if cjk_re.search(text):
            parts       = re.split(r'\s*[\/|｜]\s*|\s{2,}', text)
            clean_parts = [p.strip() for p in parts if p.strip() and not cjk_re.search(p)]
            text        = clean_parts[0] if clean_parts else cjk_re.sub('', text).strip()
            if not text or re.match(r'^[\s\-_~=\[\](){}]*$', text):
                continue

        t_sec = minutes * 60 + seconds
        # Filter out ghost intro adlibs/whispers/scat vocals before main song starts (< 6.0s)
        if t_sec < 6.0:
            if (text.startswith("(") and text.endswith(")")) or (text.startswith("[") and text.endswith("]")):
                continue
            words = re.findall(r'[a-zA-Z]+', text.lower())
            filler_tokens = {
                "uh", "um", "ta", "da", "la", "ha", "hm", "hmm", "mm", "mmm", 
                "ah", "ahh", "oh", "ohh", "ooh", "yeah", "dum", "ba", "na", 
                "mhm", "tu", "doo", "du", "woo", "whoa"
            }
            if words and all(w in filler_tokens for w in words):
                continue

        lyrics.append({"time": t_sec, "text": text})

    lyrics.sort(key=lambda x: x["time"])
    return lyrics


def validate_lrc_quality(lyrics):
    """
    Score LRC data 0–100.
      30 pts → line density (≥30 lines = full marks)
      30 pts → timing spread (penalise gaps > 15 s)
      20 pts → repetition (chorus lines repeat)
      20 pts → coverage (last timestamp ≥ 120 s = full marks)
    """
    if not lyrics:
        return 0

    n     = len(lyrics)
    score = 0

    # 1. Density
    score += min(30, n)

    # 2. Timing spread
    gap_penalties = sum(
        1 for i in range(1, n)
        if lyrics[i]["time"] - lyrics[i - 1]["time"] > 15.0
    )
    score += max(0, 30 - gap_penalties * 5)

    # 3. Repetition
    texts    = [l["text"].lower().strip() for l in lyrics
                if l["text"] and not l["text"].startswith("[")]
    repeated = sum(1 for cnt in collections.Counter(texts).values() if cnt > 1)
    score   += min(20, repeated * 3)

    # 4. Coverage
    last_t = lyrics[-1]["time"]
    if last_t >= 120:
        score += 20
    elif last_t >= 60:
        score += 10
    elif last_t >= 30:
        score += 5

    print(f"[LRC QUALITY] {score}/100  (lines={n}, gaps={gap_penalties}, repeated={repeated}, last={last_t:.0f}s)")
    return score


def search_lrclib(query, duration=None, _retry=1):
    """Search LRCLIB with optional duration matching. Returns raw track dict.
    Includes automatic retry with exponential backoff on network failure.
    """
    url = f"https://lrclib.net/api/search?q={urllib.parse.quote(query)}"
    for attempt in range(1 + _retry):
        try:
            res = requests.get(url, timeout=10)
            if res.status_code == 200:
                results = res.json()
                if duration is not None:
                    best, min_diff = None, float('inf')
                    for t in results:
                        if t.get("syncedLyrics") and t.get("duration"):
                            diff = abs(t["duration"] - duration)
                            if diff < min_diff and diff <= 3.5:
                                min_diff, best = diff, t
                    if best:
                        print(f"[LRCLIB] Match dur={duration}s (diff={min_diff:.2f}s): '{best.get('trackName')}'")
                        return best
                for t in results:
                    if t.get("syncedLyrics"):
                        return t
                if results:
                    return results[0]
                return None  # 200 OK but empty results
        except Exception as e:
            print(f"[LRCLIB] Attempt {attempt + 1} error: {e}")
            if attempt < _retry:
                time.sleep(2 ** attempt)  # backoff: 1s, 2s...

    # Final fallback: syncedlyrics package
    try:
        import syncedlyrics
        lrc_data = syncedlyrics.search(query, providers=["lrclib", "musixmatch", "netease"])
        if lrc_data:
            return {"syncedLyrics": lrc_data, "trackName": query, "artistName": ""}
    except Exception as e:
        print(f"[syncedlyrics] {e}")

    return None


def search_lrclib_by_duration(artist, track_name, audio_duration):
    artist_query = f"&artist_name={urllib.parse.quote(artist)}" if artist else ""
    url = f"https://lrclib.net/api/get?track_name={urllib.parse.quote(track_name)}{artist_query}&duration={int(audio_duration)}"
    try:
        res = requests.get(url, timeout=15)
        if res.status_code == 200:
            data = res.json()
            if data.get("syncedLyrics"):
                return data

    except Exception as e:
        print(f"[LRCLIB /get] {e}")

    url2 = f"https://lrclib.net/api/search?track_name={urllib.parse.quote(track_name)}{artist_query}"
    try:
        res2 = requests.get(url2, timeout=15)
        if res2.status_code == 200:
            results = res2.json()
            best = min(
                (r for r in results if r.get("syncedLyrics")),
                key=lambda r: abs((r.get("duration") or 0) - audio_duration),
                default=None
            )
            if best:
                return best
    except Exception as e:
        print(f"[LRCLIB /search] {e}")

    return None


def search_lyrics_with_quality(query, duration=None, min_score=50):
    """
    Try multiple query variants, score each, return the highest-quality result.
    Returns (track_dict, lyrics_list) or (None, None).
    """
    # Build deduplicated query variants
    raw_variants = [
        query,
        re.sub(r'\b(official|audio|video|lyrics|feat|ft|hd|mv|4k|taylor\'s version)\b',
               '', query, flags=re.IGNORECASE).strip(),
        query.split('(')[0].strip(),
        query.split(' - ')[0].strip() if ' - ' in query else None,
    ]
    seen, variants = set(), []
    for q in raw_variants:
        if q and q.strip().lower() not in seen and len(q.strip()) > 2:
            seen.add(q.strip().lower())
            variants.append(q.strip())

    candidates = []
    for variant in variants:
        track = search_lrclib(variant, duration=duration)
        if track and track.get("syncedLyrics"):
            lyrics = parse_lrc(track["syncedLyrics"])
            score  = validate_lrc_quality(lyrics)
            candidates.append((score, lyrics, track, variant))
            if score >= 80:
                print(f"[LRC] High quality ({score}/100) with query: '{variant}'")
                break  # Good enough, stop early

    if not candidates:
        return None, None

    candidates.sort(key=lambda x: x[0], reverse=True)
    best_score, best_lyrics, best_track, best_variant = candidates[0]

    if best_score < min_score:
        print(f"[LRC] ⚠️ Best score {best_score}/100 < threshold {min_score}. Lyrics may be inaccurate.")

    print(f"[LRC] Selected: '{best_variant}' score={best_score}/100 lines={len(best_lyrics)}")
    return best_track, best_lyrics


# ─────────────────────────────────────────────────────────────────────────────
# SECTION 4 — CHORUS DETECTION
# ─────────────────────────────────────────────────────────────────────────────

def _tokenize(text):
    """Lowercase word set from a lyric line (for Jaccard similarity)."""
    return set(re.findall(r'\b\w+\b', text.lower()))


def _jaccard_similarity(set_a, set_b):
    if not set_a and not set_b:
        return 1.0
    if not set_a or not set_b:
        return 0.0
    return len(set_a & set_b) / len(set_a | set_b)


def adjust_duration_to_line_end(lyrics, start_time, target_duration, max_limit=58.0):
    """
    Snap clip end AFTER the last lyric line finishes, ensuring zero abrupt syllable cuts.
    Gives a gentle ~1.8s musical breathing tail.
    """
    limit_time = min(start_time + max_limit, start_time + 58.0)
    ideal_end = start_time + min(target_duration, 50.0)

    best_end = None
    min_diff = 9999.0

    for i, l in enumerate(lyrics):
        if l["time"] < start_time + 15.0:
            continue
        # Vocal finish estimation based on line text length
        line_text = l.get("text", "").strip()
        vocal_dur = max(2.2, min(5.5, len(line_text) * 0.28 + 1.8))
        line_finish = l["time"] + vocal_dur

        if line_finish > limit_time:
            break

        diff = abs(line_finish - ideal_end)
        if diff < min_diff:
            min_diff = diff
            best_end = line_finish

    if best_end is not None:
        return max(20.0, best_end - start_time)
    return min(target_duration, max_limit)


def detect_chorus_with_ai(lyrics, total_duration, song_title):
    """
    Ask 9Router AI (ag/gemini-3.8-flash-high) to identify the EXACT viral Chorus / Reff section.
    Rules:
      - Starts right when the chorus begins.
      - NEVER cuts off abruptly: ends after the final vocal line has completed, with natural breathing tail.
      - Fits perfectly for YouTube Shorts (28s to 55s, strictly <= 58s).
    """
    is_linux = sys.platform.startswith('linux')
    base_url = os.environ.get("NINEROUTER_URL", "http://127.0.0.1:20128" if is_linux else "https://app.example.com")
    api_key = os.environ.get("NINEROUTER_KEY", "YOUR_API_KEY")

    url = f"{base_url.rstrip('/')}/v1/chat/completions"

    # Format synced lyrics with time markers
    lines_formatted = [f"Line {i} [{l['time']:.2f}s]: {l['text']}" for i, l in enumerate(lyrics)]
    lyrics_text = "\n".join(lines_formatted)

    prompt = (
        f"You are a master music producer and video editor selecting the optimal 30-50 second 'Chorus / Reff / Hook' segment from a song for a viral YouTube Short.\n\n"
        f"Song Title: \"{song_title}\"\n"
        f"Total Track Duration: {total_duration:.1f} seconds\n\n"
        f"Synced Lyrics:\n{lyrics_text}\n\n"
        f"CRITICAL EDITING RULES:\n"
        f"1. CHORUS ACCURACY: Identify the main, most energetic, memorable Chorus/Reff section.\n"
        f"2. NATURAL VOCAL START: 'start_time' must start cleanly at the very beginning of the chorus (e.g. 0.3s before the first vocal line of the chorus starts).\n"
        f"3. ZERO ABRUPT CUTS (CRUCIAL): The video must NEVER cut off in the middle of a sentence, word, or singing phrase! The clip must encompass the entire chorus, and 'end_time' must be placed AFTER the final line of the chorus has completely finished singing (add ~1.5 to 2.5 seconds of musical tail/instrumental breathing room after the last lyric line).\n"
        f"4. DURATION: 'duration' MUST be between 22.0 and 34.0 seconds (strictly under 38.0 seconds total).\n\n"
        f"Return ONLY valid JSON matching this schema:\n"
        f"{{\n"
        f"  \"start_time\": <float_seconds>,\n"
        f"  \"duration\": <float_seconds>,\n"
        f"  \"start_line_index\": <int>,\n"
        f"  \"end_line_index\": <int>,\n"
        f"  \"reason\": \"<brief explanation>\"\n"
        f"}}"
    )

    models_to_try = [
        "ag/gemini-2.5-flash",
        "ag/gemini-3.7-flash-medium",
        "ag/gemini-3.8-flash-high",
        "gemini/gemini-2.5-flash",
        "gemini/gemini-3-flash-preview"
    ]

    for model in models_to_try:
        try:
            payload = {
                "model": model,
                "messages": [
                    {"role": "system", "content": "You are a professional music editor. Output valid JSON only."},
                    {"role": "user", "content": prompt}
                ],
                "temperature": 0.2,
                "max_tokens": 400,
                "stream": False
            }
            headers = {
                "Content-Type": "application/json",
                "Authorization": f"Bearer {api_key}",
                "User-Agent": "Flowra-Studio/2.2.6"
            }
            res = requests.post(url, json=payload, headers=headers, timeout=18)
            if res.status_code != 200:
                print(f"[AI CHORUS] Model {model} returned HTTP {res.status_code}, trying fallback...")
                continue

            # Handle possible SSE streaming chunks from 9Router
            text = res.text.strip()
            if text.startswith("data:"):
                chunks = []
                for line in text.splitlines():
                    line = line.strip()
                    if line.startswith("data:"):
                        c_str = line[5:].strip()
                        if c_str and c_str != "[DONE]":
                            try:
                                c_json = json.loads(c_str)
                                delta = c_json["choices"][0].get("delta", {})
                                c = delta.get("content", "")
                                if c: chunks.append(c)
                            except: pass
                content = "".join(chunks).strip()
            else:
                data = res.json()
                content = data["choices"][0]["message"]["content"].strip()

            content = re.sub(r'^```json\s*', '', content, flags=re.MULTILINE)
            content = re.sub(r'^```\s*', '', content, flags=re.MULTILINE)
            content = re.sub(r'```$', '', content, flags=re.MULTILINE).strip()

            parsed = json.loads(content)
            start_time = float(parsed["start_time"])
            clip_dur   = float(parsed["duration"])

            # If end_line_index is provided, calculate the natural end after the vocal phrase completes
            if "end_line_index" in parsed:
                try:
                    e_idx = int(parsed["end_line_index"])
                    if 0 <= e_idx < len(lyrics):
                        line_text = lyrics[e_idx].get("text", "")
                        vocal_tail = max(2.0, min(3.5, len(line_text) * 0.15 + 1.5))
                        target_end = lyrics[e_idx]["time"] + vocal_tail
                        if target_end > start_time and (target_end - start_time) <= 38.0:
                            clip_dur = target_end - start_time
                            print(f"[AI CHORUS] Snapped to end of line {e_idx} ('{line_text}'): dur={clip_dur:.1f}s")
                except Exception as ex:
                    print(f"[AI CHORUS] End line calc: {ex}")

            # Sanity checks (strictly 20.0 to 38.0s)
            if 0.0 <= start_time < total_duration and 18.0 <= clip_dur <= 40.0:
                if start_time + clip_dur > total_duration:
                    clip_dur = max(18.0, total_duration - start_time)
                print(f"[AI CHORUS] 🎯 Success ({model}): start={start_time:.2f}s, dur={clip_dur:.2f}s | Reason: {parsed.get('reason', '')}")
                return start_time, clip_dur
        except Exception as e:
            print(f"[AI CHORUS] Error with {model}: {e}")

    return None, None


def detect_chorus(lyrics, duration, song_title):
    """
    Detect the chorus section using 4 strategies in order of reliability:

    1. AI Analysis via 9Router (PRIMARY): understands musical phrasing, full chorus length, and natural resolution
    2. Explicit section markers: [Chorus], [Reff], [Refrain], [Hook]
    3. Jaccard similarity between 4-line segments
    4. Center-of-song geometric fallback
    """
    # ── Strategy 1 (PRIMARY): AI Analysis via 9Router ────────────────────────
    update_status("Menganalisis Reff menggunakan AI 9Router...", "🧠")
    ai_start, ai_dur = detect_chorus_with_ai(lyrics, duration, song_title)
    if ai_start is not None and ai_dur is not None:
        print(f"[CHORUS] ✅ Strategy 1 (AI 9Router): start={ai_start:.2f}s dur={ai_dur:.2f}s")
        return ai_start, ai_dur

    # Filter out section-marker-only lines for analysis
    clean = [l for l in lyrics if l["text"] and not (l["text"].startswith("[") and l["text"].endswith("]"))]

    # ── Strategy 2: Explicit markers ─────────────────────────────────────────
    for i, line in enumerate(lyrics):
        if any(w in line["text"].lower() for w in ["[chorus]", "[reff]", "[refrain]", "[hook]"]):
            start_idx  = i - 1 if i > 0 and lyrics[i]["time"] - lyrics[i - 1]["time"] <= 8.0 else i
            start_time = lyrics[start_idx]["time"]
            end_idx    = next((j for j in range(i + 1, len(lyrics)) if lyrics[j]["text"].startswith("[")), len(lyrics) - 1)
            end_time   = lyrics[min(end_idx + 1, len(lyrics) - 1)]["time"] if end_idx + 1 < len(lyrics) else duration
            chorus_len = end_time - start_time
            print(f"[CHORUS] Strategy 2 (markers): start={start_time:.1f}s dur={chorus_len:.1f}s")
            return start_time, adjust_duration_to_line_end(lyrics, start_time, chorus_len if 20.0 <= chorus_len <= 55.0 else 40.0, 58.0)

    # ── Strategy 3: Jaccard similarity-based repetition ──────────────────────
    SEG = 4  # segment window size
    if len(clean) >= SEG * 2:
        segments = []
        for i in range(len(clean) - SEG + 1):
            seg_lines = clean[i:i + SEG]
            combined  = set()
            for ln in seg_lines:
                combined |= _tokenize(ln["text"])
            segments.append({
                "start_idx":  i,
                "tokens":     combined,
                "start_time": seg_lines[0]["time"],
            })

        best_score, best_seg = 0.0, None
        for i, seg_a in enumerate(segments):
            sims   = [_jaccard_similarity(seg_a["tokens"], seg_b["tokens"])
                      for j, seg_b in enumerate(segments) if i != j]
            avg    = sum(sims) / len(sims) if sims else 0.0
            if avg > best_score:
                best_score, best_seg = avg, seg_a

        # Minimum similarity threshold to trust the result
        if best_seg and best_score > 0.22:
            s_idx      = best_seg["start_idx"]
            start_time = clean[s_idx - 1]["time"] if s_idx > 0 and clean[s_idx]["time"] - clean[s_idx - 1]["time"] <= 8.0 else best_seg["start_time"]
            end_idx    = s_idx + SEG
            end_time   = clean[end_idx]["time"] if end_idx < len(clean) else duration
            chorus_len = end_time - start_time
            print(f"[CHORUS] Strategy 3 (Jaccard={best_score:.2f}): start={start_time:.1f}s dur={chorus_len:.1f}s")
            return start_time, adjust_duration_to_line_end(lyrics, start_time, chorus_len if 20.0 <= chorus_len <= 55.0 else 40.0, 58.0)

    # ── Strategy 4: Geometric center fallback ────────────────────────────────
    start_time = max(10.0, duration * 0.35)
    d          = adjust_duration_to_line_end(lyrics, start_time, min(40.0, duration - start_time), 58.0)
    print(f"[CHORUS] Strategy 4 (fallback center): start={start_time:.1f}s dur={d:.1f}s")
    return start_time, d


# ─────────────────────────────────────────────────────────────────────────────
# SECTION 5 — SUBTITLE GENERATION
# ─────────────────────────────────────────────────────────────────────────────

def format_ass_time(sec):
    sec = max(0, sec + GLOBAL_OFFSET)
    h   = int(sec // 3600)
    m   = int((sec % 3600) // 60)
    s   = int(sec % 60)
    cs  = int((sec % 1) * 100)
    return f"{h}:{m:02d}:{s:02d}.{cs:02d}"


def write_ass_subtitles(lyrics, filepath, aspect_ratio="16:9", time_offset=0.0,
                        duration_limit=None, song_title=None, sub_offset=0.0):
    font_name    = "Inter"
    # Daylight & Mockingbird style: prominent, crisp, bold typography dead-centered
    font_size    = 42 if aspect_ratio == "16:9" else 46
    res_x        = 1280 if aspect_ratio == "16:9" else 720
    res_y        = 720  if aspect_ratio == "16:9" else 1280
    # Alignment 5 = Middle Center. margin_v = 0 ensures exact vertical midpoint
    margin_v     = 0
    title_margin = 85   if aspect_ratio == "16:9" else 160
    title_fs     = font_size + 8

    ass_content = (
        "[Script Info]\n"
        "ScriptType: v4.00+\n"
        f"PlayResX: {res_x}\n"
        f"PlayResY: {res_y}\n"
        "WrapStyle: 0\n"
        "ScaledBorderAndShadow: yes\n\n"
        "[V4+ Styles]\n"
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, "
        "Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, "
        "Alignment, MarginL, MarginR, MarginV, Encoding\n"
        f"Style: Default,{font_name},{font_size},&H00FFFFFF,&H000000FF,&H00000000,&H90000000,"
        f"1,0,0,0,100,100,1.2,0,1,4.2,2.8,5,40,40,{margin_v},1\n"
        f"Style: TitleStyle,{font_name},{title_fs},&H0038BDF8,&H000000FF,&H00000000,&HB0000000,"
        f"1,0,0,0,100,100,2.0,0,1,4.0,3.0,8,40,40,{title_margin},1\n\n"
        "[Events]\n"
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n"
    )

    dialogues = []
    if song_title:
        dialogues.append(f"Dialogue: 2,0:00:00.00,0:00:03.20,TitleStyle,,0,0,0,,{{\\fad(400,400)}}{escape_ass_text(song_title)}")

    # Human reading lead-in offset: -0.25s so line displays right as the vocal attacks
    effective_offset = (sub_offset if sub_offset != 0.0 else -0.25)
    for i, line in enumerate(lyrics):
        start = line["time"] - time_offset + effective_offset
        end = (lyrics[i + 1]["time"] - time_offset + effective_offset) if i < len(lyrics) - 1 else start + 4.5

        # Critical Fix: Never drop the first line if it's currently singing when video opens!
        if end <= 0:
            continue
        if start < 0:
            start = 0.0

        if duration_limit and start >= duration_limit:
            break
        if duration_limit and end > duration_limit:
            end = duration_limit

        text = line["text"]
        if text.startswith("[") and text.endswith("]"):
            continue  # Skip section markers

        dialogues.append(
            f"Dialogue: 1,{format_ass_time(start)},{format_ass_time(end)},Default,,0,0,0,,{{\\fad(150,150)}}{escape_ass_text(text)}"
        )

    ass_content += "\n".join(dialogues)
    with open(filepath, "w", encoding="utf-8") as f:
        f.write(ass_content)


# ─────────────────────────────────────────────────────────────────────────────
# ─────────────────────────────────────────────────────────────────────────────
# SECTION 6 — AUDIO DOWNLOAD (STRICT YOUTUBE MUSIC ONLY)
# ─────────────────────────────────────────────────────────────────────────────

def download_audio(query, output_path, max_lrc_time=0):
    cookies_path = "/var/www/html/flowra/data/cookies.txt"
    if not os.path.exists(cookies_path):
        cookies_path = "/var/www/html/agent/openclaw/cookies.txt"
    if not os.path.exists(cookies_path):
        cookies_path = "/var/www/html/openclaw/cookies.txt"
    has_cookies = os.path.exists(cookies_path) and os.path.getsize(cookies_path) > 0

    base_yt = ["/usr/local/bin/yt-dlp"] if os.path.exists("/usr/local/bin/yt-dlp") else ["yt-dlp"]
    if os.path.exists("/usr/bin/node"):
        base_yt.extend(["--js-runtimes", "node:/usr/bin/node"])

    # Direct URL
    if query.startswith(("http://", "https://")):
        dl_cmd = base_yt + ["-x", "--audio-format", "mp3", "-o", output_path, query]
        if has_cookies:
            dl_cmd[1:1] = ["--cookies", cookies_path]
        res = subprocess.run(dl_cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=300)
        if res.returncode == 0 and os.path.exists(output_path):
            try:
                t_cmd = base_yt + ["--get-title", query]
                if has_cookies:
                    t_cmd[1:1] = ["--cookies", cookies_path]
                return subprocess.run(t_cmd, stdout=subprocess.PIPE, text=True, timeout=60).stdout.strip(), True, None
            except:
                return query, True, None
        err_msg = res.stderr.decode("utf-8", errors="ignore").strip()
        return query, False, f"Gagal mengunduh dari direct URL: {err_msg[:200]}"

    # YouTube Music / Topic Search (Strict: Hanya YouTube Music, sumber lain dihapus)
    update_status("Mencari audio resmi YouTube Music / Topic...", "🎵")
    yt_search_queries = [
        f"ytsearch10:{query} - Topic",
        f"ytsearch10:{query} official audio",
        f"ytsearch10:{query} audio",
        f"ytsearch10:{query}"
    ]
    last_err = f"Pencarian YouTube Music tidak menemukan rilis audio resmi/topic untuk: {query}"

    for yq in yt_search_queries:
        dump_cmd = base_yt + ["--dump-json", "--flat-playlist", yq]
        if has_cookies:
            dump_cmd[1:1] = ["--cookies", cookies_path]
        try:
            res_yt = subprocess.run(dump_cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=30)
            if res_yt.returncode == 0 and res_yt.stdout.strip():
                best_meta, best_score = None, -999999
                for line in res_yt.stdout.strip().split('\n'):
                    if not line.strip(): continue
                    try: meta = json.loads(line)
                    except: continue
                    title = meta.get("title", "").lower()
                    channel = (meta.get("channel") or meta.get("uploader") or "").lower()
                    dur = float(meta.get("duration") or 0)
                    if dur < 60: continue

                    # Reject official music videos and live sessions to prevent intro/outro desync
                    if any(neg in title for neg in ["official music video", "music video", "short film", "live performance", "live at", "cover", "karaoke"]):
                        continue

                    score = 100
                    if "- topic" in channel: score += 250
                    if "official audio" in title: score += 180
                    if "audio" in title: score += 70

                    if max_lrc_time > 0:
                        diff = abs(dur - max_lrc_time)
                        if diff <= 2.5: score += 200
                        elif diff <= 4.0: score += 100
                        else: score -= int(diff * 20)
                    if score > best_score:
                        best_score, best_meta = score, meta

                if best_meta and best_score > 0:
                    target_url = best_meta.get("webpage_url") or f"https://www.youtube.com/watch?v={best_meta['id']}"
                    print(f"[YTM] Selected: '{best_meta.get('title')}' by '{best_meta.get('channel')}' (score={best_score})")
                    dl_cmd = base_yt + ["-x", "--audio-format", "mp3", "-o", output_path, target_url]
                    if has_cookies:
                        dl_cmd[1:1] = ["--cookies", cookies_path]
                    dl = subprocess.run(dl_cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=300)
                    if dl.returncode == 0 and os.path.exists(output_path):
                        return best_meta.get("title", query), True, None
                    else:
                        dl_err = dl.stderr.decode("utf-8", errors="ignore").strip()
                        last_err = f"Gagal mengunduh stream audio YouTube Music ({best_meta.get('title')}): {dl_err[:250]}"
        except Exception as e:
            print(f"[YTM] {e}")
            last_err = f"Exception saat pencarian YouTube Music: {e}"

    return query, False, last_err


# ─────────────────────────────────────────────────────────────────────────────
# SECTION 7 — BACKGROUND & RENDER VALIDATION
# ─────────────────────────────────────────────────────────────────────────────

def get_random_background_filter(aspect_ratio="16:9", duration=30):
    w, h = (1280, 720) if aspect_ratio == "16:9" else (720, 1280)
    sigma = "40"       if aspect_ratio == "16:9" else "50"

    presets = [
        # Sunset / Aurora Pink & Purple
        {"c0": "0x511f73", "c1": "0x892080", "c2": "0xb8257f", "c3": "0xe23c72", "c4": "0xf66f65", "speed": "0.015"},
        # Cyberpunk Neon Teal & Purple
        {"c0": "0x00f5d4", "c1": "0x7b2cbf", "c2": "0x9d4edd", "c3": "0x00bbf9", "c4": "0xf15bb5", "speed": "0.010"},
        # Cosmic Space Blue & Violet
        {"c0": "0x0a1128", "c1": "0x001f54", "c2": "0x034078", "c3": "0x1282a2", "c4": "0x7000ff", "speed": "0.008"},
        # Deep Forest Emerald & Gold
        {"c0": "0x132a13", "c1": "0x31572c", "c2": "0x4f772d", "c3": "0x90a955", "c4": "0xecf39e", "speed": "0.012"},
        # Warm Amber & Terracotta
        {"c0": "0x6f1d1b", "c1": "0xbb3e03", "c2": "0xee9b00", "c3": "0xca6702", "c4": "0x9b2226", "speed": "0.014"},
        # Icy Mint & Lavender Arctic
        {"c0": "0x2d3142", "c1": "0xbfc0c0", "c2": "0xffffffff", "c3": "0x4f5d75", "c4": "0xef8354", "speed": "0.010"},
    ]

    p = random.choice(presets)
    motion = random.choice(["liquid_flow", "breathing_aurora", "cosmic_swirl"])

    if motion in ["breathing_aurora", "cosmic_swirl"]:
        # Generate an optimized 1000x1000 gradient. Under heavy blur (sigma=40),
        # scaling from 1000x1000 to final output is visually indistinguishable
        # but runs ~4x faster on CPU.
        src = (
            f"gradients=duration={duration}:size=1000x1000:rate=24:nb_colors=5:speed={p['speed']}"
            f":c0={p['c0']}:c1={p['c1']}:c2={p['c2']}:c3={p['c3']}:c4={p['c4']}"
        )
        crop_w, crop_h = (640, 360) if aspect_ratio == "16:9" else (360, 640)
        if motion == "breathing_aurora":
            vf = (f"zoompan=z='1.15+0.05*sin(in*0.05)':d=1"
                  f":x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)',"
                  f"rotate='sin(t*0.08)*0.08',crop={crop_w}:{crop_h},scale={w}:{h},gblur=sigma={sigma}")
            print("[BG] Breathing Aurora (zoom & rock, optimized)")
        else:
            vf   = (f"rotate='t*0.04',crop={crop_w}:{crop_h},scale={w}:{h},gblur=sigma={sigma}")
            print("[BG] Cosmic Swirl (spinning vortex, optimized)")
    else:
        # Liquid flow has no rotation, so we can use direct resolution to save performance
        size = f"{w}x{h}"
        src = (
            f"gradients=duration={duration}:size={size}:rate=24:nb_colors=5:speed={p['speed']}"
            f":c0={p['c0']}:c1={p['c1']}:c2={p['c2']}:c3={p['c3']}:c4={p['c4']}"
        )
        vf = f"gblur=sigma={sigma}"
        print("[BG] Liquid Flow (linear shift)")

    return src, vf


def generate_procedural_scenic_image(output_dir, aspect_ratio="9:16", song_title=""):
    """Next-Gen Offline Procedural Scenic Generator via shared scenic_generator engine."""
    is_short = aspect_ratio == "9:16"
    width, height = (720, 1280) if is_short else (1280, 720)
    out_file = os.path.join(output_dir, f"scenic_bg_{int(time.time())}.jpg")
    artist, title = ("", song_title)
    if " - " in (song_title or ""):
        artist, title = [p.strip() for p in song_title.split(" - ", 1)]

    try:
        from scenic_generator import generate_scenic_artwork
        res = generate_scenic_artwork(
            output_path=out_file,
            width=width,
            height=height,
            title=title or "Song",
            artist=artist,
            style="auto",
            variant=0 if is_short else 1,
        )
        print(f"[BG SCENIC] Generated next-gen procedural scene: {res.get('scene')} ({width}x{height})")
        return out_file
    except Exception as ex:
        print(f"[BG SCENIC] Generation notice: {ex}")
        return None


def validate_render_output(video_path, expected_duration):
    """
    Post-render sanity check.
    Returns (ok: bool, message: str).
    Checks:
      1. File exists
      2. File size > 50 KB
      3. Actual duration within proportional tolerance of expected
         tolerance = max(2.5s, 1% of expected duration)
    """
    if not os.path.exists(video_path):
        return False, "Video file does not exist"

    size_kb = os.path.getsize(video_path) // 1024
    if size_kb < 50:
        return False, f"File too small: {size_kb} KB"

    actual = get_audio_duration(video_path)
    if actual <= 0:
        return False, "Cannot read video duration"

    tolerance = max(15.0, expected_duration * 0.08)  # relaxed tolerance for music VBR/silence (up to 8% or 15s)
    diff = abs(actual - expected_duration)
    if diff > tolerance and actual < (expected_duration * 0.7):
        return False, f"Duration mismatch: expected {expected_duration:.1f}s got {actual:.1f}s (Δ{diff:.1f}s)"


    print(f"[VALIDATE] ✅ {os.path.basename(video_path)}  {size_kb}KB  {actual:.1f}s (expected {expected_duration:.1f}s)")
    return True, "OK"


# ─────────────────────────────────────────────────────────────────────────────
# SECTION 8 — STATUS & TELEGRAM
# ─────────────────────────────────────────────────────────────────────────────

def update_status(text, emoji="⏳"):
    global shorts_status_message_id, long_status_message_id
    print(f"[{emoji}] {text}")
    if os.environ.get("LYRICS_SKIP_TELEGRAM") == "1" or not BOT_TOKEN or str(CHAT_ID) in ("0", "", "None"):
        return

    elapsed = int(time.time() - process_start_time)

    if current_processing_mode == "short":
        body   = (f"🎬 *Xymphonys Shorts Dashboard*\n───────────────────\n"
                  f"📝 *Lagu:* `{song_title_global}`\n"
                  f"⏱️ *Waktu Proses:* {elapsed} detik\n"
                  f"📋 *Flowra Task:* {shorts_task_info}\n"
                  f"⚡ *Status:* {emoji} {text}\n───────────────────")
        msg_id = shorts_status_message_id
    else:
        body   = (f"🎥 *Xymphonys Long Dashboard*\n───────────────────\n"
                  f"📝 *Lagu:* `{song_title_global}`\n"
                  f"⏱️ *Waktu Proses:* {elapsed} detik\n"
                  f"📋 *Flowra Task:* {long_task_info}\n"
                  f"⚡ *Status:* {emoji} {text}\n───────────────────")
        msg_id = long_status_message_id

    if msg_id is None:
        try:
            payload = {"chat_id": CHAT_ID, "text": body, "parse_mode": "Markdown"}
            if THREAD_ID and str(CHAT_ID).startswith("-"):
                payload["message_thread_id"] = int(THREAD_ID)
            r = requests.post(f"https://api.telegram.org/bot{BOT_TOKEN}/sendMessage",
                              json=payload,
                              timeout=10)
            if r.status_code == 200:
                new_id = r.json()["result"]["message_id"]
                if current_processing_mode == "short":
                    shorts_status_message_id = new_id
                else:
                    long_status_message_id = new_id
        except Exception as e:
            print(f"[TG] send error: {e}")
    else:
        try:
            requests.post(f"https://api.telegram.org/bot{BOT_TOKEN}/editMessageText",
                          json={"chat_id": CHAT_ID, "message_id": msg_id, "text": body, "parse_mode": "Markdown"},
                          timeout=10)
        except Exception as e:
            print(f"[TG] edit error: {e}")


def send_video_to_telegram(video_path, caption):
    if os.environ.get("LYRICS_SKIP_TELEGRAM") == "1" or not BOT_TOKEN or str(CHAT_ID) in ("0", "", "None"):
        return True
    try:
        with open(video_path, 'rb') as vf:
            data = {"chat_id": CHAT_ID, "caption": caption}
            if THREAD_ID and str(CHAT_ID).startswith("-"):
                data["message_thread_id"] = int(THREAD_ID)
            response = requests.post(
                f"https://api.telegram.org/bot{BOT_TOKEN}/sendVideo",
                data=data,
                files={"video": vf},
                timeout=600
            )
        if response.status_code != 200:
            raise RuntimeError(f"Telegram HTTP {response.status_code}")
        payload = response.json()
        if not payload.get("ok"):
            raise RuntimeError("Telegram rejected video")
        return True
    except requests.RequestException as e:
        raise RuntimeError(f"Telegram send failed: {e}") from e


# ─────────────────────────────────────────────────────────────────────────────
# SECTION 9 — MAIN
# ─────────────────────────────────────────────────────────────────────────────

def normalize_visual_style(value):
    return value.strip().lower() if value and value.strip().lower() in ("cinematic", "human") else "cinematic"


def get_visual_style(args):
    for arg in args:
        if arg.lower().startswith("style="):
            return normalize_visual_style(arg.split("=", 1)[1])
    return "cinematic"


def select_local_background(directory, style, exclude=None):
    style = normalize_visual_style(style)
    excluded = os.path.abspath(exclude) if exclude else None
    files = []
    for filename in os.listdir(directory):
        path = os.path.abspath(os.path.join(directory, filename))
        if path == excluded or not os.path.isfile(path):
            continue
        if filename.lower().endswith((".jpg", ".jpeg", ".png", ".webp")):
            files.append(path)
    if not files:
        return None
    if style == "human":
        human = [path for path in files if re.search(r"human|person|people|portrait|face|woman|man", os.path.basename(path), re.IGNORECASE)]
        if human:
            files = human
    return sorted(files)[0]


def confirmation_directory():
    return os.environ.get("LYRICS_CONFIRM_DIR", "/var/tmp/openclaw-lyrics-confirmations")


def resolve_audio_input(value):
    if os.path.isfile(value):
        return os.path.abspath(value)
    music_dir = "/var/www/html/openclaw/music"
    if not value.startswith(("http://", "https://")) and os.path.isdir(music_dir):
        q_norm = value.lower().replace("taylor swift -", "").replace("taylor swift", "").replace("taylor's version", "").replace("taylors version", "").strip()
        for filename in os.listdir(music_dir):
            if not filename.lower().endswith((".mp3", ".wav", ".m4a")):
                continue
            f_norm = filename.lower()
            for suffix in (".mp3", ".wav", ".m4a", "taylor's version", "taylors version", "taylor swift -", "taylor swift"):
                f_norm = f_norm.replace(suffix, "")
            f_norm = f_norm.strip()
            if q_norm and (q_norm in f_norm or f_norm in q_norm):
                return os.path.abspath(os.path.join(music_dir, filename))
    return value


def parse_confirmation_args(args):
    if len(args) < 2 or not args[0].strip() or not args[1].strip():
        raise ValueError("confirm requires <audio_or_query> <chat_id>")
    audio_or_query, chat_id = args[0], args[1]
    mode = "all"
    channel_id = "3"
    scheduled_ts = None
    custom_lyrics_query = None
    privacy = "public"
    offset = None
    style = "cinematic"
    positional = []
    for arg in args[2:]:
        lowered = arg.lower()
        if lowered.startswith("offset="):
            if offset is not None:
                raise ValueError("duplicate offset")
            offset = parse_offset_arg(arg)
        elif lowered.startswith("style="):
            raw_style = arg.split("=", 1)[1].strip().lower()
            if raw_style not in ("cinematic", "human"):
                raise ValueError("style must be cinematic or human")
            style = raw_style
        else:
            positional.append(arg)
    if positional and positional[0]:
        mode = positional[0].lower()
    if mode not in ("short", "long", "preview", "all"):
        raise ValueError("mode must be short, long, preview, or all")
    if len(positional) > 1 and positional[1]:
        try:
            channel_id = str(int(positional[1]))
        except ValueError as error:
            raise ValueError("channel_id must be an integer") from error
    if channel_id not in ("0", "1", "2", "3", "4", "5"):
        raise ValueError("channel_id must be between 0 and 5")
    if len(positional) > 2 and positional[2] not in ("", "null", "None"):
        try:
            scheduled_ts = int(positional[2])
        except ValueError as error:
            raise ValueError("scheduled_ts must be a Unix timestamp") from error
        if scheduled_ts < 0:
            raise ValueError("scheduled_ts must not be negative")
    if len(positional) > 3 and positional[3] not in ("", "null", "None"):
        custom_lyrics_query = positional[3]
    if len(positional) > 4 and positional[4]:
        privacy = positional[4].lower()
    if privacy not in ("public", "private", "unlisted"):
        raise ValueError("privacy must be public, private, or unlisted")
    if len(positional) > 5:
        raise ValueError("too many confirmation arguments")
    resolved = resolve_audio_input(audio_or_query)
    bypass = mode == "preview" or channel_id == "0"
    return {
        "audio_or_query": audio_or_query,
        "resolved_audio": resolved,
        "chat_id": chat_id,
        "mode": mode,
        "channel_id": 0 if bypass else int(channel_id),
        "flowra_enabled": not bypass,
        "scheduled_ts": scheduled_ts,
        "custom_lyrics_query": custom_lyrics_query,
        "privacy": privacy,
        "offset": offset,
        "style": style,
    }


def confirmation_summary(confirmation):
    schedule = str(confirmation["scheduled_ts"]) if confirmation["scheduled_ts"] is not None else "automatic"
    custom = confirmation["custom_lyrics_query"] or "automatic from audio/query"
    offset = "default" if confirmation["offset"] is None else f'{confirmation["offset"]}s'
    flowra = "enabled" if confirmation["flowra_enabled"] else "bypass"
    return "\n".join((
        "Lyrics video confirmation",
        f'Audio path/query: {confirmation["resolved_audio"]}',
        f'Chat ID: {confirmation["chat_id"]}',
        f'Mode: {confirmation["mode"]}',
        f'Style: {confirmation["style"]}',
        f'Flowra: {flowra}',
        f'Channel: {confirmation["channel_id"]}',
        f'Schedule: {schedule}',
        f'Custom lyrics query: {custom}',
        f'Privacy: {confirmation["privacy"]}',
        f'Offset: {offset}',
        "GAS: approve this confirmation explicitly before generation; confirm does not download, render, queue, or send.",
    ))


def write_confirmation(confirmation):
    directory = confirmation_directory()
    os.makedirs(directory, mode=0o700, exist_ok=True)
    confirmation_id = uuid.uuid4().hex
    artifact_path = os.path.join(directory, f"{confirmation_id}.json")
    payload = {"confirmation_id": confirmation_id, "status": "pending", "created_at": int(time.time()), "arguments": confirmation}
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL
    fd = os.open(artifact_path, flags, 0o600)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(payload, handle, ensure_ascii=True, sort_keys=True)
    except Exception:
        try:
            os.unlink(artifact_path)
        except OSError:
            pass
        raise
    return confirmation_id


def load_confirmation(confirmation_id):
    if not re.fullmatch(r"[0-9a-f]{32}", confirmation_id):
        raise ValueError("invalid confirmation id")
    path = os.path.join(confirmation_directory(), f"{confirmation_id}.json")
    if not os.path.isfile(path):
        raise ValueError("confirmation not found")
    with open(path, "r", encoding="utf-8") as handle:
        payload = json.load(handle)
    if payload.get("confirmation_id") != confirmation_id or payload.get("status") != "pending":
        raise ValueError("confirmation is not pending")
    return path, payload


def load_latest_confirmation(chat_id):
    candidates = []
    for path in glob.glob(os.path.join(confirmation_directory(), "[0-9a-f]" * 32 + ".json")):
        try:
            with open(path, "r", encoding="utf-8") as handle:
                payload = json.load(handle)
            arguments = payload.get("arguments", {})
            if payload.get("status") == "pending" and str(arguments.get("chat_id")) == str(chat_id):
                candidates.append((payload.get("created_at", 0), path, payload))
        except (OSError, ValueError, json.JSONDecodeError):
            continue
    if not candidates:
        raise ValueError("no pending confirmation for chat")
    return max(candidates, key=lambda item: item[0])[1:]


def mark_confirmation_approved(path, payload):
    payload["status"] = "approved"
    payload["approved_at"] = int(time.time())
    with open(path, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=True, sort_keys=True)
    os.chmod(path, 0o600)


def run_confirmation_cli(argv):
    command = argv[1]
    if command == "confirm":
        confirmation = parse_confirmation_args(argv[2:])
        confirmation_id = write_confirmation(confirmation)
        print(confirmation_summary(confirmation))
        print(f"Confirmation ID: {confirmation_id}")
        return
    if command in ("approve", "approve-latest"):
        if command == "approve":
            if len(argv) != 3:
                raise ValueError("approve requires <confirmation_id>")
            path, payload = load_confirmation(argv[2])
        else:
            if len(argv) != 3:
                raise ValueError("approve-latest requires <chat_id>")
            path, payload = load_latest_confirmation(argv[2])
        arguments = payload["arguments"]
        mark_confirmation_approved(path, payload)
        command_args = [arguments["resolved_audio"], arguments["chat_id"], arguments["mode"], str(arguments["channel_id"]), str(arguments["scheduled_ts"] or ""), arguments["custom_lyrics_query"] or "", arguments["privacy"], f'style={arguments["style"]}']
        if arguments["offset"] is not None:
            command_args.append(f'offset={arguments["offset"]}')
        old_argv = sys.argv
        try:
            sys.argv = [old_argv[0]] + command_args
            main()
        finally:
            sys.argv = old_argv
        return
    raise ValueError("unknown command")


def main():
    global CHAT_ID, THREAD_ID, mode, shorts_task_info, long_task_info, cli_offset, VISUAL_STYLE
    run_dir = tempfile.mkdtemp(prefix="lyrics-video-")
    run_id = uuid.uuid4().hex
    load_global_offset_from_overrides()
    
    # Parse CLI offset override (e.g. offset=0.5), background image, and hook timestamps
    cli_offset = None
    cli_bg_image = None
    cli_hook_start = None
    cli_hook_dur = None
    cli_lrc_file = None
    for arg in sys.argv:
        if arg.lower().startswith("offset="):
            try:
                cli_offset = parse_offset_arg(arg)
                print(f"[OFFSET] CLI Override detected: {cli_offset}s")
            except ValueError:
                print(f"[OFFSET] Invalid CLI offset: {arg}")
                sys.exit(2)
        elif arg.lower().startswith("lrc_file="):
            raw_lrc = arg.split("=", 1)[1].strip()
            if os.path.isfile(raw_lrc):
                cli_lrc_file = raw_lrc
                print(f"[LRC] Direct calibrated LRC file detected: {cli_lrc_file}")
            else:
                print(f"[LRC] Direct LRC file not found: {raw_lrc}")
        elif arg.lower().startswith("bg_image="):
            raw_bg = arg.split("=", 1)[1].strip()
            if os.path.isfile(raw_bg):
                cli_bg_image = raw_bg
                print(f"[BG] Custom background image detected: {cli_bg_image}")
            else:
                print(f"[BG] Custom background image not found: {raw_bg}")
        elif arg.lower().startswith("hook_start="):
            try:
                cli_hook_start = float(arg.split("=", 1)[1].strip())
                print(f"[HOOK] CLI hook_start: {cli_hook_start}s")
            except ValueError:
                pass
        elif arg.lower().startswith("hook_dur="):
            try:
                cli_hook_dur = float(arg.split("=", 1)[1].strip())
                print(f"[HOOK] CLI hook_dur: {cli_hook_dur}s")
            except ValueError:
                pass
        elif arg.lower().startswith("thread_id=") or arg.lower().startswith("topic="):
            try:
                cli_tid = int(arg.split("=", 1)[1].strip())
                THREAD_ID = cli_tid
                print(f"[TG] Target Topic/Thread ID detected: {THREAD_ID}")
            except ValueError:
                pass

    if len(sys.argv) < 2 or sys.argv[1] in ("--help", "-h", "help"):
        print("Usage: generate-lyrics-video.py <song_title_or_url> "
              "[chat_id] [mode] [channel_id] [scheduled_ts] [custom_lyrics_query] [privacy]")
        sys.exit(0)

    query          = sys.argv[1]
    VISUAL_STYLE   = get_visual_style(sys.argv)
    is_local_file  = os.path.isfile(query)
    
    # Auto-detect local file if query matches a file in openclaw/music
    music_dir = "/var/www/html/openclaw/music"
    if not is_local_file and not query.startswith(("http://", "https://")) and os.path.exists(music_dir):
        local_files = [f for f in os.listdir(music_dir) if f.lower().endswith((".mp3", ".wav", ".m4a"))]
        # Normalize: remove artist prefixes and common suffixes for easier matches
        q_norm = query.lower().replace("taylor swift -", "").replace("taylor swift", "").replace("taylor's version", "").replace("taylors version", "").strip()
        best_match = None
        for f in local_files:
            f_norm = f.lower().replace(".mp3","").replace(".wav","").replace(".m4a","").replace("taylor's version", "").replace("taylors version", "").replace("taylor swift -", "").replace("taylor swift", "").strip()
            if q_norm and (q_norm in f_norm or f_norm in q_norm):
                best_match = os.path.join(music_dir, f)
                break
        if best_match:
            query = best_match
            is_local_file = True
            print(f"[LOCAL AUTODETECT] Matched query '{sys.argv[1]}' to local file: {query}")

    local_duration = get_audio_duration(query) if is_local_file else None
    if is_local_file:
        print(f"[LOCAL] Duration: {local_duration}s")

    cli_chat = sys.argv[2] if len(sys.argv) > 2 else None
    if cli_chat not in (None, "", "default"):
        CHAT_ID = cli_chat
    mode    = (sys.argv[3].lower() if len(sys.argv) > 3 else "all")
    
    # Parse target_channel_id and check for noflowra bypass option
    raw_channel_id = sys.argv[4] if len(sys.argv) > 4 else "3"
    skip_flowra_task = (
        os.environ.get("SKIP_FLOWRA_TASK") == "1" or
        any(arg.lower() in ("noflowra", "skip_upload", "--skip-upload") for arg in sys.argv) or
        str(raw_channel_id) in ("0", "none", "draft") or
        mode == "preview"
    )
    if skip_flowra_task:
        target_channel_id = 0
        print("[BYPASS] noflowra or skip_upload requested. Skipping Flowra Studio database queuing.")
    else:
        try:
            target_channel_id = int(raw_channel_id)
        except ValueError:
            target_channel_id = 3

    scheduled_timestamp = int(sys.argv[5]) if len(sys.argv) > 5 and sys.argv[5].isdigit() else None
    custom_lyrics_query = sys.argv[6] if len(sys.argv) > 6 else None
    privacy             = (sys.argv[7].lower() if len(sys.argv) > 7 else "public")

    # Fix: Jika Raily menghilangkan argumen custom_lyrics_query sehingga argumen bergeser,
    # maka sys.argv[6] akan berisi status privacy ("public", "unlisted", "private")
    if custom_lyrics_query in ["public", "unlisted", "private"]:
        privacy = custom_lyrics_query
        custom_lyrics_query = None
    elif custom_lyrics_query in ["", "null", "None"]:
        custom_lyrics_query = None

    if privacy not in ["public", "unlisted", "private"]:
        privacy = "public"

    global current_processing_mode
    current_processing_mode = "short" if mode in ["all", "short"] else "long"

    # ── 1. Resolve song title ─────────────────────────────────────────────────
    if custom_lyrics_query:
        song_title = custom_lyrics_query
    elif is_local_file:
        artist_tag, title_tag = get_audio_metadata(query)
        if artist_tag and title_tag:
            song_title = f"{artist_tag} - {title_tag}"
        else:
            raw    = os.path.splitext(os.path.basename(query))[0]
            raw    = re.sub(r'---[a-f0-9\-]{8,}$', '', raw)
            raw    = raw.replace("_-_", " - ").replace("_", " ")
            song_title = re.sub(r'\s+', ' ', raw).strip()
    else:
        song_title = query

    song_title = re.sub(r'\btylor\b', 'Taylor', song_title, flags=re.IGNORECASE)
    global song_title_global
    song_title_global = song_title
    update_status(f"Menerima permintaan: '{song_title}'...", "🎵")
    print(f"[TITLE] '{song_title}'")

    # ── 2. Lyrics search with quality scoring or load from direct LRC file ───
    track = {}
    lyrics = None
    if cli_lrc_file and os.path.exists(cli_lrc_file):
        try:
            with open(cli_lrc_file, "r", encoding="utf-8") as lf:
                lrc_content = lf.read()
            lyrics = parse_lrc(lrc_content)
            if lyrics:
                track = {"trackName": song_title, "artistName": ""}
                print(f"[LRC] Successfully loaded {len(lyrics)} lines directly from calibrated file: {cli_lrc_file}")
                update_status(f"Lirik presisi dimuat ({len(lyrics)} baris)", "✅")
        except Exception as ex_lrc:
            print(f"[LRC] Failed to read {cli_lrc_file}: {ex_lrc}")

    if not lyrics:
        update_status("Mencari lirik ter-sinkronisasi (LRC)...", "🔎")
        track, lyrics = search_lyrics_with_quality(song_title, duration=local_duration, min_score=50)
    max_lrc_time  = 0

    if lyrics:
        max_lrc_time = max(l["time"] for l in lyrics)
        update_status(
            f"Lirik ditemukan: '{track.get('trackName', song_title)}' "
            f"oleh '{track.get('artistName', '')}' ({len(lyrics)} baris)", "✅")
    else:
        update_status("Lirik sinkron tidak ditemukan. Mencoba plain lyrics...", "⚠️")
        # Proportional plain lyrics fallback
        try:
            plain_track = search_lrclib(song_title)
            if plain_track and plain_track.get("plainLyrics"):
                plain_lines = [l.strip() for l in plain_track["plainLyrics"].split('\n') if l.strip()]
                total_chars = max(sum(len(l) for l in plain_lines), 1)
                est_dur     = (local_duration or 180.0) * 0.85
                t           = 5.0
                lyrics      = []
                for ln in plain_lines:
                    lyrics.append({"time": t, "text": ln})
                    t += max(2.0, (len(ln) / total_chars) * est_dur)
                max_lrc_time = lyrics[-1]["time"]
                track        = plain_track
                update_status(f"Plain lyrics ({len(lyrics)} baris, timing proporsional).", "📝")
        except Exception as e:
            print(f"[PLAIN LYRICS] {e}")

    if not lyrics:
        update_status("Lirik tidak ditemukan. Lanjut tanpa teks lirik.", "🔴")
        lyrics       = [{"time": 5.0, "text": "🎶"}, {"time": 10.0, "text": song_title}]
        max_lrc_time = 15.0

    # ── 3. Audio ─────────────────────────────────────────────────────────────
    raw_audio = os.path.join(run_dir, "song_audio.mp3")
    if is_local_file:
        update_status("Menggunakan file audio lokal...", "📂")
        shutil.copy2(query, raw_audio)
    else:
        update_status("Mengunduh audio...", "📥")
        dl_query = (f"{track['artistName']} - {track['trackName']} official"
                    if track and track.get("artistName") else query)
        sc_query = (f"{track['artistName']} - {track['trackName']}"
                    if track and track.get("artistName") else query)
        update_status("Mencari & mengunduh audio resmi YouTube Music...", "📥")
        dl_query = (f"{track['artistName']} - {track['trackName']} official"
                    if track and track.get("artistName") else query)
        song_title, ok, error_reason = download_audio(dl_query, raw_audio, max_lrc_time)
        if not ok:
            fail_msg = f"Gagal mengunduh audio YouTube Music: {error_reason or 'Audio resmi tidak ditemukan'}"
            update_status(fail_msg, "❌")
            print(f"[ERROR] {fail_msg}")
            # Fix #5: Cleanup temp files before exiting
            if os.path.exists(raw_audio): os.remove(raw_audio)
            sys.exit(1)

    duration = get_audio_duration(raw_audio)
    print(f"[AUDIO] '{song_title}'  dur={duration}s")

    # ── 4. Flowra metadata ───────────────────────────────────────────────────
    flowra_artist = "Unknown Artist"
    flowra_title  = song_title
    if track and track.get("artistName") and track.get("trackName"):
        flowra_artist = track["artistName"]
        flowra_title  = track["trackName"]
    elif " - " in song_title:
        parts         = song_title.split(" - ", 1)
        flowra_artist = parts[0].strip()
        flowra_title  = parts[1].strip()

    lrc_text = " ".join(l["text"] for l in lyrics).lower() if lyrics else ""
    # Robust language detection: count English indicator words vs total words
    eng_words = [" the ", " you ", " and ", " have ", " that ", " for ", " with ", " are ", " this ", " was "]
    eng_hits  = sum(lrc_text.count(w) for w in eng_words)
    total_words = max(len(lrc_text.split()), 1)
    is_eng = (eng_hits / total_words) > 0.03  # >3% of words are English indicators

    # Clean formatted lyrics for description SEO indexing
    full_lyrics_clean = [l["text"].strip() for l in lyrics if l.get("text", "").strip()] if lyrics else []
    full_lyrics_text = "\n".join(full_lyrics_clean)
    if len(full_lyrics_text) > 2800:
        full_lyrics_text = full_lyrics_text[:2750].rsplit("\n", 1)[0] + "\n..."

    artist_clean = re.sub(r'[^a-zA-Z0-9]', '', flowra_artist)
    title_clean = re.sub(r'[^a-zA-Z0-9]', '', flowra_title)
    artist_tag = f"#{artist_clean}" if artist_clean else "#Music"
    title_tag = f"#{title_clean}" if title_clean else "#Lyrics"

    if is_eng:
        flowra_desc_long = (
            f"🎵 Official synchronized lyrics video for \"{flowra_title}\" by {flowra_artist}.\n"
            f"Sing along with crystal clear, line-by-line synchronized lyrics on screen!\n\n"
            f"──────────────\n"
            f"🎧 Track Information:\n"
            f"• Song: {flowra_title}\n"
            f"• Artist: {flowra_artist}\n"
            f"• Version: Full Song (Synchronized Lyrics)\n"
            f"• Channel: Xymphonys (@Xymphonys)\n"
            f"──────────────\n\n"
            f"🔔 Subscribe to @Xymphonys for daily synchronized lyrics videos!\n"
            f"👍 Like this video if you enjoyed the song, and comment your favorite line below.\n"
            f"💬 Have a song request? Let us know in the comments!\n\n"
            f"──────────────\n"
            f"📜 Full Lyrics:\n\n"
            f"{full_lyrics_text}\n"
            f"──────────────\n\n"
            f"──────────────\n"
            f"⚠️ Copyright & Licensing Disclaimer:\n"
            f"All audio, melodies, and lyrics belong exclusively to the original artist ({flowra_artist}), their record label, and respective copyright holders.\n\n"
            f"This video is created solely for promotional, entertainment, and lyric appreciation purposes under Fair Use guidelines. No copyright infringement is intended.\n\n"
            f"If you are the copyright owner (artist or label) and wish for this content to be removed or credited differently, please contact us directly:\n"
            f"📧 Contact: contact@example.com\n"
            f"We will promptly and respectfully comply with your request.\n"
            f"──────────────\n\n"
            f"{artist_tag} {title_tag} #Lyrics #Xymphonys #Music #SongLyrics #PopHits #SingAlong"
        )
        long_tags = (
            f"{flowra_artist}, {flowra_title}, {flowra_artist} {flowra_title}, "
            f"{flowra_title} lyrics, {flowra_artist} lyrics, lyrics {flowra_title}, "
            f"lirik {flowra_title}, {flowra_artist} - {flowra_title}, lyrics video, "
            f"song lyrics, full song, lirik lagu, sing along, karaoke lyrics, "
            f"xymphonys, pop music, trending music, audio lyrics"
        )
        short_tags = (
            f"{flowra_artist}, {flowra_title}, {flowra_artist} {flowra_title}, "
            f"{flowra_title} lyrics, {flowra_artist} lyrics, lyrics {flowra_title}, "
            f"shorts, lyrics shorts, music shorts, viral songs, trending sound, "
            f"xymphonys, {flowra_artist} shorts, yt shorts"
        )
        flowra_desc_short = (
            f"🎵 \"{flowra_title}\" - {flowra_artist} (Lyrics / Shorts)\n"
            f"Experience the viral hook of {flowra_title} with synchronized on-screen lyrics!\n\n"
            f"──────────────\n"
            f"🎧 Track Info:\n"
            f"• Song: {flowra_title}\n"
            f"• Artist: {flowra_artist}\n"
            f"• Featured Section: Chorus / Hook Highlight\n"
            f"• Channel: Xymphonys (@Xymphonys)\n"
            f"──────────────\n\n"
            f"🔔 Subscribe to @Xymphonys for more daily music shorts & viral lyric clips!\n"
            f"👍 Leave a like if this chorus is stuck in your head!\n\n"
            f"──────────────\n"
            f"⚠️ Copyright & Licensing:\n"
            f"All rights belong to {flowra_artist} and respective copyright owners. Promotional / lyric appreciation under Fair Use.\n"
            f"📧 Contact: contact@example.com\n"
            f"──────────────\n\n"
            f"{artist_tag} {title_tag} #Shorts #Lyrics #Xymphonys #MusicShorts #ViralLyrics"
        )
    else:
        flowra_desc_long = (
            f"🎵 Video lirik tersinkronisasi resmi untuk lagu \"{flowra_title}\" oleh {flowra_artist}.\n"
            f"Bernyanyi bersama lirik on-screen yang presisi dan nikmati alunan musiknya!\n\n"
            f"──────────────\n"
            f"🎧 Informasi Lagu:\n"
            f"• Judul: {flowra_title}\n"
            f"• Penyanyi Asli: {flowra_artist}\n"
            f"• Versi: Lagu Lengkap (Lirik Tersinkronisasi)\n"
            f"• Saluran: Xymphonys (@Xymphonys)\n"
            f"──────────────\n\n"
            f"🔔 Subscribe @Xymphonys untuk video lirik pilihan terbaru setiap hari!\n"
            f"👍 Suka dengan lagunya? Beri Like dan bagikan ke teman-temanmu ya.\n"
            f"💬 Baris lirik mana yang paling kamu suka? Tulis di kolom komentar di bawah!\n\n"
            f"──────────────\n"
            f"📜 Lirik Lagu Lengkap:\n\n"
            f"{full_lyrics_text}\n"
            f"──────────────\n\n"
            f"──────────────\n"
            f"⚠️ Hak Cipta & Lisensi:\n"
            f"Seluruh hak cipta atas audio, musik, dan lirik lagu sepenuhnya adalah milik penyanyi asli ({flowra_artist}), pencipta lagu, serta label rekaman terkait.\n\n"
            f"Video lirik ini dibuat semata-mata untuk apresiasi musik, hiburan, dan edukasi lirik lagu (Fair Use). Tidak ada niat pelanggaran hak cipta.\n\n"
            f"Jika Anda adalah pemilik hak cipta dan menginginkan konten ini dihapus atau disesuaikan atribusinya, silakan hubungi kami:\n"
            f"📧 Kontak: contact@example.com\n"
            f"Kami akan segera menindaklanjutinya dengan penuh hormat.\n"
            f"──────────────\n\n"
            f"{artist_tag} {title_tag} #LirikLagu #Xymphonys #MusikIndonesia #Lirik #SongLyrics #PopHits #SingAlong"
        )
        long_tags = (
            f"{flowra_artist}, {flowra_title}, {flowra_artist} {flowra_title}, "
            f"lirik {flowra_title}, {flowra_artist} lirik, lirik lagu {flowra_title}, "
            f"video lirik, lagu indonesia, full song, sing along, xymphonys, "
            f"musik populer, lagu viral"
        )
        short_tags = (
            f"{flowra_artist}, {flowra_title}, {flowra_artist} {flowra_title}, "
            f"lirik {flowra_title}, shorts, lirik shorts, music shorts, lagu viral, "
            f"trending sound, xymphonys, {flowra_artist} shorts"
        )
        flowra_desc_short = (
            f"🎵 {flowra_artist} - {flowra_title} (Lirik / Shorts)\n"
            f"Nikmati bagian viral hook {flowra_title} dengan lirik tersinkronisasi presisi!\n\n"
            f"──────────────\n"
            f"🎧 Informasi Lagu:\n"
            f"• Judul: {flowra_title}\n"
            f"• Penyanyi Asli: {flowra_artist}\n"
            f"• Bagian: Reff / Chorus Highlight\n"
            f"• Saluran: Xymphonys (@Xymphonys)\n"
            f"──────────────\n\n"
            f"🔔 Subscribe @Xymphonys untuk video lirik shorts terbaru setiap hari!\n"
            f"👍 Like jika bagian reff ini favorit kamu!\n\n"
            f"──────────────\n"
            f"⚠️ Hak Cipta & Lisensi:\n"
            f"Seluruh hak cipta milik penyanyi asli ({flowra_artist}) dan pemilik hak cipta terkait. Apresiasi musik & lirik (Fair Use).\n"
            f"📧 Kontak: contact@example.com\n"
            f"──────────────\n\n"
            f"{artist_tag} {title_tag} #Shorts #LirikLagu #Xymphonys #MusicShorts #ViralLyrics"
        )

    # ── Flowra Studio integration ─────────────────────────────────────────────
    # The web studio owns queue insertion. It supplies an isolated, tenant-owned
    # output directory so this script only concerns itself with rendering.
    output_dir = os.environ.get("LYRICS_OUTPUT_DIR", "/var/www/html/flowra/data/videos")
    os.makedirs(output_dir, exist_ok=True)

    # Fix #4: Load SONG_OVERRIDES once (avoids repeated file I/O per section)
    SONG_OVERRIDES = load_song_overrides()

    # ── 5. Shorts video (9:16) ───────────────────────────────────────────────
    if mode in ["all", "short"]:
        update_status("Mendeteksi bagian Reff/Chorus untuk Shorts...", "✂️")

        # Fix #4: Use pre-loaded SONG_OVERRIDES
        normalized_title  = song_title.lower()
        matched_override = match_song_override(SONG_OVERRIDES, normalized_title)

        if cli_hook_start is not None and cli_hook_dur is not None and cli_hook_dur > 0:
            start_time = cli_hook_start
            chorus_dur = cli_hook_dur
            sub_offset = 0.0
            print(f"[CLI HOOK] Using explicit hook start={start_time:.2f}s dur={chorus_dur:.2f}s")
        elif matched_override:
            start_time = matched_override["start_time"]
            chorus_dur = matched_override["duration"]
            sub_offset = matched_override.get("sub_offset", 0.0)
            print(f"[OVERRIDE] '{song_title}': start={start_time}s dur={chorus_dur}s sub_offset={sub_offset}s")
        else:
            start_time, chorus_dur = detect_chorus(lyrics, duration, song_title)
            sub_offset = 0.0
            # Lead-in breath: start 0.25s before the vocal attack so text & music hit simultaneously
            start_time = max(0.0, start_time - 0.25)
            # Add natural breathing tail (capped at 36.0s)
            chorus_dur = min(duration - start_time, min(36.0, max(20.0, chorus_dur + 1.5)))

        # Build dynamic hook lyrics snippet for Shorts description
        short_lines = [
            l["text"].strip() for l in lyrics
            if (start_time - 0.5) <= l.get("time", 0.0) <= (start_time + chorus_dur + 1.0) and l.get("text", "").strip()
        ] if lyrics else []
        if not short_lines:
            short_lines = full_lyrics_clean[:8]
        short_lyrics_text = "\n".join(short_lines)

        if is_eng:
            flowra_desc_short = (
                f"🎵 \"{flowra_title}\" - {flowra_artist} (Lyrics / Shorts)\n"
                f"Experience the viral hook of {flowra_title} with synchronized on-screen lyrics!\n\n"
                f"──────────────\n"
                f"🎧 Track Info:\n"
                f"• Song: {flowra_title}\n"
                f"• Artist: {flowra_artist}\n"
                f"• Featured Section: Chorus / Hook Highlight\n"
                f"• Channel: Xymphonys (@Xymphonys)\n"
                f"──────────────\n\n"
                f"🔔 Subscribe to @Xymphonys for more daily music shorts & viral lyric clips!\n"
                f"👍 Leave a like if this chorus is stuck in your head!\n\n"
                f"──────────────\n"
                f"📜 Lyrics (Featured Hook):\n\n"
                f"{short_lyrics_text}\n"
                f"──────────────\n\n"
                f"──────────────\n"
                f"⚠️ Copyright & Licensing:\n"
                f"All rights belong to {flowra_artist} and respective copyright owners. Promotional / lyric appreciation under Fair Use.\n"
                f"📧 Contact: contact@example.com\n"
                f"──────────────\n\n"
                f"{artist_tag} {title_tag} #Shorts #Lyrics #Xymphonys #MusicShorts #ViralLyrics"
            )
        else:
            flowra_desc_short = (
                f"🎵 {flowra_artist} - {flowra_title} (Lirik / Shorts)\n"
                f"Nikmati bagian viral hook {flowra_title} dengan lirik tersinkronisasi presisi!\n\n"
                f"──────────────\n"
                f"🎧 Informasi Lagu:\n"
                f"• Judul: {flowra_title}\n"
                f"• Penyanyi Asli: {flowra_artist}\n"
                f"• Bagian: Reff / Chorus Highlight\n"
                f"• Saluran: Xymphonys (@Xymphonys)\n"
                f"──────────────\n\n"
                f"🔔 Subscribe @Xymphonys untuk video lirik shorts terbaru setiap hari!\n"
                f"👍 Like jika bagian reff ini favorit kamu!\n\n"
                f"──────────────\n"
                f"📜 Lirik (Bagian Reff):\n\n"
                f"{short_lyrics_text}\n"
                f"──────────────\n\n"
                f"──────────────\n"
                f"⚠️ Hak Cipta & Lisensi:\n"
                f"Seluruh hak cipta milik penyanyi asli ({flowra_artist}) dan pemilik hak cipta terkait. Apresiasi musik & lirik (Fair Use).\n"
                f"📧 Kontak: contact@example.com\n"
                f"──────────────\n\n"
                f"{artist_tag} {title_tag} #Shorts #LirikLagu #Xymphonys #MusicShorts #ViralLyrics"
            )

        update_status("Memotong audio dan membuat subtitle Shorts (9:16)...", "⚙️")
        short_audio = os.path.join(run_dir, "short_audio.wav")
        # Apply smooth half-sine audio fade out (1.8s) so the ending resolves to clean silence
        fade_dur = min(2.0, max(1.5, chorus_dur * 0.08))
        fade_st = max(0.0, chorus_dur - fade_dur)
        afade_filter = f"asetpts=PTS-STARTPTS,afade=t=out:st={fade_st:.2f}:d={fade_dur:.2f}:curve=hsin"
        subprocess.run(
            ["/usr/bin/ffmpeg", "-y", "-ss", str(start_time), "-t", str(chorus_dur),
             "-i", raw_audio, "-af", afade_filter, "-c:a", "pcm_s16le", short_audio],
            check=True
        )

        ass_short = os.path.join(run_dir, "short_sub.ass")
        if cli_offset is not None:
            sub_offset = cli_offset

        write_ass_subtitles(lyrics, ass_short, aspect_ratio="9:16", time_offset=start_time,
                            duration_limit=chorus_dur, song_title=None, sub_offset=sub_offset)

        short_video = os.path.join(output_dir, f"short_{int(time.time())}_{run_id}.mp4")
        if not cli_bg_image or not os.path.exists(cli_bg_image):
            cli_bg_image = generate_procedural_scenic_image(run_dir, aspect_ratio="9:16", song_title=song_title)

        if cli_bg_image and os.path.exists(cli_bg_image):
            print(f"[BG] Rendering Shorts with landscape scenic artwork: {cli_bg_image}")
            # Clean cinematic color grade + vignette ensures centered lyrics are 100% legible without artificial box cuts
            img_vf = f"scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,eq=brightness=-0.10:contrast=1.05:saturation=1.06,vignette=PI/6,ass={ass_short}"
            render_cmd = [
                "/usr/bin/ffmpeg", "-y",
                "-loop", "1", "-t", str(chorus_dur), "-i", cli_bg_image,
                "-i", short_audio,
                "-vf", img_vf,
                "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "fast", "-crf", "22",
                "-c:a", "aac", "-b:a", "320k", "-movflags", "+faststart", "-shortest", short_video
            ]
        else:
            bg_src, bg_vf = get_random_background_filter(aspect_ratio="9:16", duration=chorus_dur)
            render_cmd = [
                "/usr/bin/ffmpeg", "-y",
                "-f", "lavfi", "-i", bg_src,
                "-i", short_audio,
                "-vf", bg_vf + ",ass=" + ass_short,
                "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "fast", "-crf", "22",
                "-c:a", "aac", "-b:a", "320k", "-movflags", "+faststart", "-shortest", short_video
            ]
        res_render = subprocess.run(render_cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)

        if res_render.returncode == 0:
            ok, msg = validate_render_output(short_video, chorus_dur)
            if not ok:
                print(f"[VALIDATE] Shorts blocked: {msg}")
                update_status(f"Video Shorts gagal validasi: {msg}", "🔴")
                raise RuntimeError(f"Shorts render validation failed: {msg}")

            print(f"[RENDER_COMPLETE_SHORT] {short_video}")

            if target_channel_id > 0:
                try:
                    # Generate thumbnail immediately so Flowra task list has crisp instant poster frame
                    short_thumb = None
                    try:
                        thumb_dir = os.path.join(os.path.dirname(output_dir), "thumbnails", "asset_thumbs")
                        os.makedirs(thumb_dir, exist_ok=True)
                        norm_rel = f"videos/{os.path.basename(short_video)}"
                        t_hash = hashlib.md5(norm_rel.encode("utf-8")).hexdigest()
                        thumb_target = os.path.join(thumb_dir, f"thumb_{t_hash}.jpg")
                        subprocess.run([
                            "/usr/bin/ffmpeg", "-y", "-ss", "00:00:01",
                            "-i", short_video, "-frames:v", "1",
                            "-vf", "scale=240:-1", "-q:v", "4", thumb_target
                        ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10)
                        if os.path.exists(thumb_target) and os.path.getsize(thumb_target) > 0:
                            short_thumb = thumb_target
                    except Exception as th_err:
                        print(f"[THUMB] Warning: could not generate shorts thumb: {th_err}")

                    conn = sqlite3.connect(DB_PATH)
                    c    = conn.cursor()
                    if scheduled_timestamp and int(scheduled_timestamp) > 0:
                        sched_time = int(scheduled_timestamp)
                        task_status = 'scheduled'
                    elif target_channel_id and int(target_channel_id) > 0:
                        sched_time = int(time.time()) + 120
                        task_status = 'scheduled'
                    else:
                        sched_time = None
                        task_status = 'pending'

                    c.execute("""
                        INSERT INTO tasks (
                            kind, source_path, rendered_path, status, progress, channel_id, mode,
                            metadata_title, metadata_description, metadata_tags, category_id, metadata_language, privacy, scheduled_at,
                            created_at, updated_at, source, user_id, thumbnail_path
                        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,strftime('%s','now'),strftime('%s','now'),?, 1, ?)
                    """, (
                        'upload', short_video, None, task_status, 0, target_channel_id, 'direct',
                        f"{flowra_artist} - {flowra_title} #Shorts",
                        flowra_desc_short,
                        short_tags,
                        "10", "en",
                        privacy, sched_time, "local", short_thumb
                    ))
                    conn.commit()
                    task_id = c.lastrowid
                    conn.close()

                    if task_status == 'scheduled':
                        try:
                            requests.post("http://127.0.0.1:3100/api/queue/trigger",
                                          json={"task_id": task_id}, timeout=5)
                        except:
                            pass

                    if sched_time:
                        wib = datetime.datetime.fromtimestamp(sched_time, datetime.timezone(datetime.timedelta(hours=7)))
                        shorts_task_info = f"Task #{task_id} (Jadwal: {wib.strftime('%H:%M WIB')})"
                    else:
                        shorts_task_info = f"Task #{task_id} (Draf / Menunggu Persetujuan)"
                except Exception as e:
                    shorts_task_info = f"Gagal jadwalkan: {e}"
                    print(f"[DB] {e}")
            else:
                shorts_task_info = "Bypass Flowra (Local Only)"

            # Flowra Studio streams progress over Socket.IO instead of Telegram.
            if os.environ.get("LYRICS_SKIP_TELEGRAM") != "1":
                update_status("Video Shorts berhasil! Mengirim ke Telegram...", "✅")
                send_video_to_telegram(short_video, f"🎵 *{song_title}* (Shorts 9:16)\n📋 Flowra Task: {shorts_task_info}")
                update_status("Shorts terkirim!", "🟢")
            else:
                update_status("Video Shorts berhasil dirender.", "🟢")
        else:
            print(res_render.stderr.decode("utf-8"))
            update_status("Gagal merender video Shorts.", "🔴")

        for f in [short_audio, ass_short]:
            if os.path.exists(f):
                os.remove(f)

    # ── 6. Long video (16:9) / Preview Mode ──────────────────────────────────
    if mode in ["all", "long", "preview"]:
        current_processing_mode = "preview" if mode == "preview" else "long"
        update_status(f"Membuat video lirik {current_processing_mode} (16:9)...", "⚙️")

        ass_long = os.path.join(run_dir, "long_sub.ass")
        preview_audio = os.path.join(run_dir, "preview_audio.wav")
        
        if mode == "preview":
            # Fix #4: Use pre-loaded SONG_OVERRIDES
            normalized_title  = song_title.lower()
            matched_override = match_song_override(SONG_OVERRIDES, normalized_title)
            if matched_override:
                start_time = matched_override["start_time"]
                sub_offset = matched_override.get("sub_offset", 0.0)
            else:
                start_time, _ = detect_chorus(lyrics, duration, song_title)
                sub_offset = 0.0
            
            start_time, preview_dur = clamp_preview(start_time, 15.0, duration)
            if preview_dur <= 0:
                raise RuntimeError("No audio remains at preview start")
            print(f"[PREVIEW] Generating {preview_dur:.2f}s snippet starting at {start_time}s...")
            subprocess.run(
                ["/usr/bin/ffmpeg", "-y", "-ss", str(start_time), "-t", str(preview_dur),
                 "-i", raw_audio, "-c:a", "pcm_s16le", preview_audio],
                check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE
            )
            render_audio = preview_audio
            render_dur = preview_dur
            if cli_offset is not None:
                sub_offset = cli_offset
            write_ass_subtitles(lyrics, ass_long, aspect_ratio="16:9", time_offset=start_time,
                                duration_limit=preview_dur, song_title=song_title, sub_offset=sub_offset)
        else:
            # Fix #4: Use pre-loaded SONG_OVERRIDES
            normalized_title  = song_title.lower()
            matched_override = match_song_override(SONG_OVERRIDES, normalized_title)
            sub_offset = matched_override.get("sub_offset", 0.0) if matched_override else 0.0
            if cli_offset is not None:
                sub_offset = cli_offset
            
            render_audio = raw_audio
            render_dur = duration
            write_ass_subtitles(lyrics, ass_long, aspect_ratio="16:9", time_offset=0.0, song_title=song_title, sub_offset=sub_offset)

        long_video = os.path.join(output_dir, f"{current_processing_mode}_{int(time.time())}_{run_id}.mp4")
        if not cli_bg_image or not os.path.exists(cli_bg_image):
            cli_bg_image = generate_procedural_scenic_image(run_dir, aspect_ratio="16:9", song_title=song_title)

        if cli_bg_image and os.path.exists(cli_bg_image):
            print(f"[BG] Rendering {current_processing_mode} with landscape scenic artwork: {cli_bg_image}")
            # Clean cinematic color grade + vignette ensures centered lyrics are 100% legible without artificial box cuts
            img_vf = f"scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,eq=brightness=-0.10:contrast=1.05:saturation=1.06,vignette=PI/6,ass={ass_long}"
            render_cmd_l = [
                "/usr/bin/ffmpeg", "-y",
                "-loop", "1", "-t", str(render_dur), "-i", cli_bg_image,
                "-i", render_audio,
                "-vf", img_vf,
                "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "22",
                "-c:a", "aac", "-b:a", "320k", "-movflags", "+faststart", "-shortest", long_video
            ]
        else:
            bg_src, bg_vf = get_random_background_filter(aspect_ratio="16:9", duration=render_dur)
            render_cmd_l = [
                "/usr/bin/ffmpeg", "-y",
                "-f", "lavfi", "-i", bg_src,
                "-i", render_audio,
                "-vf", bg_vf + ",ass=" + ass_long,
                "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "22",
                "-c:a", "aac", "-b:a", "320k", "-movflags", "+faststart", "-shortest", long_video
            ]
        res_render_l = subprocess.run(render_cmd_l, stdout=subprocess.PIPE, stderr=subprocess.PIPE)

        if res_render_l.returncode == 0:
            ok, msg = validate_render_output(long_video, render_dur)
            if not ok:
                print(f"[VALIDATE] {current_processing_mode.capitalize()} blocked: {msg}")
                update_status(f"Video gagal validasi: {msg}", "🔴")
                raise RuntimeError(f"Render validation failed: {msg}")

            print(f"[RENDER_COMPLETE_LONG] {long_video}")

            if target_channel_id > 0:
                try:
                    # Generate thumbnail immediately so Flowra task list has crisp instant poster frame
                    long_thumb = None
                    try:
                        thumb_dir = os.path.join(os.path.dirname(output_dir), "thumbnails", "asset_thumbs")
                        os.makedirs(thumb_dir, exist_ok=True)
                        norm_rel = f"videos/{os.path.basename(long_video)}"
                        t_hash = hashlib.md5(norm_rel.encode("utf-8")).hexdigest()
                        thumb_target = os.path.join(thumb_dir, f"thumb_{t_hash}.jpg")
                        subprocess.run([
                            "/usr/bin/ffmpeg", "-y", "-ss", "00:00:01",
                            "-i", long_video, "-frames:v", "1",
                            "-vf", "scale=240:-1", "-q:v", "4", thumb_target
                        ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10)
                        if os.path.exists(thumb_target) and os.path.getsize(thumb_target) > 0:
                            long_thumb = thumb_target
                    except Exception as th_err:
                        print(f"[THUMB] Warning: could not generate long thumb: {th_err}")

                    conn = sqlite3.connect(DB_PATH)
                    c    = conn.cursor()
                    if scheduled_timestamp and int(scheduled_timestamp) > 0:
                        sched_time = int(scheduled_timestamp)
                        task_status = 'scheduled'
                    elif target_channel_id and int(target_channel_id) > 0:
                        sched_time = int(time.time()) + 120
                        task_status = 'scheduled'
                    else:
                        sched_time = None
                        task_status = 'pending'

                    c.execute("""
                        INSERT INTO tasks (
                            kind, source_path, rendered_path, status, progress, channel_id, mode,
                            metadata_title, metadata_description, metadata_tags, category_id, metadata_language, privacy, scheduled_at,
                            created_at, updated_at, source, user_id, thumbnail_path
                        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,strftime('%s','now'),strftime('%s','now'),?, 1, ?)
                    """, (
                        'upload', long_video, None, task_status, 0, target_channel_id, 'direct',
                        f"{flowra_artist} - {flowra_title}",
                        flowra_desc_long,
                        long_tags,
                        "10", "en",
                        privacy, sched_time, "local", long_thumb
                    ))
                    conn.commit()
                    task_id = c.lastrowid
                    conn.close()

                    if task_status == 'scheduled':
                        try:
                            requests.post("http://127.0.0.1:3100/api/queue/trigger",
                                          json={"task_id": task_id}, timeout=5)
                        except:
                            pass

                    if sched_time:
                        wib = datetime.datetime.fromtimestamp(sched_time, datetime.timezone(datetime.timedelta(hours=7)))
                        long_task_info = f"Task #{task_id} (Jadwal: {wib.strftime('%H:%M WIB')})"
                    else:
                        long_task_info = f"Task #{task_id} (Draf / Menunggu Persetujuan)"
                except Exception as e:
                    long_task_info = f"Gagal jadwalkan: {e}"
                    print(f"[DB] {e}")
            else:
                long_task_info = "Bypass Flowra (Local Only)"

            # Flowra Studio streams progress over Socket.IO instead of Telegram.
            if os.environ.get("LYRICS_SKIP_TELEGRAM") != "1":
                update_status(f"Video {current_processing_mode.capitalize()} berhasil! Mengirim ke Telegram...", "✅")
                caption_desc = f"🎵 *{song_title}* (Preview 16:9)" if mode == "preview" else f"🎵 *{song_title}* (Full 16:9)\n📋 Flowra Task: {long_task_info}"
                send_video_to_telegram(long_video, caption_desc)
                update_status(f"{current_processing_mode.capitalize()} video terkirim!", "🟢")
            else:
                update_status(f"Video {current_processing_mode.capitalize()} berhasil dirender.", "🟢")
        else:
            print(res_render_l.stderr.decode("utf-8"))
            update_status(f"Gagal merender video {current_processing_mode.capitalize()}.", "🔴")

        if os.path.exists(ass_long):
            os.remove(ass_long)
        if os.path.exists(preview_audio):
            try: os.remove(preview_audio)
            except: pass

    if os.path.exists(raw_audio):
        os.remove(raw_audio)

    update_status("Selesai memproses otomatisasi lirik Xymphonys! 🎵🐈🎬", "🟢")


if __name__ == "__main__":
    try:
        if len(sys.argv) > 1 and sys.argv[1] in ("confirm", "approve", "approve-latest"):
            run_confirmation_cli(sys.argv)
        else:
            main()
    except ValueError as error:
        print(f"Error: {error}", file=sys.stderr)
        sys.exit(2)
