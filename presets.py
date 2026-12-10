"""
Kho dự án mẫu (GET /api/presets).

Mỗi mẫu là một dự án nhóm gần gũi với sinh viên và team nhỏ, viết theo đúng vòng đời dự án:
khởi động -> phân tích -> thiết kế -> làm -> kiểm thử -> báo cáo/bàn giao.
"Nhóm việc" (kanban_stage) chính là giai đoạn của vòng đời, nên bảng việc và biểu đồ lịch
cho thấy dự án đang ở giai đoạn nào.

Mẫu chỉ chứa công việc, thời lượng và thứ tự phụ thuộc; chưa có thành viên.
Người dùng tự thêm người trong nhóm mình ở bước 2. Riêng nút "Xem thử với dự án mẫu"
ở frontend dùng mẫu đầu tiên và tự thêm 4 bạn đã chia việc sẵn (xem DEMO_TEAM trong App.tsx).
"""

from models import KanbanConfig, SchedulingIR, Task


def _project(name: str, stages: list[str], tasks: list[tuple[str, str, int, list[str], str]], *, team: int = 4, wip: int = 2) -> SchedulingIR:
    """Dựng SchedulingIR từ bảng việc gọn: (id, tên, số ngày, làm sau, giai đoạn)."""
    return SchedulingIR(
        project_name=name,
        team_capacity=team,
        kanban_config=KanbanConfig(stages=stages, wip_limits={stage: min(wip, team) for stage in stages}),
        tasks=[
            Task(id=task_id, name=title, duration=days, dependencies=after, kanban_stage=stage)
            for task_id, title, days, after, stage in tasks
        ],
    )


