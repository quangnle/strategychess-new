import { UNIT_TYPES } from '/core-logic/definitions.js';
import { t, initI18n } from './i18n.js';
import { AI_LEVELS } from './ai-driver.js';
import P5BattleGraphics from './battle-sketch.js';
import { unitSkillText, unitSkillNames, unitStats } from './unit-info.js';
import { showToast, showMpHelp, turnReasonText } from './battle-ui.js';
import { createThinkClock } from './think-clock.js';
import { createReplayRecorder, winnerFromResult } from './replay-recorder.js';
import { initAccount } from './account.js';
import { initChat } from './chat.js';
import { medal, roundLabel, unitImage } from './ui.js';
import { actionHtml, addLogLine, clearLog, hideResultScreen, renderTeam, renderUnitCard, setupNotes, showResultScreen } from './battle-panels.js';

// Each human action has this long. Running out skips one unit, like a bot timeout.
const HUMAN_THINK_MS = 30000;
const thinkClock = createThinkClock(document.getElementById('think-clock'));
let localThinkKey = '';
let localThinkTimer = null;
let localThinkMoves = 0;

// Team state management
class TeamManager {
    constructor(teamColor) {
        this.teamColor = teamColor;
        this.teamName = teamColor.toUpperCase();
        this.selectedHero = null;
        this.selectedUnits = [];
        this.maxUnits = 5;
        
        this.heroes = ['Trezdin', 'Trarex', 'Taki', 'Ara', 'Nizza', 'Wizzi'];
        this.regularUnits = ['Ranger', 'Tanker', 'Assassin'];
    }
    
    init() {
        this.renderHeroSelection();
        this.renderUnitSelection();
        this.showSelectedUnits();
        this.updateUI();
        this.bindEvents();
    }
    
