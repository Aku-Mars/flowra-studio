#!/usr/bin/env python3
import sys
import os
import re
from PIL import Image, ImageDraw, ImageFont

def render_banner(text, output_path, max_width=900):
    text = (text or "").strip()
    if not text:
        sys.exit(1)

    font_sans_path = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
    if not os.path.exists(font_sans_path):
        font_sans_path = os.path.join(os.path.dirname(__file__), "..", "..", "data", "fonts", "DejaVuSans-Bold.ttf")
    if not os.path.exists(font_sans_path):
        font_sans_path = "arial.ttf"

    emoji_font_path = "/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf"

    # Emoji regex pattern
    emoji_pattern = re.compile(
        r'([\U00010000-\U0010ffff\u2600-\u27bf\u2300-\u23ff\u2b50\u2b55\u3030\u303d\ufe0f\u200d]+)'
    )

    # Word wrapping helper (max ~28 chars per line)
    words = text.split()
    lines = []
    cur_line = []
    cur_len = 0
    for w in words:
        w_len = len(w)
        if cur_len + w_len + (1 if cur_line else 0) <= 28:
            cur_line.append(w)
            cur_len += w_len + (1 if len(cur_line) > 1 else 0)
        else:
            if cur_line:
                lines.append(" ".join(cur_line))
            cur_line = [w]
            cur_len = w_len
    if cur_line:
        lines.append(" ".join(cur_line))

    if not lines:
        lines = [text]

    # Adjust font size based on lines
    if len(lines) == 1:
        font_size = 46 if len(lines[0]) <= 24 else 38
    elif len(lines) == 2:
        font_size = 38
    else:
        font_size = 32

    font_sans = ImageFont.truetype(font_sans_path, font_size)
    font_emoji = None
    if os.path.exists(emoji_font_path):
        try:
            font_emoji = ImageFont.truetype(emoji_font_path, 109)
        except Exception:
            font_emoji = None

    emoji_display_size = int(font_size * 1.15)
    line_spacing = int(font_size * 0.35)

    # Parse each line into tokens
    parsed_lines = []
    line_dimensions = []
    max_line_w = 0
    total_text_h = 0

    for line_str in lines:
        tokens = []
        last_idx = 0
        for match in emoji_pattern.finditer(line_str):
            start, end = match.span()
            if start > last_idx:
                tokens.append(('text', line_str[last_idx:start]))
            tokens.append(('emoji', match.group()))
            last_idx = end
        if last_idx < len(line_str):
            tokens.append(('text', line_str[last_idx:]))

        line_w = 0
        line_h = font_size
        line_tokens = []
        for kind, val in tokens:
            if kind == 'text':
                bbox = font_sans.getbbox(val)
                w = bbox[2] - bbox[0]
                h = bbox[3] - bbox[1]
                line_tokens.append((kind, val, w, h))
                line_w += w
                line_h = max(line_h, h)
            else:
                w = int(emoji_display_size * len(val.replace('\ufe0f', '').replace('\u200d', '')) * 0.95)
                w = max(w, emoji_display_size)
                h = emoji_display_size
                line_tokens.append((kind, val, w, h))
                line_w += w
                line_h = max(line_h, h)

        parsed_lines.append(line_tokens)
        line_dimensions.append((line_w, line_h))
        max_line_w = max(max_line_w, line_w)
        total_text_h += line_h

    total_text_h += line_spacing * (len(lines) - 1)

    pad_x = 32
    pad_y = 20
    canvas_w = min(max_width, max_line_w + pad_x * 2)
    canvas_h = total_text_h + pad_y * 2

    img = Image.new('RGBA', (canvas_w, canvas_h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    cur_y = pad_y

    lanczos = getattr(Image, 'Resampling', Image).LANCZOS if hasattr(getattr(Image, 'Resampling', Image), 'LANCZOS') else Image.LANCZOS

    for i, line_tokens in enumerate(parsed_lines):
        line_w, line_h = line_dimensions[i]
        cur_x = (canvas_w - line_w) // 2
        line_center_y = cur_y + line_h // 2

        # 1. Shadow pass
        shadow_offset = 3
        temp_x = cur_x
        for kind, val, w, h in line_tokens:
            if kind == 'text':
                draw.text((temp_x + shadow_offset, line_center_y + shadow_offset), val, font=font_sans, fill=(0, 0, 0, 180), anchor='lm')
            temp_x += w

        # 2. Main pass
        temp_x = cur_x
        for kind, val, w, h in line_tokens:
            if kind == 'text':
                draw.text((temp_x, line_center_y), val, font=font_sans, fill=(255, 255, 255, 255), stroke_width=2, stroke_fill=(0, 0, 0, 220), anchor='lm')
                temp_x += w
            else:
                if font_emoji:
                    temp_emoji = Image.new('RGBA', (130, 130), (0, 0, 0, 0))
                    temp_draw = ImageDraw.Draw(temp_emoji)
                    temp_draw.text((65, 65), val, font=font_emoji, embedded_color=True, anchor='mm')
                    resized = temp_emoji.resize((emoji_display_size, emoji_display_size), lanczos)
                    emoji_y = line_center_y - emoji_display_size // 2
                    img.paste(resized, (temp_x, emoji_y), resized)
                temp_x += w

        cur_y += line_h + line_spacing

    bbox = img.getbbox()
    if bbox:
        cropped = img.crop((max(0, bbox[0]-8), max(0, bbox[1]-8), min(canvas_w, bbox[2]+8), min(canvas_h, bbox[3]+8)))
        cropped.save(output_path, 'PNG')
    else:
        img.save(output_path, 'PNG')
    print(f"SUCCESS: {output_path}")

if __name__ == '__main__':
    if len(sys.argv) < 3:
        print("Usage: render-text-banner.py <text> <output_path>")
        sys.exit(1)
    render_banner(sys.argv[1], sys.argv[2])
