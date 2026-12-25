// Public page of a player (?user=id) or a bot (?bot=id). With neither: my own.
import { t, getLang, initI18n } from './i18n.js';
import { initAccount, onAccount } from './account.js';

const $ = id => document.getElementById(id);
const params = new URLSearchParams(window.location.search);

let type = params.has('bot') ? 'bot' : 'user';
let id = params.get(type);
let profile = null;
let matches = [];
let next = null;

function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter(child => child != null));
    return node;
}

const profileUrl = playerId => `/profile.html?${playerId.startsWith('bot_') ? 'bot' : 'user'}=${encodeURIComponent(playerId)}`;
const heroImage = (hero, team) => el('img', { src: `/imgs/heroes/${hero.toLowerCase()}_${team}.png`, alt: hero, title: hero });

function formatDate(iso, options) {
    return new Date(iso).toLocaleString(getLang() === 'vi' ? 'vi-VN' : 'en-US', options);
}

function setStatus(key) {
    $('profile-status').hidden = !key;
    if (!key) return;
    $('profile-status').dataset.i18n = key; // follows the language switch
    $('profile-status').textContent = t(key);
}

async function api(path) {
    const res = await fetch(`/api/profiles/${type}s/${encodeURIComponent(id)}${path}`);
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
    return res.json();
}

function sumRecord(record) {
    const total = { wins: 0, losses: 0, draws: 0 };
    for (const row of record) for (const key of Object.keys(total)) total[key] += row[key];
    return total;
}

const scoreText = ({ wins, losses, draws }) => t('profile.score', { w: wins, l: losses, d: draws });
const levelText = level => t(`bots.${level}`);

function recordCard(row) {
    const played = row.wins + row.losses + row.draws;
    const title = row.level ? t('profile.vsHouse', { level: levelText(row.level) }) : t(row.kind === 'bot' ? 'profile.vsBots' : 'profile.vsPlayers');
    return el('div', { className: 'record' },
        el('strong', { textContent: title }),
        el('span', { textContent: scoreText(row) }),
        el('span', { textContent: t('profile.rate', { n: Math.round(100 * row.wins / played) }) }));
}

function botCard(bot) {
    return el('a', { className: 'bot-card', href: profileUrl(bot.id) },
        heroImage(bot.roster.hero, 'blue'),
        el('div', {},
            el('strong', { textContent: bot.name }),
            el('span', { textContent: bot.record.length ? scoreText(sumRecord(bot.record)) : t('profile.empty') }),
            bot.rated ? el('span', { textContent: `${bot.elo} Elo` }) : null));
}

function matchRow(match) {
    const { opponent } = match;
    const opponentName = opponent.hasProfile
        ? el('a', { href: profileUrl(opponent.id), textContent: opponent.name })
        : el('b', { textContent: opponent.name });
    const note = match.level ? levelText(match.level) : opponent.id.startsWith('guest_') ? t('profile.guest') : null;
    const info = [
        t(`profile.end.${match.endReason}`),
        ...(match.endReason === 'draw' ? [] : [t('profile.rounds', { n: match.rounds })]),
        formatDate(match.endedAt, { dateStyle: 'short', timeStyle: 'short' })
    ];
    if (match.eloChange !== null) info.unshift(`${match.eloChange < 0 ? '−' : '+'}${Math.abs(match.eloChange)} Elo`);
    return el('li', { className: 'match' },
        el('span', { className: `match-result is-${match.result}`, textContent: t(`profile.${match.result}`) }),
        el('div', { className: 'match-sides' },
            heroImage(match.hero, match.team),
            el('small', { textContent: 'vs' }),
            heroImage(opponent.hero, match.team === 'blue' ? 'red' : 'blue'),
            opponentName,
            note && el('small', { textContent: `(${note})` })),
        el('a', { className: 'match-watch', href: `/replay.html?id=${encodeURIComponent(match.id)}`, textContent: t('replay.watch') }),
        el('div', { className: 'match-info', textContent: info.join(' · ') }));
}

function renderMeta() {
    const { elo, rated } = profile[type];
    $('profile-elo').textContent = rated ? t('profile.elo', { elo, n: rated }) : t('profile.unrated');
    if (type === 'user') {
        $('profile-meta').textContent = t('profile.joined', { date: formatDate(profile.user.createdAt, { dateStyle: 'medium' }) });
        return;
    }
    if (!profile.owner) {
        $('profile-meta').textContent = t('profile.botNoOwner');
        return;
    }
    const [before, after] = t('profile.botOf').split('{name}');
    $('profile-meta').replaceChildren(before,
        el('a', { href: profileUrl(profile.owner.id), textContent: profile.owner.name }), after);
}

function render() {
    if (!profile) return;
    const { name } = profile[type];
    document.title = `${name} — Strategy Chess`;
    $('profile-name').textContent = name;
    renderMeta();
    $('profile-record').replaceChildren(...profile.record.map(recordCard));
    $('profile-bots').hidden = !profile.bots?.length;
    $('bot-cards').replaceChildren(...(profile.bots || []).map(botCard));
    $('match-list').replaceChildren(...(matches.length
        ? matches.map(matchRow)
        : [el('li', { className: 'match-empty', textContent: t(type === 'user' ? 'profile.emptyUser' : 'profile.empty') })]));
    $('more-btn').hidden = !next;
    $('profile').hidden = false;
}

async function load() {
    try {
        const [info, page] = await Promise.all([api(''), api('/matches')]);
        profile = info;
        ({ matches, next } = page);
        setStatus(null);
        render();
    } catch (error) {
        setStatus(error.status === 404 ? 'profile.notFound' : 'replay.loadError');
    }
}

$('more-btn').addEventListener('click', async () => {
    $('more-btn').disabled = true;
    try {
        const page = await api(`/matches?before=${next}`);
        matches.push(...page.matches);
        next = page.next;
        setStatus(null);
        render();
    } catch {
        setStatus('replay.loadError');
    }
    $('more-btn').disabled = false;
});

initI18n();
window.addEventListener('sc:lang', render);
if (id) load();
else onAccount(({ user }) => {
    if (user.guest) {
        setStatus('profile.loginFirst');
        $('profile-login').hidden = false;
        return;
    }
    id = user.id;
    load();
});
initAccount();
