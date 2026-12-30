// Durable evidence for bot-versus-bot timeouts and late refusals.
// One JSON object per line, next to the game database, so a restart does not lose it.

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import gameManager from './gameRuntime.js';
import matchService from './matchService.js';
import { botSeats } from './botMatchService.js';
import { isBotSeatConnected } from './gameBroadcast.js';
import { getTurnClockMs, peekTurnClock } from './turnClock.js';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LATE_MS = 3000;
const recentTimeouts = new Map(); // matchId -> { at, seq, team }

function incidentFile() {
    const configured = process.env.GAME_DB_PATH;
    const dir = configured?.trim() ? path.dirname(path.resolve(configured)) : path.join(projectRoot, 'data');
    return path.join(dir, 'bot-incidents.jsonl');
}

function isVersus(game) {
    return game?.kind === 'bot' && botSeats(game).length === 2;
}

function seatName(matchId, team) {
    const players = matchService.store.getMatchPlayers(matchId) || [];
    const player = players.find(entry => entry.team?.teamId === team);
    return player?.username || player?.name || team;
}

function write(entry) {
    const row = { at: new Date().toISOString(), ...entry };
    try {
        const file = incidentFile();
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.appendFileSync(file, `${JSON.stringify(row)}\n`);
    } catch (error) {
        console.error('Bot incident log failed:', error.message);
    }
    const clock = row.elapsedMs == null ? '' : ` elapsed=${row.elapsedMs} allowed=${row.allowedMs}`;
    console.log(`[bot-incident] ${row.kind} ${row.matchId} ${row.team || ''} ${row.botName || ''}${clock}`.trim());
    return row;
}

export function logVersusTimeout(matchId, result, clock) {
    const game = gameManager.getGame(matchId);
    if (!isVersus(game) || !clock) return null;

    const team = result.skip?.team || result.timeout?.team;
    if (!team) return null;
    const opponent = team === 'blue' ? 'red' : 'blue';
    const unitId = result.skip?.unitId || null;
    const elapsedMs = clock.elapsedMs;
    const allowedMs = clock.allowedMs ?? getTurnClockMs();
    const row = write({
        kind: result.gameEnded ? 'timeout_forfeit' : 'timeout',
        matchId,
        seq: clock.seq,
        team,
        botId: result.skip?.botId || null,
        botName: seatName(matchId, team),
        opponentName: seatName(matchId, opponent),
        unitId,
        connected: result.skip?.connected ?? isBotSeatConnected(matchId, team),
        count: result.timeout?.count ?? null,
        limit: result.timeout?.limit ?? null,
        armedAt: new Date(clock.armedAt).toISOString(),
        firedAt: new Date(clock.firedAt).toISOString(),
        allowedMs,
        elapsedMs,
        early: elapsedMs < allowedMs,
        ended: !!result.gameEnded
    });
    recentTimeouts.set(matchId, { at: clock.firedAt, seq: clock.seq, team });
    return row;
}

// A refused action is evidence only when it arrived after the deadline, or just
// after the server had already skipped the unit. Ordinary stale seq from a double
// send is left out.
export function logVersusRefusal(matchId, { botId, team, code, seq }) {
    if (code !== 'stale_seq' && code !== 'not_your_turn') return null;
    const game = gameManager.getGame(matchId);
    if (!isVersus(game)) return null;

    const now = Date.now();
    const clock = peekTurnClock(matchId);
    const recent = recentTimeouts.get(matchId);
    const afterDeadline = clock && now >= clock.deadline;
    const afterTimeout = recent && now - recent.at <= LATE_MS;
    if (!afterDeadline && !afterTimeout) return null;

    return write({
        kind: 'late_refusal',
        matchId,
        code,
        seq: game.seq,
        sentSeq: Number.isInteger(seq) ? seq : null,
        team: team || null,
        botId: botId || null,
        botName: team ? seatName(matchId, team) : null,
        allowedMs: getTurnClockMs(),
        elapsedMs: clock ? now - clock.armedAt : (recent ? now - recent.at + getTurnClockMs() : null),
        afterDeadline: !!afterDeadline,
        afterTimeout: !!afterTimeout,
        timeoutSeq: recent?.seq ?? clock?.seq ?? null
    });
}

export function listBotIncidents({ matchId, limit = 200 } = {}) {
    const file = incidentFile();
    if (!fs.existsSync(file)) return [];
    const rows = [];
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
        if (!line) continue;
        try {
            const row = JSON.parse(line);
            if (!matchId || row.matchId === matchId) rows.push(row);
        } catch {
            // skip a damaged line rather than hide the rest
        }
    }
    const cap = Math.max(1, Math.min(Number(limit) || 200, 1000));
    return rows.slice(-cap).reverse();
}

export function clearRecentTimeouts() {
    recentTimeouts.clear();
}
