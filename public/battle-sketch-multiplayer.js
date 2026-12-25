// Canvas 2D Battle Graphics cho Multiplayer - chỉ render, không xử lý game logic
import { BOARD_COLS, BOARD_ROWS, UNIT_TYPES } from '/core-logic/definitions.js';
import { t } from './i18n.js';
import GameLogic from '/core-logic/game-logic.js';
import { mountCanvas, loadImages, drawImage, rgba, fillTriangle, drawHpHearts, drawActedMarker, drawBarrier, drawSquare, drawTile, drawBadges, drawBurst, drawSkull, unitHasActed, actionArrowOpacity } from './canvas-2d.js';
import { canSuicide, confirmSuicide, explainBarrier } from './battle-ui.js';
import { unitImage } from './ui.js';
import { UnitAnimator, animationImagePaths, snapshotUnit, isMeleeAttacker } from './unit-anim.js';

class BattleGraphicsMultiplayer {
    constructor(matchInfo, gameSocket, currentUserId, playerTeam, options = {}) {
        
        this.matchInfo = matchInfo;
        this.gameSocket = gameSocket;
        this.currentUserId = currentUserId;
        this.playerTeam = playerTeam; // 'blue' or 'red'
        this.spectator = !!options.spectator;
        this.spectatedUnitId = null; // unit that acted last, shown to spectators
        this.gameLogic = null; // Will be updated from server
        
        // Perspective settings - always show player team at bottom
        this.isPlayerBlue = (playerTeam === 'blue');
        
        // UI state
        this.selectedUnit = null;
        this.highlightedCells = [];
        this.actionIndicators = [];
        this.currentTurnActionArrows = [];
        this.lastTurnTeamId = null;
        
        this.layoutBoard();
        
        this.images = {};
        this.animImages = {};
        this.animator = new UnitAnimator();
        this.host = null;
        this.ctx = null;
        this.loadImages();
        this.initCanvas();
    }

    // Fit the whole board inside the container
    layoutBoard() {
        const container = document.getElementById('game-canvas-container');
        const availW = container?.clientWidth || 550;
        const availH = container?.clientHeight || 700;
        const fitW = availW / BOARD_COLS;
        const fitH = availH / BOARD_ROWS;
        this.cellWidth = Math.max(16, Math.min(fitW, fitH, 96));
        // Narrow screens have height to spare: slightly taller cells are easier to tap
        const stretch = window.innerWidth < 768 ? 1.1 : 1;
        this.cellHeight = Math.max(this.cellWidth, Math.min(this.cellWidth * stretch, fitH));
        this.cellSize = this.cellHeight;

        this.boardWidth = BOARD_COLS * this.cellWidth;
        this.boardHeight = BOARD_ROWS * this.cellHeight;
        this.offsetX = 0;
        this.offsetY = 0;
        this.canvasWidth = this.boardWidth;
        this.canvasHeight = this.boardHeight;
    }

    handleResize() {
        if (!this.host) return;
        this.layoutBoard();
        this.host.setCssSize(this.canvasWidth, this.canvasHeight);
    }

    loadImages() {
        this.imagePaths = {};
        Object.keys(UNIT_TYPES).forEach(unitType => {
            for (const color of ['blue', 'red']) this.imagePaths[`${unitType}_${color}`] = unitImage(unitType, color);
        });
    }

    initCanvas() {
        this.host = mountCanvas('game-canvas-container');
        this.ctx = this.host.ctx;
        this.host.setCssSize(this.canvasWidth, this.canvasHeight);

        this.images = loadImages(this.imagePaths);
        this.animImages = loadImages(animationImagePaths(), (images) => this.animator.setImages(images));
        this.animator.setImages(this.animImages);

        this._onPointer = (e) => {
            e.preventDefault();
            const { x, y } = this.host.eventToLocal(e);
            this.handleCanvasClick(x, y);
        };
        this.host.canvas.addEventListener('pointerdown', this._onPointer);

        this._onKey = (e) => {
            this.handleKeyPress(e.key);
        };
        window.addEventListener('keydown', this._onKey);

        // The container also changes size when the bars around it fill up, not only with the window
        this._resizeObserver = new ResizeObserver(() => this.handleResize());
        this._resizeObserver.observe(document.getElementById('game-canvas-container'));

        this.host.startLoop(() => this.draw());
    }

    destroy() {
        this._resizeObserver?.disconnect();
        if (this.host) {
            this.host.canvas.removeEventListener('pointerdown', this._onPointer);
            window.removeEventListener('keydown', this._onKey);
            this.host.destroy();
            this.host = null;
        }
        this.ctx = null;
    }

