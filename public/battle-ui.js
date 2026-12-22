// Small UI pieces shared by the AI and PvP battle screens
import { SUICIDE } from '/core-logic/definitions.js';
import { t } from './i18n.js';

// Resolves true when confirmed. Without `cancel` it is a plain message.
export function showDialog({ title, body, confirm, cancel, danger = false }) {
    return new Promise(resolve => {
        const wrap = document.createElement('div');
        wrap.className = 'fixed inset-0 z-[90] bg-black/70 flex items-center justify-center p-4';
        wrap.innerHTML = `
            <div role="dialog" aria-modal="true" class="bg-gray-800 text-white rounded-lg border border-gray-600 max-w-sm w-full p-5">
                <h2 class="text-lg font-bold text-yellow-400 mb-2"></h2>
                <p class="text-sm text-gray-200 leading-relaxed mb-4" style="white-space: pre-line"></p>
                <div class="flex justify-end gap-2">
                    <button type="button" data-no class="bg-gray-600 hover:bg-gray-500 font-bold py-2 px-4 rounded text-sm"></button>
                    <button type="button" data-yes class="${danger ? 'bg-red-600 hover:bg-red-700' : 'bg-blue-600 hover:bg-blue-700'} font-bold py-2 px-4 rounded text-sm"></button>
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

let toastTimer = null;

export function showToast(message) {
    let el = document.getElementById('sc-toast');
    if (!el) {
        el = document.createElement('div');
        el.id = 'sc-toast';
        el.setAttribute('role', 'status');
        el.className = 'fixed left-1/2 -translate-x-1/2 top-16 z-[95] max-w-[90vw] bg-gray-900 text-white text-sm font-semibold border border-yellow-500 rounded-lg shadow-lg px-4 py-2 pointer-events-none';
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
        body: t('suicide.body', { unit: unit.name, enemies: hit.length - allies, allies }),
        confirm: t('suicide.yes'),
        cancel: t('dialog.cancel'),
        danger: true
    });
}
