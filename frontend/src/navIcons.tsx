// Icon cho ba mục ở thanh bên. Đổi icon chỉ cần sửa file này.
// Muốn dùng ảnh tự vẽ: đặt file vào public/icons/ (ví dụ nav-setup.png), rồi thay
// component tương ứng bằng: () => <img src="/icons/nav-setup.png" alt="" width={26} height={26} />
// Ô chứa icon luôn là 26×26px và căn giữa, nên ảnh vuông bất kỳ đều vừa.
import type { ComponentType } from "react";
import { NavBoardIcon, NavGanttIcon, NavSetupIcon } from "./MethodIcons";
import type { Workspace } from "./types";


export const NAV_ICONS: Record<Workspace, ComponentType> = {
  setup: NavSetupIcon,
  planning: NavBoardIcon,
  recovery: NavGanttIcon,
};
