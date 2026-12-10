import { useRef, useState } from "react";
import { Check, ImagePlus, X } from "lucide-react";
import { AVATAR_EMOJIS, compressAvatar, MemberFace, memberInitial, memberTone, NOTE_TONES, TONE_NAMES } from "./memberLook";
import type { MemberAvatar, ProjectMember } from "./types";

/** Tờ giấy nhỏ để mỗi bạn tự chọn màu note và hình đại diện của mình. */
export function AvatarPicker({ member, members, onChange, onClose }: {
  member: ProjectMember;
  members: readonly ProjectMember[];
  onChange: (avatar: MemberAvatar) => void;
  onClose: () => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const avatar = member.avatar ?? {};
  const tone = memberTone(member, members);
  const face = avatar.image ? "image" : avatar.emoji ? "emoji" : "initial";

  async function upload(file?: File) {
    if (!file) return;
    setError("");
    setBusy(true);
    try {
      onChange({ ...avatar, image: await compressAvatar(file), emoji: undefined });
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Không tải được ảnh.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="avatar-picker" data-note-tone={tone} role="group" aria-label={`Cá nhân hoá cho ${member.name}`}>
      <div className="avatar-picker-head">
        <MemberFace member={member} members={members} className="avatar avatar-large" />
        <p><b>{member.name}</b><span>Chọn màu giấy và hình đại diện. Việc của bạn ấy trên bảng sẽ đổi theo.</span></p>
        <button type="button" className="button quiet icon-button" aria-label="Đóng" onClick={onClose}><X size={15} aria-hidden="true" /></button>
      </div>

      <p className="avatar-picker-label" id={`tone-${member.id}`}>Màu giấy note</p>
      <div className="avatar-tones" role="radiogroup" aria-labelledby={`tone-${member.id}`}>
        {Array.from({ length: NOTE_TONES }, (_, index) => (
          <button key={index} type="button" role="radio" aria-checked={tone === String(index)} aria-label={TONE_NAMES[index]} title={TONE_NAMES[index]}
            className="avatar-tone" data-note-tone={index} onClick={() => onChange({ ...avatar, tone: index })}>
            {tone === String(index) && <Check size={14} aria-hidden="true" />}
          </button>
        ))}
      </div>

      <p className="avatar-picker-label" id={`face-${member.id}`}>Hình đại diện</p>
      <div className="avatar-faces" role="radiogroup" aria-labelledby={`face-${member.id}`}>
        <button type="button" role="radio" aria-checked={face === "initial"} className="avatar-face-option is-initial" title="Chữ cái đầu"
          aria-label="Dùng chữ cái đầu của tên" onClick={() => onChange({ tone: avatar.tone })}>{memberInitial(member.name)}</button>
        {AVATAR_EMOJIS.map((emoji) => (
          <button key={emoji} type="button" role="radio" aria-checked={avatar.emoji === emoji && !avatar.image} className="avatar-face-option"
            aria-label={`Dùng ${emoji}`} onClick={() => onChange({ tone: avatar.tone, emoji })}>{emoji}</button>
        ))}
      </div>

      <div className="avatar-upload">
        <button type="button" className="button" disabled={busy} onClick={() => fileInput.current?.click()}>
          <ImagePlus size={15} aria-hidden="true" /> {busy ? "Đang nén ảnh..." : avatar.image ? "Đổi ảnh khác" : "Tải ảnh của bạn"}
        </button>
        {avatar.image && <button type="button" className="button quiet" onClick={() => onChange({ tone: avatar.tone })}>Bỏ ảnh</button>}
        <small>Ảnh được thu nhỏ còn vài KB và lưu chung trong dự án.</small>
        <input ref={fileInput} type="file" accept="image/*" hidden aria-label="Chọn ảnh đại diện"
          onChange={(event) => { void upload(event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} />
      </div>
      {error && <p className="date-error" role="alert">{error}</p>}
    </div>
  );
}
