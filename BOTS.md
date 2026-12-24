# Bot API

Hướng dẫn đầy đủ cho người chơi nằm trên `/bots.html`.

Bot chạy trên máy bạn. Server giữ luật và chỉ nhận action.

## 1. Tạo bot

Mở `/bots.html`, đặt tên, bấm **Tạo bot**. Copy token `scb_...`. Token chỉ hiện một lần.

Hoặc:

```bash
curl -X POST http://localhost:3999/api/bots \
  -H 'Content-Type: application/json' \
  -d '{"name":"MyBot"}'
```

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
3. Khi nhận `bot:your_turn` hoặc `bot:joined` với `yourTurn: true`, gửi `bot:action`

```json
{
  "matchId": "match_...",
  "seq": 0,
  "action": "move",
  "unitId": "blue_Ranger",
  "row": 8,
  "col": 3
}
```

Action hợp lệ: `move`, `attack`, `heal`, `sacrifice`, `suicide`, `end_turn`.

`seq` phải khớp snapshot hiện tại. Sai `seq`, sai ghế, hoặc chưa tới lượt sẽ nhận `bot:action_error`.

## 4. Snapshot

`publicState` gồm `seq`, `round`, `currentTurnTeamId`, `currentTurnUnitId`, `teams`, `legalActions`, `yourTurn`.

`legalActions` là danh sách action server đang chấp nhận. Bot random có thể chọn trong danh sách này.

## 5. Bot mẫu

```bash
npm install
BOT_TOKEN=scb_... MATCH_ID=match_... node examples/random-bot.js
```

Mỗi activation có hạn khoảng 15 giây. Hết giờ server tự `end_turn`.

## Lỗi thường gặp

- `Invalid bot token`: sai token hoặc bot chưa được tạo
- `This bot is not seated in the match`: token không thuộc trận đó
- `Stale seq`: gửi action trên state cũ, hãy đọc `bot:state` mới
- `Not your turn`: đang là lượt AI nhà
