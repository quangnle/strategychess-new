import { t, initI18n } from './i18n.js';
import { openViewers, showDialog, showToast } from './battle-ui.js';
import { initAccount } from './account.js';
import { initChat } from './chat.js';
import { escapeHtml, face, roundLabel } from './ui.js';

const REFRESH_MS = 5000;
const $ = id => document.getElementById(id);

let currentUser = null; // from the chat server: { userId, username }
let waiting = null; // null until loaded
let rooms = [];
let live = null;

// ---- Phone: one tab at a time. Wide screens show everything.

const phone = window.matchMedia('(max-width: 1000px)');

function openTab(tab) {
    document.body.dataset.tab = tab;
    document.querySelectorAll('[data-tab]').forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.tab === tab)));
    window.scrollTo(0, 0);
    if (tab === 'chat') $('chat-messages').scrollTop = $('chat-messages').scrollHeight;
}

// There is one form for a new match. It sits on the card, or in the rooms tab on a phone.
function placeCreateForm() {
    $(phone.matches ? 'create-slot-rooms' : 'create-slot-card').append($('create-form'));
}

// ---- Lists

function listRow({ picture = '', title, detail, hint = '', button, href, className = '' }) {
    const row = document.createElement('div');
    row.className = 'row';
    row.title = hint;
    row.innerHTML = `${picture}<div class="row-text"><b>${escapeHtml(title)}</b><small>${escapeHtml(detail)}</small></div>`;
    const action = document.createElement(href ? 'a' : 'button');
    if (href) action.href = href;
    else action.type = 'button';
    action.className = `btn s ${className}`;
    action.textContent = button;
    action.setAttribute('aria-label', `${button}: ${title}`);
    row.append(action);
    return row;
}

const emptyNote = text => Object.assign(document.createElement('p'), { className: 'empty', textContent: text });

// Redraw only on a change, so a button being used keeps its focus
function fill(list, key, build) {
    if (list.dataset.key === key) return;
    list.dataset.key = key;
    list.replaceChildren(...build());
}

// The Rooms tab on a phone holds both waiting rooms and live matches
function renderBadge() {
    const count = (waiting?.length || 0) + rooms.length + (live?.length || 0);
    $('rooms-badge').hidden = !count;
    $('rooms-badge').textContent = count;
}

function renderWaiting() {
    renderBadge();
    if (!waiting) return;
    fill($('waiting-matches'), JSON.stringify([t('home.joinBtn'), waiting, rooms]), () => {
        const rows = [
            ...rooms.map(room => listRow({
                picture: face(room.host.user.name),
                title: room.title || t('home.botRoom', { bot: room.host.bot?.name || '?' }),
                detail: room.welcome || t(room.isMember ? 'home.yourRoom' : 'home.createdBy', { name: room.host.user.name }),
                hint: [
                    t(room.isMember ? 'home.yourRoom' : 'home.createdBy', { name: room.host.user.name }),
                    t(room.hasKey ? 'home.roomLocked' : 'home.roomOpen')
                ].join(' · '),
                href: `room.html?id=${encodeURIComponent(room.id)}`,
                button: t('home.joinBtn')
            })),
            ...waiting.map(match => {
                const row = listRow({
                    picture: face(match.creatorUsername),
                    title: match.name,
                    detail: t('home.createdBy', { name: match.creatorUsername }),
                    hint: `${t('home.players', { cur: match.playerCount, max: match.maxPlayers })} · ${t('home.createdAt', { time: new Date(match.createdAt).toLocaleTimeString() })}`,
                    button: t('home.joinBtn')
                });
                row.querySelector('button').addEventListener('click', () => joinMatch(match.id));
                return row;
            })
        ];
        return rows.length ? rows : [emptyNote(t('home.noMatches'))];
    });
}

// Bot matches being played. Watching needs no key and no account.
function renderLive() {
    renderBadge();
    if (!live) return;
    fill($('live-matches'), JSON.stringify([t('home.watch'), live]), () => (live.length ? live.map(match => {
        const row = listRow({
            title: `${match.blue.name} vs ${match.red.name}`,
            detail: [
                roundLabel(match.round),
                match.level && t(`bots.${match.level}`)
            ].filter(Boolean).join(' · '),
            href: `watch.html?matchId=${encodeURIComponent(match.id)}`,
            button: t('home.watch'),
            className: 'red'
        });
        const bar = document.createElement('span');
        bar.className = 'round-bar';
        bar.style.setProperty('--done', `${Math.min(100, 5 * (match.round + 1))}%`);
        row.querySelector('.row-text').append(bar);
        if (match.viewers) {
            const people = document.createElement('button');
            people.type = 'button';
            people.className = 'viewers-link';
            people.textContent = t('watch.viewers', { n: match.viewers });
            people.setAttribute('aria-label', t('watch.viewersOpen', { n: match.viewers }));
            people.addEventListener('click', () => openViewers(match.id));
            row.querySelector('.row-text').append(people);
        }
        return row;
    }) : [emptyNote(t('home.noLive'))]));
}

