import matchService from '../../services/matchService.js';
import gameManager from '../../services/gameRuntime.js';
import { findBotByToken } from '../../services/botStore.js';
import { applyBotAction } from '../../services/botMatchService.js';
import { publicWinner } from '../../core-logic/public-state.js';
import { markBotJoined, publishMatchUpdate } from '../../services/botMatchLoop.js';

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
            if (match.creatorId !== socket.botId) {
                socket.emit('bot:error', { error: 'This bot is not seated in the match' });
                return;
            }

            const game = gameManager.getGame(matchId);
            if (!game) {
                socket.emit('bot:error', { error: 'Game not found' });
                return;
            }

            this.clearPendingForfeit(matchId, socket.botId);
            socket.join(`bot_${matchId}`);
            socket.join(`game_${matchId}`);
            socket.currentMatchId = matchId;
            gameManager.addPlayerToGame(matchId, socket.botId);

            const publicState = game.getPublicState(match.botTeam);
            socket.emit('bot:joined', {
                matchId,
                seat: match.botTeam,
                seq: game.seq,
                publicState,
                legalActions: publicState.legalActions,
                yourTurn: publicState.yourTurn
            });

            markBotJoined(matchId);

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
            const winner = latest.forfeitGame('house_ai', 'bot_disconnected');
            latest._finishReplay(latest._replayWinner(winner));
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
        socket.on('bot:join', (data) => this.handleJoin(socket, io, data));
        socket.on('bot:action', (data) => this.handleAction(socket, io, data));
    }
}

export default BotHandlers;