    renderHeroSelection() {
        const thumbs = document.getElementById(`${this.teamColor}-hero-selection`);
        if (!thumbs) return;
        thumbs.innerHTML = '';
        this.heroes.forEach(heroName => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'hero-thumb';
            btn.dataset.hero = heroName;
            btn.title = heroName;
            btn.innerHTML = medal(heroName, this.teamColor);
            btn.addEventListener('click', () => this.selectHero(heroName));
            thumbs.appendChild(btn);
        });
        this.renderHeroSlide();
    }

    // direction: 1 slides in from the right, -1 from the left, 0 no motion
    renderHeroSlide(direction = 0) {
        const slide = document.getElementById(`${this.teamColor}-hero-slide`);
        if (!slide) return;
        document.querySelectorAll(`#${this.teamColor}-hero-selection [data-hero]`).forEach(btn => {
            btn.setAttribute('aria-pressed', String(btn.dataset.hero === this.selectedHero));
        });

        const hero = this.selectedHero && UNIT_TYPES[this.selectedHero];
        if (!hero) {
            slide.innerHTML = `
                <div class="hero-art hero-art-empty">?</div>
                <div><h3>${t('ai.noHero')}</h3><p>${t('ai.browseHero')}</p></div>`;
        } else {
            slide.innerHTML = `
                <img class="hero-art" src="${unitImage(hero.name, this.teamColor)}" alt="" draggable="false">
                <div><h3>${hero.name}</h3>${unitStats(hero)}<p>${unitSkillText(hero)}</p></div>`;
        }
        slide.classList.remove('slide-next', 'slide-prev');
        if (direction) {
            void slide.offsetWidth; // restart the animation
            slide.classList.add(direction > 0 ? 'slide-next' : 'slide-prev');
        }
    }

    stepHero(direction) {
        const count = this.heroes.length;
        const at = this.heroes.indexOf(this.selectedHero);
        const next = at < 0 ? (direction > 0 ? 0 : count - 1) : (at + direction + count) % count;
        this.selectHero(this.heroes[next], direction);
    }
    
    renderUnitSelection() {
        const container = document.getElementById(`${this.teamColor}-units-selection`);
        container.innerHTML = '';
        this.regularUnits.forEach(unitName => {
            const unit = UNIT_TYPES[unitName];
            const card = document.createElement('button');
            card.type = 'button';
            card.className = 'pick-card';
            card.dataset.unit = unitName;
            card.title = unitSkillText(unit);
            card.innerHTML = `<img src="${unitImage(unitName, this.teamColor)}" alt=""><h4>${unitName}</h4>${unitStats(unit)}<small>${unitSkillNames(unit)}</small>`;
            card.addEventListener('click', () => this.addUnit(unitName));
            container.appendChild(card);
        });
    }
    
    selectHero(heroName, direction) {
        if (heroName === this.selectedHero) return;
        const from = this.heroes.indexOf(this.selectedHero);
        this.selectedHero = heroName;
        this.updateUI();
        this.renderHeroSlide(direction ?? (this.heroes.indexOf(heroName) > from ? 1 : -1));
    }

    addUnit(unitName) {
        if (this.selectedUnits.length >= this.maxUnits) {
            showToast(t('ai.maxUnits', { n: this.maxUnits }));
            return;
        }
        
        this.selectedUnits.push(unitName);
        this.updateUI();
        this.showSelectedUnits();
    }
    
    removeUnit(index) {
        this.selectedUnits.splice(index, 1);
        this.updateUI();
        this.showSelectedUnits();
    }
    
    showSelectedUnits() {
        const container = document.getElementById(`${this.teamColor}-units-selected`);
        if (!container) return;
        container.innerHTML = '';
        for (let index = 0; index < this.maxUnits; index++) {
            const unitName = this.selectedUnits[index];
            const slot = document.createElement(unitName ? 'button' : 'div');
            slot.className = 'slot';
            if (unitName) {
                slot.type = 'button';
                slot.title = t('ai.removeUnit', { unit: unitName });
                slot.setAttribute('aria-label', slot.title);
                slot.innerHTML = `${medal(unitName, this.teamColor)}<span class="slot-x" aria-hidden="true">×</span>`;
                slot.addEventListener('click', () => this.removeUnit(index));
            } else {
                slot.innerHTML = '<span class="slot-empty" aria-hidden="true">+</span>';
            }
            container.appendChild(slot);
        }
    }

    setTeam(hero, units) {
        this.selectedHero = hero;
        this.selectedUnits = units.slice(0, this.maxUnits);
        this.updateUI();
        this.renderHeroSlide();
        this.showSelectedUnits();
    }

    // Keep what is already picked and choose the rest at random
    fillAtRandom() {
        const pick = list => list[Math.floor(Math.random() * list.length)];
        const units = [...this.selectedUnits];
        while (units.length < this.maxUnits) units.push(pick(this.regularUnits));
        this.setTeam(this.selectedHero || pick(this.heroes), units);
    }

    updateUI() {
        // Update unit counter
        const counter = document.getElementById(`${this.teamColor}-unit-counter`);
        if (counter) {
            counter.textContent = `${this.selectedUnits.length}/${this.maxUnits}`;
        }
        
        // Update team name
        const nameInput = document.getElementById(`${this.teamColor}-team-name`);
        if (nameInput) {
            this.teamName = nameInput.value.trim() || t(this.teamColor === 'blue' ? 'ai.teamBlue' : 'ai.teamRed');
        }
        
        this.updateGlobalStartButton();
    }
    
    updateGlobalStartButton() {
        const ready = !!teamManagers && teamManagers.blue.isReady() && teamManagers.red.isReady();
        document.getElementById('global-start-btn').textContent = t(ready ? 'ai.start' : 'ai.quickPlay');
        document.getElementById('start-hint').classList.toggle('is-off', ready);
        applyMobilePickStep();
    }
    
    isReady() {
        return this.selectedHero && this.selectedUnits.length === this.maxUnits;
    }
    
    getTeamData() {
        return {
            name: this.teamName,
            hero: this.selectedHero,
            units: [...this.selectedUnits]
        };
    }
    
    bindEvents() {
        const nameInput = document.getElementById(`${this.teamColor}-team-name`);
        if (nameInput) {
            nameInput.addEventListener('input', () => this.updateUI());
        }
        document.getElementById(`${this.teamColor}-hero-prev`)?.addEventListener('click', () => this.stepHero(-1));
        document.getElementById(`${this.teamColor}-hero-next`)?.addEventListener('click', () => this.stepHero(1));
        const slide = document.getElementById(`${this.teamColor}-hero-slide`);
        if (slide) {
            let startX = null;
            slide.addEventListener('pointerdown', e => { startX = e.clientX; });
            window.addEventListener('pointerup', e => {
                if (startX !== null && Math.abs(e.clientX - startX) > 40) this.stepHero(e.clientX < startX ? 1 : -1);
                startX = null;
            });
            window.addEventListener('pointercancel', () => { startX = null; });
        }
        document.getElementById(`${this.teamColor}-random`)?.addEventListener('click', () => {
            this.setTeam(null, []);
            this.fillAtRandom();
        });
        document.getElementById(`${this.teamColor}-clear`)?.addEventListener('click', () => this.setTeam(null, []));
    }
}