async function loadLists() {
    try {
        const [matches, roomList, liveList] = await Promise.all(['/api/matches/waiting', '/api/rooms', '/api/matches/live']
            .map(url => fetch(url).then(response => response.json())));
        if (!matches.success) throw new Error(matches.error);
        waiting = matches.matches;
        rooms = roomList.rooms || [];
        live = liveList.matches || [];
        renderWaiting();
        renderLive();
    } catch (error) {
        console.error('Error loading matches:', error);
        fill($('waiting-matches'), 'error', () => [Object.assign(emptyNote(t('home.loadError')), { className: 'empty is-error' })]);
    }
}

// ---- Matches

// One match at a time: offer the way back to the unfinished one
async function handleMatchError(data, fallbackKey) {
    if (data.code !== 'active_match') {
        showToast(t(fallbackKey));
        return;
    }
    const goBack = await showDialog({
        title: t('home.activeMatch'),
        body: t('home.activeMatchBody'),
        confirm: t('home.activeMatchGo'),
        cancel: t('dialog.cancel')
    });
    if (!goBack) return;
    localStorage.setItem('lobbyUser', JSON.stringify({ userId: currentUser.userId, username: currentUser.username }));
    const page = data.activeMatch.status === 'in_game' ? 'play.html' : 'lobby.html';
    window.location.href = `${page}?matchId=${encodeURIComponent(data.activeMatch.id)}`;
}

// Create a new match
async function createMatch(matchName) {
    if (!currentUser) {
        showToast(t('home.waitConnection'));
        return;
    }
    
    try {
        const response = await fetch('/api/matches/create', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                matchName: matchName
            })
        });
        
        const data = await response.json();
        
        if (data.success) {
            // Store user info for lobby
            localStorage.setItem('lobbyUser', JSON.stringify({
                userId: currentUser.userId,
                username: currentUser.username,
                matchId: data.match.id
            }));
            // Redirect to lobby
            window.location.href = `lobby.html?matchId=${data.match.id}`;
        } else {
            handleMatchError(data, 'home.createError');
        }
    } catch (error) {
        console.error('Error creating match:', error);
        showToast(t('home.createError'));
    }
}

// Join an existing match
async function joinMatch(matchId) {
    if (!currentUser) {
        showToast(t('home.waitConnection'));
        return;
    }
    
    try {
        const response = await fetch('/api/matches/join', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                matchId: matchId
            })
        });
        
        const data = await response.json();
        
        if (data.success) {
            // Store user info for lobby
            localStorage.setItem('lobbyUser', JSON.stringify({
                userId: currentUser.userId,
                username: currentUser.username,
                matchId: data.match.id
            }));
            // Redirect to lobby
            window.location.href = `lobby.html?matchId=${data.match.id}`;
        } else {
            handleMatchError(data, 'home.joinError');
        }
    } catch (error) {
        console.error('Error joining match:', error);
        showToast(t('home.joinError'));
    }
}

// ---- Start

initI18n();
initAccount();
initChat({ onUser: (user) => { currentUser = user; } });

window.addEventListener('sc:lang', () => {
    renderWaiting();
    renderLive();
});
document.querySelectorAll('[data-tab]').forEach(btn => btn.addEventListener('click', () => openTab(btn.dataset.tab)));
$('friend-tab').addEventListener('click', () => {
    openTab('rooms');
    $('match-name').focus();
});
phone.addEventListener('change', placeCreateForm);
placeCreateForm();
openTab(window.location.hash === '#lobby' ? 'rooms' : 'play');

$('create-form').addEventListener('submit', (e) => {
    e.preventDefault();
    createMatch($('match-name').value.trim() || t('home.matchPossessive', { name: currentUser?.username || 'Player' }));
});
$('refresh-matches-btn').addEventListener('click', loadLists);
loadLists();
setInterval(loadLists, REFRESH_MS);
