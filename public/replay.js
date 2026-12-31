import { t, getLang, initI18n } from './i18n.js';
import { UNIT_TYPES } from '/core-logic/definitions.js';
import { myReplayIds } from './replay-recorder.js';
import BattleGraphics from './battle-sketch.js';
import { applyLoggedAction } from '/core-logic/replay-actions.js';
import { snapshotUnit } from './unit-anim.js';
import { initAccount } from './account.js';
import { initMatchChat } from './chat.js';
import { showToast } from './battle-ui.js';
import { createThinkClock } from './think-clock.js';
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

// A match still being played: new moves are fetched as they come
const LIVE_POLL_MS = 1000;
const LIST_POLL_MS = 5000;
const FOLLOW_MS = 600;
let following = false; // the board keeps up with the newest move
let liveTimer = null;
let followTimer = null;
let scrubbing = false;
let liveRun = 0; // changes whenever another replay is opened, so old polls stop

const listEl = document.getElementById('replay-list');
const browseEl = document.getElementById('replay-browse');
const viewerEl = document.getElementById('replay-viewer');
const metaEl = document.getElementById('replay-meta');
const statusEl = document.getElementById('replay-status');
const stepEl = document.getElementById('replay-step');
const sliderEl = document.getElementById('replay-slider');
const movesEl = document.getElementById('replay-moves');
const liveEl = document.getElementById('replay-live');
const thinkClock = createThinkClock(document.getElementById('think-clock'));

const isLive = replay => replay?.state === 'live' && !replay.winner;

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

// Played on this device, or by one of my bots
const isMine = replay => mine.has(replay.matchId) || !!replay.mine;

