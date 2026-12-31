import { t, initI18n } from './i18n.js';
import { showDialog, showToast, showMpHelp, turnReasonText } from './battle-ui.js';
import { rememberReplay } from './replay-recorder.js';
import { initMatchChat } from './chat.js';
import { escapeHtml, roundLabel } from './ui.js';
import { addLogLine, clearLog, hideResultScreen, renderTeam, renderUnitCard, setupNotes, showResultScreen } from './battle-panels.js';
import { createThinkClock } from './think-clock.js';

// Multiplayer game client - chỉ render và gửi actions, không xử lý game logic
let gameSocket = null;
let currentUser = null;
let currentMatch = null;
let gameState = null;
let battleGraphics = null;
let opponent = null;
let gameResult = null; // set when the match is over
let practice = false;
let canUndo = false;
let closeNotes = () => {};
const thinkClock = createThinkClock(document.getElementById('think-clock'));

// Game timing
let gameStartTime = null;
let gameTimer = null;

// Initialize everything after DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    initI18n();
    window.addEventListener('sc:lang', () => {
        updateTeamPanels();
        updateTurnReason();
        thinkClock.paint();
        if (!battleGraphics?.selectedUnit) updateActionInfo(t(isMyTurn() ? 'play.selectHint' : 'play.oppTurnHint'));
    });
    console.log('🎮 Initializing multiplayer game...');
    
    // Get match ID from URL parameters
    const urlParams = new URLSearchParams(window.location.search);
    const matchId = urlParams.get('matchId');
    
    if (!matchId) {
        showError(t('lobby.noMatch'));
        setTimeout(() => window.location.href = 'index.html', 2000);
        return;
    }

    // Initialize game
    initializeGame(matchId);
    
    // Initialize UI event handlers
    initializeEventHandlers();
    
    initMatchChat(matchId);
});

