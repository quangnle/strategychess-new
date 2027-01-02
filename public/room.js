// One page for the whole life of a bot room: create it, enter it with or without
// a key, wait for both bots, then move on to the match.
import { t, initI18n } from './i18n.js';
import { getAccount, initAccount, onAccount } from './account.js';
import { $, SELECTED_KEY, api, botChoices, copyText, runCommand, setStatus, showOnline, unitRow } from './bot-common.js';
import { escapeHtml, unitImage } from './ui.js';

const POLL_MS = 2000;
const AFTER_LOGIN_KEY = 'sc_room_after_login'; // logging in drops the ?id= of the page
const KEY_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ERRORS = {
    no_bot: 'room.noBot', room_full: 'room.full', room_closed: 'room.closed', key_locked: 'room.keyLocked',
    same_bot: 'room.sameBot', login_required: 'room.login', name_required: 'bots.nameNote',
    bad_title: 'room.badTitle', bad_welcome: 'room.badWelcome', bad_key: 'room.badKey'
};

let roomId = new URLSearchParams(window.location.search).get('id');
let room = null;
let bots = null; // null until loaded; only for people who are logged in
let closed = false;
let pollTimer = null;

const isUser = () => {
    const user = getAccount()?.user;
    return !!user && !user.guest && !user.needsName;
};

function showError(data) {
    const text = data.code === 'wrong_key' ? t('room.wrongKey', { n: data.left }) : t(ERRORS[data.code] || 'bots.failed');
    setStatus('action-status', text, true);
}

function setWelcome(el, text) {
    const value = text || '';
    el.classList.toggle('hidden', !value);
    if (el.textContent !== value) el.textContent = value;
}

function setRoom(next) {
    room = next;
    if (roomId !== next.id) {
        roomId = next.id;
        window.history.replaceState(null, '', `?id=${encodeURIComponent(roomId)}`);
    }
    if (next.matchId) window.location.replace(`/watch.html?matchId=${encodeURIComponent(next.matchId)}`);
}

function roomHeading() {
    if (room?.title) return room.title;
    if (!roomId) return t('room.create');
    return room ? t('home.botRoom', { bot: room.host.bot?.name || '?' }) : t('room.title');
}

// ---- Drawing

function render() {
    const account = getAccount();
    const inside = !!room?.isMember && !closed;
    const full = !!room?.guest && !inside;
    const canSeat = !closed && !inside && !full && isUser() && bots?.length > 0 && (!roomId || !!room);
    const creating = canSeat && !roomId;
    const joining = canSeat && !!roomId;

    $('room-title').textContent = roomHeading();

    let message = '';
    let link = null;
    if (closed) {
        message = t('room.closed');
        link = ['/room.html', t('room.create')];
    } else if (full) {
        message = t('room.full');
        link = ['/#lobby', t('room.lobby')];
    } else if (account?.user?.guest) {
        message = t('room.login');
    } else if (bots?.length === 0) {
        message = t('room.needBot');
        link = ['/bots-versus.html', t('bots.create')];
    } else if (creating) {
        message = t('room.createHint');
    } else if (joining) {
        message = t(room.hasKey ? 'room.joinHint' : 'room.joinOpenHint', { name: room.host.user.name });
    }
    if ($('room-message').textContent !== message) $('room-message').textContent = message;
    $('message-link').classList.toggle('hidden', !link);
    if (link) [$('message-link').href, $('message-link').textContent] = link;
    $('login-btn').classList.toggle('hidden', closed || full || !account?.user?.guest);

    setWelcome($('room-welcome'), !inside && room?.welcome);
    $('seat-form').classList.toggle('hidden', !canSeat);
    $('create-fields').classList.toggle('hidden', !creating);
    $('key-field').classList.toggle('hidden', !joining || !room?.hasKey);
    $('seat-btn').textContent = t(roomId ? 'room.join' : 'room.create');

    $('room-view').classList.toggle('hidden', !inside);
    $('room-entry').classList.toggle('hidden', inside);
    if (inside) renderRoom();
    showOnline($('seat-bots'), bots || []);
}

function renderSeat(el, seat, team) {
    const owner = seat && t('room.botOf', { name: seat.user.name });
    const emptyHint = t(room.hasKey ? 'room.emptyHint' : 'room.emptyOpenHint');
    const html = !seat
        ? `<span class="seat-empty">?</span><div><h2>${escapeHtml(t('room.emptySeat'))}</h2><small>${escapeHtml(emptyHint)}</small></div>`
        : `${seat.bot ? `<img class="seat-hero" src="${unitImage(seat.bot.roster.hero, team)}" alt="${seat.bot.roster.hero}">` : '<span class="seat-empty">?</span>'}
            <div><h2>${escapeHtml(seat.bot?.name || '?')}</h2><small>${escapeHtml(seat.bot ? `${owner} · ${seat.bot.elo} Elo` : owner)}</small>
            ${seat.bot ? unitRow(seat.bot.roster.units, team) : ''}
            <span class="tag ${seat.state === 'online' ? 'green' : ''}">${escapeHtml(t(`room.state.${seat.state}`))}</span></div>`;
    if (el.dataset.html !== html) el.innerHTML = el.dataset.html = html;
}

const mySeats = () => [room.host, room.guest].filter(seat => seat && seat.user.id === getAccount().user.id);
const myOfflineBot = () => mySeats().find(seat => seat.state === 'offline')?.bot || null;

