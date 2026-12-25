import { t, initI18n } from './i18n.js';
import { UNITS, heroImage, rosterText } from './bot-common.js';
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
let ai = null; // set when this page runs the House AI
let aiAway = false; // nobody is running it
let result = null; // winner, once the server has announced the end
let view = { key: 'watch.loading' }; // what the page says now, kept so it can be re-translated

function teamName(team) {
    return names[team] || t(team === 'red' ? 'ai.red' : 'ai.blue');
}

function winnerTeam(winner) {
    if (winner === 1) return 'blue';
    if (winner === 2) return 'red';
    return winner?.teamId || 'draw';
}

function render() {
    const text = t(view.key, { round: view.round, name: view.team ? teamName(view.team) : '' });
    $('watch-status').textContent = text;
    $('watch-ai').textContent = ai ? t('watch.aiHere') : aiAway ? t('watch.aiAway') : '';
    $('watch-ai').classList.toggle('hidden', !ai && !aiAway);
    $('loading-text').textContent = text;
    $('loading-overlay').classList.toggle('hidden', !!graphics);
    $('viewers').textContent = viewers ? t('watch.viewers', { n: viewers }) : '';
    $('watch-title').textContent = names.blue ? `${names.red} vs ${names.blue}` : t('watch.title');
    $('speed').setAttribute('aria-label', t('watch.speed'));
    document.querySelectorAll('[data-speed]').forEach(btn =>
        btn.setAttribute('aria-pressed', String(Number(btn.dataset.speed) === speed)));

    const ended = view.key === 'watch.ended';
    $('watch-result').classList.toggle('hidden', !ended);
    if (ended) {
        const team = winnerTeam(result.winner);
        $('watch-winner').textContent = team === 'draw' ? t('watch.draw') : t('watch.wins', { name: teamName(team) });
        $('watch-winner').className = `text-xl ${{ blue: 'text-blue-300', red: 'text-red-300', draw: 'text-gray-100' }[team]}`;
    }
}

// The armies both sides started with. Dead units stay in the list.
function showArmies({ team1, team2 }) {
    for (const { teamId, units } of [team1, team2]) {
        const soldiers = units.map(unit => unit.name).filter(name => UNITS.includes(name));
        const hero = units.find(unit => unit.name !== 'Base' && !UNITS.includes(unit.name)).name;
        const side = document.querySelector(`[data-army="${teamId}"]`);
        side.querySelector('img').src = heroImage(hero, teamId);
        side.querySelector('b').textContent = teamName(teamId);
        side.querySelector('span').textContent = rosterText({ hero, units: soldiers });
    }
    $('watch-armies').classList.remove('hidden');
}

function show(key, details = {}) {
    view = { key, ...details };
    render();
}

function showTurn(gameState) {
    show('watch.live', { round: gameState.turnNumber, team: gameState.currentPlayer });
}

function playAction({ actionDetails, actionData, gameState, result: accepted }) {
    graphics.clearActionArrows();
    graphics.spectatedUnitId = actionData?.unit?.id || actionData?.unitId || null;
    if (actionDetails && accepted) {
        graphics.addActionVisualization(actionDetails);
        graphics.captureMoveAnimation(actionDetails);
        graphics.captureAttackAnimation(actionDetails);
    }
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
        graphics.matchOver = true;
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

function start() {
    $('watch-replay').href = `/replay.html?id=${encodeURIComponent(matchId)}`;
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
        graphics?.destroy();

        for (const player of data.players || []) {
            if (player.teamId) names[player.teamId] = player.username;
        }
        // Before the board, which takes the size of the space that is left
        showArmies(data.matchInfo);
        graphics = new BattleGraphicsMultiplayer(data.matchInfo, socket, 'spectator', 'blue', {
            spectator: true,
            teamNames: names
        });
        graphics.updateGameState(data.gameState);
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

    socket.on('game:viewers', ({ count }) => {
        viewers = count;
        render();
    });

    socket.on('ai:status', ({ away }) => {
        aiAway = away;
        render();
    });

    // A bot or the page that runs the AI never showed up
    socket.on('game:cancelled', ({ reason }) => {
        stopAi();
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

if (matchId) {
    render();
    start();
} else {
    show('watch.missing');
}
