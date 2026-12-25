// Login button and account dialog, shared by every page with a [data-account] slot.
import { t } from './i18n.js';
import { showToast } from './battle-ui.js';
import { faceUrl } from './ui.js';

const PROVIDERS = ['google', 'github'];

let account = null; // { user, providers }, from /api/auth/me
const listeners = [];

export function getAccount() {
    return account;
}

export function onAccount(listener) {
    listeners.push(listener);
    if (account) listener(account);
}

function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter(Boolean));
    return node;
}

async function post(url, body = {}) {
    const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
    return res.json();
}

async function refresh() {
    account = await (await fetch('/api/auth/me')).json();
    renderSlots();
    listeners.forEach(listener => listener(account));
}

function loginUrl(provider, link) {
    const page = window.location.pathname;
    return `/api/auth/${provider}/start?next=${encodeURIComponent(page)}${link ? '&link=1' : ''}`;
}

// Facebook, Zalo, Instagram and friends open links in their own browser
function isInAppBrowser() {
    return /FBAN|FBAV|Instagram|Zalo|Line\/|; wv\)/i.test(navigator.userAgent);
}

// `build` returns the content; it runs again when the language changes
function openDialog(titleKey, build, { closable = true } = {}) {
    document.getElementById('account-dialog')?.remove();
    const dialog = el('dialog', { id: 'account-dialog', className: 'account-dialog sheet' });
    const title = el('h2', { id: 'account-dialog-title', textContent: t(titleKey) });
    dialog.setAttribute('aria-labelledby', title.id);
    const close = closable && el('button', { type: 'button', className: 'account-close btn red s', textContent: '×', onclick: () => dialog.close() });
    if (close) close.setAttribute('aria-label', t('nav.close'));
    dialog.append(el('header', {}, title, close), ...build());
    dialog.addEventListener('close', () => dialog.remove());
    dialog.addEventListener('cancel', (e) => { if (!closable) e.preventDefault(); });
    dialog.addEventListener('click', (e) => { if (closable && e.target === dialog) dialog.close(); });
    document.body.append(dialog);
    dialog.showModal();
}

export function openLogin() {
    openDialog('account.title', () => {
        const providers = PROVIDERS.filter(name => account?.providers.includes(name));
        if (!providers.length) return [el('p', { textContent: t('account.none') })];
        return [
            el('p', { textContent: t('account.why') }),
            isInAppBrowser() && el('p', { className: 'account-warning', textContent: t('account.inApp') }),
            ...providers.map(name =>
                el('a', { href: loginUrl(name), className: `btn wide account-${name}`, textContent: t(`account.${name}`) }))
        ].filter(Boolean);
    });
}

function nameForm(onSaved) {
    const input = el('input', {
        id: 'account-name', type: 'text', maxLength: 20, autocomplete: 'nickname',
        value: account.user.needsName ? '' : account.user.name
    });
    const hint = el('p', { className: 'account-hint', textContent: t('account.nameHint') });
    hint.setAttribute('role', 'status');
    const button = el('button', { className: 'btn wide', textContent: t('account.saveName') });
    const form = el('form', {}, el('label', { htmlFor: input.id, textContent: t('account.name') }), input, hint, button);
    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        button.disabled = true;
        const data = await post('/api/auth/name', { name: input.value }).catch(() => ({}));
        button.disabled = false;
        if (data.success) {
            onSaved();
            return;
        }
        const errors = { bad_name: 'account.badName', name_taken: 'account.nameTaken' };
        hint.textContent = t(errors[data.code] || 'bots.failed');
        hint.classList.add('is-error');
        input.focus();
    });
    return form;
}

// The chat and lobby sockets still carry the old name, so start afresh
const reload = () => window.location.reload();

export function openNamePrompt() {
    openDialog('account.nameTitle', () => [nameForm(reload), logoutButton()], { closable: false });
}

function logoutButton() {
    return el('button', {
        type: 'button', className: 'btn wood wide', textContent: t('account.logout'),
        onclick: () => post('/api/auth/logout').then(reload, () => showToast(t('bots.failed')))
    });
}

function openMenu() {
    openDialog('account.menu', () => [
        el('a', { href: `/profile.html?user=${account.user.id}`, className: 'btn blue wide', textContent: t('profile.mine') }),
        nameForm(reload),
        el('div', { className: 'account-links' },
            ...PROVIDERS.filter(name => account.user.linked.includes(name) || account.providers.includes(name)).map(name => {
                const linked = account.user.linked.includes(name);
                return el('div', {},
                    el('span', { textContent: name === 'google' ? 'Google' : 'GitHub' }),
                    linked
                        ? el('span', { className: 'account-linked', textContent: `✓ ${t('account.linked')}` })
                        : el('a', { href: loginUrl(name, true), className: 'link', textContent: t('account.link') }));
            }),
            el('p', { className: 'account-hint', textContent: t('account.linkNote') })),
        logoutButton()
    ]);
}

function renderSlots() {
    if (!account?.user) return;
    const { user } = account;
    document.querySelectorAll('[data-account]').forEach(slot => {
        // The home page shows a bigger card: data-account="card"
        const card = slot.dataset.account === 'card';
        const asButton = user.guest && !card;
        slot.replaceChildren(el('button', {
            type: 'button',
            className: `account-slot${asButton ? ' btn s' : ''}`,
            onclick: user.guest ? openLogin : openMenu
        },
            asButton ? null : el('img', { className: 'face', src: faceUrl(user.name), alt: '' }),
            el('span', { textContent: asButton ? t('account.login') : user.name },
                card && el('small', { textContent: t(user.guest ? 'account.login' : 'account.menu') }))));
    });
}

// The login ends with ?login=<result> on the page it started from
function showLoginResult() {
    const url = new URL(window.location.href);
    const result = url.searchParams.get('login');
    if (!result) return;
    url.searchParams.delete('login');
    window.history.replaceState(null, '', url);
    const key = `login.${result}`;
    if (t(key) !== key) showToast(t(key));
}

export async function initAccount() {
    showLoginResult();
    window.addEventListener('sc:lang', renderSlots);
    document.querySelectorAll('[data-open-login]').forEach(btn => btn.addEventListener('click', openLogin));
    try {
        await refresh();
        if (account.user?.needsName) openNamePrompt();
    } catch (error) {
        console.error('Could not load the account:', error);
    }
}
