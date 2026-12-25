import { t, getLang, initI18n } from './i18n.js';
import { showDialog, showToast } from './battle-ui.js';

const LIVE_MS = 5000;
const $ = id => document.getElementById(id);

let tab = ['live', 'matches', 'players', 'bots'].includes(window.location.hash.slice(1)) ? window.location.hash.slice(1) : 'live';
let items = [];
let next = null;
let counts = null;
let request = 0; // only the newest answer is shown

async function api(method, url, body) {
    try {
        const res = await fetch(`/api/admin${url}`, {
            method,
            headers: body && { 'Content-Type': 'application/json' },
            body: body && JSON.stringify(body)
        });
        const data = await res.json();
        if (data.code === 'admin_required') showLogin();
        return data;
    } catch {
        return { success: false };
    }
}

function errorText(code) {
    const key = `admin.err.${code}`;
    const text = t(key);
    return text === key ? t('admin.err.other') : text;
}

function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter(child => child !== null && child !== undefined));
    return node;
}

const link = (href, textContent, className = '') => el('a', { href, textContent, className });
const profile = (type, { id, name }) => link(`/profile.html?${type}=${encodeURIComponent(id)}`, name);
const idLine = id => el('small', { className: 'admin-id', textContent: id });
const time = iso => new Date(iso).toLocaleString(getLang() === 'vi' ? 'vi-VN' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' });
const tag = (key, className = '') => el('span', { className: `tag ${className}`, textContent: t(key) });

function kindText({ kind, level }) {
    if (kind === 'pvp') return t('admin.kind.pvp');
    return level ? t('admin.kind.house', { level: t(`bots.${level}`) }) : t('admin.kind.versus');
}

// Asks first, then does it and loads the list again
function actionButton(name, target, method, url, danger = true) {
    const button = el('button', { type: 'button', className: `btn s ${danger ? 'red' : 'blue'}`, textContent: t(`admin.${name}`) });
    button.addEventListener('click', async () => {
        const sure = !danger || await showDialog({
            title: t(`admin.${name}Title`, { name: target }),
            body: t(`admin.${name}Body`),
            confirm: t(`admin.${name}`),
            cancel: t('admin.back'),
            danger: true
        });
        if (!sure) return;
        button.disabled = true;
        const data = await api(method, url);
        showToast(data.success ? t('admin.done') : errorText(data.code));
        load();
    });
    return button;
}

const matchCell = match => [`${match.blue} vs ${match.red}`, el('small', { textContent: kindText(match) }), idLine(match.id)];
const path = (type, id, action = '') => `/${type}/${encodeURIComponent(id)}${action}`;

// Each tab: its columns as [heading, cell content, class], and what can be done with a row
const TABS = {
    live: {
        columns: [
            ['admin.col.match', matchCell],
            ['admin.col.round', match => match.round, 'num'],
            ['admin.col.started', match => time(match.startedAt)]
        ],
        actions: match => [
            match.kind === 'bot' ? link(`/watch.html?matchId=${encodeURIComponent(match.id)}`, t('admin.watch'), 'btn s') : null,
            actionButton('cancel', `${match.blue} vs ${match.red}`, 'POST', path('matches', match.id, '/cancel'))
        ]
    },
    matches: {
        columns: [
            ['admin.col.match', matchCell],
            ['admin.col.result', match => [
                match.winner === 'draw' ? t('admin.draw') : t('admin.won', { name: match[match.winner] }),
                el('small', { textContent: t(`profile.end.${match.endReason}`) })
            ]],
            ['admin.col.round', match => match.rounds, 'num'],
            ['admin.col.ended', match => time(match.endedAt)]
        ],
        actions: match => [link(`/replay.html?id=${encodeURIComponent(match.id)}`, t('admin.replay'), 'btn s')]
    },
    players: {
        columns: [
            ['admin.col.name', player => [profile('user', player), player.bannedAt ? tag('admin.banned', 'red') : null, idLine(player.id)]],
            ['Elo', player => player.elo, 'num'],
            ['admin.col.rated', player => player.rated, 'num'],
            ['admin.col.bots', player => player.bots, 'num'],
            ['admin.col.created', player => time(player.createdAt)]
        ],
        actions: player => [player.bannedAt
            ? actionButton('unban', player.name, 'POST', path('players', player.id, '/unban'), false)
            : actionButton('ban', player.name, 'POST', path('players', player.id, '/ban'))]
    },
    bots: {
        columns: [
            ['admin.col.name', bot => [profile('bot', bot), bot.online ? tag('admin.online', 'green') : null, idLine(bot.id)]],
            ['admin.col.owner', bot => (bot.owner ? profile('user', bot.owner) : '—')],
            ['Elo', bot => bot.elo, 'num'],
            ['admin.col.rated', bot => bot.rated, 'num'],
            ['admin.col.created', bot => time(bot.createdAt)]
        ],
        actions: bot => [actionButton('delete', bot.name, 'DELETE', path('bots', bot.id))]
    }
};

function render() {
    const { columns, actions } = TABS[tab];
    document.querySelectorAll('[data-tab]').forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.tab === tab)));
    $('admin-search').hidden = tab === 'live';
    if (tab !== 'live') {
        $('admin-search').placeholder = t(`admin.search.${tab}`);
        $('admin-search').setAttribute('aria-label', t(`admin.search.${tab}`));
    }
    if (counts) {
        for (const key of ['players', 'bots', 'matches']) $(`count-${key}`).textContent = counts[key].toLocaleString(getLang() === 'vi' ? 'vi-VN' : 'en-GB');
    }
    $('admin-counts').hidden = !counts;
    $('admin-table').hidden = !items.length;
    $('admin-more').hidden = next === null;
    $('admin-head').replaceChildren(...columns.map(([key, , className = '']) => el('th', { className, textContent: t(key) })), el('th'));
    $('admin-rows').replaceChildren(...items.map(item => el('tr', { className: item.bannedAt ? 'is-banned' : '' },
        ...columns.map(([key, cell, className = '']) => {
            const td = el('td', { className }, ...[cell(item)].flat());
            td.dataset.label = t(key); // phones show it beside the value
            return td;
        }),
        el('td', {}, el('div', { className: 'admin-actions' }, ...actions(item)))
    )));
}

