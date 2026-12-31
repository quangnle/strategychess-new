import { leaveAi, offerAi, playAiMove, sendAiStatus } from '../../services/aiSeat.js';
import matchService from '../../services/matchService.js';
import gameManager from '../../services/gameRuntime.js';
import { broadcastViewers } from '../../services/gameBroadcast.js';
import { broadcastMatchClock, readMatchClock } from '../../services/matchClock.js';
import { armPvpClock, clearPvpClock, peekPvpClock, unitSkippedByTimeout } from '../../services/pvpClock.js';
import { closeMatchChat, joinMatchChat, sendMatchChat } from '../../services/matchChat.js';
import { humanTeam, isPractice, practiceOwner } from '../../services/botMatchService.js';
import { canUndoPractice, skipHumanTimeout, undoPractice } from '../../services/practiceMatch.js';
import { afterPracticeUndo, publishMatchUpdate } from '../../services/botMatchLoop.js';

// How long a player who lost the connection (or reloaded) has to come back before forfeiting
const RECONNECT_GRACE_MS = Number(process.env.RECONNECT_GRACE_MS) || 60000;

class GameHandlers {
    constructor() {
        this.pendingForfeits = new Map(); // `${matchId}:${userId}` -> { timer, deadline }
        this.service = matchService;
        this.gameManager = gameManager;
    }

    // Handle user joining game
    handleJoinGame(socket, io, data) {
        try {
            const { matchId } = data;
            console.log(`=== GAME HANDLER: handleJoinGame called ===`);
            console.log(`MatchId: ${matchId}`);
            console.log(`Socket userId: ${socket.userId}`);
            console.log(`Socket username: ${socket.username}`);
            
            if (!socket.userId) {
                console.log('User not authenticated');
                socket.emit('error', { message: 'User not authenticated' });
                return;
            }

            const match = this.service.getMatch(matchId);
            if (!match) {
                console.error(`Match ${matchId} not found in gameHandlers`);
                console.error('Available matches:', Array.from(this.service.store.matches.keys()));
                socket.emit('error', { message: 'Match not found' });
                return;
            }

            console.log(`Match ${matchId} status: ${match.status}`);
            if (match.status !== 'in_game') {
                console.error(`Match ${matchId} is not in game phase, status: ${match.status}`);
                socket.emit('error', { message: 'Match is not in game phase' });
                return;
            }

            // Check if user is in this match
            const players = this.service.store.getMatchPlayers(matchId);
            const player = players.find(p => p.userId === socket.userId);
            if (!player) {
                socket.emit('error', { message: 'You are not in this match' });
                return;
            }

            // Join socket room for this game
            socket.join(`game_${matchId}`);
            socket.currentGameId = matchId;

            // Get or create game instance
            let gameInstance = this.gameManager.getGame(matchId);
            if (!gameInstance) {
                console.log(`Creating new game instance for match ${matchId}`);
                
                // Get teams data and create game instance
                const teamsData = this.service.getTeamsData(matchId);
                console.log(`Teams data for match ${matchId}:`, JSON.stringify(teamsData, null, 2));
                
                if (!teamsData) {
                    console.error(`Teams data not found for match ${matchId}`);
                    socket.emit('error', { message: 'Teams data not found' });
                    return;
                }
                
                try {
                    gameInstance = this.gameManager.createGame(matchId, match.name, teamsData);
                    if (!gameInstance) {
                        console.error(`Failed to create game instance for match ${matchId}`);
                        socket.emit('error', { message: 'Failed to create game instance' });
                        return;
                    }
                    console.log(`Game instance created successfully for match ${matchId}`);
                } catch (error) {
                    console.error(`Error creating game instance for match ${matchId}:`, error);
                    socket.emit('error', { message: `Failed to create game instance: ${error.message}` });
                    return;
                }
            } else {
                console.log(`Using existing game instance for match ${matchId}`);
            }

            // Back in time: cancel the pending forfeit
            this.clearPendingForfeit(matchId, socket.userId);

            // Add player to game instance
            if (gameInstance.status === 'active') {
                this.gameManager.addPlayerToGame(matchId, socket.userId);
            }

            // Get game state
            const gameState = this.gameManager.getGameState(matchId);

            // Determine player's team for perspective
            const playerTeamId = this.determinePlayerTeam(player, match);
            
            this.syncPvpClock(io, matchId);

            // Send game state to user
            socket.emit('game:joined', {
                matchId: matchId,
                matchName: match.name,
                matchInfo: gameInstance.matchInfo, // Send matchInfo for rendering
                gameState: gameState,
                players: players.map(p => ({
                    userId: p.userId,
                    username: p.username,
                    teamId: this.determinePlayerTeam(p, match)
                })),
                opponentAwayMs: this.getOpponentAwayMs(matchId, players, socket.userId),
                clock: readMatchClock(matchId),
                practice: isPractice(gameInstance),
                canUndo: canUndoPractice(gameInstance),
                playerInfo: {
                    userId: player.userId,
                    username: player.username,
                    team: player.team,
                    teamId: playerTeamId // Team ID for perspective (blue/red)
                }
            });

            // Came back after the game was decided: show the result
            if (gameInstance.status === 'finished') {
                socket.emit('game:ended', {
                    matchId: matchId,
                    winner: gameInstance.winner,
                    gameState: gameState,
                    reason: gameInstance.endReason
                });
                return;
            }

            // Notify other players
            socket.to(`game_${matchId}`).emit('game:player_joined', {
                userId: socket.userId,
                username: socket.username
            });

            console.log(`User ${socket.username} joined game for match ${matchId}`);

        } catch (error) {
            console.error('Error joining game:', error);
            socket.emit('error', { message: error.message });
        }
    }

