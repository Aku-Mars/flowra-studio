#!/usr/bin/env python3
"""
scenic_generator.py — Next-Gen Offline Procedural Scenic Artwork Engine
=======================================================================
Renders cinema-grade, high-resolution, mood-aware landscapes and cityscapes
using NumPy vectorized fBm noise, atmospheric aerial perspective, volumetric
clouds/aurora, pine/mountain silhouettes, water reflections, bokeh & film grain.

100% offline, zero AI image API quota used, zero external network dependency.
Shared by Flowra Backend (background-generator.js), Flowra Lyrics Renderer
(generate-lyrics-video.py), and Xymphonys Agent (auto_lyrics_agent.py).
"""

import argparse
import hashlib
import json
import math
import os
import random
import re
import sys
import tempfile
import uuid
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter


# ---------------------------------------------------------------------------
# Color & Noise Utilities
# ---------------------------------------------------------------------------

def _hex_to_rgb01(hex_str: str) -> np.ndarray:
    s = hex_str.lstrip("#")
    return np.array([int(s[i:i + 2], 16) / 255.0 for i in (0, 2, 4)], dtype=np.float32)


def _vertical_gradient(height: int, width: int, stops: list[tuple[float, str]]) -> np.ndarray:
    """Renders a smooth float32 vertical multi-stop gradient (H, W, 3) with zero banding."""
    y = np.linspace(0.0, 1.0, height, dtype=np.float32)
    r = np.zeros(height, dtype=np.float32)
    g = np.zeros(height, dtype=np.float32)
    b = np.zeros(height, dtype=np.float32)
    pos = np.array([p for p, _ in stops], dtype=np.float32)
    cols = np.array([_hex_to_rgb01(c) for _, c in stops], dtype=np.float32)
    r = np.interp(y, pos, cols[:, 0])
    g = np.interp(y, pos, cols[:, 1])
    b = np.interp(y, pos, cols[:, 2])
    grad = np.stack([r, g, b], axis=-1)[:, None, :]
    return np.broadcast_to(grad, (height, width, 3)).copy()


def _fbm2d(height: int, width: int, seed: int, base_cells: int = 4, octaves: int = 5,
           persistence: float = 0.52, aspect_scale_x: float = 1.0) -> np.ndarray:
    """Fast vectorized 2D fractional Brownian motion noise in [0, 1]."""
    rng = np.random.default_rng(seed & 0xFFFFFFFF)
    acc = np.zeros((height, width), dtype=np.float32)
    amp = 1.0
    total_amp = 0.0
    aspect = width / max(1, height)

    for oct_idx in range(octaves):
        freq = 2 ** oct_idx
        gh = max(2, int(base_cells * freq))
        gw = max(2, int(base_cells * freq * aspect * aspect_scale_x))
        coarse = rng.random((gh, gw), dtype=np.float32)
        coarse_img = Image.fromarray((coarse * 255.0).astype(np.uint8))
        up = coarse_img.resize((width, height), resample=Image.Resampling.BICUBIC)
        acc += (np.asarray(up, dtype=np.float32) / 255.0) * amp
        total_amp += amp
        amp *= persistence

    acc /= max(1e-6, total_amp)
    lo, hi = float(acc.min()), float(acc.max())
    if hi - lo > 1e-5:
        acc = (acc - lo) / (hi - lo)
    return acc


def _ridge_profile(width: int, base_y: float, amplitude: float, seed: int,
                   roughness: float = 0.50, octaves: int = 5, jagged: bool = True) -> np.ndarray:
    """Generates natural terrain heightmap across x in [0, width)."""
    rng = np.random.default_rng(seed & 0xFFFFFFFF)
    x = np.linspace(0.0, 1.0, width, dtype=np.float32)
    y_off = np.zeros(width, dtype=np.float32)
    amp = 1.0
    total = 0.0
    for oct_idx in range(octaves):
        freq = 1.35 * (1.85 ** oct_idx)
        phase = rng.uniform(0.0, 2.0 * math.pi)
        wave = np.sin(x * freq * math.pi + phase)
        wave += 0.45 * np.cos(x * freq * 1.37 * math.pi + phase * 1.3)
        if jagged and oct_idx < 3:
            # Inverted abs on primary octaves creates majestic alpine peaks without sawtooth noise
            val = 1.0 - np.abs(wave / 1.45)
            val = val * val
        else:
            val = wave * 0.5 + 0.5
        y_off += (val - 0.5) * amp
        total += amp
        amp *= roughness
    y_off /= max(1e-6, total)
    return base_y - y_off * amplitude


def _screen_blend(base: np.ndarray, overlay: np.ndarray, alpha: float = 1.0) -> np.ndarray:
    ov = np.clip(overlay * alpha, 0.0, 1.0)
    return 1.0 - (1.0 - base) * (1.0 - ov)


def _alpha_composite_rgba(canvas_rgb: np.ndarray, rgba_img: Image.Image) -> np.ndarray:
    arr = np.asarray(rgba_img, dtype=np.float32) / 255.0
    a = arr[:, :, 3:4]
    rgb = arr[:, :, :3]
    return canvas_rgb * (1.0 - a) + rgb * a


def _add_radial_glow(canvas: np.ndarray, cx: float, cy: float, radius: float,
                     color_hex: str, intensity: float = 0.75, power: float = 2.0,
                     screen: bool = True) -> np.ndarray:
    h, w, _ = canvas.shape
    yy, xx = np.ogrid[:h, :w]
    dist = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2).astype(np.float32)
    falloff = np.clip(1.0 - dist / max(1.0, radius), 0.0, 1.0) ** power
    col = _hex_to_rgb01(color_hex)[None, None, :]
    glow = falloff[:, :, None] * col * intensity
    if screen:
        return _screen_blend(canvas, glow, 1.0)
    return np.clip(canvas + glow, 0.0, 1.0)


# ---------------------------------------------------------------------------
# Atmospheric Elements (Stars, Milky Way, Aurora, Clouds, Moon, Rays)
# ---------------------------------------------------------------------------