# Khóa (tên mẫu) là chữ hiển thị cho người dùng. Mẫu đầu tiên là dự án demo chính.
DEMO_SCENARIOS: dict[str, SchedulingIR] = {
    "Đồ án môn học": _project(
        "Đồ án: App đặt phòng tự học",
        ["Khởi động", "Phân tích", "Thiết kế", "Lập trình", "Kiểm thử", "Báo cáo"],
        [
            ("T1", "Chốt đề tài và phạm vi với thầy cô", 1, [], "Khởi động"),
            ("T2", "Khảo sát 20 bạn về chuyện tìm phòng học", 3, ["T1"], "Phân tích"),
            ("T3", "Viết yêu cầu và vẽ sơ đồ use case", 2, ["T2"], "Phân tích"),
            ("T4", "Vẽ màn hình (wireframe)", 3, ["T3"], "Thiết kế"),
            ("T5", "Thiết kế cơ sở dữ liệu", 2, ["T3"], "Thiết kế"),
            ("T6", "Code giao diện", 5, ["T4"], "Lập trình"),
            ("T7", "Code xử lý và API", 5, ["T5"], "Lập trình"),
            ("T8", "Ghép giao diện với dữ liệu", 2, ["T6", "T7"], "Lập trình"),
            ("T9", "Kiểm thử và sửa lỗi", 3, ["T8"], "Kiểm thử"),
            ("T10", "Viết báo cáo phần phân tích, thiết kế", 3, ["T4", "T5"], "Báo cáo"),
            ("T11", "Hoàn thiện báo cáo (kết quả, đánh giá)", 2, ["T9", "T10"], "Báo cáo"),
            ("T12", "Làm slide thuyết trình", 2, ["T11"], "Báo cáo"),
            ("T13", "Tập thuyết trình và quay video demo", 1, ["T12"], "Báo cáo"),
        ],
    ),
    "Bài thuyết trình nhóm": _project(
        "Thuyết trình nhóm: Kinh tế tuần hoàn",
        ["Chuẩn bị", "Nội dung", "Thuyết trình"],
        [
            ("T1", "Đọc đề và chia phần cho từng bạn", 1, [], "Chuẩn bị"),
            ("T2", "Tìm tài liệu, số liệu cho phần mình", 2, ["T1"], "Nội dung"),
            ("T3", "Viết nội dung từng phần", 3, ["T2"], "Nội dung"),
            ("T4", "Ghép nội dung và thống nhất ý", 1, ["T3"], "Nội dung"),
            ("T5", "Làm slide", 2, ["T4"], "Thuyết trình"),
            ("T6", "Soạn câu hỏi thầy cô có thể hỏi", 1, ["T4"], "Thuyết trình"),
            ("T7", "Tập thuyết trình, bấm giờ", 1, ["T5", "T6"], "Thuyết trình"),
        ],
    ),
    "Sự kiện câu lạc bộ": _project(
        "Đêm nhạc gây quỹ của CLB",
        ["Lên kế hoạch", "Chuẩn bị", "Truyền thông", "Tổ chức", "Tổng kết"],
        [
            ("T1", "Chốt ý tưởng, ngày diễn và ngân sách", 2, [], "Lên kế hoạch"),
            ("T2", "Xin phép trường và đặt hội trường", 3, ["T1"], "Chuẩn bị"),
            ("T3", "Gọi nhà tài trợ", 5, ["T1"], "Chuẩn bị"),
            ("T4", "Lên kịch bản chương trình", 3, ["T1"], "Lên kế hoạch"),
            ("T5", "Thiết kế poster và vé", 2, ["T4"], "Truyền thông"),
            ("T6", "Đăng bài trên fanpage, nhóm lớp", 6, ["T5"], "Truyền thông"),
            ("T7", "Mở bán vé", 5, ["T2", "T5"], "Truyền thông"),
            ("T8", "Tập các tiết mục", 6, ["T4"], "Chuẩn bị"),
            ("T9", "Thuê âm thanh, ánh sáng", 2, ["T2", "T3"], "Chuẩn bị"),
            ("T10", "Tổng duyệt", 1, ["T8", "T9"], "Tổ chức"),
            ("T11", "Ngày diễn", 1, ["T6", "T7", "T10"], "Tổ chức"),
            ("T12", "Tổng kết, báo cáo thu chi", 2, ["T11"], "Tổng kết"),
        ],
        team=5,
    ),
    "Nghiên cứu khoa học": _project(
        "NCKH: Thói quen tự học của sinh viên năm nhất",
        ["Đề cương", "Thu thập dữ liệu", "Phân tích", "Viết bài", "Báo cáo"],
        [
            ("T1", "Chọn đề tài, tìm thầy cô hướng dẫn", 2, [], "Đề cương"),
            ("T2", "Đọc tài liệu, viết tổng quan", 6, ["T1"], "Đề cương"),
            ("T3", "Viết đề cương nghiên cứu", 3, ["T2"], "Đề cương"),
            ("T4", "Thiết kế bảng hỏi", 2, ["T3"], "Thu thập dữ liệu"),
            ("T5", "Khảo sát thử 10 bạn, sửa bảng hỏi", 2, ["T4"], "Thu thập dữ liệu"),
            ("T6", "Phát khảo sát, thu dữ liệu", 7, ["T5"], "Thu thập dữ liệu"),
            ("T7", "Làm sạch dữ liệu", 2, ["T6"], "Phân tích"),
            ("T8", "Phân tích số liệu", 4, ["T7"], "Phân tích"),
            ("T9", "Viết bài báo cáo", 5, ["T8"], "Viết bài"),
            ("T10", "Chỉnh sửa theo góp ý thầy cô", 3, ["T9"], "Viết bài"),
            ("T11", "Làm poster và slide", 2, ["T10"], "Báo cáo"),
            ("T12", "Báo cáo trước hội đồng", 1, ["T11"], "Báo cáo"),
        ],
        team=3,
    ),
    "App nhỏ cho khách hàng": _project(
        "Web đặt bàn cho quán cà phê",
        ["Yêu cầu", "Thiết kế", "Xây dựng", "Kiểm thử", "Bàn giao"],
        [
            ("T1", "Gặp chủ quán, chốt yêu cầu", 1, [], "Yêu cầu"),
            ("T2", "Viết danh sách tính năng", 2, ["T1"], "Yêu cầu"),
            ("T3", "Thiết kế giao diện", 3, ["T2"], "Thiết kế"),
            ("T4", "Dựng khung dự án và cơ sở dữ liệu", 2, ["T2"], "Thiết kế"),
            ("T5", "Làm trang đặt bàn", 4, ["T3", "T4"], "Xây dựng"),
            ("T6", "Làm trang quản lý cho chủ quán", 4, ["T3", "T4"], "Xây dựng"),
            ("T7", "Gửi email xác nhận đặt bàn", 2, ["T5"], "Xây dựng"),
            ("T8", "Kiểm thử trên điện thoại", 2, ["T6", "T7"], "Kiểm thử"),
            ("T9", "Chủ quán dùng thử, góp ý", 3, ["T8"], "Kiểm thử"),
            ("T10", "Sửa theo góp ý", 3, ["T9"], "Xây dựng"),
            ("T11", "Đưa web lên mạng", 1, ["T10"], "Bàn giao"),
            ("T12", "Viết hướng dẫn sử dụng", 1, ["T10"], "Bàn giao"),
        ],
    ),
}
