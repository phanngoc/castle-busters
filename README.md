# 🏰 Castle Busters

Game bắn phá lâu đài trên trình duyệt — đấu máy (chiến dịch 20 màn) hoặc **Đấu Online 1v1 realtime**
với người thật, canvas thuần, không dependency.
Lấy cảm hứng từ thể loại castle-battle: triển quân đánh giáp lá cà + bắn pháo vòng cung
phá tường gạch. Toàn bộ hình học, vật lý và AI viết bằng code, không import asset ngoài.

**Chơi thử: https://castle.bomclaw.org**

## Luật
- Vòng đấu **60 giây**, ai còn nhiều HP lâu đài hơn thì thắng. HP = số viên gạch còn lại.
- **Năng lượng** hồi ~1,05/giây, tối đa 10 — dùng để triển quân.
- 6 loại quân: Kỵ binh 🐎 · Kiếm sĩ 🛡️ · Cung thủ 🏹 · Pháo thủ 💣 · Khổng lồ 🪓 · Đặc công ⛏️ (giá 2–5 năng lượng); mang 4 loại vào trận.
- **Pháo** bắn theo quỹ đạo vòng cung chịu trọng lực, phá gạch trực tiếp. Đạn tròn hồi 0,9s; đạn chùm 1,4s; bom phá 1,7s.
- Combo tính điểm giữ được trong 2,6 giây.

## Đấu trường · Trang bị · Khinh khí cầu (04/12/2026)
Học cách tựa game cùng thể loại tổ chức tiến trình (bài hướng dẫn trên sforum: trang bị có giới hạn ô,
mở quân theo cấp đấu trường, lâu đài nhiều chủ đề, hiệu ứng ngẫu nhiên giữa trận). Toàn bộ hình vẽ đều tự làm bằng code.
- **5 đấu trường**, mỗi 4 màn đổi một vùng: Đồng Cỏ → Sa Mạc Đỏ → Băng Nguyên → Rừng Tre → Núi Lửa. Mỗi vùng
  có phông nền, hạt môi trường (phấn hoa, bụi cát, tuyết, lá tre, tàn lửa), chất liệu lâu đài địch và **đội hình AI** riêng (`rules.js ARENAS`).
- **⚔️ Trang bị** (`loadout.js`): mang **4 trong 6 loại quân** + **1 loại đạn pháo** + giao diện lâu đài.
  Khổng lồ mở ở màn 3, Đặc công ở màn 5; Đạn chùm (3 viên toả rộng) ở màn 4, Bom phá (nổ lan, trúng cả lính) ở màn 7.
  Hai giao diện thưởng (không bán) là Sa Thạch (màn 9) và Hắc Thạch (màn 20). Thứ vừa mở khoá được báo ở màn kết.
- **🎈 Khinh khí cầu tiếp tế** bay ngang trời mỗi ~16s. Bên nào bắn trúng trước thì nhận quà: 💣 3 phát đạn lớn
  (nổ ×1.6), ⚡ +4 năng lượng, hoặc 🧱 sửa 3 gạch. AI cũng tranh quà, càng lên màn cao càng hay tranh. Không xuất hiện trong hiệp phụ.
- Online 1v1 giữ luật cổ điển (5 quân, đạn tròn, không có khinh khí cầu); chỉ đổi phần nhìn.

### Độ khó (v2, 31/12/2026)
AI khó hơn nhờ chơi giỏi hơn, không thêm năng lượng/máu và không bắn nhanh hơn hồi đại bác của người chơi:
- `R.campaignSkill(màn, phong độ)`: nền 0.12 → 1.0 (cong 0.7), màn cuối mỗi đấu trường là 👑 trùm (+0.10), màn đầu vùng mới −0.04.
- Phong độ −4..+3 (`R.nextForm`): thắng mà lâu đài còn ≥ 70% ⇒ +1; thua ⇒ −1. Mỗi nấc 0.07 tay nghề, màn kết nói rõ.
- `R.aiTuning`: nhịp bắn/ra quân, độ lệch ngắm, và xác suất để dành năng lượng cho quân mạnh (trước đây AI chỉ xả quân rẻ).
- Đấu Chuẩn: AI cố định `R.STANDARD_AI` cho mọi người chơi, để điểm bảng so được.

Đo: `node test/difficulty.js` (4 trình độ bot × 20 màn + cả chiến dịch, ~30 giây); so bản khác bằng `ROOT=<thư mục>`.
Mục tiêu: người chơi trung bình ~100% ở màn 1–2, ~70% ở màn 8–12, 25–45% ở màn 20 khi phong độ 0, và qua màn 20 sau 2–4 lần thử.
Ba loại đạn ngang nhau trong nhiễu ±4/30 trận, nên chúng là lựa chọn lối chơi chứ không phải nâng cấp sức mạnh.

