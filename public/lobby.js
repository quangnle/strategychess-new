// PvP lobby: pick a team, wait for the opponent, get ready
import { UNIT_TYPES } from '../core-logic/definitions.js';
import { t, initI18n } from './i18n.js';
import { showDialog, showToast } from './battle-ui.js';
import { unitSkillNames, unitSkillText, unitStats } from './unit-info.js';
import { initAccount } from './account.js';
import { initChat } from './chat.js';
import { setupNotes } from './battle-panels.js';
import { escapeHtml, face, icon, medal, unitImage } from './ui.js';

const TEAM_SIZE = 5;
const HEROES = ['Trezdin', 'Trarex', 'Taki', 'Ara', 'Nizza', 'Wizzi'];
const TROOPS = ['Ranger', 'Tanker', 'Assassin'];
const $ = id => document.getElementById(id);

let lobbySocket = null;
let currentUser = null;
let currentMatch = null;
let currentPlayers = [];
let hero = null;
let troops = []; // names, in the order they were picked
let isReady = false;

// What the server stores about a unit
const pickOf = name => ({ type: name.toLowerCase(), name, image: UNIT_TYPES[name].image_blue.replace('./', '') });

document.addEventListener('DOMContentLoaded', () => {
    initI18n();
    initAccount();
    setupNotes();
    $('mp-icon').innerHTML = icon('speed');
    buildPickers();
    renderTeamPick();
    window.addEventListener('sc:lang', () => {
        buildPickers();
        renderTeamPick();
        updateMatchInfo();
        renderPlayers();
    });

    const matchId = new URLSearchParams(window.location.search).get('matchId');
    if (!matchId) {
        leaveWithNotice(t('lobby.noMatch'));
        return;
    }
    initializeLobby(matchId);
    initChat({ onUser: (user) => {
        currentUser = user;
        renderPlayers();
    } });
    $('ready-btn').addEventListener('click', toggleReady);
    $('header-back-home').addEventListener('click', leaveLobby);
});

async function leaveWithNotice(message) {
    await showDialog({ title: t('dialog.notice'), body: message, confirm: t('dialog.ok') });
    window.location.href = 'index.html';
}

// Initialize lobby
function initializeLobby(matchId) {
    console.log('Initializing lobby for match:', matchId);
    
    // Connect to lobby namespace
    lobbySocket = io('/lobby');
    
    // Lobby socket event handlers
    lobbySocket.on('connect', () => {
        console.log('Connected to lobby server');
        
        authenticateWithLobby();
    });
    
    lobbySocket.on('lobby:authenticated', (data) => {
        console.log('Authenticated with lobby:', data);
        // Now join the lobby
        lobbySocket.emit('lobby:join', { matchId: matchId });
    });
    
    lobbySocket.on('lobby:joined', (data) => {
        console.log('Joined lobby:', data);
        currentMatch = data.match;
        updateMatchInfo();
        updatePlayersStatus(data.match.players);
    });
    
    lobbySocket.on('lobby:player_joined', (data) => {
        console.log('Player joined:', data);
        updatePlayersStatus(data.players);
    });
    
    lobbySocket.on('lobby:player_left', (data) => {
        console.log('Player left:', data);
        // Refresh match info
        lobbySocket.emit('lobby:get_info', { matchId: matchId });
    });
    
    lobbySocket.on('lobby:player_team_updated', (data) => {
        console.log('Player team updated:', data);
        updatePlayersStatus(data.players);
    });
    
    lobbySocket.on('lobby:player_ready_updated', (data) => {
        console.log('Player ready updated:', data);
        updatePlayersStatus(data.players);
    });
    
    lobbySocket.on('lobby:team_updated', (data) => {
        console.log('Team updated:', data);
        updatePlayersStatus(data.players);
    });
    
    lobbySocket.on('lobby:ready_updated', (data) => {
        console.log('Ready status updated:', data);
        updatePlayersStatus(data.players);
    });
    
    lobbySocket.on('lobby:match_ready', (data) => {
        console.log('Match is ready - starting multiplayer game:', data);
        console.log('Current match:', currentMatch);
        showLoadingScreen();
        
        // Redirect to multiplayer game immediately
        setTimeout(() => {
            const matchId = currentMatch?.id || data.matchId;
            console.log('Redirecting to multiplayer game with matchId:', matchId);
            window.location.href = `play.html?matchId=${matchId}`;
        }, 2000); // Reduced delay for better UX
    });
    
    lobbySocket.on('lobby:match_info', (data) => {
        console.log('Match info received:', data);
        currentMatch = data.match;
        currentUser = data.currentPlayer;
        updateMatchInfo();
        updatePlayersStatus(data.match.players);
    });
    
    lobbySocket.on('error', (data) => {
        console.error('Lobby error:', data);
        showToast(t('chat.error', { msg: data.message }));
    });
    
    lobbySocket.on('disconnect', () => {
        console.log('Disconnected from lobby server');
        showToast(t('lobby.disconnected'));
    });
}

