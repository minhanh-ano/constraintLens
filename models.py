from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from typing import List, Dict, Literal

from project_calendar import CalendarDate


KanbanStatus = Literal["To Do", "Doing", "Done"]


def canonical_dependency_ids(dependencies: list[str]) -> list[str]:
    """Copy validated prerequisite IDs, keeping the first occurrence of each edge."""
    return list(dict.fromkeys(dependencies))


def canonical_tags(tags: list[str]) -> list[str]:
    """Chuẩn hóa danh sách kỹ năng/vai trò: loại khoảng trắng thừa và trùng lặp."""
    seen: set[str] = set()
    cleaned: list[str] = []
    for raw in tags:
        tag = raw.strip()
        key = tag.casefold()
        if tag and key not in seen:
            seen.add(key)
            cleaned.append(tag)
    return cleaned


class DateRange(BaseModel):
    start_date: CalendarDate = Field(description="Ngày bắt đầu nghỉ/bận (tính cả ngày này)")
    end_date: CalendarDate = Field(description="Ngày kết thúc nghỉ/bận (tính cả ngày này)")
    note: str = Field(default="", description="Ghi chú ngắn (VD: Bận thi cuối kỳ)")

    @model_validator(mode="after")
    def validate_order(self) -> "DateRange":
        if self.end_date < self.start_date:
            raise ValueError("Ngày kết thúc khoảng bận không được trước ngày bắt đầu.")
        return self


class WorkCalendarConfig(BaseModel):
    exclude_weekends: bool = Field(default=False, description="Bỏ qua Thứ 7 và Chủ nhật khi xếp lịch")
    holidays: List[CalendarDate] = Field(default_factory=list, description="Danh sách ngày nghỉ lễ chung của nhóm")


