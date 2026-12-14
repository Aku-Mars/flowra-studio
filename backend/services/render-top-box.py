#!/usr/bin/env python3
"""
render-top-box.py — Flowra Adaptive Top White Box Hook Generator
Renders a solid white banner with bold black text that matches the exact width
of the centered cinema video frame (never stretching edge-to-edge).
Supports 1-line preferred hook with auto-scaling to max 2 lines with safe padding.
"""

import sys
import os
import re
from PIL import Image, ImageDraw, ImageFont

def get_bold_font_path():
    candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        os.path.join(os.path.dirname(__file__), "..", "..", "data", "fonts", "DejaVuSans-Bold.ttf"),
        os.path.join(os.path.dirname(__file__), "..", "data", "fonts", "DejaVuSans-Bold.ttf"),
        "C:\\Windows\\Fonts\\arialbd.ttf",
        "C:\\Windows\\Fonts\\Arial.ttf",
        "DejaVuSans-Bold.ttf",
        "arialbd.ttf"
    ]
    for p in candidates:
        if os.path.exists(p):
            return p
    return None

def clean_hook_text(text: str) -> str:
    if not text:
        return ""
    # Strip YouTube hashtags (#MLBB, #AkuMars, #Shorts)
    clean = re.sub(r'#\S+', '', text).strip()
    # Strip emojis and excessive symbols
    clean = re.sub(r'[^\w\s\?!,\.\-\'\"]+', '', clean).strip()
    # Normalize spaces
    clean = re.sub(r'\s+', ' ', clean).strip()
    return clean.upper()

def render_top_box(text: str, output_path: str, box_w: int = 978, box_h: int = 140):
    clean = clean_hook_text(text)
    if not clean:
        print("ERROR: Empty hook text", file=sys.stderr)
        sys.exit(1)

    font_path = get_bold_font_path()
    
    # Create canvas
    img = Image.new("RGBA", (box_w, box_h), (255, 255, 255, 255))
    draw = ImageDraw.Draw(img)

    # Safe text bounding box: 28px horizontal padding, 14px vertical padding
    max_text_w = box_w - 56
    max_text_h = box_h - 28

    lines = []
    selected_font = None
    line_dims = []

    # 1. Try 1 line with punchy bold font (Sizes 46 -> 38)
    for sz in [46, 44, 42, 40, 38]:
        try:
            f = ImageFont.truetype(font_path, sz) if font_path else ImageFont.load_default()
        except Exception:
            f = ImageFont.load_default()
        bbox = draw.textbbox((0, 0), clean, font=f)
        tw = bbox[2] - bbox[0]
        th = bbox[3] - bbox[1]
        if tw <= max_text_w and th <= max_text_h:
            lines = [clean]
            selected_font = f
            line_dims = [(tw, th)]
            break

    # 2. If text is too long for 1 line, wrap into MAX 2 LINES (never 3)
    if not lines:
        words = clean.split()
        if len(words) >= 2:
            # Find the most balanced split point
            best_split = len(words) // 2
            min_diff = 999
            for i in range(1, len(words)):
                diff = abs(len(" ".join(words[:i])) - len(" ".join(words[i:])))
                if diff < min_diff:
                    min_diff = diff
                    best_split = i
            
            l1 = " ".join(words[:best_split])
            l2 = " ".join(words[best_split:])
        else:
            l1 = clean
            l2 = ""

        # Auto-scale font size for 2 lines (Sizes 36 -> 24)
        for sz in range(36, 22, -2):
            try:
                f = ImageFont.truetype(font_path, sz) if font_path else ImageFont.load_default()
            except Exception:
                f = ImageFont.load_default()
            b1 = draw.textbbox((0, 0), l1, font=f)
            b2 = draw.textbbox((0, 0), l2, font=f) if l2 else (0, 0, 0, 0)
            w1 = b1[2] - b1[0]
            w2 = b2[2] - b2[0]
            h1 = b1[3] - b1[1]
            h2 = b2[3] - b2[1] if l2 else 0
            
            line_spacing = 8
            total_h = h1 + (h2 + line_spacing if l2 else 0)
            
            if max(w1, w2) <= max_text_w and total_h <= max_text_h:
                selected_font = f
                lines = [l1, l2] if l2 else [l1]
                line_dims = [(w1, h1), (w2, h2)] if l2 else [(w1, h1)]
                break

    # Fallback if extremely long text
    if not lines:
        f = ImageFont.truetype(font_path, 22) if font_path else ImageFont.load_default()
        selected_font = f
        lines = [clean[:30], clean[30:60]]
        b1 = draw.textbbox((0, 0), lines[0], font=f)
        b2 = draw.textbbox((0, 0), lines[1], font=f)
        line_dims = [(b1[2]-b1[0], b1[3]-b1[1]), (b2[2]-b2[0], b2[3]-b2[1])]

    # Center lines vertically & horizontally
    line_spacing = 8 if len(lines) > 1 else 0
    total_h = sum(d[1] for d in line_dims) + line_spacing * (len(lines) - 1)
    cur_y = (box_h - total_h) // 2 - 2

    for i, line in enumerate(lines):
        lw, lh = line_dims[i]
        lx = (box_w - lw) // 2
        draw.text((lx, cur_y), line, fill=(0, 0, 0, 255), font=selected_font)
        cur_y += lh + line_spacing

    os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
    img.save(output_path, "PNG")
    print(f"SUCCESS: {output_path} (lines={len(lines)}, width={box_w}, height={box_h})")

if __name__ == "__main__":
    if len(sys.argv) < 3:
        print("Usage: render-top-box.py <text> <output_path> [box_w] [box_h]")
        sys.exit(1)
    
    text_arg = sys.argv[1]
    out_arg = sys.argv[2]
    w_arg = int(sys.argv[3]) if len(sys.argv) > 3 else 978
    h_arg = int(sys.argv[4]) if len(sys.argv) > 4 else 140
    
    render_top_box(text_arg, out_arg, w_arg, h_arg)