// Authenticate with lobby namespace
function authenticateWithLobby() {
    if (lobbySocket) {
        // The server knows who we are from the session cookie
        lobbySocket.emit('lobby:authenticate');
    }
}

// ---- The team

function buildPickers() {
    $('hero-selection').replaceChildren(...HEROES.map(name => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'hero-card';
        card.dataset.hero = name;
        card.innerHTML = `<img src="${unitImage(name)}" alt=""><span><b>${name}</b>${unitStats(UNIT_TYPES[name])}<small>${escapeHtml(unitSkillNames(UNIT_TYPES[name]))}</small></span>`;
        card.addEventListener('click', () => {
            hero = name;
            renderTeamPick();
        });
        return card;
    }));
    $('units-selection').replaceChildren(...TROOPS.map(name => {
        const card = document.createElement('div');
        card.className = 'count-card';
        card.dataset.unit = name;
        card.title = unitSkillText(UNIT_TYPES[name]);
        card.innerHTML = `<img src="${unitImage(name)}" alt=""><div class="count-text"><h4>${name}</h4>${unitStats(UNIT_TYPES[name])}</div>
            <div class="count-step"><button type="button" class="btn wood s" data-step="-1" aria-label="${escapeHtml(t('lobby.remove', { unit: name }))}">−</button>
            <output></output><button type="button" class="btn s" data-step="1" aria-label="${escapeHtml(t('lobby.add', { unit: name }))}">+</button></div>`;
        const [less, more] = card.querySelectorAll('button');
        less.addEventListener('click', () => removeTroop(troops.lastIndexOf(name)));
        more.addEventListener('click', () => {
            if (troops.length >= TEAM_SIZE) return;
            troops.push(name);
            renderTeamPick();
        });
        return card;
    }));
}

function removeTroop(index) {
    if (index < 0) return;
    troops.splice(index, 1);
    renderTeamPick();
}

function renderTeamPick() {
    document.querySelectorAll('[data-hero]').forEach(card => card.setAttribute('aria-pressed', String(card.dataset.hero === hero)));
    $('hero-picked').textContent = hero ? unitSkillText(UNIT_TYPES[hero]) : t('lobby.pickHeroHint');
    $('ready-hero').innerHTML = hero ? medal(hero) : '<span class="slot-empty">?</span>';

    document.querySelectorAll('[data-unit]').forEach(card => {
        const count = troops.filter(name => name === card.dataset.unit).length;
        card.querySelector('output').textContent = count;
        card.querySelector('[data-step="-1"]').disabled = !count;
        card.querySelector('[data-step="1"]').disabled = troops.length >= TEAM_SIZE;
    });
    $('unit-counter').textContent = `${troops.length}/${TEAM_SIZE}`;
    $('unit-counter').classList.toggle('is-full', troops.length === TEAM_SIZE);
    $('units-selected').replaceChildren(...Array.from({ length: TEAM_SIZE }, (_, index) => {
        const name = troops[index];
        const slot = document.createElement(name ? 'button' : 'div');
        slot.className = 'slot';
        if (name) {
            slot.type = 'button';
            slot.title = t('ai.removeUnit', { unit: name });
            slot.setAttribute('aria-label', slot.title);
            slot.innerHTML = `${medal(name)}<span class="slot-x" aria-hidden="true">×</span>`;
            slot.addEventListener('click', () => removeTroop(index));
        } else {
            slot.innerHTML = '<span class="slot-empty" aria-hidden="true">+</span>';
        }
        return slot;
    }));

    $('movement-point').textContent = [hero, ...troops].filter(Boolean).reduce((sum, name) => sum + UNIT_TYPES[name].speed, 0);
    updateReadyButton();
}

