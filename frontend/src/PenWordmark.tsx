import { useEffect, useRef, useState } from "react";
import { BrandLogo } from "./BrandLogo";
import { WORDMARK_STROKES, WORDMARK_VIEWBOX } from "./wordmarkStrokes";

// Chữ "ConstraintLens" viết tay: một cây bút dạ chạy theo đầu nét và viết dần ra chữ.
// Chỉ viết một lần mỗi lần tải trang; quay lại màn chào thì chữ đã có sẵn.
// Bấm chuột hoặc phím bất kỳ để viết xong ngay. Người bật "giảm chuyển động" thấy chữ tĩnh.

const WRITE_MS = 2300;
const START_DELAY_MS = 250;
// Lúc nhấc bút sang nét sau, quãng di chuyển "tốn" ít thời gian hơn quãng viết.
const LIFT_WEIGHT = 0.35;
const MAX_LIFT = 60;

let playedThisVisit = false;

type Segment =
  | { kind: "draw"; index: number; length: number; weight: number }
  | { kind: "lift"; from: DOMPoint; to: DOMPoint; weight: number };

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

// Chậm ở đầu, đều ở giữa, chậm lại khi gần xong: giống tay người viết.
function easeWriting(t: number): number {
  return t < 0.5 ? 2 * t * t * (1.5 - t) * 0.9 + t * 0.1 : 1 - easeWriting(1 - t);
}

export function PenWordmark() {
  const [phase, setPhase] = useState<"writing" | "lifting" | "done">(() =>
    playedThisVisit || prefersReducedMotion() ? "done" : "writing");
  const paths = useRef<(SVGPathElement | null)[]>([]);
  const pen = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (phase !== "writing") return;
    playedThisVisit = true;
    const strokes = paths.current.filter((path): path is SVGPathElement => Boolean(path));
    if (strokes.length !== WORDMARK_STROKES.length || typeof strokes[0].getTotalLength !== "function") {
      setPhase("done");
      return;
    }

    const segments: Segment[] = [];
    let previousEnd: DOMPoint | null = null;
    strokes.forEach((path, index) => {
      const length = path.getTotalLength();
      const start = path.getPointAtLength(0);
      if (previousEnd) {
        const gap = Math.hypot(start.x - previousEnd.x, start.y - previousEnd.y);
        segments.push({ kind: "lift", from: previousEnd, to: start, weight: Math.min(gap, MAX_LIFT) * LIFT_WEIGHT });
      }
      segments.push({ kind: "draw", index, length, weight: length });
      previousEnd = path.getPointAtLength(length);
    });
    const totalWeight = segments.reduce((sum, segment) => sum + segment.weight, 0);

    const placePen = (x: number, y: number, lifted: boolean) => {
      if (!pen.current) return;
      pen.current.style.left = `${(x / WORDMARK_VIEWBOX.width) * 100}%`;
      pen.current.style.top = `${(y / WORDMARK_VIEWBOX.height) * 100}%`;
      pen.current.dataset.lifted = lifted ? "true" : "false";
    };

    const render = (progress: number) => {
      let budget = easeWriting(progress) * totalWeight;
      for (const segment of segments) {
        const share = Math.min(1, Math.max(0, budget / segment.weight));
        budget -= segment.weight;
        if (segment.kind === "draw") {
          strokes[segment.index].style.strokeDashoffset = String(1 - share);
          if (share > 0 && share < 1) {
            const point = strokes[segment.index].getPointAtLength(share * segment.length);
            placePen(point.x, point.y, false);
          }
        } else if (share > 0 && share < 1) {
          placePen(segment.from.x + (segment.to.x - segment.from.x) * share,
            segment.from.y + (segment.to.y - segment.from.y) * share, true);
        }
      }
    };

    const first = strokes[0].getPointAtLength(0);
    placePen(first.x, first.y, true);

    let frame = 0;
    let startedAt = 0;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      cancelAnimationFrame(frame);
      render(1);
      setPhase("lifting");
    };
    const tick = (now: number) => {
      if (!startedAt) startedAt = now + START_DELAY_MS;
      const progress = Math.max(0, (now - startedAt) / WRITE_MS);
      if (progress >= 1) { finish(); return; }
      render(progress);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);

    // Bấm hoặc gõ phím bất kỳ: viết xong ngay, không chặn thao tác của người dùng.
    window.addEventListener("pointerdown", finish, { once: true });
    window.addEventListener("keydown", finish, { once: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointerdown", finish);
      window.removeEventListener("keydown", finish);
    };
  }, [phase]);

  useEffect(() => {
    if (phase !== "lifting") return;
    const timer = window.setTimeout(() => setPhase("done"), 650);
    return () => window.clearTimeout(timer);
  }, [phase]);

  const { width, height } = WORDMARK_VIEWBOX;
  return (
    <div className="pen-wordmark" data-phase={phase} role="img" aria-label="ConstraintLens">
      <span className="pen-wordmark-logo"><BrandLogo size={56} /></span>
      <span className="pen-wordmark-paper">
        <svg viewBox={`0 0 ${width} ${height}`} className="pen-wordmark-ink" aria-hidden="true" focusable="false">
          {WORDMARK_STROKES.map((d, index) => (
            <path key={index} ref={(node) => { paths.current[index] = node; }} d={d} pathLength={1}
              style={phase === "writing" ? { strokeDasharray: "1 2", strokeDashoffset: 1 } : undefined} />
          ))}
        </svg>
        {phase !== "done" && <span ref={pen} className="pen-wordmark-pen" aria-hidden="true">
          <svg viewBox="0 0 120 24" width="120" height="24" focusable="false">
            {/* Bút dạ nằm nghiêng, đầu ngòi ở gốc toạ độ (0, 12) */}
            <path d="M1 12 L9 9.6 L9 14.4 Z" fill="#2b2a33" />
            <path d="M9 8.2 L19 6.5 L19 17.5 L9 15.8 Z" fill="#cfc6b3" />
            <rect x="19" y="5" width="74" height="14" rx="3" fill="#2b2a33" />
            <rect x="22" y="7" width="68" height="2.4" rx="1.2" fill="#fff" fillOpacity="0.16" />
            <rect x="66" y="5" width="27" height="14" rx="3" fill="#d6452f" />
            <rect x="74" y="2.2" width="40" height="4" rx="2" fill="#b83a27" />
            <rect x="93" y="5.6" width="24" height="12.8" rx="6.4" fill="#d6452f" />
          </svg>
        </span>}
      </span>
    </div>
  );
}
