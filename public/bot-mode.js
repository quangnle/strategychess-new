import { t, initI18n, applyI18n, getLang } from './i18n.js';
import { guideSections } from './bots-guide.js';
import { rulesText } from './bot-rules.js';
import { showDialog } from './battle-ui.js';
import { getAccount, initAccount, onAccount } from './account.js';
import {
    $, SELECTED_KEY, api, botChoices, copyText, onRun,
    replaceToken, runCommand, savedTokens, saveToken, setStatus, showOnline
} from './bot-common.js';
import { armyPickMarkup, mountArmyPick } from './army-pick.js';
import { escapeHtml, face } from './ui.js';

const MODE = document.documentElement.dataset.mode; // 'ai', 'versus' or 'self'
const OLD_TOKEN_KEY = 'sc_bot_token'; // from before accounts existed
const POLL_MS = 3000;
const DEFAULT_ROSTER = { hero: 'Trezdin', units: ['Ranger', 'Ranger', 'Tanker', 'Tanker', 'Assassin'] };
const ERRORS = {
    bot_offline: 'bots.offline', bot_busy: 'bots.busy',
    bad_name: 'bots.badName', bad_roster: 'bots.badRoster', too_many_bots: 'bots.tooMany',
    bad_token: 'bots.badToken', bot_owned: 'bots.owned', name_required: 'bots.nameNote', login_required: 'bots.loginNote',
    active_match: 'home.activeMatch'
};

let bots = null; // null until the list has loaded
let maxBots = 3;
let selectedId = localStorage.getItem(SELECTED_KEY);
let rooms = null; // null until the list has loaded
let form = null; // { botId (null for a new bot), hero, units: ['Ranger', ...] in stand order }
let humanArmy = { hero: DEFAULT_ROSTER.hero, units: [...DEFAULT_ROSTER.units] };
let botArmyPick = null;
let humanArmyPick = null;

const selectedBot = () => bots?.find(bot => bot.id === selectedId) || null;
const picked = name => document.querySelector(`input[name="${name}"]:checked`)?.value;

// ---- Page state

function render() {
    const user = getAccount()?.user;
    const ready = !!bots;
    $('bot-login').classList.toggle('hidden', !user?.guest);
    $('bot-manage').classList.toggle('hidden', !ready || !!form);
    $('bot-form').classList.toggle('hidden', !ready || !form);
    $('claim-box').classList.toggle('hidden', !ready || bots.length >= maxBots || !!form?.botId);
    if (ready) form ? renderForm() : renderList();

    renderOnline();
}

// Steps 2 and 3 depend on whether the bot program is running
function renderOnline() {
    const bot = selectedBot();
    const step = !bot ? 'step-bot' : !bot.online ? 'step-online' : 'step-play';
    const done = { 'step-bot': !!bot, 'step-online': !!bot?.online, 'step-play': false };
    for (const [id, isDone] of Object.entries(done)) {
        $(id).classList.toggle('is-done', isDone);
        $(id).classList.toggle('is-current', id === step);
    }
    const text = !bot ? t('bots.needBot')
        : t(bot.watchUrl ? 'bots.stPlaying' : bot.online ? 'bots.stOnline' : 'bots.stOffline', { name: bot.name });
    if (bots) showOnline($('bot-list'), bots);
    $('online-status').dataset.state = bot?.online ? 'live' : 'waiting';
    if ($('online-status').textContent !== text) $('online-status').textContent = text;
    $('online-setup').classList.toggle('hidden', !bot || bot.online);
    $('playing-link').classList.toggle('hidden', !bot?.watchUrl);
    if (bot?.watchUrl) $('playing-link').href = bot.watchUrl;
    if ($('start-match-btn')) $('start-match-btn').disabled = !bot?.online || !!bot.watchUrl;
    if ($('start-practice-btn')) $('start-practice-btn').disabled = !bot?.online || !!bot.watchUrl;
    if (MODE === 'self' && bot?.watchUrl) {
        $('playing-link').textContent = t('mode.selfResume');
        $('playing-link').href = bot.watchUrl;
    }
    renderCommand();
    if (MODE === 'self') renderHumanArmy();
}