    // Handle user leaving game
    handleLeaveGame(socket, io, data) {
        try {
            if (!socket.currentGameId) {
                return;
            }

            const matchId = socket.currentGameId;
            
            console.log(`User ${socket.username} leaving game ${matchId}`);
            
            this.clearPendingForfeit(matchId, socket.userId);
            this.forfeitIfActive(io, matchId, socket.userId, 'opponent_left');
            this.syncPvpClock(io, matchId);
            closeMatchChat(matchId);
            
            // Remove player from game instance
            this.gameManager.removePlayerFromGame(matchId, socket.userId);
            
            // Leave socket room
            socket.leave(`game_${matchId}`);
            
            // Notify other players
            socket.to(`game_${matchId}`).emit('game:player_left', {
                userId: socket.userId,
                username: socket.username
            });

            socket.currentGameId = null;
            console.log(`User ${socket.username} left game for match ${matchId}`);

        } catch (error) {
            console.error('Error leaving game:', error);
        }
    }

    // Handle game move/action
    handleGameAction(socket, io, data) {
        try {
            const { matchId, action, actionData } = data;
            
            if (!socket.userId) {
                socket.emit('error', { message: 'User not authenticated' });
                return;
            }

            if (socket.spectatingMatchId) {
                socket.emit('game:action_error', { error: 'Spectators cannot send actions' });
                return;
            }

            if (!socket.currentGameId || socket.currentGameId !== matchId) {
                socket.emit('error', { message: 'You are not in this game' });
                return;
            }

            const game = this.gameManager.getGame(matchId);
            if (isPractice(game) && !game.botJoined) {
                socket.emit('game:action_error', { error: 'The bot has not joined yet' });
                return;
            }

            // Process action through game manager
            const result = this.gameManager.processAction(matchId, socket.userId, action, actionData);
            
            if (result.success) {
                if (isPractice(game)) {
                    publishMatchUpdate(matchId, socket.userId, action, actionData, result);
                    this.syncPvpClock(io, matchId, true);
                    return;
                }
                // Broadcast action result to all players in the game
                io.to(`game_${matchId}`).emit('game:action_result', {
                    matchId: matchId,
                    action: action,
                    actionData: actionData,
                    playerId: socket.userId,
                    result: result.result,
                    gameState: result.gameState,
                    gameEnded: result.gameEnded,
                    actionDetails: result.actionDetails // ✅ CRITICAL FIX: Include actionDetails
                });
                
                
                // If game ended, notify all players
                if (result.gameEnded) {
                    const gameInstance = this.gameManager.getGame(matchId);
                    io.to(`game_${matchId}`).emit('game:ended', {
                        matchId: matchId,
                        winner: gameInstance.winner,
                        gameState: result.gameState
                    });
                    closeMatchChat(matchId);
                }
                this.syncPvpClock(io, matchId, true);

            } else {
                socket.emit('game:action_error', { error: result.error });
            }

            console.log(`Game action ${action} from ${socket.username} in match ${matchId}`);

        } catch (error) {
            console.error('Error handling game action:', error);
            socket.emit('game:action_error', { message: error.message });
        }
    }

