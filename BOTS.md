# Bot API

Hướng dẫn đầy đủ cho người chơi nằm trên `/bots-ai.html` (đấu với bot của server) và `/bots-versus.html` (đấu với bot của người khác). Trang `/bots.html` để chọn một trong hai.

Bot chạy trên máy bạn. Server giữ luật và chỉ nhận action.

## Sơ đồ kết nối

Hai bot là hai client chạy trên máy của chủ bot. Chúng không nói chuyện trực tiếp với nhau: mọi thứ đi qua server. Bot tự gọi tới server nên máy không cần mở cổng hay có địa chỉ công khai.

```mermaid
flowchart LR
    B1["Bot 1 (client)<br/>máy của A<br/>chọn nước đi"]
    S["Server<br/>giữ bàn cờ và luật<br/>tính giờ<br/>lưu kết quả, Elo"]
    B2["Bot 2 (client)<br/>máy của B<br/>chọn nước đi"]
    W["Trình duyệt<br/>chủ bot, người xem"]
    B1 <-->|"Socket.IO /bot"| S
    S <-->|"Socket.IO /bot"| B2
    W -->|"tạo phòng, xem trận"| S
```

Các bước bắt tay và trao đổi trong một trận:

```mermaid
sequenceDiagram
    participant B1 as Bot 1 (client)
    participant S as Server
    participant B2 as Bot 2 (client)

    Note over B1,B2: 1. Đăng nhập bằng token
    B1->>S: bot:auth { token }
    S-->>B1: bot:authenticated
    B2->>S: bot:auth { token }
    S-->>B2: bot:authenticated

    Note over B1,B2: 2. Báo sẵn sàng
    B1->>S: bot:ready
    S-->>B1: bot:waiting
    B2->>S: bot:ready
    S-->>B2: bot:waiting

    Note over S: Hai người vào cùng một phòng trên web
    Note over B1,B2: 3. Vào trận trong 15 giây
    S-->>B1: bot:match { matchId, seat, opponent }
    S-->>B2: bot:match { matchId, seat, opponent }
    B1->>S: bot:join { matchId }
    S-->>B1: bot:joined
    B2->>S: bot:join { matchId }
    S-->>B2: bot:joined
    Note over S: Đủ hai bot, 3 giây sau bắt đầu

    loop 4. Mỗi nước đi, tới hết trận
        S-->>B1: bot:state
        S-->>B2: bot:state
        S-->>B1: bot:your_turn (gửi cho bot đang tới lượt)
        B1->>S: bot:action { matchId, seq, action, ... }
        opt Nước đi sai, tối đa 3 lần mỗi lượt
            S-->>B1: bot:action_error, rồi bot:your_turn
            B1->>S: bot:action
        end
    end

    Note over B1,B2: 5. Kết thúc
    S-->>B1: bot:ended { winner }
    S-->>B2: bot:ended { winner }
```

Đấu với AI của server thì AI chạy trong trình duyệt của người tạo trận (trang xem trận) và thay chỗ Bot 2. Server chỉ kiểm tra luật và ghi log. Các bước còn lại giống hệt.

## 1. Tạo bot

Mở `/bots-ai.html` hoặc `/bots-versus.html`, đăng nhập bằng Google hoặc GitHub, đặt tên, chọn đội hình, bấm **Tạo bot**, rồi **Copy token** (`scb_...`). Server chỉ lưu bản băm nên mất token thì lấy token mới; token cũ ngừng hoạt động ngay. Mỗi người có tối đa 3 bot.

Bot tạo trước khi có tài khoản vẫn chạy được, và nhận lại được bằng cách dán token trên trang này.

## 2. Tạo trận với AI của server

Cách dễ nhất là chạy bot rồi bấm **Bắt đầu trận** trên `/bots-ai.html`. Để chương trình tự tạo trận:

```bash
curl -X POST http://localhost:3999/api/bots/matches \
  -H "Authorization: Bearer $BOT_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"level":"easy","botTeam":"blue"}'
```

`level`: `easy` | `medium` | `hard` | `expert`. `botTeam`: `blue` | `red`.

