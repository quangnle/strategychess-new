#!/usr/bin/env python3
"""Split generated animation sheets into game frames and recolor blue -> red.

Needs Pillow (pip install pillow). Overwrites the frames of the units it is given:

    python3 tools/process-anim-sheets.py --sheets <folder> ara taki

The folder holds one sheet per action, such as ara_blue_walk_sheet.jpg. When there
are several versions (_v2, _v3), the newest file is used.
"""

from __future__ import annotations

import argparse
import colorsys
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
ANIM = ROOT / "public/imgs/anim"
ACTIONS = ("idle", "walk", "attack", "hit", "death")


def rgb_to_hsv(r, g, b):
    return colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)


def hsv_to_rgb(h, s, v):
    r, g, b = colorsys.hsv_to_rgb(h, s, v)
    return int(round(r * 255)), int(round(g * 255)), int(round(b * 255))


def sample_bg(im):
    rgb = im.convert("RGB")
    w, h = rgb.size
    px = rgb.load()
    samples = [
        px[2, 2],
        px[w - 3, 2],
        px[2, h - 3],
        px[w - 3, h - 3],
        px[w // 2, 4],
        px[4, h // 2],
    ]
    rs = sorted(s[0] for s in samples)
    gs = sorted(s[1] for s in samples)
    bs = sorted(s[2] for s in samples)
    return rs[len(rs) // 2], gs[len(gs) // 2], bs[len(bs) // 2]


def key_black(im, dilate=2, sprite_dist=34):
    """Remove the sheet background while keeping dark sprite outlines opaque.

    Generated outlines are often nearly as dark as the black/navy backdrop, so a
    global near-black key punches holes through the silhouette. Mark pixels that
    are clearly not background, dilate that mask to cover the outline ring, and
    keep every covered pixel fully opaque.
    """
    rgb = im.convert("RGB")
    bg = sample_bg(rgb)
    w, h = rgb.size
    px = rgb.load()
    bg_max = max(bg)
    mask = Image.new("L", (w, h), 0)
    mp = mask.load()
    for y in range(h):
        for x in range(w):
            r, g, b = px[x, y]
            dist = abs(r - bg[0]) + abs(g - bg[1]) + abs(b - bg[2])
            if dist >= sprite_dist or max(r, g, b) >= bg_max + 22:
                mp[x, y] = 255
    mask = mask.filter(ImageFilter.MaxFilter(dilate * 2 + 1))
    mp = mask.load()
    out = Image.new("RGBA", (w, h))
    op = out.load()
    for y in range(h):
        for x in range(w):
            if mp[x, y]:
                r, g, b = px[x, y]
                op[x, y] = (r, g, b, 255)
            else:
                op[x, y] = (0, 0, 0, 0)
    return out


def premul_resize(im, size):
    im = im.convert("RGBA")
    w, h = im.size
    src = im.load()
    prem = Image.new("RGBA", (w, h))
    pp = prem.load()
    for y in range(h):
        for x in range(w):
            r, g, b, a = src[x, y]
            pp[x, y] = (r * a // 255, g * a // 255, b * a // 255, a)
    sm = prem.resize(size, Image.Resampling.BOX)
    sp = sm.load()
    out = Image.new("RGBA", size)
    op = out.load()
    for y in range(size[1]):
        for x in range(size[0]):
            r, g, b, a = sp[x, y]
            if a < 96:
                op[x, y] = (0, 0, 0, 0)
            else:
                op[x, y] = (
                    min(255, r * 255 // a),
                    min(255, g * 255 // a),
                    min(255, b * 255 // a),
                    255,
                )
    return out


def add_outline(im, color=(14, 12, 12, 255)):
    im = im.convert("RGBA")
    w, h = im.size
    src = im.copy()
    sp = src.load()
    out = im.copy()
    px = out.load()
    for y in range(h):
        for x in range(w):
            if sp[x, y][3] >= 128:
                continue
            hit = False
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    if dx == 0 and dy == 0:
                        continue
                    nx, ny = x + dx, y + dy
                    if 0 <= nx < w and 0 <= ny < h and sp[nx, ny][3] >= 128:
                        hit = True
                        break
                if hit:
                    break
            if hit:
                px[x, y] = color
    return out


def content_ranges(im, min_width=24, gap=18):
    keyed = key_black(im.convert("RGB"))
    w, h = keyed.size
    px = keyed.load()
    cols = []
    for x in range(w):
        hit = False
        for y in range(h):
            if px[x, y][3] > 20:
                hit = True
                break
        cols.append(hit)

    ranges = []
    in_run = False
    start = 0
    empty = 0
    for x, hit in enumerate(cols):
        if hit:
            if not in_run:
                start = x
                in_run = True
            empty = 0
        elif in_run:
            empty += 1
            if empty >= gap:
                end = x - empty
                if end - start + 1 >= min_width:
                    ranges.append((start, end))
                in_run = False
                empty = 0
    if in_run:
        end = w - 1 - empty
        if end - start + 1 >= min_width:
            ranges.append((start, end))
    return ranges


def crop_content(im):
    bbox = im.getbbox()
    if not bbox:
        return im
    return im.crop(bbox)


def fit_hi(frame, pad=8):
    frame = crop_content(frame)
    canvas = Image.new("RGBA", (frame.size[0] + pad * 2, frame.size[1] + pad * 2), (0, 0, 0, 0))
    canvas.paste(frame, (pad, pad), frame)
    return canvas


def to_game(frame, size=55, margin=2):
    frame = crop_content(frame)
    inner = size - margin * 2
    scale = min(inner / frame.size[0], inner / frame.size[1])
    nw = max(1, int(round(frame.size[0] * scale)))
    nh = max(1, int(round(frame.size[1] * scale)))
    sm = premul_resize(frame, (nw, nh))
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    x = (size - nw) // 2
    y = size - margin - nh
    canvas.paste(sm, (x, y), sm)
    return canvas


def map_blue_to_red(hh, ss, vv):
    nh = 0.99
    ns = min(1.0, ss * 1.02)
    nv = vv
    return hsv_to_rgb(nh, ns, nv)


def recolor_pixel(unit, r, g, b, a):
    if a < 8:
        return r, g, b, a
    hh, ss, vv = rgb_to_hsv(r, g, b)

    # Keep Nizza's cyan buckle on both teams.
    if unit == "nizza" and ss > 0.35 and 0.45 <= hh <= 0.55 and g > r + 20 and b > r + 20:
        return r, g, b, a

    # Base stone is grey-blue; only saturated crystals should turn red.
    if unit != "base" and ss > 0.28 and 0.52 <= hh <= 0.70 and b > r + 18 and b >= g - 8:
        return (*map_blue_to_red(hh, ss, vv), a)

    if unit == "assassin":
        # Pale cyan hood -> cream.
        if ss < 0.28 and 0.45 <= hh <= 0.62 and vv > 0.35 and b >= r:
            nh, ns, nv = 0.11, min(0.45, ss + 0.22), min(1.0, vv * 1.08)
            return (*hsv_to_rgb(nh, ns, nv), a)
        # Teal daggers / green buckle -> gold.
        if ss > 0.22 and 0.28 <= hh <= 0.52 and g > r + 8:
            nh = 0.11
            ns = min(1.0, max(0.35, ss * 0.9))
            return (*hsv_to_rgb(nh, ns, vv), a)

    if unit == "taki":
        # Yellow shield -> silver/white.
        if ss > 0.35 and 0.08 <= hh <= 0.18 and r > 140 and g > 100 and b < 90:
            grey = int(round(0.3 * r + 0.59 * g + 0.11 * b))
            grey = min(255, grey + 18)
            return grey, grey, min(255, grey + 2), a

    if unit == "ara":
        # Cyan jacket -> light grey.
        if ss > 0.28 and 0.48 <= hh <= 0.58 and b > r + 30 and g > r + 20:
            grey = int(round(0.25 * r + 0.55 * g + 0.20 * b))
            return min(255, grey + 20), min(255, grey + 28), min(255, grey + 32), a

    if unit == "wizzi":
        # Orange/red staff orb -> cyan.
        if ss > 0.40 and (hh <= 0.08 or hh >= 0.95) and r > g + 30 and r > b + 30:
            return (*hsv_to_rgb(0.52, min(1.0, ss), vv), a)

    if unit == "base":
        # Recolor only the saturated crystals, keep grey-blue stone.
        if 0.52 <= hh <= 0.70 and b > r + 35 and ss > 0.45:
            return (*map_blue_to_red(hh, max(ss, 0.55), vv), a)

    return r, g, b, a


def recolor_trezdin_eyes(im):
    im = im.convert("RGBA")
    src = im.copy()
    sp = src.load()
    px = im.load()
    w, h = im.size
    for y in range(h):
        for x in range(w):
            r, g, b, a = sp[x, y]
            if a < 8:
                continue
            hh, ss, vv = rgb_to_hsv(r, g, b)
            if not (vv > 0.78 and ss < 0.28):
                continue
            dark = 0
            seen = 0
            for dy in (-2, -1, 0, 1, 2):
                for dx in (-2, -1, 0, 1, 2):
                    nx, ny = x + dx, y + dy
                    if nx < 0 or ny < 0 or nx >= w or ny >= h:
                        continue
                    rr, gg, bb, aa = sp[nx, ny]
                    if aa < 8:
                        continue
                    seen += 1
                    if max(rr, gg, bb) < 90:
                        dark += 1
            if seen and dark / seen >= 0.35:
                px[x, y] = (*hsv_to_rgb(0.99, 0.72, min(1.0, vv)), a)
    return im


def recolor_image(unit, im):
    im = im.convert("RGBA")
    out = im.copy()
    px = out.load()
    w, h = out.size
    for y in range(h):
        for x in range(w):
            px[x, y] = recolor_pixel(unit, *px[x, y])
    if unit == "trezdin":
        out = recolor_trezdin_eyes(out)
    return out


def split_sheet(src: Path):
    raw = Image.open(src).convert("RGB")
    ranges = content_ranges(raw)
    if len(ranges) != 4:
        # fallback: equal quarters if detection fails
        w, h = raw.size
        qw = w // 4
        ranges = [(i * qw, (i + 1) * qw - 1) for i in range(4)]
        used_fallback = True
    else:
        used_fallback = False

    keyed = key_black(raw)
    frames = []
    for x0, x1 in ranges:
        crop = keyed.crop((x0, 0, x1 + 1, keyed.size[1]))
        frames.append(crop_content(crop))
    return frames, ranges, used_fallback, raw.size


def save_preview(frames, path, scale=3):
    gap = 8
    scaled = []
    for fr in frames:
        scaled.append(fr.resize((fr.size[0] * scale, fr.size[1] * scale), Image.Resampling.NEAREST))
    h = max(im.size[1] for im in scaled)
    w = sum(im.size[0] for im in scaled) + gap * (len(scaled) + 1)
    canvas = Image.new("RGBA", (w, h + gap * 2), (16, 16, 20, 255))
    x = gap
    for im in scaled:
        canvas.paste(im, (x, gap + (h - im.size[1])), im)
        x += im.size[0] + gap
    canvas.save(path)


def save_sheet_hi(frames, path):
    gap = 12
    h = max(im.size[1] for im in frames)
    w = sum(im.size[0] for im in frames) + gap * (len(frames) + 1)
    canvas = Image.new("RGBA", (w, h + gap * 2), (0, 0, 0, 0))
    x = gap
    for im in frames:
        canvas.paste(im, (x, gap + (h - im.size[1])), im)
        x += im.size[0] + gap
    canvas.save(path)


def process_action(unit, action, sheet_path: Path):
    frames, ranges, fallback, size = split_sheet(sheet_path)
    blue_dir = ANIM / f"{unit}_blue"
    red_dir = ANIM / f"{unit}_red"
    blue_dir.mkdir(parents=True, exist_ok=True)
    red_dir.mkdir(parents=True, exist_ok=True)

    hi_blue, game_blue, hi_red, game_red = [], [], [], []
    idle_bob = (0, 2, 3, 1) if action == "idle" else (0, 0, 0, 0)

    for i, fr in enumerate(frames, start=1):
        hi = fit_hi(fr)
        game = to_game(fr)
        if action == "idle" and idle_bob[i - 1]:
            bobbed = Image.new("RGBA", game.size, (0, 0, 0, 0))
            bobbed.paste(game, (0, -idle_bob[i - 1]), game)
            game = bobbed
        hi.save(blue_dir / f"{action}_{i:02d}_hi.png")
        game.save(blue_dir / f"{action}_{i:02d}.png")
        hi_r = recolor_image(unit, hi)
        game_r = recolor_image(unit, game)
        hi_r.save(red_dir / f"{action}_{i:02d}_hi.png")
        game_r.save(red_dir / f"{action}_{i:02d}.png")
        hi_blue.append(hi)
        game_blue.append(game)
        hi_red.append(hi_r)
        game_red.append(game_r)

    save_preview(game_blue, blue_dir / f"{action}_preview.png")
    save_preview(game_red, red_dir / f"{action}_preview.png")
    save_sheet_hi(hi_blue, blue_dir / f"{action}_sheet_hi.png")
    save_sheet_hi(hi_red, red_dir / f"{action}_sheet_hi.png")
    return {
        "unit": unit,
        "action": action,
        "sheet": str(sheet_path),
        "size": size,
        "ranges": ranges,
        "fallback": fallback,
        "frame_sizes": [fr.size for fr in frames],
    }


def overview(unit, team):
    base = ANIM / f"{unit}_{team}"
    cell = 160
    gap = 12
    label_h = 28
    rows = len(ACTIONS)
    cols = 4
    width = gap + cols * (cell + gap)
    height = gap + rows * (cell + label_h + gap)
    canvas = Image.new("RGBA", (width, height), (16, 16, 20, 255))
    draw = ImageDraw.Draw(canvas)
    try:
        font = ImageFont.truetype("/System/Library/Fonts/Supplemental/Arial.ttf", 18)
    except Exception:
        font = ImageFont.load_default()
    for r, action in enumerate(ACTIONS):
        y0 = gap + r * (cell + label_h + gap)
        draw.text((gap, y0), action.upper(), fill=(230, 230, 230, 255), font=font)
        for c in range(4):
            path = base / f"{action}_{c+1:02d}_hi.png"
            if not path.exists():
                continue
            im = Image.open(path).convert("RGBA")
            scale = min((cell - 8) / im.size[0], (cell - 8) / im.size[1])
            nw, nh = max(1, int(im.size[0] * scale)), max(1, int(im.size[1] * scale))
            sm = im.resize((nw, nh), Image.Resampling.NEAREST)
            x = gap + c * (cell + gap) + (cell - nw) // 2
            y = y0 + label_h + (cell - nh) // 2
            canvas.paste(sm, (x, y), sm)
    out = base / "all_actions_overview.png"
    canvas.save(out)
    return out


def find_sheet(sheets, unit, action):
    candidates = [
        sheets / f"{unit}_blue_{action}_sheet.jpg",
        sheets / f"{unit}_blue_{action}_sheet.png",
        sheets / f"{unit}_blue_{action}_sheet_v2.jpg",
        sheets / f"{unit}_blue_{action}_sheet_v2.png",
        sheets / f"{unit}_blue_{action}_sheet_v3.jpg",
        sheets / f"{unit}_blue_{action}_sheet_v3.png",
    ]
    existing = [p for p in candidates if p.exists()]
    if not existing:
        return None
    return max(existing, key=lambda p: p.stat().st_mtime)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Turn animation sheets into game frames.")
    parser.add_argument("--sheets", type=Path, required=True, help="folder with the source sheets")
    parser.add_argument("--out", type=Path, default=ANIM, help="where to write (default: public/imgs/anim)")
    parser.add_argument("units", nargs="+", help="units to process, such as ara taki")
    args = parser.parse_args()
    if not args.sheets.is_dir():
        parser.error(f"no such folder: {args.sheets}")
    ANIM = args.out.resolve()
    units = args.units
    reports = []
    for unit in units:
        for action in ACTIONS:
            sheet = find_sheet(args.sheets, unit, action)
            if not sheet:
                reports.append({"unit": unit, "action": action, "missing": True})
                continue
            reports.append(process_action(unit, action, sheet))
        if all((ANIM / f"{unit}_blue" / f"{a}_01.png").exists() for a in ACTIONS):
            overview(unit, "blue")
            overview(unit, "red")
    print(json.dumps(reports, indent=2))
