import { useState } from "react";
import { Check, FlaskConical, LoaderCircle, RotateCcw } from "lucide-react";
import { formatDate } from "./calendar";
import { comparePlans } from "./comparison";
import { ComparisonTimeline } from "./ComparisonTimeline";
import type { Plan } from "./plans";
import type { ProjectCalendar, ProjectMember, SchedulingIR, WhatIfRequest, WhatIfResponse } from "./types";

interface WhatIfPanelProps {
  ir: SchedulingIR;
  calendar: ProjectCalendar;
  lockedTaskIds: ReadonlySet<string>;
  onSimulate: (request: WhatIfRequest) => Promise<WhatIfResponse>;
  onApply: (simulatedIr: SchedulingIR, summary: string) => void;
}

export function WhatIfPanel({ ir, calendar, lockedTaskIds, onSimulate, onApply }: WhatIfPanelProps) {
  const members = ir.members ?? [];
  const unlockedTasks = ir.tasks.filter((task) => !lockedTaskIds.has(task.id) && task.status !== "Done");
  const [extraCount, setExtraCount] = useState(0);
  const [targetTaskId, setTargetTaskId] = useState("");
  const [durationDelta, setDurationDelta] = useState(0);
  const [droppedTaskId, setDroppedTaskId] = useState("");
  const [weekendMode, setWeekendMode] = useState<"keep" | "off" | "on">("keep");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [simulation, setSimulation] = useState<WhatIfResponse | null>(null);

  const canSimulate = !!calendar.project_start_date && ir.tasks.length > 0 && members.length > 0;

  async function runSimulation() {
    if (!canSimulate || loading) return;
    setLoading(true);
    setError("");
    try {
      const projectSkills = [...new Set(ir.tasks.flatMap((t) => t.required_skills ?? []))];
      const extra_members: ProjectMember[] = Array.from({ length: extraCount }, (_, index) => ({
        id: `sim-member-${Date.now().toString(36)}-${index + 1}`,
        name: `Thành viên giả định #${members.length + index + 1}`,
        skills: projectSkills,
        unavailable_ranges: [],
      }));
      const duration_deltas: Record<string, number> = {};
      if (targetTaskId && durationDelta !== 0) duration_deltas[targetTaskId] = durationDelta;
      const dropped_task_ids = droppedTaskId ? [droppedTaskId] : [];
      const exclude_weekends = weekendMode === "keep" ? null : weekendMode === "off";
      const response = await onSimulate({
        ir,
        calendar,
        extra_members,
        duration_deltas,
        dropped_task_ids,
        exclude_weekends,
        auto_assign_extra: true,
      });
      setSimulation(response);
      if (response.errors.length > 0 && response.simulated_makespan === 0) {
        setError(response.errors.join(" "));
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Chưa chạy được mô phỏng. Hãy thử lại.");
    } finally {
      setLoading(false);
    }
  }

  function resetControls() {
    setExtraCount(0);
    setTargetTaskId("");
    setDurationDelta(0);
    setDroppedTaskId("");
    setWeekendMode("keep");
    setSimulation(null);
    setError("");
  }

  const comparison = simulation && simulation.baseline_calendar.final_work_date && simulation.simulated_calendar.final_work_date
    ? (() => {
      const basePlan: Plan = {
        calendar: simulation.baseline_calendar,
        status: simulation.baseline_result.status,
        scheduledTasks: simulation.baseline_result.scheduled_tasks,
        solveTimeMs: simulation.baseline_result.solve_time_ms,
        tasks: ir.tasks,
        members,
        scheduleRevision: 0,
        recovery: null,
      };
      const simPlan: Plan = {
        calendar: simulation.simulated_calendar,
        status: simulation.simulated_result.status,
        scheduledTasks: simulation.simulated_result.scheduled_tasks,
        solveTimeMs: simulation.simulated_result.solve_time_ms,
        tasks: simulation.simulated_ir.tasks,
        members: simulation.simulated_ir.members ?? members,
        scheduleRevision: 1,
        recovery: null,
      };
      return comparePlans(basePlan, simPlan);
    })()
    : null;

  return (
    <section aria-labelledby="whatif-heading" className="panel section-pad space-y-4">
      <div className="section-bar">
        <div>
          <h3 id="whatif-heading" tabIndex={-1} className="section-title">
            <FlaskConical size={16} className="section-icon" aria-hidden="true" /> Mô phỏng “Nếu–Thì” (What-If Sandbox)
          </h3>
          <p className="helper mt-1">
            Thử các kịch bản giả định trên bản nháp tách biệt. Dự án thật của bạn chỉ thay đổi khi bạn bấm <strong>Áp dụng kịch bản</strong>.
          </p>
        </div>
        <button type="button" className="button quiet" onClick={resetControls}>
          <RotateCcw size={14} aria-hidden="true" /> Đặt lại
        </button>
      </div>

      {!canSimulate && (
        <p className="notice warning">Cần có ít nhất 1 công việc, 1 thành viên và ngày bắt đầu dự án để chạy mô phỏng.</p>
      )}

      <div className="whatif-grid">
        <label className="field">
          Nếu thêm thành viên hỗ trợ
          <select className="control" aria-label="Thêm thành viên giả định" value={extraCount}
            onChange={(event) => setExtraCount(Number(event.target.value))}>
            <option value={0}>Giữ nguyên ({members.length} thành viên)</option>
            <option value={1}>+1 thành viên mới (CP-SAT tự chia lại việc)</option>
            <option value={2}>+2 thành viên mới (CP-SAT tự chia lại việc)</option>
          </select>
        </label>

        <label className="field">
          Nếu thay đổi thời lượng 1 công việc
          <div className="flex gap-2">
            <select className="control min-w-0 flex-1" aria-label="Chọn công việc thay đổi thời lượng"
              value={targetTaskId} onChange={(event) => setTargetTaskId(event.target.value)}>
              <option value="">Không đổi việc nào</option>
              {unlockedTasks.map((task) => (
                <option key={task.id} value={task.id}>{task.id} · {task.name} ({task.duration}n)</option>
              ))}
            </select>
            <select className="control w-28 shrink-0" aria-label="Chênh lệch số ngày"
              disabled={!targetTaskId} value={durationDelta}
              onChange={(event) => setDurationDelta(Number(event.target.value))}>
              {[-3, -2, -1, 0, 1, 2, 3, 5].map((delta) => (
                <option key={delta} value={delta}>{delta > 0 ? `+${delta} ngày` : delta < 0 ? `${delta} ngày` : "0 ngày"}</option>
              ))}
            </select>
          </div>
        </label>

        <label className="field">
          Nếu cắt bỏ bớt 1 công việc (giảm phạm vi)
          <select className="control" aria-label="Chọn công việc thử bỏ"
            value={droppedTaskId} onChange={(event) => setDroppedTaskId(event.target.value)}>
            <option value="">Giữ tất cả công việc</option>
            {unlockedTasks.map((task) => (
              <option key={task.id} value={task.id}>Bỏ {task.id} · {task.name} ({task.duration}n)</option>
            ))}
          </select>
        </label>

        <label className="field">
          Nếu đổi quy tắc Thứ 7 &amp; Chủ nhật
          <select className="control" aria-label="Thử đổi quy tắc cuối tuần"
            value={weekendMode} onChange={(event) => setWeekendMode(event.target.value as "keep" | "off" | "on")}>
            <option value="keep">Giữ cấu hình hiện tại ({ir.work_calendar?.exclude_weekends ? "Nghỉ T7/CN" : "Làm cả T7/CN"})</option>
            <option value="off">Thử nghỉ Thứ 7 &amp; Chủ nhật</option>
            <option value="on">Thử làm cả Thứ 7 &amp; Chủ nhật</option>
          </select>
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="button primary" disabled={!canSimulate || loading} onClick={() => void runSimulation()}>
          {loading ? <LoaderCircle size={15} className="busy-icon" aria-hidden="true" /> : <FlaskConical size={15} aria-hidden="true" />}
          {loading ? "Đang mô phỏng bằng CP-SAT…" : "Chạy mô phỏng CP-SAT"}
        </button>
        {simulation && simulation.simulated_makespan > 0 && (
          <button type="button" className="button" onClick={() => onApply(simulation.simulated_ir, simulation.summary)}>
            <Check size={15} aria-hidden="true" /> Áp dụng kịch bản này vào dự án
          </button>
        )}
      </div>

      {error && <p className="notice error" role="alert">{error}</p>}

      {simulation && simulation.simulated_makespan > 0 && (
        <div className="space-y-3 result-enter">
          <p className={`notice ${simulation.makespan_delta < 0 ? "success" : simulation.makespan_delta > 0 ? "warning" : ""}`} role="status">
            <strong>{simulation.summary}</strong>
          </p>
          <dl className="metric-strip">
            <div>
              <dt>Lịch hiện tại</dt>
              <dd className="text-sm font-semibold tabular-nums">
                {simulation.baseline_calendar.final_work_date ? formatDate(simulation.baseline_calendar.final_work_date) : "—"}
              </dd>
              <dd className="text-[11px] text-[var(--pencil)]">{simulation.baseline_makespan} ngày</dd>
            </div>
            <div>
              <dt>Lịch mô phỏng</dt>
              <dd className="text-sm font-semibold tabular-nums">
                {simulation.simulated_calendar.final_work_date ? formatDate(simulation.simulated_calendar.final_work_date) : "—"}
              </dd>
              <dd className="text-[11px] text-[var(--pencil)]">{simulation.simulated_makespan} ngày</dd>
            </div>
            <div>
              <dt>Chênh lệch</dt>
              <dd className={`text-sm font-semibold tabular-nums ${simulation.makespan_delta < 0 ? "text-emerald-300" : simulation.makespan_delta > 0 ? "text-amber-200" : ""}`}>
                {simulation.makespan_delta === 0 ? "Không đổi" : simulation.makespan_delta < 0 ? `Sớm hơn ${-simulation.makespan_delta} ngày` : `Muộn hơn ${simulation.makespan_delta} ngày`}
              </dd>
            </div>
            <div>
              <dt>So với hạn chót</dt>
              <dd className="text-sm font-semibold">
                {!calendar.target_deadline_date ? "Chưa đặt hạn"
                  : simulation.simulated_calendar.days_late ? `Trễ ${simulation.simulated_calendar.days_late} ngày` : "Đúng hạn ✓"}
              </dd>
            </div>
          </dl>
          {comparison && (
            <ComparisonTimeline comparison={comparison} labels={{ previous: "Lịch hiện tại", revised: "Lịch mô phỏng" }} />
          )}
        </div>
      )}
    </section>
  );
}
