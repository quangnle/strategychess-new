import matchService from '../../services/matchService.js';
import gameManager from '../../services/gameRuntime.js';
import { findBotByToken } from '../../services/botStore.js';
import { dropReady, setReady } from '../../services/botLobby.js';
import { applyBotAction, seatOf } from '../../services/botMatchService.js';
import { publicWinner } from '../../core-logic/public-state.js';
import { publishMatchUpdate, seatBot } from '../../services/botMatchLoop.js';

const RECONNECT_GRACE_MS = Number(process.env.RECONNECT_GRACE_MS) || 60000;

class BotHandlers {
    constructor() {
        this.pendingForfeits = new Map();
    }

    handleAuth(socket, data) {
        const token = data?.token;
        const bot = findBotByToken(token);
        if (!bot) {
            socket.emit('bot:error', { error: 'Invalid bot token' });
            return;
        }
        socket.botId = bot.id;
        socket.botName = bot.name;
        socket.botToken = token;
        socket.emit('bot:authenticated', { botId: bot.id, name: bot.name });
    }

    // Wait for challenges instead of joining a known match
    handleReady(socket) {
        if (!socket.botId || !findBotByToken(socket.botToken)) {
            socket.emit('bot:error', { error: 'Not authenticated' });
            return;
        }
        setReady(socket);
    }

    handleJoin(socket, io, data) {
        try {
            if (!socket.botId) {
                socket.emit('bot:error', { error: 'Not authenticated' });
                return;
            }
            const matchId = data?.matchId;
            const match = matchService.getMatch(matchId);
            if (!match || match.kind !== 'bot') {
                socket.emit('bot:error', { error: 'Match not found' });
                return;
            }
            const game = gameManager.getGame(matchId);
            if (!game) {
                socket.emit('bot:error', { error: 'Game not found' });
                return;
            }
            const seat = seatOf(game, socket.botId);
            if (!seat) {
                socket.emit('bot:error', { error: 'This bot is not seated in the match' });
                return;
            }

            this.clearPendingForfeit(matchId, socket.botId);
            // A waiting bot plays one match after another on the same connection
            if (socket.currentMatchId && socket.currentMatchId !== matchId) {
                socket.leave(`bot_${socket.currentMatchId}`);
                socket.leave(`bot_${socket.currentMatchId}_${socket.currentSeat}`);
            }
            socket.join(`bot_${matchId}`);
            socket.join(`bot_${matchId}_${seat}`);
            socket.currentMatchId = matchId;
            socket.currentSeat = seat;
            gameManager.addPlayerToGame(matchId, socket.botId);

            const publicState = game.getPublicState(seat);
            socket.emit('bot:joined', {
                matchId,
                seat,
                seq: game.seq,
                publicState,
                legalActions: publicState.legalActions,
                yourTurn: publicState.yourTurn
            });

            seatBot(socket, matchId, seat);

            if (game.status === 'finished') {
                socket.emit('bot:ended', {
                    matchId,
                    winner: publicWinner(game.winner),
                    publicState: game.getPublicState()
                });
            }
        } catch (error) {
            socket.emit('bot:error', { error: error.message });
        }
    }

    handleAction(socket, io, data) {
        try {
            if (!socket.botId || !socket.botToken) {
                socket.emit('bot:action_error', { error: 'Not authenticated' });
                return;
            }
            const matchId = data?.matchId;
            if (!socket.currentMatchId || socket.currentMatchId !== matchId) {
                socket.emit('bot:action_error', { error: 'You are not in this match' });
                return;
            }

            const result = applyBotAction({
                token: socket.botToken,
                matchId,
                seq: data.seq,
                action: data.action,
                unitId: data.unitId,
                targetId: data.targetId,
                row: data.row,
                col: data.col
            });

            if (!result.success) {
                socket.emit('bot:action_error', { error: result.error, seq: gameManager.getGame(matchId)?.seq });
                return;
            }

            publishMatchUpdate(matchId, socket.botId, data.action, {
                unitId: data.unitId,
                targetId: data.targetId,
                row: data.row,
                col: data.col
            }, result);
        } catch (error) {
            socket.emit('bot:action_error', { error: error.message });
        }
    }

    handleDisconnect(socket, nsp) {
        try {
        dropReady(socket);
        const matchId = socket.currentMatchId;
        const botId = socket.botId;
        if (!matchId || !botId) return;

        const room = nsp.adapter?.rooms?.get(`bot_${matchId}`) || [];
        const stillConnected = [...room].some(id => nsp.sockets.get(id)?.botId === botId);
        if (stillConnected) return;

        const game = gameManager.getGame(matchId);
        if (!game || game.status !== 'active') return;

        this.clearPendingForfeit(matchId, botId);
        const timer = setTimeout(() => {
            this.pendingForfeits.delete(`${matchId}:${botId}`);
            const latest = gameManager.getGame(matchId);
            if (!latest || latest.status !== 'active') return;
            const opponent = Object.values(latest.controllers).find(({ playerId }) => playerId !== botId);
            latest.forfeitGame(opponent.playerId, 'bot_disconnected');
            publishMatchUpdate(matchId, botId, 'forfeit', {}, {
                success: true,
                result: true,
                gameState: latest.getGameState(),
                gameEnded: true,
                actionDetails: null
            });
        }, RECONNECT_GRACE_MS);

        this.pendingForfeits.set(`${matchId}:${botId}`, { timer });
        } catch (error) {
            console.error('Error handling bot disconnect:', error);
        }
    }

    clearPendingForfeit(matchId, botId) {
        const key = `${matchId}:${botId}`;
        const pending = this.pendingForfeits.get(key);
        if (!pending) return;
        clearTimeout(pending.timer);
        this.pendingForfeits.delete(key);
    }

    register(socket, io) {
        socket.on('bot:auth', (data) => this.handleAuth(socket, data));
        socket.on('bot:ready', () => this.handleReady(socket));
        socket.on('bot:join', (data) => this.handleJoin(socket, io, data));
        socket.on('bot:action', (data) => this.handleAction(socket, io, data));
    }
}

export default BotHandlers;