// Initialize multiplayer game connection
function initializeGame(matchId) {
    console.log('🔌 Connecting to game server for match:', matchId);
    
    // Connect to game namespace
    gameSocket = io('/game');
    
    // Connection handlers
    gameSocket.on('connect', () => {
        console.log('✅ Connected to game server');
        
        // Authenticate first: the server knows who we are from the session cookie
        gameSocket.emit('game:authenticate');
    });
    
    gameSocket.on('disconnect', () => {
        console.log('❌ Disconnected from game server');
        showConnectionLostModal();
    });
    
    // Authentication
    gameSocket.on('game:authenticated', (data) => {
        console.log('🔐 Authenticated with game server:', data);
        
        // Join the game
        setTimeout(() => {
            gameSocket.emit('game:join', { matchId: matchId });
        }, 500);
    });
    
    // Game join response
    gameSocket.on('game:joined', (data) => {
        console.log('🎯 Joined game successfully:', data);
        
        currentMatch = data;
        currentUser = data.playerInfo;
        gameState = data.gameState;
        
        // Find opponent
        opponent = (data.players || []).find(p => p.userId !== currentUser.userId) || null;
        rememberReplay(data.matchId);
        
        hideLoadingOverlay();
        hideConnectionLostModal();
        hideOpponentAway();
        if (data.opponentAwayMs > 0) showOpponentAway(data.opponentAwayMs);
        thinkClock.set(data.clock);
        practice = !!data.practice;
        canUndo = !!data.canUndo;
        updateUndoButton();
        
        // Initialize battle graphics
        initializeBattleGraphics(data.matchInfo);
        
        // Update skip turn button after graphics are ready
        setTimeout(() => updateEndTurnButton(), 100);
        
        // Start game timer
        startGameTimer();
    });
    
    gameSocket.on('game:clock', ({ clock }) => thinkClock.set(clock));

    // Game state updates
    gameSocket.on('game:state', (data) => {
        console.log('🔄 Game state updated:', data);
        
        gameState = data.gameState;
        
        // Update battle graphics
        if (battleGraphics) {
            battleGraphics.updateGameState(data.gameState);
        }
        
        updateGameDisplay();
        updateEndTurnButton();
    });
    
    // Action results
    gameSocket.on('game:action_result', (data) => {
        console.log('⚡ Action result received:', data);
// Update game state
        if (data.gameState) {
            gameState = data.gameState;
            updateGameDisplay();
        }
        if (practice) {
            canUndo = !!data.canUndo;
            updateUndoButton();
        }
        
        // Show action in game log
        logAction(data);
        
        // Update battle graphics if available
        if (battleGraphics) {
            // Process action visualization BEFORE updating game state
            // to avoid clearing arrows during turn change detection
            if (data.actionDetails && data.result) {
                // 🔧 CRITICAL FIX: Clear old arrows BEFORE adding new ones
                // This ensures every new action gets fresh arrow visualization
                battleGraphics.clearActionArrows();
                battleGraphics.addActionVisualization(data.actionDetails);
                if ((data.actionDetails.type === 'move_unit' || data.actionDetails.type === 'move') && battleGraphics.captureMoveAnimation) {
                    battleGraphics.captureMoveAnimation(data.actionDetails);
                }
                if (data.actionDetails.type === 'attack' && battleGraphics.captureAttackAnimation) {
                    battleGraphics.captureAttackAnimation(data.actionDetails);
                }
            } else {
                console.warn('🎯 PLAY.JS: No actionDetails or result failed:', { 
                    hasActionDetails: !!data.actionDetails, 
                    result: data.result 
                });
            }
            
            battleGraphics.updateGameState(data.gameState);
            if (battleGraphics.playPendingMoveAnimation) battleGraphics.playPendingMoveAnimation();
            if (battleGraphics.playPendingAttackAnimation) battleGraphics.playPendingAttackAnimation();
            
            // Update skip turn button after game state changes
            updateEndTurnButton();
            updateUndoButton();
            updateTurnReason();
            updateTeamPanels();
            
            // 🎯 CRITICAL: Sau move, check và update highlights cho available actions
            if (data.action === 'move_unit' && data.result === true) {
                console.log('🎯 Move successful, checking for available actions...');
                // Đảm bảo unit vẫn selected và update highlights
                if (battleGraphics.selectedUnit && 
                    battleGraphics.gameLogic && 
                    battleGraphics.gameLogic.currentTurnTeamId === battleGraphics.playerTeam) {
                    
                    console.log('🔄 Updating highlights after successful move');
                    battleGraphics.updateHighlights();
                    
                    // Update UI info
                    if (window.updateActionInfo) {
                        const hasActions = battleGraphics.hasAvailableActionsForSelectedUnit();
                        if (hasActions) {
                            window.updateActionInfo(t('play.chooseTarget'));
                        } else {
                            window.updateActionInfo('');
                        }
                    }
                }
            }
        }
    });
    
    // Action errors
    gameSocket.on('game:undone', (data) => {
        if (data.gameState) {
            gameState = data.gameState;
            if (battleGraphics) battleGraphics.updateGameState(data.gameState);
        }
        canUndo = !!data.canUndo;
        thinkClock.set(data.clock);
        clearLog(document.getElementById('game-log'));
        addLogLine(document.getElementById('game-log'), escapeHtml(t('play.undone')));
        updateGameDisplay();
        updateEndTurnButton();
        updateUndoButton();
        updateTurnReason();
        updateTeamPanels();
    });

    gameSocket.on('game:action_error', (data) => {
        console.error('❌ Action error:', data);
        showError(t('play.actionFailed', { msg: data.error || data.message }));
    });
    
    // Game ended
    gameSocket.on('game:ended', (data) => {
        console.log('🏁 Game ended:', data);
        hideOpponentAway();
        thinkClock.set(null);
        canUndo = false;
        updateUndoButton();
        gameResult = data;
        stopGameTimer();
        updateGameDisplay();
        // Let the last blow land before covering the board
        setTimeout(() => showGameOver(data), 1200);
    });
    
    // Stopped by an admin, with no result
    gameSocket.on('game:cancelled', async () => {
        hideOpponentAway();
        thinkClock.set(null);
        stopGameTimer();
        gameSocket.disconnect();
        await showDialog({ title: t('play.cancelledTitle'), body: t('play.cancelledBody'), confirm: t('play.cancelledOk') });
        window.location.href = '/';
    });

    // Player joined/left
    gameSocket.on('game:player_joined', (data) => {
        hideOpponentAway();
        console.log('👥 Player joined:', data);
        addGameLog(t('log.joined', { name: data.username }));
    });
    
    gameSocket.on('game:player_disconnected', (data) => {
        showOpponentAway(data.graceMs);
    });
    
    gameSocket.on('game:player_left', (data) => {
        console.log('👋 Player left:', data);
        addGameLog(t('log.left', { name: data.username }));
    });
    
    // Error handling
    gameSocket.on('error', (error) => {
        console.error('🚫 Game error:', error);
        showError(t('chat.error', { msg: error.message || '?' }));
    });
}

