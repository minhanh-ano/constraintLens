# ADR 0003: Trợ lý dự án định tuyến bằng luật, có trace và bộ đánh giá

Ngày: 09/12/2026. Trạng thái: chấp nhận.

## Bối cảnh
Đề bài yêu cầu định tuyến/fallback (R5) và vòng đánh giá trước/sau (R8). Trước đây khả năng trả lời nằm rải rác (trợ giúp, giải thích lịch, lập kế hoạch).

## Quyết định
- Thêm `POST /api/assistant` (assistant.py). Thứ tự: an toàn -> câu mơ hồ -> câu có tên việc/thành viên -> xếp lịch -> trợ giúp -> tình hình -> ngoài phạm vi.
- Trả lời từ dữ liệu dự án gửi kèm; câu hỏi cách dùng chuyển sang bộ trợ giúp đã có. Không gọi Gemini, nên chạy được khi không có khóa và không bịa số.
- Mỗi câu trả lời có `trace` ("Vì sao mình trả lời vậy?") và nút hành động dẫn tới đúng chỗ trong app.
- `/api/solve` có `trace` 3 bước (kiểm tra -> CP-SAT -> kiểm chứng độc lập) và ghi một dòng log JSON mỗi lần chạy.

## Kiểm chứng
Xem evaluation/README.md: bộ blind 37,5% -> 100%. tests/test_assistant.py giữ ngưỡng >= 90% trên cả ba bộ.
