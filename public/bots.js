import { t, initI18n } from './i18n.js';

const TOKEN_KEY = 'sc_bot_token';
const NAME_KEY = 'sc_bot_name';

function $(id) {
    return document.getElementById(id);
}

function setStatus(text, isError = false) {
    const el = $('bot-status');
    el.textContent = text || '';
    el.className = `text-sm ${isError ? 'text-red-400' : 'text-gray-400'}`;
}

async function createBot() {
    const name = $('bot-name').value.trim();
    setStatus(t('bots.creating'));
    const res = await fetch('/api/bots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
        setStatus(data.error || t('bots.createError'), true);
        return;
    }

    localStorage.setItem(TOKEN_KEY, data.token);
    localStorage.setItem(NAME_KEY, data.bot.name);
    $('token-input').value = data.token;
    $('bot-token').textContent = data.token;
    $('token-box').classList.remove('hidden');
    setStatus(t('bots.created', { name: data.bot.name }));
}

async function startMatch() {
    const token = $('token-input').value.trim() || localStorage.getItem(TOKEN_KEY) || '';
    if (!token) {
        setStatus(t('bots.needToken'), true);
        return;
    }

    setStatus(t('bots.starting'));
    const res = await fetch('/api/bots/matches', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
            level: $('house-level').value,
            botTeam: $('bot-team').value
        })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
        setStatus(data.error || t('bots.startError'), true);
        return;
    }

    localStorage.setItem(TOKEN_KEY, token);
    $('match-id').textContent = data.matchId;
    $('watch-link').href = data.watchUrl;
    $('run-cmd').textContent = `BOT_TOKEN=${token} MATCH_ID=${data.matchId} node examples/random-bot.js`;
    $('match-result').classList.remove('hidden');
    setStatus(t('bots.started'));
}

document.addEventListener('DOMContentLoaded', () => {
    initI18n();
    const savedName = localStorage.getItem(NAME_KEY);
    const savedToken = localStorage.getItem(TOKEN_KEY);
    if (savedName) $('bot-name').value = savedName;
    if (savedToken) $('token-input').value = savedToken;

    $('create-bot-btn').addEventListener('click', () => {
        createBot().catch(err => setStatus(err.message, true));
    });
    $('start-match-btn').addEventListener('click', () => {
        startMatch().catch(err => setStatus(err.message, true));
    });
});
