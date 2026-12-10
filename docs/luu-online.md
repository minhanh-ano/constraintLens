# Lưu dự án online và chia sẻ

ConstraintLens vẫn tự lưu dự án trong trình duyệt như trước. Khi máy chủ bật lưu online, bạn có thể tạo link để mở cùng một dự án trên nhiều máy. Người có link đều có thể xem và sửa dự án; nếu hai người sửa gần như cùng lúc, ứng dụng báo xung đột để bạn chọn bản cần giữ.

## 1. Tạo cơ sở dữ liệu Neon

1. Mở [neon.tech](https://neon.tech/) và đăng ký hoặc đăng nhập.
2. Chọn **Create project**, đặt tên tùy ý và chọn region **Singapore**.
3. Mở trang kết nối của dự án, chọn **Pooled connection** rồi sao chép connection string. Hãy giữ chuỗi này riêng tư.

## 2. Bật lưu online trên Render

1. Mở dashboard Render, chọn service `constraintlens` rồi vào **Environment**.
2. Thêm ba biến môi trường:

   | Tên | Giá trị |
   | --- | --- |
   | `DATABASE_URL` | Connection string Neon ở bước trên |
   | `SESSION_SECRET` | Chuỗi ngẫu nhiên dài, riêng tư, tối thiểu 32 ký tự |
   | `GOOGLE_CLIENT_ID` | Client ID ở bước 3; có thể để trống nếu chưa cần đăng nhập Google |

3. Chọn **Save**. Sau đó vào **Manual Deploy → Deploy latest commit**. Nếu auto-deploy trước đó không chạy, hãy dùng Manual Deploy.
4. Mở `/api/cloud/status` trên domain Render. Khi `enabled` là `true`, lưu online đã sẵn sàng. Khi chưa cấu hình `DATABASE_URL`, local dùng SQLite; trên Render tính năng này tắt để tránh lưu nhầm dữ liệu tạm.

## 3. Cấu hình đăng nhập Google (không bắt buộc)

1. Mở [Google Cloud Console](https://console.cloud.google.com/) và tạo hoặc chọn project.
2. Vào **Google Auth Platform / OAuth consent screen**. Chọn **External**, điền thông tin ứng dụng và thêm email thử nghiệm ở mục **Test users** khi ứng dụng còn ở chế độ thử nghiệm.
3. Vào **Credentials → Create credentials → OAuth client ID**. Chọn **Web application**.
4. Trong **Authorized JavaScript origins**, thêm domain frontend Vercel (ví dụ `https://ten-du-an.vercel.app`) và `http://localhost:5173` để thử tại máy.
5. Tạo client, sao chép **Client ID** và dán vào biến `GOOGLE_CLIENT_ID` trên Render. Lưu rồi **Manual Deploy** lại service.

Không đưa Client Secret, `SESSION_SECRET` hoặc connection string vào mã nguồn. Ứng dụng chỉ dùng Client ID ở frontend; ID token được máy chủ xác thực với Google.

## 4. Dùng link chia sẻ

1. Mở dự án, chọn **Chia sẻ → Tạo link chia sẻ**.
2. Chọn **Chép link** và gửi link cho nhóm. Dự án sẽ tự đồng bộ sau khi có thay đổi.
3. Muốn mở link trên máy khác, đăng nhập vào ứng dụng nếu cần rồi truy cập link. Nếu máy đó đang có dự án khác, ứng dụng sẽ hỏi trước khi thay thế.
4. Nếu có xung đột, chọn **Tải bản mới nhất** hoặc **Giữ bản của tôi**.
5. **Ngừng đồng bộ trên máy này** chỉ bỏ liên kết ở trình duyệt hiện tại. Đăng nhập Google để xem và xóa dự án do bạn tạo trong mục **Dự án của tôi**.

Nếu máy chủ chưa bật lưu online, dữ liệu vẫn nằm trên trình duyệt này. Để gửi dự án trong trường hợp đó, dùng **Xuất file**.
