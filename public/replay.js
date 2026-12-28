import { t, getLang, initI18n } from './i18n.js';
import { UNIT_TYPES } from '/core-logic/definitions.js';
import { myReplayIds } from './replay-recorder.js';
import BattleGraphics from './battle-sketch.js';
import { applyLoggedAction } from '/core-logic/replay-actions.js';
import { snapshotUnit } from './unit-anim.js';
import { initAccount } from './account.js';
import { showToast } from './battle-ui.js';
import { actionHtml, renderTeam, setupNotes } from './battle-panels.js';
import { escapeHtml, medal, roundLabel } from './ui.js';

initI18n();
initAccount();
const closeNotes = setupNotes();

let replays = [];
let current = null;
let graphics = null;
let cursor = 0;
let playing = false;
let playTimer = null;

const listEl = document.getElementById('replay-list');
const browseEl = document.getElementById('replay-browse');
const viewerEl = document.getElementById('replay-viewer');
const metaEl = document.getElementById('replay-meta');
const statusEl = document.getElementById('replay-status');
const stepEl = document.getElementById('replay-step');
const sliderEl = document.getElementById('replay-slider');
const movesEl = document.getElementById('replay-moves');

const mine = new Set(myReplayIds());
let myUserId = null;
try { myUserId = JSON.parse(localStorage.getItem('lobbyUser'))?.userId || null; } catch { /* no saved user */ }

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
    const name = playerName(replay, team);
    if (typeof winner === 'object') return t('replay.forfeit', { team: name });
    return t('replay.won', { name });
}