// Initialize team managers
let teamManagers = null;

function initializeTeamManagers() {
    teamManagers = {
        blue: new TeamManager('blue'),
        red: new TeamManager('red')
    };
    
    // Initialize both team managers
    teamManagers.blue.init();
    teamManagers.red.init();
    
    // Make team managers globally accessible for button handlers
    window.teamManagers = teamManagers;
}

// Initialize everything after DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    initI18n();
    initAccount();
    initChat();
    window.addEventListener('beforeunload', () => {
        if (replayRecorder) replayRecorder.abandon();
    });
    window.addEventListener('sc:lang', () => {
        applyMobilePickStep();
        if (window.teamManagers) {
            window.teamManagers.blue.renderHeroSelection();
            window.teamManagers.red.renderHeroSelection();
            window.teamManagers.blue.renderUnitSelection();
            window.teamManagers.red.renderUnitSelection();
            window.teamManagers.blue.showSelectedUnits();
            window.teamManagers.red.showSelectedUnits();
            window.teamManagers.blue.updateUI();
            window.teamManagers.red.updateUI();
        }
        if (battleGraphics) {
            renderBattleHud(battleGraphics);
        }
    });
    initializeTeamManagers();
    restoreTeams();
    
    // AI settings panel
    setupAiSettings();
    
    // Global start button handler
    const quickStart = () => {
        if (!teamManagers) return;
        teamManagers.blue.fillAtRandom();
        teamManagers.red.fillAtRandom();
        startBattle();
    };
    document.getElementById('global-start-btn').addEventListener('click', quickStart);

    const mobileNext = document.getElementById('mobile-pick-next');
    if (mobileNext) {
        mobileNext.addEventListener('click', () => {
            const you = playerTeamColor();
            if (!teamManagers || !teamManagers[you] || !teamManagers[you].isReady()) return;
            mobilePickStep = 2;
            applyMobilePickStep();
            window.scrollTo({ top: 0, behavior: 'smooth' });
        });
    }
    // On a phone the back button first returns to your own team
    document.getElementById('pick-back').addEventListener('click', (e) => {
        if (!isMobilePick() || mobilePickStep !== 2) return;
        e.preventDefault();
        mobilePickStep = 1;
        applyMobilePickStep();
        window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    window.addEventListener('resize', () => applyMobilePickStep());
    applyMobilePickStep();
    
    // Back to selection button handler
    const backToSelectionBtn = document.getElementById('back-to-selection');
    if (backToSelectionBtn) {
        backToSelectionBtn.addEventListener('click', () => {
            showSelectionScreen();
        });
    }

    const endTurnBtn = document.getElementById('end-turn-btn');
    if (endTurnBtn) {
        endTurnBtn.addEventListener('click', handleEndTurn);
    }

    const deselectCurrent = () => {
        if (battleGraphics) battleGraphics.deselectUnit();
    };
    document.getElementById('unit-card').addEventListener('click', deselectCurrent);
    closeNotes = setupNotes();

    document.getElementById('turn-reason')?.addEventListener('click', () => {
        if (lastResult) showResult(lastResult);
        else showMpHelp();
    });
    document.getElementById('end-board').addEventListener('click', hideResultScreen);
    document.getElementById('battle-help-btn')?.addEventListener('click', () => startTutorial());
    document.getElementById('tutorial-skip')?.addEventListener('click', () => endTutorial());
    document.getElementById('result-rematch')?.addEventListener('click', startBattle);
    document.getElementById('result-change')?.addEventListener('click', showSelectionScreen);
    document.getElementById('result-replay')?.addEventListener('click', async () => {
        if (!replayRecorder) return;
        const { matchId } = replayRecorder.record;
        await replayRecorder.saved();
        window.location.href = `replay.html?id=${encodeURIComponent(matchId)}`;
    });

    const autoBtn = document.getElementById('ai-auto-btn');
    if (autoBtn) {
        autoBtn.addEventListener('click', () => {
            if (battleGraphics) battleGraphics.handleKeyPress('a');
        });
    }
    const stepBtn = document.getElementById('ai-step-btn');
    if (stepBtn) {
        stepBtn.addEventListener('click', () => {
            if (battleGraphics) battleGraphics.handleKeyPress('d');
        });
    }

    document.addEventListener('keydown', (e) => {
        const battle = document.getElementById('battle-screen');
        if (!battle || battle.classList.contains('hidden') || !battleGraphics) return;
        const tag = (e.target && e.target.tagName) || '';
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'CANVAS') return;
        if (e.key === 'a' || e.key === 'A' || e.key === 'd' || e.key === 'D' || e.key === 'Escape') {
            e.preventDefault();
            battleGraphics.handleKeyPress(e.key);
        }
    });
});

