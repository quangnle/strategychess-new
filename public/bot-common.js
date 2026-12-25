// Shared by the bots page and the room page.
import { t } from './i18n.js';
import { showDialog, showToast } from './battle-ui.js';
import { onlineCommands } from './bots-guide.js';
import { escapeHtml, medal, unitImage } from './ui.js';

// Tokens are shown by the server once, so each browser keeps the ones it has seen
const TOKENS_KEY = 'sc_bot_tokens'; // { botId: token }
export const SELECTED_KEY = 'sc_bot_selected';
export const UNITS = ['Ranger', 'Tanker', 'Assassin'];

let os = /Win/i.test(navigator.platform || navigator.userAgent) ? 'win' : 'unix';

export const $ = id => document.getElementById(id);

export function setStatus(id, text = '', isError = false) {
    $(id).textContent = text;
    $(id).classList.toggle('is-error', isError);
}

export async function copyText(text) {
    try {
        await navigator.clipboard.writeText(text);
        showToast(t('bots.copied'));
    } catch {
        showToast(t('bots.copyFail'));
    }
}

export async function api(method, path, body) {
    const res = await fetch(path, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : {},
        body: body ? JSON.stringify(body) : undefined
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok && data.success, status: res.status, data };
}

export function savedTokens() {
    try {
        return JSON.parse(localStorage.getItem(TOKENS_KEY)) || {};
    } catch {
        return {};
    }
}

export function saveToken(botId, token) {
    const tokens = savedTokens();
    if (token) tokens[botId] = token;
    else delete tokens[botId];
    localStorage.setItem(TOKENS_KEY, JSON.stringify(tokens));
}

export function countUnits(units) {
    return Object.fromEntries(UNITS.map(unit => [unit, units.filter(name => name === unit).length]));
}

// The five units as small pictures
export function unitRow(units, team = 'blue') {
    return `<span class="unit-row" role="img" aria-label="${escapeHtml(units.join(', '))}">${units.map(unit => `<img src="${unitImage(unit, team)}" alt="">`).join('')}</span>`;
}

// Radio buttons for choosing one of the user's bots
export function botChoices(bots, selectedId, name) {
    return bots.map(bot => {
        const label = document.createElement('label');
        label.innerHTML = `<input type="radio"><span class="bot-chip">${medal(bot.roster.hero)}<span class="bot-chip-text"><strong>${escapeHtml(bot.name)}</strong>${unitRow(bot.roster.units)}</span><span class="tag" data-online="${escapeHtml(bot.id)}"></span></span>`;
        const input = label.querySelector('input');
        input.name = name;
        input.value = bot.id;
        input.checked = bot.id === selectedId;
        return label;
    });
}

// Fill in which of the listed bots are running
export function showOnline(root, bots) {
    for (const bot of bots) {
        const tag = root.querySelector(`[data-online="${CSS.escape(bot.id)}"]`);
        if (!tag) continue;
        tag.classList.toggle('green', !!bot.online);
        tag.textContent = t(bot.online ? 'bots.tagOn' : 'bots.tagOff');
    }
}

// Asks first: the old token stops working. Returns whether there is a new one.
export async function replaceToken(bot) {
    const yes = await showDialog({
        title: t('bots.newTokenTitle', { name: bot.name }), body: t('bots.newTokenBody'),
        confirm: t('bots.newToken'), cancel: t('dialog.cancel')
    });
    if (!yes) return false;
    const { ok, data } = await api('POST', `/api/bots/${bot.id}/token`, {});
    if (!ok) throw new Error(data.error);
    saveToken(bot.id, data.token);
    showToast(t('bots.newTokenDone'));
    return true;
}

// The command that brings a bot online, with its OS tabs. `getBot` names the bot now.
export function runCommand(root, getBot, onChange, onError) {
    root.innerHTML = `
        <div class="seg" role="group" aria-label="Terminal">
            <button type="button" data-os="unix">macOS / Linux</button>
            <button type="button" data-os="win">Windows</button>
        </div>
        <pre class="run-cmd"><code></code></pre>
        <button type="button" class="btn wide"></button>`;
    const command = root.querySelector('code');
    const button = root.querySelector('.btn');
    const token = () => savedTokens()[getBot()?.id];

    function render() {
        root.querySelectorAll('[data-os]').forEach(tab => tab.setAttribute('aria-pressed', String(tab.dataset.os === os)));
        command.textContent = onlineCommands(window.location.origin, token())[os];
        button.textContent = t(token() ? 'bots.copyCmd' : 'bots.newToken');
        button.disabled = !getBot();
    }
    root.addEventListener('click', (e) => {
        const tab = e.target.closest('[data-os]');
        if (!tab) return;
        os = tab.dataset.os;
        render();
    });
    button.addEventListener('click', async () => {
        button.disabled = true;
        try {
            if (token()) await copyText(command.textContent);
            else if (await replaceToken(getBot())) onChange();
        } catch {
            onError();
        } finally {
            render();
        }
    });
    return render;
}

// Disable the button while its request runs, so a double click does not create two
export function onRun(target, event, button, statusId, errorKey, action) {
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
