// The panels around the board: both teams, the picked unit, the log and the result.
// Used by the AI battle, PvP, live watching and replays.
import { t } from './i18n.js';
import { unitHasActed } from './canvas-2d.js';
import { unitStats, unitSkillNames } from './unit-info.js';
import { badgeSvg, escapeHtml, faceUrl, heartsHtml, icon, maxHp, medal, roundLabel, unitBadges, unitImage } from './ui.js';

function badgesHtml(unit) {
    return unitBadges(unit).map(([name, key]) => `<span class="unit-badge" title="${escapeHtml(t(key))}">${badgeSvg(name)}</span>`).join('');
}

function unitTitle(unit, acted) {
    return [unit.name, unit.hp > 0 ? `HP ${unit.hp}/${maxHp(unit)}` : t('battle.dead'),
        acted && t('ai.acted'), ...unitBadges(unit).map(([, key]) => t(key))].filter(Boolean).join(' · ');
}

// team: from matchInfo. color: how that side is drawn here. onPick makes the units clickable.
// roster: a tall list with the hero on top and a name on every row, for watching.
export function renderTeam(el, { gl, team, color, name, note = '', selectedId = null, over = false, roster = false, onPick }) {
    const focused = el.contains(document.activeElement) ? document.activeElement.dataset.unit : null;
    const isTurn = !over && team.teamId === gl.currentTurnTeamId;
    const priority = team.teamId === gl.priorityTeamId;
    const units = team.units.filter(unit => unit.name !== 'Base');
    const base = team.units.find(unit => unit.name === 'Base');

    const unitHtml = unit => {
        const acted = unit.hp > 0 && unitHasActed(gl, unit);
        const state = unit.hp <= 0 ? ' is-dead' : acted ? ' is-acted' : '';
        return `<button type="button" class="unit${state}${unit.id === selectedId ? ' is-picked' : ''}" data-unit="${escapeHtml(unit.id)}" title="${escapeHtml(unitTitle(unit, acted))}"${onPick ? '' : ' disabled'} style="--hp:${Math.max(0, unit.hp) / Math.max(maxHp(unit), unit.hp)}">
            ${medal(unit.name, color)}${roster ? `<b>${escapeHtml(unit.name)}</b>` : ''}${badgesHtml(unit)}${heartsHtml(unit.hp, maxHp(unit), color)}</button>`;
    };

    el.className = `team team-box ${color}${isTurn ? ' is-turn' : ''}${roster ? ' is-roster' : ''}`;
    const hero = units.find(unit => !['Ranger', 'Tanker', 'Assassin'].includes(unit.name));
    el.innerHTML = `${roster && hero ? `<img class="team-hero" src="${unitImage(hero.name, color)}" alt="">` : ''}${roster && isTurn ? `<span class="tag gold team-turn">${escapeHtml(t('watch.turnTag'))}</span>` : ''}
        <header>
            <div class="team-name"><h2>${isTurn ? icon('turn') : ''}<span>${escapeHtml(name)}</span></h2><small>${priority ? `${icon('flag')}${escapeHtml(t('ai.priority'))}` : ''}${note && priority ? ' · ' : ''}${escapeHtml(note)}</small></div>
            <div class="team-mp" title="${escapeHtml(t('battle.mpLeft'))}"><b>${icon('speed')}${gl._calculateTeamMovementPoint(team.teamId)}</b><small>${escapeHtml(t('battle.mpLeft'))}</small></div>
        </header>
        <div class="team-units">${units.map(unitHtml).join('')}</div>
        ${base ? `<div class="team-base${base.hp <= 0 ? ' is-dead' : ''}" title="${escapeHtml(unitTitle(base))}" style="--hp:${Math.max(0, base.hp) / maxHp(base)}">
            ${medal('Base', color)}<div><b>${escapeHtml(t('battle.base'))}</b>${heartsHtml(base.hp, maxHp(base), color)}</div></div>` : ''}`;
    if (!onPick) return;
    el.querySelectorAll('[data-unit]').forEach(btn => {
        const unit = units.find(({ id }) => String(id) === btn.dataset.unit);
        btn.addEventListener('click', () => onPick(unit));
        if (btn.dataset.unit === focused) btn.focus({ preventScroll: true });
    });
}