    // Update game state from server
    updateGameState(gameState) {
        
        
        if (gameState && gameState.gameBoard) {
            // Server sends gameLogic as plain object - need to recreate GameLogic instance
            const gameLogicData = gameState.gameBoard;
            
            if (gameLogicData.matchInfo) {
                // Create new GameLogic instance from server data
                this.gameLogic = new GameLogic(gameLogicData.matchInfo);
                
                // Restore state from server
                this.gameLogic.roundNo = gameLogicData.roundNo || 0;
                this.gameLogic.priorityTeamId = gameLogicData.priorityTeamId;
                this.gameLogic.alreadyEndedTurnUnits = gameLogicData.alreadyEndedTurnUnits || [];
                this.gameLogic.currentTurnUnit = gameLogicData.currentTurnUnit;
                this.gameLogic.currentTurnTeamId = gameLogicData.currentTurnTeamId;
                this.gameLogic.currentTurnActions = gameLogicData.currentTurnActions || {
                    hasMoved: false,
                    hasAttacked: false,
                    hasHealed: false,
                    hasSacrificed: false,
                    hasSuicided: false
                };
                
                // Track team changes for other purposes (no arrow clearing needed)
                if (this.lastTurnTeamId !== null && this.lastTurnTeamId !== this.gameLogic.currentTurnTeamId) {
                    console.log('🔄 Team turn changed from', this.lastTurnTeamId, 'to', this.gameLogic.currentTurnTeamId);
                    // Note: Arrow clearing now handled per-action, not per-team-change
                }
                
                this.lastTurnTeamId = this.gameLogic.currentTurnTeamId;
                
                // Clear selection in appropriate cases
                const shouldClearSelection = 
                    // Not our turn anymore
                    this.gameLogic.currentTurnTeamId !== this.playerTeam ||
                    // Selected unit has ended turn (check by ID)
                    (this.selectedUnit && this.gameLogic.alreadyEndedTurnUnits && 
                     this.gameLogic.alreadyEndedTurnUnits.some(endedUnit => endedUnit.id === this.selectedUnit.id)) ||
                    // Selected unit is dead
                    (this.selectedUnit && this.selectedUnit.hp <= 0);
                
                if (shouldClearSelection) {
            this.selectedUnit = null;
                    this.highlightedCells = [];
                    // Clear UI info
                    if (window.updateSelectedUnitInfo) window.updateSelectedUnitInfo(null);
                    if (window.updateActionInfo) window.updateActionInfo(t(this.gameLogic.currentTurnTeamId === this.playerTeam ? 'play.selectHint' : 'play.oppTurnHint'));
                } else if (this.selectedUnit) {
                    // 🎯 CRITICAL: Tìm unit với updated data từ server bằng ID
                    const allUnits = [...this.gameLogic.matchInfo.team1.units, ...this.gameLogic.matchInfo.team2.units];
                    const updatedUnit = allUnits.find(unit => unit.id === this.selectedUnit.id);
                    
                    if (updatedUnit && updatedUnit.hp > 0) {
                        // Update selected unit reference với server data (bao gồm position mới)
                        this.selectedUnit = updatedUnit;
                        // Update highlights for current selection với new position
                        this.updateHighlights();
                        // Update UI
                        if (window.updateSelectedUnitInfo) window.updateSelectedUnitInfo(updatedUnit);
                    } else {
                        // Unit đã chết hoặc không tìm thấy, clear selection
                        this.selectedUnit = null;
                        this.highlightedCells = [];
                        if (window.updateSelectedUnitInfo) window.updateSelectedUnitInfo(null);
                        if (window.updateActionInfo) window.updateActionInfo(t(this.gameLogic.currentTurnTeamId === this.playerTeam ? 'play.selectHint' : 'play.oppTurnHint'));
                    }
                }
            }
        }
    }

    // Clear current selection
    clearSelection() {
            this.selectedUnit = null;
        this.highlightedCells = [];
        
        // Clear UI info
        if (window.updateSelectedUnitInfo) {
            window.updateSelectedUnitInfo(null);
        }
        
        if (window.updateActionInfo) {
            const isMyTurn = this.gameLogic && this.gameLogic.currentTurnTeamId === this.playerTeam;
            if (isMyTurn) {
                window.updateActionInfo(t('play.selectHint'));
            } else {
                window.updateActionInfo(t('play.oppTurnHint'));
            }
        }
    }

    // Action visualization methods
    addActionVisualization(actionDetails) {
        if (!actionDetails) {
            console.warn('❌ actionDetails is null/undefined');
            return;
        }
        
        const arrows = this.createActionArrow(actionDetails);
        
        if (arrows) {
            if (Array.isArray(arrows)) {
                // Multiple arrows (e.g., suicide)
                this.currentTurnActionArrows.push(...arrows);
            } else {
                // Single arrow
                this.currentTurnActionArrows.push(arrows);
            }
        } else {
            console.warn('❌ createActionArrow returned null/undefined for:', actionDetails.type);
        }
    }

    // 🔧 PHASE 3: Death-aware arrow creation using server arrowData
    createActionArrow(details) {
        if (!details) {
            console.warn('❌ createActionArrow: details is null/undefined');
            return null;
        }

        // Use new arrowData structure from server (with death handling)
        if (details.arrowData && Array.isArray(details.arrowData)) {
            const arrows = details.arrowData.map(arrowData => this.createSingleArrow(arrowData, details));
            return arrows;
        }

        // Fallback for old format (backward compatibility)
        console.warn('⚠️ Using fallback arrow creation for:', details.type);
        return this.createLegacyArrow(details);
    }

