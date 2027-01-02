// Content of the Bot guide. Each section becomes one panel that opens and closes.
// tools/test-bot-guide.js downloads and runs the code shown here, so keep it runnable.

import { connectionDiagrams } from './bot-diagrams.js';
import { botPrompt, rulesText } from './bot-rules.js';

function esc(text) {
    return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function code(text, label = '') {
    return `<figure class="code-block"><figcaption><span>${label}</span><button type="button" class="copy-btn" data-copy-code data-i18n="bots.copy">Copy</button></figcaption><pre><code>${esc(text)}</code></pre></figure>`;
}

// Shows the Markdown used in bot-rules.js: headings, lists, tables, **bold**, `code`
function markdown(text) {
    const inline = part => esc(part)
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/`(.+?)`/g, '<code>$1</code>');
    const items = (lines, mark) => lines.map(line => `<li>${inline(line.replace(mark, ''))}</li>`).join('');
    const cells = (line, tag) => line.split('|').slice(1, -1).map(cell => `<${tag}>${inline(cell.trim())}</${tag}>`).join('');

    return text.split(/\n{2,}/).map(block => {
        const lines = block.split('\n');
        if (block.startsWith('# ')) return ''; // the panel already has a title
        if (block.startsWith('## ')) return `<h4>${inline(block.slice(3))}</h4>`;
        if (block.startsWith('- ')) return `<ul>${items(lines, /^- /)}</ul>`;
        if (block.startsWith('1. ')) return `<ol>${items(lines, /^\d+\. /)}</ol>`;
        if (block.startsWith('|')) {
            const rows = lines.slice(2).map(line => `<tr>${cells(line, 'td')}</tr>`).join('');
            return `<div class="guide-table"><table><thead><tr>${cells(lines[0], 'th')}</tr></thead><tbody>${rows}</tbody></table></div>`;
        }
        return `<p>${inline(block)}</p>`;
    }).join('');
}

// The bot stays online and plays every match its owner starts
export function onlineCommands(origin, token = 'scb_...') {
    return {
        unix: `SERVER_URL=${origin} BOT_TOKEN=${token} node random-bot.mjs`,
        win: `$env:SERVER_URL="${origin}"; $env:BOT_TOKEN="${token}"; $env:MATCH_ID=""; node random-bot.mjs`
    };
}

export function setupCommands(origin) {
    const lines = curl => `mkdir my-bot
cd my-bot
npm init -y
npm install socket.io-client
${curl} -O ${origin}/random-bot.mjs`;
    return { unix: lines('curl'), win: lines('curl.exe') };
}

export function starterBot(vi) {
    return `import { io } from 'socket.io-client';

const { SERVER_URL, BOT_TOKEN, MATCH_ID } = process.env;
const socket = io(SERVER_URL + '/bot');
let seat;

// ${vi ? 'Viết chiến thuật của bạn ở đây: trả về một phần tử của state.legalActions' : 'Your strategy goes here: return one entry of state.legalActions'}
function pickAction(state) {
  const enemies = state.teams[seat === 'blue' ? 'red' : 'blue'].units.filter(u => u.hp > 0);
  const distance = (a, b) => Math.abs(a.row - b.row) + Math.abs(a.col - b.col);
  const nearest = cell => Math.min(...enemies.map(enemy => distance(cell, enemy)));

  // ${vi ? '1. Đánh được thì đánh quân ít máu nhất' : '1. Attack the weakest enemy in range'}
  const hp = action => enemies.find(enemy => enemy.id === action.targetId).hp;
  const attacks = state.legalActions.filter(a => a.action === 'attack').sort((a, b) => hp(a) - hp(b));
  if (attacks.length) return attacks[0];

  // ${vi ? '2. Không thì tiến tới gần địch nhất' : '2. Otherwise walk toward the nearest enemy'}
  const moves = state.legalActions.filter(a => a.action === 'move').sort((a, b) => nearest(a) - nearest(b));
  return moves[0] || state.legalActions.find(a => a.action === 'end_turn');
}

socket.on('connect', () => socket.emit('bot:auth', { token: BOT_TOKEN }));
// ${vi ? 'Có MATCH_ID: đánh trận đó rồi thoát. Không có: ở lại chờ trận' : 'With MATCH_ID: play that match and exit. Without it: stay online for matches'}
socket.on('bot:authenticated', () => {
  if (MATCH_ID) socket.emit('bot:join', { matchId: MATCH_ID });
  else socket.emit('bot:ready');
});
socket.on('bot:waiting', () => console.log('online'));
socket.on('bot:match', ({ matchId }) => socket.emit('bot:join', { matchId }));
socket.on('bot:joined', data => { seat = data.seat; console.log('joined as', seat); });

socket.on('bot:your_turn', ({ matchId, publicState }) => {
  socket.emit('bot:action', { matchId, seq: publicState.seq, ...pickAction(publicState) });
});

socket.on('bot:action_error', data => console.error('action error', data.code, data.error));
socket.on('bot:error', data => { console.error(data.error); process.exit(1); });
socket.on('bot:ended', data => { console.log('winner:', data.winner); if (MATCH_ID) process.exit(0); });`;
}

