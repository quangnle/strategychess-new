# Taki bot

Bot viết bằng Rust cho Strategy Chess: tìm kiếm alpha-beta trên nhiều luồng, Bot không giả định đối thủ là ai, chỉ giả định đối thủ đi nước mạnh nhất. Thế cờ được chấm bằng một mạng neural nhỏ, nhúng sẵn trong chương trình (`network.bin`).

## Chạy

Cần Rust (<https://rustup.rs>). Tạo bot trên `/bots-ai.html` hoặc `/bots-versus.html`, chọn hero **Taki** và lính theo mục Đội hình bên dưới, copy token, rồi:

```bash
cargo build --release --manifest-path rust-bot/Cargo.toml
```

```bash
SERVER_URL=http://localhost:3999 BOT_TOKEN=scb_... rust-bot/target/release/taki-bot
```

Bot chờ và chơi mọi trận bạn bắt đầu trên web, tới khi bấm Ctrl+C.

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `SERVER_URL` | `http://localhost:3999` | Địa chỉ server, `http` hoặc `https` |
| `BOT_TOKEN` | bắt buộc | Token của bot |
| `MATCH_ID` | trống | Chỉ chơi trận này rồi thoát |
| `THINK_SECONDS` | 12 | Thời gian nghĩ mỗi lượt. Server cho 15 giây |
| `THREADS` | số nhân CPU | Số luồng tìm kiếm |
| `TAKI_NETWORK` | trống | File `.bin` của mạng khác, dùng thay mạng có sẵn |

Bot chơi được mọi đội hình, vì đội hình được chọn trên web chứ không nằm trong code.

## Đội hình

Nên dùng **Taki + 2 Ranger + 3 Assassin**. Tỉ lệ thắng khi hai bên cùng dùng bot này, 30 ván mỗi cặp (sai số khoảng 9 điểm):

| | Ara, 2 Ranger, 3 Assassin | Ara, 3 Ranger, 2 Assassin | Trarex, 2 Ranger, 3 Assassin |
|---|---|---|---|
| **Taki, 2 Ranger, 3 Assassin** | 60% | 70% | 60% |
| Taki, 3 Ranger, 2 Assassin | 23% | 70% | 33% |
| Taki, 1 Ranger, 4 Assassin | 53% | 73% | 53% |

Đo với 80 mili giây mỗi lượt. Có thêm Tanker thì yếu đi rõ rệt.

## Tự đấu lấy dữ liệu

Bot tự đấu trên mọi nhân CPU và ghi từng thế cờ, để sau này huấn luyện mạng neural:

```bash
mkdir -p rust-bot/data && rust-bot/target/release/taki-bot selfplay --games 100000 --out rust-bot/data/1.bin
```

| Tuỳ chọn | Mặc định | Ý nghĩa |
|---|---|---|
| `--out` | bắt buộc | File sẽ ghi. Không ghi đè file đã có |
| `--games` | 1000 | Số ván |
| `--nodes` | 5000 | Số thế cờ xét mỗi lượt. Nhiều hơn thì điểm chính xác hơn nhưng chậm hơn |
| `--seed` | 1 | Cùng số thì ra cùng các ván. Muốn thêm dữ liệu mới thì đổi số và đổi file |
| `--jobs` | số nhân CPU | Số ván chạy cùng lúc |
| `--resume` | tắt | Chạy tiếp file còn dở. Các tuỳ chọn khác phải giữ nguyên |

Bấm Ctrl+C lúc nào cũng được, các ván đã xong vẫn còn trong file. Đội hình hai bên ngẫu nhiên, nghiêng về các đội có nhiều nhất một Tanker. Mỗi ván mở đầu bằng 4 đến 12 lượt ngẫu nhiên, không được ghi lại.

Muốn chạy trên máy Windows thì tạo gói `data/taki-selfplay-windows.zip`, mang sang đó giải nén chỉnh số ván trong `CAU-HINH.txt` rồi bấm đúp `CHAY.bat`. Gói chứa mạng đang nằm trong `network.bin`:

```bash
rust-bot/pack-windows.sh
```

Mỗi thế cờ là 80 byte, số nhiều byte ghi theo little-endian. Quân 0–6 của xanh, 7–13 của đỏ: hero, năm lính, Base.

```python
import numpy as np
board = np.dtype([
    ('kind', 'u1', 14),       # 0 Base, 1 Ranger, 2 Tanker, 3 Assassin, 4 Trezdin, 5 Trarex, 6 Taki, 7 Ara, 8 Nizza, 9 Wizzi
    ('cell', 'u1', 14),       # hàng * 11 + cột, 255 là đã chết
    ('hp', 'u1', 14),
    ('condition', 'u1', 14),  # bit 0 Adjacent Penalty, bit 1-2 số round Lock, bit 3-4 số round Dash, bit 5 đã Berserk
    ('ended', '<u2'),         # bit i: quân i đã đi trong round này
    ('round', 'u1'), ('priority', 'u1'), ('current', 'u1'),  # 0 xanh, 1 đỏ
    ('result', 'i1'),         # 1 xanh thắng, -1 đỏ thắng, 0 hoà
    ('turn', '<u2'),
    ('score', '<f4'),         # điểm tìm kiếm, dương là xanh hơn. Trên 100000 là thấy đường thắng chắc
    ('move', '<u4'),          # nước đã chọn: quân (4 bit), ô (8), hành động (3), mục tiêu (4)
    ('game', '<u8'),
])
data = np.fromfile('rust-bot/data/1.bin', board)
```

Khi chia tập huấn luyện và tập kiểm tra, hãy chia theo `game`, vì các thế cờ trong một ván rất giống nhau.

## Mã nguồn

| File | Nội dung |
|---|---|
| `board.rs` | Khoảng cách, tập ô dạng bit |
| `state.rs` | Luật chơi |
| `moves.rs` | Các lượt đáng xét |
| `network.rs` | Chấm điểm thế cờ bằng mạng neural |
| `evaluate.rs` | Hàm chấm điểm cũ, giống AI của server. House AI và các bài kiểm tra còn dùng |
| `search.rs`, `table.rs` | Tìm kiếm, bảng nhớ dùng chung giữa các luồng |
| `play.rs`, `socket.rs` | Chơi trên server |
| `selfplay.rs` | Tự đấu lấy dữ liệu |
| `house.rs` | House AI viết lại bằng Rust, chỉ để đấu thử |
| `engine.rs`, `check.rs` | Cho các công cụ bên dưới |

Khi sửa luật trong `core-logic/` thì phải sửa cả `state.rs`. Khi đổi cách chơi của House AI (tăng `AI_VERSION`) thì phải sửa cả `house.rs`.

## Kiểm tra

```bash
node tools/test-taki-bot.js
```

So luật, điểm và danh sách lượt đi với engine JavaScript trên các ván ngẫu nhiên.

```bash
node tools/test-taki-online.js
```

Chơi trận thật trên server tạm, có ngắt kết nối giữa trận.

```bash
node tools/test-taki-data.js
```

Phát lại dữ liệu tự đấu bằng luật JavaScript.

```bash
node tools/test-house-rust.js
```

So House AI bản Rust với bản JavaScript: nước đi, điểm, độ sâu và số thế cờ phải giống hệt.

```bash
node tools/taki-bench.js --a '{"ms":300}' --b '{"house":"easy"}' --games 40
```

Đo sức giữa hai cấu hình, hai bản build hoặc hai đội hình. `house` chạy bản Rust, nhanh hơn khoảng 10 lần; thêm `"js":true` để dùng bản JavaScript.

## Huấn luyện mạng

```bash
/usr/bin/python3 -m venv rust-bot/.venv && rust-bot/.venv/bin/pip install torch==2.8.0 numpy==2.0.2
```

Chạy trong `rust-bot/`. Cần `data/10k.bin` và bản build.

| Lệnh | Việc |
|---|---|
| `.venv/bin/python train/static_scores.py` | Chấm `10k.bin` bằng hàm cũ để làm mốc |
| `.venv/bin/python train/train.py --name thu1 --layers 64,32` | Huấn luyện, ghi ra `data/networks/thu1.*`. Thêm `--help` để xem mọi thông số |
| `.venv/bin/python train/gate.py --name thu1 --part choose` | So với mốc trên các ván dùng để chọn cấu hình |
| `.venv/bin/python train/compare.py --name thu1` | Kiểm tra Rust và Python trả lời giống nhau |
| `.venv/bin/python train/export.py --name thu1 --out network.bin` | Đưa mạng vào bot. Sau đó phải build lại |

Bỏ `--part choose` thì chấm trên tập cuối. Chỉ làm vậy khi đã chọn xong cấu hình.

## App Taki Lab

App Electron trong `app/`: huấn luyện nhiều lần và xem biểu đồ, đấu với House AI hoặc mạng khác, giữ bản tốt nhất. Cần môi trường Python và bản build ở trên.

```bash
npm install --prefix rust-bot/app
```

```bash
npm start --prefix rust-bot/app
```

- Các việc xếp hàng và chạy lần lượt, vì mỗi việc dùng gần hết CPU.
- Một mạng chỉ thay bản tốt nhất khi thắng nó trong trận từ 100 ván, cùng thời gian nghĩ, đội hình ngẫu nhiên, và tỉ lệ thắng trên 50% quá hai lần sai số.
- Bản tốt nhất trong app chưa tự vào bot: chạy `export.py` như trên, hoặc đặt `TAKI_NETWORK`.
- Mạng nằm trong `data/networks/`, lịch sử đấu trong `data/lab.json`. Cả hai không nằm trong git.
- Kiểm tra: `npm test --prefix rust-bot/app`, khoảng một phút.

Đóng gói thành app mở từ Finder, có sẵn bot, PyTorch, `10k.bin` và bản mạng tốt nhất (khoảng 750 MB, chỉ cho Mac chip Apple):

```bash
npm run pack --prefix rust-bot/app
```

App nằm ở `rust-bot/app/dist/Taki Lab-darwin-arm64/`. Nó giữ dữ liệu riêng trong `~/Library/Application Support/Taki Lab/data`, không dùng chung với `rust-bot/data`. Máy khác cần Command Line Tools của Apple (`xcode-select --install`), và macOS sẽ cảnh báo vì app chưa ký bằng tài khoản Apple Developer.
