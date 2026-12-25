/** Shared unit animation: focused idle, walk on move, melee/ranged combat. */

import { UNIT_TYPES } from '/core-logic/definitions.js';
import { fillTriangle } from './canvas-2d.js';

const ACTIONS = ['idle', 'walk', 'attack', 'hit', 'death'];
const FRAME_COUNT = 4;
const IDLE_MS = 180;
const WALK_MS = 110;
const ATTACK_MS = 95;
const HIT_MS = 90;
const DEATH_MS = 120;
const APPROACH_MS_PER_CELL = 140;
const MIN_MOVE_MS = 160;
const PROJECTILE_MS_PER_CELL = 72;
const MIN_PROJECTILE_MS = 200;

export function unitAnimKey(unit) {
    return String(unit?.armyType || unit?.name || '').toLowerCase();
}

export function snapshotUnit(unit) {
    if (!unit) return null;
    return {
        id: unit.id,
        name: unit.name,
        armyType: unit.armyType || unit.name,
        teamId: unit.teamId,
        row: unit.row,
        col: unit.col,
        hp: unit.hp,
        range: unit.range,
        speed: unit.speed
    };
}

export function isMeleeAttacker(unit) {
    return Number(unit?.range) === 1;
}

export function isRangedAttacker(unit) {
    return Number(unit?.range) > 1;
}

export function animationImagePaths() {
    const paths = {};
    for (const unitName of Object.keys(UNIT_TYPES)) {
        const key = unitName.toLowerCase();
        for (const color of ['blue', 'red']) {
            for (const action of ACTIONS) {
                for (let i = 1; i <= FRAME_COUNT; i++) {
                    const nn = String(i).padStart(2, '0');
                    paths[`${key}_${color}_${action}_${nn}`] = `/imgs/hd/anim/${key}_${color}/${action}_${nn}.webp`;
                }
            }
        }
    }
    return paths;
}

function dist(a, b) {
    return Math.abs(a.row - b.row) + Math.abs(a.col - b.col);
}

function lerp(a, b, t) {
    return a + (b - a) * t;
}

function clamp01(t) {
    return Math.max(0, Math.min(1, t));
}

function frameIndex(elapsed, frameMs) {
    return Math.min(FRAME_COUNT - 1, Math.max(0, Math.floor(elapsed / frameMs)));
}

export function drawSprite(ctx, img, x, y, w, h) {
    if (!img || !img.complete || img.naturalWidth === 0) return false;
    const prev = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, x, y, w, h);
    ctx.imageSmoothingEnabled = prev;
    return true;
}

export class UnitAnimator {
    constructor() {
        this.images = {};
        this.now = 0;
        this.seq = null;
        this.queue = [];
        this.ghosts = new Map();
        this.layout = {
            flipped: false,
            cellW: 50,
            cellH: 50,
            cellToScreen: (row, col) => ({ x: col * 50, y: row * 50 })
        };
    }

    setImages(images) {
        this.images = images || {};
    }

    setLayout(layout) {
        this.layout = { ...this.layout, ...layout };
    }

    isBusy() {
        return !!this.seq || this.queue.length > 0;
    }

    tick(now = performance.now()) {
        this.now = now;
        if (!this.seq) return;
        if (now >= this.seq.endsAt) {
            this._finishSequence();
        }
    }

    playMove(spec) {
        if (!spec?.unit || !spec.from || !spec.to) return;
        if (spec.from.row === spec.to.row && spec.from.col === spec.to.col) return;
        const item = { kind: 'move', ...spec };
        if (this.seq) {
            this.queue.push(item);
            return;
        }
        this._startMove(item);
    }

    playAttack(spec) {
        if (!spec?.attacker || !spec?.target) return;
        const item = { kind: 'attack', ...spec };
        if (this.seq) {
            this.queue.push(item);
            return;
        }
        this._startAttack(item);
    }

    poseFor(unitId) {
        if (!this.seq) return null;
        return this.seq.poses.get(unitId) || null;
    }

