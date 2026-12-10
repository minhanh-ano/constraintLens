// Kho dự án mẫu: mỗi mẫu là một tờ giấy note, cho thấy luôn các giai đoạn của dự án
// (khởi động -> ... -> báo cáo) để người dùng hiểu dự án đi theo vòng đời nào trước khi chọn.
import { Fragment } from "react";
import { Check, Coffee, GraduationCap, Microscope, PartyPopper, Presentation, type LucideIcon } from "lucide-react";
import { longestChain } from "./teamHealth";
import type { ProjectMember, SchedulingIR, Task } from "./types";

interface TemplateInfo { icon: LucideIcon; who: string; cover: "desk" | "coast" | "sunset" | "forest" | "aurora" | "mountains" }

// Khóa trùng với tên mẫu từ GET /api/presets (presets.py).
const TEMPLATE_INFO: Record<string, TemplateInfo> = {
  "Đồ án môn học": { icon: GraduationCap, who: "Từ khảo sát, thiết kế, code tới báo cáo và bảo vệ.", cover: "desk" },
  "Bài thuyết trình nhóm": { icon: Presentation, who: "Bài tập nhóm gọn trong một tuần.", cover: "coast" },
  "Sự kiện câu lạc bộ": { icon: PartyPopper, who: "Xin phép, tài trợ, truyền thông, ngày diễn.", cover: "sunset" },
  "Nghiên cứu khoa học": { icon: Microscope, who: "Đề cương, khảo sát, phân tích số liệu, báo cáo.", cover: "forest" },
  "App nhỏ cho khách hàng": { icon: Coffee, who: "Làm web cho một khách thật, có dùng thử và bàn giao.", cover: "aurora" },
};

export const DEMO_TEMPLATE = "Đồ án môn học";

export function templateCover(name: string) {
  return TEMPLATE_INFO[name]?.cover ?? "desk";
}

// Nhóm demo: 4 bạn, mỗi bạn một vai. An vừa làm trưởng nhóm vừa ôm phần giao diện
// nên hơi quá tải: khung "Tình hình nhóm" sẽ gợi ý chuyển bớt việc cho Chi.
const DEMO_TEAM: { name: string; skills: string[]; tasks: string[] }[] = [
  { name: "An", skills: ["Trưởng nhóm", "Thiết kế"], tasks: ["T1", "T3", "T4", "T6", "T13"] },
  { name: "Bình", skills: ["Lập trình"], tasks: ["T5", "T7"] },
  { name: "Chi", skills: ["Lập trình", "Thuyết trình"], tasks: ["T8", "T12"] },
  { name: "Dũng", skills: ["Kiểm thử", "Viết báo cáo"], tasks: ["T2", "T9", "T10", "T11"] },
];

/** Dự án demo: mẫu đồ án môn học + 4 bạn đã chia việc. Việc không có trong bảng chia thì giao xoay vòng. */
export function buildDemoProject(base: SchedulingIR): SchedulingIR {
  const members: ProjectMember[] = DEMO_TEAM.map((member, index) => ({
    id: `M${index + 1}`, name: member.name, skills: member.skills, unavailable_ranges: [],
  }));
  const owner = new Map(DEMO_TEAM.flatMap((member, index) => member.tasks.map((id) => [id, members[index].id] as const)));
  return {
    ...base,
    members,
    work_calendar: { exclude_weekends: false, holidays: [] },
    tasks: base.tasks.map((task, index) => ({ ...task, assignee_id: owner.get(task.id) ?? members[index % members.length].id })),
  };
}

/** Số ngày của chuỗi việc nối nhau dài nhất: nhóm đông mấy cũng không xong sớm hơn. */
function shortestDays(tasks: Task[]) {
  return longestChain(tasks).reduce((sum, task) => sum + task.duration, 0);
}

export function TemplateCard({ name, ir, index, selected, onChoose }: {
  name: string; ir: SchedulingIR; index: number; selected: boolean; onChoose: () => void;
}) {
  const info = TEMPLATE_INFO[name];
  const Icon = info?.icon ?? GraduationCap;
  const stages = ir.kanban_config.stages;
  const days = shortestDays(ir.tasks);
  return (
    <button type="button" className={`template-note template-note-${index % 5}`} onClick={onChoose}
      aria-label={`Dùng mẫu ${name}: ${ir.project_name}, ${ir.tasks.length} việc, ${stages.length} giai đoạn`}>
      <span className="template-note-top">
        <span className="template-note-icon"><Icon size={18} strokeWidth={1.8} aria-hidden="true" /></span>
        <span className="template-note-count">{ir.tasks.length} việc</span>
      </span>
      <span className="template-note-title">{name}</span>
      <span className="template-note-who">{info?.who ?? "Dự án mẫu, sửa lại cho giống nhóm mình."}</span>
      <span className="template-note-example">Ví dụ: {ir.project_name.replace(/^[^:]+:\s*/, "")}</span>
      <span className="template-note-stages" aria-hidden="true">
        {stages.map((stage, position) => <Fragment key={stage}>{position > 0 && <i>›</i>}<b>{stage}</b></Fragment>)}
      </span>
      <span className="template-note-foot">Nhanh nhất khoảng {days} ngày</span>
      {selected && <span className="template-selected"><Check size={12} aria-hidden="true" /> Đang dùng</span>}
    </button>
  );
}