// Battle functions
function startBattle() {
    const blueTeam = teamManagers.blue.getTeamData();
    const redTeam = teamManagers.red.getTeamData();
    
    saveTeams(blueTeam, redTeam);
    lastResult = null;
    hideResultScreen();
    closeNotes();
    clearLog(document.getElementById('game-log'));

    // Create matchInfo
    const matchInfo = createMatchInfo(blueTeam, redTeam);

    // Switch to battle screen
    showBattleScreen();

    // Initialize battle graphics (this clears any previous recorder)
    initializeBattleGraphics(matchInfo);
    replayRecorder = createReplayRecorder({
        teams: {
            blue: { hero: blueTeam.hero, units: [...blueTeam.units] },
            red: { hero: redTeam.hero, units: [...redTeam.units] }
        },
        players: replayPlayers()
    });
    replayRecorder.flush();
    if (aiSettings.mode !== 'both' && !localStorage.getItem(TUTORIAL_KEY)) startTutorial();
    else endTutorial();
}

function createMatchInfo(blueTeam, redTeam) {
    // Hero phải truyền riêng, KHÔNG gộp vào mảng units. MatchInfo._setupTeam chỉ
    // nhận Tanker/Ranger/Assassin trong units và sẽ ném lỗi nếu gặp tên hero ở đó.
    const matchInfo = {
        matchId: 1,
        matchName: "battle",
        team1: {
            teamId: "blue",
            teamName: blueTeam.name,
            hero: blueTeam.hero,
            units: [...blueTeam.units]
        },
        team2: {
            teamId: "red", 
            teamName: redTeam.name,
            hero: redTeam.hero,
            units: [...redTeam.units]
        }
    };
    
    return matchInfo;
}

function showBattleScreen() {
    const selectionScreen = document.getElementById('selection-screen');
    const battleScreen = document.getElementById('battle-screen');
    
    if (selectionScreen) selectionScreen.classList.add('hidden');
    if (battleScreen) battleScreen.classList.remove('hidden');
    moveChat(true);
}

