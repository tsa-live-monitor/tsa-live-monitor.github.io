# TSA Live Monitor

> **Cảnh báo trước khi dùng:** Trang web này **100% vibe code bằng AI** — chuẩn hàng **AI slop làm cho vui**, **có bug tự chịu** (không bảo hành, không hỗ trợ kỹ thuật, thấy hay thì dùng, lỗi thì F5 hoặc tự sửa nha).

Web theo dõi trực tiếp (**live**) tình trạng **còn trống / đang giữ chỗ / đã hết chỗ** của các điểm thi Đánh giá tư duy (TSA - HUST).

**Vào dùng luôn tại đây:** https://tsa-live-monitor.github.io/live-monitor

> **Cam kết thẳng thắn:** Web **không thu thập dữ liệu cá nhân, không lấy acc, không lưu mật khẩu** — cứ an tâm mà dùng. Toàn bộ source code đều công khai ngay ở trên (HTML/JS thuần, không server trung gian, không tracker/CDN ngoài), cứ đọc code là biết ngay!

---

## Có gì bên trong đống AI slop này?

- **Cập nhật live liên tục** số chỗ đã thanh toán (`paid_count`), đang giữ chỗ chờ thanh toán (`held_count`), và chỗ còn trống thực tế (`available`), kèm biến động `+N / -N` so với lần quét trước.
- **Chu kỳ cập nhật tùy ý**: muốn đặt `0.5` giây, `2` giây, `5` giây hay `60` giây đều được.
  > **Chú ý:** Tốc độ cập nhật nhanh hay chậm phụ thuộc vào mạng nhà bạn.
- **Tự động chọn đợt thi mới nhất** (ưu tiên đợt chính thức đang mở đăng ký, né thi thử), có tùy chọn xem lại các đợt cũ.
- **Ghim điểm thi (`★`) + Âm báo + Web Notification** khi có người nhả chỗ / mở thêm slot.
- **Tự động gia hạn Token (`refresh_token`)** trước khi hết hạn 60 phút, và **tự chuyển sang trang đăng nhập TSA** (`login.html`) khi hết phiên.
- **Popup cấu hình Token** gọn gàng (hỗ trợ dán tay Bearer Token, Refresh Token hoặc kéo-thả file `.har`).
- **Dark Mode / Light Mode** (tự nhận diện theo hệ thống hoặc bấm nút đổi trực tiếp).

---

## Cách chạy

### Cách 1: Vào thẳng web đang chạy sẵn (Nhanh nhất)
Mở trực tiếp: **https://tsa-live-monitor.github.io/live-monitor** (không cần cài đặt gì, trình duyệt gọi thẳng API TSA & Keycloak qua CORS).

### Cách 2: Tự host trên GitHub Pages của bạn
1. Fork / đẩy repo này lên GitHub.
2. Vào **Settings → Pages → Build and deployment**, chọn **Deploy from a branch** (`main` / `/ (root)`).
3. Mở link GitHub Pages của bạn — web tự nhận diện môi trường tĩnh và chạy ngay.

### Cách 3: Chạy trên máy (Local Proxy)
Yêu cầu **Python 3** (không cần cài thêm thư viện ngoài):
- Trên Windows: double-click `start.bat`
- Hoặc chạy terminal:
  ```bash
  python server.py
  ```
Trình duyệt sẽ tự mở tại `http://127.0.0.1:8765`.

---

## Quyền riêng tư & Cam kết không lấy acc
- **Không thu thập dữ liệu, không lấy acc:** Mật khẩu không được lưu ở bất kỳ đâu; khi đăng nhập, trình duyệt gửi thẳng tới cổng xác thực chính thức của TSA (`keycloak.khaothi.online`). Token chỉ lưu cục bộ trong `localStorage` trên chính trình duyệt của bạn.
- **Minh bạch 100%:** Toàn bộ mã nguồn nằm ngay trong repo này, không thư viện/CDN ngoài, có `Content-Security-Policy` giới hạn chỉ kết nối tới `api-hust.khaothi.online` và `keycloak.khaothi.online`. Bạn có thể đọc source code trực tiếp ở trên để kiểm chứng.
- Nếu vẫn muốn an toàn tuyệt đối (không nhập mật khẩu vào web), bạn có thể tự lấy Bearer Token từ `tsa.hust.edu.vn` rồi dán vào popup **Cấu hình Token**, hoặc tải code về tự chạy local bằng `server.py`.

---

## Miễn trừ trách nhiệm
- Dự án làm cho vui để theo dõi chỗ trống nhanh hơn lúc canh slot, **không phải sản phẩm chính thức của ĐHBK Hà Nội (HUST)**.
- Không spam chu kỳ quá thấp nếu không muốn tự làm lag trình duyệt hoặc bị hệ thống gốc chặn rate-limit.
- Nhắc lại lần cuối: **100% AI slop, có bug tự chịu.**
