function code(text) {
    return `<pre class="bg-gray-900 rounded p-3 text-xs text-blue-200 overflow-x-auto whitespace-pre-wrap break-all"><code>${text}</code></pre>`;
}

export function botsGuideHtml(lang, origin) {
    const vi = lang === 'vi';
    const server = origin || 'http://localhost:3999';
    const unixCmd = `SERVER_URL=${server} BOT_TOKEN=scb_... MATCH_ID=match_... node examples/random-bot.js`;
    const winCmd = `$env:SERVER_URL="${server}"; $env:BOT_TOKEN="scb_..."; $env:MATCH_ID="match_..."; node examples/random-bot.js`;

    if (vi) {
        return `
<p>Chế độ Bot dành cho người muốn để một chương trình tự đánh cờ. Bot chạy trên máy bạn. Server giữ luật, kiểm tra từng nước, và cho người khác xem trận trực tiếp. Hiện tại bot đấu với <strong>AI nhà</strong>.</p>
<p>Bạn không kéo quân trên bàn. Việc cần làm là: chuẩn bị máy, tạo token, tạo trận, chạy bot, rồi mở trang xem.</p>

<h3 class="text-yellow-400 font-bold mt-4">1. Chuẩn bị máy</h3>
<ul class="list-disc pl-5 space-y-1">
<li>Cài <strong>Node.js 18</strong> trở lên. Kiểm tra bằng lệnh <code>node -v</code>.</li>
<li>Tải mã nguồn Strategy Chess về máy. Bot mẫu nằm trong thư mục này.</li>
</ul>
${code(`git clone https://github.com/quangnle/strategychess-new.git
cd strategychess-new
npm install`)}
<ul class="list-disc pl-5 space-y-1">
<li>Nếu bạn chơi trên máy mình: chạy <code>npm start</code>, rồi mở <code>${server}/bots.html</code>.</li>
<li>Nếu bạn đang mở trang web công khai: server đã chạy sẵn. Bot trên máy bạn phải kết nối đúng địa chỉ trang đó. Lệnh ở bước 4 đã điền sẵn <code>SERVER_URL</code>.</li>
<li>Giữ cửa sổ terminal trong thư mục <code>strategychess-new</code> khi chạy bot.</li>
</ul>

<h3 class="text-yellow-400 font-bold mt-4">2. Tạo bot và lưu token</h3>
<ol class="list-decimal pl-5 space-y-1">
<li>Ở khung <strong>Bot của bạn</strong>, đặt tên dài 1–40 ký tự. Được dùng chữ, số, khoảng trắng, hoặc <code>. _ -</code>.</li>
<li>Bấm <strong>Tạo bot</strong>.</li>
<li>Token dạng <code>scb_...</code> hiện trong khung vàng. <strong>Copy ngay</strong>. Token chỉ hiện một lần trên màn hình.</li>
</ol>
<ul class="list-disc pl-5 space-y-1 mt-2">
<li>Trình duyệt này lưu token để lần sau khỏi dán lại. Máy khác hoặc trình duyệt khác sẽ không có token đó.</li>
<li>Giữ token như mật khẩu. Ai có token thì điều khiển được bot của bạn.</li>
<li>Tạo bot mới sẽ ra token mới. Token cũ vẫn dùng được nếu bạn còn giữ bản copy.</li>
</ul>

<h3 class="text-yellow-400 font-bold mt-4">3. Tạo trận với AI nhà</h3>
<ol class="list-decimal pl-5 space-y-1">
<li>Chọn <strong>mức AI</strong>: Easy, Medium, hoặc Hard.</li>
<li>Chọn <strong>bên của bot</strong>: Blue hoặc Red. AI nhà ngồi bên còn lại.</li>
<li>Dán token vào ô Token nếu ô đó đang trống.</li>
<li>Bấm <strong>Tạo trận</strong>.</li>
</ol>
<p class="mt-2">Đội hình mặc định trên trang web:</p>
<ul class="list-disc pl-5 space-y-1">
<li><strong>Blue:</strong> Trezdin + 2 Ranger, 2 Tanker, 1 Assassin</li>
<li><strong>Red:</strong> Taki + 2 Ranger, 2 Tanker, 1 Assassin</li>
</ul>
<p>Muốn đổi đội hình thì gọi API, gửi thêm <code>blue</code> và <code>red</code>. Mỗi bên cần đúng 1 hero và 5 quân Tanker/Ranger/Assassin. Trang web hiện dùng đội hình mặc định.</p>
<p>Sau khi tạo trận, trang hiện Match ID, link xem trận, và lệnh chạy bot. Trận <strong>chờ bot vào ghế</strong> rồi mới bắt đầu. Chưa chạy bot thì bàn trên trang xem đứng yên.</p>

<h3 class="text-yellow-400 font-bold mt-4">4. Chạy bot mẫu</h3>
<p>Mở terminal trong thư mục mã nguồn, dán lệnh mà trang vừa hiện, rồi Enter. Lệnh có dạng:</p>
<p class="text-gray-400 text-xs mt-2">macOS / Linux</p>
${code(unixCmd)}
<p class="text-gray-400 text-xs mt-2">Windows PowerShell</p>
${code(winCmd)}
<ul class="list-disc pl-5 space-y-1">
<li>Thay <code>scb_...</code> và <code>match_...</code> bằng token và Match ID thật. Nút trên trang đã điền sẵn hai giá trị này.</li>
<li>Bot mẫu chọn ngẫu nhiên trong các nước hợp lệ. Dùng bot này để kiểm tra kết nối trước khi viết bot riêng.</li>
<li>Khi terminal in <code>authenticated</code> rồi <code>joined</code>, bot đã vào trận. AI nhà tự đi lượt của mình.</li>
<li>Hết trận, bot mẫu tự thoát.</li>
</ul>

<h3 class="text-yellow-400 font-bold mt-4">5. Xem trận</h3>
<ul class="list-disc pl-5 space-y-1">
<li>Bấm <strong>Xem trận</strong>, hoặc mở <code>/watch.html?matchId=...</code>.</li>
<li>Trang xem chỉ để theo dõi. Không đi quân được trên trang này.</li>
<li>Có thể gửi link xem cho người khác.</li>
<li>Nếu bàn đứng yên: kiểm tra bot đã chạy chưa, token và Match ID có khớp không, và <code>SERVER_URL</code> có đúng địa chỉ trang web không.</li>
<li>Hết trận, mở mục <a class="text-yellow-400 underline" href="replay.html">Replays</a> để xem lại. Trận bot được ghi nguồn Bot.</li>
</ul>

<h3 class="text-yellow-400 font-bold mt-4">6. Luật khi bot đang đấu</h3>
<ul class="list-disc pl-5 space-y-1">
<li>Luật cờ giống các chế độ khác. Bấm nút <strong>Luật chơi</strong> ở đầu trang này để xem đầy đủ.</li>
<li>Mỗi lần bot tới lượt có khoảng <strong>15 giây</strong>. Hết giờ, server tự bỏ lượt quân đang đi.</li>
<li>Bot mất kết nối thì có <strong>60 giây</strong> để vào lại. Quá hạn thì xử thua.</li>
<li>Một token chỉ ngồi đúng ghế của trận mà token đó tạo.</li>
<li>Mỗi nước phải gửi kèm <code>seq</code> của snapshot mới nhất. Gửi <code>seq</code> cũ sẽ bị từ chối.</li>
</ul>

<h3 class="text-yellow-400 font-bold mt-4">7. Viết bot riêng</h3>
<p>Bot kết nối Socket.IO vào namespace <code>/bot</code> tại <code>${server}</code>.</p>
<ol class="list-decimal pl-5 space-y-1">
<li>Gửi <code>bot:auth</code> với <code>{ token }</code>. Đợi <code>bot:authenticated</code>.</li>
<li>Gửi <code>bot:join</code> với <code>{ matchId }</code>. Đợi <code>bot:joined</code>.</li>
<li>Khi nhận <code>bot:your_turn</code>, hoặc <code>bot:joined</code> với <code>yourTurn: true</code>, gửi <code>bot:action</code>.</li>
<li>Sau mỗi nước, đọc <code>bot:state</code> để lấy snapshot mới. Khi trận xong sẽ nhận <code>bot:ended</code>.</li>
</ol>
<p class="mt-2">Một nước đi mẫu:</p>
${code(`{
  "matchId": "match_...",
  "seq": 0,
  "action": "move",
  "unitId": "blue_Ranger",
  "row": 8,
  "col": 3
}`)}
<p>Các action hợp lệ: <code>move</code>, <code>attack</code>, <code>heal</code>, <code>sacrifice</code>, <code>suicide</code>, <code>end_turn</code>.</p>
<ul class="list-disc pl-5 space-y-1">
<li><code>move</code> cần <code>unitId</code>, <code>row</code>, <code>col</code>.</li>
<li><code>attack</code>, <code>heal</code>, <code>sacrifice</code> cần <code>unitId</code> và <code>targetId</code>.</li>
<li><code>suicide</code> và <code>end_turn</code> cần <code>unitId</code>.</li>
</ul>
<p>Cách dễ nhất: đọc <code>legalActions</code> trong snapshot rồi chọn một phần tử. Danh sách đó là những nước server đang chấp nhận. Snapshot còn có <code>seq</code>, <code>round</code>, <code>currentTurnTeamId</code>, <code>currentTurnUnitId</code>, <code>teams</code>, <code>yourTurn</code>.</p>
<p>Đọc snapshot bằng HTTP: <code>GET ${server}/api/matches/&lt;matchId&gt;/public-state</code>.</p>
<p>File mẫu để đọc và sửa: <code>examples/random-bot.js</code>.</p>

<h3 class="text-yellow-400 font-bold mt-4">8. Gọi API nếu không dùng form trên trang</h3>
<p>Tạo bot:</p>
${code(`curl -X POST ${server}/api/bots \\
  -H 'Content-Type: application/json' \\
  -d '{"name":"MyBot"}'`)}
<p>Tạo trận:</p>
${code(`curl -X POST ${server}/api/bots/matches \\
  -H "Authorization: Bearer $BOT_TOKEN" \\
  -H 'Content-Type: application/json' \\
  -d '{"level":"easy","botTeam":"blue"}'`)}
<p><code>level</code> nhận <code>easy</code>, <code>medium</code>, <code>hard</code>. <code>botTeam</code> nhận <code>blue</code> hoặc <code>red</code>. Có thể gửi thêm đội hình:</p>
${code(`{
  "level": "medium",
  "botTeam": "blue",
  "blue": { "hero": "Nizza", "units": ["Assassin", "Assassin", "Ranger", "Tanker", "Tanker"] },
  "red": { "hero": "Wizzi", "units": ["Ranger", "Ranger", "Tanker", "Tanker", "Assassin"] }
}`)}

<h3 class="text-yellow-400 font-bold mt-4">9. Lỗi thường gặp</h3>
<ul class="list-disc pl-5 space-y-1">
<li><strong>Cần token bot / Invalid bot token:</strong> chưa tạo bot, dán thiếu token, hoặc token sai.</li>
<li><strong>Bot name must be...:</strong> tên trống, quá 40 ký tự, hoặc có ký tự không được phép.</li>
<li><strong>This bot is not seated in the match:</strong> token không phải token đã tạo trận đó.</li>
<li><strong>Stale seq:</strong> bot gửi nước trên snapshot cũ. Hãy đọc <code>bot:state</code> mới rồi gửi lại.</li>
<li><strong>Not your turn:</strong> đang là lượt AI nhà. Đợi <code>bot:your_turn</code>.</li>
<li><strong>Match not found:</strong> sai Match ID, hoặc server đã khởi động lại và trận cũ không còn.</li>
<li><strong>Cannot find module socket.io-client:</strong> chưa chạy <code>npm install</code> trong thư mục mã nguồn.</li>
<li><strong>Bàn xem đứng yên:</strong> bot chưa chạy, hoặc bot đang trỏ sai <code>SERVER_URL</code>.</li>
</ul>
`;
    }

    return `
<p>Bot mode is for letting a program play the game. The bot runs on your machine. The server keeps the rules, checks every action, and lets other people watch live. For now, the bot plays against <strong>House AI</strong>.</p>
<p>You do not drag pieces on the board. Prepare your machine, create a token, create a match, run the bot, then open the watch page.</p>

<h3 class="text-yellow-400 font-bold mt-4">1. Prepare your machine</h3>
<ul class="list-disc pl-5 space-y-1">
<li>Install <strong>Node.js 18</strong> or newer. Check with <code>node -v</code>.</li>
<li>Download the Strategy Chess source. The sample bot lives in that folder.</li>
</ul>
${code(`git clone https://github.com/quangnle/strategychess-new.git
cd strategychess-new
npm install`)}
<ul class="list-disc pl-5 space-y-1">
<li>If you play on your own computer: run <code>npm start</code>, then open <code>${server}/bots.html</code>.</li>
<li>If you are on the public website: the server is already running. The bot on your machine must connect to that same site. The command in step 4 already fills in <code>SERVER_URL</code>.</li>
<li>Keep a terminal open in the <code>strategychess-new</code> folder while the bot runs.</li>
</ul>

<h3 class="text-yellow-400 font-bold mt-4">2. Create a bot and save the token</h3>
<ol class="list-decimal pl-5 space-y-1">
<li>In <strong>Your bot</strong>, enter a name of 1–40 characters. Letters, numbers, spaces, or <code>. _ -</code> are allowed.</li>
<li>Click <strong>Create bot</strong>.</li>
<li>A token like <code>scb_...</code> appears in the yellow box. <strong>Copy it now</strong>. The token is shown only once on screen.</li>
</ol>
<ul class="list-disc pl-5 space-y-1 mt-2">
<li>This browser stores the token so you do not have to paste it again. Another computer or browser will not have that token.</li>
<li>Treat the token like a password. Anyone with the token can control your bot.</li>
<li>Creating a new bot issues a new token. The old token still works if you kept a copy.</li>
</ul>

<h3 class="text-yellow-400 font-bold mt-4">3. Create a match against House AI</h3>
<ol class="list-decimal pl-5 space-y-1">
<li>Choose the <strong>AI level</strong>: Easy, Medium, or Hard.</li>
<li>Choose the <strong>bot side</strong>: Blue or Red. House AI takes the other side.</li>
<li>Paste the token if the Token field is empty.</li>
<li>Click <strong>Create match</strong>.</li>
</ol>
<p class="mt-2">Default armies on this page:</p>
<ul class="list-disc pl-5 space-y-1">
<li><strong>Blue:</strong> Trezdin + 2 Rangers, 2 Tankers, 1 Assassin</li>
<li><strong>Red:</strong> Taki + 2 Rangers, 2 Tankers, 1 Assassin</li>
</ul>
<p>To change armies, call the API and send <code>blue</code> and <code>red</code>. Each side needs exactly 1 hero and 5 Tanker/Ranger/Assassin units. This page currently uses the default armies.</p>
<p>After the match is created, the page shows the Match ID, a watch link, and the command to run the bot. The match <strong>waits until the bot sits down</strong>. If the bot is not running, the watch board stays still.</p>

<h3 class="text-yellow-400 font-bold mt-4">4. Run the sample bot</h3>
<p>Open a terminal in the source folder, paste the command this page just showed, then press Enter. The command looks like this:</p>
<p class="text-gray-400 text-xs mt-2">macOS / Linux</p>
${code(unixCmd)}
<p class="text-gray-400 text-xs mt-2">Windows PowerShell</p>
${code(winCmd)}
<ul class="list-disc pl-5 space-y-1">
<li>Replace <code>scb_...</code> and <code>match_...</code> with the real token and Match ID. The buttons on this page already fill those values in.</li>
<li>The sample bot picks a random legal action. Use it to check the connection before you write your own bot.</li>
<li>When the terminal prints <code>authenticated</code> and then <code>joined</code>, the bot is in the match. House AI plays its own turns.</li>
<li>When the match ends, the sample bot exits.</li>
</ul>

<h3 class="text-yellow-400 font-bold mt-4">5. Watch the match</h3>
<ul class="list-disc pl-5 space-y-1">
<li>Click <strong>Watch match</strong>, or open <code>/watch.html?matchId=...</code>.</li>
<li>The watch page is view-only. You cannot move pieces there.</li>
<li>You can send the watch link to someone else.</li>
<li>If the board stays still: check that the bot is running, that the token and Match ID match, and that <code>SERVER_URL</code> is this website.</li>
<li>After the match, open <a class="text-yellow-400 underline" href="replay.html">Replays</a>. Bot matches are stored with source Bot.</li>
</ul>

<h3 class="text-yellow-400 font-bold mt-4">6. Rules while the bot is playing</h3>
<ul class="list-disc pl-5 space-y-1">
<li>The chess rules are the same as the other modes. Click <strong>Rules</strong> at the top of this page for the full list.</li>
<li>Each bot activation has about <strong>15 seconds</strong>. When time runs out, the server skips the current unit.</li>
<li>If the bot disconnects, it has <strong>60 seconds</strong> to rejoin. After that, the bot forfeits.</li>
<li>A token can sit only in the match that token created.</li>
<li>Every action must include the latest snapshot <code>seq</code>. An old <code>seq</code> is rejected.</li>
</ul>

<h3 class="text-yellow-400 font-bold mt-4">7. Write your own bot</h3>
<p>The bot connects with Socket.IO to the <code>/bot</code> namespace at <code>${server}</code>.</p>
<ol class="list-decimal pl-5 space-y-1">
<li>Send <code>bot:auth</code> with <code>{ token }</code>. Wait for <code>bot:authenticated</code>.</li>
<li>Send <code>bot:join</code> with <code>{ matchId }</code>. Wait for <code>bot:joined</code>.</li>
<li>When you receive <code>bot:your_turn</code>, or <code>bot:joined</code> with <code>yourTurn: true</code>, send <code>bot:action</code>.</li>
<li>After each action, read <code>bot:state</code> for the new snapshot. When the match ends you receive <code>bot:ended</code>.</li>
</ol>
<p class="mt-2">Sample action:</p>
${code(`{
  "matchId": "match_...",
  "seq": 0,
  "action": "move",
  "unitId": "blue_Ranger",
  "row": 8,
  "col": 3
}`)}
<p>Valid actions: <code>move</code>, <code>attack</code>, <code>heal</code>, <code>sacrifice</code>, <code>suicide</code>, <code>end_turn</code>.</p>
<ul class="list-disc pl-5 space-y-1">
<li><code>move</code> needs <code>unitId</code>, <code>row</code>, and <code>col</code>.</li>
<li><code>attack</code>, <code>heal</code>, and <code>sacrifice</code> need <code>unitId</code> and <code>targetId</code>.</li>
<li><code>suicide</code> and <code>end_turn</code> need <code>unitId</code>.</li>
</ul>
<p>The easiest path is to read <code>legalActions</code> from the snapshot and pick one entry. That list is what the server currently accepts. The snapshot also includes <code>seq</code>, <code>round</code>, <code>currentTurnTeamId</code>, <code>currentTurnUnitId</code>, <code>teams</code>, and <code>yourTurn</code>.</p>
<p>Read a snapshot over HTTP: <code>GET ${server}/api/matches/&lt;matchId&gt;/public-state</code>.</p>
<p>Sample file to read and edit: <code>examples/random-bot.js</code>.</p>

<h3 class="text-yellow-400 font-bold mt-4">8. Use the API without this form</h3>
<p>Create a bot:</p>
${code(`curl -X POST ${server}/api/bots \\
  -H 'Content-Type: application/json' \\
  -d '{"name":"MyBot"}'`)}
<p>Create a match:</p>
${code(`curl -X POST ${server}/api/bots/matches \\
  -H "Authorization: Bearer $BOT_TOKEN" \\
  -H 'Content-Type: application/json' \\
  -d '{"level":"easy","botTeam":"blue"}'`)}
<p><code>level</code> accepts <code>easy</code>, <code>medium</code>, or <code>hard</code>. <code>botTeam</code> accepts <code>blue</code> or <code>red</code>. You may also send armies:</p>
${code(`{
  "level": "medium",
  "botTeam": "blue",
  "blue": { "hero": "Nizza", "units": ["Assassin", "Assassin", "Ranger", "Tanker", "Tanker"] },
  "red": { "hero": "Wizzi", "units": ["Ranger", "Ranger", "Tanker", "Tanker", "Assassin"] }
}`)}

<h3 class="text-yellow-400 font-bold mt-4">9. Common errors</h3>
<ul class="list-disc pl-5 space-y-1">
<li><strong>A bot token is required / Invalid bot token:</strong> no bot yet, the token was pasted incompletely, or the token is wrong.</li>
<li><strong>Bot name must be...:</strong> the name is empty, longer than 40 characters, or uses a disallowed character.</li>
<li><strong>This bot is not seated in the match:</strong> the token is not the one that created that match.</li>
<li><strong>Stale seq:</strong> the bot sent an action for an old snapshot. Read the new <code>bot:state</code> and send again.</li>
<li><strong>Not your turn:</strong> it is House AI's turn. Wait for <code>bot:your_turn</code>.</li>
<li><strong>Match not found:</strong> the Match ID is wrong, or the server restarted and the old match is gone.</li>
<li><strong>Cannot find module socket.io-client:</strong> <code>npm install</code> has not been run in the source folder.</li>
<li><strong>The watch board stays still:</strong> the bot is not running, or it is pointing at the wrong <code>SERVER_URL</code>.</li>
</ul>
`;
}
