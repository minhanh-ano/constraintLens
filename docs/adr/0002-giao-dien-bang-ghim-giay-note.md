# ADR 0002: Đổi sang giao diện "bảng ghim giấy note"

Ngày: 09/12/2026. Trạng thái: chấp nhận. Thay phần hình thức của ADR 0001 (giữ nguyên tự lưu và xuất/nhập file).

## Bối cảnh
Bản "bàn vẽ lịch" (ADR 0001) bị nhóm đánh giá là "xấu, kiểu AI": thẻ bo tròn giống hệt nhau, nhãn viên thuốc, icon trong ô vuông, ảnh nền tối. Giảng viên cũng chấm việc giao diện thân thiện với người ít rành công nghệ và có sức lôi cuốn.

## Quyết định
Dựng 3 hướng mẫu (docs/ui-evidence/dot-1b/mockups), nhóm chọn hướng C rồi yêu cầu thêm chất hoạt hình:
- Nền bảng ghim chấm nhỏ #e7e1d3; mỗi việc là một tờ giấy note, màu theo thành viên phụ trách (6 màu), việc chưa ai nhận là giấy trắng; ghim đỏ, hơi nghiêng (tắt khi người dùng bật giảm chuyển động).
- Viền mực 2 px và bóng đổ cứng kiểu hoạt hình cho nút, thẻ, bảng.
- Chữ: Baloo 2 cho tiêu đề (tròn, vui), Lexend cho nội dung (thiết kế để dễ đọc). Tự host qua @fontsource.
- Cột Kanban hiển thị "Cần làm / Đang làm / Xong"; giá trị dữ liệu vẫn là To Do / Doing / Done.
- Khối tổng quan nói bằng câu thường ("Còn 2 việc chưa ai nhận.") kèm hướng dẫn bước tiếp; ảnh dự án thành ảnh dán nhỏ.

## Kiểm chứng
axe-core (WCAG 2 A/AA): 0 vi phạm ở màn bắt đầu, chọn mẫu, kế hoạch. `npm run build` đạt; test frontend 77 đạt, 3 test trình duyệt lỗi sẵn từ milestone2 (luồng chọn mẫu cũ); Python unittest đạt.
