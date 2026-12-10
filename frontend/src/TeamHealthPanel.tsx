import { formatDate } from "./calendar";
import { memberTone } from "./memberLook";
import type { Suggestion, TeamHealth } from "./teamHealth";

interface Props {
  health: TeamHealth;
  hasTasks: boolean;
  doneCount: number;
  totalCount: number;
  onApply: (suggestion: Suggestion) => void;
  onCompute: () => void;
  onOpenTask: (taskId: string) => void;
  computeLabel: string;
}

export function TeamHealthPanel({ health, hasTasks, doneCount, totalCount, onApply, onCompute, onOpenTask, computeLabel }: Props) {
  if (!hasTasks) return null;
  const { deadline, finishDate, estimated, daysLate, slack, loads, overloaded, unassigned, chain, suggestions } = health;
  const verdict = !finishDate ? "unknown" : daysLate > 0 ? "late" : deadline ? (slack !== null && slack <= 2 ? "tight" : "ok") : "nodeadline";
  const maxLoad = Math.max(1, ...loads.map((load) => load.days));

  return (
    <section className="team-health" aria-labelledby="team-health-heading" id="team-health">
      <h2 id="team-health-heading" className="sr-only">Tình hình nhóm</h2>

      <article className={`health-card health-deadline is-${verdict}`}>
        <p className="health-question">Có kịp hạn không?</p>
        <p className="health-answer">
          {verdict === "late" ? `Trễ ${daysLate} ngày` : verdict === "tight" ? `${estimated ? "Có thể kịp" : "Kịp"}, nhưng sát`
            : verdict === "ok" ? `${estimated ? "Có thể kịp" : "Kịp"}, dư ${slack} ngày` : verdict === "nodeadline" ? "Chưa đặt hạn nộp" : "Chưa đủ thông tin"}
        </p>
        <p className="health-detail">
          {finishDate ? <>{estimated ? "Sớm nhất xong " : "Theo lịch, xong "}<b>{formatDate(finishDate)}</b>{deadline && <>, hạn nộp <b>{formatDate(deadline)}</b></>}.</>
            : "Chọn ngày bắt đầu để biết khi nào xong."}
          {estimated && finishDate && " Đây là ước tính, bấm tính lịch để biết chắc."}
        </p>
        {estimated && finishDate && <button type="button" className="health-link" onClick={onCompute}>{computeLabel}</button>}
      </article>

      <article className={`health-card health-load ${overloaded || unassigned.length ? "is-warn" : ""}`}>
        <p className="health-question">Ai đang ôm nhiều việc?</p>
        <p className="health-answer">
          {unassigned.length ? `${unassigned.length} việc chưa ai nhận` : overloaded ? `${overloaded.member.name} đang quá tải` : loads.length ? "Chia khá đều" : "Chưa có thành viên"}
        </p>
        <ul className="load-bars" aria-label="Số ngày việc còn lại của từng bạn">
          {loads.map((load) => (
            <li key={load.member.id} data-note-tone={memberTone(load.member, loads.map((item) => item.member))}>
              <span className="load-name">{load.member.name}</span>
              <span className="load-track" aria-hidden="true"><span style={{ width: `${(load.days / maxLoad) * 100}%` }} /></span>
              <span className="load-days">{load.days} ngày</span>
            </li>
          ))}
        </ul>
      </article>

      <article className={`health-card health-chain ${verdict === "late" ? "is-warn" : ""}`}>
        <p className="health-question">Việc nào quyết định ngày xong?</p>
        <p className="health-answer">{chain.length ? `${chain.length} việc nối nhau` : doneCount === totalCount ? "Xong hết rồi 🎉" : "Chưa có"}</p>
        {chain.length > 0 && (
          <ol className="chain-list">
            {chain.map((task) => (
              <li key={task.id}><button type="button" onClick={() => onOpenTask(task.id)}>{task.name} <small>{task.duration}n</small></button></li>
            ))}
          </ol>
        )}
        <p className="health-detail">Mấy việc này chậm một ngày là cả nhóm xong trễ một ngày.</p>
      </article>

      {suggestions.length > 0 && (
        <article className="health-fix" aria-labelledby="health-fix-heading">
          <p id="health-fix-heading" className="health-question">{verdict === "late" ? "Làm sao cho kịp?" : "Gợi ý cho nhóm"}</p>
          <ul>
            {suggestions.map((suggestion) => (
              <li key={suggestion.text}>
                <span>{suggestion.text}{suggestion.kind === "extend" && suggestion.deadline && <> (tới {formatDate(suggestion.deadline)})</>}</span>
                <button type="button" className="button" onClick={() => onApply(suggestion)}>Làm luôn</button>
              </li>
            ))}
          </ul>
        </article>
      )}
    </section>
  );
}