// Initialize battle graphics
async function initializeBattleGraphics(matchInfo) {
    try {
        console.log('🎨 Initializing battle graphics...');
        
        // Import the multiplayer graphics module
        const graphicsModule = await import('./battle-sketch-multiplayer.js');
        const P5BattleGraphicsMultiplayer = graphicsModule.default;
        
        // Determine player's team for perspective
        const playerTeam = currentUser.teamId || 'blue';
        
        console.log('🎯 Player team for perspective:', playerTeam);
        console.log('📋 Match info for graphics:', matchInfo);
        
        // A reconnect joins again on the same page: replace the old board
        if (battleGraphics) {
            battleGraphics.destroy();
            battleGraphics = null;
        }
        
        // Create graphics instance
        battleGraphics = new P5BattleGraphicsMultiplayer(
            matchInfo, 
            gameSocket, 
            currentUser.userId,
            playerTeam
        );

        // Initial game state update
        if (gameState) {
            battleGraphics.updateGameState(gameState);
        }
        updateGameDisplay();
        updateActionInfo(t(isMyTurn() ? 'play.selectHint' : 'play.oppTurnHint'));
        
        console.log('✨ Battle graphics initialized successfully');
        
    } catch (error) {
        console.error('💥 Error initializing battle graphics:', error);
        showError(t('play.graphicsError'));
    }
}

// Initialize event handlers
function initializeEventHandlers() {
    // Skip turn button
    const skipTurnBtn = document.getElementById('skip-turn-btn');
    if (skipTurnBtn) {
        skipTurnBtn.addEventListener('click', skipTurn);
    }
    document.getElementById('undo-btn')?.addEventListener('click', () => {
        if (!practice || !canUndo || gameResult) return;
        gameSocket.emit('game:undo', { matchId: currentMatch.matchId });
    });
    
    // Leave game / header back
    const confirmLeave = async () => {
        const leave = await showDialog({
            title: t('play.leaveTitle'),
            body: t('play.leaveConfirm'),
            confirm: t('play.leave'),
            cancel: t('dialog.cancel'),
            danger: true
        });
        if (leave) leaveGame();
    };
    document.getElementById('turn-reason').addEventListener('click', () => {
        if (gameResult) showGameOver(gameResult);
        else showMpHelp();
    });
    document.getElementById('end-board').addEventListener('click', hideResultScreen);
    closeNotes = setupNotes();
    clearLog(document.getElementById('game-log'));
    document.getElementById('watch-replay-btn')?.addEventListener('click', () => {
        if (currentMatch) window.location.href = `replay.html?id=${encodeURIComponent(currentMatch.matchId)}`;
    });
    const leaveGameBtn = document.getElementById('leave-game-btn');
    if (leaveGameBtn) {
        leaveGameBtn.addEventListener('click', confirmLeave);
    }
    
    // Game over modal buttons
    const playAgainBtn = document.getElementById('play-again-btn');
    const backToMainBtn = document.getElementById('back-to-main-btn');
    
    if (playAgainBtn) {
        playAgainBtn.addEventListener('click', () => {
            window.location.href = 'index.html';
        });
    }
    
    if (backToMainBtn) {
        backToMainBtn.addEventListener('click', () => {
            window.location.href = 'index.html';
        });
    }
    
    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            // Clear selection or close modals
            if (battleGraphics) {
                battleGraphics.clearSelection();
            }
        } else if (e.key === 's' || e.key === 'S') {
            // Skip turn with S key, but never while typing in chat or on the opponent's turn
            if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
            if (e.target instanceof Element && e.target.closest('input, textarea, [contenteditable]')) return;
            if (!isMyTurn()) return;
            skipTurn();
        }
    });
}

// Skip with the selected unit. The server would otherwise pick one for the player.
function skipTurn() {
    if (!isMyTurn() || battleGraphics.isAnimating()) return;
    const unit = battleGraphics.gameLogic.currentTurnUnit || battleGraphics.selectedUnit;
    if (!unit) {
        showToast(t('ai.pickToEnd'));
        return;
    }
    sendGameAction('end_turn', { unit });
}

// Send game action to server
function sendGameAction(action, actionData) {
    if (!gameSocket || !currentMatch) {
        showError(t('play.notConnected'));
        return;
    }
    
    const payload = {
        matchId: currentMatch.matchId,
        action: action,
        actionData: actionData
    };
    
    console.log('📤 Sending action:', action);
    console.log('📦 Action payload:', payload);
    
    gameSocket.emit('game:action', payload);
    console.log('✅ Action emitted, waiting for server response...');
}