    handleUndo(socket, io, data) {
        try {
            const matchId = data?.matchId || socket.currentGameId;
            if (!socket.userId || socket.currentGameId !== matchId) {
                socket.emit('game:action_error', { error: 'You are not in this game' });
                return;
            }
            const result = undoPractice(matchId, socket.userId);
            if (!result.success) {
                socket.emit('game:action_error', { error: result.error });
                return;
            }
            io.to(`game_${matchId}`).emit('game:undone', {
                matchId,
                gameState: result.gameState,
                canUndo: result.canUndo,
                clock: readMatchClock(matchId)
            });
            afterPracticeUndo(matchId);
            this.syncPvpClock(io, matchId, true);
        } catch (error) {
            socket.emit('game:action_error', { error: error.message });
        }
    }

    // Handle get game state request
    handleGetGameState(socket, io, data) {
        try {
            const { matchId } = data;
            
            if (!socket.userId) {
                socket.emit('error', { message: 'User not authenticated' });
                return;
            }

            const match = this.service.getMatch(matchId);
            const players = match ? this.service.store.getMatchPlayers(matchId) : [];
            const inMatch = players.some(player => player.userId === socket.userId);
            if (!inMatch && socket.spectatingMatchId !== matchId) {
                socket.emit('error', { message: 'You are not in this match' });
                return;
            }

            const gameState = this.gameManager.getGameState(matchId);
            if (!gameState) {
                socket.emit('error', { message: 'Game state not found' });
                return;
            }

            socket.emit('game:state', {
                matchId: matchId,
                gameState: gameState
            });

        } catch (error) {
            socket.emit('error', { message: error.message });
        }
    }

    // Register all game event handlers
    registerHandlers(socket, io) {
        socket.on('game:join', (data) => {
            this.handleJoinGame(socket, io, data);
        });

        socket.on('game:leave', (data) => {
            this.handleLeaveGame(socket, io, data);
        });

        socket.on('game:action', (data) => {
            this.handleGameAction(socket, io, data);
        });

        socket.on('game:undo', (data) => {
            this.handleUndo(socket, io, data);
        });

        socket.on('game:get_state', (data) => {
            this.handleGetGameState(socket, io, data);
        });

        // The page of whoever started a match against the House AI runs the AI
        socket.on('ai:offer', data => offerAi(socket, data));
        socket.on('ai:move', data => playAiMove(socket, data));

        socket.on('game:spectate', (data) => {
            this.handleSpectate(socket, io, data);
        });

        socket.on('match_chat:join', data => joinMatchChat(socket, data));
        socket.on('match_chat:send', data => sendMatchChat(socket, data));
    }

    handleSpectate(socket, io, data) {
        try {
            const { matchId } = data || {};
            if (!matchId) {
                socket.emit('error', { message: 'Match ID is required' });
                return;
            }

            const match = this.service.getMatch(matchId);
            if (!match) {
                socket.emit('error', { message: 'Match not found' });
                return;
            }
            if (match.kind !== 'bot') {
                socket.emit('error', { message: 'Spectating is only available for bot matches' });
                return;
            }
            const watching = this.gameManager.getGame(matchId);
            if (isPractice(watching) && practiceOwner(watching) !== socket.userId) {
                socket.emit('error', { message: 'This match is private' });
                return;
            }
            if (match.status !== 'in_game' && match.status !== 'finished') {
                socket.emit('error', { message: 'Match is not in game phase' });
                return;
            }

            let gameInstance = this.gameManager.getGame(matchId);
            if (!gameInstance) {
                socket.emit('error', { message: 'Game state not found' });
                return;
            }

            if (socket.spectatingMatchId && socket.spectatingMatchId !== matchId) {
                socket.leave(`game_${socket.spectatingMatchId}`);
                broadcastViewers(socket.spectatingMatchId);
            }
            socket.join(`game_${matchId}`);
            socket.spectatingMatchId = matchId;
            socket.currentGameId = null;

            const gameState = this.gameManager.getGameState(matchId);
            const players = this.service.store.getMatchPlayers(matchId);
            socket.emit('game:spectating', {
                matchId,
                matchName: match.name,
                matchInfo: gameInstance.matchInfo,
                gameState,
                publicState: gameInstance.getPublicState(),
                botJoined: !!gameInstance.botJoined,
                clock: readMatchClock(matchId),
                players: players.map(p => ({
                    userId: p.userId,
                    username: p.username,
                    teamId: p.team?.teamId || this.determinePlayerTeam(p, match)
                }))
            });
            sendAiStatus(socket, matchId);

            broadcastViewers(matchId);

            if (gameInstance.status === 'finished') {
                socket.emit('game:ended', {
                    matchId,
                    winner: gameInstance.winner,
                    gameState,
                    reason: gameInstance.endReason
                });
            }
        } catch (error) {
            console.error('Error handling spectate:', error);
            socket.emit('error', { message: error.message });
        }
    }

