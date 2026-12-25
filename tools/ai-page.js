// Does in Node what the watch page does for the person who started a match: runs the
// House AI. For the tests.

import { io } from 'socket.io-client';
import { planTurn } from '../ai-processor/search/levels.js';

// `change` can alter the answer { matchId, seq, plan } before it is sent
export function openAiPage(origin, watchUrl, change = answer => answer) {
    const url = new URL(watchUrl, origin);
    const matchId = url.searchParams.get('matchId');
    const key = new URLSearchParams(url.hash.slice(1)).get('ai');
    const socket = io(`${origin}/game`, { forceNew: true });
    const page = { matchId, key, socket, turns: 0, cancelled: null, status: null };
    socket.on('connect', () => socket.emit('game:spectate', { matchId }));
    socket.on('game:spectating', () => { if (key) socket.emit('ai:offer', { matchId, key }); });
    socket.on('ai:status', ({ away }) => { page.status = away ? 'away' : 'here'; });
    socket.on('game:cancelled', ({ reason }) => { page.cancelled = reason; });
    socket.on('ai:your_turn', ({ seq, level, snapshot }) => {
        page.turns++;
        const answer = change({ matchId, seq, plan: planTurn(snapshot, level) });
        if (answer) socket.emit('ai:move', answer);
    });
    return page;
}