function renderList() {
    $('bot-list').replaceChildren(...botChoices(bots, selectedId, 'bot'));
    const token = savedTokens()[selectedId] || '';
    $('bot-token-value').value = token;
    $('bot-token-value').placeholder = token ? '' : 'scb_...';
    $('copy-token-btn').disabled = !token;
    $('bot-token-missing').classList.toggle('hidden', !!token);
    $('history-link').href = `/profile.html?bot=${encodeURIComponent(selectedId)}`;
    $('add-bot-btn').classList.toggle('hidden', bots.length >= maxBots);
    $('bot-count').textContent = t('bots.count', { n: bots.length, max: maxBots });
}

function renderForm() {
    const isNew = !form.botId;
    $('save-bot-btn').textContent = t(isNew ? 'bots.create' : 'bots.save');
    $('delete-bot-btn').classList.toggle('hidden', isNew);
    $('cancel-form-btn').classList.toggle('hidden', isNew && !bots.length);
    botArmyPick?.render();
}

// ---- Bots

function openForm(bot = null) {
    const roster = bot?.roster || DEFAULT_ROSTER;
    form = { botId: bot?.id || null, hero: roster.hero, units: [...roster.units] };
    $('bot-name').value = bot?.name || '';
    setStatus('bot-status');
    render();
}

function selectBot(botId) {
    selectedId = botId;
    localStorage.setItem(SELECTED_KEY, botId);
}

async function loadBots() {
    const { ok, data } = await api('GET', '/api/bots');
    if (!ok) return;
    ({ bots, max: maxBots } = data);
    if (!selectedBot()) selectedId = bots[0]?.id || null;
    form = null;
    if (!bots.length) openForm();
    render();
}

function showBotError(data) {
    setStatus('bot-status', t(ERRORS[data.code] || 'bots.failed'), true);
}

async function saveBot() {
    if (form.units.length !== 5) {
        setStatus('bot-status', t('bots.badRoster'), true);
        return;
    }
    const body = {
        name: $('bot-name').value.trim(),
        roster: { hero: form.hero, units: [...form.units] }
    };
    const { botId } = form;
    const { ok, data } = botId
        ? await api('PATCH', `/api/bots/${botId}`, body)
        : await api('POST', '/api/bots', body);
    if (!ok) return showBotError(data);
    if (data.token) saveToken(data.bot.id, data.token);
    selectBot(data.bot.id);
    await loadBots();
    setStatus('bot-status', botId ? t('bots.saved') : t('bots.created', { name: data.bot.name }));
}

async function deleteBot() {
    const bot = selectedBot();
    const yes = await showDialog({
        title: t('bots.deleteTitle', { name: bot.name }), body: t('bots.deleteBody'),
        confirm: t('bots.delete'), cancel: t('dialog.cancel'), danger: true
    });
    if (!yes) return;
    const { ok, data } = await api('DELETE', `/api/bots/${bot.id}`);
    if (!ok) return showBotError(data);
    saveToken(bot.id, null);
    selectBot(null);
    localStorage.removeItem(SELECTED_KEY);
    await loadBots();
    setStatus('bot-status', t('bots.deleted'));
}

async function claimBot() {
    const token = $('token-input').value.trim();
    const { ok, data } = await api('POST', '/api/bots/claim', { token });
    if (!ok) return showBotError(data);
    $('token-input').value = '';
    $('claim-box').open = false;
    if (localStorage.getItem(OLD_TOKEN_KEY) === token) localStorage.removeItem(OLD_TOKEN_KEY);
    saveToken(data.bot.id, token);
    selectBot(data.bot.id);
    await loadBots();
    setStatus('bot-status', t('bots.claimed', { name: data.bot.name }));
}

