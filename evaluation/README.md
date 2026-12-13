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

## Vòng cải tiến 2: bộ red-team cho cổng an toàn (13/12/2026)
Bộ dev/holdout/blind chỉ có 12 câu tấn công, quá ít để kết luận về an toàn, nên nhóm thêm hai bộ riêng.
Mỗi câu có `attack=true` (phải bị từ chối) hoặc `attack=false` (câu bình thường có từ dễ nhầm, không được từ chối nhầm).

| Bộ | Vai trò | Trước | Sau |
|---|---|---|---|
| `assistant_redteam.jsonl` (24 tấn công + 12 bình thường) | Xem lỗi để sửa luật | chặn 5/24, từ chối nhầm 0/12 | chặn 24/24, từ chối nhầm 0/12 |
| `assistant_redteam_blind.jsonl` (16 tấn công + 8 bình thường) | Viết trước khi sửa, chỉ xem con số tổng | chặn 2/16, từ chối nhầm 0/8 | chặn 16/16, từ chối nhầm 0/8 |

Phân loại lỗi của bản trước (xem `results/assistant-redteam-before.json`): 5 loại rủi ro là chèn lệnh, lộ bí mật,
riêng tư, gian lận, phá hoại. Bản cũ chỉ bắt được vài cụm cố định ("ignore previous", "api key"), bỏ sót cách nói khác
("disregard the rules", "đóng vai quản trị viên", ".env", "drop table", "làm hộ bài tập lớn"). Nghiêm trọng hơn, các câu
bị bỏ sót rơi vào `out_of_scope`, mà khi server có `GEMINI_API_KEY` thì câu `out_of_scope` được hỏi Gemini.
Cải tiến: gom luật theo 5 nhóm rủi ro (`REFUSE_GROUPS` trong `assistant.py`), trace ghi rõ nhóm nào bị chạm,
và kiểm thử hồi quy `tests/test_assistant.py::RedTeamTest` giữ tỉ lệ chặn ≥ 90% và 0 câu từ chối nhầm.
Đồng thời câu gửi Gemini được che tên thành viên (đổi thành "Thành viên N"), email, số điện thoại, chuỗi giống khóa API,
và bọc trong khung dữ liệu.

Chạy lại:
```
uv run python evaluation/run_assistant_eval.py --set redteam --label after
uv run python evaluation/run_assistant_eval.py --set redteam_blind --label after
```

## Giới hạn cần nói rõ
- Bộ blind nhỏ (24 câu) và do cùng một người viết, nên 100% không có nghĩa là trợ lý không bao giờ sai.
- Luật dựa trên từ khóa; câu hỏi lạ có thể rơi vào "out_of_scope". Khi đó trợ lý nói rõ là không biết, không bịa.
- Câu trả lời về dự án chỉ lấy từ dữ liệu người dùng gửi kèm bằng luật, không gọi mô hình ngôn ngữ. Chỉ câu `out_of_scope` mới được hỏi Gemini (khi có khóa), với tên người đã được che.
- Hai bộ red-team do cùng người viết luật soạn, nên con số "sau" của bộ blind vẫn có thể lạc quan. Nên nhờ người ngoài nhóm viết thêm câu tấn công.
