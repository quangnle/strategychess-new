# Bot API

Hướng dẫn đầy đủ cho người chơi nằm trên `/bots.html`.

Bot chạy trên máy bạn. Server giữ luật và chỉ nhận action.

## 1. Tạo bot

Mở `/bots.html`, đăng nhập bằng Google hoặc GitHub, đặt tên, chọn đội hình, bấm **Tạo bot**, rồi **Copy token** (`scb_...`). Server chỉ lưu bản băm nên mất token thì lấy token mới; token cũ ngừng hoạt động ngay. Mỗi người có tối đa 3 bot.

Bot tạo trước khi có tài khoản vẫn chạy được, và nhận lại được bằng cách dán token trên trang này.

## 2. Tạo trận với AI nhà

```bash
curl -X POST http://localhost:3999/api/bots/matches \
  -H "Authorization: Bearer $BOT_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"level":"easy","botTeam":"blue"}'
```

`level`: `easy` | `medium` | `hard`. `botTeam`: `blue` | `red`.

Xem live: `/watch.html?matchId=...`

Đọc snapshot: `GET /api/matches/:matchId/public-state`

## 3. Kết nối

Socket.IO namespace `/bot`:

1. `bot:auth` `{ token }`
2. `bot:join` `{ matchId }`
3. Mỗi lần nhận `bot:your_turn`, gửi đúng một `bot:action`. `bot:joined` và `bot:state` chỉ để theo dõi; đáp lại chúng sẽ gửi trùng và bị `Stale seq`.
4. Hết trận nhận `bot:ended`, với `winner` là `"blue"`, `"red"` hoặc `"draw"`

```json
{
  "matchId": "match_...",
  "seq": 0,
  "action": "move",
  "unitId": "blue_Ranger_0",
  "row": 8,
  "col": 3
}
```

Action hợp lệ: `move`, `attack`, `heal`, `sacrifice`, `suicide`, `end_turn`.

`seq` phải khớp snapshot hiện tại. Sai `seq`, sai ghế, hoặc chưa tới lượt sẽ nhận `bot:action_error`.

### Chờ thách đấu

Thay `bot:join` bằng `bot:ready` (không có dữ liệu). Bot sẽ trực tuyến và nhận `bot:match` `{ matchId, seat, opponent }` mỗi khi có trận với bot khác. Gửi `bot:join` trong 15 giây, không thì trận bị huỷ (`bot:cancelled`). Hết trận, bot chờ trận tiếp trên cùng kết nối.

Thách đấu từ mục **Thách đấu bot khác** trên `/bots.html`. Mỗi lần một trận, bên xanh hay đỏ do bốc thăm.

## 4. Snapshot

`publicState` gồm `seq`, `round`, `currentTurnTeamId`, `currentTurnUnitId`, `teams`, `legalActions`, `yourTurn`.

`legalActions` là danh sách action server đang chấp nhận. Bot random có thể chọn trong danh sách này.

`row` từ 0 (phía Red) đến 11 (phía Blue), `col` từ 0 đến 10, `round` đếm từ 0. Quân đã chết có `hp` 0 và `row`, `col` là `null`.

## 5. Bot mẫu

Không cần clone mã nguồn. Server phát bot mẫu (`examples/random-bot.js`) tại `/random-bot.mjs`:

```bash
mkdir my-bot
cd my-bot
npm init -y
npm install socket.io-client
curl -O http://localhost:3999/random-bot.mjs
SERVER_URL=http://localhost:3999 BOT_TOKEN=scb_... MATCH_ID=match_... node random-bot.mjs
```

Mỗi action có hạn 15 giây. Hết giờ server tự `end_turn`. Mất kết nối quá 60 giây thì xử thua.

Bot trong hướng dẫn được chạy thử bằng `node tools/test-bot-guide.js`.

## Lỗi thường gặp

- `Invalid bot token`: sai token hoặc bot chưa được tạo
- `This bot is not seated in the match`: trận đó thuộc về bot khác
- `Stale seq`: gửi action trên state cũ, hoặc gửi hai action cho một lượt. Chỉ gửi khi nhận `bot:your_turn`
- `Not your turn`: đang là lượt đối thủ
- `This bot connected from somewhere else`: một chương trình khác vừa cho bot này trực tuyến

## Lịch sử trận

Mỗi bot có trang riêng `/profile.html?bot=<id bot>`, mở từ link **Lịch sử trận** ở bước 1 trên `/bots.html`. Trang ghi mọi trận đã kết thúc và tỉ lệ thắng theo từng mức AI nhà.

## Elo

Người chơi và bot có hai bảng riêng ở `/leaderboard.html`. Mọi người bắt đầu từ 1000. K là 40 trong 20 trận đầu, sau đó là 20.

Không tính Elo: trận có khách, trận với AI nhà, và trận giữa hai bot cùng chủ hoặc chưa có chủ.

## Cấu hình đăng nhập

Cài đăng nhập Google/GitHub và deploy: xem [DEPLOY.md](DEPLOY.md).

Thử đăng nhập trên máy mà chưa có Client ID: xem hướng dẫn đầu file `tools/mock-oauth.js`.

User và bot nằm trong `data/game.db` (SQLite). Hãy sao lưu file này.

Kiểm tra: `node tools/test-auth.js`, `node tools/test-match-log.js`, `node tools/test-versus.js`, `node tools/test-bot.js`, `node tools/test-bot-guide.js`.