function renderRoom() {
    setWelcome($('room-welcome-view'), room.welcome);
    $('key-box').classList.toggle('hidden', !room.isHost || !!room.guest || !room.hasKey);
    $('open-box').classList.toggle('hidden', !room.isHost || !!room.guest || room.hasKey);
    if (room.hasKey && $('room-key').textContent !== room.key) {
        $('room-key').innerHTML = [...(room.key || '')].map(char => `<span>${escapeHtml(char)}</span>`).join('');
    }
    renderSeat($('host-seat'), room.host, 'blue');
    renderSeat($('guest-seat'), room.guest, 'red');

    const seats = [room.host, room.guest];
    const status = !room.guest ? (room.hasKey ? 'room.waitGuest' : 'room.waitOpen')
        : seats.every(seat => seat.state === 'online') ? 'room.starting'
            : seats.some(seat => seat.state === 'offline') ? 'room.waitBots' : 'room.waitBusy';
    if ($('room-status').textContent !== t(status)) $('room-status').textContent = t(status);

    $('offline-help').classList.toggle('hidden', !myOfflineBot());
    renderCommand();

    const others = (bots || []).filter(bot => bot.id !== room.host.bot?.id);
    $('own-bot').classList.toggle('hidden', !room.isHost || !!room.guest || !others.length);
    const shown = [...$('own-bots').children].map(button => button.value).join();
    if (shown !== others.map(bot => bot.id).join()) {
        $('own-bots').replaceChildren(...others.map(bot => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'btn blue s';
            button.value = bot.id;
            button.textContent = bot.name;
            return button;
        }));
    }
    $('leave-btn').textContent = t(room.isHost ? 'room.close' : 'room.leave');
}

const renderCommand = runCommand($('run-command'), () => room && myOfflineBot(), render,
    () => setStatus('action-status', t('bots.failed'), true));

// ---- Server

async function poll() {
    clearTimeout(pollTimer);
    if (roomId && !closed) {
        const asked = roomId;
        const { ok, status, data } = await api('GET', `/api/rooms/${encodeURIComponent(asked)}`).catch(() => ({}));
        if (asked === roomId && ok) setRoom(data.room);
        else if (status === 404) closed = true;
        render();
    }
    pollTimer = setTimeout(poll, POLL_MS);
}

async function takeSeat(botId) {
    setStatus('action-status');
    const { ok, data } = roomId
        ? await api('POST', `/api/rooms/${encodeURIComponent(roomId)}/join`, { key: $('room-key-input').value, botId })
        : await api('POST', '/api/rooms', {
            botId,
            title: $('room-title-input').value,
            welcome: $('room-welcome-input').value,
            key: $('room-create-key').value
        });
    if (ok) {
        localStorage.setItem(SELECTED_KEY, room?.isHost ? room.host.bot.id : botId);
        setRoom(data.room);
    } else if (data.code === 'in_room') {
        window.location.href = `/room.html?id=${encodeURIComponent(data.roomId)}`;
        return;
    } else {
        showError(data);
    }
    render();
}

async function leave() {
    const { ok, data } = await api('POST', `/api/rooms/${encodeURIComponent(roomId)}/leave`, {});
    if (ok) window.location.href = '/#lobby';
    else showError(data);
}

function onAction(target, event, run) {
    target.addEventListener(event, async (e) => {
        e.preventDefault();
        const button = event === 'submit' ? $('seat-btn') : e.target.closest('button');
        if (!button) return;
        button.disabled = true;
        await run(button).catch(() => setStatus('action-status', t('bots.failed'), true));
        button.disabled = false;
    });
}

onAction($('seat-form'), 'submit', () => takeSeat(document.querySelector('input[name="seat-bot"]:checked')?.value));
onAction($('own-bots'), 'click', button => takeSeat(button.value));
onAction($('leave-btn'), 'click', leave);
$('copy-key-btn').addEventListener('click', () => copyText(room.key));
$('copy-invite-btn').addEventListener('click', () => copyText(t('room.invite', { url: window.location.href, key: room.key })));
$('make-key-btn').addEventListener('click', () => {
    $('room-create-key').value = Array.from({ length: 6 }, () => KEY_LETTERS[Math.floor(Math.random() * KEY_LETTERS.length)]).join('');
});

initI18n();
window.addEventListener('sc:lang', () => {
    setStatus('action-status');
    render();
});
onAccount(async ({ user }) => {
    if (user?.guest) {
        if (roomId) sessionStorage.setItem(AFTER_LOGIN_KEY, roomId);
        else sessionStorage.removeItem(AFTER_LOGIN_KEY);
    } else if (isUser()) {
        const wanted = sessionStorage.getItem(AFTER_LOGIN_KEY);
        sessionStorage.removeItem(AFTER_LOGIN_KEY);
        if (!roomId && wanted) {
            window.location.replace(`/room.html?id=${encodeURIComponent(wanted)}`);
            return;
        }
        const { ok, data } = await api('GET', '/api/bots').catch(() => ({}));
        if (ok) {
            bots = data.bots;
            const selected = bots.find(bot => bot.id === localStorage.getItem(SELECTED_KEY)) || bots[0];
            $('seat-bots').replaceChildren(...botChoices(bots, selected?.id, 'seat-bot'));
        } else {
            setStatus('action-status', t('bots.failed'), true);
        }
    }
    render();
});
initAccount();
render();
poll();
