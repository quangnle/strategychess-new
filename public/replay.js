import { t, getLang, initI18n } from './i18n.js';
import { UNIT_TYPES } from '/core-logic/definitions.js';
import { myReplayIds } from './replay-recorder.js';
import BattleGraphics from './battle-sketch.js';
import { applyLoggedAction } from '/core-logic/replay-actions.js';
import { snapshotUnit } from './unit-anim.js';

initI18n();

let replays = [];
let current = null;
let graphics = null;
let cursor = 0;
let playing = false;
let playTimer = null;

const listEl = document.getElementById('replay-list');
const scopeEl = document.getElementById('replay-scope');
const viewerEl = document.getElementById('replay-viewer');
const metaEl = document.getElementById('replay-meta');
const statusEl = document.getElementById('replay-status');
const stepEl = document.getElementById('replay-step');

const mine = new Set(myReplayIds());
let myUserId = null;
try { myUserId = JSON.parse(localStorage.getItem('lobbyUser'))?.userId || null; } catch { /* no saved user */ }

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// The side this device played, or null (someone else's match, AI vs AI, two local players)
function myTeam(replay) {
    if (!mine.has(replay.matchId)) return null;
    const players = replay.players || [];
    const me = replay.source === 'ai' || replay.source === 'bot'
        ? players.find(player => player.username === 'You')
        : players.find(player => player.userId === myUserId);
    return me?.team || null;
}

function teamName(team) {
    return t(team === 'red' ? 'ai.red' : 'ai.blue');
}

function playerName(replay, team) {
    if (myTeam(replay) === team) return t('replay.you');
    const name = (replay.players || []).find(item => item.team === team)?.username;
    if (!name || name === 'Blue' || name === 'Red') return teamName(team);
    return name === 'You' ? t('replay.guest') : name;
}

function winnerText(replay) {
    const { winner } = replay;
    if (!winner) return t(replay.state === 'live' ? 'replay.live' : 'replay.abandoned');
    if (winner === 'draw') return t('replay.draw');
    const team = typeof winner === 'object' ? winner.team : winner;
    const me = myTeam(replay);
    if (me) return t(me === team ? 'replay.youWin' : 'replay.youLose');
    if (typeof winner === 'object') return t('replay.forfeit', { team: teamName(team) });
    return t(team === 'red' ? 'replay.redWins' : 'replay.blueWins');
}

function winnerColor(replay) {
    const me = myTeam(replay);
    if (!replay.winner || replay.winner === 'draw' || !me) return 'text-gray-200';
    return me === (replay.winner.team || replay.winner) ? 'text-green-400' : 'text-red-400';
}

function sourceText(source) {
    return source === 'ai' ? t('replay.ai') : source === 'bot' ? t('replay.bot') : t('replay.pvp');
}

function formatWhen(iso) {
    if (!iso) return '';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleString(getLang() === 'vi' ? 'vi-VN' : 'en-US', { dateStyle: 'short', timeStyle: 'short' });
}

function sideHtml(replay, team) {
    const hero = replay.heroes?.[team];
    const img = UNIT_TYPES[hero]?.[`image_${team}`];
    return `<span class="inline-flex items-center gap-1.5">
        ${img ? `<img src="${img}" alt="" class="w-8 h-8">` : ''}
        <span><span class="${team === 'red' ? 'text-red-300' : 'text-blue-300'}">${escapeHtml(playerName(replay, team))}</span>
        ${UNIT_TYPES[hero] ? `<span class="block text-[11px] font-normal text-gray-400">${hero}</span>` : ''}</span>
    </span>`;
}

let scope = 'mine';

