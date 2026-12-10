import { dayOffset, formatDate } from "./calendar";
import type { ScheduleComparison, TaskComparison } from "./comparison";
import { timelineAxis } from "./timeline";

const previousBar = "gantt-bar-previous";
const revisedBar = "gantt-bar-revised";

export function taskTiming(task: TaskComparison["revised"]) {
  if (!task) return "Không có trong lịch";
  if (task.actualFinish) return `Hoàn thành thực tế · ${formatDate(task.actualFinish)}`;
  if (!task.interval) return task.done ? "Xong · Thiếu ngày hoàn thành" : "Thiếu ngày dự kiến";
  return `${formatDate(task.interval.start)} – ${formatDate(task.interval.finalWorkDate)}`;
}

export function ComparisonTimeline({ comparison, labels }: {
  comparison: ScheduleComparison;
  labels: { previous: string; revised: string };
}) {
  const { tasks, previousFinish, revisedFinish, deadline, replanningDate, progressAsOf } = comparison;
  const dates = [previousFinish.finalDate, revisedFinish.finalDate, deadline?.target, replanningDate];
  for (const task of tasks) {
    for (const snapshot of [task.previous, task.revised]) {
      dates.push(snapshot?.interval?.start, snapshot?.interval?.finalWorkDate, snapshot?.actualFinish);
    }
  }
  const calendarDates = dates.filter((date): date is string => !!date).sort();
  if (calendarDates.length === 0) return <p className="notice text-[var(--pencil)]">Không có ngày hợp lệ để vẽ biểu đồ.</p>;
  const start = calendarDates[0];
  const last = calendarDates[calendarDates.length - 1];
  const span = dayOffset(start, last) + 1;
  const { width, ticks, position: percent } = timelineAxis(start, span);
  const position = (date: string, fraction = 0) => percent(dayOffset(start, date) + fraction);
  const grid = <>
    {ticks.slice(1).map(({ day }) => (
      <span key={day} className="absolute inset-y-0 border-l border-[var(--line)]" style={{ left: percent(day) }} />
    ))}
    {deadline && <span className="compare-deadline-line absolute inset-y-0 z-10"
      style={deadline.target === last ? { right: 0 } : { left: position(deadline.target, 1) }} />}
    {replanningDate && <span className="compare-today-line absolute inset-y-0 z-10"
      style={{ left: position(replanningDate) }} />}
  </>;

  return (
    <div className="space-y-2">
      <ul className="compare-legend" aria-label="Chú giải biểu đồ">
        <li><span aria-hidden="true" className={previousBar} />{labels.previous}</li>
        <li><span aria-hidden="true" className={revisedBar} />{labels.revised}</li>
        {tasks.some((task) => task.previous?.actualFinish || task.revised?.actualFinish) && (
          <li><span aria-hidden="true" className="compare-done-dot" />Ngày xong thật</li>
        )}
        {deadline && <li><span aria-hidden="true" className="compare-deadline-key" />Hạn nộp {formatDate(deadline.target)}</li>}
        {replanningDate && <li><span aria-hidden="true" className="compare-today-key" />Lịch mới chạy từ {formatDate(replanningDate)}</li>}
      </ul>
      <p className="helper min-[760px]:hidden">Cuộn ngang để xem thêm ngày.</p>
      <div className="compare-chart overflow-x-auto" role="region" aria-label="Biểu đồ Gantt so sánh" tabIndex={0}>
        <div className="divide-y divide-[var(--line)]" style={{ minWidth: width }}>
          <div className="gantt-row gantt-axis">
            <div className="gantt-label px-3 py-2 text-xs font-semibold text-[var(--ink)]">Việc</div>
            <div className="gantt-lane min-h-9 text-[11px] text-[var(--pencil)]">
              <div aria-hidden="true">{grid}</div>
              {ticks.map(({ day, label }) => label && (
                <span key={day} className="absolute top-2 whitespace-nowrap pl-1.5" style={{ left: percent(day) }}>
                  {label.slice(0, 5)}
                </span>
              ))}
            </div>
          </div>
          {tasks.map((task) => {
            const name = task.revised?.name ?? task.previous?.name;
            const beforeAssignee = task.previous?.assignee ?? "Chưa phân công";
            const afterAssignee = task.revised?.assignee ?? "Chưa phân công";
            const assignee = task.assigneeChanged ? `${beforeAssignee} → ${afterAssignee}` : task.revised ? afterAssignee : beforeAssignee;
            return (
              <div key={task.id} className="gantt-row">
                <div className="gantt-label px-3 py-2 text-xs">
                  <div className="font-semibold text-[var(--ink)]">{name}</div>
                  <div className="mt-0.5 text-[var(--pencil)]">{assignee}</div>
                </div>
                <div className="gantt-lane min-h-12" role="img" tabIndex={0}
                  aria-label={`${name}. ${labels.previous}: ${taskTiming(task.previous)}. ${labels.revised}: ${taskTiming(task.revised)}.`}>
                  <div aria-hidden="true">{grid}</div>
                  {([["previous", task.previous], ["revised", task.revised]] as const).map(([side, snapshot]) => {
                    const previous = side === "previous";
                    const label = labels[side];
                    const lane = previous ? "bottom-1/2 mb-0.5" : "top-1/2 mt-0.5";
                    const interval = snapshot?.interval;
                    if (snapshot?.actualFinish) return <span key={side} aria-hidden="true"
                      className={`compare-done-dot absolute ${lane} -translate-x-1/2 ${previous ? "is-old" : ""}`}
                      style={{ left: position(snapshot.actualFinish, 0.5) }} title={`${label} · ${taskTiming(snapshot)}`} />;
                    if (!interval) return null;
                    return <span key={side} aria-hidden="true"
                      className={`absolute ${lane} h-3.5 min-w-[2px] ${previous ? previousBar : revisedBar}`}
                      style={{ left: position(interval.start), width: percent(interval.duration) }} title={`${label} · ${taskTiming(snapshot)}`} />;
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