    // Create individual arrow with death-aware styling
    createSingleArrow(arrowData, actionDetails) {
        // ✅ FIXED: Use raw server coordinates - getBoardPosition() handles perspective transformation
        const baseArrow = {
            from: arrowData.from,
            to: arrowData.to,
            metadata: {
                actionType: actionDetails.type,
                deaths: actionDetails.deaths || [],
                style: arrowData.style,
                timestamp: actionDetails.timestamp
            }
        };

        // ✅ Style-specific customization based on death analysis
        switch (arrowData.style) {
            case 'move':
                return { 
                    ...baseArrow, 
                    color: [36, 104, 196, 120], 
                    style: 'solid', 
                    width: 8 
                };
            
            case 'damage':
                return { 
                    ...baseArrow, 
                    color: [224, 52, 43, 120], 
                    style: 'solid', 
                    width: 8 
                };
            
            case 'kill':
                return { 
                    ...baseArrow, 
                    color: [190, 28, 22, 150], 
                    style: 'solid', 
                    width: 11 
                };
            
            case 'suicide_kill':
                return { 
                    ...baseArrow, 
                    color: [190, 28, 22, 150], 
                    style: 'solid', 
                    width: 11 
                };
            
            case 'suicide_damage':
                return { 
                    ...baseArrow, 
                    color: [230, 120, 20, 120], 
                    style: 'solid', 
                    width: 8 
                };
            
            case 'sacrifice':
                return { 
                    ...baseArrow, 
                    color: [214, 150, 20, 120], 
                    style: 'solid', 
                    width: 8 
                };
            
            case 'sacrifice_death':
                return { 
                    ...baseArrow, 
                    color: [150, 95, 10, 150], 
                    style: 'dashed', 
                    width: 10 
                };
            
            case 'heal':
                return { 
                    ...baseArrow, 
                    color: [63, 150, 58, 120], 
                    style: 'solid', 
                    width: 7 
                };
            
            default:
                console.warn('Unknown arrow style:', arrowData.style);
                return { 
                    ...baseArrow, 
                    color: [128, 128, 128, 120], 
                    style: 'solid', 
                    width: 6 
                };
        }
    }

    // Legacy arrow creation for backward compatibility
    createLegacyArrow(details) {
        switch(details.type) {
            case 'move':
                return {
                    from: details.fromPosition,
                    to: details.toPosition,
                    color: [36, 104, 196, 120],
                    style: 'solid',
                    width: 8,
                    metadata: { actionType: 'move', style: 'move' }
                };
                
            case 'attack':
                if (!details.attacker || !details.target) {
                    console.warn('❌ Attack arrow: Missing attacker or target');
                    return null;
                }
                
                return {
                    from: { row: details.attacker.row, col: details.attacker.col },
                    to: { row: details.target.row, col: details.target.col },
                    color: [190, 28, 22, 120],
                    style: 'solid',
                    width: 8,
                    metadata: { actionType: 'attack', style: 'damage' }
                };
                
            case 'heal':
                return {
                    from: { row: details.healer.row, col: details.healer.col },
                    to: { row: details.target.row, col: details.target.col },
                    color: [63, 150, 58, 120],
                    style: 'solid',
                    width: 7,
                    metadata: { actionType: 'heal', style: 'heal' }
                };
                
            case 'sacrifice':
                return {
                    from: { row: details.sacrificer.row, col: details.sacrificer.col },
                    to: { row: details.target.row, col: details.target.col },
                    color: [214, 150, 20, 120],
                    style: 'solid',
                    width: 8,
                    metadata: { actionType: 'sacrifice', style: 'sacrifice' }
                };
                
            case 'suicide':
                if (!details.affectedTargets || details.affectedTargets.length === 0) {
                    return null;
                }
                
                return details.affectedTargets.map(target => ({
                    from: details.suicidePosition,
                    to: { row: target.row, col: target.col },
                    color: [190, 28, 22, 120],
                    style: 'dashed',
                    width: 10,
                    metadata: { actionType: 'suicide', style: 'suicide_kill' }
                }));
                
            default:
                console.warn('Unknown legacy action type:', details.type);
                return null;
        }
    }

    clearActionArrows() {
        this.currentTurnActionArrows = [];
    }

    // Main draw function
    draw() {
        const ctx = this.ctx;
        ctx.fillStyle = '#d8a862';
        ctx.fillRect(0, 0, this.canvasWidth, this.canvasHeight);

        if (!this.gameLogic || !this.matchInfo) {
            this.drawLoadingScreen();
            return;
        }

        this._syncAnimLayout();
        this.animator.update();

        this.drawBoard();
        if (!this.animator.isBusy()) {
            this.drawBarriers();
            this.drawHighlights();
        }
        this.drawUnits();
        this.drawActionArrows();
        this.drawActionIndicators();
        this.animator.drawProjectiles(this.ctx);
    }

    _syncAnimLayout() {
        this.animator.setLayout({
            flipped: !this.isPlayerBlue,
            cellW: this.cellWidth,
            cellH: this.cellHeight,
            cellToScreen: (row, col) => this.getBoardPosition(row, col)
        });
    }

