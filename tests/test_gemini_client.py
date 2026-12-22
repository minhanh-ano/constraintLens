import os
import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from google.genai import Client, _transformers
from google.genai.errors import ClientError

import assistant
import gemini_client
import phase3_ai

KEY = "secret-key"


class GeminiClientTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.dict(os.environ, {"GEMINI_DRAFT_MODEL": "gemini-3.6-flash"}))
        self.client = MagicMock()
        factory = self.enterContext(patch.object(gemini_client.genai, "Client"))
        factory.return_value.__enter__.return_value = self.client
        self.call = self.client.models.generate_content

    def _models(self):
        return [item.kwargs["model"] for item in self.call.call_args_list]

    def test_uses_configured_model_first(self):
        self.call.return_value = SimpleNamespace(text="chào")
        self.assertEqual(gemini_client.generate("X", "p", KEY, str), ("chào", "gemini-3.6-flash"))
        self.assertEqual(self._models(), ["gemini-3.6-flash"])

    def test_falls_through_and_logs_status_without_leaking(self):
        self.call.side_effect = [
            ClientError(404, {"error": {"message": f"no model {KEY}"}}), SimpleNamespace(text="không phải json"),
            SimpleNamespace(text='{"updates": [], "unmatched_notes": ["a"]}'),
        ]
        with self.assertLogs("parser", "WARNING") as logs:
            result = phase3_ai._call_gemini_json("bí mật", phase3_ai._GeminiStandupPayload, KEY)
        self.assertEqual(result.unmatched_notes, ["a"])
        self.assertEqual(self._models(), ["gemini-3.6-flash", *gemini_client.BACKUP_MODELS])
        text = "\n".join(logs.output)
        self.assertIn("status=404", text)
        self.assertNotIn(KEY, text)
        self.assertNotIn("bí mật", text)

    def test_all_failures_return_none(self):
        self.call.side_effect = RuntimeError("x")
        with self.assertLogs("parser", "WARNING"):
            self.assertIsNone(assistant.ask_gemini("mẹo thuyết trình", None, KEY))

    def test_response_schemas_are_accepted_by_developer_api(self):
        api = Client(api_key=KEY)
        for schema in (phase3_ai._GeminiBreakdownPayload, phase3_ai._GeminiStandupPayload,
                       phase3_ai._GeminiWhatIfPayload, phase3_ai._GeminiWeeklyReportPayload):
            with self.subTest(schema.__name__):
                _transformers.t_schema(api._api_client, schema)

    def test_no_key_makes_no_call(self):
        self.assertIsNone(gemini_client.generate("X", "p", " ", str))
        self.call.assert_not_called()

    def test_stops_when_time_is_up(self):
        self.call.side_effect = RuntimeError("x")
        with patch.object(gemini_client, "monotonic", side_effect=[0, 0, 0, 30, 30]), self.assertLogs("parser", "WARNING"):
            self.assertIsNone(gemini_client.generate("X", "p", KEY, str))
        self.assertEqual(len(self._models()), 1)


if __name__ == "__main__":
    unittest.main()
