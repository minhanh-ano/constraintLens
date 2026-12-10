// Logo ConstraintLens: tờ giấy note vàng được ghim đỏ, ba thanh Gantt màu mực.
// Vẽ bằng SVG để nét ở mọi cỡ (favicon dùng cùng hình trong public/favicon.svg).
export function BrandLogo({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true" focusable="false">
      <g transform="rotate(5 24 27)">
        <rect x="7.5" y="11" width="34" height="33" rx="4" fill="#2b2a33" fillOpacity="0.2" transform="translate(1.2 1.8)" />
        <rect x="7.5" y="11" width="34" height="33" rx="4" fill="#fde07a" />
        <rect x="11" y="20.5" width="13" height="4.6" rx="2.3" fill="#2b2a33" />
        <rect x="15.5" y="27" width="21.5" height="4.6" rx="2.3" fill="#2b2a33" />
        <rect x="26" y="33.5" width="11" height="4.6" rx="2.3" fill="#2b2a33" />
      </g>
      <ellipse cx="26.6" cy="15.6" rx="3.4" ry="2.1" fill="#2b2a33" fillOpacity="0.18" />
      <path d="M25.6 15.4 26.9 11.4" stroke="#9e1c1c" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="27.4" cy="10.9" r="3" fill="#c92a2a" />
      <circle cx="28.4" cy="7.6" r="4" fill="#ea4444" />
    </svg>
  );
}