function renderList() {
    if (!listEl) return;
    document.querySelectorAll('[data-scope]').forEach(btn => {
        const on = btn.dataset.scope === scope;
        btn.classList.toggle('bg-yellow-500', on);
        btn.classList.toggle('text-gray-900', on);
        btn.classList.toggle('bg-gray-700', !on);
        btn.classList.toggle('text-white', !on);
        btn.setAttribute('aria-pressed', String(on));
    });
    // Matches left before the first move have nothing to watch
    const shown = replays.filter(replay =>
        (replay.actionCount > 0 || replay.state === 'live') && (scope === 'all' || mine.has(replay.matchId)));
    if (!shown.length) {
        listEl.innerHTML = `<div class="text-center text-gray-300 text-sm">${t(scope === 'mine' ? 'replay.emptyMine' : 'replay.empty')}</div>`;
        return;
    }
    listEl.innerHTML = '';
    shown.forEach(replay => {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'w-full text-left bg-gray-900/80 hover:bg-gray-700 border border-gray-600 rounded p-3 flex items-center justify-between gap-3';
        row.innerHTML = `
            <div class="min-w-0">
                <div class="font-semibold flex flex-wrap items-center gap-x-3 gap-y-1">${sideHtml(replay, 'blue')} <span class="text-gray-400 text-sm">vs</span> ${sideHtml(replay, 'red')}</div>
                <div class="text-xs text-gray-400 mt-1.5"><span class="font-bold ${winnerColor(replay)}">${winnerText(replay)}</span> · ${sourceText(replay.source)} · ${t('replay.moves', { n: replay.actionCount ?? 0 })} · ${formatWhen(replay.createdAt)}</div>
            </div>
            <span class="text-xs font-bold text-yellow-300 whitespace-nowrap">${t('replay.watch')}</span>
        `;
        row.addEventListener('click', () => openReplay(replay.matchId));
        listEl.appendChild(row);
    });
}

async function loadList() {
    if (listEl) listEl.innerHTML = `<div class="text-center text-gray-400 text-sm">${t('replay.loading')}</div>`;
    try {
        const response = await fetch('/api/replays');
        if (!response.ok) throw new Error(String(response.status));
        const data = await response.json();
        replays = Array.isArray(data.replays) ? data.replays : [];
        if (!replays.some(replay => mine.has(replay.matchId))) scope = 'all';
        renderList();
    } catch {
        if (listEl) listEl.innerHTML = `<div class="text-center text-red-300 text-sm">${t('replay.loadError')}</div>`;
    }
}

function matchInfoFrom(replay) {
    return {
        matchId: replay.matchId,
        matchName: 'replay',
        team1: {
            teamId: 'blue',
            teamName: playerName(replay, 'blue'),
            hero: replay.teams.blue.hero,
            units: [...replay.teams.blue.units]
        },
        team2: {
            teamId: 'red',
            teamName: playerName(replay, 'red'),
            hero: replay.teams.red.hero,
            units: [...replay.teams.red.units]
        }
    };
}

function stopPlay() {
    playing = false;
    if (playTimer) {
        clearInterval(playTimer);
        playTimer = null;
    }
    const playBtn = document.getElementById('replay-play');
    if (playBtn) playBtn.textContent = t('replay.play');
}

function paintChrome() {
    if (!current) return;
    const total = current.actions.length;
    if (stepEl) stepEl.textContent = t('replay.step', { n: cursor, total });
    if (metaEl) {
        const round = graphics?.gameLogic?.roundNo ?? 0;
        metaEl.textContent = `${playerName(current, 'blue')} vs ${playerName(current, 'red')} · ${sourceText(current.source)} · ${winnerText(current)} · ${t('replay.round', { n: round })}`;
    }
}

function destroyBoard() {
    if (graphics) {
        graphics.destroy();
        graphics = null;
    }
    const host = document.getElementById('battle-canvas-container');
    if (host) host.innerHTML = '';
}

function mountAt(index) {
    if (!current) return;
    destroyBoard();
    graphics = new BattleGraphics(matchInfoFrom(current), {
        mode: 'off',
        autoPlay: false,
        replay: true
    });
    graphics.gameLogic.barriersEnabled = (current.rulesVersion || 1) >= 2;
    cursor = 0;
    const target = Math.max(0, Math.min(index, current.actions.length));
    for (let i = 0; i < target; i++) {
        const applied = applyLoggedAction(graphics.gameLogic, current.actions[i]);
        if (!applied.ok) {
            if (statusEl) statusEl.textContent = t('replay.applyError');
            cursor = i;
            paintChrome();
            return;
        }
        graphics.recentActions = applied.trace || [];
        cursor = i + 1;
    }
    if (statusEl) statusEl.textContent = '';
    paintChrome();
}

function findReplayUnit(unitId) {
    if (!graphics?.gameLogic || !unitId) return null;
    return graphics.gameLogic._getAllUnits().find(unit => unit.id === unitId) || null;
}

