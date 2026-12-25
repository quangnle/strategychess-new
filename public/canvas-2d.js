/** Canvas 2D host: HiDPI sizing, pointer coords in CSS pixels, image load, rAF loop. */

import { BADGES, unitBadges } from './ui.js';

const ACTION_ARROW_FADE_MS = 3000;
const ACTION_ARROW_END_OPACITY = 0.1;

/** Fade action arrows from full opacity to 10% over 3 seconds, then hold. */
export function actionArrowOpacity(shownAt, now = performance.now()) {
    if (shownAt == null) return 1;
    const t = Math.max(0, Math.min(1, (now - shownAt) / ACTION_ARROW_FADE_MS));
    return 1 - t * (1 - ACTION_ARROW_END_OPACITY);
}

export function rgba(...args) {
    if (args.length === 1 && typeof args[0] === 'string') return args[0];
    if (args.length === 1) {
        const v = args[0];
        return `rgb(${v},${v},${v})`;
    }
    if (args.length === 2) {
        const [v, a] = args;
        return `rgba(${v},${v},${v},${a / 255})`;
    }
    if (args.length === 3) {
        const [r, g, b] = args;
        return `rgb(${r},${g},${b})`;
    }
    const [r, g, b, a] = args;
    return `rgba(${r},${g},${b},${a / 255})`;
}

export function drawImage(ctx, img, x, y, w, h) {
    if (!img || !img.complete || img.naturalWidth === 0) return;
    ctx.drawImage(img, x, y, w, h);
}

export function loadImages(pathMap, onReady) {
    const images = {};
    const keys = Object.keys(pathMap);
    let remaining = keys.length;
    if (remaining === 0) {
        onReady?.(images);
        return images;
    }
    for (const key of keys) {
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => {
            remaining -= 1;
            if (remaining === 0) onReady?.(images);
        };
        img.onerror = () => {
            remaining -= 1;
            if (remaining === 0) onReady?.(images);
        };
        img.src = pathMap[key];
        images[key] = img;
    }
    return images;
}

export function fillTriangle(ctx, x1, y1, x2, y2, x3, y3) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.lineTo(x3, y3);
    ctx.closePath();
    ctx.fill();
}

function traceHeart(ctx, cx, cy, size) {
    const s = size;
    ctx.beginPath();
    ctx.moveTo(cx, cy + s * 0.35);
    ctx.bezierCurveTo(cx, cy + s * 0.12, cx - s * 0.5, cy - s * 0.02, cx - s * 0.5, cy - s * 0.22);
    ctx.bezierCurveTo(cx - s * 0.5, cy - s * 0.5, cx - s * 0.15, cy - s * 0.52, cx, cy - s * 0.22);
    ctx.bezierCurveTo(cx + s * 0.15, cy - s * 0.52, cx + s * 0.5, cy - s * 0.5, cx + s * 0.5, cy - s * 0.22);
    ctx.bezierCurveTo(cx + s * 0.5, cy - s * 0.02, cx, cy + s * 0.12, cx, cy + s * 0.35);
    ctx.closePath();
}

const HEART_COLORS = {
    blue: { fill: '#2f7be0', stroke: '#0b0a10', emptyFill: '#fff1d0', emptyStroke: '#5b4630' },
    red: { fill: '#e0342b', stroke: '#0b0a10', emptyFill: '#fff1d0', emptyStroke: '#5b4630' }
};

/** One heart per max-HP point. Filled hearts are remaining HP; outlined hearts are missing.
 *  side 'blue' is our units (xanh); 'red' is the enemy. */
export function drawHpHearts(ctx, x, y, cellW, cellH, hp, maxHp, side = 'red') {
    const palette = HEART_COLORS[side] || HEART_COLORS.red;
    const max = Math.max(1, Math.round(Number(maxHp) || 1));
    const cur = Math.max(0, Math.min(max, Math.round(Number(hp) || 0)));
    const rows = max > 5 ? 2 : 1;
    const cols = Math.ceil(max / rows);
    const gapX = Math.max(0.5, cellW * 0.01);
    const gapY = Math.max(0.35, cellH * 0.008);
    const size = Math.max(2.4, Math.min(
        cellH * 0.15,
        cellW * 0.15,
        (cellW * 0.72 - gapX * (cols - 1)) / cols
    ));
    const visualH = size * 0.87;
    const blockH = rows * visualH + (rows - 1) * gapY;
    const band = cellH * 0.24;
    const blockTop = y + Math.max(0.6, (band - blockH) / 2);

    for (let i = 0; i < max; i++) {
        const row = Math.floor(i / cols);
        const col = i % cols;
        const countInRow = Math.min(cols, max - row * cols);
        const rowW = countInRow * size + (countInRow - 1) * gapX;
        const left = x + (cellW - rowW) / 2;
        const cx = left + col * (size + gapX) + size / 2;
        const cy = blockTop + row * (visualH + gapY) + size * 0.52;
        traceHeart(ctx, cx, cy, size);
        if (i < cur) {
            ctx.fillStyle = palette.fill;
            ctx.fill();
            ctx.lineWidth = Math.max(0.5, size * 0.08);
            ctx.strokeStyle = palette.stroke;
            ctx.stroke();
        } else {
            ctx.fillStyle = palette.emptyFill;
            ctx.fill();
            ctx.lineWidth = Math.max(0.65, size * 0.11);
            ctx.strokeStyle = palette.emptyStroke;
            ctx.stroke();
        }
    }
}