    _visualColor(unit) {
        return unit.teamId === this.playerTeam ? 'blue' : 'red';
    }

    captureMoveAnimation(actionDetails) {
        if (!this.gameLogic || !actionDetails) return;
        if (actionDetails.type !== 'move_unit' && actionDetails.type !== 'move') return;
        const arrow = actionDetails.arrowData && actionDetails.arrowData[0];
        const unitId = actionDetails.unit?.id;
        if (!unitId || !arrow?.from || !arrow?.to) return;
        const allUnits = [...this.gameLogic.matchInfo.team1.units, ...this.gameLogic.matchInfo.team2.units];
        const live = allUnits.find(unit => unit.id === unitId);
        this._pendingMoveAnim = {
            unit: snapshotUnit(live || actionDetails.unit),
            from: { row: arrow.from.row, col: arrow.from.col },
            to: { row: arrow.to.row, col: arrow.to.col }
        };
    }

    playPendingMoveAnimation() {
        const pending = this._pendingMoveAnim;
        this._pendingMoveAnim = null;
        if (!pending) return;
        this.animator.playMove(pending);
    }

    captureAttackAnimation(actionDetails) {
        if (!this.gameLogic || !actionDetails || actionDetails.type !== 'attack') return;
        const attackerId = actionDetails.unit?.id;
        const targetId = actionDetails.target?.id;
        const allUnits = [...this.gameLogic.matchInfo.team1.units, ...this.gameLogic.matchInfo.team2.units];
        const attacker = allUnits.find(unit => unit.id === attackerId);
        const target = allUnits.find(unit => unit.id === targetId);
        if (!attacker || !target) return;
        const killed = !!actionDetails.target?.wasKilled ||
            (actionDetails.deaths || []).some(death => death.unitId === target.id);
        this._pendingAttackAnim = {
            attacker: snapshotUnit(attacker),
            target: snapshotUnit(target),
            targetHpBefore: target.hp,
            targetHpAfter: killed ? 0 : Math.max(0, target.hp - 1),
            killed
        };
    }

    playPendingAttackAnimation() {
        const pending = this._pendingAttackAnim;
        this._pendingAttackAnim = null;
        if (!pending) return;
        this.animator.playAttack({
            attacker: pending.attacker,
            target: pending.target,
            targetHpAfter: pending.targetHpAfter,
            killed: pending.killed,
            melee: isMeleeAttacker(pending.attacker),
            projectile: (pending.attacker.armyType || pending.attacker.name) === 'Wizzi' ? 'bolt' : 'arrow',
            projectileColor: this._visualColor(pending.attacker) === 'blue' ? '#67e8f9' : '#fda4af'
        });
    }

    isAnimating() {
        return this.animator.isBusy();
    }

    drawLoadingScreen() {
        const ctx = this.ctx;
        ctx.fillStyle = '#3a1d0d';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '800 24px Grenze, serif';
        ctx.fillText(t('play.loading'), this.canvasWidth / 2, this.canvasHeight / 2);
    }

    drawBoard() {
        const ctx = this.ctx;
        for (let row = 0; row < BOARD_ROWS; row++) {
            for (let col = 0; col < BOARD_COLS; col++) {
                const { x, y } = this.getBoardPosition(row, col);
                drawSquare(ctx, x, y, this.cellWidth, this.cellHeight, (row + col) % 2 === 0);
            }
        }
    }

    drawBarriers() {
        if (!this.gameLogic?.matchInfo) return;
        const { team1, team2 } = this.gameLogic.matchInfo;
        [team1, team2].forEach(team => {
            const side = team.teamId === this.playerTeam ? 'blue' : 'red';
            this.gameLogic.getBarrierCells(team.teamId).forEach(cell => {
                const { x, y } = this.getBoardPosition(cell.row, cell.col);
                drawBarrier(this.ctx, x, y, this.cellWidth, this.cellHeight, cell.horizontal, side);
            });
        });
    }

    drawHighlights() {
        const ctx = this.ctx;
        this.highlightedCells.forEach((cell) => {
            const { x, y } = this.getBoardPosition(cell.row, cell.col);
            drawTile(ctx, x, y, this.cellWidth, this.cellHeight, cell.type);
        });
    }

    // 🔧 STEP 5: Enhanced action arrows with suicide explosion center
    drawActionArrows() {
        // Track suicide explosion centers to avoid duplicate drawing
        const explosionCenters = new Set();
        
        this.currentTurnActionArrows.forEach((arrow, index) => {
            if (arrow.shownAt == null) arrow.shownAt = performance.now();
            const opacity = actionArrowOpacity(arrow.shownAt);
            // ✅ Draw basic arrow
            this.drawArrow(arrow.from, arrow.to, arrow.color, arrow.style, arrow.width, opacity);
            
            // ✅ Add death effects if applicable
            if (arrow.metadata && this.shouldShowDeathEffect(arrow.metadata.style)) {
                this.drawDeathEffect(arrow.to);
            }
            
            // ✅ Draw explosion center for suicide actions
            if (arrow.metadata && arrow.metadata.actionType === 'suicide') {
                const centerKey = `${arrow.from.row},${arrow.from.col}`;
                if (!explosionCenters.has(centerKey)) {
                    explosionCenters.add(centerKey);
                    this.drawExplosionCenter(arrow.from);
                }
            }
        });
    }