def _draw_stars(canvas: np.ndarray, horizon_y: int, seed: int, count: int = 160,
                max_fade_ratio: float = 0.88) -> np.ndarray:
    h, w, _ = canvas.shape
    rng = random.Random(seed)
    layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    tints = [(255, 255, 255), (215, 232, 255), (255, 240, 218), (195, 220, 255)]
    max_y = int(horizon_y * max_fade_ratio)

    for i in range(count):
        x = rng.randint(2, w - 3)
        # Skew density gently toward zenith
        u = rng.random() ** 1.35
        y = int(u * max(10, max_y))
        horizon_fade = max(0.05, 1.0 - (y / max(1, max_y)) ** 1.6)
        alpha = int(rng.randint(85, 245) * horizon_fade)
        col = tints[i % len(tints)]
        r = rng.uniform(0.7, 2.1) if rng.random() < 0.88 else rng.uniform(2.2, 3.2)
        draw.ellipse([x - r, y - r, x + r, y + r], fill=(*col, alpha))
        if r > 2.2:
            # Subtle 4-point diffraction cross on brightest stars
            arm = r * 2.8
            draw.line([(x - arm, y), (x + arm, y)], fill=(*col, alpha // 2), width=1)
            draw.line([(x, y - arm), (x, y + arm)], fill=(*col, alpha // 2), width=1)

    return _alpha_composite_rgba(canvas, layer)


def _draw_milky_way(canvas: np.ndarray, horizon_y: int, seed: int, tint_core: str = "#bae6fd",
                    tint_dust: str = "#8b5cf6", intensity: float = 0.42) -> np.ndarray:
    h, w, _ = canvas.shape
    yy, xx = np.mgrid[:h, :w].astype(np.float32)
    xn = xx / max(1, w)
    yn = yy / max(1, h)
    # Diagonal band from upper-right to horizon-left
    band_center = 0.55 - 0.55 * (xn - 0.15)
    dist = np.abs(yn - band_center) / 0.22
    band_mask = np.exp(-(dist ** 2))
    band_mask *= np.clip(1.0 - yy / max(1.0, float(horizon_y) * 1.05), 0.0, 1.0)

    noise_a = _fbm2d(h, w, seed + 17, base_cells=3, octaves=5)
    noise_b = _fbm2d(h, w, seed + 53, base_cells=6, octaves=4)
    cloud = np.clip((noise_a * 0.7 + noise_b * 0.3 - 0.25) * 1.65, 0.0, 1.0) * band_mask
    core_col = _hex_to_rgb01(tint_core)[None, None, :]
    dust_col = _hex_to_rgb01(tint_dust)[None, None, :]
    nebula = cloud[:, :, None] * (core_col * noise_a[:, :, None] + dust_col * (1.0 - noise_a[:, :, None]))
    return _screen_blend(canvas, nebula, intensity)


def _draw_aurora(canvas: np.ndarray, horizon_y: int, seed: int,
                 c1: str = "#10b981", c2: str = "#22d3ee", c3: str = "#a855f7") -> np.ndarray:
    h, w, _ = canvas.shape
    yy, xx = np.mgrid[:h, :w].astype(np.float32)
    xn = xx / max(1, w)
    yn = yy / max(1, horizon_y)

    n1 = _fbm2d(h, w, seed + 101, base_cells=3, octaves=4, aspect_scale_x=0.45)
    n2 = _fbm2d(h, w, seed + 202, base_cells=5, octaves=4, aspect_scale_x=0.35)

    # Ribbon trajectories
    ribbon1_y = 0.30 + 0.14 * np.sin(xn * 5.2 + seed % 7) + (n1 - 0.5) * 0.28
    ribbon2_y = 0.44 + 0.12 * np.cos(xn * 4.1 + seed % 5) + (n2 - 0.5) * 0.24

    curtain1 = np.exp(-np.maximum(0.0, ribbon1_y - yn) * 5.2) * np.exp(-np.maximum(0.0, yn - ribbon1_y) * 28.0)
    curtain2 = np.exp(-np.maximum(0.0, ribbon2_y - yn) * 6.0) * np.exp(-np.maximum(0.0, yn - ribbon2_y) * 32.0)

    # Vertical ray striations
    x_rays = _fbm2d(1, w, seed + 303, base_cells=22, octaves=3)
    rays = 0.45 + 0.85 * np.broadcast_to(x_rays, (h, w))

    horizon_fade = np.clip((horizon_y - yy) / max(1.0, horizon_y * 0.28), 0.0, 1.0)
    top_fade = np.clip(yy / max(1.0, h * 0.10), 0.0, 1.0)
    mask1 = curtain1 * rays * horizon_fade * top_fade
    mask2 = curtain2 * rays * horizon_fade * top_fade

    col_em = _hex_to_rgb01(c1)[None, None, :]
    col_cy = _hex_to_rgb01(c2)[None, None, :]
    col_vi = _hex_to_rgb01(c3)[None, None, :]

    aurora = (
        mask1[:, :, None] * (col_em * 0.72 + col_cy * 0.45) +
        mask2[:, :, None] * (col_vi * 0.65 + col_cy * 0.35)
    )
    return _screen_blend(canvas, aurora, 0.85)


def _draw_volumetric_clouds(canvas: np.ndarray, horizon_y: int, seed: int,
                            lit_hex: str = "#fde68a", shadow_hex: str = "#312e81",
                            coverage: float = 0.48, opacity: float = 0.72) -> np.ndarray:
    h, w, _ = canvas.shape
    noise_macro = _fbm2d(h, w, seed + 77, base_cells=3, octaves=5, persistence=0.56, aspect_scale_x=1.4)
    noise_detail = _fbm2d(h, w, seed + 177, base_cells=7, octaves=4, persistence=0.52, aspect_scale_x=1.2)
    noise_base = noise_macro * 0.72 + noise_detail * 0.28
    noise_shift = np.roll(noise_base, shift=-max(6, h // 90), axis=0)

    yy = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None]
    y_px = yy * h
    # Keep billowing clouds centered in mid-sky (0.12*horizon -> 0.85*horizon)
    top_fade = np.clip((y_px - horizon_y * 0.06) / max(1.0, horizon_y * 0.22), 0.0, 1.0)
    horizon_soft = np.clip((horizon_y * 0.98 - y_px) / max(1.0, horizon_y * 0.26), 0.0, 1.0)
    raw = np.clip((noise_base - (1.0 - coverage * 0.92)) / max(0.06, coverage * 0.72), 0.0, 1.0)
    mask = (raw ** 1.05) * top_fade * horizon_soft

    # Directional rim lighting on sunlit top edges + warm horizon bounce
    edge_light = np.clip((noise_base - noise_shift) * 7.5 + 0.45, 0.0, 1.0)
    h_warmth = np.clip(y_px / max(1.0, float(horizon_y)), 0.0, 1.0) ** 1.2
    light_factor = np.clip(edge_light * 0.68 + h_warmth * 0.48, 0.0, 1.0)

    lit_col = _hex_to_rgb01(lit_hex)[None, None, :]
    sh_col = _hex_to_rgb01(shadow_hex)[None, None, :]
    cloud_rgb = sh_col * (1.0 - light_factor[:, :, None]) + lit_col * light_factor[:, :, None]

    a = np.clip(mask * opacity, 0.0, 0.92)[:, :, None]
    return np.clip(canvas * (1.0 - a) + cloud_rgb * a, 0.0, 1.0)


def _draw_textured_moon(canvas: np.ndarray, cx: float, cy: float, radius: float, seed: int,
                        glow_hex: str = "#bfdbfe", crescent: bool = False) -> np.ndarray:
    h, w, _ = canvas.shape
    canvas = _add_radial_glow(canvas, cx, cy, radius * 6.5, glow_hex, intensity=0.52, power=2.3)

    # Moon disc + subtle maria texture
    yy, xx = np.mgrid[:h, :w].astype(np.float32)
    dx = xx - cx
    dy = yy - cy
    dist = np.sqrt(dx * dx + dy * dy)
    disc_mask = np.clip((radius - dist) * 0.9, 0.0, 1.0)

    # Fast local lunar shading noise
    tex = _fbm2d(h, w, seed + 444, base_cells=8, octaves=4)
    crater_shade = 0.84 + 0.16 * tex
    # Soft spherical limb darkening
    r_norm = np.clip(dist / max(1.0, radius), 0.0, 1.0)
    limb = np.sqrt(np.clip(1.0 - 0.35 * (r_norm ** 2), 0.0, 1.0))

    if crescent:
        cut_dist = np.sqrt((xx - (cx + radius * 0.42)) ** 2 + (yy - (cy - radius * 0.25)) ** 2)
        crescent_cut = np.clip((cut_dist - radius * 0.86) * 0.55, 0.0, 1.0)
        disc_mask *= crescent_cut

    moon_col = _hex_to_rgb01("#f8fafc")[None, None, :] * crater_shade[:, :, None] * limb[:, :, None]
    a = disc_mask[:, :, None]
    return np.clip(canvas * (1.0 - a) + moon_col * a, 0.0, 1.0)


def _draw_crepuscular_rays(canvas: np.ndarray, sun_x: float, sun_y: float, horizon_y: int,
                           seed: int, tint_hex: str = "#fef08a", intensity: float = 0.24) -> np.ndarray:
    h, w, _ = canvas.shape
    rng = random.Random(seed + 88)
    ray_img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(ray_img)
    col = tuple(int(c * 255) for c in _hex_to_rgb01(tint_hex))
    for _ in range(9):
        angle = rng.uniform(-math.pi * 0.88, -math.pi * 0.12)
        spread = rng.uniform(0.03, 0.09)
        dist = max(w, h) * 1.35
        x1 = sun_x + math.cos(angle - spread) * dist
        y1 = sun_y + math.sin(angle - spread) * dist
        x2 = sun_x + math.cos(angle + spread) * dist
        y2 = sun_y + math.sin(angle + spread) * dist
        alpha = rng.randint(14, 34)
        draw.polygon([(sun_x, sun_y), (x1, y1), (x2, y2)], fill=(*col, alpha))

    blurred = ray_img.filter(ImageFilter.GaussianBlur(radius=max(12, w // 45)))
    arr = np.asarray(blurred, dtype=np.float32) / 255.0
    yy = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None]
    fade = np.clip((horizon_y - yy * h) / max(1.0, float(horizon_y) * 0.35), 0.0, 1.0)
    glow = arr[:, :, :3] * arr[:, :, 3:4] * fade[:, :, None]
    return _screen_blend(canvas, glow, intensity * 3.0)


def _draw_shooting_stars(canvas: np.ndarray, horizon_y: int, seed: int, count: int = 1) -> np.ndarray:
    h, w, _ = canvas.shape
    rng = random.Random(seed + 911)
    layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    for idx in range(count):
        sx = rng.uniform(w * (0.58 if idx % 2 == 0 else 0.18), w * (0.86 if idx % 2 == 0 else 0.42))
        sy = rng.uniform(h * 0.08, horizon_y * 0.36)
        length = rng.uniform(w * 0.12, w * 0.22)
        ang = rng.uniform(2.42, 2.72) if idx % 2 == 0 else rng.uniform(2.25, 2.55)
        ex = sx + math.cos(ang) * length
        ey = sy - math.sin(ang) * length * 0.48 + length * 0.30
        steps = 26
        for k in range(steps):
            t0 = k / steps
            t1 = (k + 1) / steps
            x0, y0 = sx + (ex - sx) * t0, sy + (ey - sy) * t0
            x1, y1 = sx + (ex - sx) * t1, sy + (ey - sy) * t1
            al = int(235 * (1.0 - t0) ** 1.8)
            wd = max(1, int((1.0 - t0) * 3.0))
            draw.line([(x0, y0), (x1, y1)], fill=(255, 250, 235, al), width=wd)
        draw.ellipse([sx - 2.5, sy - 2.5, sx + 2.5, sy + 2.5], fill=(255, 255, 255, 255))
    blurred = layer.filter(ImageFilter.GaussianBlur(radius=0.8))
    return _screen_blend(canvas, np.asarray(blurred, dtype=np.float32)[:, :, :3] / 255.0, 0.92)


# ---------------------------------------------------------------------------
# Terrain, Forest, Cityscape & Mirror Lake Reflections
# ---------------------------------------------------------------------------

def _draw_mountain_ridges(canvas: np.ndarray, horizon_y: int, seed: int,
                          ridge_colors: list[str], haze_hex: str,
                          has_pines_fg: bool = True, jagged: bool = True,
                          snow_rim: bool = False) -> tuple[np.ndarray, np.ndarray]:
    """Draws 4 layered ridges with aerial perspective haze & optional foreground pine forest."""
    h, w, _ = canvas.shape
    haze_col = _hex_to_rgb01(haze_hex)[None, None, :]
    n_layers = len(ridge_colors)
    fg_profile = None

    for idx, col_hex in enumerate(ridge_colors):
        depth_t = idx / max(1, n_layers - 1)  # 0=farthest, 1=closest
        base_y = horizon_y - (1.0 - depth_t) * h * 0.05 + depth_t * h * 0.075
        amp = h * (0.19 - depth_t * 0.05)
        prof = _ridge_profile(w, base_y, amp, seed + idx * 71, jagged=jagged)
        if idx == n_layers - 1:
            fg_profile = prof

        yy = np.arange(h, dtype=np.float32)[:, None]
        mask = np.clip(yy - prof[None, :] + 0.5, 0.0, 1.0)

        col = _hex_to_rgb01(col_hex)[None, None, :]
        # Farther ridges absorb more horizon haze
        haze_amt = (1.0 - depth_t) * 0.52
        shaded_col = col * (1.0 - haze_amt) + haze_col * haze_amt

        if snow_rim and idx < n_layers - 1:
            rim_band = np.exp(-np.maximum(0.0, yy - prof[None, :]) / max(3.0, h * 0.012)) * mask
            shaded_col = np.clip(shaded_col + rim_band[:, :, None] * _hex_to_rgb01("#e2e8f0")[None, None, :] * 0.25, 0.0, 1.0)

        # Valley mist at the base of distant ridges
        if idx < n_layers - 1:
            mist = np.exp(-np.maximum(0.0, (base_y + amp * 0.22 - yy)) / max(12.0, h * 0.05))
            a = mask[:, :, None]
            canvas = canvas * (1.0 - a) + shaded_col * a
            canvas = np.clip(canvas * (1.0 - mist[:, :, None] * 0.20) + haze_col * (mist[:, :, None] * 0.20), 0.0, 1.0)
        else:
            a = mask[:, :, None]
            canvas = canvas * (1.0 - a) + shaded_col * a

    if has_pines_fg and fg_profile is not None:
        rng = random.Random(seed + 515)
        pine_img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        draw = ImageDraw.Draw(pine_img)
        fg_rgb = tuple(int(c * 255) for c in _hex_to_rgb01(ridge_colors[-1]))
        x = 0
        step_min = max(6, w // 155)
        step_max = max(12, w // 85)
        while x < w:
            ty = float(fg_profile[min(w - 1, max(0, int(x)))])
            tree_h = rng.uniform(h * 0.025, h * 0.068)
            tree_w = tree_h * rng.uniform(0.28, 0.42)
            # Layered conifer silhouette
            tiers = 3
            for t_i in range(tiers):
                frac_top = t_i * 0.24
                frac_bot = frac_top + 0.52
                w_tier = tree_w * (0.45 + 0.55 * (t_i / (tiers - 1)))
                y_top = ty - tree_h * (1.0 - frac_top)
                y_bot = ty - tree_h * (1.0 - frac_bot) + 4
                draw.polygon([(x, y_top), (x - w_tier, y_bot), (x + w_tier, y_bot)], fill=(*fg_rgb, 255))
            draw.rectangle([x - 1.5, ty - tree_h * 0.3, x + 1.5, ty + 6], fill=(*fg_rgb, 255))
            x += rng.randint(step_min, step_max)
        canvas = _alpha_composite_rgba(canvas, pine_img)

    return canvas, fg_profile


def _apply_mirror_lake(canvas: np.ndarray, water_y: int, seed: int, tint_hex: str = "#020617",
                       glow_x: float = None, glow_hex: str = "#fde047") -> np.ndarray:
    """Replaces pixels below water_y with a rippled, Fresnel-darkened water reflection."""
    h, w, _ = canvas.shape
    if water_y >= h - 10:
        return canvas

    water_h = h - water_y
    sky_src_h = min(water_y, water_h)
    src = canvas[water_y - sky_src_h:water_y, :, :]
    if sky_src_h < water_h:
        pil_src = Image.fromarray((np.clip(src, 0, 1) * 255).astype(np.uint8))
        pil_src = pil_src.resize((w, water_h), resample=Image.Resampling.BILINEAR)
        refl = np.asarray(pil_src, dtype=np.float32) / 255.0
    else:
        refl = src[-water_h:, :, :].copy()
    refl = refl[::-1, :, :]  # vertical flip

    # Sinusoidal + fBm water ripple horizontal displacement
    yy = np.arange(water_h, dtype=np.float32)[:, None]
    depth_norm = yy / max(1.0, float(water_h))
    xx = np.arange(w, dtype=np.float32)[None, :]
    ripple_amp = (1.5 + 9.0 * depth_norm) * (w / 1024.0)
    disp = np.sin(yy * (0.28 - 0.14 * depth_norm) + xx * 0.015 + seed % 13) * ripple_amp
    disp += np.cos(yy * 0.65 - xx * 0.031) * (ripple_amp * 0.45)

    xi = np.clip(np.round(xx + disp).astype(np.int32), 0, w - 1)
    yi = np.arange(water_h, dtype=np.int32)[:, None]
    warped = refl[yi, xi]

    # Soft horizontal blur to simulate liquid surface dispersion
    blur_img = Image.fromarray((np.clip(warped, 0, 1) * 255).astype(np.uint8)).filter(
        ImageFilter.GaussianBlur(radius=1.2)
    )
    warped = np.asarray(blur_img, dtype=np.float32) / 255.0

    # Fresnel darkening + deep water tint
    tint = _hex_to_rgb01(tint_hex)[None, None, :]
    darken = 0.56 - 0.24 * depth_norm[:, :, None]
    water = warped * darken + tint * (1.0 - darken) * 0.65

    # Horizontal organic specular shimmer broken by fBm wave facets
    if glow_x is not None:
        w_noise = _fbm2d(water_h, w, seed + 616, base_cells=10, octaves=4, aspect_scale_x=0.35)
        x_spread = np.exp(-((xx - glow_x) / (w * (0.042 + 0.075 * depth_norm))) ** 2)
        wave_crest = np.clip((w_noise - 0.44) * 3.1, 0.0, 1.0) ** 1.8
        micro_glint = np.clip(np.sin(yy * (0.45 + w_noise * 1.4) + xx * 0.03 + seed) * 0.5 + 0.5, 0.0, 1.0)
        shimmer = x_spread * wave_crest * (0.45 + 0.55 * micro_glint) * (1.0 - depth_norm * 0.45)
        g_col = _hex_to_rgb01(glow_hex)[None, None, :]
        water = _screen_blend(water, shimmer[:, :, None] * g_col, 0.78)

    # Crisp shoreline mist highlight
    shore_glow = np.exp(-yy / max(4.0, water_h * 0.06))[:, :, None]
    water = np.clip(water + shore_glow * _hex_to_rgb01("#cbd5e1")[None, None, :] * 0.14, 0.0, 1.0)

    out = canvas.copy()
    out[water_y:, :, :] = water
    return out


def _draw_city_skyline(canvas: np.ndarray, horizon_y: int, seed: int,
                       back_hex: str = "#111827", front_hex: str = "#05070e",
                       win_colors: list[tuple[int, int, int]] = None,
                       haze_hex: str = "#701a75") -> np.ndarray:
    """Draws multi-depth lit metropolis skyline keeping horizon crisp."""
    h, w, _ = canvas.shape
    rng = random.Random(seed + 707)
    if win_colors is None:
        win_colors = [(254, 240, 138), (251, 146, 60), (56, 189, 248)]

    for depth, col_hex in enumerate([back_hex, front_hex]):
        layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        draw = ImageDraw.Draw(layer)
        b_col = tuple(int(c * 255) for c in _hex_to_rgb01(col_hex))
        x = 0
        min_bw = max(18, w // 42) if depth == 0 else max(24, w // 30)
        max_bw = max(36, w // 22) if depth == 0 else max(50, w // 15)
        max_bh = int(h * (0.20 if depth == 0 else 0.14))
        min_bh = int(h * (0.04 if depth == 0 else 0.025))

        while x < w:
            bw = rng.randint(min_bw, max_bw)
            bh = rng.randint(min_bh, max_bh)
            top_y = horizon_y - bh
            draw.rectangle([x, top_y, x + bw - 2, horizon_y + int(h * 0.06)], fill=(*b_col, 255))

            # Optional antenna spire + red aviation beacon
            if rng.random() < 0.28:
                ax = x + bw // 2
                ah = rng.randint(8, 28)
                draw.line([(ax, top_y), (ax, top_y - ah)], fill=(*b_col, 255), width=max(1, w // 700))
                if depth == 1 and rng.random() < 0.6:
                    draw.ellipse([ax - 2, top_y - ah - 2, ax + 2, top_y - ah + 2], fill=(244, 63, 94, 230))

            # Lit micro-windows
            win_pad = max(4, bw // 7)
            wx = x + win_pad
            step_x = max(5, w // 175)
            step_y = max(7, h // 130)
            wy = top_y + max(6, step_y)
            wc = rng.choice(win_colors)
            while wy < horizon_y - 6:
                cx = wx
                while cx < x + bw - win_pad - 2:
                    if rng.random() < (0.34 if depth == 1 else 0.22):
                        wa = rng.randint(135, 245) if depth == 1 else rng.randint(70, 150)
                        draw.rectangle([cx, wy, cx + max(2, step_x // 2), wy + max(3, step_y // 2)], fill=(*wc, wa))
                    cx += step_x
                wy += step_y

            x += bw + rng.randint(0, max(3, w // 140))

        # Ground base
        draw.rectangle([0, horizon_y, w, h], fill=(*b_col, 255))
        canvas = _alpha_composite_rgba(canvas, layer)
        if depth == 0:
            # Horizon haze separating back skyline from foreground buildings
            yy = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None]
            mist = np.exp(-((yy * h - horizon_y * 0.94) / max(15.0, h * 0.06)) ** 2) * 0.28
            canvas = _screen_blend(canvas, mist[:, :, None] * _hex_to_rgb01(haze_hex)[None, None, :], 1.0)

    return canvas


def _draw_synthwave_grid(canvas: np.ndarray, horizon_y: int, seed: int,
                         grid_hex: str = "#06b6d4", accent_hex: str = "#d946ef") -> np.ndarray:
    h, w, _ = canvas.shape
    floor_h = h - horizon_y
    if floor_h <= 10:
        return canvas

    # Dark neon mirror floor
    floor_grad = _vertical_gradient(floor_h, w, [
        (0.0, "#1e0738"),
        (0.25, "#0b031a"),
        (1.0, "#030108"),
    ])
    out = canvas.copy()
    out[horizon_y:, :, :] = floor_grad

    grid_img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(grid_img)
    c_grid = tuple(int(c * 255) for c in _hex_to_rgb01(grid_hex))
    c_acc = tuple(int(c * 255) for c in _hex_to_rgb01(accent_hex))

    vp_x = w * 0.5
    # Vanishing rays
    for i in range(-12, 13):
        bx = vp_x + i * (w * 0.135)
        draw.line([(vp_x, horizon_y), (bx, h)], fill=(*c_acc, 195), width=max(1, w // 640))

    # Exponential perspective horizontal rungs
    for k in range(1, 18):
        t = (k / 17.0) ** 2.35
        ry = horizon_y + t * floor_h
        al = int(120 + 130 * t)
        draw.line([(0, ry), (w, ry)], fill=(*c_grid, al), width=max(1, int(1 + t * 1.8)))

    # Glowing horizon neon seam
    draw.line([(0, horizon_y), (w, horizon_y)], fill=(255, 255, 255, 240), width=max(2, w // 420))

    bloom = grid_img.filter(ImageFilter.GaussianBlur(radius=max(3, w // 240)))
    out = _screen_blend(out, np.asarray(bloom, dtype=np.float32)[:, :, :3] / 255.0, 0.78)
    out = _alpha_composite_rgba(out, grid_img)
    return out


# ---------------------------------------------------------------------------
# Optical Effects: Rain, Bokeh Orbs, Silhouette Framing, Vignette, Film Grain
# ---------------------------------------------------------------------------

def _draw_bokeh_orbs(canvas: np.ndarray, seed: int, colors: list[str], count: int = 24,
                     intensity: float = 0.45, y_range: tuple[float, float] = (0.12, 0.92)) -> np.ndarray:
    h, w, _ = canvas.shape
    rng = random.Random(seed + 313)
    layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    for _ in range(count):
        cx = rng.uniform(w * 0.04, w * 0.96)
        cy = rng.uniform(h * y_range[0], h * y_range[1])
        r = rng.uniform(w * 0.005, w * 0.022)
        col = tuple(int(c * 255) for c in _hex_to_rgb01(rng.choice(colors)))
        al = rng.randint(55, 165)
        draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(*col, al))
    blurred = layer.filter(ImageFilter.GaussianBlur(radius=max(2, w // 220)))
    return _screen_blend(canvas, np.asarray(blurred, dtype=np.float32)[:, :, :3] / 255.0, intensity)


def _draw_rain(canvas: np.ndarray, seed: int, count: int = 180) -> np.ndarray:
    h, w, _ = canvas.shape
    rng = random.Random(seed + 808)
    layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    for _ in range(count):
        x = rng.uniform(-w * 0.1, w * 1.1)
        y = rng.uniform(0, h)
        length = rng.uniform(h * 0.025, h * 0.075)
        dx = -length * 0.14
        al = rng.randint(25, 85)
        draw.line([(x, y), (x + dx, y + length)], fill=(210, 228, 255, al), width=1)
    return _alpha_composite_rgba(canvas, layer)


def _apply_cinematic_finish(canvas: np.ndarray, seed: int, vignette_strength: float = 0.38,
                            grain_strength: float = 0.011, center_darken: float = 0.06) -> np.ndarray:
    """Adds subtle vignette, gentle center lyric contrast anchor, and dithered film grain."""
    h, w, _ = canvas.shape
    yy, xx = np.mgrid[:h, :w].astype(np.float32)
    xn = (xx / max(1, w - 1) - 0.5) * 2.0
    yn = (yy / max(1, h - 1) - 0.5) * 2.0
    r2 = xn * xn + yn * yn
    vignette = 1.0 - vignette_strength * np.clip((r2 - 0.35) / 1.45, 0.0, 1.0)
    out = canvas * vignette[:, :, None]

    # Subtle gentle dim around central lyrics band so white text always pops cleanly
    if center_darken > 0:
        c_band = np.exp(-(yn / 0.42) ** 2) * np.exp(-(xn / 0.85) ** 2)
        out = out * (1.0 - center_darken * c_band[:, :, None])

    # Crisp micro-grain eliminates flat JPEG gradient banding
    if grain_strength > 0:
        rng = np.random.default_rng(seed + 999)
        grain = rng.normal(0.0, grain_strength, size=(h, w, 1)).astype(np.float32)
        out = out + grain

    return np.clip(out, 0.0, 1.0)


# ---------------------------------------------------------------------------
# Song Sentiment & Style Resolver
# ---------------------------------------------------------------------------

def detect_song_mood(text: str) -> dict:
    t = str(text or "").lower()
    melancholic_kws = [
        "duka", "luka", "hancur", "perih", "pedih", "tangis", "menangis", "air mata",
        "patah", "retak", "sedih", "terluka", "kecewa", "sesal", "sendiri", "sepi",
        "sunyi", "hilang", "pergi", "mati", "kelam", "gelap", "hampa", "rapuh",
        "sad", "tear", "tears", "cry", "hurt", "pain", "grief", "sorrow", "mourn",
        "heartbreak", "broken", "bleed", "wound", "alone", "lonely", "miss",
        "goodbye", "farewell", "loss", "lost", "empty", "darkness", "drown", "regret",
        "lose control", "control", "rain", "storm", "grave", "ghost", "midnight"
    ]
    synth_kws = ["synth", "neon", "cyber", "retro", "disco", "dance", "electric", "blinding", "starboy", "racing", "arcade"]
    lofi_kws = ["lofi", "chill", "relax", "study", "coffee", "cozy", "sleep", "late night", "pillow", "acoustic", "cafe"]
    celestial_kws = ["star", "sky", "moon", "galaxy", "aurora", "light", "angels", "heaven", "horizon", "bintang", "langit"]

    mel = sum(1 for k in melancholic_kws if k in t)
    syn = sum(1 for k in synth_kws if k in t)
    lof = sum(1 for k in lofi_kws if k in t)
    cel = sum(1 for k in celestial_kws if k in t)
    return {"is_melancholic": mel > 0, "is_synth": syn > 0, "is_lofi": lof > 0, "is_celestial": cel > 0}


def _render_scene(width: int, height: int, style: str, mood: dict, seed: int, variant: int) -> tuple[np.ndarray, str]:
    is_short = height > width
    horizon_y = int(height * (0.70 if is_short else 0.66))

    # Choose concrete visual scene archetype
    if style == "synthwave":
        scene_id = "synth_grid" if (variant % 2 == 1) else "synth_city"
    elif style == "lofi":
        scene_id = "lofi_skyline" if (variant % 2 == 0) else "lofi_sunset_bay"
    elif style == "anime":
        scene_id = "anime_twilight_clouds" if not mood["is_melancholic"] else "anime_sakura_moon"
    elif style == "realistic":
        if mood["is_melancholic"]:
            scene_id = "misty_rain_forest" if (variant % 2 == 0) else "stormy_moon_coast"
        else:
            scene_id = "aurora_alpine_lake" if (variant % 2 == 1) else "golden_alpine_lake"
    elif style == "cinematic":
        if mood["is_melancholic"]:
            scene_id = "misty_rain_forest" if (variant % 2 == 0) else "stormy_moon_coast"
        else:
            scene_id = "milkyway_alpine_peak" if (variant % 2 == 0) else "aurora_alpine_lake"
    else:
        # 'auto' or 'procedural': hash-pick among top-tier scenes matching mood
        if mood["is_synth"]:
            pool = ["synth_city", "synth_grid"]
        elif mood["is_lofi"]:
            pool = ["lofi_skyline", "lofi_sunset_bay"]
        elif mood["is_melancholic"]:
            pool = ["misty_rain_forest", "aurora_alpine_lake", "stormy_moon_coast", "anime_sakura_moon"]
        else:
            pool = ["aurora_alpine_lake", "anime_twilight_clouds", "milkyway_alpine_peak", "golden_alpine_lake", "lofi_sunset_bay"]
        scene_id = pool[(seed + variant) % len(pool)]

    # ── Render Selected Scene Archetype ─────────────────────────────────────
    if scene_id == "aurora_alpine_lake":
        label = "Aurora Alpine Reflection"
        canvas = _vertical_gradient(height, width, [
            (0.0, "#02040d"), (0.30, "#061024"), (0.62, "#0b2239"), (1.0, "#164e63")
        ])
        canvas = _draw_stars(canvas, horizon_y, seed, count=190)
        canvas = _draw_aurora(canvas, horizon_y, seed, c1="#10b981", c2="#38bdf8", c3="#a855f7")
        canvas = _draw_mountain_ridges(
            canvas, horizon_y, seed,
            ["#1e293b", "#132136", "#0b1526", "#050a14"],
            haze_hex="#155e75", has_pines_fg=True, jagged=True, snow_rim=True
        )[0]
        canvas = _apply_mirror_lake(canvas, horizon_y + int(height * 0.06), seed, tint_hex="#04101d",
                                    glow_x=width * 0.5, glow_hex="#34d399")
        canvas = _draw_bokeh_orbs(canvas, seed, ["#34d399", "#38bdf8", "#a855f7"], count=18, intensity=0.28)
        return _apply_cinematic_finish(canvas, seed, vignette_strength=0.40, center_darken=0.04), label

    if scene_id == "anime_twilight_clouds":
        label = "Makoto Shinkai Twilight Sky"
        sun_x = width * (0.48 if variant % 2 == 0 else 0.58)
        canvas = _vertical_gradient(height, width, [
            (0.0, "#060a1f"), (0.24, "#1e1b4b"), (0.50, "#6b21a8"),
            (0.72, "#db2777"), (0.88, "#f97316"), (1.0, "#fef08a")
        ])
        canvas = _draw_stars(canvas, int(horizon_y * 0.65), seed, count=110)
        canvas = _add_radial_glow(canvas, sun_x, horizon_y * 0.96, width * 0.55, "#fef08a", intensity=0.85, power=2.2)
        canvas = _draw_crepuscular_rays(canvas, sun_x, horizon_y * 0.96, horizon_y, seed, tint_hex="#fde047", intensity=0.22)
        canvas = _draw_volumetric_clouds(canvas, horizon_y, seed, lit_hex="#fed7aa", shadow_hex="#4c1d95", coverage=0.52, opacity=0.78)
        canvas = _draw_shooting_stars(canvas, horizon_y, seed, count=2)
        canvas = _draw_mountain_ridges(
            canvas, horizon_y, seed,
            ["#581c87", "#3b0764", "#1e1b4b", "#090514"],
            haze_hex="#f43f5e", has_pines_fg=True, jagged=False
        )[0]
        canvas = _apply_mirror_lake(canvas, horizon_y + int(height * 0.08), seed, tint_hex="#180828",
                                    glow_x=sun_x, glow_hex="#fbbf24")
        canvas = _draw_bokeh_orbs(canvas, seed, ["#fef08a", "#f472b6", "#fb923c"], count=24, intensity=0.34)
        return _apply_cinematic_finish(canvas, seed, vignette_strength=0.34, center_darken=0.07), label

    if scene_id == "anime_sakura_moon":
        label = "Moonlit Violet Sanctuary"
        moon_x = width * (0.68 if is_short else 0.72)
        moon_y = height * 0.25
        canvas = _vertical_gradient(height, width, [
            (0.0, "#050614"), (0.35, "#151636"), (0.68, "#311b54"), (1.0, "#7c2d68")
        ])
        canvas = _draw_stars(canvas, horizon_y, seed, count=150)
        canvas = _draw_textured_moon(canvas, moon_x, moon_y, min(width, height) * 0.085, seed, glow_hex="#f5d0fe", crescent=True)
        canvas = _draw_volumetric_clouds(canvas, horizon_y, seed, lit_hex="#fbcfe8", shadow_hex="#2e1065", coverage=0.42, opacity=0.55)
        canvas = _draw_mountain_ridges(
            canvas, horizon_y, seed,
            ["#3b1c5a", "#26123d", "#150a26", "#080312"],
            haze_hex="#9d174d", has_pines_fg=True, jagged=True
        )[0]
        canvas = _apply_mirror_lake(canvas, horizon_y + int(height * 0.07), seed, tint_hex="#0d051a",
                                    glow_x=moon_x, glow_hex="#f5d0fe")
        canvas = _draw_bokeh_orbs(canvas, seed, ["#f9a8d4", "#fef08a", "#c084fc"], count=32, intensity=0.45)
        return _apply_cinematic_finish(canvas, seed, vignette_strength=0.38, center_darken=0.05), label

    if scene_id == "misty_rain_forest":
        label = "Misty Rainy Twilight Pines"
        canvas = _vertical_gradient(height, width, [
            (0.0, "#020617"), (0.32, "#0b1326"), (0.68, "#1e293b"), (1.0, "#475569")
        ])
        canvas = _draw_volumetric_clouds(canvas, horizon_y, seed, lit_hex="#64748b", shadow_hex="#0f172a", coverage=0.64, opacity=0.72)
        canvas, fg_prof = _draw_mountain_ridges(
            canvas, horizon_y, seed,
            ["#334155", "#1e293b", "#0f172a", "#050914"],
            haze_hex="#64748b", has_pines_fg=True, jagged=True
        )
        # Warm lonely beacon on misty hillside
        bx = int(width * 0.72)
        by = float(fg_prof[min(width - 1, bx)]) - 6.0
        canvas = _add_radial_glow(canvas, bx, by, width * 0.22, "#f59e0b", intensity=0.58, power=2.5)
        canvas = _add_radial_glow(canvas, bx, by, 7.0, "#fffbeb", intensity=0.95, power=1.5)
        canvas = _draw_rain(canvas, seed, count=210)
        canvas = _draw_bokeh_orbs(canvas, seed, ["#fbbf24", "#93c5fd", "#e2e8f0"], count=20, intensity=0.30)
        return _apply_cinematic_finish(canvas, seed, vignette_strength=0.44, center_darken=0.03), label

    if scene_id == "stormy_moon_coast":
        label = "Overcast Moonbeam Ocean"
        moon_x = width * 0.36
        moon_y = height * 0.28
        canvas = _vertical_gradient(height, width, [
            (0.0, "#020617"), (0.40, "#0f172a"), (0.75, "#1e3a5f"), (1.0, "#38bdf8")
        ])
        canvas = _draw_stars(canvas, int(horizon_y * 0.6), seed, count=65)
        canvas = _draw_textured_moon(canvas, moon_x, moon_y, min(width, height) * 0.068, seed, glow_hex="#bae6fd")
        canvas = _draw_volumetric_clouds(canvas, horizon_y, seed, lit_hex="#7dd3fc", shadow_hex="#0f172a", coverage=0.58, opacity=0.75)
        canvas = _draw_mountain_ridges(
            canvas, horizon_y, seed,
            ["#1e3a5f", "#0f2744", "#09182c"],
            haze_hex="#0284c7", has_pines_fg=False, jagged=True
        )[0]
        canvas = _apply_mirror_lake(canvas, horizon_y + int(height * 0.02), seed, tint_hex="#03101f",
                                    glow_x=moon_x, glow_hex="#bae6fd")
        canvas = _draw_rain(canvas, seed, count=120)
        return _apply_cinematic_finish(canvas, seed, vignette_strength=0.42, center_darken=0.04), label

    if scene_id == "milkyway_alpine_peak":
        label = "Alpine Milky Way Summit"
        canvas = _vertical_gradient(height, width, [
            (0.0, "#02030a"), (0.38, "#0b1128"), (0.72, "#172554"), (1.0, "#38bdf8")
        ])
        canvas = _draw_milky_way(canvas, horizon_y, seed, tint_core="#e0f2fe", tint_dust="#6366f1", intensity=0.52)
        canvas = _draw_stars(canvas, horizon_y, seed, count=240)
        canvas = _draw_shooting_stars(canvas, horizon_y, seed, count=2)
        canvas = _draw_mountain_ridges(
            canvas, horizon_y, seed,
            ["#1e3a8a", "#172554", "#0f172a", "#030712"],
            haze_hex="#0284c7", has_pines_fg=True, jagged=True, snow_rim=True
        )[0]
        canvas = _apply_mirror_lake(canvas, horizon_y + int(height * 0.07), seed, tint_hex="#030917",
                                    glow_x=width * 0.48, glow_hex="#93c5fd")
        return _apply_cinematic_finish(canvas, seed, vignette_strength=0.40, center_darken=0.04), label

    if scene_id == "golden_alpine_lake":
        label = "Golden Hour Alpine Valley"
        sun_x = width * 0.50
        canvas = _vertical_gradient(height, width, [
            (0.0, "#0f172a"), (0.28, "#3b0764"), (0.58, "#9a3412"), (0.85, "#f97316"), (1.0, "#fef08a")
        ])
        canvas = _draw_stars(canvas, int(horizon_y * 0.50), seed, count=55)
        canvas = _add_radial_glow(canvas, sun_x, horizon_y * 0.94, width * 0.50, "#fef08a", intensity=0.88, power=2.0)
        canvas = _draw_crepuscular_rays(canvas, sun_x, horizon_y * 0.94, horizon_y, seed, tint_hex="#fed7aa", intensity=0.25)
        canvas = _draw_volumetric_clouds(canvas, horizon_y, seed, lit_hex="#fed7aa", shadow_hex="#581c87", coverage=0.45, opacity=0.68)
        canvas = _draw_mountain_ridges(
            canvas, horizon_y, seed,
            ["#431407", "#29120c", "#1c100b", "#090605"],
            haze_hex="#ea580c", has_pines_fg=True, jagged=True
        )[0]
        canvas = _apply_mirror_lake(canvas, horizon_y + int(height * 0.07), seed, tint_hex="#180c07",
                                    glow_x=sun_x, glow_hex="#fbbf24")
        canvas = _draw_bokeh_orbs(canvas, seed, ["#fef08a", "#fb923c", "#fde047"], count=26, intensity=0.35)
        return _apply_cinematic_finish(canvas, seed, vignette_strength=0.36, center_darken=0.06), label

    if scene_id in ("lofi_skyline", "lofi_sunset_bay"):
        label = "Cozy Lofi Dusk Skyline"
        sun_x = width * 0.42
        sun_y = horizon_y * 0.72
        canvas = _vertical_gradient(height, width, [
            (0.0, "#111827"), (0.28, "#3b0764"), (0.56, "#831843"),
            (0.80, "#ea580c"), (1.0, "#fde047")
        ])
        canvas = _draw_stars(canvas, int(horizon_y * 0.55), seed, count=85)
        canvas = _add_radial_glow(canvas, sun_x, sun_y, width * 0.42, "#fef08a", intensity=0.82, power=2.2)
        canvas = _draw_volumetric_clouds(canvas, horizon_y, seed, lit_hex="#fed7aa", shadow_hex="#4c1d95", coverage=0.46, opacity=0.62)
        if scene_id == "lofi_skyline":
            water_y = horizon_y + int(height * 0.04)
            canvas = _draw_city_skyline(canvas, water_y, seed, back_hex="#1f1233", front_hex="#0c0816",
                                        win_colors=[(254, 240, 138), (251, 146, 60), (244, 114, 182)],
                                        haze_hex="#be185d")
            canvas = _apply_mirror_lake(canvas, water_y, seed, tint_hex="#0a0612",
                                        glow_x=sun_x, glow_hex="#fb923c")
        else:
            canvas = _draw_mountain_ridges(
                canvas, horizon_y, seed,
                ["#4c1d95", "#2e1065", "#140929"],
                haze_hex="#ea580c", has_pines_fg=False, jagged=False
            )[0]
            canvas = _apply_mirror_lake(canvas, horizon_y + int(height * 0.06), seed, tint_hex="#120822",
                                        glow_x=sun_x, glow_hex="#fde047")
        canvas = _draw_bokeh_orbs(canvas, seed, ["#fde047", "#f472b6", "#fb923c"], count=30, intensity=0.42)
        return _apply_cinematic_finish(canvas, seed, vignette_strength=0.38, center_darken=0.06), label

    # Synthwave City / Neon Grid
    label = "Synthwave Neon Horizon" if scene_id == "synth_grid" else "Cyberpunk Neon Metropolis"
    canvas = _vertical_gradient(height, width, [
        (0.0, "#03010a"), (0.35, "#190838"), (0.72, "#4a044e"), (1.0, "#be185d")
    ])
    canvas = _draw_stars(canvas, int(horizon_y * 0.78), seed, count=120)
    sun_r = min(width, height) * (0.24 if not is_short else 0.28)
    sun_cx, sun_cy = width * 0.5, horizon_y - sun_r * 0.65
    canvas = _add_radial_glow(canvas, sun_cx, sun_cy, sun_r * 2.2, "#f43f5e", intensity=0.58, power=2.0)

    # Smooth Anti-Aliased Striped Retro Sun via numpy subpixel SDF
    yy, xx = np.mgrid[:height, :width].astype(np.float32)
    sun_dist = np.sqrt((xx - sun_cx) ** 2 + (yy - sun_cy) ** 2)
    sun_alpha = np.clip(sun_r - sun_dist + 0.75, 0.0, 1.0)[:, :, None]
    t_sun = np.clip((yy[:, :, None] - (sun_cy - sun_r)) / max(1.0, sun_r * 2.0), 0.0, 1.0)
    top_c = _hex_to_rgb01("#fef08a")[None, None, :]
    mid_c = _hex_to_rgb01("#f43f5e")[None, None, :]
    bot_c = _hex_to_rgb01("#9333ea")[None, None, :]
    sun_rgb = np.where(t_sun < 0.5,
                       top_c * (1.0 - t_sun * 2.0) + mid_c * (t_sun * 2.0),
                       mid_c * (2.0 - t_sun * 2.0) + bot_c * (t_sun * 2.0 - 1.0))
    for sf, sh in [(0.54, 0.022), (0.64, 0.030), (0.75, 0.040), (0.87, 0.052)]:
        sy0 = sun_cy - sun_r + sf * sun_r * 2.0
        sy1 = sy0 + sh * sun_r * 2.0
        cut = (yy[:, :, None] >= sy0) & (yy[:, :, None] <= sy1)
        sun_alpha = np.where(cut, 0.0, sun_alpha)
    canvas = canvas * (1.0 - sun_alpha) + sun_rgb * sun_alpha

    if scene_id == "synth_city":
        canvas = _draw_city_skyline(canvas, horizon_y, seed, back_hex="#13062b", front_hex="#060212",
                                    win_colors=[(6, 182, 212), (217, 70, 239), (254, 240, 138)],
                                    haze_hex="#d946ef")
    else:
        canvas = _draw_mountain_ridges(
            canvas, horizon_y, seed,
            ["#2e1065", "#14062b"],
            haze_hex="#d946ef", has_pines_fg=False, jagged=True
        )[0]

    canvas = _draw_synthwave_grid(canvas, horizon_y, seed, grid_hex="#06b6d4", accent_hex="#d946ef")
    canvas = _draw_bokeh_orbs(canvas, seed, ["#06b6d4", "#d946ef", "#fef08a"], count=20, intensity=0.30)
    return _apply_cinematic_finish(canvas, seed, vignette_strength=0.40, center_darken=0.05), label


# ---------------------------------------------------------------------------
# Public Entrypoint
# ---------------------------------------------------------------------------

def generate_scenic_artwork(
    output_path: str,
    width: int = 1792,
    height: int = 1024,
    title: str = "",
    artist: str = "",
    lyrics_snippet: str = "",
    style: str = "auto",
    variant: int = 0,
    theme_hint: str = "",
) -> dict:
    """Renders high-resolution procedural scenic artwork and saves directly to output_path."""
    os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
    full_text = f"{artist} {title} {lyrics_snippet} {theme_hint}".strip()
    mood = detect_song_mood(full_text)
    seed_src = f"{artist}|{title}|{style}|{variant}".encode("utf-8")
    seed = int(hashlib.sha256(seed_src).hexdigest()[:8], 16)

    clean_style = (style or "auto").strip().lower()
    canvas, scene_label = _render_scene(int(width), int(height), clean_style, mood, seed, int(variant))

    img = Image.fromarray((np.clip(canvas, 0.0, 1.0) * 255.0 + 0.5).astype(np.uint8))
    tmp_path = f"{output_path}.{uuid.uuid4().hex[:6]}.tmp.jpg"
    img.save(tmp_path, format="JPEG", quality=94, optimize=True, subsampling=0)
    os.replace(tmp_path, output_path)

    return {
        "ok": True,
        "path": output_path,
        "width": int(width),
        "height": int(height),
        "scene": scene_label,
        "style": clean_style,
        "variant": int(variant),
        "size": os.path.getsize(output_path),
    }


def main():
    parser = argparse.ArgumentParser(description="Flowra Next-Gen Offline Procedural Scenic Image Generator")
    parser.add_argument("--output", required=True, help="Destination image path (.jpg)")
    parser.add_argument("--width", type=int, default=1792)
    parser.add_argument("--height", type=int, default=1024)
    parser.add_argument("--title", default="")
    parser.add_argument("--artist", default="")
    parser.add_argument("--lyrics", default="")
    parser.add_argument("--style", default="auto")
    parser.add_argument("--variant", type=int, default=0)
    parser.add_argument("--theme", default="")
    args = parser.parse_args()

    res = generate_scenic_artwork(
        output_path=args.output,
        width=args.width,
        height=args.height,
        title=args.title,
        artist=args.artist,
        lyrics_snippet=args.lyrics,
        style=args.style,
        variant=args.variant,
        theme_hint=args.theme,
    )
    print(json.dumps(res, ensure_ascii=False))


if __name__ == "__main__":
    main()