// ---- Board squares and the tiles laid on them

const INK = '#0b0a10';
const TILES = { // [fill, border]
    move: ['rgba(79,174,74,0.62)', '#2c7a2b'],
    attack: ['rgba(232,56,47,0.62)', '#a01410'],
    heal: ['rgba(74,142,232,0.55)', '#174f9e'],
    sacrifice: ['rgba(255,232,120,0.8)', '#9a6a05'],
    selected: ['#ffd34d', INK],
    ready: [null, '#2c8a2b'] // may still act this round
};

export function drawSquare(ctx, x, y, w, h, light) {
    ctx.fillStyle = light ? '#efd29c' : '#d8a862';
    // Whole pixels, so no thin lines show between squares
    const left = Math.floor(x);
    const top = Math.floor(y);
    ctx.fillRect(left, top, Math.ceil(x + w) - left, Math.ceil(y + h) - top);
}

export function drawTile(ctx, x, y, w, h, kind) {
    const [fill, border] = TILES[kind];
    const line = Math.max(2, w * 0.045);
    ctx.beginPath();
    ctx.roundRect(x + line, y + line, w - 2 * line, h - 2 * line, w * 0.13);
    if (fill) {
        ctx.fillStyle = fill;
        ctx.fill();
    }
    ctx.lineWidth = line;
    ctx.strokeStyle = border;
    ctx.stroke();
}

/** The square closed by two Tankers: a striped gate in their colour. */
export function drawBarrier(ctx, x, y, w, h, horizontal, side = 'red') {
    const [dark, light] = side === 'blue' ? ['#2468c4', '#8fc0f2'] : ['#c92a24', '#f3a08f'];
    const line = Math.max(2, w * 0.055);
    ctx.save();
    const tile = new Path2D();
    tile.roundRect(x + line, y + line, w - 2 * line, h - 2 * line, w * 0.13);
    ctx.fillStyle = light;
    ctx.fill(tile);
    ctx.lineWidth = line;
    ctx.strokeStyle = INK;
    ctx.save();
    ctx.clip(tile);
    ctx.strokeStyle = dark;
    ctx.lineWidth = w * 0.15;
    ctx.beginPath();
    for (let k = -4; k <= 4; k++) {
        ctx.moveTo(x + w * (k * 0.3), y + h);
        ctx.lineTo(x + w * (k * 0.3) + h, y);
    }
    ctx.stroke();
    ctx.restore();
    ctx.stroke(tile);
    ctx.restore();
}

/** Units that already finished their turn fade into the board and get a check. */
export function drawActedMarker(ctx, x, y, cellW, cellH) {
    const top = cellH * 0.24;
    ctx.fillStyle = 'rgba(214, 176, 116, 0.5)';
    ctx.fillRect(x, y + top, cellW, cellH - top);

    const r = Math.max(5, Math.min(10, cellW * 0.15));
    const cx = x + cellW - r - 2;
    const cy = y + cellH - r - 2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = '#f6b91f';
    ctx.fill();
    ctx.lineWidth = Math.max(1.2, r * 0.22);
    ctx.strokeStyle = INK;
    ctx.stroke();

    ctx.lineWidth = Math.max(1.4, r * 0.28);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.42, cy + r * 0.02);
    ctx.lineTo(cx - r * 0.08, cy + r * 0.36);
    ctx.lineTo(cx + r * 0.46, cy - r * 0.36);
    ctx.stroke();
}

const badgePaths = Object.fromEntries(Object.entries(BADGES).map(([name, { d }]) => [name, new Path2D(d)]));

/** Locked, cannot attack, dashing: small round badges at the bottom left of the square. */
export function drawBadges(ctx, unit, x, y, cellW, cellH) {
    const size = Math.max(11, cellW * 0.3);
    unitBadges(unit).forEach(([name], i) => {
        ctx.save();
        ctx.translate(x + 1 + i * size * 0.95, y + cellH - size - 1);
        ctx.scale(size / 24, size / 24);
        ctx.beginPath();
        ctx.arc(12, 12, 11, 0, Math.PI * 2);
        ctx.fillStyle = BADGES[name].back;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = INK;
        ctx.stroke();
        ctx.translate(2.4, 2.4);
        ctx.scale(0.8, 0.8);
        ctx.fillStyle = '#fff';
        ctx.fill(badgePaths[name]);
        ctx.restore();
    });
}

