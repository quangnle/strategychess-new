import { parentPort } from 'worker_threads';
import { SearchState } from './search/search-state.js';
import { Minimax } from './search/minimax.js';
import { moveToPlan } from './search/index.js';

let engine = null;

parentPort.on('message', (msg) => {
    if (!msg || msg.type !== 'search') return;

    try {
        if (!engine) engine = new Minimax({ ttBits: msg.ttBits ?? 18 });
        const state = new SearchState(msg.snapshot);
        const result = engine.search(state, {
            timeMs: msg.timeMs ?? 1000,
            maxDepth: msg.maxDepth ?? 32
        });
        parentPort.postMessage({
            type: 'result',
            requestId: msg.requestId,
            plan: moveToPlan(state, result.move)
        });
    } catch (error) {
        parentPort.postMessage({
            type: 'error',
            requestId: msg.requestId,
            message: error && error.message ? error.message : String(error)
        });
    }
});