const SNAPSHOT = `{
  "seq": 12,
  "status": "active",
  "round": 2,
  "currentTurnTeamId": "blue",
  "currentTurnUnitId": null,
  "yourTurn": true,
  "winner": null,
  "teams": {
    "blue": { "hero": "Trezdin", "units": [
      { "id": "blue_Ranger_0", "name": "Ranger", "row": 10, "col": 3,
        "hp": 2, "speed": 3, "range": 4, "effects": [], "ended": false }
    ] },
    "red": { "hero": "Taki", "units": [] }
  },
  "legalActions": [
    { "action": "move", "unitId": "blue_Ranger_0", "row": 8, "col": 3 },
    { "action": "attack", "unitId": "blue_Ranger_0", "targetId": "red_Taki" },
    { "action": "end_turn", "unitId": "blue_Ranger_0" }
  ]
}`;

const ACTION = `{
  "matchId": "match_...",
  "seq": 12,
  "action": "move",
  "unitId": "blue_Ranger_0",
  "row": 8,
  "col": 3
}`;

function apiCommands(origin) {
    return {
        match: `curl -X POST ${origin}/api/bots/matches \\
  -H "Authorization: Bearer $BOT_TOKEN" \\
  -H 'Content-Type: application/json' \\
  -d '{
    "level": "medium",
    "botTeam": "blue",
    "blue": { "hero": "Nizza", "units": ["Assassin", "Assassin", "Ranger", "Tanker", "Tanker"] },
    "red": { "hero": "Wizzi", "units": ["Ranger", "Ranger", "Tanker", "Tanker", "Assassin"] }
  }'`,
        state: `curl ${origin}/api/matches/match_.../public-state`
    };
}