function starPath(points, inner) {
    const path = new Path2D();
    for (let i = 0; i < points * 2; i++) {
        const r = i % 2 ? inner : 1;
        const a = Math.PI * i / points - Math.PI / 2;
        path.lineTo(r * Math.cos(a), r * Math.sin(a));
    }
    path.closePath();
    return path;
}
const BURST = starPath(9, 0.58);
const SKULL = new Path2D('M12 2C6.5 2 3 5.8 3 10.5c0 3 1.5 5 3.5 6.2V20c0 .8.7 1.5 1.5 1.5h8c.8 0 1.5-.7 1.5-1.5v-3.3c2-1.2 3.5-3.2 3.5-6.2C21 5.8 17.5 2 12 2z');
const SOCKETS = new Path2D('M5.8 11a2.5 2.8 0 105 0 2.5 2.8 0 10-5 0zM13.2 11a2.5 2.8 0 105 0 2.5 2.8 0 10-5 0zM12 14.5l1.2 2.2h-2.4z');

/** Where a unit blew itself up. */
export function drawBurst(ctx, cx, cy, size) {
    ctx.save();
    ctx.translate(cx, cy);
    for (const [scale, color] of [[0.62, '#e8483a'], [0.42, '#f6b91f'], [0.22, '#fff1d0']]) {
        ctx.save();
        ctx.scale(size * scale, size * scale);
        ctx.fillStyle = color;
        ctx.fill(BURST);
        ctx.restore();
    }
    ctx.restore();
}

/** Where a unit died. */
export function drawSkull(ctx, cx, cy, size) {
    ctx.save();
    ctx.translate(cx - size / 2, cy - size / 2);
    ctx.scale(size / 24, size / 24);
    ctx.fillStyle = '#fff1d0';
    ctx.fill(SKULL);
    ctx.lineWidth = 2;
    ctx.strokeStyle = INK;
    ctx.stroke(SKULL);
    ctx.fillStyle = INK;
    ctx.fill(SOCKETS);
    ctx.restore();
}

export function unitHasActed(gameLogic, unit) {
    if (!gameLogic || !unit) return false;
    if (typeof gameLogic.hasEndedTurn === 'function') return gameLogic.hasEndedTurn(unit);
    const list = gameLogic.alreadyEndedTurnUnits || [];
    return list.some(ended => ended && ended.id === unit.id);
}

export function strokeCircle(ctx, x, y, diameter) {
    ctx.beginPath();
    ctx.arc(x, y, diameter / 2, 0, Math.PI * 2);
    ctx.stroke();
}

export function mountCanvas(parentId) {
    const parent = document.getElementById(parentId);
    if (!parent) throw new Error(`Canvas parent #${parentId} not found`);

    const canvas = document.createElement('canvas');
    canvas.style.display = 'block';
    canvas.style.touchAction = 'none';
    canvas.tabIndex = 0;
    parent.appendChild(canvas);
    const ctx = canvas.getContext('2d');

    let cssW = 1;
    let cssH = 1;
    let rafId = 0;
    let running = false;

    const host = {
        canvas,
        ctx,
        get cssWidth() { return cssW; },
        get cssHeight() { return cssH; },
        setCssSize(w, h) {
            cssW = Math.max(1, Math.round(w));
            cssH = Math.max(1, Math.round(h));
            const dpr = window.devicePixelRatio || 1;
            canvas.style.width = `${cssW}px`;
            canvas.style.height = `${cssH}px`;
            canvas.width = Math.round(cssW * dpr);
            canvas.height = Math.round(cssH * dpr);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        },
        eventToLocal(e) {
            const rect = canvas.getBoundingClientRect();
            const src = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]) || e;
            const x = (src.clientX - rect.left) * (cssW / (rect.width || cssW));
            const y = (src.clientY - rect.top) * (cssH / (rect.height || cssH));
            return { x, y };
        },
        startLoop(onFrame) {
            running = true;
            const frame = () => {
                if (!running) return;
                onFrame();
                rafId = requestAnimationFrame(frame);
            };
            rafId = requestAnimationFrame(frame);
        },
        stopLoop() {
            running = false;
            if (rafId) cancelAnimationFrame(rafId);
            rafId = 0;
        },
        destroy() {
            host.stopLoop();
            canvas.remove();
        }
    };

    return host;
}
