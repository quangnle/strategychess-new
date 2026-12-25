import { UNIT_TYPES } from '../core-logic/definitions.js';

const HEROES = new Set(['Trezdin', 'Trarex', 'Taki', 'Ara', 'Nizza', 'Wizzi']);
const REGULARS = new Set(['Tanker', 'Ranger', 'Assassin']);

export const DEFAULT_ROSTERS = {
    blue: { hero: 'Trezdin', units: ['Ranger', 'Ranger', 'Tanker', 'Tanker', 'Assassin'] },
    red: { hero: 'Taki', units: ['Ranger', 'Ranger', 'Tanker', 'Tanker', 'Assassin'] }
};

// A new army for the House AI in each match
export function randomRoster() {
    const pick = names => names[Math.floor(Math.random() * names.length)];
    const regulars = [...REGULARS];
    return { hero: pick([...HEROES]), units: Array.from({ length: 5 }, () => pick(regulars)) };
}

function capitalize(name) {
    const raw = String(name || '').trim();
    if (!raw) return '';
    return raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
}

export function sanitizeRoster(input, fallback) {
    const source = input && typeof input === 'object' ? input : fallback;
    const hero = capitalize(source.hero || fallback.hero);
    const units = Array.isArray(source.units) ? source.units.map(capitalize) : [...fallback.units];
    if (!HEROES.has(hero) || !UNIT_TYPES[hero]) {
        throw new Error('Invalid hero');
    }
    if (units.length !== 5 || units.some(unit => !REGULARS.has(unit))) {
        throw new Error('Each team needs exactly 5 Tanker/Ranger/Assassin units');
    }
    return { hero, units };
}