function stepForward() {
    if (!current || !graphics) return;
    if (graphics.isAnimating()) return;
    if (cursor >= current.actions.length) {
        stopPlay();
        return;
    }
    const entry = current.actions[cursor];
    let combat = null;
    let movement = null;
    if (entry.action === 'move') {
        const mover = findReplayUnit(entry.unitId);
        if (mover) {
            movement = {
                unit: snapshotUnit(mover),
                from: { row: mover.row, col: mover.col },
                to: { row: entry.row, col: entry.col }
            };
        }
    }
    if (entry.action === 'attack') {
        const attacker = findReplayUnit(entry.unitId);
        const target = findReplayUnit(entry.targetId);
        if (attacker && target) {
            combat = {
                attacker: snapshotUnit(attacker),
                target: snapshotUnit(target),
                hpBefore: target.hp
            };
        }
    }
    const applied = applyLoggedAction(graphics.gameLogic, entry);
    if (!applied.ok) {
        if (statusEl) statusEl.textContent = t('replay.applyError');
        stopPlay();
        return;
    }
    graphics.recentActions = applied.trace || [];
    if (movement && graphics.playMoveAnimation) {
        graphics.playMoveAnimation(movement.unit, movement.from, movement.to);
    }
    if (combat) {
        graphics.playAttackAnimation(combat.attacker, combat.target, {
            attackerSnap: combat.attacker,
            targetSnap: combat.target,
            targetHpBefore: combat.hpBefore,
            targetHpAfter: Math.max(0, combat.hpBefore - 1),
            killed: combat.hpBefore - 1 <= 0
        });
    }
    cursor += 1;
    if (statusEl) statusEl.textContent = '';
    paintChrome();
    if (cursor >= current.actions.length) stopPlay();
}

function stepBack() {
    if (!current || cursor <= 0) return;
    stopPlay();
    mountAt(cursor - 1);
}

async function openReplay(matchId) {
    stopPlay();
    destroyBoard();
    current = null;
    try {
        const response = await fetch(`/api/replays/${encodeURIComponent(matchId)}`);
        if (!response.ok) throw new Error(String(response.status));
        current = await response.json();
    } catch {
        if (statusEl) statusEl.textContent = t('replay.missing');
        viewerEl?.classList.remove('hidden');
        return;
    }
    if (!current?.teams?.blue || !current?.teams?.red || !Array.isArray(current.actions)) {
        if (statusEl) statusEl.textContent = t('replay.missing');
        viewerEl?.classList.remove('hidden');
        return;
    }
    listEl?.classList.add('hidden');
    scopeEl?.classList.add('hidden');
    viewerEl?.classList.remove('hidden');
    const url = new URL(window.location.href);
    url.searchParams.set('id', current.matchId);
    history.replaceState(null, '', url);
    mountAt(0);
}

function showList() {
    stopPlay();
    destroyBoard();
    current = null;
    viewerEl?.classList.add('hidden');
    listEl?.classList.remove('hidden');
    scopeEl?.classList.remove('hidden');
    const url = new URL(window.location.href);
    url.searchParams.delete('id');
    history.replaceState(null, '', url);
    renderList();
}

function togglePlay() {
    if (!current) return;
    if (playing) {
        stopPlay();
        return;
    }
    if (cursor >= current.actions.length) mountAt(0);
    playing = true;
    const playBtn = document.getElementById('replay-play');
    if (playBtn) playBtn.textContent = t('replay.pause');
    playTimer = setInterval(stepForward, 800);
}

document.querySelectorAll('[data-scope]').forEach(btn => btn.addEventListener('click', () => {
    scope = btn.dataset.scope;
    renderList();
}));
document.getElementById('replay-back-list')?.addEventListener('click', showList);
document.getElementById('replay-start')?.addEventListener('click', () => { stopPlay(); mountAt(0); });
document.getElementById('replay-back')?.addEventListener('click', stepBack);
document.getElementById('replay-forward')?.addEventListener('click', () => { stopPlay(); stepForward(); });
document.getElementById('replay-end')?.addEventListener('click', () => {
    stopPlay();
    if (current) mountAt(current.actions.length);
});
document.getElementById('replay-play')?.addEventListener('click', togglePlay);

window.addEventListener('sc:lang', () => {
    renderList();
    paintChrome();
    const playBtn = document.getElementById('replay-play');
    if (playBtn) playBtn.textContent = playing ? t('replay.pause') : t('replay.play');
});

loadList().then(() => {
    const id = new URL(window.location.href).searchParams.get('id');
    if (id) openReplay(id);
});
