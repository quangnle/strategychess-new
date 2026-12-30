# Deploy và cài đăng nhập Google/GitHub

Bản này thêm tài khoản, SQLite và bot có chủ. VPS không cần cài thêm server nào: SQLite là thư viện, đi kèm `npm`.

Cần có:

- Node 20.12 trở lên, trừ bản 21. Kiểm tra bằng `node -v`.
- Quyền vào Google Cloud Console và một tài khoản GitHub để tạo ứng dụng đăng nhập.

Có thể làm phần 2 trước, phần 1 sau. Khi chưa có Client ID, mọi người vẫn chơi được và bot cũ vẫn chạy, nhưng chưa ai đăng nhập hay tạo bot mới được. Có thể chỉ bật một bên: bên nào chưa điền thì nút của bên đó không hiện.

## 1. Tạo ứng dụng đăng nhập

Trang chỉ xin mã tài khoản, không xin email hay hồ sơ.

### Google

1. Mở <https://console.cloud.google.com/>, tạo một project mới, ví dụ `strategychess`.
2. Vào **Menu > Google Auth Platform**. Nếu được hỏi, bấm **Get started** và điền:
   - **App name**: Strategy Chess
   - **User support email** và **Contact information**: email của người quản trị
   - **Audience**: chọn **External**. Đừng chọn Personal, vì sau này không đổi lại được.
3. Vào **Branding**, thêm `strategychess.online` ở **Authorized domains**. Chưa cần tải logo: thêm logo thì Google bắt xác minh.
4. Vào **Clients > Create client**, chọn **Web application**. Thêm vào **Authorized redirect URIs**:

   ```text
   https://strategychess.online/api/auth/google/callback
   https://www.strategychess.online/api/auth/google/callback
   ```

   Bỏ dòng `www` nếu trang không mở bằng `www`. Địa chỉ phải khớp từng ký tự, không có `/` ở cuối. Bỏ trống **Authorized JavaScript origins**.
5. Chép **Client ID** và **Client secret** ngay. Google chỉ cho xem secret một lần. Nếu lỡ mất, bấm **Add secret** để tạo cái mới.
6. Không cần thêm quyền nào ở **Data Access**. Trang chỉ dùng `openid`.
7. Vào **Audience**, bấm **Publish app** để chuyển sang **In production**. Bước này Google có thể đòi link trang chủ và chính sách bảo mật. Nếu chưa có, cứ để **Testing**: theo tài liệu Google, ứng dụng chỉ xin `openid` thì ai cũng đăng nhập được, không cần thêm vào danh sách người thử.

Google có thể mất từ 5 phút đến vài giờ để nhận địa chỉ callback mới.

### GitHub

1. Vào **ảnh đại diện > Settings > Developer settings > OAuth apps > New OAuth App**. Chọn đúng **OAuth apps**, không phải GitHub Apps.
2. Điền:
   - **Application name**: Strategy Chess
   - **Homepage URL**: `https://strategychess.online`
   - **Authorization callback URL**: `https://strategychess.online/api/auth/github/callback`
   - Không bật **Enable Device Flow**. Mục **Expire user access tokens** để thế nào cũng được.
3. Bấm **Register application**.
4. Chép **Client ID**, rồi bấm **Generate a new client secret** và chép ngay secret đó.

Địa chỉ `www` không cần khai riêng, vì GitHub chấp nhận tên miền con của callback.

## 2. Deploy

Chạy trong thư mục của game trên VPS.

1. Ghi lại phiên bản đang chạy để quay lui khi cần:

   ```bash
   git rev-parse HEAD
   ```

2. Sao lưu dữ liệu:

   ```bash
   cp -a data ../strategychess-data-backup
   ```

3. Lấy code mới:

   ```bash
   git pull
   ```

4. Cài thư viện:

   ```bash
   npm ci --omit=dev
   ```

   Nếu `better-sqlite3` báo phải biên dịch, máy thiếu bộ công cụ build. Trên Ubuntu/Debian: `sudo apt install build-essential python3`, rồi chạy lại lệnh trên.

5. Tạo file cấu hình, chỉ chủ file đọc được:

   ```bash
   install -m 600 .env.example .env
   ```

   Mở `.env` và điền bốn giá trị đã chép ở phần 1:

   ```text
   GOOGLE_CLIENT_ID=
   GOOGLE_CLIENT_SECRET=
   GITHUB_CLIENT_ID=
   GITHUB_CLIENT_SECRET=
   ```

   Nếu VPS đã có `.env` thì đừng chạy lệnh trên, chỉ thêm bốn dòng này. File phải thuộc về user chạy game, và user đó phải ghi được vào thư mục `data`.

6. Khởi động lại game theo cách đang dùng (`pm2 restart ...`, `systemctl restart ...`). Các trận đang chơi sẽ mất, nên chọn lúc vắng người. Mỗi lần sửa `.env` cũng phải khởi động lại.

