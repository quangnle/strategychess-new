// Browser-side log for matches played in the page (AI / local). The server
// stores the same JSON shape it writes for PvP.

import { RULES_VERSION } from '/core-logic/definitions.js';

const MINE_KEY = 'sc_my_replays';

// Matches played on this device, newest first. There are no accounts to ask instead.
export function myReplayIds() {
    try {
        const ids = JSON.parse(localStorage.getItem(MINE_KEY));
        return Array.isArray(ids) ? ids : [];
    } catch {
        return [];
    }
}

export function rememberReplay(matchId) {
    try {
        const ids = [matchId, ...myReplayIds().filter(id => id !== matchId)].slice(0, 300);
        localStorage.setItem(MINE_KEY, JSON.stringify(ids));
    } catch { /* storage unavailable: the match is still listed under "All" */ }
}

export function winnerFromResult(result) {
    if (result === 1) return 'blue';
    if (result === 2) return 'red';
    if (result === 3) return 'draw';
    return null;
}

export function createReplayRecorder({ teams, players }) {
    const matchId = `ai_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    const record = {
        version: 1,
        rulesVersion: RULES_VERSION,
        matchId,
        source: 'ai',
        createdAt: new Date().toISOString(),
        endedAt: null,
        players: players || [],
        teams,
        actions: [],
        winner: null,
        revision: 0
    };

    rememberReplay(matchId);

    let timer = null;
    let chain = Promise.resolve();

    function post(keepalive) {
        record.revision += 1;
        const body = JSON.stringify(record);
        const send = () => fetch('/api/replays', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
            keepalive: !!keepalive
        }).catch(() => {});
        chain = chain.then(send, send);
    }

    return {
        record,
        log(entries) {
            const list = Array.isArray(entries) ? entries : [entries];
            for (const entry of list) {
                if (entry && entry.action) record.actions.push(entry);
            }
            if (timer) clearTimeout(timer);
            timer = setTimeout(() => {
                timer = null;
                post(false);
            }, 250);
        },
        finish(winner) {
            if (record.endedAt) return;
            record.winner = winner ?? null;
            record.endedAt = new Date().toISOString();
            if (timer) clearTimeout(timer);
            timer = null;
            post(true);
        },
        // Left before the end: closed without a winner
        abandon() {
            if (record.endedAt) return;
            record.endedAt = new Date().toISOString();
            this.flush(true);
        },
        // Resolves once everything sent so far has reached the server
        saved() {
            return chain;
        },
        flush(keepalive) {
            if (timer) clearTimeout(timer);
            timer = null;
            if (keepalive && typeof navigator !== 'undefined' && navigator.sendBeacon) {
                record.revision += 1;
                const blob = new Blob([JSON.stringify(record)], { type: 'application/json' });
                navigator.sendBeacon('/api/replays', blob);
                return;
            }
            post(!!keepalive);
        }
    };
}