    // Handle socket disconnection: a reload or a network drop gets a grace period
    // before it counts as a forfeit
    handleDisconnect(socket, io) {
        try {
            leaveAi(socket);
            if (socket.spectatingMatchId) broadcastViewers(socket.spectatingMatchId);
            if (socket.currentGameId) closeMatchChat(socket.currentGameId);
            const matchId = socket.currentGameId;
            if (!matchId) return;
            const { userId, username } = socket;

            // The new socket may already be in (fast reload, second tab)
            if (this.isPlayerConnected(io, matchId, userId)) return;

            console.log(`User ${username} disconnected from game ${matchId}`);

            const gameInstance = this.gameManager.getGame(matchId);
            if (!gameInstance || gameInstance.status !== 'active') {
                this.removeDisconnectedPlayer(io, matchId, userId, username);
                return;
            }

            this.clearPendingForfeit(matchId, userId);
            const timer = setTimeout(() => {
                this.pendingForfeits.delete(`${matchId}:${userId}`);
                try {
                    this.forfeitIfActive(io, matchId, userId, 'opponent_disconnected');
                    this.removeDisconnectedPlayer(io, matchId, userId, username);
                } catch (error) {
                    console.error('Error forfeiting disconnected player:', error);
                }
            }, RECONNECT_GRACE_MS);
            this.pendingForfeits.set(`${matchId}:${userId}`, {
                timer,
                deadline: Date.now() + RECONNECT_GRACE_MS
            });

            io.to(`game_${matchId}`).emit('game:player_disconnected', {
                userId,
                username,
                graceMs: RECONNECT_GRACE_MS
            });
        } catch (error) {
            console.error('Error handling game disconnect:', error);
        }
    }

    isPlayerConnected(io, matchId, userId) {
        const socketIds = io.adapter.rooms.get(`game_${matchId}`) || [];
        return [...socketIds].some(id => io.sockets.get(id)?.userId === userId);
    }

    clearPendingForfeit(matchId, userId) {
        const key = `${matchId}:${userId}`;
        const pending = this.pendingForfeits.get(key);
        if (!pending) return;
        clearTimeout(pending.timer);
        this.pendingForfeits.delete(key);
    }

    // Time the opponent has left to reconnect, 0 when they are not away
    getOpponentAwayMs(matchId, players, userId) {
        const opponent = players.find(p => p.userId !== userId);
        const pending = opponent && this.pendingForfeits.get(`${matchId}:${opponent.userId}`);
        return pending ? Math.max(0, pending.deadline - Date.now()) : 0;
    }

    removeDisconnectedPlayer(io, matchId, userId, username) {
        this.gameManager.removePlayerFromGame(matchId, userId);
        io.to(`game_${matchId}`).emit('game:player_left', { userId, username });
    }

    // End a running game in favour of the player who is still in it
    forfeitIfActive(io, matchId, loserId, reason) {
        const gameInstance = this.gameManager.getGame(matchId);
        if (!gameInstance || gameInstance.status !== 'active') return;
        if (gameInstance.gameLogic.isGameEnd() !== 0) return;

        const remainingPlayers = gameInstance.players.filter(p => p !== loserId);
        if (remainingPlayers.length !== 1) return;

        const winnerId = remainingPlayers[0];
        const winner = gameInstance.forfeitGame(winnerId, reason);
        const winnerPlayer = this.service.store.getMatchPlayers(matchId).find(p => p.userId === winnerId);
        if (winnerPlayer) winner.username = winnerPlayer.username;

        console.log(`🏳️ Game ${matchId} ended by forfeit. Winner: ${winnerId} (${winner.username})`);
        io.to(`game_${matchId}`).emit('game:ended', {
            matchId,
            winner,
            gameState: gameInstance.getGameState(),
            reason
        });
        closeMatchChat(matchId);
        this.syncPvpClock(io, matchId);
    }