// The picked unit, or `empty` when there is none
export function renderUnitCard(el, { unit, color, empty = '' }) {
    el.classList.toggle('is-empty', !unit);
    if (!unit) {
        el.innerHTML = `<p class="muted">${escapeHtml(empty)}</p>`;
        return;
    }
    const skills = unitSkillNames(unit);
    el.innerHTML = `${medal(unit.name, color)}<div>
        <h3>${escapeHtml(unit.name)}</h3>
        ${unitStats(unit)}
        <div class="unit-card-hp">${heartsHtml(unit.hp, maxHp(unit), color)}${badgesHtml(unit)}</div>
        ${skills ? `<small>${escapeHtml(skills)}</small>` : ''}</div>`;
}

// One line about a replay entry { action, unitId, targetId, row, col }.
// unitOf(id) gives { name, color }.
export function actionHtml(entry, unitOf) {
    const mark = id => {
        const unit = unitOf(id);
        return unit ? `<b class="${unit.color}">${escapeHtml(unit.name)}</b>` : '?';
    };
    const text = escapeHtml(t(`act.${entry.action === 'move_unit' ? 'move' : entry.action}`, { unit: '\u0001', target: '\u0002', row: entry.row + 1, col: entry.col + 1 }));
    return text.replace('\u0001', mark(entry.unitId)).replace('\u0002', mark(entry.targetId));
}

const LOG_LINES = 80;

export function addLogLine(el, html) {
    el.querySelector('.log-empty')?.remove();
    const line = document.createElement('p');
    line.className = 'log-line';
    line.innerHTML = html;
    el.append(line);
    while (el.children.length > LOG_LINES) el.firstElementChild.remove();
    el.scrollTop = el.scrollHeight;
}

export function clearLog(el) {
    el.innerHTML = `<p class="log-empty muted">${escapeHtml(t('play.logEmpty'))}</p>`;
}

// ----- Phones: log and chat open over the board

export function setupNotes() {
    const open = document.getElementById('notes-open');
    const notes = document.getElementById('notes');
    const toggle = on => {
        notes.classList.toggle('is-open', on);
        open?.setAttribute('aria-expanded', String(on));
    };
    open?.addEventListener('click', () => toggle(!notes.classList.contains('is-open')));
    document.getElementById('notes-close')?.addEventListener('click', () => {
        toggle(false);
        open?.focus();
    });
    return () => toggle(false);
}

// ----- Result

// round: gameLogic.roundNo. tone: win, lose or draw. army: { hero, units, color }. sides: two of { name, image, result }.
export function showResultScreen({ title, tone, army, reason, sides, round }) {
    const screen = document.getElementById('end-screen');
    screen.dataset.tone = tone;
    document.getElementById('end-title').textContent = title;
    document.getElementById('end-title').classList.toggle('is-long', title.length > 14);
    document.getElementById('end-reason').textContent = reason;
    const row = [army.units[0], army.units[1], army.hero, army.units[2], army.units[3]].filter(Boolean);
    document.getElementById('end-army').innerHTML = row.map(name =>
        `<img src="${unitImage(name, army.color)}" alt=""${name === army.hero ? ' class="is-hero"' : ''}>`).join('');
    const tag = { win: 'green', lose: 'red', draw: '' };
    const side = ({ name, image, result }) => `<div class="end-side"><img class="face" src="${image || faceUrl(name)}" alt=""><b>${escapeHtml(name)}</b><span class="tag ${tag[result]}">${escapeHtml(t(`end.tag.${result}`))}</span></div>`;
    document.getElementById('end-sides').innerHTML = `${side(sides[0])}<strong>${roundLabel(round)}</strong>${side(sides[1])}`;
    screen.classList.remove('hidden');
    screen.querySelector('.btn').focus();
}

export function hideResultScreen() {
    document.getElementById('end-screen').classList.add('hidden');
}
