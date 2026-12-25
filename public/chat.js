// The public chat, on every page that has the #chat-messages box.
// Optional parts: #online-count and #online-users-list.
import { t } from './i18n.js';
import { escapeHtml, face } from './ui.js';

export function initChat({ onUser = () => {} } = {}) {
    const socket = io('/chat');
    const log = document.getElementById('chat-messages');
    const input = document.getElementById('chat-input');
    const count = document.getElementById('online-count');
    const list = document.getElementById('online-users-list');
    let me = null;
    let users = null;

    function send() {
        const message = input.value.trim();
        if (!message) return;
        socket.emit('chat:message', { message });
        input.value = '';
    }
    document.getElementById('send-message').addEventListener('click', send);
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.isComposing) send();
    });

    function add(html, className) {
        const line = document.createElement('div');
        line.className = className;
        line.innerHTML = html;
        log.append(line);
        log.scrollTop = log.scrollHeight;
    }
    function addMessage({ username, userId, message, timestamp }) {
        add(`${face(username)}<div title="${escapeHtml(new Date(timestamp).toLocaleTimeString())}"><b>${escapeHtml(username)}:</b> ${escapeHtml(message)}</div>`,
            `msg${userId === me?.userId ? ' mine' : ''}`);
    }
    const addNote = text => add(escapeHtml(text), 'msg-note');

    function renderUsers() {
        if (!users) return;
        if (count) count.textContent = t('home.online', { n: users.length });
        list?.replaceChildren(...users.map(user => Object.assign(document.createElement('li'), { textContent: user.username || '?' })));
    }
    window.addEventListener('sc:lang', renderUsers);

    socket.on('user:connected', (data) => {
        me = data;
        users = data.onlineUsers;
        log.replaceChildren();
        renderUsers();
        onUser(data);
    });
    socket.on('chat:messages', (messages) => {
        log.replaceChildren();
        messages.forEach(addMessage);
        if (!messages.length) addNote(t('chat.welcome'));
    });
    socket.on('chat:message', addMessage);
    for (const [event, key] of [['user:joined', 'chat.joined'], ['user:left', 'chat.left']]) {
        socket.on(event, (data) => {
            users = data.onlineUsers;
            renderUsers();
            addNote(t(key, { name: data.username }));
        });
    }
    socket.on('error', data => addNote(t('chat.error', { msg: data.message })));
    socket.on('disconnect', () => addNote(t('chat.disconnected')));
}