// The one chat box follows the player into the battle and back
function moveChat(inBattle) {
    const chat = document.getElementById('chat-messages').closest('.chat');
    chat.classList.toggle('pick-chat', !inBattle);
    if (inBattle) document.getElementById('notes-close').before(chat);
    else document.querySelector('.pick-mid').append(chat);
    const log = document.getElementById('chat-messages');
    log.scrollTop = log.scrollHeight;
}

function showSelectionScreen() {
    destroyBattleGraphics();
    lastResult = null;
    hideResultScreen();
    endTutorial(false);
    const battleScreen = document.getElementById('battle-screen');
    const selectionScreen = document.getElementById('selection-screen');
    
    if (battleScreen) battleScreen.classList.add('hidden');
    if (selectionScreen) selectionScreen.classList.remove('hidden');
    closeNotes();
    moveChat(false);
}

let battleGraphics = null;
let replayRecorder = null;
let lastResult = null; // set when the battle is over
let closeNotes = () => {};

// Cài đặt AI chọn ở màn hình chuẩn bị, nhớ lại giữa các lần chơi.
const aiSettings = {
    mode: localStorage.getItem('sc_ai_mode') || 'red',
    level: AI_LEVELS[localStorage.getItem('sc_ai_level')] ? localStorage.getItem('sc_ai_level') : 'medium'
};

let mobilePickStep = 1;

function playerTeamColor() {
    return aiSettings.mode === 'blue' ? 'red' : 'blue';
}

function otherTeamColor() {
    return playerTeamColor() === 'blue' ? 'red' : 'blue';
}

function teamLabel(color) {
    return color === 'blue' ? t('ai.blue') : t('ai.red');
}

function isMobilePick() {
    return window.matchMedia('(max-width: 720px)').matches;
}

function applyMobilePickStep() {
    const you = playerTeamColor();
    const step = isMobilePick() ? mobilePickStep : 0; // 0: both teams are on screen
    const page = document.getElementById('selection-screen');
    page.dataset.step = step;
    page.dataset.you = you;

    const { mode } = aiSettings;
    const titles = mode === 'both' ? ['ai.stepBoth1', 'ai.stepBoth2'] : ['ai.stepYou', mode === 'off' ? 'ai.stepOpp' : 'ai.stepAi'];
    document.getElementById('mobile-pick-title').textContent = t(titles[Math.max(0, step - 1)], { team: teamLabel(step === 2 ? otherTeamColor() : you) });
    document.getElementById('mobile-pick-step').textContent = t('ai.stepOf', { n: step || 1 });
    const next = document.getElementById('mobile-pick-next');
    next.textContent = t(mode === 'off' ? 'ai.nextOpp' : mode === 'both' ? 'ai.nextTeam' : 'ai.nextAi');
    next.disabled = !teamManagers?.[you].isReady();
}

function paintAiSettings() {
    const { mode, level } = aiSettings;
    document.querySelectorAll('.ai-side-btn').forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.mode === mode)));
    document.querySelectorAll('.ai-level-btn').forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.level === level)));
    document.getElementById('ai-level-box').hidden = mode === 'off';
    for (const color of ['blue', 'red']) document.getElementById(`${color}-role`).textContent = sideRole(color);
}

const isAiSide = color => aiSettings.mode === 'both' || aiSettings.mode === color;

// "You" or "AI" beside a team name. With two people at one screen, neither.
function sideRole(color) {
    if (isAiSide(color)) return `AI ${t(`ai.${aiSettings.level}`)}`;
    return aiSettings.mode === 'off' ? '' : t('ai.you');
}

function setupAiSettings() {
    document.querySelectorAll('.ai-side-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            aiSettings.mode = btn.dataset.mode;
            localStorage.setItem('sc_ai_mode', aiSettings.mode);
            paintAiSettings();
            mobilePickStep = 1;
            applyMobilePickStep();
        });
    });
    document.querySelectorAll('.ai-level-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            aiSettings.level = btn.dataset.level;
            localStorage.setItem('sc_ai_level', aiSettings.level);
            paintAiSettings();
        });
    });
    paintAiSettings();
}

