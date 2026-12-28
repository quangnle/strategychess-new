// Owner-only bot management on a player profile or a bot profile.
import { t } from './i18n.js';
import { showDialog } from './battle-ui.js';
import {
    UNITS, api, copyText, countUnits, onRun, replaceToken, savedTokens, saveToken, setStatus
} from './bot-common.js';
import { escapeHtml, medal } from './ui.js';

const $ = id => document.getElementById(id);
const OLD_TOKEN_KEY = 'sc_bot_token';
const HEROES = ['Trezdin', 'Trarex', 'Taki', 'Ara', 'Nizza', 'Wizzi'];
const DEFAULT_ROSTER = { hero: 'Trezdin', units: ['Ranger', 'Ranger', 'Tanker', 'Tanker', 'Assassin'] };
const ERRORS = {
    bad_name: 'bots.badName', bad_roster: 'bots.badRoster', too_many_bots: 'bots.tooMany',
    bad_token: 'bots.badToken', bot_owned: 'bots.owned', name_required: 'bots.nameNote', login_required: 'bots.loginNote'
};
const MAX_BOTS = 3;

let form = null; // { botId, hero, units }
let current = null; // { type, profile, mine, reload }
let bound = false;

const ownedBots = () => current?.type === 'user' ? (current.profile.bots || []) : current?.profile.bot ? [current.profile.bot] : [];
const managedBot = () => current?.type === 'bot' ? current.profile.bot : null;

function showBotError(data) {
    setStatus('bot-status', t(ERRORS[data.code] || 'bots.failed'), true);
}

function fillToken(botId) {
    const token = savedTokens()[botId] || '';
    $('bot-token-value').value = token;
    $('bot-token-value').placeholder = token ? '' : 'scb_...';
    $('copy-token-btn').disabled = !token;
    $('bot-token-missing').classList.toggle('hidden', !!token);
}

function renderForm() {
    const isNew = !form.botId;
    $('save-bot-btn').textContent = t(isNew ? 'bots.create' : 'bots.save');
    document.querySelectorAll('input[name="hero"]').forEach(input => { input.checked = input.value === form.hero; });
    const total = Object.values(form.units).reduce((sum, n) => sum + n, 0);
    $('unit-count').textContent = `(${total}/5)`;
    document.querySelectorAll('.unit-step').forEach(row => {
        const { unit } = row.dataset;
        row.querySelector('b').textContent = form.units[unit];
        const [less, more] = row.querySelectorAll('button');
        less.disabled = form.units[unit] === 0;
        more.disabled = total >= 5;
        less.setAttribute('aria-label', t('bots.less', { unit }));
        more.setAttribute('aria-label', t('bots.more', { unit }));
    });
}

function openForm(bot = null) {
    const roster = bot?.roster || DEFAULT_ROSTER;
    form = { botId: bot?.id || null, hero: roster.hero, units: countUnits(roster.units) };
    $('bot-name').value = bot?.name || '';
    setStatus('bot-status');
    renderManage();
    $('bot-name').focus();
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
    form = null;
    if (!botId) {
        window.location.href = `/profile.html?bot=${encodeURIComponent(data.bot.id)}`;
        return;
    }
    await current.reload();
    setStatus('bot-status', t('bots.saved'));
}

async function deleteBot(bot) {
    const yes = await showDialog({
        title: t('bots.deleteTitle', { name: bot.name }), body: t('bots.deleteBody'),
        confirm: t('bots.delete'), cancel: t('dialog.cancel'), danger: true
    });
    if (!yes) return;
    const { ok, data } = await api('DELETE', `/api/bots/${bot.id}`);
    if (!ok) return showBotError(data);
    saveToken(bot.id, null);
    if (current.type === 'bot') {
        window.location.href = current.profile.owner ? `/profile.html?user=${encodeURIComponent(current.profile.owner.id)}` : '/profile.html';
        return;
    }
    await current.reload();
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
    window.location.href = `/profile.html?bot=${encodeURIComponent(data.bot.id)}`;
}

