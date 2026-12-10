// Icon nhỏ nét mực cho các trang Kế hoạch, Tiến độ, Thiết lập: cùng kiểu với icon thanh bên
// (nét mực tròn đầu, tô màu giấy note). Dùng thay icon lucide ở tiêu đề mục, nút chọn chế độ xem
// và nút xuất lịch. Nhận cùng prop `size`, `className` như lucide nên đổi chỗ nào cũng chỉ một dòng.
// Đứng yên; chỉ nhúc nhích khi rê chuột vào nút chứa nó (tắt hẳn khi bật "giảm chuyển động").
import type { ReactNode, SVGProps } from "react";

type InkProps = Omit<SVGProps<SVGSVGElement>, "children"> & { size?: number | string };

const ink = { fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const NOTE = { yellow: "#ffe27a", blue: "#a8dcff", pink: "#ffc2d1", green: "#bfeaa9", paper: "#fff" };

function Ink({ size = 18, className, children, ...rest }: InkProps & { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={`ink-icon ${className ?? ""}`} aria-hidden="true" {...rest}>
      {children}
    </svg>
  );
}

/** Bảng: bốn tờ note nhỏ. */
export function InkBoard(props: InkProps) {
  return (
    <Ink {...props}>
      <rect className="ink-wiggle" {...ink} fill={NOTE.yellow} x="3" y="3" width="8" height="8" rx="1" />
      <rect {...ink} fill={NOTE.blue} x="13" y="3" width="8" height="8" rx="1" />
      <rect {...ink} fill={NOTE.pink} x="3" y="13" width="8" height="8" rx="1" />
      <rect className="ink-wiggle" {...ink} fill={NOTE.green} x="13" y="13" width="8" height="8" rx="1" />
    </Ink>
  );
}

/** Danh sách: tờ giấy có ba dòng gạch đầu dòng. */
export function InkList(props: InkProps) {
  return (
    <Ink {...props}>
      <rect {...ink} fill={NOTE.paper} x="3.5" y="3" width="17" height="18" rx="2" />
      <circle cx="7.5" cy="8" r="1.2" fill={NOTE.pink} stroke="currentColor" strokeWidth="1.2" />
      <circle cx="7.5" cy="12.5" r="1.2" fill={NOTE.blue} stroke="currentColor" strokeWidth="1.2" />
      <circle cx="7.5" cy="17" r="1.2" fill={NOTE.green} stroke="currentColor" strokeWidth="1.2" />
      <path className="ink-draw" {...ink} d="M10.5 8h6.5M10.5 12.5h6.5M10.5 17h4.5" />
    </Ink>
  );
}

/** Lịch dạng thanh (Gantt): ba thanh màu so le. */
export function InkGantt(props: InkProps) {
  return (
    <Ink {...props}>
      <path {...ink} d="M3 3v18h18" opacity="0.6" />
      <rect className="ink-slide" {...ink} fill={NOTE.yellow} x="5.5" y="5" width="8" height="3.4" rx="1.1" />
      <rect className="ink-slide s2" {...ink} fill={NOTE.blue} x="9" y="10" width="8.5" height="3.4" rx="1.1" />
      <rect className="ink-slide s3" {...ink} fill={NOTE.green} x="12.5" y="15" width="7" height="3.4" rx="1.1" />
    </Ink>
  );
}

/** Lịch từng ngày: tờ lịch có ngày được khoanh. */
export function InkCalendar(props: InkProps) {
  return (
    <Ink {...props}>
      <rect {...ink} fill={NOTE.paper} x="3" y="5" width="18" height="16" rx="2" />
      <path {...ink} fill={NOTE.pink} d="M3 9V7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2Z" />
      <path {...ink} d="M8 3v4M16 3v4" />
      <path {...ink} d="M7 13h.01M11 13h.01M7 17h.01M11 17h.01" strokeWidth="2.2" />
      <circle className="ink-wiggle" {...ink} fill={NOTE.yellow} cx="16" cy="15" r="2.6" />
    </Ink>
  );
}

/** Thành viên: hai bạn đứng cạnh nhau. */
export function InkPeople(props: InkProps) {
  return (
    <Ink {...props}>
      <circle {...ink} fill={NOTE.blue} cx="15.5" cy="8" r="3" />
      <path {...ink} fill={NOTE.blue} d="M10.5 20c.3-3.2 2.3-5.2 5-5.2s4.7 2 5 5.2Z" />
      <circle className="ink-wiggle" {...ink} fill={NOTE.yellow} cx="8.5" cy="9" r="3.2" />
      <path {...ink} fill={NOTE.yellow} d="M3 20.5c.3-3.6 2.5-5.7 5.5-5.7s5.2 2.1 5.5 5.7Z" />
    </Ink>
  );
}

/** Thử "Nếu–Thì": bình thí nghiệm có bọt. */
export function InkFlask(props: InkProps) {
  return (
    <Ink {...props}>
      <path {...ink} fill={NOTE.paper} d="M9.5 3h5M10.5 3v5.5L5 18.2A2 2 0 0 0 6.8 21h10.4a2 2 0 0 0 1.8-2.8L13.5 8.5V3" />
      <path {...ink} fill={NOTE.green} d="M7.3 14h9.4l2.3 4.2a2 2 0 0 1-1.8 2.8H6.8A2 2 0 0 1 5 18.2Z" />
      <circle className="ink-bubble" cx="11" cy="17" r="1" fill="currentColor" />
      <circle className="ink-bubble b2" cx="14" cy="16" r="0.8" fill="currentColor" />
    </Ink>
  );
}

/** Báo cáo tiến độ: kẹp giấy có dấu tick. */
export function InkClipboard(props: InkProps) {
  return (
    <Ink {...props}>
      <rect {...ink} fill={NOTE.paper} x="4.5" y="4" width="15" height="17.5" rx="2" />
      <rect {...ink} fill={NOTE.yellow} x="8.5" y="2.5" width="7" height="3.4" rx="1.1" />
      <path className="ink-draw" {...ink} strokeWidth="2" d="M8 13l2.3 2.3L16 9.8" />
    </Ink>
  );
}

/** So sánh kế hoạch: hai thanh cũ / mới chồng lên nhau. */
export function InkCompare(props: InkProps) {
  return (
    <Ink {...props}>
      <rect {...ink} fill={NOTE.paper} x="3" y="5.5" width="12" height="4.5" rx="1.3" strokeDasharray="2.2 2" />
      <rect className="ink-slide" {...ink} fill={NOTE.blue} x="7" y="14" width="14" height="4.5" rx="1.3" />
      <path {...ink} d="M9 10.5v2.8m0 0-1.4-1.4M9 13.3l1.4-1.4" />
    </Ink>
  );
}

/** Lên lịch: đồng hồ cát nhỏ. */
export function InkSchedule(props: InkProps) {
  return (
    <Ink {...props}>
      <path {...ink} d="M6 3h12M6 21h12" />
      <path {...ink} fill={NOTE.paper} d="M7.5 3c0 4.5 4.5 5.5 4.5 9s-4.5 4.5-4.5 9h9c0-4.5-4.5-5.5-4.5-9s4.5-4.5 4.5-9Z" />
      <path className="ink-sand" {...ink} fill={NOTE.yellow} d="M9.3 19.6c.6-2 2.7-2.8 2.7-4.3 0 1.5 2.1 2.3 2.7 4.3Z" />
    </Ink>
  );
}

/** Bản nháp AI: tờ giấy có ngôi sao lấp lánh. */
export function InkSpark(props: InkProps) {
  return (
    <Ink {...props}>
      <path className="ink-wiggle" {...ink} fill={NOTE.yellow} d="M10.5 3.5c.7 3.7 2.3 5.3 6 6-3.7.7-5.3 2.3-6 6-.7-3.7-2.3-5.3-6-6 3.7-.7 5.3-2.3 6-6Z" />
      <path {...ink} d="M18.5 14.5v5M16 17h5" />
    </Ink>
  );
}

/** Xuất lịch sang lịch điện thoại: tờ lịch có dấu cộng. */
export function InkCalendarAdd(props: InkProps) {
  return (
    <Ink {...props}>
      <rect {...ink} fill={NOTE.paper} x="3" y="5" width="18" height="16" rx="2" />
      <path {...ink} fill={NOTE.blue} d="M3 9V7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2Z" />
      <path {...ink} d="M8 3v4M16 3v4" />
      <path {...ink} strokeWidth="2" d="M12 12.5v5M9.5 15h5" />
    </Ink>
  );
}

/** Bảng tính CSV: tờ giấy kẻ ô. */
export function InkSheet(props: InkProps) {
  return (
    <Ink {...props}>
      <rect {...ink} fill={NOTE.paper} x="4" y="3" width="16" height="18" rx="2" />
      <path {...ink} fill={NOTE.green} d="M4 8.5V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v3.5Z" />
      <path {...ink} d="M4 13.5h16M10 8.5V21" opacity="0.7" />
    </Ink>
  );
}

/** Ảnh: khung ảnh có núi và mặt trời. */
export function InkImage(props: InkProps) {
  return (
    <Ink {...props}>
      <rect {...ink} fill={NOTE.paper} x="3" y="4" width="18" height="16" rx="2" />
      <path {...ink} fill={NOTE.green} d="M3.8 18.5 9 12.5l3.5 3.8 2.5-2.6 5.2 4.8Z" />
      <circle className="ink-wiggle" {...ink} fill={NOTE.yellow} cx="15.5" cy="8.5" r="1.8" />
    </Ink>
  );
}

/** In / lưu PDF: máy in nhả tờ giấy. */
export function InkPrinter(props: InkProps) {
  return (
    <Ink {...props}>
      <path {...ink} fill={NOTE.paper} d="M7 8V3h10v5" />
      <rect {...ink} fill={NOTE.pink} x="3" y="8" width="18" height="8.5" rx="2" />
      <rect className="ink-slide" {...ink} fill={NOTE.paper} x="7" y="13.5" width="10" height="7.5" rx="1" />
    </Ink>
  );
}
