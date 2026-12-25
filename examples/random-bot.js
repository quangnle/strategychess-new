// Sample bot: pick a random legal action whenever it is this bot's turn.
//
//   npm install socket.io-client
//   SERVER_URL=http://localhost:3999 BOT_TOKEN=scb_... node random-bot.mjs
//
// It stays online and plays every match you start until you stop it with Ctrl+C.
// With MATCH_ID=match_... it plays that one match and exits.
//
// To write your own bot, change pickAction().

import { io } from 'socket.io-client';

const serverUrl = process.env.SERVER_URL || 'http://localhost:3999';
const token = process.env.BOT_TOKEN;
const onlyMatch = process.env.MATCH_ID;

if (!token) {
    console.error('Set BOT_TOKEN');
    process.exit(1);
}

const socket = io(`${serverUrl}/bot`);
let seat = null;

// `state` is the full snapshot: state.teams.blue.units, state.teams.red.units, state.round...
function pickAction(state) {
    const useful = state.legalActions.filter(action => action.action !== 'end_turn');
    const pool = useful.length > 0 && Math.random() < 0.85 ? useful : state.legalActions;
    return pool[Math.floor(Math.random() * pool.length)];
}

socket.on('connect', () => {
    console.log('connected to', serverUrl);
    socket.emit('bot:auth', { token });
});

socket.on('connect_error', (error) => {
    console.error('cannot connect to', serverUrl, '-', error.message);
});

socket.on('bot:authenticated', (data) => {
    console.log('authenticated as', data.name);
    if (onlyMatch) socket.emit('bot:join', { matchId: onlyMatch });
    else socket.emit('bot:ready');
});

socket.on('bot:waiting', () => {
    console.log('online, waiting for matches');
});

// A match started for your bot. Join within 15 seconds.
socket.on('bot:match', ({ matchId, opponent }) => {
    console.log('match against', opponent);
    socket.emit('bot:join', { matchId });
});

socket.on('bot:joined', (data) => {
    seat = data.seat;
    console.log('joined as', seat);
});

// The server sends this once for every action it wants from you: answer with one bot:action.
// After a wrong action it asks again, up to 3 times per turn.
socket.on('bot:your_turn', ({ matchId, publicState }) => {
    const choice = pickAction(publicState);
    if (choice) socket.emit('bot:action', { matchId, seq: publicState.seq, ...choice });
});

socket.on('bot:action_error', (data) => {
    console.error(`action error [${data.code}]:`, data.error);
});

// Wrong token or match, or the same bot started twice: retrying will not help.
socket.on('bot:error', (data) => {
    console.error('bot error:', data.error);
    process.exit(1);
});

// Nobody wins: the opponent never came, or an admin stopped the match
socket.on('bot:cancelled', () => {
    console.log('match cancelled');
    if (onlyMatch) process.exit(0);
});

socket.on('bot:ended', (data) => {
    const result = data.winner === 'draw' ? 'draw' : data.winner === seat ? 'you won' : 'you lost';
    console.log(`ended: ${result} (winner: ${data.winner}, round ${data.publicState.round}${data.publicState.endReason ? `, ${data.publicState.endReason}` : ''})`);
    if (onlyMatch) process.exit(0);
});
