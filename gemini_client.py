"""Gọi Gemini cho các tính năng AI có phương án dự phòng (giai đoạn 3 và trợ lý).

Trả về None khi mọi model đều lỗi để nơi gọi chuyển sang luật nội bộ, nhưng luôn ghi log lý do
(không ghi khóa, prompt hay nội dung trả lời).
"""

from __future__ import annotations

from collections.abc import Callable
from time import monotonic
from typing import Any, TypeVar

from google import genai
from google.genai import types
from google.genai.errors import APIError

from parser import _LOG, _draft_model, _safe_model_id

# Thử sau model đang cấu hình cho phần lập kế hoạch (GEMINI_DRAFT_MODEL).
# Dòng 2.5 bị giới hạn người dùng từ 18/09/2026: https://ai.google.dev/gemini-api/docs/deprecations
BACKUP_MODELS = ("gemini-3.8-flash", "gemini-3.5-flash-lite")
_TOTAL_TIMEOUT_S = 32.0
# Một model bị treo không được chiếm hết thời gian của các model sau.
_ATTEMPT_TIMEOUT_S = 11.0
_MIN_ATTEMPT_S = 5.0

_T = TypeVar("_T")


def models_to_try() -> tuple[str, ...]:
    return tuple(dict.fromkeys((_draft_model(), *BACKUP_MODELS)))


def generate(feature: str, prompt: str, api_key: str, parse: Callable[[str], _T], **config: Any) -> tuple[_T, str] | None:
    """Trả về (kết quả đã đọc bằng `parse`, model) của model đầu tiên trả lời hợp lệ, hoặc None."""
    api_key = api_key.strip()
    if not api_key:
        return None
    deadline = monotonic() + _TOTAL_TIMEOUT_S
    for model in models_to_try():
        remaining = deadline - monotonic()
        if remaining < _MIN_ATTEMPT_S:
            break
        started = monotonic()
        try:
            with genai.Client(api_key=api_key, enterprise=False, http_options=types.HttpOptions(
                timeout=int(min(remaining, _ATTEMPT_TIMEOUT_S) * 1000), retry_options=types.HttpRetryOptions(attempts=1),
            )) as client:
                thinking = None if model.startswith("gemini-2") else types.ThinkingConfig(thinking_level="LOW")
                response = client.models.generate_content(
                    model=model, contents=prompt, config=types.GenerateContentConfig(thinking_config=thinking, **config))
            text = (response.text or "").strip()
            if not text or api_key in text:
                raise ValueError("empty or unsafe response")
            return parse(text), model
        except Exception as error:
            _LOG.warning(
                "Gemini feature=%s model=%s elapsed_ms=%d status=%s exception=%s",
                feature, _safe_model_id(model, api_key), (monotonic() - started) * 1000,
                error.code if isinstance(error, APIError) else None, type(error).__name__,
            )
    return None