function bind() {
    if (bound) return;
    bound = true;
    $('hero-picker').innerHTML = HEROES.map(hero =>
        `<label><input type="radio" name="hero" value="${hero}"><span>${medal(hero)}<small>${hero}</small></span></label>`).join('');
    $('unit-picker').innerHTML = UNITS.map(unit =>
        `<div class="unit-step" data-unit="${unit}">${medal(unit)}<span>${unit}</span><button type="button" class="btn wood s" data-step="-1">−</button><b></b><button type="button" class="btn s" data-step="1">+</button></div>`).join('');
    $('token-input').value = localStorage.getItem(OLD_TOKEN_KEY) || '';

    onRun($('bot-form'), 'submit', $('save-bot-btn'), 'bot-status', 'bots.failed', saveBot);
    onRun($('claim-form'), 'submit', $('claim-form').querySelector('button'), 'bot-status', 'bots.failed', claimBot);
    onRun($('copy-token-btn'), 'click', $('copy-token-btn'), 'bot-status', 'bots.failed', async () => {
        const token = savedTokens()[managedBot()?.id];
        if (token) await copyText(token);
    });
    onRun($('token-btn'), 'click', $('token-btn'), 'bot-status', 'bots.failed', async () => {
        if (await replaceToken(managedBot())) fillToken(managedBot().id);
    });
    onRun($('delete-bot-btn'), 'click', $('delete-bot-btn'), 'bot-status', 'bots.failed', () => deleteBot(managedBot()));
    $('edit-bot-btn').addEventListener('click', () => openForm(managedBot()));
    $('add-bot-btn').addEventListener('click', () => openForm());
    $('cancel-form-btn').addEventListener('click', () => {
        form = null;
        setStatus('bot-status');
        renderManage();
    });
    $('hero-picker').addEventListener('change', (e) => { form.hero = e.target.value; });
    $('unit-picker').addEventListener('click', (e) => {
        const step = Number(e.target.dataset.step);
        if (!step) return;
        form.units[e.target.closest('.unit-step').dataset.unit] += step;
        renderForm();
    });
    $('bot-cards').addEventListener('click', async (e) => {
        const copy = e.target.closest('[data-copy-bot]');
        const rotate = e.target.closest('[data-token-bot]');
        const edit = e.target.closest('[data-edit-bot]');
        const remove = e.target.closest('[data-delete-bot]');
        const botId = (copy || rotate || edit || remove)?.dataset.copyBot
            || rotate?.dataset.tokenBot || edit?.dataset.editBot || remove?.dataset.deleteBot;
        const bot = ownedBots().find(item => item.id === botId);
        if (!bot) return;
        e.preventDefault();
        try {
            if (copy) {
                const token = savedTokens()[bot.id];
                if (token) await copyText(token);
            } else if (rotate) {
                if (await replaceToken(bot)) current.reload();
            } else if (edit) openForm(bot);
            else if (remove) await deleteBot(bot);
        } catch {
            setStatus('bot-status', t('bots.failed'), true);
        }
    });
}

export function ownedBotCard(bot, scoreHtml) {
    const token = savedTokens()[bot.id] || '';
    return `<div class="bot-own">
        <a class="bot-card" href="/profile.html?bot=${encodeURIComponent(bot.id)}">${medal(bot.roster.hero)}<span><strong>${escapeHtml(bot.name)}</strong>${scoreHtml}</span></a>
        <div class="bot-token">
            <label>${escapeHtml(t('bots.tokenLabel'))}</label>
            <div class="bot-token-row">
                <textarea readonly spellcheck="false" rows="2" placeholder="scb_...">${escapeHtml(token)}</textarea>
                <button type="button" class="btn blue s" data-copy-bot="${bot.id}" ${token ? '' : 'disabled'}>${t('bots.copy')}</button>
            </div>
            ${token ? '' : `<p class="small">${t('bots.tokenMissing')}</p>`}
            <button type="button" class="btn blue s wide" data-token-bot="${bot.id}">${t('bots.newToken')}</button>
        </div>
        <div class="bot-actions">
            <button type="button" class="btn blue s" data-edit-bot="${bot.id}">${t('bots.edit')}</button>
            <button type="button" class="btn red s" data-delete-bot="${bot.id}">${t('bots.delete')}</button>
        </div>
    </div>`;
}

export function renderManage() {
    if (!current) return;
    bind();
    const { type, mine } = current;
    const bots = ownedBots();
    const botPage = type === 'bot';
    $('bot-owner').hidden = !mine || !!form || (botPage ? false : true);
    if (mine && botPage && !form) fillToken(current.profile.bot.id);
    $('add-bot-btn').hidden = botPage || bots.length >= MAX_BOTS;
    $('bot-empty').hidden = !mine || type !== 'user' || !!bots.length || !!form;
    $('bot-form').hidden = !mine || !form;
    $('claim-box').hidden = !mine || type !== 'user' || bots.length >= MAX_BOTS || !!form;
    $('bot-cards').hidden = !!form;
    if (form) renderForm();
    if (mine && type === 'user' && !form) {
        $('bot-owner').hidden = bots.length >= MAX_BOTS;
        $('add-bot-btn').hidden = false;
        $('edit-bot-btn').hidden = true;
        $('delete-bot-btn').hidden = true;
        $('bot-owner').querySelector('.bot-token').hidden = true;
    } else if (mine && botPage && !form) {
        $('edit-bot-btn').hidden = false;
        $('delete-bot-btn').hidden = false;
        $('bot-owner').querySelector('.bot-token').hidden = false;
        $('add-bot-btn').hidden = true;
    }
}

export function syncBotManage(next) {
    current = next;
    if (!next.mine) {
        form = null;
        $('bot-owner').hidden = true;
        $('bot-form').hidden = true;
        $('claim-box').hidden = true;
        $('bot-empty').hidden = true;
        $('bot-status').textContent = '';
        $('bot-cards').hidden = false;
        return;
    }
    renderManage();
}
