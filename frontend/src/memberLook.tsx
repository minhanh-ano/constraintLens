import { UserRound } from "lucide-react";
import type { ProjectMember } from "./types";

// Mỗi thành viên có một màu giấy note riêng. Mặc định theo thứ tự trong nhóm, ai muốn thì tự chọn màu khác.
export const NOTE_TONES = 6;
export const TONE_NAMES = ["Vàng", "Xanh trời", "Hồng", "Xanh lá", "Tím", "Cam"];
export const AVATAR_EMOJIS = ["🌿", "🌻", "🍀", "🌙", "⭐", "🔥", "☕", "🎧", "📚", "🎨", "🚀", "🐱", "🐶", "🦊", "🐼", "🐧"];
export const MAX_AVATAR_IMAGE_CHARS = 40_000;

export function memberTone(member: ProjectMember | undefined, members: readonly ProjectMember[]): string {
  if (!member) return "none";
  const chosen = member.avatar?.tone;
  if (typeof chosen === "number" && chosen >= 0 && chosen < NOTE_TONES) return String(chosen);
  const index = members.findIndex((item) => item.id === member.id);
  return String((index < 0 ? 0 : index) % NOTE_TONES);
}

export function memberInitial(name: string) {
  return Array.from(name.trim())[0]?.toLocaleUpperCase("vi") ?? "?";
}

/** Hình đại diện tròn: ảnh nếu có, rồi emoji, cuối cùng là chữ cái đầu của tên. */
export function MemberFace({ member, members, className = "avatar", title }: {
  member: ProjectMember | undefined;
  members: readonly ProjectMember[];
  className?: string;
  title?: string;
}) {
  const avatar = member?.avatar;
  return (
    <span className={`${className} ${avatar?.image ? "has-image" : avatar?.emoji ? "has-emoji" : ""}`}
      data-note-tone={memberTone(member, members)} aria-hidden="true" title={title}>
      {!member ? <UserRound size={13} />
        : avatar?.image ? <img src={avatar.image} alt="" draggable={false} />
        : avatar?.emoji ? avatar.emoji
        : memberInitial(member.name)}
    </span>
  );
}

/** Thu ảnh về 96×96 (cắt giữa), nén WebP/JPEG để cả nhóm lưu chung trong dự án mà vẫn nhẹ. */
export async function compressAvatar(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Hãy chọn một file ảnh (JPG, PNG, WebP...).");
  if (file.size > 10 * 1024 * 1024) throw new Error("Ảnh lớn hơn 10 MB. Hãy chọn ảnh nhỏ hơn.");
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("Không đọc được ảnh này. Hãy thử ảnh khác."));
      element.src = url;
    });
    const size = 96;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Trình duyệt không xử lý được ảnh.");
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    context.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, size, size);
    for (const quality of [0.82, 0.65, 0.5]) {
      const webp = canvas.toDataURL("image/webp", quality);
      const data = webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/jpeg", quality);
      if (data.length <= MAX_AVATAR_IMAGE_CHARS) return data;
    }
    throw new Error("Ảnh vẫn quá nặng sau khi nén. Hãy thử ảnh khác.");
  } finally {
    URL.revokeObjectURL(url);
  }
}
