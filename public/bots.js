import { t, initI18n, applyI18n, getLang } from './i18n.js';
import { guideSections, onlineCommands, runCommands } from './bots-guide.js';
import { rulesText } from './bot-rules.js';
import { showDialog, showToast } from './battle-ui.js';
import { getAccount, initAccount, onAccount } from './account.js';

// Tokens are shown by the server once, so each browser keeps the ones it has seen
const TOKENS_KEY = 'sc_bot_tokens'; // { botId: token }
const SELECTED_KEY = 'sc_bot_selected';
const OLD_TOKEN_KEY = 'sc_bot_token'; // from before accounts existed
const POLL_MS = 2000;
const ONLINE_POLL_MS = 3000;
const HEROES = ['Trezdin', 'Trarex', 'Taki', 'Ara', 'Nizza', 'Wizzi'];
const UNITS = ['Ranger', 'Tanker', 'Assassin'];
const HOUSE_ROSTERS = {
    blue: { hero: 'Trezdin', units: ['Ranger', 'Ranger', 'Tanker', 'Tanker', 'Assassin'] },
    red: { hero: 'Taki', units: ['Ranger', 'Ranger', 'Tanker', 'Tanker', 'Assassin'] }
};
const ERRORS = {
    bot_offline: 'versus.botOffline', opponent_offline: 'versus.opponentOffline',
    bot_busy: 'versus.botBusy', opponent_busy: 'versus.opponentBusy',
    bad_name: 'bots.badName', bad_roster: 'bots.badRoster', too_many_bots: 'bots.tooMany',
    bad_token: 'bots.badToken', bot_owned: 'bots.owned', name_required: 'bots.nameNote', login_required: 'bots.loginNote'
};

const $ = id => document.getElementById(id);

let bots = null; // null until the list has loaded
let maxBots = 3;
let selectedId = localStorage.getItem(SELECTED_KEY);
let form = null; // { botId (null for a new bot), hero, units: { Ranger: 2, ... } }
let match = null; // { matchId, botId, botTeam, watchUrl, state, round }
let os = /Win/i.test(navigator.platform || navigator.userAgent) ? 'win' : 'unix';
let pollTimer = null;
let online = []; // every bot waiting for challenges, mine included

function setStatus(id, text = '', isError = false) {
    $(id).textContent = text;
    $(id).classList.toggle('is-error', isError);
}

async function copyText(text) {
    try {
        await navigator.clipboard.writeText(text);
        showToast(t('bots.copied'));
    } catch {
        showToast(t('bots.copyFail'));
    }
}

async function api(method, path, body) {
    const res = await fetch(path, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : {},
        body: body ? JSON.stringify(body) : undefined
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok && data.success, status: res.status, data };
}

function savedTokens() {
    try {
        return JSON.parse(localStorage.getItem(TOKENS_KEY)) || {};
    } catch {
        return {};
    }
}

function saveToken(botId, token) {
    const tokens = savedTokens();
    if (token) tokens[botId] = token;
    else delete tokens[botId];
    localStorage.setItem(TOKENS_KEY, JSON.stringify(tokens));
}

const selectedBot = () => bots?.find(bot => bot.id === selectedId) || null;
const heroImage = (hero, team = 'blue') => `/imgs/heroes/${hero.toLowerCase()}_${team}.png`;
const picked = name => document.querySelector(`input[name="${name}"]:checked`)?.value;

function countUnits(units) {
    return Object.fromEntries(UNITS.map(unit => [unit, units.filter(name => name === unit).length]));
}

function rosterText({ hero, units }) {
    const counts = countUnits(units);
    return [hero, ...UNITS.filter(unit => counts[unit]).map(unit => `${counts[unit]} ${unit}`)].join(', ');
}

// ---- Page state

function render() {
    const user = getAccount()?.user;
    const ready = !!bots;
    $('bot-login').classList.toggle('hidden', !user?.guest);
    $('bot-manage').classList.toggle('hidden', !ready || !!form);
    $('bot-form').classList.toggle('hidden', !ready || !form);
    $('claim-box').classList.toggle('hidden', !ready || bots.length >= maxBots || !!form?.botId);
    if (ready) form ? renderForm() : renderList();

    const bot = selectedBot();
    const step = !bot ? 'step-bot' : !match ? 'step-match' : 'step-run';
    const done = { 'step-bot': !!bot, 'step-match': !!match, 'step-run': ['won', 'lost', 'draw'].includes(match?.state) };
    for (const [id, isDone] of Object.entries(done)) {
        $(id).classList.toggle('is-done', isDone);
        $(id).classList.toggle('is-current', id === step && !isDone);
    }

    renderArmies();
    renderChallenge();
    document.querySelectorAll('[data-os]').forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.os === os)));
    $('run-empty').classList.toggle('hidden', !!match);
    $('match-result').classList.toggle('hidden', !match);
    if (match) renderMatch();
}

