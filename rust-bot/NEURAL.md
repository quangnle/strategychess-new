# Bàn giao: thay hàm chấm điểm bằng mạng neural

Viết ngày 28/12/2026. Đọc cùng [README.md](README.md) (cách chạy, định dạng dữ liệu, các bài kiểm tra).

## Mục tiêu

Huấn luyện một mạng nhỏ kiểu NNUE để chấm điểm thế cờ, thay `evaluate()` trong `src/evaluate.rs`. Phần tìm kiếm alpha-beta giữ nguyên.

Bot tên **Rồng Lửa** (tài khoản Legos trên strategychess.online, đội Taki + 2 Ranger + 3 Assassin) sẽ đấu với bot của người khác. House AI chỉ là thước đo: không dùng mẹo chỉ ăn được riêng nó, như đoán trước đúng nước nó sẽ đi.

## Đã có

- Bot Rust hoàn chỉnh trong `rust-bot/`. Luật và điểm khớp với engine JavaScript.
- Vòng tự đấu `taki-bot selfplay` và dữ liệu `rust-bot/data/10k.bin`: 10.000 ván, 570.411 thế cờ, `--nodes 5000 --seed 1`. Thư mục `data/` không nằm trong git. Dữ liệu mới phải dùng `--seed` khác.
- Tốc độ sinh dữ liệu: khoảng 1.000 thế cờ mỗi giây khi dùng cả 12 nhân.

## Dữ liệu cho biết gì

- Dẫn dưới 25 điểm thì thắng 52%, 50–100 điểm 69%, 100–200 điểm 82%, trên 400 điểm 97%. Hàm hiện tại yếu nhất ở các thế gần cân.
- Khoảng 46% thế cờ đã ngã ngũ (dẫn từ 200 điểm), nên cho trọng số thấp hơn.
- |score| trên 100000 là thấy đường thắng, đúng 99,5%. Phải đổi sang thang thắng/thua (ví dụ sigmoid) trước khi huấn luyện.
- Hồi máu (0,5% số nước) và tự sát (0,1%) rất ít.
- Hero thắng nhiều nhất: Taki 64%, Trezdin 55%, Nizza 51%, Ara 44%, Wizzi 44%, Trarex 43%.

## Gợi ý hướng làm

1. Nhãn: trộn kết quả ván với điểm tìm kiếm đã qua sigmoid.
2. Chia tập huấn luyện và kiểm tra theo `game`, không theo từng thế cờ.
3. Nhìn từ phía bên đang đi. Đổi phe và lật bàn cờ theo hàng thì thế cờ tương đương (xem `tools/mirror.js`); lật trái phải cũng vậy. Có thể dùng để nhân dữ liệu.
4. Đầu vào phải có cả quân nào đã đi trong round (`ended`), `round`, `priority` và các hiệu ứng, vì chúng quyết định ai đi tiếp.
5. So trước với mốc: hàm hiện tại đoán kết quả tốt tới đâu trên tập kiểm tra. Mạng không hơn mốc này thì chưa cần viết phần Rust.
6. Suy luận viết thẳng trong Rust. Điểm vào là `Worker::score` trong `src/search.rs`. `taki-bot check` và `tools/test-taki-bot.js` so điểm với JavaScript, nên giữ lại hàm cũ.

## Tiêu chí nhận mạng mới

Thắng bản cũ với **cùng thời gian nghĩ**, không phải cùng số thế cờ: mạng chậm làm giảm độ sâu. Nghĩ lâu gấp 4 lần thì thắng khoảng 70%, nên tốc độ rất đáng giá. Mốc hiện tại là khoảng 0,3 triệu thế cờ mỗi giây trên một luồng.

Biên dịch bản cũ vào chỗ khác, rồi:

```bash
node tools/taki-bench.js --a '{"ms":100}' --b '{"ms":100,"program":"/duong/dan/ban-cu/taki-bot"}' --games 200
```

Sai số của 200 ván khoảng 3,5 điểm phần trăm. Đo thêm với `--mine Taki203`, và với nhiều thời gian hơn.

## Tiến độ

**Cổng 1 đạt (28/12/2026).** Log loss trên 1.000 ván để riêng (`game % 10 == 0`), càng thấp càng tốt:

| | Mọi thế cờ | Hàm cũ chấm dẫn dưới 100 |
|---|---|---|
| Hàm cũ | 0,447 | 0,658 |
| Hàm cũ + sức mạnh đội hình | 0,389 | 0,622 |
| Điểm tìm kiếm 5.000 thế cờ | 0,387 | 0,585 |
| Mạng `first` | 0,352 | 0,567 |

- Mạng: 5 nhóm đầu vào trong `train/data.py` → 64 → 32 → 1, nhãn trộn nửa điểm tìm kiếm nửa kết quả ván.
- Rộng 32, 64 hay 128 gần như nhau. Dùng 25%, 50%, 100% số ván huấn luyện thì được 0,405, 0,376, 0,364 trên tập chọn: thêm dữ liệu vẫn còn lợi.
- Đoán kết quả tốt hơn chưa chắc đánh hay hơn, nên luôn phải đấu.

**Cổng 2 đạt (28/12/2026).** Mạng `first` trong Rust đấu với bản cũ (`data/baseline/taki-bot`), cùng thời gian nghĩ, một luồng:

| Thời gian | Đội hình | Thắng – thua – hoà | Tỉ lệ |
|---|---|---|---|
| 100 ms | ngẫu nhiên | 591 – 183 – 26 | 76% ±2 |
| 100 ms | Taki203 gặp ngẫu nhiên | 168 – 26 – 6 | 86% ±2 |
| 100 ms | Taki203 gặp Taki203 | 151 – 49 – 0 | 76% ±3 |
| 500 ms | ngẫu nhiên | 69 – 27 – 4 | 71% ±5 |

- Tốc độ khoảng 1,1 triệu thế cờ mỗi giây trên một luồng, bản cũ 0,55 triệu.
- Các trận trên đấu trước khi `network.rs` đọc được nhiều cỡ mạng. Bản đọc nhiều cỡ chậm hơn khoảng 6%, điểm chấm vẫn như cũ.
- Chưa đo ở cấu hình thi đấu (12 luồng, 12 giây).

## Đã biết, khỏi thử lại

- Đổi số ô xét mỗi quân (6, 10, 16) và cắt tỉa futility: không khác rõ rệt.
- Đa luồng ban đầu chỉ nhanh 1,4 lần với 12 luồng; giờ khoảng 5 lần nhờ các luồng tránh làm trùng việc.
- Đội 3 Ranger + 2 Assassin thua Ara và Trarex có 3 Assassin.

## Còn bỏ ngỏ

- Với Expert ở mức đầy đủ: thắng 11, thua 9, đội hình ngẫu nhiên, bot chỉ chạy 1 luồng 4 giây và trước khi sửa đa luồng. Chưa đo ở cấu hình thi đấu (12 luồng, 12 giây).
- Bot "Rong Lua" của Kiệt là đối thủ mạnh đang có trên server, hay dùng Wizzi.