// Teams of the last battle, offered again on the next visit
const TEAMS_KEY = 'sc_ai_teams';

function saveTeams(blue, red) {
    localStorage.setItem(TEAMS_KEY, JSON.stringify({
        blue: { hero: blue.hero, units: blue.units },
        red: { hero: red.hero, units: red.units }
    }));
}

function restoreTeams() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(TEAMS_KEY)); } catch { /* unreadable: start empty */ }
    ['blue', 'red'].forEach(color => {
        const manager = teamManagers[color];
        const team = saved?.[color];
        if (!team || !manager.heroes.includes(team.hero) || !Array.isArray(team.units)) return;
        manager.setTeam(team.hero, team.units.filter(name => manager.regularUnits.includes(name)));
    });
}

function initializeBattleGraphics(matchInfo) {
    destroyBattleGraphics();
    
    try {
        battleGraphics = new P5BattleGraphics(matchInfo, {
            mode: aiSettings.mode,
            level: aiSettings.level,
            viewerTeam: playerTeamColor(),
            autoPlay: true,
            onUpdate: updateAiStatusLine,
            onHudUpdate: renderBattleHud,
            onReplayActions: (entries) => {
                recordActions(entries);
            },
            onGameEnd: (result) => {
                if (replayRecorder) replayRecorder.finish(winnerFromResult(result));
                lastResult = result;
                showResult(result);
                renderBattleHud(battleGraphics);
            }
        });
        renderBattleHud(battleGraphics);
    } catch (error) {
        console.error('Error initializing P5 battle graphics:', error);
    }
}

function stopLocalThink() {
    localThinkKey = '';
    clearTimeout(localThinkTimer);
    localThinkTimer = null;
    thinkClock.set(null);
}

function syncLocalThink() {
    const gl = battleGraphics?.gameLogic;
    if (!gl || gl.isGameEnd() !== 0 || tutorialStep || battleGraphics.isAiTurn()) {
        stopLocalThink();
        return;
    }
    const key = `${gl.roundNo}|${gl.currentTurnTeamId}|${localThinkMoves}`;
    if (key === localThinkKey) {
        thinkClock.paint();
        return;
    }
    localThinkKey = key;
    thinkClock.set({ deadline: Date.now() + HUMAN_THINK_MS, allowedMs: HUMAN_THINK_MS, serverNow: Date.now(), kind: 'human' });
    clearTimeout(localThinkTimer);
    localThinkTimer = setTimeout(onLocalThinkOut, HUMAN_THINK_MS);
}

function onLocalThinkOut() {
    if (!battleGraphics || battleGraphics.isAiTurn() || tutorialStep) return;
    const gl = battleGraphics.gameLogic;
    if (gl.isGameEnd() !== 0) return;
    if (!gl.currentTurnUnit) {
        const team = gl.matchInfo.team1.teamId === gl.currentTurnTeamId ? gl.matchInfo.team1 : gl.matchInfo.team2;
        gl.currentTurnUnit = team.units.find(unit => unit.hp > 0 && unit.name !== 'Base' && !gl.hasEndedTurn(unit)) || null;
    }
    if (!gl.currentTurnUnit) return;
    const endedId = gl.currentTurnUnit.id;
    gl.endTurn();
    gl.newTurn();
    recordActions([{ action: 'end_turn', unitId: endedId }]);
    renderBattleHud(battleGraphics);
}

function destroyBattleGraphics() {
    stopLocalThink();
    localThinkMoves = 0;
    if (replayRecorder) replayRecorder.abandon();
    replayRecorder = null;
    if (!battleGraphics) return;
    if (battleGraphics.destroy) battleGraphics.destroy();
    battleGraphics = null;
    const canvasHost = document.getElementById('battle-canvas-container');
    if (canvasHost) canvasHost.innerHTML = '';
}

