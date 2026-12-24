import { t, initI18n } from './i18n.js';
import { getAccount, initAccount, onAccount } from './account.js';

const $ = id => document.getElementById(id);
let boards = null; // { players, bots }
let board = window.location.hash === '#bots' ? 'bots' : 'players';

function cell(content, className = '') {
    const td = document.createElement('td');
    td.className = className;
    td.append(content);
    return td;
}

function link(type, { id, name }) {
    return Object.assign(document.createElement('a'), {
        href: `/profile.html?${type}=${encodeURIComponent(id)}`,
        textContent: name
    });
}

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
    $('rank-rows').replaceChildren(...rows.map((row, i) => {
        const tr = document.createElement('tr');
        tr.classList.toggle('is-me', row.id === me || row.owner?.id === me);
        const name = cell(link(board === 'bots' ? 'bot' : 'user', row));
        if (row.owner) {
            const owner = document.createElement('small');
            owner.append(link('user', row.owner));
            name.append(owner);
        }
        tr.append(cell(i + 1, 'num'), name, cell(row.elo, 'num'), cell(row.rated, 'num'));
        return tr;
    }));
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