    visualHp(unit) {
        const pose = this.poseFor(unit.id);
        if (pose && pose.hp != null) return pose.hp;
        const ghost = this.ghosts.get(unit.id);
        if (ghost) return ghost.hp;
        return unit.hp;
    }

    isVisible(unit) {
        if (!unit) return false;
        if (unit.hp > 0 && unit.row >= 0 && unit.col >= 0) return true;
        if (this.poseFor(unit.id)) return true;
        return this.ghosts.has(unit.id);
    }

    ghostUnits() {
        return [...this.ghosts.values()];
    }

    frameImage(unit, color, action, frame) {
        const key = `${unitAnimKey(unit)}_${color}_${action}_${String(frame + 1).padStart(2, '0')}`;
        return this.images[key] || null;
    }

    idleFrame(unit) {
        const offset = Math.abs(String(unit.id || '').split('').reduce((n, ch) => n + ch.charCodeAt(0), 0));
        return Math.floor((this.now / IDLE_MS) + offset) % FRAME_COUNT;
    }

    drawUnitSprite(ctx, unit, color, fallbackImg, x, y, size, focused = false) {
        const pose = this.poseFor(unit.id);
        if (pose) {
            const img = this.frameImage(unit, color, pose.action, pose.frame) || fallbackImg;
            return drawSprite(ctx, img, x, y, size, size);
        }
        if (!focused) return false;
        const img = this.frameImage(unit, color, 'idle', this.idleFrame(unit)) || fallbackImg;
        return drawSprite(ctx, img, x, y, size, size);
    }

    drawProjectiles(ctx) {
        if (!this.seq?.projectile) return;
        const p = this.seq.projectile;
        if (this.now < p.startsAt || this.now > p.endsAt) return;
        const t = clamp01((this.now - p.startsAt) / Math.max(1, p.endsAt - p.startsAt));
        const x = lerp(p.x1, p.x2, t);
        const y = lerp(p.y1, p.y2, t);
        const angle = Math.atan2(p.y2 - p.y1, p.x2 - p.x1);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(angle);
        if (p.kind === 'bolt') {
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.arc(0, 0, Math.max(4, this.layout.cellW * 0.09), 0, Math.PI * 2);
            ctx.fill();
            ctx.globalAlpha = 0.45;
            ctx.beginPath();
            ctx.arc(-10, 0, Math.max(3, this.layout.cellW * 0.06), 0, Math.PI * 2);
            ctx.fill();
        } else {
            const len = Math.max(18, this.layout.cellW * 0.48);
            ctx.strokeStyle = '#3f2a16';
            ctx.lineWidth = Math.max(3, this.layout.cellW * 0.07);
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(-len, 0);
            ctx.lineTo(len * 0.22, 0);
            ctx.stroke();
            ctx.fillStyle = '#f8fafc';
            fillTriangle(ctx, len * 0.62, 0, len * 0.16, -len * 0.2, len * 0.16, len * 0.2);
            ctx.fillStyle = '#f59e0b';
            fillTriangle(ctx, -len, 0, -len * 0.68, -len * 0.18, -len * 0.68, len * 0.18);
        }
        ctx.restore();
    }

    _startMove(spec) {
        const cells = dist(spec.from, spec.to);
        const duration = Math.max(MIN_MOVE_MS, cells * APPROACH_MS_PER_CELL);
        const startedAt = this.now || performance.now();
        this.seq = {
            kind: 'move',
            spec,
            unit: { ...spec.unit },
            from: { row: spec.from.row, col: spec.from.col },
            to: { row: spec.to.row, col: spec.to.col },
            startedAt,
            endsAt: startedAt + duration,
            poses: new Map()
        };
        this._syncPoses();
    }