    // Keep the human think clock in step with the match
    syncPvpClock(io, matchId, restart = false) {
        const game = this.gameManager.getGame(matchId);
        if (!game || (game.kind === 'bot' && !isPractice(game))) return;
        if (game.status !== 'active') {
            clearPvpClock(matchId);
            broadcastMatchClock(matchId);
            return;
        }
        if (isPractice(game)) {
            if (game.gameLogic.currentTurnTeamId !== humanTeam(game)) {
                clearPvpClock(matchId);
                broadcastMatchClock(matchId);
                return;
            }
            if (restart || !peekPvpClock(matchId)) {
                armPvpClock(matchId, id => {
                    const skipped = skipHumanTimeout(id);
                    if (!skipped.success) {
                        this.syncPvpClock(io, id);
                        return;
                    }
                    publishMatchUpdate(id, skipped.playerId, 'end_turn', skipped.actionData, skipped);
                });
            }
            broadcastMatchClock(matchId);
            return;
        }
        // A second player joining, or a reconnect, must not give extra think time
        if (restart || !peekPvpClock(matchId)) armPvpClock(matchId, id => this.onPvpTimeout(io, id));
        broadcastMatchClock(matchId);
    }

    onPvpTimeout(io, matchId) {
        const game = this.gameManager.getGame(matchId);
        if (!game || game.status !== 'active' || game.kind === 'bot') return;
        const playerId = game.players.find(id => game.getPlayerTeam(id) === game.gameLogic.currentTurnTeamId);
        if (!playerId) return;
        const unit = unitSkippedByTimeout(game);
        const actionData = unit ? { unit: { id: unit.id }, cause: 'timeout' } : { cause: 'timeout' };
        const result = this.gameManager.processAction(matchId, playerId, 'end_turn', actionData);
        if (!result.success) {
            this.syncPvpClock(io, matchId);
            return;
        }
        io.to(`game_${matchId}`).emit('game:action_result', {
            matchId,
            action: 'end_turn',
            actionData,
            playerId,
            result: result.result,
            gameState: result.gameState,
            gameEnded: result.gameEnded,
            actionDetails: result.actionDetails
        });
        if (result.gameEnded) {
            io.to(`game_${matchId}`).emit('game:ended', {
                matchId,
                winner: game.winner,
                gameState: result.gameState
            });
            closeMatchChat(matchId);
        }
        this.syncPvpClock(io, matchId, true);
    }
    
    // Determine player's team for perspective rendering
    determinePlayerTeam(player, match) {
        // Get all players in the match
        const players = this.service.store.getMatchPlayers(match.id);
        
        console.log(`🐛 DEBUG determinePlayerTeam for ${player.username} (${player.userId}):`);
        console.log(`  - players.length: ${players.length}`);
        console.log(`  - players:`, players.map(p => ({ userId: p.userId, username: p.username, joinedAt: p.joinedAt })));
        
        if (player?.team?.teamId === 'blue' || player?.team?.teamId === 'red') {
            return player.team.teamId;
        }

        // If there are exactly 2 players, assign teams based on order
        if (players.length === 2) {
            const sortedPlayers = players.sort((a, b) => a.joinedAt - b.joinedAt);
            
            console.log(`  - sortedPlayers:`, sortedPlayers.map(p => ({ userId: p.userId, username: p.username, joinedAt: p.joinedAt })));
            
            // First player gets blue team, second gets red team
            if (player.userId === sortedPlayers[0].userId) {
                console.log(`  - RESULT: blue (first player)`);
                return 'blue';
            } else {
                console.log(`  - RESULT: red (second player)`);
                return 'red';
            }
        }
        
        console.log(`  - FALLBACK: blue (players.length = ${players.length})`);
        // Default fallback
        return 'blue';
    }
}

export default GameHandlers;