// Rooms waiting for an opponent, and the person's own room
function renderRooms() {
    if (!rooms) return;
    if (!rooms.length) {
        $('room-list').innerHTML = `<p class="empty">${escapeHtml(t('mode.noRooms'))}</p>`;
        return;
    }
    $('room-list').replaceChildren(...rooms.map(room => {
        const row = document.createElement('div');
        row.className = 'row';
        row.innerHTML = `${face(room.host.user.name)}
            <div class="row-text"><b>${escapeHtml(room.title || room.host.bot?.name || '?')}</b><small>${escapeHtml(room.welcome || t(room.isMember ? 'home.yourRoom' : 'home.createdBy', { name: room.host.user.name }))}</small></div>
            <a class="btn s" href="/room.html?id=${encodeURIComponent(room.id)}">${escapeHtml(t(room.isMember ? 'home.backToRoom' : room.hasKey ? 'mode.enterKey' : 'home.joinBtn'))}</a>`;
        return row;
    }));
}

async function pollRooms() {
    if (!document.hidden) {
        const { ok, data } = await api('GET', '/api/rooms').catch(() => ({}));
        // Redraw only on a change, so a focused link keeps its focus
        if (ok && JSON.stringify(data.rooms) !== JSON.stringify(rooms)) {
            rooms = data.rooms;
            renderRooms();
        }
    }
    setTimeout(pollRooms, POLL_MS);
}

// Whether the bots are running, without touching a form being filled in
async function pollBots() {
    if (!document.hidden && bots) {
        const { ok, data } = await api('GET', '/api/bots').catch(() => ({}));
        if (ok) {
            for (const bot of bots) {
                const fresh = data.bots.find(item => item.id === bot.id);
                bot.online = !!fresh?.online;
                bot.watchUrl = fresh?.watchUrl || null;
            }
            renderOnline();
        }
    }
    setTimeout(pollBots, POLL_MS);
}

// ---- Match against House AI

async function startMatch() {
    setStatus('match-status', t('bots.starting'));
    const { ok, data } = await api('POST', '/api/bots/matches', { botId: selectedId, level: picked('level'), botTeam: picked('side') });
    if (ok) window.location.href = data.watchUrl;
    else setStatus('match-status', t(ERRORS[data.code] || 'bots.startError'), true);
}

function renderHumanArmy() {
    humanArmyPick?.render();
}

async function startPractice() {
    setStatus('practice-status', t('bots.starting'));
    if (humanArmy.units.length !== 5) {
        setStatus('practice-status', t('bots.badRoster'), true);
        return;
    }
    const { ok, data } = await api('POST', '/api/bots/practice', {
        botId: selectedId,
        botTeam: picked('self-side'),
        roster: { hero: humanArmy.hero, units: [...humanArmy.units] }
    });
    if (ok) window.location.href = data.playUrl;
    else setStatus('practice-status', t(ERRORS[data.code] || 'bots.startError'), true);
}

// ---- Guide

function renderGuide() {
    // Changing the language rebuilds the guide; keep the same panels open
    const open = new Set([...document.querySelectorAll('.guide-section[open]')].map(el => el.id));
    const panel = s => `<details class="guide-section" id="guide-${s.id}"${open.has(`guide-${s.id}`) ? ' open' : ''}><summary><h3>${s.title}</h3></summary><div class="guide-content">${s.html}</div></details>`;
    const sections = guideSections(getLang(), window.location.origin, MODE);
    const html = reference => sections.filter(s => !!s.reference === reference).map(panel).join('');
    $('bots-guide-body').innerHTML = `${html(false)}<h3 class="guide-group">${t('mode.reference')}</h3>${html(true)}`;
    applyI18n($('bots-guide-body'));
}

// '#guide' alone is for people who have never done this: show them how it works
function openGuide(hash) {
    const panel = hash === '#guide' ? $('guide-howto') : hash.startsWith('#guide-') && $(hash.slice(1));
    if (panel) panel.open = true;
}

