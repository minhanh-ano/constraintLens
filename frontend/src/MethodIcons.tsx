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