    _startAttack(spec) {
        const attacker = { ...spec.attacker };
        const target = { ...spec.target };
        const melee = spec.melee ?? isMeleeAttacker(attacker);
        const home = { row: attacker.row, col: attacker.col };
        const attackMs = FRAME_COUNT * ATTACK_MS;
        const impactHold = melee ? 0 : Math.max(
            MIN_PROJECTILE_MS,
            dist(home, target) * PROJECTILE_MS_PER_CELL
        );
        const hitMs = (spec.killed ? FRAME_COUNT * DEATH_MS : FRAME_COUNT * HIT_MS);
        const startedAt = this.now || performance.now();
        const attackEnd = startedAt + attackMs;
        const projectileStart = melee ? attackEnd : startedAt + ATTACK_MS;
        const impactAt = melee ? startedAt + ATTACK_MS * 2 : projectileStart + impactHold;
        const hitEnd = impactAt + hitMs;
        const endsAt = Math.max(attackEnd, hitEnd);

        const seq = {
            spec,
            attacker,
            target,
            melee,
            home,
            startedAt,
            attackEnd,
            projectileStart,
            impactAt,
            hitEnd,
            endsAt,
            poses: new Map(),
            projectile: null,
            impacted: false
        };
        this.seq = seq;
        this._syncPoses();
    }

    _syncPoses() {
        const seq = this.seq;
        if (!seq) return;
        if (seq.kind === 'move') {
            this._syncMovePoses();
            return;
        }
        const now = this.now || performance.now();
        const poses = new Map();
        const attackerPose = {
            action: 'attack',
            frame: frameIndex(now - seq.startedAt, ATTACK_MS),
            row: seq.home.row,
            col: seq.home.col,
            hp: seq.attacker.hp
        };
        const targetPose = {
            action: 'idle',
            frame: this.idleFrame(seq.target),
            row: seq.target.row,
            col: seq.target.col,
            hp: seq.target.hp
        };

        if (now < seq.attackEnd) {
            poses.set(seq.attacker.id, attackerPose);
        }

        if (!seq.melee && now >= seq.projectileStart && now < seq.impactAt) {
            const from = this.layout.cellToScreen(seq.home.row, seq.home.col);
            const to = this.layout.cellToScreen(seq.target.row, seq.target.col);
            seq.projectile = {
                kind: seq.spec.projectile || 'arrow',
                color: seq.spec.projectileColor || '#67e8f9',
                startsAt: seq.projectileStart,
                endsAt: seq.impactAt,
                x1: from.x + this.layout.cellW / 2,
                y1: from.y + this.layout.cellH / 2,
                x2: to.x + this.layout.cellW / 2,
                y2: to.y + this.layout.cellH / 2
            };
        } else if (now >= seq.impactAt) {
            seq.projectile = null;
        }

        if (now >= seq.impactAt) {
            seq.impacted = true;
            targetPose.hp = seq.spec.targetHpAfter;
            if (seq.spec.killed) {
                targetPose.action = 'death';
                targetPose.frame = frameIndex(now - seq.impactAt, DEATH_MS);
            } else if (now < seq.hitEnd) {
                targetPose.action = 'hit';
                targetPose.frame = frameIndex(now - seq.impactAt, HIT_MS);
            }
        }

        if (now >= seq.impactAt) {
            poses.set(seq.target.id, targetPose);
        }
        seq.poses = poses;

        if (seq.spec.killed && now >= seq.impactAt) {
            this.ghosts.set(seq.target.id, {
                ...seq.target,
                hp: 0,
                row: seq.target.row,
                col: seq.target.col
            });
        }
    }

    _syncMovePoses() {
        const seq = this.seq;
        if (!seq) return;
        const now = this.now || performance.now();
        const t = clamp01((now - seq.startedAt) / Math.max(1, seq.endsAt - seq.startedAt));
        seq.poses = new Map([[seq.unit.id, {
            action: 'walk',
            frame: Math.floor(now / WALK_MS) % FRAME_COUNT,
            row: lerp(seq.from.row, seq.to.row, t),
            col: lerp(seq.from.col, seq.to.col, t),
            hp: seq.unit.hp
        }]]);
    }

    _finishSequence() {
        const seq = this.seq;
        this.seq = null;
        if (seq?.kind !== 'move' && seq?.spec?.killed) {
            this.ghosts.delete(seq.target.id);
        }
        const next = this.queue.shift();
        if (!next) return;
        if (next.kind === 'move') this._startMove(next);
        else this._startAttack(next);
    }

    update() {
        this.tick(performance.now());
        if (this.seq) this._syncPoses();
    }
}
