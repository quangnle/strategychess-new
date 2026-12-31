import { t, initI18n } from './i18n.js';
import { UNITS } from './bot-common.js';
import { hideResultScreen, renderTeam, setupNotes, showResultScreen } from './battle-panels.js';
import { openViewers } from './battle-ui.js';
import { createThinkClock } from './think-clock.js';
import { initMatchChat } from './chat.js';
import { roundLabel } from './ui.js';
import { runAi, takeAiKey } from './ai-seat.js';
import BattleGraphicsMultiplayer from './battle-sketch-multiplayer.js';

// Bots can finish a whole match in a few seconds, so actions are queued and
// played back at a speed people can follow.
const STEP_MS = 700;

const $ = id => document.getElementById(id);
const matchId = new URLSearchParams(window.location.search).get('matchId');

let graphics = null;
let names = { blue: '', red: '' };
let queue = [];
let stepTimer = null;
let speed = 1;
let viewers = 0;
let viewerList = [];
let ai = null; // set when this page runs the House AI
let aiAway = false; // nobody is running it
let result = null; // winner, once the server has announced the end
let lastAction = null; // what the ribbon says: { key, team, ...words }
let shownResult = false;
let view = { key: 'watch.loading' }; // what the page says now, kept so it can be re-translated
const thinkClock = createThinkClock($('think-clock'));

function teamName(team) {
    return names[team] || t(team === 'red' ? 'ai.red' : 'ai.blue');
}

function winnerTeam(winner) {
    if (winner === 1) return 'blue';
    if (winner === 2) return 'red';
    return winner?.teamId || 'draw';
}

function statusText() {
    if (view.key === 'watch.ended') return t('end.showResult');
    if (view.key !== 'watch.live') return t(view.key);
    return lastAction ? t(lastAction.key, { ...lastAction, name: teamName(lastAction.team) }) : t('watch.now', { name: teamName(view.team) });
}

function render() {
    const ended = view.key === 'watch.ended';
    const text = statusText();
    $('watch-status').textContent = text;
    $('watch-status').disabled = !ended;
    $('watch-status').classList.toggle('hidden', !graphics);
    $('watch-status').classList.toggle('red', !ended && view.key !== 'watch.live');
    $('watch-ai').textContent = ai ? t('watch.aiHere') : aiAway ? t('watch.aiAway') : '';
    $('watch-ai').classList.toggle('hidden', ended || (!ai && !aiAway));
    $('loading-text').textContent = text;
    $('loading-overlay').hidden = !!graphics;
    document.querySelector('#loading-overlay .spinner').hidden = view.key !== 'watch.loading';
    document.querySelector('.live-tag').hidden = !graphics || ended;
    $('viewers').hidden = !viewers;
    $('viewers').textContent = viewers ? t('watch.viewers', { n: viewers }) : '';
    $('viewers').setAttribute('aria-label', viewers ? t('watch.viewersOpen', { n: viewers }) : '');
    document.title = names.blue ? `${names.red} vs ${names.blue} — Strategy Chess` : 'Strategy Chess';
    document.querySelectorAll('[data-speed]').forEach(btn =>
        btn.setAttribute('aria-pressed', String(Number(btn.dataset.speed) === speed)));
    if (graphics) {
        const gl = graphics.gameLogic;
        $('watch-title').textContent = roundLabel(gl.roundNo);
        for (const team of [gl.matchInfo.team1, gl.matchInfo.team2]) {
            const color = team.teamId;
            renderTeam($(color === 'blue' ? 'own-team' : 'foe-team'), { gl, team, color, name: teamName(color), over: ended, selectedId: graphics.spectatedUnitId });
        }
    } else {
        $('watch-title').textContent = t('watch.title');
    }
    if (ended && shownResult) showResult();
    if (ended) thinkClock.set(null);
    else thinkClock.paint();
}

function showResult() {
    const { matchInfo, roundNo } = graphics.gameLogic;
    const winner = winnerTeam(result.winner);
    const teams = [matchInfo.team1, matchInfo.team2];
    const loser = teams.find(team => team.teamId !== winner);
    const baseStands = loser.units.some(unit => unit.name === 'Base' && unit.hp > 0);
    const anyoneLeft = loser.units.some(unit => unit.name !== 'Base' && unit.hp > 0);
    const heroes = teams.find(team => team.teamId === (winner === 'draw' ? 'blue' : winner));
    const units = heroes.units.map(unit => unit.name).filter(name => name !== 'Base');
    const side = team => ({ name: teamName(team), result: winner === 'draw' ? 'draw' : winner === team ? 'win' : 'lose' });
    showResultScreen({
        title: winner === 'draw' ? t('watch.draw') : t('watch.wins', { name: teamName(winner) }),
        tone: winner === 'draw' ? 'draw' : 'win',
        reason: winner === 'draw' ? t('end.byRounds')
            : !baseStands ? t('end.byBase', { team: teamName(loser.teamId) })
                : !anyoneLeft ? t('end.byWipe', { team: teamName(loser.teamId) }) : t('watch.ended'),
        army: { hero: units.find(name => !UNITS.includes(name)), units: units.filter(name => UNITS.includes(name)), color: heroes.teamId },
        sides: [side('red'), side('blue')],
        round: roundNo
    });
}

function show(key, details = {}) {
    view = { key, ...details };
    render();
}

function showTurn(gameState) {
    show('watch.live', { round: gameState.turnNumber, team: gameState.currentPlayer });
}

