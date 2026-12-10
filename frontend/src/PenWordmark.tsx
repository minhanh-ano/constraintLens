import { useEffect, useRef, useState } from "react";
import { BrandLogo } from "./BrandLogo";
import { WORDMARK_STROKES, WORDMARK_VIEWBOX } from "./wordmarkStrokes";

// Chữ "ConstraintLens" viết tay: một cây bút máy ngòi vàng chạy theo đầu nét và viết dần ra chữ,
// nét đậm thanh như ngòi dẹt (mỗi nét vẽ vài lần, lệch nhau theo góc ngòi), cuối cùng gạch một nét ký tên mảnh màu vàng đồng.
// Chỉ viết một lần mỗi lần tải trang; quay lại màn chào thì chữ đã có sẵn.
// Bấm chuột hoặc phím bất kỳ để viết xong ngay. Người bật "giảm chuyển động" thấy chữ tĩnh.

const WRITE_MS = 2900;
const START_DELAY_MS = 250;
// Lúc nhấc bút sang nét sau, quãng di chuyển "tốn" ít thời gian hơn quãng viết.
const LIFT_WEIGHT = 0.35;
const MAX_LIFT = 60;

// Ngòi dẹt nghiêng: vẽ mỗi nét NIB_STEPS lần, dịch dần theo vectơ ngòi để nét dọc đậm, nét ngang thanh.
const NIB_STEPS = 6;
const NIB = { x: 3.4, y: -2.9 };
const NIB_OFFSETS = Array.from({ length: NIB_STEPS }, (_, step) => {
  const t = step / (NIB_STEPS - 1) - 0.5;
  return `translate(${(NIB.x * t).toFixed(2)} ${(NIB.y * t).toFixed(2)})`;
});

let playedThisVisit = false;

type Segment =
  | { kind: "draw"; index: number; length: number; weight: number }
  | { kind: "lift"; from: DOMPoint; to: DOMPoint; weight: number };

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

// Chậm ở đầu, đều ở giữa, chậm lại khi gần xong: giống tay người viết.
// Nửa sau là ảnh đối xứng của nửa đầu. Không gọi đệ quy: trước đây t đúng bằng 0.5 làm hàm tự gọi mãi,
// tràn stack giữa requestAnimationFrame và bút đứng lại ở cuối chữ "Constraint".
function easeFirstHalf(t: number): number {
  return 2 * t * t * (1.5 - t) * 0.9 + t * 0.1;
}
function easeWriting(t: number): number {
  const clamped = Math.min(1, Math.max(0, t));
  return clamped <= 0.5 ? easeFirstHalf(clamped) : 1 - easeFirstHalf(1 - clamped);
}

export function PenWordmark() {
  const [phase, setPhase] = useState<"writing" | "lifting" | "done">(() =>
    playedThisVisit || prefersReducedMotion() ? "done" : "writing");
  const paths = useRef<(SVGPathElement | null)[]>([]);
  const groups = useRef<(SVGGElement | null)[]>([]);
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
          groups.current[segment.index]?.style.setProperty("stroke-dashoffset", String(1 - share));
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
            <g key={index} ref={(node) => { groups.current[index] = node; }}
              className={index === WORDMARK_STROKES.length - 1 ? "is-flourish" : undefined}
              style={phase === "writing" ? { strokeDasharray: "1 2", strokeDashoffset: 1 } : undefined}>
              {/* Bản giữa dùng để đo nét và dẫn đường cho ngòi bút. Nó dày hơn một chút để những nét
                  chạy đúng theo hướng ngòi (như nét hất lên của chữ L) không mỏng tới mức biến mất. */}
              <path ref={(node) => { paths.current[index] = node; }} className="pen-wordmark-spine" d={d} pathLength={1} />
              {index < WORDMARK_STROKES.length - 1 && NIB_OFFSETS.map((offset) => <path key={offset} d={d} pathLength={1} transform={offset} />)}
            </g>
          ))}
        </svg>
        {phase !== "done" && <span ref={pen} className="pen-wordmark-pen" aria-hidden="true">
          <svg viewBox="0 0 132 24" width="132" height="24" focusable="false">
            <defs>
              <linearGradient id="pen-gold" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#f3dc9b" />
                <stop offset="0.55" stopColor="#c9a24f" />
                <stop offset="1" stopColor="#8f6a22" />
              </linearGradient>
              <linearGradient id="pen-lacquer" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#4a4656" />
                <stop offset="0.3" stopColor="#24222b" />
                <stop offset="1" stopColor="#141318" />
              </linearGradient>
            </defs>
            {/* Bút máy nằm nghiêng, đầu ngòi ở (1, 12): ngòi vàng, thân sơn mài đen, khoen vàng */}
            <path d="M1 12 C7 10.6 13 7.4 22 6.6 L22 17.4 C13 16.6 7 13.4 1 12 Z" fill="url(#pen-gold)" />
            <path d="M3 12 L15 12" stroke="#5c4413" strokeWidth="0.7" strokeLinecap="round" />
            <circle cx="15.6" cy="12" r="1.1" fill="#5c4413" />
            <path d="M22 6.2 L33 5.2 L33 18.8 L22 17.8 Z" fill="url(#pen-lacquer)" />
            <rect x="33" y="4.6" width="3" height="14.8" rx="0.8" fill="url(#pen-gold)" />
            <rect x="36" y="4.6" width="78" height="14.8" rx="2" fill="url(#pen-lacquer)" />
            <rect x="38" y="6.4" width="74" height="1.6" rx="0.8" fill="#fff" fillOpacity="0.22" />
            <rect x="106" y="4.6" width="2.6" height="14.8" fill="url(#pen-gold)" />
            <path d="M114 4.6 H122 A7.4 7.4 0 0 1 122 19.4 H114 Z" fill="url(#pen-lacquer)" />
            <circle cx="126" cy="12" r="1.6" fill="url(#pen-gold)" />
          </svg>
        </span>}
      </span>
    </div>
  );
}
