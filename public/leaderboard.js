import { t, initI18n } from './i18n.js';
import { getAccount, initAccount, onAccount } from './account.js';
import { escapeHtml, face, medal, unitImage } from './ui.js';

const $ = id => document.getElementById(id);
let boards = null; // { players, bots }
let board = window.location.hash === '#bots' ? 'bots' : 'players';

const profileUrl = (type, id) => `/profile.html?${type}=${encodeURIComponent(id)}`;
const link = (type, { id, name }) => `<a href="${profileUrl(type, id)}">${escapeHtml(name)}</a>`;

function render() {
    document.querySelectorAll('[data-board]').forEach(btn =>
        btn.setAttribute('aria-pressed', String(btn.dataset.board === board)));
    $('rank-note').textContent = t(`rank.note.${board}`);
    if (!boards) return;

    const rows = boards[board];
    $('rank-table').hidden = !rows.length;
    $('rank-status').hidden = !!rows.length;
    $('rank-status').dataset.i18n = 'rank.empty';
    $('rank-status').textContent = t('rank.empty');
    const me = getAccount()?.user?.id;
    const type = board === 'bots' ? 'bot' : 'user';
    const colors = ['red', 'blue', 'red'];
    $('podium').innerHTML = rows.slice(0, 3).map((row, i) => `<li class="place-${i + 1}">
        ${row.hero ? `<img src="${unitImage(row.hero, colors[i])}" alt="${row.hero}">` : ''}
        <div><b>${i + 1}</b><a href="${profileUrl(type, row.id)}">${escapeHtml(row.name)}</a><span>${row.elo} Elo</span></div></li>`).join('');
    $('rank-rows').innerHTML = rows.map((row, i) => {
        const mine = row.id === me || row.owner?.id === me;
        return `<tr${mine ? ' class="is-me"' : ''}>
            <td class="rank-no">${i + 1}</td>
            <td><div class="rank-name">${row.hero ? medal(row.hero, i % 2 ? 'blue' : 'red') : face(row.name)}<div>${link(type, row)}${mine ? ` <span class="tag">${t('rank.me')}</span>` : ''}${row.owner ? `<small>${link('user', row.owner)}</small>` : ''}</div></div></td>
            <td class="num rank-elo">${row.elo}</td>
            <td class="num">${row.rated}</td></tr>`;
    }).join('');
}

document.querySelectorAll('[data-board]').forEach(btn => btn.addEventListener('click', () => {
    board = btn.dataset.board;
    window.history.replaceState(null, '', `#${board}`);
    render();
}));

initI18n();
window.addEventListener('sc:lang', render);
onAccount(render);
initAccount();
render();
try {
    const res = await fetch('/api/leaderboard');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    boards = await res.json();
    render();
} catch {
    $('rank-status').dataset.i18n = 'rank.error';
    $('rank-status').textContent = t('rank.error');
}