function renderList() {
    document.querySelectorAll('[data-scope]').forEach(btn => {
        btn.setAttribute('aria-pressed', String(btn.dataset.scope === scope));
    });
    // Matches left before the first move have nothing to watch
    const shown = replays.filter(replay =>
        (replay.actionCount > 0 || replay.state === 'live') && (scope === 'all' ? !replay.private : isMine(replay)));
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

async function loadList(refresh = false) {
    try {
        const response = await fetch('/api/replays', { cache: 'no-store' });
        if (!response.ok) throw new Error(String(response.status));
        const data = await response.json();
        const next = Array.isArray(data.replays) ? data.replays : [];
        if (refresh && JSON.stringify(next) === JSON.stringify(replays)) return;
        replays = next;
        if (!refresh && !replays.some(isMine)) scope = 'all';
        if (!current) renderList();
    } catch {
        if (!refresh) listEl.innerHTML = `<p class="replay-empty is-error">${t('replay.loadError')}</p>`;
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

function paintLive() {
    const on = isLive(current);
    liveEl.classList.toggle('hidden', !on);
    if (!on) return;
    liveEl.textContent = t(following ? 'replay.following' : 'replay.follow');
    liveEl.disabled = following;
}

function paintChrome() {
    if (!current || !graphics) return;
    paintLive();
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
            following = false;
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
        reachedEnd();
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
        following = false;
        stopPlay();
        paintLive();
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
    if (cursor >= current.actions.length) reachedEnd();
    paintChrome();
}

// At the last move of a live match the board waits for the next one
function reachedEnd() {
    stopPlay();
    if (isLive(current)) following = true;
}

function stepBack() {
    if (!current || cursor <= 0) return;
    seek(cursor - 1);
}

function seek(index) {
    scrubbing = false;
    stopPlay();
    stopFollow();
    if (!current) return;
    following = isLive(current) && index >= current.actions.length;
    mountAt(index);
}

function stopFollow() {
    following = false;
    clearTimeout(followTimer);
    followTimer = null;
}

function stopLive() {
    liveRun += 1;
    stopFollow();
    clearTimeout(liveTimer);
    liveTimer = null;
    thinkClock.set(null);
}

function followStep() {
    followTimer = null;
    if (!following || !current || !graphics || scrubbing) return;
    if (cursor >= current.actions.length) return;
    // A background tab does not draw, so its animations never finish
    if (document.hidden) graphics.animator.update();
    if (graphics.isAnimating()) {
        followTimer = setTimeout(followStep, 50);
        return;
    }
    stepForward();
    if (following && cursor < current.actions.length) {
        const behind = current.actions.length - cursor;
        followTimer = setTimeout(followStep, behind > 8 ? FOLLOW_MS / 4 : FOLLOW_MS);
    }
}

async function pollLive(matchId, run = liveRun) {
    liveTimer = null;
    if (run !== liveRun) return;
    try {
        const response = await fetch(`/api/replays/${encodeURIComponent(matchId)}`, { cache: 'no-store' });
        if (run !== liveRun) return;
        if (response.status === 404) {
            current.state = 'abandoned';
            stopFollow();
            chat?.close();
            paintChrome();
            return;
        }
        if (response.ok) {
            const next = await response.json();
            if (run !== liveRun) return;
            thinkClock.set(next.state === 'live' && !next.winner ? next.clock : null);
            if (Array.isArray(next.actions) && next.actions.length >= current.actions.length &&
                (next.actions.length > current.actions.length || next.state !== current.state)) {
                current = next;
                if (!isLive(current)) chat?.close();
                if (!isLive(current) && cursor >= current.actions.length) stopFollow();
                paintResult();
                paintLive();
                if (!scrubbing) paintStep(cursor);
                if (following && !followTimer) followStep();
            }
        }
    } catch { /* try again on the next poll */ }
    if (run === liveRun && isLive(current)) {
        liveTimer = setTimeout(() => pollLive(matchId, run), LIVE_POLL_MS);
    }
}

async function openReplay(matchId) {
    stopPlay();
    let replay;
    try {
        const response = await fetch(`/api/replays/${encodeURIComponent(matchId)}`, { cache: 'no-store' });
        if (!response.ok) throw new Error(String(response.status));
        replay = await response.json();
        if (!replay.teams?.blue || !replay.teams?.red || !Array.isArray(replay.actions)) throw new Error('incomplete replay');
    } catch {
        showToast(t('replay.missing'));
        return;
    }
    stopPlay();
    stopLive();
    current = replay;
    thinkClock.set(isLive(current) ? current.clock : null);
    showViewer(true);
    setUrlId(current.matchId);
    scrubbing = false;
    following = isLive(current);
    showChat(following ? current.matchId : null);
    mountAt(following ? current.actions.length : 0);
    const run = liveRun;
    if (isLive(current)) liveTimer = setTimeout(() => pollLive(current.matchId, run), LIVE_POLL_MS);
}

// People following a match that is still being played can chat, like other spectators
let chat = null; // the chat of the live match being followed: { matchId, close }
function showChat(matchId) {
    document.getElementById('replay-chat').hidden = !matchId;
    if (!matchId || chat?.matchId === matchId) return;
    const start = () => { chat = { matchId, ...initMatchChat(matchId) }; };
    if (window.io) return start();
    const script = document.createElement('script');
    script.src = 'https://cdn.socket.io/4.7.4/socket.io.min.js';
    script.onload = () => { if (current?.matchId === matchId) start(); };
    script.onerror = () => { document.getElementById('replay-chat').hidden = true; };
    document.head.append(script);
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
    stopLive();
    destroyBoard();
    closeNotes();
    current = null;
    chat?.close();
    chat = null;
    showChat(null);
    showViewer(false);
    setUrlId(null);
    renderList();
    loadList(true);
}

function togglePlay() {
    if (!current) return;
    if (playing) {
        stopPlay();
        return;
    }
    scrubbing = false;
    stopFollow();
    if (cursor >= current.actions.length) mountAt(0);
    else paintLive();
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
document.getElementById('replay-start').addEventListener('click', () => seek(0));
document.getElementById('replay-back').addEventListener('click', stepBack);
document.getElementById('replay-forward').addEventListener('click', () => {
    stopPlay();
    if (following) return;
    stepForward();
});
document.getElementById('replay-end').addEventListener('click', () => {
    if (current) seek(current.actions.length);
});
liveEl.addEventListener('click', () => {
    if (current) seek(current.actions.length);
});
document.getElementById('replay-play').addEventListener('click', togglePlay);
sliderEl.addEventListener('input', () => {
    stopPlay();
    stopFollow();
    scrubbing = true;
    paintLive();
    paintStep(Number(sliderEl.value));
});
sliderEl.addEventListener('change', () => {
    scrubbing = false;
    seek(Number(sliderEl.value));
});
movesEl.addEventListener('click', event => {
    const move = event.target.closest('[data-move]');
    if (!move) return;
    closeNotes();
    seek(Number(move.dataset.move));
});

window.addEventListener('sc:lang', () => {
    renderList();
    paintChrome();
    thinkClock.paint();
    const playBtn = document.getElementById('replay-play');
    if (playBtn) playBtn.textContent = playing ? t('replay.pause') : t('replay.play');
});

loadList().then(() => {
    const id = new URL(window.location.href).searchParams.get('id');
    if (id) openReplay(id);
    setInterval(() => {
        if (!current && !document.hidden) loadList(true);
    }, LIST_POLL_MS);
});

// Phones pause timers in the background: catch up as soon as the page is back
document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    if (!current) loadList(true);
    else if (liveTimer) {
        clearTimeout(liveTimer);
        pollLive(current.matchId);
    }
});
