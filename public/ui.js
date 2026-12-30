// Pictures and small pieces of HTML shared by every page.
import { UNIT_TYPES } from '../core-logic/definitions.js';

const FACES = 6;

// Badges for what is on a unit right now. The canvas draws the same shapes.
export const BADGES = {
    lock: { back: '#6d3fb0', d: 'M7 11V8a5 5 0 0110 0v3h1.5v9h-13v-9zM10 11h4V8a2 2 0 00-4 0z' },
    ban: { back: '#c92a24', d: 'M12 4a8 8 0 100 16 8 8 0 000-16zm0 3a5 5 0 012.6.700L7.7 14.6A5 5 0 0112 7zm0 10a5 5 0 01-2.6-.7l6.9-6.9A5 5 0 0112 17z' },
    dash: { back: '#2468c4', d: 'M4 6l7 6-7 6zM12 6l7 6-7 6z' }
};

// The badges of a unit, with the i18n key of each
export function unitBadges(unit) {
    const has = name => (unit.effects || []).some(e => e.name === name && (e.duration === undefined || e.duration > 0));
    return [
        has('lock') && ['lock', 'ai.lock'],
        has('adjacent penalty') && ['ban', 'ai.noAttack'],
        has('dash') && ['dash', 'ai.dash']
    ].filter(Boolean);
}

export const badgeSvg = name => `<svg class="badge" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="${BADGES[name].back}" stroke="#0b0a10" stroke-width="2"/><path d="${BADGES[name].d}" fill="#fff" transform="translate(2.4 2.4) scale(.8)"/></svg>`;

const ICONS = {
    hp: '<path fill="#e0342b" d="M12 21C4 15 2 11 2 7.5 2 4 5 2.5 7.5 2.5c2 0 3.5 1 4.5 3 1-2 2.5-3 4.5-3C19 2.5 22 4 22 7.5 22 11 20 15 12 21z"/>',
    speed: '<path fill="#f6b91f" d="M13 1L3 14h7l-2 9 12-14h-8z"/>',
    range: '<circle cx="12" cy="12" r="9.5" fill="#fff"/><circle cx="12" cy="12" r="5.5" fill="#e0342b"/><circle cx="12" cy="12" r="1.5" fill="#fff"/>',
    magic: '<path fill="#a77be8" d="M12 1.5l2.8 7.7 7.7 2.8-7.7 2.8L12 22.5l-2.8-7.7L1.5 12l7.7-2.8z"/>',
    flag: '<path fill="#ffd34d" d="M5 2h2v20H5zm3 1h11l-3 4.5 3 4.5H8z"/>',
    turn: '<path fill="#ffd34d" d="M4 10.5h10V5l7 7-7 7v-5.5H4z"/>'
};

export function escapeHtml(text) {
    return String(text ?? '').replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);
}

export function icon(name) {
    return `<svg class="icon" viewBox="-1 -1 26 26" aria-hidden="true">${ICONS[name]}</svg>`;
}

export const unitImage = (name, color = 'blue') => `/imgs/hd/${name.toLowerCase()}_${color}.webp`;

export function medal(name, color = 'blue') {
    return `<span class="medal ${color}"><img src="${unitImage(name, color)}" alt="${escapeHtml(name)}"></span>`;
}

// Players have no picture of their own, so the name picks one: the same on every page
export function faceUrl(name) {
    let hash = 7;
    for (const char of String(name)) hash = (hash * 31 + char.codePointAt(0)) >>> 0;
    return `/imgs/ui/face-${hash % FACES}.webp`;
}

export const face = name => `<img class="face" src="${faceUrl(name)}" alt="">`;

// Health, speed, range and magic range. `labels` maps each to its name for screen readers.
export function statsHtml(unit, labels = {}) {
    const stat = (key, value) => `<span title="${escapeHtml(labels[key] || '')}">${icon(key)}${labels[key] ? `<span class="sr">${escapeHtml(labels[key])}</span>` : ''}${value}</span>`;
    return `<span class="stats">${stat('hp', unit.hp)}${stat('speed', unit.speed)}${stat('range', unit.range)}${unit.magicRange > 0 ? stat('magic', unit.magicRange) : ''}</span>`;
}

// Rounds count from 0 in the game logic, and the match ends after the 20th
export const roundLabel = roundNo => `Round ${Math.min(roundNo + 1, 20)}/20`;

export function maxHp(unit) {
    return UNIT_TYPES[unit.name]?.hp || unit.hp || 1;
}

export function heartsHtml(hp, max, color = 'blue') {
    const left = Math.max(0, hp);
    const total = Math.max(max, left);
    const heart = ICONS.hp.replace('fill="#e0342b" ', '');
    return `<span class="hearts ${color}" role="img" aria-label="HP ${left}/${total}">${Array.from({ length: total },
        (_, i) => `<svg viewBox="0 0 24 24" class="${i < left ? 'on' : 'off'}" aria-hidden="true">${heart}</svg>`).join('')}</span>`;
}