// Leave game
function leaveGame() {
    if (gameSocket && currentMatch) {
        gameSocket.emit('game:leave', { matchId: currentMatch.matchId });
    }
    
    // Cleanup
    stopGameTimer();
    if (battleGraphics && battleGraphics.destroy) {
        battleGraphics.destroy();
        battleGraphics = null;
    }
    
    // Redirect after a short delay
    setTimeout(() => {
        window.location.href = 'index.html';
    }, 500);
}

// Update UI functions
function updateGameDisplay() {
    if (!gameState) return;
    
    // Update team panels
    updateTeamPanels();
    
    // Update end turn button
    updateEndTurnButton();
    updateTurnReason();
}

function updateTurnReason() {
    const el = document.getElementById('turn-reason-text');
    const gameLogic = battleGraphics?.gameLogic;
    if (!el || !gameLogic) return;
    const mine = isMyTurn();
    document.getElementById('turn-reason').classList.toggle('is-foe', !mine && !gameResult);
    el.textContent = gameResult ? t('end.showResult') : gameLogic.isGameEnd() !== 0 ? t('end.gameEnd') :
        turnReasonText(gameLogic, mine ? t('play.youName') : (opponent?.username || t('play.oppName')));
}


function updateTeamPanels() {
    const gl = battleGraphics?.gameLogic;
    if (!gl?.matchInfo) return;
    const { team1, team2 } = gl.matchInfo;
    const mine = team1.teamId === battleGraphics.playerTeam ? team1 : team2;
    const theirs = mine === team1 ? team2 : team1;
    const picked = battleGraphics.selectedUnit;
    const over = !!gameResult || gl.isGameEnd() !== 0;
    const onPick = unit => {
        if (battleGraphics.canSelectUnit(unit) && isMyTurn()) battleGraphics.selectUnit(unit);
    };
    // Your own side is always drawn blue, at the bottom
    renderTeam(document.getElementById('own-team'), { gl, team: mine, color: 'blue', name: currentUser.username, note: t('play.youName'), selectedId: picked?.id, over, onPick });
    renderTeam(document.getElementById('foe-team'), { gl, team: theirs, color: 'red', name: opponent?.username || t('play.oppName'), note: t('lobby.foe'), over });
    renderUnitCard(document.getElementById('unit-card'), { unit: picked, color: 'blue', empty: t('play.noUnit') });
    document.getElementById('battle-round').textContent = roundLabel(gl.roundNo);
}

function isMyTurn() {
    return !!(battleGraphics && battleGraphics.gameLogic && currentUser) &&
        battleGraphics.gameLogic.currentTurnTeamId === battleGraphics.playerTeam;
}

function updateEndTurnButton() {
    document.getElementById('skip-turn-btn').disabled = !!gameResult || !isMyTurn();
}

function updateUndoButton() {
    const button = document.getElementById('undo-btn');
    if (!button) return;
    button.classList.toggle('hidden', !practice);
    button.disabled = !practice || !canUndo || !!gameResult;
}

// Game timer functions
function startGameTimer() {
    stopGameTimer();
    if (!gameStartTime) gameStartTime = Date.now();
    gameTimer = setInterval(updateGameTime, 1000);
}

function stopGameTimer() {
    if (gameTimer) {
        clearInterval(gameTimer);
        gameTimer = null;
    }
}

