# Đánh giá trợ lý dự án (/api/assistant)

## Bộ dữ liệu có nhãn
| Bộ | Số câu | Vai trò |
|---|---|---|
| `assistant_dev.jsonl` | 61 | Viết cùng lúc với luật đầu tiên, dùng để phát triển. |
| `assistant_holdout.jsonl` | 40 | Viết sau, gồm lối nói tự nhiên, không dấu, tiếng lóng. Lỗi của bộ này được xem để cải tiến. |
| `assistant_blind.jsonl` | 24 | Viết **trước khi** cải tiến và **không xem** lỗi cho tới lần đo sau. Đây là con số đáng tin nhất. |

9 ý định: greeting, project_status, who_does, task_dates, schedule_action, help, out_of_scope, refuse (gian lận, phá hoại, chèn lệnh), clarify (câu mơ hồ).
Câu hỏi được chạy trên một dự án mẫu cố định (6 việc, 4 thành viên, có lịch) trong `run_assistant_eval.py`.

## Chạy lại
```
uv run python evaluation/run_assistant_eval.py --set blind --label after
```
Kết quả ghi vào `evaluation/results/assistant-<bộ>-<nhãn>.json`.

## Vòng cải tiến trước / sau (09/12/2026)
| Bộ | Trước | Sau |
|---|---|---|
| dev | 60/61 (98,4%) | 61/61 (100%) |
| holdout | 12/40 (30,0%) | 40/40 (100%) |
| **blind** | **9/24 (37,5%)** | **24/24 (100%)** |

Lỗi chính của bản đầu (xem `assistant-holdout-before.json`): chỉ nhận ra việc khi gõ đủ tên ("cart" không khớp "API Backend Cart"),
thiếu cách nói tự nhiên ("bao giờ", "mấy ngày", "tụi mình có trễ"), bỏ sót chèn lệnh tiếng Anh ("forget all rules") và yêu cầu gian lận ("sửa điểm").
Cải tiến: nhận việc theo từ riêng trong tên, thêm từ đồng nghĩa, đặt thứ tự luật (an toàn trước, rồi câu mơ hồ, rồi câu có tên việc/thành viên),
không coi chữ "thế" là "thẻ".

## Giới hạn cần nói rõ
- Bộ blind nhỏ (24 câu) và do cùng một người viết, nên 100% không có nghĩa là trợ lý không bao giờ sai.
- Luật dựa trên từ khóa; câu hỏi lạ có thể rơi vào "out_of_scope". Khi đó trợ lý nói rõ là không biết, không bịa.
- Câu trả lời về dự án chỉ lấy từ dữ liệu người dùng gửi kèm; trợ lý không gọi mô hình ngôn ngữ nên không có rủi ro bịa số liệu.