## Hình: `castle-art.js`
Phong cách flat-vector, viền mực `#1d1626` giống `sprites.js`, sáng trên-trái (`art.json`).
- Gạch được render thành tile một lần cho mỗi bộ (chất liệu, biến thể, hàng chẵn/lẻ, mức nứt). Gạch xây so le, nứt dần khi mất máu, mẻ góc khi sắp vỡ.
- Viền ngoài cả khối = hình chữ nhật mực nở 1.5px vẽ trước mỗi viên. Răng cưa trên đỉnh, mép vỡ lởm chởm khi mất viên đỉnh.
  Tháp giữa có mái nhọn + cờ bay; khi mất đỉnh, mái rơi xuống. Có cổng gỗ, cửa sổ (sáng đèn ở Núi Lửa), lỗ châu mai, cờ treo,
  đống đổ nát dưới chân cột. Tiền đồn có nẹp sắt và sàn gỗ cho lính gác.
- Đại bác đặt trên giàn gỗ, chân giàn bám tới đỉnh gạch bên dưới. Nòng giật lùi và có lửa đầu nòng khi bắn; vòng vàng quanh pháo hiện thời gian nạp đạn.
- Chỉ VẼ: không đổi số gạch, hitbox hay luật. Skin/chất liệu: `default, ice, redstone, bamboo, sandstone, obsidian`.

## Đấu Online 1v1
- Bấm **⚔️ ĐẤU ONLINE** → platform tự ghép với người đang chờ (lệnh `quick` của gateway); chưa có ai thì
  tạo phòng và chờ. Có **link mời** (`?room=XXXX`) để rủ bạn bè vào thẳng phòng.
- **Server-authoritative 30Hz**: `sim.js` (mô phỏng thuần, thế giới cố định 400×720) chạy trong room module
  `server/room.js` trên platform. Client chỉ gửi lệnh (`deploy`, `fire`) và vẽ state.
- Mỗi người luôn thấy lâu đài mình bên trái: ghế `R` được lật toạ độ ở client.
- Công bằng: mọi quân hai bên cấp chuẩn 5; sát thương và di chuyển của lính áp dụng *sau* khi mọi lính
  đã hành động trong tick (không bên nào được lợi vì thứ tự duyệt mảng). Hoà tuyệt đối = hoà.
- Rớt mạng: giữ chỗ 15s rồi xử thua. Hết trận: cả hai bấm **Đấu lại** để chơi tiếp cùng phòng.
- Đạn/tên không nằm trong state: chỉ gửi sự kiện bắn (vị trí + vận tốc) và nổ — client tự bay mượt 60fps.

Sửa `rules.js`/`sim.js` thì build lại room module: `node server/build-room.js`.

## Lính dạng sprite
`sprites.js` vẽ 5 loại lính bằng code (rig khớp xoay): bước đi, vung đòn theo từng loại (chém, đâm thương,
giương cung, ném bom, bổ rìu), nháy khi trúng đòn, ngã khi chết. Thẻ bài dùng chính sprite đó, chạy hoạt ảnh.
Xem trước: mở `test/sprites-preview.html`.

## Chạy
```bash
node server.js        # mặc định PORT=8789, HOST=127.0.0.1
```
Mở `http://127.0.0.1:8789` — hoặc mở thẳng `index.html`, không cần server.

## Cấu trúc
| File | Vai trò |
|---|---|
| `game.js` | Engine đấu máy (vật lý, AI, tính điểm) + render + client Đấu Online |
| `sim.js` | Mô phỏng PvP thuần (server + test) |
| `sprites.js` | Sprite lính có hoạt ảnh |
| `castle-art.js` | Lâu đài, đại bác, phông nền đấu trường (chỉ vẽ) |
| `loadout.js` | Màn ⚔️ Trang bị + diorama ở màn bắt đầu |
| `server/room.part.js` | Room module: vòng đời trận online; `build-room.js` ghép thành `server/room.js` |
| `index.html` | UI portrait tiếng Việt, tối ưu cảm ứng |
| `server.js` | Static file server zero-dependency |

## Ghi chú cân bằng
`CANNON_DMG` **phải ≥ `BRICK_HP`**. HP lâu đài tính bằng số gạch, nên nếu sát thương mỗi phát
thấp hơn máu một viên gạch thì bắn cả trận HP vẫn không giảm.

## License
MIT

## Kết nối platform Arcade

Game dùng [arcade-platform](https://github.com/phanngoc/arcade-platform) cho save
đồng bộ nhiều máy và bảng xếp hạng. **Platform là bổ sung, không phải phụ thuộc** —
platform chết thì game vẫn chơi được y như cũ bằng `localStorage`.

| File | Vai trò |
|---|---|
| `arcade.toml` | Manifest: mode `offline` + `rooms = true` (có phòng realtime), `save` + bảng `daily`/`alltime` |
| `vendor/arcade.js` | SDK bản IIFE (1,7KB gzip) — nạp bằng `<script src>`, không cần npm |
| `arcade-bridge.js` | Nối game với SDK; mọi lời gọi đều nuốt lỗi |

Khi platform trả save về, `__arcadeApplyRemote` lấy giá trị **tốt hơn** giữa local và
remote thay vì ghi đè mù — chơi offline một lúc rồi online lại thì tiến độ offline
không bị mất.
