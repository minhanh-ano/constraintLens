// Icon nét mực cho ba cách bắt đầu dự án ở màn chào. Chuyển động nhẹ liên tục,
// rõ hơn khi rê chuột vào tấm note; tắt hẳn nếu máy bật "giảm chuyển động".

const ink = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" } as const;

export function AiSparkIcon() {
  return (
    <svg className="mi mi-ai" viewBox="0 0 32 32" width="34" height="34" aria-hidden="true">
      <path className="mi-ai-big" {...ink} fill="#fff6c2" d="M14 5.5c.9 4.6 2.9 6.6 7.5 7.5-4.6.9-6.6 2.9-7.5 7.5-.9-4.6-2.9-6.6-7.5-7.5 4.6-.9 6.6-2.9 7.5-7.5Z" />
      <path className="mi-ai-s1" {...ink} d="M24.5 4v4.5M22.25 6.25h4.5" />
      <path className="mi-ai-s2" {...ink} d="M23.5 20.5v5M21 23h5" />
      <circle className="mi-ai-dot" cx="6.5" cy="24.5" r="1.3" fill="currentColor" />
    </svg>
  );
}

export function ChecklistIcon() {
  return (
    <svg className="mi mi-list" viewBox="0 0 32 32" width="34" height="34" aria-hidden="true">
      <rect {...ink} fill="#fff" x="6" y="4.5" width="20" height="23" rx="2.5" transform="rotate(-3 16 16)" />
      <g transform="rotate(-3 16 16)">
        <path className="mi-list-check c1" {...ink} strokeWidth="2.1" d="M9.5 11l1.6 1.6 3-3.2" />
        <path className="mi-list-check c2" {...ink} strokeWidth="2.1" d="M9.5 17.5l1.6 1.6 3-3.2" />
        <path {...ink} d="M17 11.2h5.5M17 17.7h5.5M10 23.8h12.5" opacity="0.55" />
      </g>
    </svg>
  );
}

export function TemplateStackIcon() {
  return (
    <svg className="mi mi-stack" viewBox="0 0 32 32" width="34" height="34" aria-hidden="true">
      <path className="mi-stack-3" {...ink} fill="#d9f2cc" d="M16 20.5 4.5 15 16 9.5 27.5 15 16 20.5Z" transform="translate(0 6)" />
      <path className="mi-stack-2" {...ink} fill="#ecf9e4" d="M16 20.5 4.5 15 16 9.5 27.5 15 16 20.5Z" transform="translate(0 2)" />
      <path className="mi-stack-1" {...ink} fill="#fff" d="M16 20.5 4.5 15 16 9.5 27.5 15 16 20.5Z" transform="translate(0 -2)" />
    </svg>
  );
}

// ---- Icon thanh bên: đứng yên, chuyển động khi rê chuột hoặc khi đang mở mục đó ----
export function NavSetupIcon() {
  return (
    <svg className="mi mi-nav mi-clip" viewBox="0 0 26 26" width="24" height="24" aria-hidden="true">
      <rect {...ink} fill="#fff" x="5" y="4.5" width="16" height="18.5" rx="2.2" />
      <rect {...ink} fill="#ffe27a" x="9" y="2.8" width="8" height="3.6" rx="1.2" />
      <path className="mi-list-check c1" {...ink} strokeWidth="2" d="M8.5 12l1.5 1.5 2.6-2.8" />
      <path className="mi-list-check c2" {...ink} strokeWidth="2" d="M8.5 18l1.5 1.5 2.6-2.8" />
      <path {...ink} d="M15 12.2h3M15 18.2h3" opacity="0.5" />
    </svg>
  );
}

export function NavBoardIcon() {
  return (
    <svg className="mi mi-nav mi-board" viewBox="0 0 26 26" width="24" height="24" aria-hidden="true">
      <rect className="mi-note n1" {...ink} fill="#ffe27a" x="3.5" y="3.5" width="8.5" height="8.5" rx="1" />
      <rect className="mi-note n2" {...ink} fill="#a8dcff" x="14" y="3.5" width="8.5" height="8.5" rx="1" />
      <rect className="mi-note n3" {...ink} fill="#ffc2d1" x="3.5" y="14" width="8.5" height="8.5" rx="1" />
      <rect className="mi-note n4" {...ink} fill="#bfeaa9" x="14" y="14" width="8.5" height="8.5" rx="1" />
    </svg>
  );
}

export function NavGanttIcon() {
  return (
    <svg className="mi mi-nav mi-gantt" viewBox="0 0 26 26" width="24" height="24" aria-hidden="true">
      <path {...ink} d="M3.5 3.5v19h19" opacity="0.6" />
      <rect className="mi-bar b1" {...ink} fill="#ffe27a" x="6.5" y="6" width="8" height="3.6" rx="1.2" />
      <rect className="mi-bar b2" {...ink} fill="#a8dcff" x="10" y="11.2" width="9" height="3.6" rx="1.2" />
      <rect className="mi-bar b3" {...ink} fill="#bfeaa9" x="13.5" y="16.4" width="7" height="3.6" rx="1.2" />
    </svg>
  );
}

/** Dấu tick lớn khi xong phần chuẩn bị: tự vẽ ra một lần rồi nảy nhẹ. */
export function DoneCheckIcon() {
  return (
    <svg className="mi mi-done" viewBox="0 0 32 32" width="30" height="30" aria-hidden="true">
      <path {...ink} strokeWidth="3" d="M8 16.5l5.5 5.5L24.5 10" />
    </svg>
  );
}

/** Bong bóng chat có ba chấm "đang gõ" cho nút Hỏi trợ lý. */
export function ChatBubbleIcon() {
  return (
    <svg className="mi mi-chat" viewBox="0 0 26 26" width="22" height="22" aria-hidden="true">
      <path {...ink} d="M5 5.5h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9l-5 4v-4H5a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2Z" />
      <circle className="mi-dot d1" cx="8.5" cy="12" r="1.4" fill="currentColor" />
      <circle className="mi-dot d2" cx="13" cy="12" r="1.4" fill="currentColor" />
      <circle className="mi-dot d3" cx="17.5" cy="12" r="1.4" fill="currentColor" />
    </svg>
  );
}
