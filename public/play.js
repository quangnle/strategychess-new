import { UNIT_TYPES } from '../core-logic/definitions.js';
import { t, initI18n } from './i18n.js';
import { showDialog, showToast, showMpHelp, turnReasonText } from './battle-ui.js';
import { rememberReplay } from './replay-recorder.js';

// Multiplayer game client - chỉ render và gửi actions, không xử lý game logic
let gameSocket = null;
let chatSocket = null;
let currentUser = null;
let currentMatch = null;
let gameState = null;
let battleGraphics = null;
let opponent = null;

// Game timing
let gameStartTime = null;
let gameTimer = null;

// Initialize everything after DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    initI18n();
    window.addEventListener('sc:lang', () => {
        updateTeamPanels();
        updatePlayerInfo();
        updateTurnReason();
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
    
    // Initialize chat
    initializeChat();
});

// Initialize multiplayer game connection
function initializeGame(matchId) {
    console.log('🔌 Connecting to game server for match:', matchId);
    
    // Get user info from localStorage
    const lobbyUserData = localStorage.getItem('lobbyUser');
    if (!lobbyUserData) {
        showError(t('lobby.noUser'));
        setTimeout(() => window.location.href = 'index.html', 2000);
        return;
    }
    
    const lobbyUser = JSON.parse(lobbyUserData);
    console.log('🐛 DEBUG AUTHENTICATION - lobbyUser from localStorage:', {
        userId: lobbyUser.userId,
        username: lobbyUser.username,
        matchId: matchId,
        timestamp: new Date().toISOString()
    });
    
    // Connect to game namespace
    gameSocket = io('/game');
    
    // Connection handlers
    gameSocket.on('connect', () => {
        console.log('✅ Connected to game server');
        
        // Authenticate first
        gameSocket.emit('game:authenticate', {
            userId: lobbyUser.userId,
            username: lobbyUser.username
        });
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
        
        console.log('🐛 DEBUG AUTHENTICATION - game:joined playerInfo:', {
            playerInfo: data.playerInfo,
            matchId: data.matchId,
            timestamp: new Date().toISOString()
        });
        
        currentMatch = data;
        currentUser = data.playerInfo;
        gameState = data.gameState;
        
        // Find opponent
        opponent = (data.players || []).find(p => p.userId !== currentUser.userId) || null;
        rememberReplay(data.matchId);
        
        updatePlayerInfo();
        hideLoadingOverlay();
        hideConnectionLostModal();
        hideOpponentAway();
        if (data.opponentAwayMs > 0) showOpponentAway(data.opponentAwayMs);
        
        // Initialize battle graphics
        initializeBattleGraphics(data.matchInfo);
        
        // Update skip turn button after graphics are ready
        setTimeout(() => updateEndTurnButton(), 100);
        
        // Start game timer
        startGameTimer();
    });
    
    // Game state updates
    gameSocket.on('game:state', (data) => {
        console.log('🔄 Game state updated:', data);
        
        // 🔍 DEBUG: Check movement points data from server
        console.log('🔍 DEBUG Movement Points from Server:', {
            team1MovementPoints: data.gameState?.team1MovementPoints,
            team2MovementPoints: data.gameState?.team2MovementPoints,
            hasGameBoard: !!data.gameState?.gameBoard
        });
        
        if (data.gameState?.gameBoard) {
            const gameLogic = data.gameState.gameBoard;
            console.log('🔍 DEBUG Movement Points Data:', {
                hasGameLogic: !!gameLogic,
                hasCalculateMethod: !!gameLogic._calculateTeamMovementPoint,
                alreadyEndedTurnUnits: gameLogic.alreadyEndedTurnUnits?.length || 0,
                currentTurnTeamId: gameLogic.currentTurnTeamId,
                team1Id: gameLogic.matchInfo?.team1?.teamId,
                team2Id: gameLogic.matchInfo?.team2?.teamId,
                team1Units: gameLogic.matchInfo?.team1?.units?.length || 0,
                team2Units: gameLogic.matchInfo?.team2?.units?.length || 0
            });
            
            // Try to calculate movement points manually
            if (gameLogic.matchInfo) {
                try {
                    console.log('🔍 Manual Movement Points Calculation:');
                    [gameLogic.matchInfo.team1, gameLogic.matchInfo.team2].forEach(team => {
                        if (team) {
                            const aliveUnits = team.units.filter(u => u.hp > 0 && u.name !== "Base");
                            const endedUnits = gameLogic.alreadyEndedTurnUnits || [];
                            const notYetEndedUnits = aliveUnits.filter(u => 
                                !endedUnits.some(endedUnit => endedUnit.id === u.id)
                            );
                            const totalMovement = notYetEndedUnits.reduce((sum, unit) => sum + unit.speed, 0);
                            console.log(`   Team ${team.teamId}: ${totalMovement} points (${notYetEndedUnits.length}/${aliveUnits.length} units available)`);
                        }
                    });
                } catch (error) {
                    console.error('❌ Error calculating movement points:', error);
                }
            }
        }
        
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
        console.log('🔍 DEBUG: data.actionDetails =', data.actionDetails);
        console.log('🔍 DEBUG: data.result =', data.result);
        console.log('🔄 Updating game state from action result');
        
        // 🔍 DEBUG: Check if movement points changed after action
        console.log('🔍 DEBUG Movement Points After Action:', {
            action: data.action,
            result: data.result,
            team1MovementPoints: data.gameState?.team1MovementPoints,
            team2MovementPoints: data.gameState?.team2MovementPoints
        });
        
        if (data.gameState?.gameBoard) {
            const gameLogic = data.gameState.gameBoard;
            console.log('🔍 DEBUG GameLogic After Action:', {
                alreadyEndedTurnUnits: gameLogic.alreadyEndedTurnUnits?.length || 0,
                currentTurnTeamId: gameLogic.currentTurnTeamId
            });
        }
        
        // Update game state
        if (data.gameState) {
            gameState = data.gameState;
            updateGameDisplay();
        }
        
        // Show action in game log
        addGameLog(formatActionLog(data));
        
        // Update battle graphics if available
        if (battleGraphics) {
            // Process action visualization BEFORE updating game state
            // to avoid clearing arrows during turn change detection
            if (data.actionDetails && data.result) {
                console.log('🎯 PLAY.JS: Received actionDetails:', {
                    type: data.actionDetails.type,
                    hasArrowData: !!data.actionDetails.arrowData,
                    arrowCount: data.actionDetails.arrowData ? data.actionDetails.arrowData.length : 0,
                    fullActionDetails: data.actionDetails
                });
                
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
    gameSocket.on('game:action_error', (data) => {
        console.error('❌ Action error:', data);
        showError(t('play.actionFailed', { msg: data.error || data.message }));
    });
    
    // Game ended
    gameSocket.on('game:ended', (data) => {
        console.log('🏁 Game ended:', data);
        hideOpponentAway();
        showGameOverModal(data);
        stopGameTimer();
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

        const origSelect = battleGraphics.selectUnit.bind(battleGraphics);
        battleGraphics.selectUnit = (unit) => {
            origSelect(unit);
            updateTeamPanels();
        };
        
        // Initial game state update
        if (gameState) {
            battleGraphics.updateGameState(gameState);
        }
        updateTeamPanels();
        updateTurnReason();
        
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
    document.getElementById('turn-reason')?.addEventListener('click', showMpHelp);
    document.getElementById('watch-replay-btn')?.addEventListener('click', () => {
        if (currentMatch) window.location.href = `replay.html?id=${encodeURIComponent(currentMatch.matchId)}`;
    });
    const leaveGameBtn = document.getElementById('leave-game-btn');
    if (leaveGameBtn) {
        leaveGameBtn.addEventListener('click', confirmLeave);
    }
    const headerBack = document.getElementById('header-back-home');
    if (headerBack) {
        headerBack.addEventListener('click', confirmLeave);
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
    
    // Mobile chat toggle
    const mobileChatToggle = document.getElementById('mobile-chat-toggle');
    const mobileChatPanel = document.getElementById('mobile-chat-panel');
    const closeMobileChat = document.getElementById('close-mobile-chat');
    
    if (mobileChatToggle && mobileChatPanel) {
        mobileChatToggle.addEventListener('click', () => {
            mobileChatPanel.classList.toggle('hidden');
        });
    }
    
    if (closeMobileChat && mobileChatPanel) {
        closeMobileChat.addEventListener('click', () => {
            mobileChatPanel.classList.add('hidden');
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

// Initialize chat functionality
function initializeChat() {
    console.log('💬 Initializing chat...');
    
    // Connect to chat namespace
    chatSocket = io('/chat');
    
    // Chat UI elements
    const chatInput = document.getElementById('chat-input');
    const sendButton = document.getElementById('send-message');
    const chatMessages = document.getElementById('chat-messages');
    
    // Mobile chat elements
    const mobileChatInput = document.getElementById('mobile-chat-input');
    const mobileSendButton = document.getElementById('mobile-send-message');
    const mobileChatMessages = document.getElementById('mobile-chat-messages');
    
    // Send message function
    function sendMessage(input) {
        const message = input.value.trim();
        if (message && chatSocket) {
            chatSocket.emit('chat:message', { message });
            input.value = '';
        }
    }
    
    // Desktop chat handlers
    if (sendButton && chatInput) {
        sendButton.addEventListener('click', () => sendMessage(chatInput));
        chatInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                sendMessage(chatInput);
            }
        });
    }
    
    // Mobile chat handlers
    if (mobileSendButton && mobileChatInput) {
        mobileSendButton.addEventListener('click', () => sendMessage(mobileChatInput));
        mobileChatInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                sendMessage(mobileChatInput);
            }
        });
    }
    
    // Chat socket events
    chatSocket.on('connect', () => {
        console.log('💬 Connected to chat server');
    });
    
    chatSocket.on('user:connected', (data) => {
        console.log('👤 Chat user connected:', data);
    });
    
    chatSocket.on('chat:message', (message) => {
        addChatMessage(message);
    });
    
    chatSocket.on('chat:messages', (messages) => {
        if (chatMessages) chatMessages.innerHTML = '';
        if (mobileChatMessages) mobileChatMessages.innerHTML = '';
        messages.forEach(message => addChatMessage(message));
    });
    
    chatSocket.on('error', (error) => {
        console.error('💬 Chat error:', error);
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
function updatePlayerInfo() {
    // Update player username
    const playerUsernameElement = document.getElementById('player-username');
    if (playerUsernameElement && currentUser) {
        playerUsernameElement.textContent = currentUser.username;
    }
    
    // Update opponent username
    const opponentUsernameElement = document.getElementById('opponent-username');
    if (opponentUsernameElement && opponent) {
        opponentUsernameElement.textContent = opponent.username;
    }
}

function updateGameDisplay() {
    if (!gameState) return;
    
    // Update round info
    const roundElement = document.getElementById('round-number');
    if (roundElement) {
        roundElement.textContent = gameState.turnNumber || 0;
    }
    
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
    el.textContent = gameLogic.isGameEnd() !== 0 ? '' :
        turnReasonText(gameLogic, mine ? t('play.youName') : (opponent?.username || t('play.oppName')));
}


function unitPortraitMp(unit, asPlayer) {
    const def = UNIT_TYPES && UNIT_TYPES[unit.armyType || unit.name];
    const color = asPlayer ? 'blue' : 'red';
    if (def && def[`image_${color}`]) return def[`image_${color}`];
    return '';
}

function effectBadgesHtml(unit) {
    if (!unit || !unit.effects) return '';
    const parts = [];
    if (unit.effects.find(e => e.name === 'lock' && (e.duration === undefined || e.duration > 0))) {
        parts.push(`<span class="text-[9px] bg-purple-800 text-purple-100 px-1 rounded">${t('ai.lock')}</span>`);
    }
    if (unit.effects.some(e => e.name === 'adjacent penalty')) {
        parts.push(`<span class="text-[9px] bg-red-800 text-red-100 px-1 rounded">${t('ai.noAttack')}</span>`);
    }
    if (unit.effects.find(e => e.name === 'dash' && (e.duration === undefined || e.duration > 0))) {
        parts.push(`<span class="text-[9px] bg-sky-800 text-sky-100 px-1 rounded">${t('ai.dash')}</span>`);
    }
    return parts.length ? `<span class="inline-flex gap-0.5">${parts.join('')}</span>` : '';
}

function fillTeamUnitList(containerId, team, isPlayerTeam) {
    const list = document.getElementById(containerId);
    if (!list || !team) return;
    list.innerHTML = '';
    const gl = battleGraphics && battleGraphics.gameLogic;
    (team.units || []).filter(u => u.hp > 0).forEach(unit => {
        const row = document.createElement('button');
        row.type = 'button';
        const selected = battleGraphics && battleGraphics.selectedUnit && battleGraphics.selectedUnit.id === unit.id;
        row.className = `w-full flex items-center gap-2 rounded px-1.5 py-1 text-left text-xs ${selected ? 'bg-yellow-700/50 ring-1 ring-yellow-400' : 'hover:bg-gray-700'}`;
        const img = unitPortraitMp(unit, isPlayerTeam);
        const maxHp = UNIT_TYPES && UNIT_TYPES[unit.name] ? UNIT_TYPES[unit.name].hp : unit.hp;
        row.innerHTML = `
            ${img ? `<img src="${img}" alt="" class="w-7 h-7 flex-shrink-0">` : ''}
            <div class="min-w-0 flex-1">
                <div class="truncate flex items-center gap-1">${unit.name} ${effectBadgesHtml(unit)}</div>
                <div class="text-[10px] text-gray-400">HP ${unit.hp}/${maxHp}</div>
            </div>
        `;
        row.addEventListener('click', () => {
            if (!battleGraphics || unit.name === 'Base') return;
            if (battleGraphics.canSelectUnit(unit)) battleGraphics.selectUnit(unit);
        });
        list.appendChild(row);
    });
}

function updateTeamPanels() {
    if (!battleGraphics || !battleGraphics.gameLogic || !battleGraphics.gameLogic.matchInfo) return;
    const mi = battleGraphics.gameLogic.matchInfo;
    const playerTeamId = battleGraphics.playerTeam;
    const playerTeam = mi.team1.teamId === playerTeamId ? mi.team1 : mi.team2;
    const oppTeam = mi.team1.teamId === playerTeamId ? mi.team2 : mi.team1;
    fillTeamUnitList('player-team-units', playerTeam, true);
    fillTeamUnitList('opponent-team-units', oppTeam, false);

    const selected = battleGraphics.selectedUnit;
    const mobileCurrent = document.getElementById('mobile-current-unit');
    const selectedInfo = document.getElementById('selected-unit-info');
    const currentHtml = selected
        ? `<div class="flex items-center gap-2">${unitPortraitMp(selected, selected.teamId === playerTeamId) ? `<img src="${unitPortraitMp(selected, selected.teamId === playerTeamId)}" class="w-8 h-8">` : ''}<div><div class="font-semibold text-sm">${selected.name} ${effectBadgesHtml(selected)}</div><div class="text-xs text-gray-300">HP ${selected.hp}</div></div></div>`
        : `<div class="text-xs text-gray-500">${t('play.noUnit')}</div>`;
    if (mobileCurrent) mobileCurrent.innerHTML = currentHtml;
    if (selectedInfo) selectedInfo.innerHTML = selected ? `${selected.name} HP ${selected.hp}` : '';

    const bar = document.getElementById('mobile-roster');
    if (!bar) return;
    bar.innerHTML = '';
    [playerTeam, oppTeam].forEach((team, idx) => {
        (team.units || []).filter(u => u.hp > 0 && u.name !== 'Base').forEach(unit => {
            const btn = document.createElement('button');
            btn.type = 'button';
            const selectedNow = battleGraphics.selectedUnit && battleGraphics.selectedUnit.id === unit.id;
            btn.className = `flex-shrink-0 rounded p-0.5 ${selectedNow ? 'ring-2 ring-yellow-400' : ''}`;
            const img = unitPortraitMp(unit, idx === 0);
            const ring = idx === 0 ? 'border-blue-500' : 'border-red-500';
            btn.innerHTML = `<img src="${img}" alt="${unit.name}" class="w-9 h-9 border ${ring} rounded">`;
            btn.addEventListener('click', () => {
                if (battleGraphics.canSelectUnit(unit)) battleGraphics.selectUnit(unit);
            });
            bar.appendChild(btn);
        });
    });
}

function isMyTurn() {
    return !!(battleGraphics && battleGraphics.gameLogic && currentUser) &&
        battleGraphics.gameLogic.currentTurnTeamId === battleGraphics.playerTeam;
}

function updateEndTurnButton() {
    const skipTurnBtn = document.getElementById('skip-turn-btn');
    const myTurn = isMyTurn();
    
    console.log('🔍 DEBUG Skip Turn Button:', {
        hasSkipBtn: !!skipTurnBtn,
        hasGameLogic: !!battleGraphics?.gameLogic,
        currentTurnTeamId: battleGraphics?.gameLogic?.currentTurnTeamId,
        playerTeam: battleGraphics?.playerTeam,
        isMyTurn: myTurn
    });
    
    // Show Skip Turn button only when it's player's turn
    if (skipTurnBtn) {
        if (myTurn) {
            skipTurnBtn.style.display = 'block';
        } else {
            skipTurnBtn.style.display = 'none';
        }
    }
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
    
    const timeElement = document.getElementById('game-time');
    if (timeElement) {
        timeElement.textContent = `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
    }
}

// UI helper functions
function hideLoadingOverlay() {
    const overlay = document.getElementById('loading-overlay');
    if (overlay) {
        overlay.style.display = 'none';
    }
}

function showError(message) {
    console.error('❌', message);
    showToast(message);
}

function showGameOverModal(data) {
    const modal = document.getElementById('game-over-modal');
    const resultElement = document.getElementById('game-result');
    
    if (!modal || !resultElement) return;
    
    let resultText = '';
    // Forfeits send { playerId, teamId, ... }; games played to the end send the
    // GameLogic.isGameEnd() code: 1 = blue wins, 2 = red wins, 3 = draw
    const winnerTeamId = data.winner?.teamId || { 1: 'blue', 2: 'red' }[data.winner];
    if (winnerTeamId) {
        const isWinner = winnerTeamId === (currentUser.teamId || 'blue');
        
        // Determine win reason
        let winReasonText = '';
        if (data.reason === 'opponent_disconnected') {
            winReasonText = isWinner ? t('play.oppDisc') : t('play.youDisc');
        } else if (data.reason === 'opponent_left') {
            winReasonText = isWinner ? t('play.oppLeft') : t('play.youLeft');
        } else if (data.winner.reason === 'opponent_forfeit') {
            winReasonText = isWinner ? t('play.oppForfeit') : t('play.youForfeit');
        } else {
            const gameBoard = data.gameState?.gameBoard?.matchInfo;
            const loserTeam = [gameBoard?.team1, gameBoard?.team2].find(team => team && team.teamId !== winnerTeamId);
            const baseStands = loserTeam?.units.some(unit => unit.name === 'Base' && unit.hp > 0);
            winReasonText = isWinner ? t(baseStands ? 'play.wonWipe' : 'play.wonBase') : t(baseStands ? 'play.lostWipe' : 'play.lostBase');
        }
        
        resultText = `
            <div class="text-2xl font-bold ${isWinner ? 'text-green-400' : 'text-red-400'} mb-2">
                ${isWinner ? '🎉 ' + t('play.victory') : '💔 ' + t('play.defeat')}
            </div>
            <div class="text-gray-300 mb-2">
                ${winReasonText}
            </div>
        `;
    } else {
        resultText = `
            <div class="text-2xl font-bold text-yellow-400 mb-2">🤝 ${t('play.draw')}</div>
            <div class="text-gray-300">${t('play.drawBody')}</div>
        `;
    }
    
    resultElement.innerHTML = resultText;
    modal.classList.remove('hidden');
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

// Chat functions
function addChatMessage(message) {
    const chatMessages = document.getElementById('chat-messages');
    const mobileChatMessages = document.getElementById('mobile-chat-messages');
    
    const messageElement = createChatMessageElement(message);
    const mobileMessageElement = createChatMessageElement(message);
    
    if (chatMessages) {
        chatMessages.appendChild(messageElement);
        chatMessages.scrollTop = chatMessages.scrollHeight;
    }
    
    if (mobileChatMessages) {
        mobileChatMessages.appendChild(mobileMessageElement);
        mobileChatMessages.scrollTop = mobileChatMessages.scrollHeight;
    }
}

function createChatMessageElement(message) {
    const messageDiv = document.createElement('div');
    messageDiv.className = 'text-sm';
    
    const time = new Date(message.timestamp).toLocaleTimeString();
    const isOwnMessage = message.userId === currentUser?.userId;
    
    messageDiv.innerHTML = `
        <div class="flex ${isOwnMessage ? 'justify-end' : 'justify-start'}">
            <div class="max-w-xs ${isOwnMessage ? 'bg-blue-600 text-white' : 'bg-gray-700 text-gray-200'} rounded-lg px-3 py-2">
                <div class="text-xs text-gray-300 mb-1">${message.username} • ${time}</div>
                <div class="text-sm">${escapeHtml(message.message)}</div>
            </div>
        </div>
    `;
    
    return messageDiv;
}

// Game log functions
function addGameLog(message) {
    const gameLog = document.getElementById('game-log');
    if (!gameLog) return;
    
    const logEntry = document.createElement('div');
    logEntry.className = 'text-gray-300';
    
    const time = new Date().toLocaleTimeString();
    logEntry.innerHTML = `<span class="text-gray-500">[${time}]</span> ${escapeHtml(message)}`;
    
    gameLog.appendChild(logEntry);
    gameLog.scrollTop = gameLog.scrollHeight;
    
    // Keep only last 50 entries
    while (gameLog.children.length > 50) {
        gameLog.removeChild(gameLog.firstChild);
    }
}

function formatActionLog({ playerId, action, actionData }) {
    const name = playerId === currentUser.userId ? t('play.youName') : (opponent?.username || t('play.oppName'));
    const key = action === 'move_unit' ? 'move' : action;
    return t(`log.${key}`, {
        name,
        unit: actionData?.unit?.name || '',
        target: actionData?.target?.name || ''
    });
}

// Utility functions
function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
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

// Update selected unit info display  
function updateSelectedUnitInfo(unit) {
    const selectedUnitInfoElement = document.getElementById('selected-unit-info');
    if (selectedUnitInfoElement && unit) {
        selectedUnitInfoElement.innerHTML = `
            <div class="text-blue-400 font-bold">${unit.name}</div>
            <div class="text-xs">❤ ${unit.hp} · 🦵 ${unit.speed} · ⚔ ${unit.range}</div>
        `;
    } else if (selectedUnitInfoElement) {
        selectedUnitInfoElement.innerHTML = '';
    }
}

// Make updateSelectedUnitInfo available globally
window.updateSelectedUnitInfo = updateSelectedUnitInfo;

console.log('🎮 Multiplayer game client loaded successfully');