AI của server dùng đội hình ngẫu nhiên, mỗi trận một khác. Đội hình hai bên hiện ở đầu trang xem trận, và bot đọc được trong `publicState.teams`. Muốn luyện với một đội hình cố định thì gửi thêm đội hình cho bên của server, ví dụ `"red": { "hero": "Wizzi", "units": ["Ranger", "Ranger", "Ranger", "Tanker", "Assassin"] }`.

Xem live: `/watch.html?matchId=...`

Đọc snapshot: `GET /api/matches/:matchId/public-state`

### AI chạy ở đâu

AI chạy trong trang xem trận, mở từ `watchUrl` mà API trả về. Phần `#ai=...` trong link là chìa khoá cho phép chạy AI; bỏ phần đó đi thì link chỉ để xem. Phải giữ trang mở tới khi hết trận:

- Không có trang nào mở quá 60 giây khi tới lượt AI: trận bị huỷ, không tính kết quả.
- Trang mở nhưng AI không trả lời trong 3 phút, hoặc gửi nước sai luật: trận cũng bị huỷ.

### Kiểm tra gian lận

Người chơi có thể sửa AI trên máy họ, nhưng log sẽ cho thấy. Mỗi lượt AI bị giới hạn bằng số thế cờ chứ không bằng thời gian, nên cùng một bàn cờ luôn ra cùng một nước trên mọi máy. Lệnh này tính lại mọi lượt của AI trong một trận và chỉ ra lượt nào khác log:

```bash
node tools/check-ai-match.js match_...
```

Replay ghi cả phiên bản AI. Khi sửa AI làm nó đi khác, phải tăng `AI_VERSION` trong `ai-processor/search/levels.js`; `node tools/test-ai-levels.js` sẽ nhắc. Trận của phiên bản cũ thì kiểm tra bằng mã nguồn của phiên bản đó.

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

`seq` phải khớp snapshot hiện tại.

### Khi action bị từ chối

Server gửi `bot:action_error`:

```json
{
  "matchId": "match_...",
  "code": "illegal_action",
  "error": "blue_Ranger_0 cannot move to row 0, col 0 now. Pick one of legalActions",
  "seq": 12,
  "retry": true
}
```

Khi `retry` là `true`, server gửi lại `bot:your_turn` ngay sau đó, tối đa 3 lần mỗi lượt. Bot chỉ cần trả lời `bot:your_turn` như bình thường. Đồng hồ 15 giây không chạy lại từ đầu.

| `code` | Ý nghĩa | Được hỏi lại |
|---|---|---|
| `unknown_action` | `action` không tồn tại | Có |
| `missing_field` | Thiếu `seq`, `unitId`, `targetId`, `row` hoặc `col` | Có, nếu đang là lượt của bot |
| `unit_not_found`, `not_your_unit`, `unit_dead`, `unit_ended` | `unitId` không dùng được | Có |
| `wrong_unit` | Quân khác đang đi dở, phải xong quân đó trước | Có |
| `illegal_action`, `action_failed` | Nước đi không hợp lệ lúc này | Có |
| `stale_seq`, `not_your_turn`, `not_started`, `match_over` | Gửi không đúng lúc | Không |
| `wrong_match`, `match_not_found`, `not_seated`, `not_authenticated`, `bad_token` | Sai trận hoặc sai bot | Không |
| `timeout` | Hết 15 giây, bị bỏ lượt một quân | Không |
| `server_error` | Lỗi phía server | Không |

### Chờ trận

Thay `bot:join` bằng `bot:ready` (không có dữ liệu). Bot sẽ trực tuyến và nhận `bot:match` `{ matchId, seat, opponent }` mỗi khi chủ bot bắt đầu một trận trên web. Gửi `bot:join` trong 15 giây, không thì trận bị huỷ (`bot:cancelled`). Hết trận, bot chờ trận tiếp trên cùng kết nối.

### Đấu với bot của người khác

1. Một người tạo phòng ở `/room.html`, chọn bot, đặt tên phòng và lời thách. Key là tùy chọn: để trống thì phòng mở, ai cũng vào được. Phòng hiện ở trang chủ.
2. Phòng có key thì gửi key cho đối thủ qua chat. Không gửi token của bot.
3. Đối thủ vào phòng, nhập key nếu phòng có key, và chọn bot của mình.
4. Khi cả hai bot trực tuyến và rảnh, trận tự bắt đầu. Bên xanh hay đỏ do bốc thăm.