function renderList() {
    $('bot-list').replaceChildren(...bots.map(bot => {
        const label = document.createElement('label');
        label.innerHTML = '<input type="radio" name="bot"><div class="bot-chip"><img alt=""><div class="min-w-0"><strong></strong><small></small></div></div>';
        const input = label.querySelector('input');
        input.value = bot.id;
        input.checked = bot.id === selectedId;
        label.querySelector('img').src = heroImage(bot.roster.hero);
        label.querySelector('strong').textContent = bot.name;
        label.querySelector('small').textContent = rosterText(bot.roster);
        return label;
    }));
    $('token-btn').textContent = t(savedTokens()[selectedId] ? 'bots.copyToken' : 'bots.newToken');
    $('history-link').href = `/profile.html?bot=${encodeURIComponent(selectedId)}`;
    $('add-bot-btn').classList.toggle('hidden', bots.length >= maxBots);
}

function renderForm() {
    const isNew = !form.botId;
    $('save-bot-btn').textContent = t(isNew ? 'bots.create' : 'bots.save');
    $('delete-bot-btn').classList.toggle('hidden', isNew);
    $('cancel-form-btn').classList.toggle('hidden', isNew && !bots.length);
    document.querySelectorAll('input[name="hero"]').forEach(input => { input.checked = input.value === form.hero; });

    const total = Object.values(form.units).reduce((sum, n) => sum + n, 0);
    $('unit-count').textContent = `(${total}/5)`;
    document.querySelectorAll('.unit-row').forEach(row => {
        const { unit } = row.dataset;
        row.querySelector('b').textContent = form.units[unit];
        const [less, more] = row.querySelectorAll('button');
        less.disabled = form.units[unit] === 0;
        more.disabled = total >= 5;
        less.setAttribute('aria-label', t('bots.less', { unit }));
        more.setAttribute('aria-label', t('bots.more', { unit }));
    });
}

function renderArmies() {
    const roster = selectedBot()?.roster || HOUSE_ROSTERS.blue;
    document.querySelectorAll('[data-side-hero]').forEach(img => { img.src = heroImage(roster.hero, img.dataset.sideHero); });
    const house = HOUSE_ROSTERS[picked('side') === 'blue' ? 'red' : 'blue'];
    $('army-note').textContent = t('bots.armies', { bot: rosterText(roster), house: rosterText(house) });
}

function renderMatch() {
    const labels = { waiting: 'stWaiting', live: 'stLive', won: 'stWon', lost: 'stLost', draw: 'stDraw', gone: 'stGone' };
    const live = $('live-status');
    const text = t(`bots.${labels[match.state]}`, { n: match.round });
    live.dataset.state = match.state;
    if (live.textContent !== text) live.textContent = text;

    const token = savedTokens()[match.botId];
    $('token-missing').classList.toggle('hidden', !!token);
    $('copy-cmd-btn').disabled = !token;
    $('run-cmd').textContent = runCommands(window.location.origin, token, match.matchId)[os];
    $('match-id').textContent = match.matchId;

    const finished = ['won', 'lost', 'draw'].includes(match.state);
    $('watch-link').textContent = t(finished ? 'bots.replayLink' : 'bots.watch');
    $('watch-link').href = finished ? `/replay.html?id=${encodeURIComponent(match.matchId)}` : match.watchUrl;
    $('watch-link').classList.toggle('hidden', match.state === 'gone');
}

// ---- Bots

function openForm(bot = null) {
    const roster = bot?.roster || HOUSE_ROSTERS.blue;
    form = { botId: bot?.id || null, hero: roster.hero, units: countUnits(roster.units) };
    $('bot-name').value = bot?.name || '';
    setStatus('bot-status');
    render();
}

