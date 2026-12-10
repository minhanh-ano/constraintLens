import { formatDate } from "./calendar";
import { memberTone } from "./memberLook";
import { niceName, type Suggestion, type TeamHealth } from "./teamHealth";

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
  const { deadline, finishDate, estimated, daysLate, slack, loads, overloaded, unassigned, unassignedDays, chain, chainDays, windowDays, lateCause, suggestions } = health;
  const verdict = !finishDate ? "unknown" : daysLate > 0 ? "late" : deadline ? (slack !== null && slack <= 2 ? "tight" : "ok") : "nodeadline";
  const maxLoad = Math.max(1, unassignedDays, ...loads.map((load) => load.days));
  const toMeetDeadline = suggestions.filter((item) => item.group === "deadline");
  const toBalance = suggestions.filter((item) => item.group === "balance");
  const lateReason = verdict !== "late" || windowDays === null ? null
    : lateCause === "chain" ? `${chain.length > 1 ? `${chain.length} việc nối tiếp nhau` : "Việc này"} cộng lại đã mất ${chainDays} ngày, mà từ hôm bắt đầu đến hạn nộp chỉ có ${windowDays} ngày. Vì phải làm lần lượt nên đổi người làm cũng không nhanh hơn được.`
      : overloaded && estimated ? `Riêng phần của ${niceName(overloaded.member.name)} đã mất ${overloaded.days} ngày, mà đến hạn nộp chỉ có ${windowDays} ngày.` : null;
  const renderList = (list: Suggestion[]) => (
    <ul>
      {list.map((suggestion) => (
        <li key={suggestion.text}>
          <span>{suggestion.text}</span>
          {suggestion.kind === "shorten" && suggestion.taskId
            ? <button type="button" className="button" onClick={() => onOpenTask(suggestion.taskId!)}>Sửa việc</button>
            : <button type="button" className="button" onClick={() => onApply(suggestion)}>Làm luôn</button>}
        </li>
      ))}
    </ul>
  );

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
          {finishDate ? <>{estimated ? "Nhanh nhất cũng phải " : "Theo lịch, nhóm xong vào "}<b>{formatDate(finishDate)}</b>{estimated ? " mới xong" : ""}{deadline && <>{verdict === "late" ? ", mà hạn nộp là " : ", hạn nộp là "}<b>{formatDate(deadline)}</b></>}.</>
            : "Chọn ngày bắt đầu để biết khi nào xong."}
          {estimated && finishDate && " Đây mới là ước tính, tính lịch để biết chắc nhé."}
        </p>
        {estimated && finishDate && <button type="button" className="health-link" onClick={onCompute}>{computeLabel}</button>}
      </article>

      <article className={`health-card health-load ${(overloaded && verdict === "late") || unassigned.length ? "is-warn" : ""}`}>
        <p className="health-question">Việc đã chia đều chưa?</p>
        <p className="health-answer">
          {overloaded ? (verdict === "late" ? `${niceName(overloaded.member.name)} đang ôm nhiều quá` : `${niceName(overloaded.member.name)} đang làm nhiều nhất`)
            : unassigned.length ? `Còn ${unassigned.length} việc chưa ai nhận` : loads.length ? "Chia khá đều" : "Chưa có thành viên"}
        </p>
        {overloaded && !unassigned.length && (verdict === "ok" || verdict === "tight") && (
          <p className="health-detail">Lịch vẫn kịp hạn. Chia bớt việc của {niceName(overloaded.member.name)} giúp bạn ấy đỡ dồn, nhưng không làm cả nhóm xong sớm hơn.</p>
        )}
        <ul className="load-bars" aria-label="Số ngày việc còn lại của từng bạn">
          {loads.map((load) => (
            <li key={load.member.id} data-note-tone={memberTone(load.member, loads.map((item) => item.member))}>
              <span className="load-name">{niceName(load.member.name)}</span>
              <span className="load-track" aria-hidden="true"><span style={{ width: `${(load.days / maxLoad) * 100}%` }} /></span>
              <span className="load-days">{load.days} ngày</span>
            </li>
          ))}
          {unassigned.length > 0 && (
            <li className="is-unassigned" title={unassigned.map((task) => task.name).join(", ")}>
              <span className="load-name">Chưa giao</span>
              <span className="load-track" aria-hidden="true"><span style={{ width: `${(unassignedDays / maxLoad) * 100}%` }} /></span>
              <span className="load-days">{unassignedDays} ngày</span>
            </li>
          )}
        </ul>
      </article>

      <article className={`health-card health-chain ${verdict === "late" ? "is-warn" : ""}`}>
        <p className="health-question">Việc nào quyết định ngày xong?</p>
        <p className="health-answer">{chain.length ? `${chain.length} việc nối tiếp nhau` : doneCount === totalCount ? "Xong hết rồi 🎉" : "Chưa có"}</p>
        {chain.length > 0 && (
          <ol className="chain-list">
            {chain.map((task) => (
              <li key={task.id}><button type="button" onClick={() => onOpenTask(task.id)}>{task.name} <small>{task.duration}n</small></button></li>
            ))}
          </ol>
        )}
        <p className="health-detail">Một việc ở đây chậm 1 ngày thì cả nhóm cũng xong trễ 1 ngày.</p>
      </article>

      {suggestions.length > 0 && (
        <article className="health-fix" aria-labelledby="health-fix-heading">
          <p id="health-fix-heading" className="health-question">{verdict === "late" ? "Làm sao cho kịp?" : "Gợi ý cho nhóm"}</p>
          {lateReason && <p className="health-detail health-reason">{lateReason}</p>}
          {toMeetDeadline.length > 0 && renderList(toMeetDeadline)}
          {toBalance.length > 0 && (
            <>
              {verdict === "late" && toMeetDeadline.length > 0 && <p className="health-subhead">Cho việc chia đều hơn (nhưng chưa giúp kịp hạn)</p>}
              {renderList(toBalance)}
            </>
          )}
        </article>
      )}
    </section>
  );
}
