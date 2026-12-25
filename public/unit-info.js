// Skill names and descriptions, shared by the team screens and the rules
import { t } from './i18n.js';
import { statsHtml } from './ui.js';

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

export function unitStats(unit) {
    return statsHtml(unit, { hp: t('stat.hp'), speed: t('stat.speed'), range: t('stat.range'), magic: t('stat.magic') });
}
