// Sample bot: pick a random legal action whenever it is this bot's turn.
//
//   BOT_TOKEN=scb_... MATCH_ID=match_... node examples/random-bot.js
//
// Optional: SERVER_URL=http://localhost:3999

import { io } from 'socket.io-client';

const serverUrl = process.env.SERVER_URL || 'http://localhost:3999';
const token = process.env.BOT_TOKEN;
const matchId = process.env.MATCH_ID;

if (!token || !matchId) {
    console.error('Set BOT_TOKEN and MATCH_ID');
    process.exit(1);
}

const socket = io(`${serverUrl}/bot`);
let acting = false;

function pickAction(legalActions) {
    if (!Array.isArray(legalActions) || legalActions.length === 0) return null;
    const useful = legalActions.filter(action => action.action !== 'end_turn');
    const pool = useful.length > 0 && Math.random() < 0.85 ? useful : legalActions;
    return pool[Math.floor(Math.random() * pool.length)];
}

function maybeAct(payload) {
    if (acting) return;
    const state = payload?.publicState || payload;
    if (!state || payload?.gameEnded || state.status === 'finished') return;
    if (!payload?.yourTurn && !state.yourTurn) return;

    const choice = pickAction(state.legalActions);
    if (!choice) return;

    acting = true;
    socket.emit('bot:action', {
        matchId,
        seq: state.seq,
        action: choice.action,
        unitId: choice.unitId,
        targetId: choice.targetId,
        row: choice.row,
        col: choice.col
    });
}

socket.on('connect', () => {
    console.log('connected', socket.id);
    socket.emit('bot:auth', { token });
});

socket.on('bot:authenticated', (data) => {
    console.log('authenticated', data);
    socket.emit('bot:join', { matchId });
});

socket.on('bot:joined', (data) => {
    console.log('joined', data.seat, 'seq', data.seq);
    maybeAct(data);
});

socket.on('bot:your_turn', (data) => {
    maybeAct(data);
});

socket.on('bot:state', (data) => {
    acting = false;
    maybeAct(data);
});

socket.on('bot:action_error', (data) => {
    acting = false;
    console.error('action error', data);
});

socket.on('bot:ended', (data) => {
    console.log('ended', data.winner);
    socket.close();
    process.exit(0);
});

socket.on('bot:error', (data) => {
    console.error('bot error', data);
});