const hasTeam = () => !!hero && troops.length === TEAM_SIZE;

function updateReadyButton() {
    const button = $('ready-btn');
    const hasOpponent = currentPlayers.length >= 2;
    button.disabled = !hasTeam() || !hasOpponent;
    button.textContent = t(!hasTeam() ? 'lobby.selectFirst' : !hasOpponent ? 'lobby.waitOpponent' : isReady ? 'lobby.notReady' : 'lobby.ready');
    button.classList.toggle('red', isReady && !button.disabled);
    // The server has the team from the moment of getting ready, so it stays as it is until then
    $('team-picker').inert = isReady;
    $('ready-hint').textContent = t(isReady ? 'lobby.unlock' : 'lobby.mpHint');
}

function toggleReady() {
    if (!currentMatch) return;
    lobbySocket.emit('lobby:select_team', {
        matchId: currentMatch.id,
        teamData: { hero: pickOf(hero), units: troops.map(pickOf) }
    });
    isReady = !isReady;
    lobbySocket.emit('lobby:ready', { matchId: currentMatch.id, isReady });
    updateReadyButton();
}

async function leaveLobby(e) {
    e.preventDefault();
    const leave = await showDialog({
        title: t('lobby.back'),
        body: t('lobby.leaveConfirm'),
        confirm: t('lobby.back'),
        cancel: t('dialog.cancel'),
        danger: true
    });
    if (leave) window.location.href = 'index.html';
}

// ---- Who is here

function updateMatchInfo() {
    if (!currentMatch) return;
    $('match-info').textContent = currentMatch.name;
    document.title = `${currentMatch.name} — Strategy Chess`;
}

function updatePlayersStatus(players) {
    currentPlayers = players;
    renderPlayers();
    updateReadyButton();
}

function renderPlayers() {
    const me = currentPlayers.find(player => player.userId === currentUser?.userId);
    const foe = currentPlayers.find(player => player !== me);
    $('players-status').innerHTML = `${playerPanel(me, 'blue')}<span class="vs" aria-hidden="true">VS</span>${playerPanel(foe, 'red')}`;
}

function playerPanel(player, color) {
    if (!player) {
        return `<div class="team-box ${color} duelist is-waiting"><span class="face-empty">?</span><div class="duel-name"><h2>${escapeHtml(t('lobby.waitingName'))}</h2><small>${escapeHtml(t('lobby.waitingHint'))}</small></div></div>`;
    }
    const who = [t(color === 'blue' ? 'lobby.you' : 'lobby.foe'), player.isCreator && t('lobby.creator')].filter(Boolean).join(' · ');
    return `<div class="team-box ${color} duelist">${face(player.username)}
        <div class="duel-name"><h2>${escapeHtml(player.username)}</h2><small>${escapeHtml(who)}</small></div>
        <div class="duel-state"><span class="tag${player.isReady ? ' green' : ''}">${escapeHtml(t(player.isReady ? 'lobby.isReady' : 'lobby.notYet'))}</span>
        <small>${escapeHtml(t('lobby.team', { state: t(player.hasTeam ? 'lobby.teamYes' : 'lobby.teamNo') }))}</small></div></div>`;
}

function showLoadingScreen() {
    $('loading-screen').classList.remove('hidden');
}