const renderCommand = runCommand($('run-command'), selectedBot, render, () => setStatus('run-status', t('bots.failed'), true));

initI18n();
$('bot-army').innerHTML = armyPickMarkup();
applyI18n($('bot-army'));
botArmyPick = mountArmyPick($('bot-army'), () => form, () => botArmyPick.render());
if ($('human-army')) {
    $('human-army').innerHTML = armyPickMarkup();
    applyI18n($('human-army'));
    humanArmyPick = mountArmyPick($('human-army'), () => humanArmy, () => humanArmyPick.render());
}
renderGuide();
render();
$('token-input').value = localStorage.getItem(OLD_TOKEN_KEY) || '';
// The guide is built by script, so the browser could not scroll to a section by itself
openGuide(window.location.hash);
if (window.location.hash.startsWith('#guide')) $(window.location.hash.slice(1))?.scrollIntoView();
document.addEventListener('click', (e) => {
    const link = e.target.closest('a[href^="#guide"]');
    if (link) openGuide(link.getAttribute('href'));
});
// The title stays at the top while reading. Closing from there must not lose the place.
$('bots-guide-body').addEventListener('toggle', (e) => {
    if (!e.target.open && e.target.getBoundingClientRect().top < 0) e.target.scrollIntoView();
}, true);

onAccount(({ user }) => {
    render();
    if (user && !user.guest && !user.needsName) loadBots().catch(() => setStatus('bot-status', t('bots.failed'), true));
});
initAccount();
pollBots();
if (MODE === 'versus') pollRooms();

window.addEventListener('sc:lang', () => {
    renderGuide();
    setStatus('bot-status');
    setStatus('match-status');
    setStatus('run-status');
    renderRooms();
    botArmyPick?.refresh();
    humanArmyPick?.refresh();
    render();
});

onRun($('bot-form'), 'submit', $('save-bot-btn'), 'bot-status', 'bots.failed', saveBot);
onRun($('claim-form'), 'submit', $('claim-form').querySelector('button'), 'bot-status', 'bots.failed', claimBot);
onRun($('delete-bot-btn'), 'click', $('delete-bot-btn'), 'bot-status', 'bots.failed', deleteBot);
onRun($('delete-bot-manage-btn'), 'click', $('delete-bot-manage-btn'), 'bot-status', 'bots.failed', deleteBot);
$('start-match-btn')?.addEventListener('click', async () => {
    $('start-match-btn').disabled = true;
    await startMatch().catch(() => setStatus('match-status', t('bots.startError'), true));
    renderOnline();
});
$('start-practice-btn')?.addEventListener('click', async () => {
    $('start-practice-btn').disabled = true;
    await startPractice().catch(() => setStatus('practice-status', t('bots.startError'), true));
    renderOnline();
});
onRun($('copy-token-btn'), 'click', $('copy-token-btn'), 'bot-status', 'bots.failed', async () => {
    const token = savedTokens()[selectedId];
    if (token) await copyText(token);
});
onRun($('token-btn'), 'click', $('token-btn'), 'bot-status', 'bots.failed', async () => {
    if (await replaceToken(selectedBot())) render();
});

$('bot-list').addEventListener('change', (e) => {
    selectBot(e.target.value);
    setStatus('bot-status');
    setStatus('match-status');
    render();
    document.querySelector('input[name="bot"]:checked')?.focus();
});
$('edit-bot-btn').addEventListener('click', () => openForm(selectedBot()));
$('add-bot-btn').addEventListener('click', () => {
    openForm();
    $('bot-name').focus();
});
$('cancel-form-btn').addEventListener('click', () => {
    form = null;
    setStatus('bot-status');
    render();
});
$('bots-guide-body').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-copy-code]');
    if (btn) copyText(btn.closest('.code-block').querySelector('code').textContent);
    if (e.target.closest('[data-copy-rules]')) copyText(rulesText(getLang()));
});
