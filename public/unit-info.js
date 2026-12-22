// Unit stats and skill descriptions, shared by the AI setup screen and the PvP lobby
import { t } from './i18n.js';

const ABILITY_KEYS = {
    berserk: 'berserk',
    lock: 'lock',
    'adjacent penalty': 'adjacent',
    'wind walk': 'windwalk',
    suicide: 'suicide',
    heal: 'heal',
    sacrifice: 'sacrifice',
    barrier: 'barrier'
};

function unitAbilityKeys(unit) {
    const keys = [];
    (unit.abilities || []).forEach(name => {
        const key = ABILITY_KEYS[name];
        if (key && !keys.includes(key)) keys.push(key);
    });
    if (unit.name === 'Trarex') keys.push('trarex');
    return keys;
}

export function unitSkillText(unit) {
    return unitAbilityKeys(unit).map(key => t(`ai.skill.${key}`)).join(' ');
}

export function unitSkillNames(unit) {
    return unitAbilityKeys(unit).map(key => t(`ai.skillName.${key}`)).join(' · ');
}

export function unitStatsLine(unit) {
    let line = `❤ ${unit.hp}  🦵 ${unit.speed}  ⚔ ${unit.range}`;
    if (unit.magicRange > 0) line += `  🔮 ${unit.magicRange}`;
    return line;
}
