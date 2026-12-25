import { t, getLang, initI18n } from './i18n.js';
import { showDialog, showToast } from './battle-ui.js';

const LIVE_MS = 5000;
const $ = id => document.getElementById(id);
const TABS = ['matches', 'players', 'bots'];
const FILTERS = ['all', 'live', 'finished', 'draw', 'abandoned'];

const hashTab = window.location.hash.slice(1);
let tab = TABS.includes(hashTab) ? hashTab : 'matches';
let filter = hashTab === 'live' ? 'live' : 'all';
let items = [];
let selected = new Set();
let offset = 0;
let next = null;
let total = 0;
let pageSize = 30;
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
const time = iso => iso ? new Date(iso).toLocaleString(getLang() === 'vi' ? 'vi-VN' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' }) : '—';
const tag = (key, className = '') => el('span', { className: `tag ${className}`, textContent: t(key) });

function kindText({ kind, level }) {
    if (kind === 'pvp') return t('admin.kind.pvp');
    if (kind === 'ai') return t('admin.kind.ai');
    return level ? t('admin.kind.house', { level: t(`bots.${level}`) }) : t('admin.kind.versus');
}

function resultText(match) {
    if (match.status === 'live') return [t('admin.filter.live'), el('small', { textContent: t('admin.col.round') + ' ' + (match.rounds ?? '—') })];
    if (match.status === 'abandoned') return [t('admin.filter.abandoned')];
    if (match.winner === 'draw') return [t('admin.draw'), match.endReason ? el('small', { textContent: t(`profile.end.${match.endReason}`) }) : null];
    return [
        t('admin.won', { name: match[match.winner] }),
        match.endReason ? el('small', { textContent: t(`profile.end.${match.endReason}`) }) : null
    ];
}

// Asks first, then does it and loads the list again
function actionButton(name, target, method, url, danger = true, body) {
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
        const data = await api(method, url, body);
        showToast(data.success ? t('admin.done') : errorText(data.code));
        selected.clear();
        load(offset);
    });
    return button;
}

const matchCell = match => [`${match.blue} vs ${match.red}`, el('small', { textContent: kindText(match) }), idLine(match.id)];
const path = (type, id, action = '') => `/${type}/${encodeURIComponent(id)}${action}`;

function matchActions(match) {
    const buttons = [];
    if (match.status === 'live' && match.kind === 'bot') {
        buttons.push(link(`/watch.html?matchId=${encodeURIComponent(match.id)}`, t('admin.watch'), 'btn s'));
    } else if (match.status !== 'live') {
        buttons.push(link(`/replay.html?id=${encodeURIComponent(match.id)}`, t('admin.replay'), 'btn s'));
    }
    if (match.status === 'live') {
        buttons.push(actionButton('cancel', `${match.blue} vs ${match.red}`, 'POST', path('matches', match.id, '/cancel')));
    }
    buttons.push(actionButton('deleteMatch', `${match.blue} vs ${match.red}`, 'DELETE', path('matches', match.id)));
    return buttons;
}