// Every action goes into the replay and the log
function recordActions(entries) {
    localThinkMoves += entries.length;
    replayRecorder?.log(entries);
    const units = battleGraphics?.gameLogic._getAllUnits() || [];
    const unitOf = id => {
        const unit = units.find(u => u.id === id);
        return unit && { name: unit.name, color: unit.teamId };
    };
    entries.forEach(entry => addLogLine(document.getElementById('game-log'), actionHtml(entry, unitOf)));
}

function updateAiStatusLine(driver) {
    if (!driver) return;
    const autoBtn = document.getElementById('ai-auto-btn');
    autoBtn.textContent = t(driver.autoPlay ? 'ai.autoOn' : 'ai.auto');
    autoBtn.classList.toggle('green', !!driver.autoPlay);
    autoBtn.classList.toggle('hidden', driver.mode === 'off');
    // Single-stepping only makes sense while the AI is not playing by itself
    document.getElementById('ai-step-btn').classList.toggle('hidden', driver.mode === 'off' || driver.autoPlay);
}

function renderBattleHud(graphics) {
    if (!graphics) return;
    const gl = graphics.gameLogic;
    const { team1, team2 } = graphics.matchInfo;
    const over = gl.isGameEnd() !== 0;
    const picked = gl.currentTurnUnit;
    const onPick = unit => {
        if (graphics.canSelectUnit(unit) && !graphics.isAiTurn()) gl.currentTurnUnit = unit;
    };
    // Red starts at the top of the board, so its panel does too
    renderTeam(document.getElementById('own-team'), { gl, team: team1, color: 'blue', name: team1.teamName, note: sideRole('blue'), selectedId: picked?.id, over, onPick });
    renderTeam(document.getElementById('foe-team'), { gl, team: team2, color: 'red', name: team2.teamName, note: sideRole('red'), selectedId: picked?.id, over, onPick });

    const aiTurn = graphics.isAiTurn();
    const card = document.getElementById('unit-card');
    renderUnitCard(card, { unit: picked, color: picked?.teamId, empty: t('play.noUnit') });
    card.title = picked ? t('ai.deselectTitle') : '';
    document.getElementById('action-info').textContent = over || aiTurn ? graphics.ai.statusLine()
        : !picked ? t('play.selectHint')
            : t(gl.currentTurnActions.hasMoved ? 'battle.pickNext' : 'battle.pickTarget');
    document.getElementById('end-turn-btn').disabled = over || aiTurn;
    updateAiStatusLine(graphics.ai);

    document.getElementById('battle-round').textContent = roundLabel(gl.roundNo);
    document.getElementById('turn-reason-text').textContent = over ? t('end.showResult')
        : turnReasonText(gl, teamLabel(gl.currentTurnTeamId === 'blue' ? 'blue' : 'red'));
    document.getElementById('turn-reason').classList.toggle('is-foe', !over && aiTurn);
    advanceTutorial();
    syncLocalThink();
}

// ----- Result: covers the board, and can be put aside to see the final position

function showResult(result) {
    if (!battleGraphics) return;
    endTutorial();
    closeNotes();
    const winner = winnerFromResult(result);
    const loser = winner === 'blue' ? 'red' : 'blue';
    const hasPlayer = aiSettings.mode === 'red' || aiSettings.mode === 'blue';
    const won = winner === playerTeamColor();
    const { team1, team2 } = battleGraphics.matchInfo;

    let title = t('end.draw');
    let tone = 'draw';
    let reason = t('end.byRounds');
    if (winner !== 'draw') {
        title = hasPlayer ? t(won ? 'end.youWin' : 'end.youLose') : t(winner === 'blue' ? 'end.blueWins' : 'end.redWins');
        tone = hasPlayer && !won ? 'lose' : 'win';
        const base = (loser === 'blue' ? team1 : team2).units.find(u => u.name === 'Base');
        reason = t(base.hp <= 0 ? 'end.byBase' : 'end.byWipe', { team: teamLabel(loser) });
    }
    const shown = hasPlayer || winner === 'draw' ? playerTeamColor() : winner;
    const army = teamManagers[shown].getTeamData();
    const side = (team, color) => ({
        name: team.teamName,
        image: unitImage(teamManagers[color].selectedHero, color),
        result: winner === 'draw' ? 'draw' : winner === color ? 'win' : 'lose'
    });
    showResultScreen({
        title, tone, reason,
        army: { hero: army.hero, units: army.units, color: shown },
        sides: [side(team1, 'blue'), side(team2, 'red')],
        round: battleGraphics.gameLogic.roundNo
    });
}