function updateGameTime() {
    if (!gameStartTime) return;
    
    const elapsed = Math.floor((Date.now() - gameStartTime) / 1000);
    const minutes = Math.floor(elapsed / 60);
    const seconds = elapsed % 60;
    
    const timeElement = document.getElementById('battle-clock');
    if (timeElement) {
        timeElement.textContent = `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
    }
}

// UI helper functions
function hideLoadingOverlay() {
    const overlay = document.getElementById('loading-overlay');
    if (overlay) {
        overlay.hidden = true;
    }
}

function showError(message) {
    console.error('❌', message);
    showToast(message);
}

function showGameOver(data) {
    closeNotes();
    const myTeamId = currentUser.teamId || 'blue';
    const matchInfo = data.gameState?.gameBoard?.matchInfo || battleGraphics?.gameLogic?.matchInfo;
    const teams = [matchInfo?.team1, matchInfo?.team2].filter(Boolean);
    // Forfeits send { playerId, teamId, ... }; games played to the end send the
    // GameLogic.isGameEnd() code: 1 = blue wins, 2 = red wins, 3 = draw
    const winnerTeamId = data.winner?.teamId || { 1: 'blue', 2: 'red' }[data.winner];
    const won = winnerTeamId === myTeamId;

    let reason = t('play.drawBody');
    if (winnerTeamId) {
        if (data.reason === 'opponent_disconnected') {
            reason = t(won ? 'play.oppDisc' : 'play.youDisc');
        } else if (data.reason === 'opponent_left') {
            reason = t(won ? 'play.oppLeft' : 'play.youLeft');
        } else if (data.winner.reason === 'opponent_forfeit') {
            reason = t(won ? 'play.oppForfeit' : 'play.youForfeit');
        } else {
            const loser = teams.find(team => team.teamId !== winnerTeamId);
            const baseStands = loser?.units.some(unit => unit.name === 'Base' && unit.hp > 0);
            reason = won ? t(baseStands ? 'play.wonWipe' : 'play.wonBase') : t(baseStands ? 'play.lostWipe' : 'play.lostBase');
        }
    }
    const names = (teams.find(team => team.teamId === myTeamId)?.units || []).map(unit => unit.name).filter(name => name !== 'Base');
    const isTroop = name => ['Ranger', 'Tanker', 'Assassin'].includes(name);
    const result = mine => (!winnerTeamId ? 'draw' : won === mine ? 'win' : 'lose');
    showResultScreen({
        title: t(!winnerTeamId ? 'play.draw' : won ? 'play.victory' : 'play.defeat'),
        tone: result(true),
        reason,
        army: { hero: names.find(name => !isTroop(name)), units: names.filter(isTroop), color: 'blue' },
        sides: [
            { name: currentUser.username, result: result(true) },
            { name: opponent?.username || t('play.oppName'), result: result(false) }
        ],
        round: battleGraphics?.gameLogic?.roundNo ?? data.gameState?.turnNumber ?? 0
    });
}

function showConnectionLostModal() {
    const modal = document.getElementById('connection-lost-modal');
    if (modal) {
        modal.classList.remove('hidden');
        
        // Try to reconnect after a delay
        setTimeout(() => {
            if (gameSocket && !gameSocket.connected) {
                gameSocket.connect();
            }
        }, 3000);
    }
}

function hideConnectionLostModal() {
    document.getElementById('connection-lost-modal')?.classList.add('hidden');
}

// Banner with a countdown while the opponent has time left to reconnect
let opponentAwayTimer = null;

function showOpponentAway(ms) {
    hideOpponentAway();
    const banner = document.getElementById('opponent-away');
    if (!banner) return;
    const deadline = Date.now() + ms;
    const render = () => {
        const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
        banner.textContent = t('play.oppAway', { n: seconds });
    };
    render();
    banner.classList.remove('hidden');
    opponentAwayTimer = setInterval(render, 1000);
}

function hideOpponentAway() {
    clearInterval(opponentAwayTimer);
    opponentAwayTimer = null;
    document.getElementById('opponent-away')?.classList.add('hidden');
}

// ---- Log

function addGameLog(message) {
    addLogLine(document.getElementById('game-log'), escapeHtml(message));
}

// "An: Ranger attacks Tanker", with the name in the colour of that side
function logAction({ playerId, action, actionData }) {
    const mine = playerId === currentUser.userId;
    const name = mine ? t('play.youName') : (opponent?.username || t('play.oppName'));
    const text = t(`log.${action === 'move_unit' ? 'move' : action}`, {
        name: '\u0001',
        unit: actionData?.unit?.name || '',
        target: actionData?.target?.name || ''
    });
    addLogLine(document.getElementById('game-log'),
        escapeHtml(text).replace('\u0001', `<b class="${mine ? 'blue' : 'red'}">${escapeHtml(name)}</b>`));
}

// Make functions available globally for P5 graphics
window.sendGameAction = sendGameAction;
window.addGameLog = addGameLog;
window.updateActionInfo = updateActionInfo;
window.currentUser = currentUser;

// Update action info display
function updateActionInfo(message) {
    const actionInfoElement = document.getElementById('action-info');
    if (actionInfoElement) {
        actionInfoElement.textContent = message;
    }
}

// The board calls this when the picked unit changes
window.updateSelectedUnitInfo = updateTeamPanels;
