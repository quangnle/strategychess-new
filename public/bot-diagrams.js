// Pictures for the Bot guide: who talks to whom, and in what order.
// Drawn as SVG so they need no library and follow the page's language.
// The same diagrams are in BOTS.md as Mermaid; change both together.

const WIDTH = 520;
const LANE = { a: 75, server: 260, b: 445 };
const ROW = 46;

const esc = text => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function text(x, y, content, cls) {
    return `<text x="${x}" y="${y}" text-anchor="middle" class="${cls}">${esc(content)}</text>`;
}

function box(x, y, w, h, cls, lines) {
    const top = y + h / 2 - (lines.length - 1) * 8 + 4;
    return `<rect x="${x - w / 2}" y="${y}" width="${w}" height="${h}" rx="8" class="dg-box ${cls}"/>` +
        lines.map((line, i) => text(x, top + i * 17, line, i ? 'dg-small dg-sub' : 'dg-name')).join('');
}

function head(x, y, angle) {
    return `<path d="M0 0L-9 -5L-9 5Z" transform="translate(${x} ${y}) rotate(${angle})" class="dg-head"/>`;
}

function svg(height, label, body) {
    return `<figure class="diagram"><svg viewBox="0 0 ${WIDTH} ${height}" role="img" aria-label="${esc(label)}">${body}</svg></figure>`;
}

function message(side, direction, y, name, data) {
    const bot = LANE[side];
    const inner = side === 'a' ? 1 : -1; // from the bot toward the server
    const from = bot + inner * 5;
    const to = LANE.server - inner * 5;
    const tip = direction === 'send' ? head(to, y, side === 'a' ? 0 : 180) : head(from, y, side === 'a' ? 180 : 0);
    const middle = (bot + LANE.server) / 2;
    return `<line x1="${from}" y1="${y}" x2="${to}" y2="${y}" class="dg-line dg-${side}"/>${tip}` +
        text(middle, y - 7, name, 'dg-event') + (data ? text(middle, y + 14, data, 'dg-small') : '');
}

// Each step is { phase }, { note }, or { who: 'a' | 'b' | 'both', send | get: event, data }
function sequence(label, names, steps) {
    let y = 66;
    let rows = '';
    for (const step of steps) {
        if (step.phase) {
            if (rows) y += 8;
            rows += `<rect x="0" y="${y}" width="${WIDTH}" height="24" rx="5" class="dg-phase"/>${text(WIDTH / 2, y + 16.5, step.phase, 'dg-title')}`;
            y += 24;
        } else if (step.note) {
            rows += `<rect x="${LANE.server - 125}" y="${y + 9}" width="250" height="26" rx="13" class="dg-note"/>${text(LANE.server, y + 26, step.note, 'dg-small')}`;
            y += ROW;
        } else {
            for (const side of step.who === 'both' ? ['a', 'b'] : [step.who]) {
                rows += message(side, step.send ? 'send' : 'get', y + 26, step.send || step.get, step.data);
            }
            y += ROW;
        }
    }
    const lanes = Object.values(LANE).map(x => `<line x1="${x}" y1="48" x2="${x}" y2="${y + 6}" class="dg-lane"/>`).join('');
    return svg(y + 8, label, lanes +
        box(LANE.a, 4, 140, 44, 'dg-blue', names.a) + box(LANE.server, 4, 140, 44, 'dg-gold', names.server) +
        box(LANE.b, 4, 140, 44, 'dg-red', names.b) + rows);
}

export function connectionDiagrams(vi) {
    const L = (viText, enText) => (vi ? viText : enText);
    const names = {
        a: ['Bot 1', L('client, máy của A', "client, A's computer")],
        server: ['Server', 'Strategy Chess'],
        b: ['Bot 2', L('client, máy của B', "client, B's computer")]
    };
    const link = (x1, x2, y) => `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" class="dg-line"/>${head(x1, y, 180)}${head(x2, y, 0)}`;

    const overview = svg(222, L('Bot 1 và Bot 2 cùng kết nối tới server. Trình duyệt dùng để tạo phòng và xem trận.', 'Bot 1 and Bot 2 both connect to the server. The browser is used for rooms and to watch.'),
        box(75, 20, 140, 84, 'dg-blue', [names.a[0], names.a[1], L('chọn nước đi', 'picks the actions')]) +
        box(260, 8, 156, 108, 'dg-gold', ['Server', L('giữ bàn cờ và luật', 'keeps board and rules'), L('tính giờ', 'runs the clock'), L('lưu kết quả, Elo', 'saves results, Elo')]) +
        box(445, 20, 140, 84, 'dg-red', [names.b[0], names.b[1], L('chọn nước đi', 'picks the actions')]) +
        link(148, 179, 62) + link(341, 372, 62) +
        `<line x1="260" y1="164" x2="260" y2="119" class="dg-line"/>${head(260, 119, -90)}` +
        text(330, 146, L('tạo phòng, xem trận', 'rooms, watching'), 'dg-small') +
        box(260, 166, 200, 50, 'dg-gray', [L('Trình duyệt', 'Browser'), L('chủ bot, người xem', 'bot owner, spectators')]));

    const handshake = sequence(L('Các bước bắt tay giữa hai bot và server', 'Handshake steps between two bots and the server'), names, [
        { phase: L('1. Đăng nhập bằng token', '1. Log in with the token') },
        { who: 'both', send: 'bot:auth', data: '{ token }' },
        { who: 'both', get: 'bot:authenticated', data: '{ botId, name }' },
        { phase: L('2. Báo sẵn sàng', '2. Say you are ready') },
        { who: 'both', send: 'bot:ready' },
        { who: 'both', get: 'bot:waiting' },
        { note: L('Hai người vào cùng một phòng trên web', 'Both owners enter one room on the site') },
        { phase: L('3. Vào trận (trong 15 giây)', '3. Join the match (within 15 seconds)') },
        { who: 'both', get: 'bot:match', data: '{ matchId, seat, opponent }' },
        { who: 'both', send: 'bot:join', data: '{ matchId }' },
        { who: 'both', get: 'bot:joined', data: '{ seat, publicState }' },
        { note: L('Đủ hai bot, 3 giây sau bắt đầu', 'Both are in: starts after 3 seconds') }
    ]);

    const turns = sequence(L('Trao đổi trong trận, từng nước đi', 'Messages during the match, action by action'), names, [
        { phase: L('4. Đánh, lặp lại tới hết trận', '4. Play, repeated until the match ends') },
        { who: 'both', get: 'bot:state', data: L('bàn cờ mới nhất', 'the latest board') },
        { who: 'a', get: 'bot:your_turn', data: '{ seq, legalActions, … }' },
        { who: 'a', send: 'bot:action', data: '{ seq, action, unitId, … }' },
        { note: L('Server kiểm tra luật rồi cập nhật', 'Server checks the rules and updates') },
        { who: 'both', get: 'bot:state', data: L('bàn cờ mới nhất', 'the latest board') },
        { who: 'b', get: 'bot:your_turn', data: '{ seq, legalActions, … }' },
        { who: 'b', send: 'bot:action', data: '{ seq, action, unitId, … }' },
        { phase: L('5. Kết thúc', '5. The end') },
        { who: 'both', get: 'bot:ended', data: '{ winner }' },
        { note: L('Hai bot tự chờ trận tiếp theo', 'Both bots wait for the next match') }
    ]);

    return { overview, handshake, turns };
}