// ----- First-battle guide: three short tips that follow what the player does

const TUTORIAL_KEY = 'sc_tutorial_done';
let tutorialStep = 0;
let tutorialMark = '';

function playerProgress() {
    const gl = battleGraphics.gameLogic;
    const isPlayer = u => aiSettings.mode === 'off' || u.teamId === playerTeamColor();
    return `${gl.roundNo}:${gl.alreadyEndedTurnUnits.filter(isPlayer).length}`;
}

function startTutorial() {
    if (!battleGraphics || battleGraphics.gameLogic.isGameEnd() !== 0) return;
    tutorialStep = 1;
    tutorialMark = playerProgress();
    renderTutorial();
    syncLocalThink();
}

function endTutorial(done = true) {
    if (tutorialStep && done) localStorage.setItem(TUTORIAL_KEY, '1');
    tutorialStep = 0;
    renderTutorial();
    syncLocalThink();
}

function advanceTutorial() {
    if (!tutorialStep || tutorialStep === 3 || !battleGraphics) return;
    const step = playerProgress() !== tutorialMark ? 3
        : battleGraphics.gameLogic.currentTurnUnit && !battleGraphics.isAiTurn() ? 2 : 1;
    if (step === tutorialStep) return;
    tutorialStep = step;
    renderTutorial();
}

function renderTutorial() {
    const bar = document.getElementById('tutorial-bar');
    if (!bar) return;
    bar.classList.toggle('hidden', !tutorialStep);
    if (tutorialStep) {
        document.getElementById('tutorial-step').textContent = t('tut.step', { n: tutorialStep });
        document.getElementById('tutorial-text').textContent = t(`tut.${tutorialStep}`);
        document.getElementById('tutorial-skip').textContent = t(tutorialStep === 3 ? 'tut.gotIt' : 'tut.skip');
    }
}

function replayPlayers() {
    if (aiSettings.mode === 'both') {
        return [
            { userId: 'ai_blue', username: 'AI', team: 'blue' },
            { userId: 'ai_red', username: 'AI', team: 'red' }
        ];
    }
    if (aiSettings.mode === 'off') {
        return [
            { userId: 'local_blue', username: 'Blue', team: 'blue' },
            { userId: 'local_red', username: 'Red', team: 'red' }
        ];
    }
    if (aiSettings.mode === 'blue') {
        return [
            { userId: 'ai_blue', username: 'AI', team: 'blue' },
            { userId: 'local_red', username: 'You', team: 'red' }
        ];
    }
    return [
        { userId: 'local_blue', username: 'You', team: 'blue' },
        { userId: 'ai_red', username: 'AI', team: 'red' }
    ];
}

function handleEndTurn() {
    if (!battleGraphics) return;
    const gameLogic = battleGraphics.gameLogic;
    if (gameLogic.isGameEnd() !== 0) return;
    if (!battleGraphics.canEndTurn()) return;

    // Never pick a unit for the player: ending without a selection used to skip the first one
    if (!gameLogic.currentTurnUnit) {
        showToast(t('ai.pickToEnd'));
        return;
    }
    const endedId = gameLogic.currentTurnUnit.id;
    gameLogic.endTurn();
    gameLogic.newTurn();
    recordActions([{ action: 'end_turn', unitId: endedId }]);
}