    // Draw explosion center at suicide position
    drawExplosionCenter(position) {
        // ✅ PERSPECTIVE FIX: Use getBoardPosition for correct perspective transformation
        const { x, y } = this.getBoardPosition(position.row, position.col);
        const centerX = x + this.cellWidth / 2;
        const centerY = y + this.cellHeight / 2;
        
        drawBurst(this.ctx, centerX, centerY, this.cellWidth);
    }

    // Determine if arrow style represents a death
    shouldShowDeathEffect(style) {
        return ['kill', 'suicide_kill', 'sacrifice_death'].includes(style);
    }

    // 🔧 STEP 5: Enhanced death effects for suicide with explosion center
    drawDeathEffect(position) {
        // ✅ PERSPECTIVE FIX: Use getBoardPosition for correct perspective transformation
        const { x, y } = this.getBoardPosition(position.row, position.col);
        const centerX = x + this.cellWidth / 2;
        const centerY = y + this.cellHeight / 2;
        
        drawSkull(this.ctx, centerX, centerY, this.cellWidth * 0.5);
    }

    drawArrow(from, to, color, style = 'solid', width = 8, opacity = 1) {
        if (!from || !to) {
            console.warn('❌ drawArrow: Invalid from/to positions:', { from, to });
            return;
        }
        
        if (from.row === undefined || from.col === undefined || to.row === undefined || to.col === undefined) {
            console.warn('❌ drawArrow: Missing row/col in positions:', { from, to });
            return;
        }
        
        width *= this.cellWidth / 55;
        // Get screen positions
        const fromPos = this.getBoardPosition(from.row, from.col);
        const toPos = this.getBoardPosition(to.row, to.col);
        
        // Calculate center of cells
        const x1 = fromPos.x + this.cellWidth / 2;
        const y1 = fromPos.y + this.cellHeight / 2;
        const x2 = toPos.x + this.cellWidth / 2;
        const y2 = toPos.y + this.cellHeight / 2;
        
        // Don't draw arrow if from and to are the same
        if (x1 === x2 && y1 === y2) return;
        
        const ctx = this.ctx;
        ctx.strokeStyle = rgba(color[0], color[1], color[2], 210 * opacity);
        ctx.lineWidth = width;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        if (style === 'dashed') {
            this.drawDashedLine(x1, y1, x2, y2, 10, 5);
        } else {
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();
        }
        
        // Draw arrowhead
        this.drawArrowHead(x1, y1, x2, y2, color, width, opacity);
    }

    drawDashedLine(x1, y1, x2, y2, dashLength, gapLength) {
        const distance = Math.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2);
        const totalDashGap = dashLength + gapLength;
        const numDashes = Math.floor(distance / totalDashGap);
        
        const deltaX = (x2 - x1) / distance;
        const deltaY = (y2 - y1) / distance;
        
