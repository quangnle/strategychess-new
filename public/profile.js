// Public page of a player (?user=id) or a bot (?bot=id). With neither: my own.
import { t, getLang, initI18n } from './i18n.js';
import { getAccount, initAccount, onAccount } from './account.js';
import { ownedBotCard, syncBotManage } from './profile-bots.js';
import { escapeHtml, faceUrl, medal, unitImage } from './ui.js';

const $ = id => document.getElementById(id);
const params = new URLSearchParams(window.location.search);

let type = params.has('bot') ? 'bot' : 'user';
let id = params.get(type);
let profile = null;
let matches = [];
let next = null;

const profileUrl = playerId => `/profile.html?${playerId.startsWith('bot_') ? 'bot' : 'user'}=${encodeURIComponent(playerId)}`;
function formatDate(iso, options) {
    return new Date(iso).toLocaleString(getLang() === 'vi' ? 'vi-VN' : 'en-US', options);
}

function setStatus(key) {
    $('profile-message').hidden = !key;
    if (!key) return;
    $('profile-login').hidden = true;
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
    const { wins, losses, draws } = row;
    const played = wins + losses + draws;
    const title = row.level ? t('profile.vsHouse', { level: levelText(row.level) }) : t(row.kind === 'bot' ? 'profile.vsBots' : 'profile.vsPlayers');
    return `<section class="sheet record"><h2>${escapeHtml(title)}</h2>
        <p><b>${Math.round(100 * wins / played)}%</b> ${escapeHtml(t('profile.rateWord'))}</p>
        <div class="record-bar" aria-hidden="true"><i style="flex:${wins}"></i><i style="flex:${draws}"></i><i style="flex:${losses}"></i></div>
        <small>${escapeHtml(scoreText(row))}</small></section>`;
}

function isMine() {
    const user = getAccount()?.user;
    if (!user || user.guest || !profile) return false;
    return type === 'user' ? user.id === profile.user.id : profile.owner?.id === user.id;
}

function botCard(bot) {
    const score = `<span>${escapeHtml(bot.record.length ? scoreText(sumRecord(bot.record)) : t('profile.empty'))}</span>
        ${bot.rated ? `<em>${bot.elo} Elo</em>` : ''}`;
    if (isMine()) return ownedBotCard(bot, score);
    return `<a class="bot-card" href="${profileUrl(bot.id)}">${medal(bot.roster.hero)}<span><strong>${escapeHtml(bot.name)}</strong>
        ${score}</span></a>`;
}

function matchRow(match) {
    const { opponent } = match;
    const opponentName = opponent.hasProfile
        ? `<a href="${profileUrl(opponent.id)}">${escapeHtml(opponent.name)}</a>`
        : escapeHtml(opponent.name);
    const note = match.level ? levelText(match.level) : opponent.id.startsWith('guest_') ? t('profile.guest') : null;
    const change = match.eloChange;
    const elo = change === null ? '<span class="match-elo">' + escapeHtml(t('profile.noElo'))
        : `<span class="match-elo is-${change < 0 ? 'down' : 'up'}">${change < 0 ? '−' : '+'}${Math.abs(change)} Elo`;
    const how = [t(`profile.end.${match.endReason}`), ...(match.endReason === 'draw' ? [] : [t('profile.rounds', { n: match.rounds })])];
    return `<li class="match">
        <span class="tag ${{ win: 'green', loss: 'red' }[match.result] || ''}">${escapeHtml(t(`profile.${match.result}`))}</span>
        <span class="match-sides">${medal(match.hero, match.team)}<small>VS</small>${medal(opponent.hero, match.team === 'blue' ? 'red' : 'blue')}</span>
        <b class="match-name">${opponentName}${note ? ` <small>(${escapeHtml(note)})</small>` : ''}</b>
        ${elo}</span>
        <span class="match-info"><span>${escapeHtml(how.join(' · '))}</span><span>${escapeHtml(formatDate(match.endedAt, { dateStyle: 'short', timeStyle: 'short' }))}</span></span>
        ${match.replay === false
            ? `<span class="btn s match-no-replay" aria-hidden="true">${escapeHtml(t('replay.watch'))}</span>`
            : `<a class="btn s" href="/replay.html?id=${encodeURIComponent(match.id)}">${escapeHtml(t('replay.watch'))}</a>`}</li>`;
}

function renderMeta() {
    const { elo, rated } = profile[type];
    $('profile-elo').innerHTML = rated ? `<b>${elo}</b> ${escapeHtml(t('profile.eloNote', { n: rated }))}` : escapeHtml(t('profile.unrated'));
    if (type === 'user') {
        $('profile-meta').textContent = t('profile.joined', { date: formatDate(profile.user.createdAt, { dateStyle: 'medium' }) });
        return;
    }
    if (!profile.owner) {
        $('profile-meta').textContent = t('profile.botNoOwner');
        return;
    }
    const [before, after] = t('profile.botOf').split('{name}');
    $('profile-meta').innerHTML = `${escapeHtml(before)}<a href="${profileUrl(profile.owner.id)}">${escapeHtml(profile.owner.name)}</a>${escapeHtml(after)}`;
}

function render() {
    if (!profile) return;
    const { name } = profile[type];
    document.title = `${name} — Strategy Chess`;
    $('profile-name').textContent = name;
    const hero = type === 'bot' && profile.bot.roster?.hero;
    $('profile-image').src = hero ? unitImage(hero) : faceUrl(name);
    $('profile-image').className = hero ? 'profile-hero' : 'face';
    renderMeta();
    $('profile-record').innerHTML = profile.record.map(recordCard).join('');
    const mine = isMine();
    $('profile-bots').hidden = type === 'bot' ? !mine : !(mine || profile.bots?.length);
    $('profile-bots').querySelector('h2').textContent = t(type === 'bot' ? 'profile.manage' : 'profile.bots');
    $('bot-cards').innerHTML = (profile.bots || []).map(botCard).join('');
    syncBotManage({ type, profile, mine, reload: load });
    $('match-list').innerHTML = matches.map(matchRow).join('')
        || `<li class="empty">${escapeHtml(t(type === 'user' ? 'profile.emptyUser' : 'profile.empty'))}</li>`;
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
onAccount(({ user }) => {
    if (profile) render();
    if (id) return;
    if (user.guest) {
        setStatus('profile.loginFirst');
        $('profile-login').hidden = false;
        return;
    }
    id = user.id;
    load();
});
if (id) load();
initAccount();
