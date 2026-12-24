import { t, initI18n, applyI18n, getLang } from './i18n.js';
import { guideSections, runCommands } from './bots-guide.js';
import { showToast } from './battle-ui.js';

const TOKEN_KEY = 'sc_bot_token';
const NAME_KEY = 'sc_bot_name';
const POLL_MS = 2000;

const $ = id => document.getElementById(id);

let bot = null; // { token, name }
let match = null; // { matchId, token, botTeam, watchUrl, state, round }
let changingBot = false;
let os = /Win/i.test(navigator.platform || navigator.userAgent) ? 'win' : 'unix';
let pollTimer = null;
let tocObserver = null;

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

async function api(path, { token, body } = {}) {
    const res = await fetch(path, {
        method: body ? 'POST' : 'GET',
        headers: {
            ...(body ? { 'Content-Type': 'application/json' } : {}),
            ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: body ? JSON.stringify(body) : undefined
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok && data.success, status: res.status, data };
}

// ---- Page state

function render() {
    const showForm = !bot || changingBot;
    $('bot-current').classList.toggle('hidden', showForm);
    $('bot-form').classList.toggle('hidden', !showForm);
    $('cancel-change-btn').classList.toggle('hidden', !(bot && changingBot));
    if (bot) {
        $('bot-current-name').textContent = bot.name;
        $('bot-token').textContent = `${bot.token.slice(0, 8)}…${bot.token.slice(-4)}`;
    }

    const step = !bot ? 'step-bot' : !match ? 'step-match' : 'step-run';
    const done = { 'step-bot': !!bot, 'step-match': !!match, 'step-run': ['won', 'lost', 'draw'].includes(match?.state) };
    for (const [id, isDone] of Object.entries(done)) {
        $(id).classList.toggle('is-done', isDone);
        $(id).classList.toggle('is-current', id === step && !isDone);
    }

    $('run-empty').classList.toggle('hidden', !!match);
    $('match-result').classList.toggle('hidden', !match);
    if (match) renderMatch();
}

function renderMatch() {
    const labels = { waiting: 'stWaiting', live: 'stLive', won: 'stWon', lost: 'stLost', draw: 'stDraw', gone: 'stGone' };
    const live = $('live-status');
    const text = t(`bots.${labels[match.state]}`, { n: match.round });
    live.dataset.state = match.state;
    if (live.textContent !== text) live.textContent = text;

    $('run-cmd').textContent = runCommands(window.location.origin, match.token, match.matchId)[os];
    document.querySelectorAll('[data-os]').forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.os === os)));
    $('match-id').textContent = match.matchId;

    const finished = ['won', 'lost', 'draw'].includes(match.state);
    $('watch-link').textContent = t(finished ? 'bots.replayLink' : 'bots.watch');
    $('watch-link').href = finished ? `/replay.html?id=${encodeURIComponent(match.matchId)}` : match.watchUrl;
    $('watch-link').classList.toggle('hidden', match.state === 'gone');
}

function setBot(token, name) {
    bot = { token, name };
    changingBot = false;
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(NAME_KEY, name);
    render();
}

// ---- Actions

async function createBot() {
    setStatus('bot-status', t('bots.creating'));
    const { ok, status, data } = await api('/api/bots', { body: { name: $('bot-name').value.trim() } });
    if (!ok) {
        setStatus('bot-status', t(status === 400 ? 'bots.badName' : 'bots.createError'), true);
        return;
    }
    setBot(data.token, data.bot.name);
    setStatus('bot-status', t('bots.created', { name: data.bot.name }));
}

async function useToken() {
    const token = $('token-input').value.trim();
    const { ok, data } = token ? await api('/api/bots/me', { token }) : { ok: false };
    if (!ok) {
        setStatus('bot-status', t('bots.badToken'), true);
        return;
    }
    $('token-input').value = '';
    setBot(token, data.bot.name);
    setStatus('bot-status');
}

async function startMatch() {
    if (!bot) {
        setStatus('match-status', t('bots.needToken'), true);
        $('bot-name').focus();
        return;
    }
    setStatus('match-status', t('bots.starting'));
    const picked = name => document.querySelector(`input[name="${name}"]:checked`).value;
    const { ok, status, data } = await api('/api/bots/matches', {
        token: bot.token,
        body: { level: picked('level'), botTeam: picked('side') }
    });
    if (!ok) {
        setStatus('match-status', t(status === 401 ? 'bots.badToken' : 'bots.startError'), true);
        return;
    }
    setStatus('match-status');
    match = { matchId: data.matchId, token: bot.token, botTeam: data.botTeam, watchUrl: data.watchUrl, state: 'waiting', round: 0 };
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
    const { ok, status, data } = await api(`/api/matches/${encodeURIComponent(current.matchId)}/public-state`);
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

// ---- Guide

function renderGuide() {
    const sections = guideSections(getLang(), window.location.origin);
    $('guide-toc').innerHTML = sections.map(s => `<a href="#guide-${s.id}">${s.title}</a>`).join('');
    $('bots-guide-body').innerHTML = sections
        .map(s => `<section class="guide-section" id="guide-${s.id}"><h3>${s.title}</h3>${s.html}</section>`)
        .join('');
    applyI18n($('bots-guide-body'));

    tocObserver?.disconnect();
    tocObserver = new IntersectionObserver(entries => {
        const hit = entries.find(entry => entry.isIntersecting);
        if (!hit) return;
        $('guide-toc').querySelectorAll('a').forEach(a =>
            a.setAttribute('aria-current', String(a.getAttribute('href') === `#${hit.target.id}`)));
    }, { rootMargin: '-15% 0px -75% 0px' });
    document.querySelectorAll('.guide-section').forEach(el => tocObserver.observe(el));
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

initI18n();
renderGuide();

const savedToken = localStorage.getItem(TOKEN_KEY);
if (savedToken) bot = { token: savedToken, name: localStorage.getItem(NAME_KEY) || 'Bot' };
render();
// The guide is built by script, so the browser could not scroll to a section by itself
if (window.location.hash.startsWith('#guide')) $(window.location.hash.slice(1))?.scrollIntoView();

window.addEventListener('sc:lang', () => {
    renderGuide();
    setStatus('bot-status');
    setStatus('match-status');
    render();
});

onRun($('create-bot-form'), 'submit', $('create-bot-btn'), 'bot-status', 'bots.createError', createBot);
onRun($('use-token-form'), 'submit', $('use-token-form').querySelector('button'), 'bot-status', 'bots.createError', useToken);
onRun($('start-match-btn'), 'click', $('start-match-btn'), 'match-status', 'bots.startError', startMatch);

$('change-bot-btn').addEventListener('click', () => {
    changingBot = true;
    setStatus('bot-status');
    render();
    $('bot-name').focus();
});
$('cancel-change-btn').addEventListener('click', () => {
    changingBot = false;
    setStatus('bot-status');
    render();
});
$('copy-token-btn').addEventListener('click', () => copyText(bot.token));
$('copy-cmd-btn').addEventListener('click', () => copyText($('run-cmd').textContent));
document.querySelectorAll('[data-os]').forEach(btn => btn.addEventListener('click', () => {
    os = btn.dataset.os;
    render();
}));
$('bots-guide-body').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-copy-code]');
    if (btn) copyText(btn.closest('.code-block').querySelector('code').textContent);
});
