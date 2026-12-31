// Small UI pieces shared by the AI and PvP battle screens
import { SUICIDE } from '/core-logic/definitions.js';
import { t } from './i18n.js';
import { unitImage } from './ui.js';

// Resolves true when confirmed. Without `cancel` it is a plain message. `image` is a picture on top.
export function showDialog({ title, body, confirm, cancel, image, danger = false }) {
    return new Promise(resolve => {
        const wrap = document.createElement('div');
        wrap.className = 'scrim';
        wrap.innerHTML = `
            <div role="dialog" aria-modal="true" aria-labelledby="note-title" class="sheet note-dialog">
                ${image ? `<img src="${image}" alt="">` : ''}
                <h2 id="note-title"></h2>
                <p></p>
                <div class="dialog-actions">
                    <button type="button" data-no class="btn wood"></button>
                    <button type="button" data-yes class="btn${danger ? ' red' : ''}"></button>
                </div>
            </div>
        `;
        const yes = wrap.querySelector('[data-yes]');
        const no = wrap.querySelector('[data-no]');
        wrap.querySelector('h2').textContent = title;
        wrap.querySelector('p').textContent = body;
        yes.textContent = confirm;
        if (cancel) no.textContent = cancel;
        else no.remove();

        const close = (result) => {
            document.removeEventListener('keydown', onKey, true);
            wrap.remove();
            resolve(result);
        };
        const onKey = (e) => {
            // Keep game shortcuts (S, D, A) from acting behind the dialog
            e.stopPropagation();
            if (e.key === 'Escape') close(false);
        };
        document.addEventListener('keydown', onKey, true);
        yes.addEventListener('click', () => close(true));
        no.addEventListener('click', () => close(false));
        wrap.addEventListener('click', (e) => { if (e.target === wrap) close(false); });
        document.body.appendChild(wrap);
        (cancel ? no : yes).focus();
    });
}

// Names of the people watching a live match. Logged-in names open that profile.
export function showViewers(viewers) {
    const wrap = document.createElement('div');
    wrap.className = 'scrim';
    wrap.innerHTML = `
        <div role="dialog" aria-modal="true" aria-labelledby="viewers-title" class="sheet note-dialog viewers-dialog">
            <h2 id="viewers-title"></h2>
            <ul class="viewers-list"></ul>
            <div class="dialog-actions">
                <button type="button" data-close class="btn wood"></button>
            </div>
        </div>
    `;
    wrap.querySelector('h2').textContent = t('watch.viewersTitle');
    wrap.querySelector('[data-close]').textContent = t('nav.close');
    const list = wrap.querySelector('ul');
    if (!viewers.length) {
        const empty = document.createElement('li');
        empty.className = 'muted';
        empty.textContent = t('watch.viewersEmpty');
        list.append(empty);
    } else {
        for (const viewer of viewers) {
            const item = document.createElement('li');
            const label = viewer.name || t('watch.guest');
            if (viewer.userId) {
                const link = document.createElement('a');
                link.href = `/profile.html?user=${encodeURIComponent(viewer.userId)}`;
                link.textContent = label;
                item.append(link);
            } else {
                item.textContent = viewer.guest && !viewer.name ? t('watch.guest') : label;
            }
            list.append(item);
        }
    }
    const close = () => {
        document.removeEventListener('keydown', onKey, true);
        wrap.remove();
    };
    const onKey = (e) => {
        e.stopPropagation();
        if (e.key === 'Escape') close();
    };
    document.addEventListener('keydown', onKey, true);
    wrap.querySelector('[data-close]').addEventListener('click', close);
    wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
    document.body.appendChild(wrap);
    wrap.querySelector('[data-close]').focus();
    return { close, wrap };
}

export async function openViewers(matchId, viewers) {
    if (viewers) return showViewers(viewers);
    try {
        const data = await fetch(`/api/matches/${encodeURIComponent(matchId)}/viewers`).then(res => res.json());
        return showViewers(data.viewers || []);
    } catch {
        return showViewers([]);
    }
}

let toastTimer = null;

export function showToast(message) {
    let el = document.getElementById('sc-toast');
    if (!el) {
        el = document.createElement('div');
        el.id = 'sc-toast';
        el.setAttribute('role', 'status');
        document.body.appendChild(el);
    }
    el.textContent = message;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 3000);
}

// Clicking a square the enemy has closed: say why instead of ignoring the click
export function explainBarrier(gameLogic, unit, row, col) {
    const { team1, team2 } = gameLogic.matchInfo;
    const enemy = unit.teamId === team1.teamId ? team2.teamId : team1.teamId;
    if (!gameLogic.getBarrierCells(enemy).some(cell => cell.row === row && cell.col === col)) return false;
    showToast(t('battle.barrierBlocked'));
    return true;
}

// Why the side to move is the one moving, e.g. "Blue moves: higher MP (23.5 > 18)"
export function turnReasonText(gameLogic, teamName) {
    const turnId = gameLogic.currentTurnTeamId;
    const { team1, team2 } = gameLogic.matchInfo;
    const otherId = team1.teamId === turnId ? team2.teamId : team1.teamId;
    const mp = gameLogic._calculateTeamMovementPoint(turnId);
    const other = gameLogic._calculateTeamMovementPoint(otherId);
    const vars = { team: teamName, mp, other };
    if (mp > other) return t('turn.higher', vars);
    if (mp === other) return t('turn.tie', vars);
    return t('turn.plain', vars);
}

export function showMpHelp() {
    return showDialog({ title: t('turn.helpTitle'), body: t('turn.helpBody'), confirm: t('tut.gotIt') });
}

export function canSuicide(unit) {
    return !!unit && unit.hp === 1 && (unit.abilities || []).includes(SUICIDE);
}

export function confirmSuicide(gameLogic, unit) {
    const hit = gameLogic._get8AdjacentCells(unit.row, unit.col)
        .map(cell => gameLogic._getUnitByPosition(cell.row, cell.col))
        .filter(u => u && u.hp > 0);
    const allies = hit.filter(u => u.teamId === unit.teamId).length;
    return showDialog({
        title: t('suicide.title', { unit: unit.name }),
        image: unitImage(unit.name),
        body: t('suicide.body', { unit: unit.name, enemies: hit.length - allies, allies }),
        confirm: t('suicide.yes'),
        cancel: t('dialog.cancel'),
        danger: true
    });
}