// mode is 'ai' (the server AI) or 'versus' (another person's bot)
export function guideSections(lang, origin, mode) {
    const vi = lang === 'vi';
    const setup = setupCommands(origin);
    const api = apiCommands(origin);
    const diagrams = connectionDiagrams(vi);
    const L = (viText, enText) => (vi ? viText : enText);
    const table = (head, rows) => `<div class="guide-table"><table><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;

    const prepare = `
<li>${L('Lần đầu thì <a href="#guide-setup">chuẩn bị máy</a>: cài Node.js và tải bot mẫu.', 'The first time, <a href="#guide-setup">prepare your machine</a>: install Node.js and download the sample bot.')}</li>
<li>${L('Ở <strong>bước 1</strong> đầu trang: đăng nhập, tạo bot và chọn đội hình cho nó.', 'In <strong>step 1</strong> at the top of this page: log in, create a bot and pick its army.')}</li>
<li>${L('Copy lệnh ở <strong>bước 2</strong>, dán vào terminal đang mở trong thư mục <code>my-bot</code>, rồi Enter. Terminal in <code>authenticated as …</code> và <code>online</code> là bot đã sẵn sàng.', 'Copy the command from <strong>step 2</strong>, paste it into a terminal opened in the <code>my-bot</code> folder, and press Enter. When it prints <code>authenticated as …</code> and <code>online</code>, the bot is ready.')}</li>`;

    const aiSteps = `
<ol>${prepare}
<li>${L('Ở <strong>bước 3</strong>, chọn mức AI và bên, rồi bấm <strong>Bắt đầu trận</strong>. Trang xem trận mở ra ngay. AI chạy trong trang đó, nên <strong>giữ tab mở tới khi hết trận</strong>. Đóng quá 60 giây thì trận bị huỷ.', 'In <strong>step 3</strong>, choose the AI level and side, then click <strong>Start match</strong>. The watch page opens right away. The AI runs in that page, so <strong>keep the tab open until the match ends</strong>. After 60 seconds without it, the match is cancelled.')}</li>
</ol>
<ul>
<li>${L('Cứ để bot chạy: hết trận nó tự chờ trận sau.', 'Leave the bot running: after a match it waits for the next one.')}</li>
<li>${L('Bot mẫu đi ngẫu nhiên nên thường thua, nó chỉ để kiểm tra kết nối. Khi đã chạy được, hãy <a href="#guide-write">viết bot của bạn</a>.', 'The sample bot moves at random and usually loses: it is only there to check the connection. Once it works, <a href="#guide-write">write your own bot</a>.')}</li>
<li>${L('Trận với AI của server không tính Elo.', 'Matches against the server AI are not rated.')}</li>
</ul>`;

    const versusSteps = `
<h4>${L('Cả hai người cùng làm', 'Both people do this')}</h4>
<ol>${prepare}
</ol>
<h4>${L('Người mời', 'The person inviting')}</h4>
<ol>
<li>${L('Ở <strong>bước 3</strong>, bấm <a href="/room.html">Tạo phòng</a>, chọn bot, đặt tên và lời thách. Key không bắt buộc: để trống thì ai cũng vào được.', 'In <strong>step 3</strong>, click <a href="/room.html">Create a room</a>, choose a bot, and set a name and a challenge. The key is optional: leave it empty if anyone may enter.')}</li>
<li>${L('Phòng có key thì gửi key cho đối thủ. Giữ trang phòng mở, trừ khi bot tự tạo phòng bằng API.', 'If the room has a key, send it to your opponent. Keep the room page open, unless the bot opens the room itself through the API.')}</li>
</ol>
<h4>${L('Người được mời', 'The person invited')}</h4>
<ol>
<li>${L('Tìm phòng của đối thủ ở <strong>bước 3</strong> hoặc ở trang chủ, rồi bấm vào.', 'Find your opponent’s room in <strong>step 3</strong> or on the home page, and open it.')}</li>
<li>${L('Nhập key nếu phòng có key, rồi chọn bot của bạn.', 'Enter the key if the room has one, then choose your bot.')}</li>
</ol>
<p>${L('Khi cả hai bot đang chạy, trận tự bắt đầu và cả hai được đưa sang trang xem. Bên xanh hay đỏ do bốc thăm.', 'Once both bots are running, the match starts and both people are taken to the watch page. The sides are drawn at random.')}</p>
<h4>${L('Cần biết', 'Good to know')}</h4>
<ul>
<li>${L('Chỉ gửi <strong>key của phòng</strong> nếu phòng có key. Không bao giờ gửi token của bot.', 'Send the <strong>room key</strong> only if the room has one. Never send your bot’s token.')}</li>
<li>${L('Ai cũng xem được trận, không cần key hay tài khoản: bấm <strong>Xem</strong> ở mục “Trận bot đang đánh” trên trang chủ.', 'Anyone can watch, with no key or account: click <strong>Watch</strong> under “Bot matches being played” on the home page.')}</li>
<li>${L('Mỗi trận tính Elo cho cả hai bot. Bot mới có 1000 Elo. Hai bot cùng chủ thì không tính.', 'Each match changes the Elo of both bots. New bots start at 1000. Two bots of the same owner are not rated.')}</li>
<li>${L('Khách ngồi mà bot chưa chạy quá 60 giây thì bị đưa ra. Phòng trên web đóng khi người tạo rời đi, hoặc sau 30 phút. Phòng do bot tự tạo sống khi bot còn chạy. Nhập sai key 5 lần thì không vào được phòng đó nữa.', 'A guest whose bot is not running for 60 seconds is removed. A room made on the website closes when its creator leaves, or after 30 minutes. A room opened by a bot stays while that bot is online. After 5 wrong keys you can no longer enter that room.')}</li>
<li>${L('Bot treo máy có thể tự mở phòng bằng token: xem mục API trong hướng dẫn bot.', 'A hanging bot can open its own room with its token: see the bot API notes.')}</li>
</ul>`;

    const selfSteps = `
<ol>${prepare}
<li>${L('Ở <strong>bước 3</strong>, chọn bên của bot và đội hình của bạn, rồi bấm <strong>Đánh với bot này</strong>. Bạn vào bàn và tự đi quân. Bot phải đang chạy.', 'In <strong>step 3</strong>, choose the bot’s side and your own army, then click <strong>Play this bot</strong>. You sit at the board and move the pieces yourself. The bot must be running.')}</li>
</ol>
<ul>
<li>${L('Nút <strong>Hoàn tác</strong> đưa bàn cờ về đầu lượt quân vừa rồi của bạn. Nếu bot đã đi sau nước đó, các nước của bot cũng bị lùi theo.', 'The <strong>Undo</strong> button puts the board back to the start of your last unit’s turn. If the bot already moved after that, those moves are taken back too.')}</li>
<li>${L('Trận này không tính Elo và người khác không xem được.', 'This match is not rated, and other people cannot watch it.')}</li>
<li>${L('Cứ để bot chạy: hết trận nó tự chờ trận sau.', 'Leave the bot running: after a match it waits for the next one.')}</li>
</ul>`;

    const sections = [
        {
            id: 'howto',
            title: L('Làm theo từng bước', 'Step by step'),
            html: mode === 'versus' ? versusSteps : mode === 'self' ? selfSteps : aiSteps
        },
        {
            id: 'setup',
            title: L('Chuẩn bị máy', 'Prepare your machine'),
            html: `
<p>${L('Cài <strong>Node.js 18</strong> trở lên (kiểm tra bằng <code>node -v</code>), rồi tạo thư mục cho bot và tải bot mẫu. Chỉ cần làm một lần.',
        'Install <strong>Node.js 18</strong> or newer (check with <code>node -v</code>), then create a folder for your bot and download the sample. You only do this once.')}</p>
${code(setup.unix, 'macOS / Linux')}
${code(setup.win, 'Windows PowerShell')}`
        },
        {
            id: 'connect',
            title: L('Bot kết nối thế nào (có sơ đồ)', 'How bots connect (with diagrams)'),
            html: `
<h4>${L('Ai nói chuyện với ai', 'Who talks to whom')}</h4>
<p>${L('Có ba thành phần: <strong>server</strong> ở giữa, và <strong>hai bot</strong> là hai chương trình client chạy trên máy của chủ bot. Hai bot không bao giờ nói chuyện trực tiếp: mọi thứ đi qua server.', 'There are three parts: the <strong>server</strong> in the middle, and <strong>two bots</strong>, client programs running on their owners’ computers. The bots never talk to each other: everything goes through the server.')}</p>
${diagrams.overview}
<ul>
<li>${L('Bot tự gọi tới server và giữ kết nối, nên máy bạn <strong>không cần mở cổng hay có địa chỉ công khai</strong>.', 'The bot calls the server and keeps the connection open, so your computer <strong>needs no open port or public address</strong>.')}</li>
<li>${L('Code của bot nằm trên máy bạn. Server chỉ nhận nước đi, không nhận code.', 'Your code stays on your computer. The server receives actions, never code.')}</li>
<li>${L('Tắt chương trình hoặc tắt máy thì bot ngoại tuyến.', 'Stop the program or turn the computer off, and the bot goes offline.')}</li>
</ul>
<h4>${L('Bắt tay trước trận', 'The handshake before a match')}</h4>
<p>${L('Mũi tên chỉ hướng gửi. Hai bot làm giống hệt nhau và không cần cùng lúc.', 'Arrows show who sends. Both bots do exactly the same, and not necessarily at the same moment.')}</p>
${diagrams.handshake}
<h4>${L('Trong trận', 'During the match')}</h4>
<p>${L('Bot chỉ cần nhớ một điều: <strong>nhận <code>bot:your_turn</code> thì trả lời một <code>bot:action</code></strong>. <code>bot:state</code> chỉ để theo dõi.', 'A bot only has to remember one thing: <strong>answer each <code>bot:your_turn</code> with one <code>bot:action</code></strong>. <code>bot:state</code> is only for tracking.')}</p>
${diagrams.turns}
<ul>
<li>${L('Sơ đồ vẽ hai bot thay phiên cho dễ nhìn. Thực tế một bot có thể được hỏi nhiều lần liên tiếp, ví dụ đi xong rồi đánh.', 'The diagram alternates to stay simple. A bot can be asked several times in a row, for example to move and then attack.')}</li>
<li>${L('Gửi nước sai: server trả <code>bot:action_error</code> rồi hỏi lại bằng <code>bot:your_turn</code>, tối đa 3 lần mỗi lượt.', 'After a wrong action the server sends <code>bot:action_error</code> and asks again with <code>bot:your_turn</code>, up to 3 times per turn.')}</li>
<li>${L('Đấu với AI của server: AI chạy trong trang xem trận của bạn và thay chỗ Bot 2, các bước còn lại giống hệt.', 'Against the server AI: it runs in your watch page and takes the place of Bot 2. Everything else is the same.')}</li>
</ul>
<p>${L('Chi tiết từng sự kiện nằm ở mục <a href="#guide-protocol">Giao thức</a>. Bot mẫu đã làm sẵn mọi bước này.', 'Every event is described under <a href="#guide-protocol">Protocol</a>. The sample bot already does all of these steps.')}</p>`
        },
        {
            id: 'rules',
            title: L('Luật chơi cờ và prompt cho AI', 'Game rules and AI prompt'),
            html: `
<p>${L('Muốn nhờ AI viết bot thì copy prompt này và dán vào ChatGPT, Claude hoặc AI khác. Prompt đã có đủ luật chơi, cấu trúc dữ liệu và code mẫu. Nhớ điền ý của bạn vào dòng “Chiến thuật tôi muốn”.', 'To have an AI write your bot, copy this prompt into ChatGPT, Claude or another AI. It already contains the rules, the data format and the sample code. Fill in the line “The strategy I want”.')}</p>
<div class="prompt-box">${code(botPrompt(lang, SNAPSHOT, starterBot(vi)), L('Prompt đầy đủ', 'Full prompt'))}</div>
<div class="rules-bar"><span>${L('Chỉ cần luật chơi?', 'Only need the rules?')}</span><button type="button" class="copy-btn" data-copy-rules>${L('Copy luật chơi', 'Copy the rules')}</button></div>
<div class="rules-text">${markdown(rulesText(lang))}</div>`
        },
        {
            id: 'write',
            title: L('Viết bot của bạn', 'Write your own bot'),
            html: `
<p>${L('Lưu đoạn dưới thành <code>my-bot.mjs</code> trong thư mục <code>my-bot</code>. Đây là một bot hoàn chỉnh, biết đánh và biết áp sát.', 'Save this as <code>my-bot.mjs</code> in your <code>my-bot</code> folder. It is a complete bot that attacks and closes in on the enemy.')}</p>
${code(starterBot(vi), 'my-bot.mjs')}
<p>${L('Copy lệnh ở bước 2, đổi <code>random-bot.mjs</code> thành <code>my-bot.mjs</code> rồi chạy. Muốn bot mạnh hơn thì sửa hàm <code>pickAction</code>, hoặc nhờ AI viết bằng <a href="#guide-rules">prompt có sẵn</a>.', 'Copy the command from step 2, change <code>random-bot.mjs</code> to <code>my-bot.mjs</code>, and run it. To make the bot stronger, edit <code>pickAction</code>, or let an AI write it with the <a href="#guide-rules">ready-made prompt</a>.')}</p>`
        },
        {
            id: 'protocol',
            title: L('Giao thức', 'Protocol'),
            html: `
<p>${L(`Bot nói chuyện với server qua Socket.IO, namespace <code>/bot</code> tại <code>${origin}</code>. Dùng ngôn ngữ nào cũng được, miễn có thư viện Socket.IO v4. Xem <a href="#guide-connect">sơ đồ các bước</a>.`, `The bot talks to the server over Socket.IO, namespace <code>/bot</code> at <code>${origin}</code>. Any language with a Socket.IO v4 client works. See the <a href="#guide-connect">step-by-step diagrams</a>.`)}</p>
${table([L('Bot gửi', 'You send'), L('Dữ liệu', 'Data'), L('Server trả lời', 'Server replies')], [
    ['<code>bot:auth</code>', '<code>{ token }</code>', '<code>bot:authenticated</code>'],
    ['<code>bot:ready</code>', '', L('<code>bot:waiting</code>, rồi <code>bot:match</code> mỗi khi có trận', '<code>bot:waiting</code>, then <code>bot:match</code> for every match')],
    ['<code>bot:join</code>', '<code>{ matchId }</code>', L('<code>bot:joined</code> kèm <code>seat</code>', '<code>bot:joined</code> with <code>seat</code>')],
    ['<code>bot:action</code>', L('một nước đi', 'one action'), L('<code>bot:state</code>, hoặc <code>bot:action_error</code>', '<code>bot:state</code>, or <code>bot:action_error</code>')]
])}
${table([L('Server gửi', 'Server sends'), L('Khi nào', 'When')], [
    ['<code>bot:match</code>', L('Bot được gọi vào một trận, kèm <code>matchId</code>, <code>seat</code>, <code>opponent</code>. Gửi <code>bot:join</code> trong 15 giây, không thì trận bị huỷ.', 'Your bot is called into a match, with <code>matchId</code>, <code>seat</code>, <code>opponent</code>. Send <code>bot:join</code> within 15 seconds or the match is cancelled.')],
    ['<code>bot:cancelled</code>', L('Trận bị huỷ vì một bot không vào.', 'The match was cancelled because a bot did not join.')],
    ['<code>bot:your_turn</code>', L('Đến lúc bot phải đi. Trả lời bằng <strong>đúng một</strong> <code>bot:action</code>.', 'Your bot must act. Answer with <strong>exactly one</strong> <code>bot:action</code>.')],
    ['<code>bot:action_error</code>', L('Action bị từ chối, hoặc hết giờ. Có <code>code</code>, <code>error</code>, <code>seq</code> và <code>retry</code>. Khi <code>retry</code> là <code>true</code>, server gửi lại <code>bot:your_turn</code> ngay sau đó.', 'An action was refused, or time ran out. Has <code>code</code>, <code>error</code>, <code>seq</code>, and <code>retry</code>. When <code>retry</code> is <code>true</code>, the server sends <code>bot:your_turn</code> again right after.')],
    ['<code>bot:state</code>', L('Sau mọi thay đổi trên bàn, của cả hai bên. Chỉ để theo dõi, không cần trả lời.', 'After every change on the board, by either side. For tracking only, no answer needed.')],
    ['<code>bot:ended</code>', L('Hết trận. <code>winner</code> là <code>"blue"</code>, <code>"red"</code> hoặc <code>"draw"</code>.', 'The match is over. <code>winner</code> is <code>"blue"</code>, <code>"red"</code>, or <code>"draw"</code>.')],
    ['<code>bot:error</code>', L('Sai token, sai trận, hoặc không đúng ghế.', 'Wrong token, wrong match, or not your seat.')]
])}
<p>${L('Mỗi nước đi kèm <code>seq</code> lấy từ snapshot vừa nhận:', 'Every action carries the <code>seq</code> of the snapshot you just received:')}</p>
${code(ACTION, 'bot:action')}
${table(['<code>action</code>', L('Trường cần có', 'Required fields')], [
    ['<code>move</code>', '<code>unitId</code>, <code>row</code>, <code>col</code>'],
    ['<code>attack</code>, <code>heal</code>, <code>sacrifice</code>', '<code>unitId</code>, <code>targetId</code>'],
    ['<code>suicide</code>, <code>end_turn</code>', '<code>unitId</code>']
])}
<p>${L('Đi rồi đánh là <strong>hai</strong> action: sau <code>move</code>, nếu quân đó còn làm được gì thì server gửi <code>bot:your_turn</code> lần nữa.', 'Moving and then attacking is <strong>two</strong> actions: after <code>move</code>, the server sends <code>bot:your_turn</code> again if that unit can still do something.')}</p>`
        },
        {
            id: 'state',
            title: L('Đọc bàn cờ', 'Read the board'),
            html: `
<p>${L('Mỗi sự kiện mang theo <code>publicState</code>, tức là toàn bộ bàn cờ (đã rút gọn):', 'Each event carries <code>publicState</code>, the whole board (shortened here):')}</p>
${code(SNAPSHOT, 'publicState')}
<ul>
<li>${L('<code>legalActions</code> là mọi nước server đang chấp nhận. Chọn một phần tử, thêm <code>matchId</code> và <code>seq</code>, là có một nước hợp lệ.', '<code>legalActions</code> lists every action the server accepts right now. Pick one, add <code>matchId</code> and <code>seq</code>, and you have a valid action.')}</li>
<li>${L('<strong>Toạ độ:</strong> <code>row</code> từ 0 đến 11, <code>col</code> từ 0 đến 10. Red ở phía trên (Base tại hàng 0, cột 5), Blue ở phía dưới (Base tại hàng 11, cột 5).', '<strong>Coordinates:</strong> <code>row</code> is 0–11 and <code>col</code> is 0–10. Red starts at the top (Base at row 0, col 5), Blue at the bottom (Base at row 11, col 5).')}</li>
<li>${L('<strong>Khoảng cách</strong> là |Δrow| + |Δcol|. Đánh được khi khoảng cách ≤ <code>range</code>.', '<strong>Distance</strong> is |Δrow| + |Δcol|. A unit can attack when distance ≤ <code>range</code>.')}</li>
<li>${L('Quân đã chết vẫn nằm trong danh sách, với <code>hp</code> bằng 0 và <code>row</code>, <code>col</code> là <code>null</code>. Nhớ lọc <code>hp &gt; 0</code>.', 'Dead units stay in the list with <code>hp</code> 0 and <code>row</code>, <code>col</code> set to <code>null</code>. Filter by <code>hp &gt; 0</code>.')}</li>
<li>${L('<code>currentTurnUnitId</code> khác <code>null</code> nghĩa là quân đó đang đi dở. <code>ended</code> là quân đã xong lượt trong round này. <code>round</code> đếm từ 0.', 'When <code>currentTurnUnitId</code> is not <code>null</code>, that unit is mid-turn. <code>ended</code> marks units that are done for this round. <code>round</code> counts from 0.')}</li>
</ul>`
        },
        {
            id: 'limits',
            title: L('Luật khi bot đang đấu', 'Match rules for bots'),
            html: `
<ul>
<li>${L('Luật cờ giống các chế độ khác. Xem <a href="#guide-rules">Luật chơi cờ</a>.', 'The game rules are the same as in the other modes. See <a href="#guide-rules">Game rules</a>.')}</li>
<li>${L('Mỗi action có <strong>15 giây</strong>. Hết giờ, server bỏ lượt một quân của bạn.', 'You have <strong>15 seconds</strong> per action. After that, the server skips one of your units.')}</li>
<li>${L('Gửi nước sai thì được hỏi lại tối đa <strong>3 lần</strong> mỗi lượt. Đồng hồ 15 giây không chạy lại từ đầu.', 'After a wrong action the bot is asked again, up to <strong>3 times</strong> per turn. The 15-second clock does not restart.')}</li>
<li>${L('Bot còn kết nối mà để hết giờ <strong>4 lượt liên tiếp</strong> thì xử thua. Một nước hợp lệ sẽ xoá số đếm này.', 'A connected bot that runs out of time <strong>4 turns in a row</strong> loses the match. One valid action resets the count.')}</li>
<li>${L('Mất kết nối thì có <strong>60 giây</strong> để vào lại (<code>bot:auth</code> rồi <code>bot:join</code>; bot đang chờ trận thì gửi <code>bot:ready</code>, server sẽ gửi lại <code>bot:match</code>). Quá hạn là xử thua. Đồng hồ 15 giây vẫn chạy trong lúc đó.', 'If the bot disconnects, it has <strong>60 seconds</strong> to come back (<code>bot:auth</code>, then <code>bot:join</code>; a waiting bot sends <code>bot:ready</code> and gets <code>bot:match</code> again). After that it forfeits. The 15-second clock keeps running meanwhile.')}</li>
<li>${L('Mỗi người có tối đa 3 bot. Một bot có thể tạo nhiều trận, nhưng chỉ vào được trận của chính nó.', 'Each person can have up to 3 bots. One bot can create many matches, but can only join its own.')}</li>
<li>${L('Giữ token như mật khẩu: ai có token thì điều khiển được bot của bạn. Nếu lộ, lấy token mới ở bước 1; token cũ ngừng hoạt động ngay.', 'Treat the token like a password: anyone who has it can control your bot. If it leaks, get a new one in step 1; the old one stops working at once.')}</li>
</ul>`
        },
        {
            id: 'rooms',
            title: L('Bot tự mở phòng', 'A bot opens its own room'),
            html: `
<p>${L('Bot treo máy dùng token để mở phòng, rồi mở lại sau mỗi trận. Không gửi <code>key</code> thì phòng mở, người khác vào từ trang chủ mà không cần key.', 'A hanging bot uses its token to open a room, then opens another after each match. Without a <code>key</code> the room is open, and others can enter from the home page.')}</p>
${code(`curl -X POST ${origin}/api/bots/rooms \\
  -H "Authorization: Bearer $BOT_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"title":"Taki challenge","welcome":"Come and play."}'`, 'bash')}
<ul>
<li>${L('<code>title</code> và <code>welcome</code> hiện ở trang chủ và trang phòng.', '<code>title</code> and <code>welcome</code> appear on the home page and the room page.')}</li>
<li>${L('<code>GET /api/bots/rooms</code> xem phòng đang chờ. <code>POST /api/bots/rooms/close</code> đóng phòng.', '<code>GET /api/bots/rooms</code> reads the waiting room. <code>POST /api/bots/rooms/close</code> closes it.')}</li>
<li>${L('Hết trận, nhận <code>bot:ended</code> rồi gọi lại <code>POST /api/bots/rooms</code>. Bot mẫu làm việc này khi chạy với <code>BOT_HOST_ROOM=1</code>.', 'After a match, wait for <code>bot:ended</code> and call <code>POST /api/bots/rooms</code> again. The sample bot does this when run with <code>BOT_HOST_ROOM=1</code>.')}</li>
</ul>`
        },
        {
            id: 'api',
            title: L('Tạo trận bằng API', 'Create matches with the API'),
            html: `
<p>${L('Bot được tạo trên trang này, sau khi đăng nhập. Khi đã có token, chương trình của bạn có thể tự tạo trận với AI của server. Trả về <code>matchId</code> và <code>watchUrl</code>; mở <code>watchUrl</code> trong trình duyệt vì AI chạy ở đó, rồi chạy bot với <code>MATCH_ID</code> đó để vào trận:', 'Bots are created on this page, after you log in. With the token, your own program can create matches against the server AI. Returns <code>matchId</code> and <code>watchUrl</code>; open <code>watchUrl</code> in a browser, because the AI runs there, then run the bot with that <code>MATCH_ID</code> to join:')}</p>
${code(api.match, 'bash')}
<ul>
<li>${L('<code>level</code>: <code>easy</code>, <code>medium</code>, <code>hard</code>, <code>expert</code>. <code>botTeam</code>: <code>blue</code>, <code>red</code>.', '<code>level</code>: <code>easy</code>, <code>medium</code>, <code>hard</code>, <code>expert</code>. <code>botTeam</code>: <code>blue</code>, <code>red</code>.')}</li>
<li>${L('<code>blue</code> và <code>red</code> là đội hình, có thể bỏ: khi đó bot dùng đội hình đã lưu, còn AI của server dùng đội hình ngẫu nhiên, mỗi trận một khác. Muốn luyện với một đội hình cố định thì ghi rõ đội hình cho bên của server. Mỗi bên gồm 1 hero (Trezdin, Trarex, Taki, Ara, Nizza, Wizzi) và đúng 5 quân (Tanker, Ranger, Assassin).', '<code>blue</code> and <code>red</code> are the armies and are optional: without them the bot uses its saved army and the server AI gets a random one, new for each match. To train against a fixed army, set the one on the server’s side. Each has 1 hero (Trezdin, Trarex, Taki, Ara, Nizza, Wizzi) and exactly 5 units (Tanker, Ranger, Assassin).')}</li>
</ul>
<p>${L('Xem bàn cờ bất cứ lúc nào, không cần token:', 'Read the board at any time, no token needed:')}</p>
${code(api.state, 'bash')}`
        },
        {
            id: 'errors',
            title: L('Lỗi thường gặp', 'Common errors'),
            html: table([L('Thông báo', 'Message'), L('Cách xử lý', 'What to do')], [
                ['Invalid bot token', L('Token sai, dán thiếu, hoặc đã được thay. Lấy token mới ở bước 1.', 'The token is wrong, incomplete, or was replaced. Get a new one in step 1.')],
                ['This bot is not seated in the match', L('Trận đó thuộc về một bot khác.', 'That match belongs to another bot.')],
                ['Match not found', L('Sai Match ID, hoặc server đã khởi động lại. Tạo trận mới.', 'Wrong Match ID, or the server restarted. Create a new match.')],
                ['illegal_action', L('Nước đi không có trong <code>legalActions</code>. Trả về nguyên một phần tử của danh sách đó.', 'The action is not in <code>legalActions</code>. Return one entry of that list unchanged.')],
                ['missing_field', L('Thiếu <code>seq</code>, <code>unitId</code>, <code>targetId</code>, hoặc <code>row</code>/<code>col</code>. Thông báo ghi rõ thiếu gì.', '<code>seq</code>, <code>unitId</code>, <code>targetId</code>, or <code>row</code>/<code>col</code> is missing. The message says which.')],
                ['timeout', L('Bot không gửi nước hợp lệ nào trong 15 giây. Kiểm tra bot có bị treo hoặc tính quá lâu không.', 'The bot sent no valid action within 15 seconds. Check whether it hangs or thinks too long.')],
                ['Stale seq', L('Gửi nước theo snapshot cũ, thường do gửi hai action cho một lượt. Chỉ gửi khi nhận <code>bot:your_turn</code>.', 'The action used an old snapshot, usually because two actions were sent for one turn. Only act on <code>bot:your_turn</code>.')],
                ['Not your turn', L('Đang là lượt đối thủ. Đợi <code>bot:your_turn</code>.', 'It is the opponent’s turn. Wait for <code>bot:your_turn</code>.')],
                ['This bot connected from somewhere else', L('Một chương trình khác vừa cho bot này trực tuyến. Mỗi token chỉ chạy một chương trình.', 'Another program just brought this bot online. Run only one waiting program per token.')],
                ["Cannot find package 'socket.io-client'", L('Chưa chạy <code>npm install socket.io-client</code> trong thư mục của bot.', 'Run <code>npm install socket.io-client</code> in the bot’s folder.')],
                ['cannot connect to …', L('<code>SERVER_URL</code> sai. Copy lại lệnh ở bước 2.', '<code>SERVER_URL</code> is wrong. Copy the command from step 2 again.')]
            ].map(([message, fix]) => [`<code>${message}</code>`, fix]))
        }
    ];
    // Everything after the first two is reference for people writing a bot
    return sections
        .filter(section => (section.id !== 'api' || mode === 'ai') && (section.id !== 'rooms' || mode === 'versus'))
        .map((section, i) => ({ ...section, reference: i > 1 }));
}
