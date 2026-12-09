# ADR 0001: Giao diện "bàn vẽ lịch" và tự lưu dự án trên trình duyệt

Ngày: 09/12/2026 · Trạng thái: đề xuất (đợt 1 của kế hoạch nâng cấp giao diện)

## Bối cảnh

Rà soát giao diện bằng skill design-critique, accessibility-review và ux-copy (plugin Design của Anthropic) cùng quét axe-core cho thấy:

- Tải lại trang làm mất toàn bộ dự án vì trạng thái chỉ nằm trong bộ nhớ React. Đây là rủi ro lớn khi demo (R6, MVP & tích hợp).
- Thanh dự án dính phía trên cao khoảng 140 px và che tiêu đề cột Kanban khi ứng dụng tự cuộn tới bảng việc.
- Ảnh nền trang trí sau Kanban, gradient xanh tím và nhãn viết hoa giãn chữ cạnh tranh với nội dung chính.
- Có ba kiểu đánh số bước khác nhau (thanh bên 1–3, "BƯỚC x/6", "BƯỚC 1 · CÔNG VIỆC").
- axe-core báo 1 lỗi ARIA (`aria-label` trên phần tử không có vai trò); một số nút chữ chỉ cao 18–20 px.

## Quyết định

1. **Bảng màu và chữ.** Dùng biến CSS trong `frontend/src/index.css`: giấy `#f6f7f9`, mực `#1a2232`, bút chì `#5a6477`, lưới `#e2e6ed`, màu nhấn xanh lục `#0b6e60` (độ tương phản đạt 4.5:1 trên nền nhấn nhạt). Font Be Vietnam Pro tự lưu trữ qua `@fontsource` (không phụ thuộc Google Fonts khi demo offline); mã việc và ngày dùng chữ số đều cột thay cho font monospace.
2. **Thanh dự án một dòng** cao khoảng 68 px: tên dự án, bước tiếp theo kèm nút hành động, trạng thái lưu, Xuất file, Mở file, Hướng dẫn. Tiến độ thiết lập là đường 2 px ở mép dưới. `scroll-padding-top` bằng chiều cao thanh nên mục được cuộn tới không bị che.
3. **Một kiểu đánh số**: thanh bên giữ 1–3; thẻ thiết lập ghi "Bước 1 trên 3: công việc" bằng chữ thường.
4. **Bề mặt phẳng**: bỏ ảnh nền sau Kanban, bỏ gradient ở thẻ mẫu và thẻ chọn cách bắt đầu, không nâng nút khi rê chuột.
5. **Tự lưu** (`frontend/src/persistence.ts`): sau mỗi thay đổi 400 ms, lưu dự án, ngày, báo cáo tiến độ, các lịch đã chấp nhận và bước thiết lập vào `localStorage` (khóa `constraintlens.project.v1`). Lịch đề xuất chưa chấp nhận không được khôi phục để tránh hiển thị kết quả cũ. Nếu ảnh nền tự tải lên làm vượt bộ nhớ, dự án vẫn được lưu nhưng không kèm ảnh. **Xuất/Mở file** dùng cùng định dạng JSON có `format` và `version`, kiểm tra cấu trúc trước khi thay dự án đang mở.

## Hệ quả

- Không cần backend hay cơ sở dữ liệu cho việc lưu; mỗi trình duyệt giữ một dự án. Muốn chuyển máy hoặc gửi cho nhóm thì dùng Xuất file.
- axe-core (WCAG 2.1 AA) trên 4 màn hình: từ 1 lỗi xuống 0 lỗi.
- Ảnh trước/sau: `docs/ui-evidence/dot-1/`.

## Dùng AI và cách kiểm tra

Claude (Claude Code) đề xuất và viết thay đổi. Kiểm tra bằng: `npm run build`, `npm test` (có thêm `tests/persistence.test.mjs`), `uv run --locked python -m unittest discover -s tests`, quét axe-core, và chạy lại cùng một kịch bản Playwright (chọn mẫu → thêm 3 người → chọn ngày → phân công → tính lịch → chấp nhận → Tiến độ → tải lại trang) để so ảnh trước/sau. Nhóm cần đọc lại diff và tự chạy kịch bản trước khi hợp nhất.
