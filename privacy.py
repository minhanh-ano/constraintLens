"""Che dữ liệu cá nhân trước khi gửi ra ngoài (Gemini) và trả lại tên thật sau khi nhận.

Tên thành viên được thay bằng "Thành viên N"; email, số điện thoại và chuỗi giống khóa API bị xóa hẳn.
Mọi chỗ gọi Gemini có dữ liệu người dùng nhập đều dùng chung file này.
"""
from __future__ import annotations

import re
import unicodedata
from collections.abc import Iterable

_EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
# Ngày viết bằng số như 01-12-2026 không phải số điện thoại.
_PHONE = re.compile(r"(?<!\d)(?!\d{1,2}[.-]\d{1,2}[.-]\d{4})(?:\+?84|0)(?:[\s.-]?\d){9,10}(?!\d)")
_SECRET = re.compile(r"\b(?:AIza[0-9A-Za-z_-]{20,}|sk-[0-9A-Za-z_-]{16,})")
# Hai người cùng tên gọi: vẫn phải che, nhưng không đoán là ai.
SHARED_NAME = "Thành viên trùng tên"


def _fold(name: str) -> str:
    return " ".join(unicodedata.normalize("NFC", name).split()).casefold()


def _without_marks(name: str) -> str:
    text = unicodedata.normalize("NFD", name.replace("đ", "d").replace("Đ", "D"))
    return "".join(ch for ch in text if unicodedata.category(ch) != "Mn")


def member_aliases(names: Iterable[str]) -> dict[str, str]:
    """Tên thật -> bí danh. "Nguyễn Văn An" cũng được che khi người viết chỉ gọi "An"."""
    aliases: dict[str, str] = {}
    full = [unicodedata.normalize("NFC", " ".join(name.split())) for name in names]
    for index, name in enumerate(full, start=1):
        if name:
            aliases.setdefault(name, f"Thành viên {index}")
    taken = {_fold(name) for name in aliases}
    given: dict[str, list[tuple[str, str]]] = {}
    for name, alias in list(aliases.items()):
        if " " in name and _fold(name.split()[-1]) not in taken:
            given.setdefault(_fold(name.split()[-1]), []).append((name.split()[-1], alias))
    for people in given.values():
        aliases[people[0][0]] = people[0][1] if len(people) == 1 else SHARED_NAME
    return aliases


def redact_contacts(text: str) -> str:
    """Che email, số điện thoại và chuỗi giống khóa API."""
    text = _SECRET.sub("[đã che khóa]", unicodedata.normalize("NFC", text))
    text = _EMAIL.sub("[đã che email]", text)
    return _PHONE.sub("[đã che số điện thoại]", text)


def redact(text: str, aliases: dict[str, str], *, typed_by_user: bool = True) -> str:
    """Che thông tin liên hệ và tên thành viên.

    typed_by_user=True nhận cả tên viết thường và tên viết hoa không dấu. Với văn bản do máy ghép từ
    dữ liệu dự án thì so đúng hoa thường, để "chi tiết" không bị nhầm với thành viên tên Chi.
    """
    text = redact_contacts(text)
    lookup = {_fold(name): alias for name, alias in aliases.items()}
    patterns: list[tuple[str, str]] = []
    for name in aliases:
        source = r"\s+".join(map(re.escape, name.split()))
        patterns.append((name, f"(?i:{source})" if typed_by_user else source))
        plain = _without_marks(name)
        if typed_by_user and plain != name:
            lookup.setdefault(_fold(plain), aliases[name])
            patterns.append((plain, r"\s+".join(map(re.escape, plain.split()))))
    if not patterns:
        return text
    # Tên dài trước để "An Nhiên" không bị cắt thành "An"; quét một lượt để bí danh không bị thay tiếp.
    patterns.sort(key=lambda item: len(item[0]), reverse=True)
    pattern = re.compile(rf"(?<!\w)(?:{'|'.join(source for _, source in patterns)})(?!\w)")
    return pattern.sub(lambda match: lookup[_fold(match[0])], text)


def restore_names(text: str, aliases: dict[str, str]) -> str:
    """Đổi bí danh về tên đầy đủ để hiện cho người dùng."""
    names: dict[str, str] = {}
    for name, alias in aliases.items():
        if alias != SHARED_NAME:
            names.setdefault(alias.casefold(), name)
    return re.sub(r"(?<!\w)Thành viên \d+(?!\d)", lambda match: names.get(match[0].casefold(), match[0]),
                  text, flags=re.IGNORECASE)