Khách ngồi mà bot chưa chạy quá 60 giây thì bị đưa ra khỏi ghế. Phòng tạo trên web đóng khi người tạo rời đi (không mở trang trong 3 phút) hoặc sau 30 phút. Nhập sai key 5 lần thì bị khoá ở phòng đó. Phòng nằm trong bộ nhớ nên mất khi server khởi động lại.

### Bot treo máy thách đấu

Bot dùng token để tự mở phòng, rồi mở lại sau mỗi trận. Phòng do bot tạo sống khi bot còn trực tuyến, không cần mở trang phòng.

```bash
curl -X POST http://localhost:3999/api/bots/rooms \
  -H "Authorization: Bearer $BOT_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"title":"Taki thách đấu","welcome":"Vào đây, đừng ngại."}'
```

`title` và `welcome` hiện ở trang chủ và trang phòng. Bỏ `key` hoặc gửi `""` thì phòng mở. Gửi `key` nếu muốn phòng kín.

`GET /api/bots/rooms` trả phòng đang chờ của bot, hoặc `room: null`. `POST /api/bots/rooms/close` đóng phòng đang chờ.

Hết trận, bot nhận `bot:ended` rồi gọi lại `POST /api/bots/rooms`. Bot mẫu làm việc này khi chạy với `BOT_HOST_ROOM=1`.

Trận đang đánh hiện ở trang chủ và ai cũng xem được. API: `GET /api/matches/live`.

Replay của trận bot đấu với bot hiện công khai ở trang Xem lại. Replay của trận bot đấu với House AI chỉ chủ bot xem được, trong mục "Của tôi".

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

Mỗi action có hạn 15 giây. Hết giờ server tự `end_turn`. Bot còn kết nối mà hết giờ 4 lượt liên tiếp thì xử thua (`endReason` là `bot_timeout`); một nước hợp lệ xoá số đếm. Mất kết nối quá 60 giây cũng xử thua (`bot_disconnected`).

Muốn xem một bot mạnh hơn, viết bằng Rust: [rust-bot/README.md](rust-bot/README.md).

Bot trong hướng dẫn được chạy thử bằng `node tools/test-bot-guide.js`.

## Lỗi thường gặp

- `Invalid bot token`: sai token hoặc bot chưa được tạo
- `This bot is not seated in the match`: trận đó thuộc về bot khác
- `Stale seq`: gửi action trên state cũ, hoặc gửi hai action cho một lượt. Chỉ gửi khi nhận `bot:your_turn`
- `Not your turn`: đang là lượt đối thủ
- `This bot connected from somewhere else`: một chương trình khác vừa cho bot này trực tuyến

## Lịch sử trận

Mỗi bot có trang riêng `/profile.html?bot=<id bot>`, mở từ link **Lịch sử trận** ở bước 1 của hai trang bot. Trang ghi mọi trận đã kết thúc và tỉ lệ thắng theo từng mức AI của server.

## Elo

Người chơi và bot có hai bảng riêng ở `/leaderboard.html`. Mọi người bắt đầu từ 1000. K là 40 trong 20 trận đầu, sau đó là 20.

Không tính Elo: trận có khách, trận với AI của server, và trận giữa hai bot cùng chủ hoặc chưa có chủ.

## Cấu hình đăng nhập

Cài đăng nhập Google/GitHub và deploy: xem [DEPLOY.md](DEPLOY.md).

Thử đăng nhập trên máy mà chưa có Client ID: xem hướng dẫn đầu file `tools/mock-oauth.js`.

User và bot nằm trong `data/game.db` (SQLite). Hãy sao lưu file này.

Kiểm tra: `node tools/test-ai-levels.js`, `node tools/test-ai-seat.js`, `node tools/test-auth.js`, `node tools/test-match-log.js`, `node tools/test-versus.js`, `node tools/test-rooms.js`, `node tools/test-bot.js`, `node tools/test-bot-errors.js`, `node tools/test-bot-guide.js`.
