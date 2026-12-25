// Runs the House AI for a match this browser started (see services/aiSeat.js).
// The key comes in the link from the bots page. It is kept for this tab and taken
// out of the address, so a link copied from here only lets people watch.

const storageKey = matchId => `sc_ai_key_${matchId}`;

export function takeAiKey(matchId) {
    const key = new URLSearchParams(window.location.hash.slice(1)).get('ai');
    if (key) {
        sessionStorage.setItem(storageKey(matchId), key);
        history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    return sessionStorage.getItem(storageKey(matchId));
}

export function runAi(socket, matchId, key) {
    const worker = new Worker('/ai-processor/ai-worker.js', { type: 'module' });
    let turn = null; // the last one asked for: { seq, plan }, no plan while thinking

    const answer = () => socket.emit('ai:move', { matchId, ...turn });
    worker.onmessage = ({ data }) => {
        if (data.requestId !== turn?.seq) return;
        turn.plan = data.plan;
        answer();
    };
    socket.on('ai:your_turn', ({ seq, level, snapshot }) => {
        if (turn?.seq === seq) {
            // Asked again after a lost connection
            if (turn.plan !== undefined) answer();
            return;
        }
        turn = { seq };
        worker.postMessage({ type: 'plan', requestId: seq, level, snapshot });
    });

    const warn = event => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return {
        offer: () => socket.emit('ai:offer', { matchId, key }),
        stop() {
            worker.terminate();
            window.removeEventListener('beforeunload', warn);
        }
    };
}