async function load(offset = 0) {
    const mine = ++request;
    const query = tab === 'live' ? '' : `?offset=${offset}&q=${encodeURIComponent($('admin-search').value)}`;
    const data = await api('GET', `/${tab}${query}`);
    if (mine !== request || data.code === 'admin_required') return;
    if (!data.success) {
        $('admin-status').textContent = t('admin.err.other');
        return;
    }
    $('admin-login').hidden = true;
    $('admin-panel').hidden = $('admin-logout').hidden = false;
    items = offset ? [...items, ...data.items] : data.items;
    next = data.next;
    counts = data.counts || counts;
    $('admin-status').textContent = items.length ? '' : t('admin.empty');
    render();
}

function showLogin() {
    request++;
    $('admin-panel').hidden = $('admin-logout').hidden = $('admin-counts').hidden = true;
    if (!$('admin-login').hidden) return;
    $('admin-login').hidden = false;
    $('admin-name').focus();
}

$('admin-login').addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = event.target.querySelector('button');
    button.disabled = true;
    const data = await api('POST', '/login', { name: $('admin-name').value, password: $('admin-password').value });
    button.disabled = false;
    $('admin-password').value = '';
    $('admin-login-error').textContent = data.success ? '' : errorText(data.code);
    if (data.success) start();
});

$('admin-logout').addEventListener('click', async () => {
    await api('POST', '/logout');
    showLogin();
});

document.querySelectorAll('[data-tab]').forEach(btn => btn.addEventListener('click', () => {
    tab = btn.dataset.tab;
    window.history.replaceState(null, '', `#${tab}`);
    $('admin-search').value = '';
    items = [];
    next = null;
    $('admin-status').textContent = '';
    render();
    load();
}));

let typing = null;
$('admin-search').addEventListener('input', () => {
    clearTimeout(typing);
    typing = setTimeout(() => load(), 250);
});
$('admin-more').addEventListener('click', () => load(next));

// The counts come with the live list, so it is asked for first
async function start() {
    const data = await api('GET', '/live');
    if (data.success) counts = data.counts;
    if (data.code !== 'admin_required') load();
}

setInterval(() => {
    if (tab === 'live' && !document.hidden && !$('admin-panel').hidden) load();
}, LIVE_MS);

initI18n();
window.addEventListener('sc:lang', render);
start();