Lần chạy đầu, game tự tạo `data/game.db` và nhập bot cũ từ `data/bots.json`. Log có dòng `Imported ... bots`. File `bots.json` được giữ nguyên.

Cấu hình nginx không cần đổi nếu PvP đang chạy tốt.

Không bao giờ đặt `OAUTH_MOCK_ORIGIN` trên VPS. Biến đó chỉ để thử trên máy cá nhân; bật nó thì ai cũng đăng nhập được thành bất kỳ ai.

## 3. Kiểm tra

1. Server đang chạy, phải thấy `"status":"OK"`:

   ```bash
   curl -s https://strategychess.online/api/health
   ```

2. Đăng nhập đã bật, phải thấy địa chỉ `accounts.google.com`:

   ```bash
   curl -si https://strategychess.online/api/auth/google/start | grep -i ^location
   ```

   Phần `redirect_uri=` trong kết quả là callback đã mã hoá (`%3A` là `:`, `%2F` là `/`). Nó phải khớp với địa chỉ đã khai. Làm tương tự với `github`, sẽ thấy `github.com`.

3. Trên trình duyệt:
   - Đăng nhập bằng Google, chọn tên hiển thị.
   - Bấm vào tên mình, bấm **Liên kết** ở GitHub.
   - Đăng xuất, đăng nhập lại bằng GitHub: phải vào đúng tài khoản đó.
   - Mở trang Bots và tạo một bot.
   - Chơi thử một trận PvP với một cửa sổ ẩn danh, tải lại trang giữa trận.

## 4. Trang quản trị

Trang `/admin.html` xem và huỷ trận đang đánh, xem trận đã xong, khoá người chơi, xoá bot. Tài khoản admin tách riêng với tài khoản người chơi và chỉ tạo được từ dòng lệnh, trên máy có `data/game.db`:

```bash
node --env-file-if-exists=.env tools/set-admin.js Legos
```

Lệnh hỏi mật khẩu và không hiện ra khi gõ. Mật khẩu cần ít nhất 8 ký tự, server chỉ lưu bản băm. Chạy lại lệnh để đổi mật khẩu; mọi phiên admin đang mở sẽ bị đăng xuất. Không cần khởi động lại game.

Mọi thao tác huỷ, khoá, xoá đều được ghi vào log, dòng bắt đầu bằng `[admin]`.

Timeout và nước bị từ chối sau hạn giờ của trận bot đấu với bot nằm ở `GET /api/admin/incidents` (thêm `?matchId=match_...` để lọc một trận). Cùng nội dung cũng được ghi vào `data/bot-incidents.jsonl` và dòng `[bot-incident]` trên log server.

## 5. Lỗi hay gặp

| Hiện tượng | Cách xử lý |
| --- | --- |
| Google báo `redirect_uri_mismatch` | Địa chỉ ở bước kiểm tra 2 chưa được khai, hoặc vừa khai và Google chưa cập nhật |
| GitHub báo `redirect_uri` không khớp | Sửa **Authorization callback URL** cho đúng |
| Trang báo "Đăng nhập chưa được bật" | Thiếu ID hoặc secret trong `.env`, hoặc chưa khởi động lại |
| Trang báo "Không đăng nhập được" | Thường do secret sai. Xem dòng `login failed` trong log |
| Trang báo "Lần đăng nhập này đã hết hạn" | Để quá 10 phút, hoặc trình duyệt chặn cookie. Thử lại |
| Callback hiện `http://` thay vì `https://` | Thêm `PUBLIC_ORIGIN=https://strategychess.online` vào `.env` rồi khởi động lại |
| Google chặn khi mở link từ Facebook hoặc Zalo | Mở trang bằng Chrome hoặc Safari |

## 5. Sao lưu và quay lui

Tài khoản, bot và lịch sử trận nằm hết trong `data/game.db`. Timeout của trận bot đấu với bot được ghi thêm vào `data/bot-incidents.jsonl`, mỗi dòng một sự kiện, kèm thời gian đồng hồ đã chạy. Khi sao lưu, dừng game rồi chép cả thư mục `data`. Các file này không nằm trong git.

Quay lui: `git checkout <mã đã ghi ở bước 1>`, `npm ci --omit=dev`, rồi khởi động lại. Bản cũ đọc `data/bots.json`, nên bot tạo sau khi nâng cấp sẽ không có ở bản cũ. Muốn nâng cấp lại thì `git checkout main`; `data/game.db` vẫn còn nguyên.

Giữ `.env` riêng tư: không gửi qua chat, không commit. Nếu lộ secret, tạo secret mới trên Google hoặc GitHub, sửa `.env`, khởi động lại, rồi xoá secret cũ.