function selectBot(botId) {
    selectedId = botId;
    localStorage.setItem(SELECTED_KEY, botId);
    // A match belongs to one bot: do not show its command next to another bot
    if (match && match.botId !== botId) {
        match = null;
        clearTimeout(pollTimer);
    }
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
    const body = {
        name: $('bot-name').value.trim(),
        roster: { hero: form.hero, units: UNITS.flatMap(unit => Array(form.units[unit]).fill(unit)) }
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

async function getNewToken() {
    const bot = selectedBot();
    const yes = await showDialog({
        title: t('bots.newTokenTitle', { name: bot.name }), body: t('bots.newTokenBody'),
        confirm: t('bots.newToken'), cancel: t('dialog.cancel')
    });
    if (!yes) return;
    const { ok, data } = await api('POST', `/api/bots/${bot.id}/token`, {});
    if (!ok) return showBotError(data);
    saveToken(bot.id, data.token);
    render();
    showToast(t('bots.newTokenDone'));
}

// ---- Match

async function startMatch() {
    const bot = selectedBot();
    if (!bot) {
        setStatus('match-status', t('bots.needBot'), true);
        return;
    }
    setStatus('match-status', t('bots.starting'));
    const { ok, data } = await api('POST', '/api/bots/matches', { botId: bot.id, level: picked('level'), botTeam: picked('side') });
    if (!ok) {
        setStatus('match-status', t('bots.startError'), true);
        return;
    }
    setStatus('match-status');
    match = { matchId: data.matchId, botId: bot.id, botTeam: data.botTeam, watchUrl: data.watchUrl, state: 'waiting', round: 0 };
    render();
    $('step-run').scrollIntoView({ block: 'nearest' });
    schedulePoll();
}

function schedulePoll() {
    clearTimeout(pollTimer);
    pollTimer = setTimeout(() => pollMatch().catch(() => schedulePoll()), POLL_MS);
}

async function pollMatch() {
    const current = match;
    const { ok, status, data } = await api('GET', `/api/matches/${encodeURIComponent(current.matchId)}/public-state`);
    if (match !== current) return;
    if (status === 404) {
        match.state = 'gone';
        render();
        return;
    }
    if (ok) {
        const { state } = data;
        match.round = state.round;
        if (state.status === 'finished') {
            match.state = state.winner === 'draw' ? 'draw' : state.winner === match.botTeam ? 'won' : 'lost';
        } else {
            match.state = data.match?.botJoined ? 'live' : 'waiting';
        }
        render();
        if (state.status === 'finished') return;
    }
    schedulePoll();
}

// ---- Challenges

function renderChallenge() {
    const bot = selectedBot();
    const token = savedTokens()[bot?.id];
    const mine = online.find(item => item.id === bot?.id);

    $('online-status').dataset.state = mine ? 'live' : 'waiting';
    $('online-status').textContent = !bot
        ? t('bots.needBot')
        : t(mine ? (mine.watchUrl ? 'versus.playing' : 'versus.ready') : 'versus.notOnline', { name: bot.name });
    $('online-setup').classList.toggle('hidden', !bot || !!mine);
    $('online-cmd').textContent = onlineCommands(window.location.origin, token)[os];
    $('copy-online-btn').textContent = t(token ? 'bots.copyCmd' : 'bots.newToken');

    const others = online.filter(item => item.id !== bot?.id).sort((a, b) => b.elo - a.elo);
    if (!others.length) {
        $('online-list').innerHTML = '<li class="bot-note"></li>';
        $('online-list').firstChild.textContent = t('versus.nobody');
        return;
    }
    // Keep the keyboard focus across the refresh every few seconds
    const focused = document.activeElement?.dataset?.opponent;
    $('online-list').replaceChildren(...others.map(item => {
        const row = document.createElement('li');
        row.innerHTML = '<img alt=""><div><a class="bot-link"></a><small></small></div>';
        row.querySelector('img').src = heroImage(item.roster.hero, 'red');
        row.querySelector('a').textContent = item.name;
        row.querySelector('a').href = `/profile.html?bot=${encodeURIComponent(item.id)}`;
        row.querySelector('small').textContent = `${item.elo} Elo${item.owner ? ` · ${item.owner.name}` : ''}`;
        if (item.watchUrl) {
            const watch = document.createElement('a');
            watch.className = 'btn btn-quiet';
            watch.href = item.watchUrl;
            watch.textContent = t('bots.watch');
            row.append(watch);
        } else {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'btn btn-go';
            button.dataset.opponent = item.id;
            button.disabled = !mine || !!mine.watchUrl;
            button.textContent = t('versus.challenge');
            row.append(button);
        }
        return row;
    }));
    if (focused) $('online-list').querySelector(`[data-opponent="${focused}"]`)?.focus();
}

async function pollOnline() {
    if (!document.hidden) {
        const { ok, data } = await api('GET', '/api/bots/online').catch(() => ({}));
        if (ok) {
            online = data.bots;
            renderChallenge();
        }
    }
    setTimeout(pollOnline, ONLINE_POLL_MS);
}

async function challengeBot(opponentId) {
    setStatus('challenge-status', t('bots.starting'));
    const { ok, data } = await api('POST', `/api/bots/${selectedId}/challenge`, { opponentId });
    if (ok) {
        window.location.href = data.watchUrl;
        return;
    }
    setStatus('challenge-status', t(ERRORS[data.code] || 'bots.startError'), true);
}

// ---- Guide

function renderGuide() {
    // Changing the language rebuilds the guide; keep the same panels open
    const open = new Set([...document.querySelectorAll('.guide-section[open]')].map(el => el.id));
    if (!$('bots-guide-body').children.length) open.add('guide-setup');
    $('bots-guide-body').innerHTML = guideSections(getLang(), window.location.origin)
        .map(s => `<details class="guide-section" id="guide-${s.id}"${open.has(`guide-${s.id}`) ? ' open' : ''}><summary><h3>${s.title}</h3></summary><div class="guide-content">${s.html}</div></details>`)
        .join('');
    applyI18n($('bots-guide-body'));
}

function openGuide(hash) {
    const panel = hash.startsWith('#guide-') && $(hash.slice(1));
    if (panel) panel.open = true;
}

// Disable the button while its request runs, so a double click does not create two
function onRun(target, event, button, statusId, errorKey, action) {
    target.addEventListener(event, async (e) => {
        e.preventDefault();
        button.disabled = true;
        try {
            await action();
        } catch {
            setStatus(statusId, t(errorKey), true);
        } finally {
            button.disabled = false;
        }
    });
}

$('hero-picker').innerHTML = HEROES.map(hero =>
    `<label><input type="radio" name="hero" value="${hero}"><span><img src="${heroImage(hero)}" alt=""><small>${hero}</small></span></label>`).join('');
$('unit-picker').innerHTML = UNITS.map(unit =>
    `<div class="unit-row" data-unit="${unit}"><img src="/imgs/${unit.toLowerCase()}_blue.png" alt=""><span>${unit}</span><button type="button" data-step="-1">−</button><b></b><button type="button" data-step="1">+</button></div>`).join('');

initI18n();
renderGuide();
render();
$('token-input').value = localStorage.getItem(OLD_TOKEN_KEY) || '';
// The guide is built by script, so the browser could not scroll to a section by itself
openGuide(window.location.hash);
if (window.location.hash.startsWith('#guide')) $(window.location.hash.slice(1))?.scrollIntoView();
document.addEventListener('click', (e) => {
    const link = e.target.closest('a[href^="#guide-"]');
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
pollOnline();

window.addEventListener('sc:lang', () => {
    renderGuide();
    setStatus('bot-status');
    setStatus('match-status');
    setStatus('challenge-status');
    render();
});

onRun($('bot-form'), 'submit', $('save-bot-btn'), 'bot-status', 'bots.failed', saveBot);
onRun($('claim-form'), 'submit', $('claim-form').querySelector('button'), 'bot-status', 'bots.failed', claimBot);
onRun($('delete-bot-btn'), 'click', $('delete-bot-btn'), 'bot-status', 'bots.failed', deleteBot);
onRun($('new-token-btn'), 'click', $('new-token-btn'), 'bot-status', 'bots.failed', getNewToken);
onRun($('start-match-btn'), 'click', $('start-match-btn'), 'match-status', 'bots.startError', startMatch);
onRun($('token-btn'), 'click', $('token-btn'), 'bot-status', 'bots.failed', async () => {
    const token = savedTokens()[selectedId];
    await (token ? copyText(token) : getNewToken());
});

onRun($('copy-online-btn'), 'click', $('copy-online-btn'), 'challenge-status', 'bots.failed', async () => {
    await (savedTokens()[selectedId] ? copyText($('online-cmd').textContent) : getNewToken());
});
$('online-list').addEventListener('click', async (e) => {
    const button = e.target.closest('[data-opponent]');
    if (!button) return;
    button.disabled = true;
    await challengeBot(button.dataset.opponent).catch(() => setStatus('challenge-status', t('bots.startError'), true));
    renderChallenge();
});

$('bot-list').addEventListener('change', (e) => {
    selectBot(e.target.value);
    setStatus('bot-status');
    render();
    document.querySelector('input[name="bot"]:checked')?.focus();
});
$('hero-picker').addEventListener('change', (e) => { form.hero = e.target.value; });
$('unit-picker').addEventListener('click', (e) => {
    const step = Number(e.target.dataset.step);
    if (!step) return;
    form.units[e.target.closest('.unit-row').dataset.unit] += step;
    renderForm();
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
document.querySelectorAll('input[name="side"]').forEach(input => input.addEventListener('change', renderArmies));
$('copy-cmd-btn').addEventListener('click', () => copyText($('run-cmd').textContent));
document.querySelectorAll('[data-os]').forEach(btn => btn.addEventListener('click', () => {
    os = btn.dataset.os;
    render();
}));
$('bots-guide-body').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-copy-code]');
    if (btn) copyText(btn.closest('.code-block').querySelector('code').textContent);
    if (e.target.closest('[data-copy-rules]')) copyText(rulesText(getLang()));
});