// Each tab: its columns as [heading, cell content, class], and what can be done with a row
const VIEWS = {
    matches: {
        columns: [
            ['admin.col.pick', match => {
                const box = el('input', { type: 'checkbox', checked: selected.has(match.id) });
                box.addEventListener('change', () => {
                    if (box.checked) selected.add(match.id);
                    else selected.delete(match.id);
                    renderBulk();
                });
                return box;
            }, 'pick'],
            ['admin.col.match', matchCell],
            ['admin.col.result', resultText],
            ['admin.col.round', match => match.rounds ?? '—', 'num'],
            ['admin.col.started', match => time(match.startedAt)],
            ['admin.col.ended', match => time(match.endedAt)]
        ],
        actions: matchActions
    },
    players: {
        columns: [
            ['admin.col.name', player => [profile('user', player), player.bannedAt ? tag('admin.banned', 'red') : null, idLine(player.id)]],
            ['Elo', player => player.elo, 'num'],
            ['admin.col.rated', player => player.rated, 'num'],
            ['admin.col.bots', player => player.bots, 'num'],
            ['admin.col.created', player => time(player.createdAt)]
        ],
        actions: player => [
            player.bannedAt
                ? actionButton('unban', player.name, 'POST', path('players', player.id, '/unban'), false)
                : actionButton('ban', player.name, 'POST', path('players', player.id, '/ban')),
            actionButton('deleteAccount', player.name, 'DELETE', path('players', player.id))
        ]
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

function renderBulk() {
    const boxes = [...$('admin-rows').querySelectorAll('input[type="checkbox"]')];
    $('admin-select-all').checked = boxes.length > 0 && boxes.every(box => box.checked);
    $('admin-select-all').indeterminate = boxes.some(box => box.checked) && ! $('admin-select-all').checked;
    $('admin-bulk-delete').disabled = selected.size === 0;
    $('admin-bulk-delete').textContent = selected.size
        ? t('admin.bulkDeleteN', { n: selected.size })
        : t('admin.bulkDelete');
}

function render() {
    const { columns, actions } = VIEWS[tab];
    document.querySelectorAll('[data-tab]').forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.tab === tab)));
    document.querySelectorAll('[data-filter]').forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.filter === filter)));
    $('admin-search').placeholder = t(`admin.search.${tab}`);
    $('admin-search').setAttribute('aria-label', t(`admin.search.${tab}`));
    $('admin-filters').hidden = tab !== 'matches';
    if (counts) {
        for (const key of ['players', 'bots', 'matches']) $(`count-${key}`).textContent = counts[key].toLocaleString(getLang() === 'vi' ? 'vi-VN' : 'en-GB');
    }
    $('admin-counts').hidden = !counts;
    $('admin-table').hidden = !items.length;
    $('admin-table').classList.toggle('matches', tab === 'matches');
    const pages = Math.max(1, Math.ceil(total / pageSize) || 1);
    const page = Math.floor(offset / pageSize) + 1;
    $('admin-pager').hidden = total <= pageSize;
    $('admin-prev').disabled = offset <= 0;
    $('admin-next').disabled = next === null;
    $('admin-page').textContent = t('admin.page', { page, pages, total });
    $('admin-head').replaceChildren(...columns.map(([key, , className = '']) => el('th', { className, textContent: t(key) })), el('th'));
    $('admin-rows').replaceChildren(...items.map(item => el('tr', { className: item.bannedAt ? 'is-banned' : '' },
        ...columns.map(([key, cell, className = '']) => {
            const td = el('td', { className }, ...[cell(item)].flat());
            td.dataset.label = t(key); // phones show it beside the value
            return td;
        }),
        el('td', {}, el('div', { className: 'admin-actions' }, ...actions(item)))
    )));
    if (tab === 'matches') renderBulk();
}

async function load(at = 0) {
    const mine = ++request;
    offset = Math.max(0, at);
    const query = new URLSearchParams({ offset: String(offset), q: $('admin-search').value });
    if (tab === 'matches') query.set('filter', filter);
    const data = await api('GET', `/${tab}?${query}`);
    if (mine !== request || data.code === 'admin_required') return;
    if (!data.success) {
        $('admin-status').textContent = t('admin.err.other');
        return;
    }
    $('admin-login').hidden = true;
    $('admin-panel').hidden = $('admin-logout').hidden = false;
    items = data.items;
    next = data.next;
    total = data.total ?? data.items.length;
    pageSize = data.pageSize || 30;
    counts = data.counts || counts;
    if (!items.length && offset > 0) return load(Math.max(0, offset - pageSize));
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
    selected.clear();
    next = null;
    offset = 0;
    total = 0;
    $('admin-status').textContent = '';
    render();
    load();
}));

document.querySelectorAll('[data-filter]').forEach(btn => btn.addEventListener('click', () => {
    filter = FILTERS.includes(btn.dataset.filter) ? btn.dataset.filter : 'all';
    selected.clear();
    load();
}));

$('admin-select-all').addEventListener('change', () => {
    items.forEach(item => {
        if ($('admin-select-all').checked) selected.add(item.id);
        else selected.delete(item.id);
    });
    render();
});

$('admin-bulk-delete').addEventListener('click', async () => {
    if (!selected.size) return;
    const sure = await showDialog({
        title: t('admin.bulkDeleteTitle', { n: selected.size }),
        body: t('admin.bulkDeleteBody'),
        confirm: t('admin.deleteMatch'),
        cancel: t('admin.back'),
        danger: true
    });
    if (!sure) return;
    $('admin-bulk-delete').disabled = true;
    const data = await api('POST', '/matches/delete', { ids: [...selected] });
    showToast(data.success ? t('admin.done') : errorText(data.code));
    selected.clear();
    load(offset);
});

let typing = null;
$('admin-search').addEventListener('input', () => {
    clearTimeout(typing);
    typing = setTimeout(() => load(), 250);
});
$('admin-prev').addEventListener('click', () => load(Math.max(0, offset - pageSize)));
$('admin-next').addEventListener('click', () => { if (next !== null) load(next); });

async function start() {
    const data = await api('GET', '/live');
    if (data.success) counts = data.counts;
    if (data.code !== 'admin_required') load();
}

setInterval(() => {
    if (tab === 'matches' && (filter === 'all' || filter === 'live') && !document.hidden && !$('admin-panel').hidden) load(offset);
}, LIVE_MS);

initI18n();
window.addEventListener('sc:lang', render);
start();