        for (let i = 0; i < numDashes; i++) {
            const startX = x1 + deltaX * i * totalDashGap;
            const startY = y1 + deltaY * i * totalDashGap;
            const endX = startX + deltaX * dashLength;
            const endY = startY + deltaY * dashLength;
            
            const ctx = this.ctx;
            ctx.beginPath();
            ctx.moveTo(startX, startY);
            ctx.lineTo(endX, endY);
            ctx.stroke();
        }
    }

    drawArrowHead(x1, y1, x2, y2, color, width, opacity = 1) {
        const angle = Math.atan2(y2 - y1, x2 - x1);
        const arrowSize = Math.max(11, width * 2.8);
        
        // Calculate arrowhead points
        const x3 = x2 - arrowSize * Math.cos(angle - Math.PI / 6);
        const y3 = y2 - arrowSize * Math.sin(angle - Math.PI / 6);
        const x4 = x2 - arrowSize * Math.cos(angle + Math.PI / 6);
        const y4 = y2 - arrowSize * Math.sin(angle + Math.PI / 6);
        
        const ctx = this.ctx;
        ctx.fillStyle = rgba(color[0], color[1], color[2], 235 * opacity);
        fillTriangle(ctx, x2, y2, x3, y3, x4, y4);
    }

    drawUnits() {
        if (!this.gameLogic || !this.gameLogic.matchInfo || !this.gameLogic.matchInfo.team1 || !this.gameLogic.matchInfo.team2) {
            return;
        }
        
        // Draw all units from both teams using updated gameLogic data
        const allUnits = [...this.gameLogic.matchInfo.team1.units, ...this.gameLogic.matchInfo.team2.units];
        
        const drawn = new Set();
        allUnits.forEach(unit => {
            if (unit.hp > 0 && unit.row >= 0 && unit.col >= 0) {
                this.drawUnit(unit);
                drawn.add(unit.id);
            } else if (this.animator.isVisible(unit)) {
                this.drawUnit(unit);
                drawn.add(unit.id);
            }
        });
        this.animator.ghostUnits().forEach(ghost => {
            if (!drawn.has(ghost.id)) this.drawUnit(ghost);
        });
    }
    
    drawUnit(unit) {
        const pose = this.animator.poseFor(unit.id);
        const row = pose ? pose.row : unit.row;
        const col = pose ? pose.col : unit.col;
        if (row == null || col == null) return;
        const { x, y } = this.getBoardPosition(row, col);
        
        // Determine unit color based on perspective
        const isPlayerUnit = (unit.teamId === this.playerTeam);
        const unitColor = isPlayerUnit ? 'blue' : 'red';
        
        const ctx = this.ctx;
        if (!this.animator.isBusy()) {
            const picked = this.selectedUnit?.id === unit.id;
            if (picked || this.canSelectUnit(unit)) drawTile(ctx, x, y, this.cellWidth, this.cellHeight, picked ? 'selected' : 'ready');
        }

        const imageKey = `${unit.armyType || unit.name}_${unitColor}`;
        const imgSize = Math.min(this.cellWidth, this.cellHeight) * 0.86;
        const imgX = x + (this.cellWidth - imgSize) / 2;
        const imgY = y + (this.cellHeight - imgSize) / 2;
        const focused = this.selectedUnit && this.selectedUnit.id === unit.id;
        const drawn = this.animator.drawUnitSprite(ctx, unit, unitColor, this.images[imageKey], imgX, imgY, imgSize, focused);
        if (!drawn && this.images[imageKey]) {
            drawImage(ctx, this.images[imageKey], imgX, imgY, imgSize, imgSize);
        }

        if (unit.hp > 0 && unitHasActed(this.gameLogic, unit)) {
            drawActedMarker(ctx, x, y, this.cellWidth, this.cellHeight);
        }
        const unitType = UNIT_TYPES[unit.name] || UNIT_TYPES[unit.armyType || unit.name];
        const maxHp = unitType ? unitType.hp : (unit.hp || 1);
        drawHpHearts(ctx, x, y, this.cellWidth, this.cellHeight, this.animator.visualHp(unit), maxHp, isPlayerUnit ? 'blue' : 'red');
        drawBadges(ctx, unit, x, y, this.cellWidth, this.cellHeight);
    }
    
    drawActionIndicators() {
        // Draw any additional action indicators here
        // For example, arrows showing recent moves
    }

    // Event handlers
    handleCanvasClick(mouseX, mouseY) {
        if (this.spectator) return;
        if (this.animator.isBusy()) return;

        // Check if it's our turn
        if (!this.gameLogic || this.gameLogic.currentTurnTeamId !== this.playerTeam) {
            //console.log('❌ Not your turn - currentTurn:', this.gameLogic?.currentTurnTeamId, 'playerTeam:', this.playerTeam);
            return;
        }
        
        // Check if click is within board
        if (mouseX < this.offsetX || mouseX > this.offsetX + this.boardWidth ||
            mouseY < this.offsetY || mouseY > this.offsetY + this.boardHeight) {
            // console.log('❌ Click outside board bounds');
            return;
        }
        
        // Convert to board coordinates
        const { row, col } = this.getLogicalPosition(mouseX, mouseY);
        
        if (row < 0 || row >= BOARD_ROWS || col < 0 || col >= BOARD_COLS) {
            // console.log('❌ Invalid board coordinates:', row, col);
            return;
        }

        // console.log(`🎯 Clicked on valid board position: (${row}, ${col})`);
        
        // Find unit at clicked position
        const clickedUnit = this.getUnitAtPosition(row, col);
        // console.log('🔍 Unit at position:', clickedUnit?.name || 'none');

        if (!this.selectedUnit) {
            // Try to select a unit
            if (clickedUnit && this.canSelectUnit(clickedUnit)) {
                // console.log('✅ Selecting unit:', clickedUnit.name);
                this.selectUnit(clickedUnit);
            } else {
                console.log('❌ Cannot select unit at this position');
                if (clickedUnit) {
                    //console.log('🐛 DEBUG canSelectUnit failed for unit:', {
                    //    name: clickedUnit.name,
                    //    teamId: clickedUnit.teamId,
                    //    playerTeam: this.playerTeam,
                    //    hasGameLogic: !!this.gameLogic,
                    //    currentTurnTeamId: this.gameLogic?.currentTurnTeamId,
                    //    alreadyEndedTurnUnits: this.gameLogic?.alreadyEndedTurnUnits?.length || 0
                    //});
                }
            }
        } else {
        // Handle action with selected unit
            // console.log('🎮 Handling action with selected unit:', this.selectedUnit.name);
            this.handleActionClick(row, col, clickedUnit);
        }
    }

    handleKeyPress(key) {
        if (key === 'Escape') {
            this.clearSelection();
        }
        // S (skip turn) is handled once, in play.js
    }

    // Helper functions
    getBoardPosition(row, col) {
        // Convert logical board position to screen coordinates
        // Apply perspective transformation here
        let displayRow = row;
        let displayCol = col;
        
        // If player is red team, flip the board so player team appears at bottom
        if (!this.isPlayerBlue) {
            displayRow = BOARD_ROWS - 1 - row;
            displayCol = BOARD_COLS - 1 - col;
        }
        
        return {
            x: this.offsetX + displayCol * this.cellWidth,
            y: this.offsetY + displayRow * this.cellHeight
        };
    }


    getLogicalPosition(screenX, screenY) {
        // Convert screen coordinates to logical board position
        let col = Math.floor((screenX - this.offsetX) / this.cellWidth);
        let row = Math.floor((screenY - this.offsetY) / this.cellHeight);
        
        // Apply reverse perspective transformation
        if (!this.isPlayerBlue) {
            row = BOARD_ROWS - 1 - row;
            col = BOARD_COLS - 1 - col;
        }
        
        return { row, col };
    }

    getUnitAtPosition(row, col) {
        if (!this.gameLogic || !this.gameLogic.matchInfo) return null;
        
        // Use gameLogic.matchInfo to get updated unit data
        const allUnits = [...this.gameLogic.matchInfo.team1.units, ...this.gameLogic.matchInfo.team2.units];
        const unit = allUnits.find(unit => 
            unit.row === row && unit.col === col && unit.hp > 0
        );
        
        return unit;
    }

    canSelectUnit(unit) {
        if (!this.gameLogic || !unit) return false;
        
        // If there's a currentTurnUnit, only allow selecting that specific unit
        if (this.gameLogic.currentTurnUnit) {
            return unit.id === this.gameLogic.currentTurnUnit.id;
        }
        
        // Original logic for when no currentTurnUnit (start of turn selection)
        // Check if unit has ended turn by ID comparison (not object reference)
        const hasEndedTurn = this.gameLogic.alreadyEndedTurnUnits && 
            this.gameLogic.alreadyEndedTurnUnits.some(endedUnit => endedUnit.id === unit.id);
        
        return unit.teamId === this.playerTeam &&
               unit.teamId === this.gameLogic.currentTurnTeamId &&
               !hasEndedTurn &&
               unit.name !== "Base" &&
               unit.hp > 0;
    }

    selectUnit(unit) {
        // console.log(`✅ Selected unit: ${unit.name}`);
        this.selectedUnit = unit;
        this.updateHighlights();
        
        // Update UI
        if (window.updateSelectedUnitInfo) {
            window.updateSelectedUnitInfo(unit);
        }
        
        if (window.updateActionInfo) {
            window.updateActionInfo(t('play.selected', { unit: unit.name }));
        }
    }

    // Check if currently selected unit has available actions
    hasAvailableActionsForSelectedUnit() {
        if (!this.selectedUnit || !this.gameLogic) return false;
        
        // Same workaround as updateHighlights for action preview
        const originalCurrentTurnUnit = this.gameLogic.currentTurnUnit;
        const isCurrentTurnUnit = this.selectedUnit.id === originalCurrentTurnUnit?.id;
        
        if (!isCurrentTurnUnit && this.selectedUnit.teamId === this.gameLogic.currentTurnTeamId) {
            this.gameLogic.currentTurnUnit = this.selectedUnit;
        }
        
        const canAttack = this.gameLogic.getAttackableTargets ? 
            this.gameLogic.getAttackableTargets(this.selectedUnit).length > 0 : false;
        const canHeal = this.gameLogic.getHealableTargets ? 
            this.gameLogic.getHealableTargets(this.selectedUnit).length > 0 : false;
        const canSacrifice = this.gameLogic.getSacrificeableTargets ? 
            this.gameLogic.getSacrificeableTargets(this.selectedUnit).length > 0 : false;
        
        // Restore original currentTurnUnit
        if (!isCurrentTurnUnit) {
            this.gameLogic.currentTurnUnit = originalCurrentTurnUnit;
        }
            
        return canAttack || canHeal || canSacrifice;
    }

    updateHighlights() {
        this.highlightedCells = [];
        
        if (!this.selectedUnit || !this.gameLogic) return;
        
        // Get ALL possible actions from game logic (theo gameplay-vn.md)
        let reachableCells = this.gameLogic.getReachableCells ? 
            this.gameLogic.getReachableCells(this.selectedUnit) : [];
        
        // 🔧 WORKAROUND: getAttackableTargets chỉ hoạt động khi unit = currentTurnUnit
        // Nếu chưa phải currentTurnUnit, tạm set để preview targets
        let attackableTargets = [];
        let healableTargets = [];
        let sacrificeableTargets = [];
        
        const originalCurrentTurnUnit = this.gameLogic.currentTurnUnit;
        const isCurrentTurnUnit = this.selectedUnit.id === originalCurrentTurnUnit?.id;
        
        if (!isCurrentTurnUnit && this.selectedUnit.teamId === this.gameLogic.currentTurnTeamId) {
            // Tạm set làm currentTurnUnit để preview actions
            this.gameLogic.currentTurnUnit = this.selectedUnit;
        }
        
        attackableTargets = this.gameLogic.getAttackableTargets ? 
            this.gameLogic.getAttackableTargets(this.selectedUnit) : [];
        healableTargets = this.gameLogic.getHealableTargets ? 
            this.gameLogic.getHealableTargets(this.selectedUnit) : [];
        sacrificeableTargets = this.gameLogic.getSacrificeableTargets ? 
            this.gameLogic.getSacrificeableTargets(this.selectedUnit) : [];
        
        // Restore original currentTurnUnit
        if (!isCurrentTurnUnit) {
            this.gameLogic.currentTurnUnit = originalCurrentTurnUnit;
        }


        // Nếu unit hiện tại đã move thì không hiển thị ô moveable
        if (this.gameLogic.currentTurnActions.hasMoved) {
            reachableCells = [];
        }
        
        // Add highlights for moveable cells (GREEN)
        reachableCells.forEach(cell => {
            this.highlightedCells.push({
                row: cell.row,
                col: cell.col,
                type: 'move'
            });
        });
        
        // Add highlights for attackable targets (RED)
        attackableTargets.forEach(target => {
            this.highlightedCells.push({
                row: target.row,
                col: target.col,
                type: 'attack'
            });
        });
        
        // Add highlights for healable targets (BLUE)
        healableTargets.forEach(target => {
            this.highlightedCells.push({
                row: target.row,
                col: target.col,
                type: 'heal'
            });
        });
        
        // Add highlights for sacrificeable targets (YELLOW)
        sacrificeableTargets.forEach(target => {
            this.highlightedCells.push({
                row: target.row,
                col: target.col,
                type: 'sacrifice'
            });
        });
    }

    async askSuicide(unit) {
        if (!await confirmSuicide(this.gameLogic, unit)) return;
        if (this.host && this.selectedUnit?.id === unit.id) this.sendAction('suicide', { unit });
    }

    handleActionClick(row, col, clickedUnit) {
        const selectedUnit = this.selectedUnit;
        
        // console.log(`🎯 Action click at (${row}, ${col}), clickedUnit:`, clickedUnit?.name || 'none');
        
        if (clickedUnit) {
            // Clicked on a unit - determine action type
            if (clickedUnit.id === selectedUnit.id) {
                if (canSuicide(selectedUnit)) this.askSuicide(selectedUnit);
                return;
            }
            
            // Check what type of action this unit can receive
            const isAttackTarget = this.isUnitInHighlights(clickedUnit, 'attack');
            const isHealTarget = this.isUnitInHighlights(clickedUnit, 'heal');
            const isSacrificeTarget = this.isUnitInHighlights(clickedUnit, 'sacrifice');
            
            if (isAttackTarget) {
                // console.log('⚔️ Attacking target:', clickedUnit.name);
                this.sendAction('attack', { 
                    unit: selectedUnit, 
                    target: clickedUnit 
                });
            } else if (isHealTarget) {
                // console.log('💚 Healing target:', clickedUnit.name);
                this.sendAction('heal', { 
                    unit: selectedUnit, 
                    target: clickedUnit 
                });
            } else if (isSacrificeTarget) {
                // console.log('🩸 Sacrificing for target:', clickedUnit.name);
                this.sendAction('sacrifice', { 
                    unit: selectedUnit, 
                    target: clickedUnit 
                });
            } else {
                // Not a valid target, try to select this unit instead
                if (this.canSelectUnit(clickedUnit)) {
                    // console.log('🎯 Selecting new unit:', clickedUnit.name);
                    this.selectUnit(clickedUnit);
                } else {
                    // console.log('❌ Invalid target and cannot select unit');
                }
            }
        } else {
            // Clicked on empty cell - check if it's a moveable cell
            const isMoveableCell = this.isCellInHighlights(row, col, 'move');
            
            if (isMoveableCell) {
                // console.log('🚶 Moving to:', row, col);
                this.sendAction('move_unit', { 
                    unit: selectedUnit, 
                    row: row, 
                    col: col 
                });
        } else if (!explainBarrier(this.gameLogic, selectedUnit, row, col)) {
                // console.log('❌ Not a moveable cell');
                // Clear selection if clicked on invalid cell
                this.clearSelection();
            }
        }
    }
    
    // Helper function to check if unit is in highlights of specific type
    isUnitInHighlights(unit, actionType) {
        return this.highlightedCells.some(cell => 
            cell.row === unit.row && 
            cell.col === unit.col && 
            cell.type === actionType
        );
    }
    
    // Helper function to check if cell is in highlights of specific type
    isCellInHighlights(row, col, actionType) {
        return this.highlightedCells.some(cell => 
            cell.row === row && 
            cell.col === col && 
            cell.type === actionType
        );
    }

    sendAction(action, actionData) {
        // console.log(`📤 Sending action: ${action}`, actionData);
        
        if (window.sendGameAction) {
            window.sendGameAction(action, actionData);
        } else {
            // console.error('❌ sendGameAction not available');
        }
        
        // Don't clear selection immediately - wait for server response
        // Selection will be cleared when:
        // 1. Server updates game state and unit is in alreadyEndedTurnUnits
        // 2. Or when it's not our turn anymore
        // console.log('⏳ Action sent, waiting for server response...');
    }
}

export default BattleGraphicsMultiplayer;