const ACTIONS = ['move', 'attack', 'heal', 'sacrifice', 'suicide', 'end_turn'];

// Bots send only the ids of units, so names come from the board
function describeAction(action, details, data) {
    const kind = action === 'move_unit' ? 'move' : action;
    const { team1, team2 } = graphics.gameLogic.matchInfo;
    const find = id => {
        for (const team of [team1, team2]) {
            const unit = team.units.find(item => item.id === id);
            if (unit) return { name: unit.name, team: team.teamId };
        }
        return null;
    };
    const unit = find(data?.unit?.id || data?.unitId);
    if (!unit || !ACTIONS.includes(kind)) return null;
    const to = details?.arrowData?.[0]?.to || data;
    return {
        key: `watch.act.${kind}`, unit: unit.name, team: unit.team,
        target: find(data.target?.id || data.targetId)?.name || '', row: (to.row ?? 0) + 1
    };
}

function playAction({ action, actionDetails, actionData, gameState, result: accepted }) {
    graphics.clearActionArrows();
    graphics.spectatedUnitId = actionData?.unit?.id || actionData?.unitId || null;
    if (actionDetails && accepted) {
        graphics.addActionVisualization(actionDetails);
        graphics.captureMoveAnimation(actionDetails);
        graphics.captureAttackAnimation(actionDetails);
    }
    lastAction = describeAction(action, actionDetails, actionData);
    graphics.updateGameState(gameState);
    graphics.playPendingMoveAnimation();
    graphics.playPendingAttackAnimation();
    showTurn(gameState);
}

function step() {
    stepTimer = null;
    if (!graphics) return;
    // A background tab does not draw, so its animations never finish
    if (graphics.isAnimating() && !document.hidden) {
        schedule(50);
        return;
    }
    const next = queue.shift();
    if (next) {
        playAction(next);
        schedule(STEP_MS / speed);
    } else if (result) {
        if (result.gameState) graphics.updateGameState(result.gameState);
        shownResult = true;
        closeNotes();
        show('watch.ended');
    }
}

function schedule(ms) {
    if (!stepTimer) stepTimer = setTimeout(step, ms);
}

function stopAi() {
    ai?.stop();
    ai = null;
    aiAway = false;
}

let closeNotes = () => {};

function start() {
    closeNotes = setupNotes();
    initMatchChat(matchId);
    $('watch-replay').href = `/replay.html?id=${encodeURIComponent(matchId)}`;
    // Only the bot's owner may replay a match against the House AI
    fetch(`/api/replays/${encodeURIComponent(matchId)}`, { method: 'HEAD', cache: 'no-store' })
        .then(res => { if (res.status === 404) $('watch-replay').hidden = true; }, () => {});
    const socket = io('/game');
    const key = takeAiKey(matchId);
    if (key) ai = runAi(socket, matchId, key);
    socket.on('connect', () => socket.emit('game:spectate', { matchId }));

    // Also sent again after a reconnect: start over from the current board
    socket.on('game:spectating', (data) => {
        clearTimeout(stepTimer);
        stepTimer = null;
        queue = [];
        result = null;
        lastAction = null;
        shownResult = false;
        hideResultScreen();
        graphics?.destroy();

        for (const player of data.players || []) {
            if (player.teamId) names[player.teamId] = player.username;
        }
        graphics = new BattleGraphicsMultiplayer(data.matchInfo, socket, 'spectator', 'blue', {
            spectator: true
        });
        graphics.updateGameState(data.gameState);
        thinkClock.set(data.clock);
        ai?.offer();
        if (data.botJoined) showTurn(data.gameState);
        else show('watch.waiting');
    });

    socket.on('game:action_result', (data) => {
        if (!graphics || !data.gameState) return;
        queue.push(data);
        schedule(0);
    });

    socket.on('game:ended', (data) => {
        stopAi();
        if (!graphics) return;
        result = data;
        schedule(0);
    });

    socket.on('game:clock', ({ clock }) => thinkClock.set(clock));

    socket.on('game:viewers', ({ count, viewers: list }) => {
        viewers = count;
        viewerList = Array.isArray(list) ? list : [];
        render();
    });

    socket.on('ai:status', ({ away }) => {
        aiAway = away;
        render();
    });

    // A bot or the page that runs the AI never showed up
    socket.on('game:cancelled', ({ reason }) => {
        stopAi();
        thinkClock.set(null);
        show({ ai_away: 'watch.cancelledAway', ai_illegal: 'watch.cancelledIllegal', admin: 'watch.cancelledAdmin' }[reason] || 'watch.cancelled');
    });

    socket.on('disconnect', () => {
        if (!result) show('watch.lost');
    });
    socket.on('error', () => {
        stopAi();
        show('watch.error');
    });
}

initI18n();
window.addEventListener('sc:lang', render);
document.querySelectorAll('[data-speed]').forEach(btn => btn.addEventListener('click', () => {
    speed = Number(btn.dataset.speed);
    render();
}));

$('end-board').addEventListener('click', () => {
    shownResult = false;
    hideResultScreen();
    $('watch-status').focus();
});
$('watch-status').addEventListener('click', () => {
    shownResult = true;
    showResult();
});
$('viewers').addEventListener('click', () => openViewers(matchId, viewerList.length ? viewerList : null));

if (matchId) {
    render();
    start();
} else {
    $('notes').hidden = $('notes-open').hidden = true;
    show('watch.missing');
}