class TaskLink(BaseModel):
    title: str = Field(default="", max_length=120, description="Tên hiển thị của tài liệu (VD: Thiết kế Figma)")
    url: str = Field(min_length=1, max_length=1000, description="Đường dẫn http/https tới tài liệu")

    @field_validator("url")
    @classmethod
    def validate_url(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Đường dẫn tài liệu không được để trống.")
        if not cleaned.startswith(("http://", "https://")):
            cleaned = f"https://{cleaned}"
        return cleaned


class ChecklistItem(BaseModel):
    id: str = Field(min_length=1, max_length=60, description="Mã mục checklist")
    text: str = Field(min_length=1, max_length=240, description="Nội dung đầu việc nhỏ")
    done: bool = Field(default=False, description="Đã hoàn thành mục này chưa")


class TaskComment(BaseModel):
    id: str = Field(min_length=1, max_length=60, description="Mã bình luận")
    author: str = Field(min_length=1, max_length=80, description="Tên người bình luận")
    text: str = Field(min_length=1, max_length=1000, description="Nội dung bình luận/hỏi đáp")
    created_at: str = Field(default="", max_length=40, description="Thời điểm gửi bình luận (ISO)")


class ActivityEntry(BaseModel):
    id: str = Field(min_length=1, max_length=60, description="Mã bản ghi lịch sử")
    actor: str = Field(default="Thành viên", max_length=80, description="Người thực hiện thao tác")
    action: str = Field(min_length=1, max_length=300, description="Mô tả ngắn thay đổi vừa thực hiện")
    created_at: str = Field(default="", max_length=40, description="Thời điểm thay đổi (ISO)")


class ReminderSettings(BaseModel):
    lead_days: int = Field(default=2, ge=1, le=7, description="Số ngày nhắc trước hạn")
    browser_enabled: bool = Field(default=False, description="Bật thông báo trình duyệt")
    discord_webhook_url: str = Field(default="", max_length=500, description="Webhook Discord để gửi nhắc việc nhóm")


class ProjectMember(BaseModel):
    id: str = Field(min_length=1, pattern=r"^\S+$", description="Mã thành viên ổn định, không chứa khoảng trắng")
    name: str = Field(min_length=1, description="Tên hiển thị của thành viên")
    skills: List[str] = Field(default_factory=list, description="Vai trò / kỹ năng của thành viên (VD: Frontend, Backend, Design, QA)")
    unavailable_ranges: List[DateRange] = Field(default_factory=list, description="Các khoảng ngày bận riêng của thành viên")
    _canonicalize_skills = field_validator("skills")(canonical_tags)


class Task(BaseModel):
    id: str = Field(description="Mã công việc duy nhất (VD: T1, T2, T3)")
    name: str = Field(description="Tên công việc")
    duration: int = Field(description="Thời gian thực hiện (đơn vị: ngày, số nguyên dương >= 1)", ge=1, strict=True)
    dependencies: List[str] = Field(default_factory=list, description="Danh sách ID các công việc phải hoàn thành trước (tiên quyết)")
    kanban_stage: str = Field(description="Nhóm WIP cũ của bộ lập lịch T1 (VD: Design, Backend, Testing)")
    category: str = Field(
        default_factory=lambda data: data["kanban_stage"],
        validate_default=True,
        min_length=1,
        description="Nhóm chuyên môn của task, độc lập với trạng thái Kanban",
    )
    status: KanbanStatus = Field(default="To Do", description="Trạng thái Kanban hiện tại")
    assignee_id: str | None = Field(
        default=None, description="ID thành viên chính do người dùng phân công; null nếu chưa phân công"
    )
    assignee_ids: List[str] = Field(
        default_factory=list,
        description="Danh sách tất cả thành viên cùng thực hiện công việc (khi gán từ 2 người trở lên cho việc khó)",
    )
    required_skills: List[str] = Field(default_factory=list, description="Kỹ năng cần có để nhận công việc này")
    notes: str = Field(default="", max_length=4000, description="Ghi chú chi tiết cho công việc")
    links: List[TaskLink] = Field(default_factory=list, description="Liên kết tài liệu đính kèm (Docs, Figma, GitHub, Slide...)")
    checklist: List[ChecklistItem] = Field(default_factory=list, description="Danh sách đầu việc nhỏ cần hoàn thành")
    comments: List[TaskComment] = Field(default_factory=list, description="Bình luận / hỏi đáp ngay trên công việc")
    _canonicalize_dependencies = field_validator("dependencies")(canonical_dependency_ids)
    _canonicalize_skills = field_validator("required_skills")(canonical_tags)

    @model_validator(mode="after")
    def sync_assignees(self) -> "Task":
        cleaned = list(dict.fromkeys(mid.strip() for mid in self.assignee_ids if mid and mid.strip()))
        if self.assignee_id is not None:
            lead = self.assignee_id.strip()
            self.assignee_id = lead or None
        if self.assignee_id and cleaned:
            if self.assignee_id not in cleaned:
                cleaned = [self.assignee_id, *cleaned]
        elif not self.assignee_id and cleaned:
            self.assignee_id = cleaned[0]
        # Chỉ giữ danh sách assignee_ids khi có từ 2 người trở lên để tương thích tuyệt đối với code/test chỉ sửa assignee_id.
        self.assignee_ids = cleaned if len(cleaned) > 1 else []
        return self

    def effective_assignee_ids(self) -> list[str]:
        """Trả về toàn bộ ID thành viên phụ trách công việc này (không trùng, giữ người chính đầu tiên)."""
        if self.assignee_ids:
            ordered = [self.assignee_id, *self.assignee_ids] if self.assignee_id else list(self.assignee_ids)
            return list(dict.fromkeys(mid for mid in ordered if mid))
        return [self.assignee_id] if self.assignee_id else []


# team_capacity, kanban_config và kanban_stage duy trì hợp đồng WIP hiện tại.
# T2 sẽ thay thế các ràng buộc này bằng lịch theo thành viên; các trường cũ
# chỉ được loại bỏ sau khi các bên sử dụng hợp đồng cũ đã được chuyển đổi.
class KanbanConfig(BaseModel):
    stages: List[str] = Field(description="Danh sách các cột Kanban theo thứ tự luồng công việc (VD: ['Design', 'Backend', 'Review'])")
    wip_limits: Dict[str, int] = Field(description="Giới hạn số thẻ tối đa (WIP Limit) cho từng cột. Key là tên cột, Value là giới hạn. (VD: {'Review': 2})")

class SchedulingIR(BaseModel):
    project_name: str = Field(description="Tên của đồ án/dự án")
    team_capacity: int = Field(description="Tổng số lượng thành viên trong nhóm (số nguyên dương >= 1)", ge=1)
    kanban_config: KanbanConfig = Field(description="Cấu hình quy trình Kanban")
    tasks: List[Task] = Field(description="Danh sách toàn bộ các công việc cần làm")
    members: List[ProjectMember] = Field(default_factory=list, description="Danh sách thành viên dự án")
    work_calendar: WorkCalendarConfig = Field(default_factory=WorkCalendarConfig, description="Cấu hình lịch làm việc thực tế (cuối tuần, ngày lễ)")
    activity_log: List[ActivityEntry] = Field(default_factory=list, description="Lịch sử thay đổi trên bảng dự án")
    reminder_settings: ReminderSettings | None = Field(default=None, description="Cài đặt nhắc việc tự động cho nhóm")


class TaskProgress(BaseModel):
    model_config = ConfigDict(extra="forbid")

    remaining_duration: int | None = Field(default=None, strict=True, ge=1)
    actual_finish_date: CalendarDate | None = None


class ProgressSnapshot(BaseModel):
    model_config = ConfigDict(extra="forbid")

    progress_as_of_date: CalendarDate = Field(description="Tiến độ đã xác nhận đến hết ngày này.")
    task_progress: dict[str, TaskProgress] = Field(default_factory=dict)
