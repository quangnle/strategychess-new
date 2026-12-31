// Same army picker as the PvP lobby: heroes, unit counts, then five slots in stand order.
import { UNIT_TYPES } from '../core-logic/definitions.js';
import { t } from './i18n.js';
import { unitSkillNames, unitSkillText, unitStats } from './unit-info.js';
import { escapeHtml, medal, unitImage } from './ui.js';

export const HEROES = ['Trezdin', 'Trarex', 'Taki', 'Ara', 'Nizza', 'Wizzi'];
export const TROOPS = ['Ranger', 'Tanker', 'Assassin'];
export const TEAM_SIZE = 5;

export function armyPickMarkup() {
    return `<div class="army-pick">
        <div class="hero-cards" data-heroes></div>
        <p class="hero-note" data-hero-note aria-live="polite"></p>
        <div class="army-pick-head"><h3 data-i18n="ai.regular">Quân thường</h3><b class="unit-count" data-unit-count></b></div>
        <div class="count-cards" data-units></div>
        <h3 class="chosen-title" data-i18n="lobby.selectedUnits">Quân đã chọn</h3>
        <div class="slots" data-slots></div>
    </div>`;
}

export function mountArmyPick(root, getArmy, onChange) {
    const heroesEl = root.querySelector('[data-heroes]');
    const noteEl = root.querySelector('[data-hero-note]');
    const unitsEl = root.querySelector('[data-units]');
    const slotsEl = root.querySelector('[data-slots]');
    const countEl = root.querySelector('[data-unit-count]');

    function build() {
        heroesEl.replaceChildren(...HEROES.map(name => {
            const card = document.createElement('button');
            card.type = 'button';
            card.className = 'hero-card';
            card.dataset.hero = name;
            card.innerHTML = `<img src="${unitImage(name)}" alt=""><span><b>${name}</b>${unitStats(UNIT_TYPES[name])}<small>${escapeHtml(unitSkillNames(UNIT_TYPES[name]))}</small></span>`;
            card.addEventListener('click', () => {
                const army = getArmy();
                if (!army) return;
                army.hero = name;
                onChange();
            });
            return card;
        }));
        unitsEl.replaceChildren(...TROOPS.map(name => {
            const card = document.createElement('div');
            card.className = 'count-card';
            card.dataset.unit = name;
            card.title = unitSkillText(UNIT_TYPES[name]);
            card.innerHTML = `<img src="${unitImage(name)}" alt=""><div class="count-text"><h4>${name}</h4>${unitStats(UNIT_TYPES[name])}</div>
                <div class="count-step"><button type="button" class="btn wood s" data-step="-1" aria-label="${escapeHtml(t('lobby.remove', { unit: name }))}">−</button>
                <output></output><button type="button" class="btn s" data-step="1" aria-label="${escapeHtml(t('lobby.add', { unit: name }))}">+</button></div>`;
            const [less, more] = card.querySelectorAll('button');
            less.addEventListener('click', () => {
                const army = getArmy();
                if (!army) return;
                const at = army.units.lastIndexOf(name);
                if (at < 0) return;
                army.units.splice(at, 1);
                onChange();
            });
            more.addEventListener('click', () => {
                const army = getArmy();
                if (!army || army.units.length >= TEAM_SIZE) return;
                army.units.push(name);
                onChange();
            });
            return card;
        }));
    }

    function render() {
        const army = getArmy();
        if (!army) return;
        heroesEl.querySelectorAll('[data-hero]').forEach(card => {
            card.setAttribute('aria-pressed', String(card.dataset.hero === army.hero));
        });
        if (noteEl) noteEl.textContent = army.hero ? unitSkillText(UNIT_TYPES[army.hero]) : t('lobby.pickHeroHint');
        unitsEl.querySelectorAll('[data-unit]').forEach(card => {
            const count = army.units.filter(name => name === card.dataset.unit).length;
            card.querySelector('output').textContent = count;
            card.querySelector('[data-step="-1"]').disabled = !count;
            card.querySelector('[data-step="1"]').disabled = army.units.length >= TEAM_SIZE;
            card.querySelector('[data-step="-1"]').setAttribute('aria-label', t('lobby.remove', { unit: card.dataset.unit }));
            card.querySelector('[data-step="1"]').setAttribute('aria-label', t('lobby.add', { unit: card.dataset.unit }));
        });
        if (countEl) {
            countEl.textContent = `${army.units.length}/${TEAM_SIZE}`;
            countEl.classList.toggle('is-full', army.units.length === TEAM_SIZE);
        }
        slotsEl.replaceChildren(...Array.from({ length: TEAM_SIZE }, (_, index) => {
            const name = army.units[index];
            const slot = document.createElement(name ? 'button' : 'div');
            slot.className = 'slot';
            if (name) {
                slot.type = 'button';
                slot.title = t('ai.removeUnit', { unit: name });
                slot.setAttribute('aria-label', slot.title);
                slot.innerHTML = `${medal(name)}<span class="slot-x" aria-hidden="true">×</span>`;
                slot.addEventListener('click', () => {
                    const army = getArmy();
                    if (!army) return;
                    army.units.splice(index, 1);
                    onChange();
                });
            } else {
                slot.innerHTML = '<span class="slot-empty" aria-hidden="true">+</span>';
            }
            return slot;
        }));
    }

    build();
    return {
        build,
        render,
        refresh() {
            build();
            render();
        }
    };
}