// Green and red say how it went for me. In other matches the colour is the side that won.
function winnerTag(replay) {
    const me = myTeam(replay);
    if (!replay.winner || replay.winner === 'draw') return '';
    const team = replay.winner.team || replay.winner;
    return me ? (me === team ? 'green' : 'red') : team;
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

function ownerText(replay, team) {
    const player = (replay.players || []).find(item => item.team === team);
    if (!player?.userId?.startsWith('bot_')) return '';
    return player.owner?.name || t('profile.botNoOwner');
}

function sideHtml(replay, team) {
    const hero = replay.heroes?.[team];
    const owner = ownerText(replay, team);
    return `<div class="replay-side">${UNIT_TYPES[hero] ? medal(hero, team) : ''}<div><b>${escapeHtml(playerName(replay, team))}</b>${owner ? `<small>${escapeHtml(owner)}</small>` : ''}</div></div>`;
}

let scope = 'mine';

function renderList() {
    document.querySelectorAll('[data-scope]').forEach(btn => {
        btn.setAttribute('aria-pressed', String(btn.dataset.scope === scope));
    });
    // Matches left before the first move have nothing to watch
    const shown = replays.filter(replay =>
        (replay.actionCount > 0 || replay.state === 'live') && (scope === 'all' || mine.has(replay.matchId)));
    if (!shown.length) {
        listEl.innerHTML = `<p class="replay-empty">${t(scope === 'mine' ? 'replay.emptyMine' : 'replay.empty')}</p>`;
        return;
    }
    listEl.innerHTML = '';
    shown.forEach(replay => {
        const row = document.createElement('article');
        row.className = 'replay-row';
        row.innerHTML = `${sideHtml(replay, 'blue')}<span class="replay-vs">VS</span>${sideHtml(replay, 'red')}<span class="replay-break"></span>
            <div><span class="tag ${winnerTag(replay)}">${winnerText(replay)}</span></div>
            <div><span class="tag">${sourceText(replay.source)}</span></div>
            <div class="replay-when"><span>${t('replay.moves', { n: replay.actionCount ?? 0 })}</span><span>${formatWhen(replay.createdAt)}</span></div>
            <a class="btn s" href="?id=${encodeURIComponent(replay.matchId)}">${t('replay.watch')}</a>`;
        row.querySelector('.btn').addEventListener('click', event => {
            if (event.metaKey || event.ctrlKey || event.shiftKey) return;
            event.preventDefault();
            openReplay(replay.matchId);
        });
        listEl.appendChild(row);
    });
}

async function loadList() {
    try {
        const response = await fetch('/api/replays');
        if (!response.ok) throw new Error(String(response.status));
        const data = await response.json();
        replays = Array.isArray(data.replays) ? data.replays : [];
        if (!replays.some(replay => mine.has(replay.matchId))) scope = 'all';
        renderList();
    } catch {
        listEl.innerHTML = `<p class="replay-empty is-error">${t('replay.loadError')}</p>`;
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

function setStatus(text = '') {
    statusEl.textContent = text;
    statusEl.classList.toggle('hidden', !text);
}

function paintStep(n) {
    const total = current.actions.length;
    stepEl.textContent = t('replay.step', { n, total });
    sliderEl.max = total;
    sliderEl.value = n;
    sliderEl.style.setProperty('--at', `${total ? 100 * n / total : 0}%`);
}

// The moves so far, newest first. Clicking one goes back to it.
function paintMoves() {
    const { team1, team2 } = graphics.gameLogic.matchInfo;
    const units = new Map([team1, team2].flatMap(team => team.units.map(unit => [unit.id, { name: unit.name, color: team.teamId }])));
    movesEl.innerHTML = current.actions.slice(0, cursor).map((entry, i) =>
        `<button type="button" class="move" data-move="${i + 1}"${i + 1 === cursor ? ' aria-current="step"' : ''}><small>${i + 1}</small><span>${actionHtml(entry, id => units.get(id))}</span></button>`
    ).reverse().join('') || `<p class="log-empty muted">${escapeHtml(t('replay.noMoves'))}</p>`;
    movesEl.scrollTop = 0;
}

function paintResult() {
    const { winner } = current;
    const team = winner?.team || (winner === 'red' ? 'red' : 'blue');
    const details = [sourceText(current.source), formatWhen(current.createdAt), t('replay.moves', { n: current.actions.length })].filter(Boolean);
    metaEl.innerHTML = `<div class="replay-winner">${medal(current.teams[team].hero, team)}<b>${escapeHtml(winnerText(current))}</b></div><p>${escapeHtml(details.join(' · '))}</p>`;
}

function paintChrome() {
    if (!current || !graphics) return;
    const gl = graphics.gameLogic;
    document.getElementById('replay-names').textContent = `${playerName(current, 'blue')} vs ${playerName(current, 'red')}`;
    document.getElementById('battle-round').textContent = roundLabel(gl.roundNo);
    const me = myTeam(current);
    for (const [id, team] of [['own-team', gl.matchInfo.team1], ['foe-team', gl.matchInfo.team2]]) {
        const color = team.teamId;
        renderTeam(document.getElementById(id), {
            gl, team, color, name: playerName(current, color),
            note: me && me !== color ? t('lobby.foe') : teamName(color),
            over: gl.isGameEnd() !== 0, selectedId: current.actions[cursor - 1]?.unitId
        });
    }
    paintStep(cursor);
    paintMoves();
    paintResult();
}

function destroyBoard() {
    if (graphics) {
        graphics.destroy();
        graphics = null;
    }
    const host = document.getElementById('battle-canvas-container');
    host.innerHTML = '';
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
            setStatus(t('replay.applyError'));
            cursor = i;
            paintChrome();
            return;
        }
        graphics.recentActions = applied.trace || [];
        cursor = i + 1;
    }
    setStatus();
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
        setStatus(t('replay.applyError'));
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
    setStatus();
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
    let replay;
    try {
        const response = await fetch(`/api/replays/${encodeURIComponent(matchId)}`);
        if (!response.ok) throw new Error(String(response.status));
        replay = await response.json();
        if (!replay.teams?.blue || !replay.teams?.red || !Array.isArray(replay.actions)) throw new Error('incomplete replay');
    } catch {
        showToast(t('replay.missing'));
        return;
    }
    current = replay;
    showViewer(true);
    setUrlId(current.matchId);
    mountAt(0);
}

function showViewer(on) {
    browseEl.classList.toggle('hidden', on);
    viewerEl.classList.toggle('hidden', !on);
    document.body.className = on ? 'war' : 'tavern';
}

function setUrlId(matchId) {
    const url = new URL(window.location.href);
    if (matchId) url.searchParams.set('id', matchId);
    else url.searchParams.delete('id');
    history.replaceState(null, '', url);
}

function showList() {
    stopPlay();
    destroyBoard();
    closeNotes();
    current = null;
    showViewer(false);
    setUrlId(null);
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
document.getElementById('replay-back-list').addEventListener('click', showList);
document.getElementById('replay-start').addEventListener('click', () => { stopPlay(); mountAt(0); });
document.getElementById('replay-back').addEventListener('click', stepBack);
document.getElementById('replay-forward').addEventListener('click', () => { stopPlay(); stepForward(); });
document.getElementById('replay-end').addEventListener('click', () => {
    stopPlay();
    if (current) mountAt(current.actions.length);
});
document.getElementById('replay-play').addEventListener('click', togglePlay);
sliderEl.addEventListener('input', () => {
    stopPlay();
    paintStep(Number(sliderEl.value));
});
sliderEl.addEventListener('change', () => mountAt(Number(sliderEl.value)));
movesEl.addEventListener('click', event => {
    const move = event.target.closest('[data-move]');
    if (!move) return;
    stopPlay();
    closeNotes();
    mountAt(Number(move.dataset.move));
});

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
