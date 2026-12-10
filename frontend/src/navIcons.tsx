// Icon cho ba mục ở thanh bên. Đổi icon chỉ cần sửa file này.
// Muốn dùng ảnh tự vẽ: đặt file vào public/icons/ (ví dụ nav-setup.png), rồi thay
// component tương ứng bằng: () => <img src="/icons/nav-setup.png" alt="" width={26} height={26} />
// Ô chứa icon luôn là 26×26px và căn giữa, nên ảnh vuông bất kỳ đều vừa.
import type { ComponentType } from "react";
import { ChartGantt, ClipboardList, LayoutGrid } from "lucide-react";
import type { Workspace } from "./types";

const lucide = (Icon: typeof LayoutGrid): ComponentType => () => <Icon size={22} strokeWidth={1.75} aria-hidden="true" />;

export const NAV_ICONS: Record<Workspace, ComponentType> = {
  setup: lucide(ClipboardList),
  planning: lucide(LayoutGrid),
  recovery: lucide(ChartGantt),
};
