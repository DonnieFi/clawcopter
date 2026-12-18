from __future__ import annotations

import base64
import hashlib
import json
import os
import socket
import sys
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest import mock

from PIL import Image, PngImagePlugin

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import compare_provider as provider  # noqa: E402


class _StubHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def do_POST(self) -> None:
        length = int(self.headers.get("Content-Length", "0"))
        body = self.rfile.read(length)
        self.server.requests.append(
            {
                "method": "POST",
                "path": self.path,
                "headers": dict(self.headers),
                "body": body,
            }
        )
        callback = self.server.callback
        status, payload, delay = callback(self.path, body)
        if delay > 0:
            time.sleep(delay)
        try:
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_GET(self) -> None:
        self.send_response(404)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def log_message(self, format: str, *args: object) -> None:
        return


class StubVisionServer:
    def __init__(self, callback) -> None:
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), _StubHandler)
        self.httpd.daemon_threads = True
        self.httpd.callback = callback
        self.httpd.requests = []
        self.thread = threading.Thread(
            target=self.httpd.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True
        )
        self.thread.start()

    @property
    def url(self) -> str:
        host, port = self.httpd.server_address[:2]
        return f"http://{host}:{port}"

    @property
    def requests(self) -> list[dict]:
        return self.httpd.requests

    def set_callback(self, callback) -> None:
        self.httpd.callback = callback

    def close(self) -> None:
        self.httpd.shutdown()
        self.httpd.server_close()
        self.thread.join(timeout=2)


def ollama_response(
    content: str | dict = "",
    *,
    status: int = 200,
    delay: float = 0.0,
) -> tuple[int, bytes, float]:
    if isinstance(content, dict):
        content_bytes = json.dumps(content).encode("utf-8")
    else:
        content_bytes = str(content).encode("utf-8")
    document = {
        "model": "stub-vision",
        "message": {"role": "assistant", "content": content_bytes.decode("utf-8", "replace")},
        "done": True,
        "done_reason": "stop",
        "total_duration": 1_000_000,
        "load_duration": 100_000,
        "prompt_eval_duration": 200_000,
        "eval_duration": 300_000,
        "prompt_eval_count": 366,
        "eval_count": 27,
    }
    return status, json.dumps(document).encode("utf-8"), delay


def raw_response(payload: bytes, status: int = 200, delay: float = 0.0):
    return lambda path, body: (status, payload, delay)


def make_png(path: Path, color: tuple[int, int, int], text: dict[str, str] | None = None) -> Path:
    image = Image.new("RGB", (24, 18), color)
    info = PngImagePlugin.PngInfo()
    if text:
        for key, value in text.items():
            info.add_text(key, value)
    image.save(path, format="PNG", pnginfo=info)
    return path


class PhotographicProviderTests(unittest.TestCase):
    ENV_KEYS = (
        provider.PHOTOGRAPHIC_ENDPOINT_ENV,
        provider.PHOTOGRAPHIC_MODEL_ENV,
        provider.PHOTOGRAPHIC_TIMEOUT_ENV,
    )

    def setUp(self) -> None:
        self.tempdir = tempfile.TemporaryDirectory()
        self.addCleanup(self.tempdir.cleanup)
        self.root = Path(self.tempdir.name)
        self.saved_env = {key: os.environ.pop(key, None) for key in self.ENV_KEYS}
        self.addCleanup(self.restore_env)
        self.before = make_png(self.root / "scene-alpha.png", (160, 40, 40))
        self.after = make_png(self.root / "scene-beta.png", (40, 70, 160))

    def restore_env(self) -> None:
        for key, value in self.saved_env.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value

    def configure(
        self,
        endpoint: str | None,
        model: str | None = "stub-vision",
        timeout: str | None = "5",
    ) -> None:
        for key in self.ENV_KEYS:
            os.environ.pop(key, None)
        if endpoint is not None:
            os.environ[provider.PHOTOGRAPHIC_ENDPOINT_ENV] = endpoint
        if model is not None:
            os.environ[provider.PHOTOGRAPHIC_MODEL_ENV] = model
        if timeout is not None:
            os.environ[provider.PHOTOGRAPHIC_TIMEOUT_ENV] = timeout

    def stub(self, callback) -> StubVisionServer:
        server = StubVisionServer(callback)
        self.addCleanup(server.close)
        return server

    def compare(self, before: Path | None = None, after: Path | None = None, **kwargs):
        return provider.compare_observations(
            before or self.before,
            after or self.after,
            provider=provider.PHOTOGRAPHIC_PROVIDER,
            observation_class=kwargs.pop("observation_class", "synthetic-development"),
            **kwargs,
        )

    def test_missing_configuration_is_typed_and_fails_closed(self) -> None:
        cases = [
            (None, None, "5"),
            ("http://127.0.0.1:11434", None, "5"),
            (None, "stub-vision", "5"),
            ("http://127.0.0.1:11434", "stub-vision", "not-a-number"),
            ("http://127.0.0.1:11434", "stub-vision", "0"),
            ("http://127.0.0.1:11434", "stub-vision", "999"),
        ]
        for endpoint, model, timeout in cases:
            with self.subTest(endpoint=endpoint, model=model, timeout=timeout):
                self.configure(endpoint, model, timeout)
                with self.assertRaises(provider.PhotographicConfigurationError) as context:
                    self.compare()
                self.assertIsInstance(
                    context.exception, provider.PhotographicProviderUnavailable
                )
                self.assertIn("photographic provider", str(context.exception))

    def test_endpoint_must_be_a_loopback_http_base_url(self) -> None:
        rejected = [
            "http://example.com:11434",
            "http://192.168.1.10:11434",
            "https://127.0.0.1:11434",
            "http://user:pass@127.0.0.1:11434",
            "http://127.0.0.1:11434/api/chat",
            "http://127.0.0.1:11434/?x=1",
            "http://127.0.0.1:11434/#fragment",
            "ftp://127.0.0.1:11434",
            "http://[::ffff:192.168.1.1]:11434",
            "not-a-url",
        ]
        for endpoint in rejected:
            with self.subTest(endpoint=endpoint):
                self.configure(endpoint)
                with self.assertRaises(provider.PhotographicConfigurationError):
                    self.compare()

    def test_happy_path_loopback_protocol_and_synthetic_label(self) -> None:
        server = self.stub(
            lambda path, body: ollama_response(
                {"verdict": "changed", "summary": "A visible arrangement difference is present."}
            )
        )
        self.configure(server.url)
        before_hash = provider.sha256_file(self.before)
        after_hash = provider.sha256_file(self.after)
        result = self.compare()

        self.assertEqual(len(server.requests), 1)
        request = server.requests[0]
        self.assertEqual(request["path"], "/api/chat")
        payload = json.loads(request["body"])
        self.assertEqual(payload["model"], "stub-vision")
        self.assertIs(payload["stream"], False)
        self.assertIs(payload["think"], False)
        self.assertEqual(payload["options"]["temperature"], 0)
        self.assertLessEqual(payload["options"]["num_predict"], 160)
        self.assertEqual(payload["format"]["required"], ["verdict", "summary"])
        self.assertEqual(len(payload["messages"]), 1)
        message = payload["messages"][0]
        self.assertEqual(message["role"], "user")
        self.assertEqual(message["content"], provider.PHOTOGRAPHIC_PROMPT)
        self.assertEqual(len(message["images"]), 2)
        self.assertEqual(
            base64.b64decode(message["images"][0]), self.before.read_bytes()
        )
        self.assertEqual(
            base64.b64decode(message["images"][1]), self.after.read_bytes()
        )
        serialized = request["body"].decode("utf-8")
        self.assertNotIn("scene-alpha", serialized)
        self.assertNotIn("scene-beta", serialized)
        self.assertNotIn("pair-01", serialized)
        self.assertNotIn("changed-arrangement", serialized)
        self.assertNotIn("expectedVerdict", serialized)

        self.assertIs(result["ok"], True)
        self.assertEqual(result["provider"], "photographic")
        self.assertIs(result["photographic"], False)
        self.assertEqual(result["observationClass"], "synthetic-development")
        self.assertEqual(result["verdict"], "changed")
        self.assertIs(result["abstained"], False)
        self.assertEqual(result["summary"], "A visible arrangement difference is present.")
        self.assertEqual(result["beforeSha256"], before_hash)
        self.assertEqual(result["afterSha256"], after_hash)
        self.assertIs(result["syntheticInput"], True)
        self.assertGreaterEqual(result["inference"]["elapsedMs"], 0)
        self.assertEqual(result["inference"]["model"], "stub-vision")
        self.assertEqual(result["inference"]["totalDurationMs"], 1.0)
        self.assertEqual(result["inference"]["loadDurationMs"], 0.1)
        self.assertEqual(result["inference"]["promptEvalCount"], 366)
        self.assertEqual(
            result["inference"]["promptSha256"],
            hashlib.sha256(provider.PHOTOGRAPHIC_PROMPT.encode("utf-8")).hexdigest(),
        )

    def test_localhost_endpoint_resolves_to_loopback(self) -> None:
        server = self.stub(
            lambda path, body: ollama_response(
                {"verdict": "unchanged", "summary": "No visible difference."}
            )
        )
        port = server.httpd.server_address[1]
        self.configure(f"http://localhost:{port}")
        result = self.compare()
        self.assertEqual(result["verdict"], "unchanged")
        self.assertEqual(len(server.requests), 1)

    def test_recorded_photo_class_explicitly_allows_photographic_flag(self) -> None:
        server = self.stub(
            lambda path, body: ollama_response(
                {"verdict": "changed", "summary": "A visible arrangement difference is present."}
            )
        )
        self.configure(server.url)
        result = self.compare(observation_class="recorded-photo")
        self.assertIs(result["photographic"], True)
        self.assertEqual(result["observationClass"], "recorded-photo")
        self.assertIs(result["syntheticInput"], False)

    def test_unknown_observation_class_rejected(self) -> None:
        server = self.stub(lambda path, body: ollama_response({}))
        self.configure(server.url)
        with self.assertRaises(provider.MissingProviderError):
            self.compare(observation_class="mystery-class")
        self.assertEqual(len(server.requests), 0)

    def test_swapped_order_sends_images_and_preserves_role_hashes(self) -> None:
        server = self.stub(
            lambda path, body: ollama_response(
                {"verdict": "changed", "summary": "A visible arrangement difference is present."}
            )
        )
        self.configure(server.url)
        first = self.compare(self.before, self.after)
        second = self.compare(self.after, self.before)
        self.assertEqual(len(server.requests), 2)
        first_images = json.loads(server.requests[0]["body"])["messages"][0]["images"]
        second_images = json.loads(server.requests[1]["body"])["messages"][0]["images"]
        self.assertEqual(base64.b64decode(first_images[0]), self.before.read_bytes())
        self.assertEqual(base64.b64decode(first_images[1]), self.after.read_bytes())
        self.assertEqual(base64.b64decode(second_images[0]), self.after.read_bytes())
        self.assertEqual(base64.b64decode(second_images[1]), self.before.read_bytes())
        self.assertEqual(first["beforeSha256"], provider.sha256_file(self.before))
        self.assertEqual(first["afterSha256"], provider.sha256_file(self.after))
        self.assertEqual(second["beforeSha256"], provider.sha256_file(self.after))
        self.assertEqual(second["afterSha256"], provider.sha256_file(self.before))
        self.assertNotEqual(first["beforeSha256"], second["beforeSha256"])

    def test_unreachable_endpoint_fails_closed_typed(self) -> None:
        probe = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
        probe.close()
        self.configure(f"http://127.0.0.1:{port}", timeout="0.5")
        with self.assertRaises(provider.PhotographicEndpointError) as context:
            self.compare()
        self.assertIsInstance(context.exception, provider.PhotographicProviderUnavailable)
        self.assertIn("unreachable", str(context.exception))

    def test_timeout_fails_closed_typed(self) -> None:
        server = self.stub(
            lambda path, body: ollama_response(
                {"verdict": "changed", "summary": "A visible arrangement difference is present."},
                delay=1.5,
            )
        )
        self.configure(server.url, timeout="0.2")
        started = time.monotonic()
        with self.assertRaises(provider.PhotographicTimeoutError) as context:
            self.compare()
        elapsed = time.monotonic() - started
        self.assertLess(elapsed, 1.2)
        self.assertIsInstance(context.exception, provider.PhotographicEndpointError)
        self.assertIn("timed out", str(context.exception))

    def test_http_error_status_fails_typed(self) -> None:
        server = self.stub(raw_response(b'{"error":"model not found"}', status=500))
        self.configure(server.url)
        with self.assertRaises(provider.PhotographicHTTPError) as context:
            self.compare()
        self.assertIn("HTTP 500", str(context.exception))

    def test_provider_error_object_fails_typed(self) -> None:
        server = self.stub(
            raw_response(json.dumps({"error": "model not found"}).encode("utf-8"))
        )
        self.configure(server.url)
        with self.assertRaises(provider.PhotographicResponseError) as context:
            self.compare()
        self.assertIn("reported an error", str(context.exception))

    def test_malformed_json_and_envelope_fields_fail_typed(self) -> None:
        cases = [
            (b"not json", provider.MalformedPhotographicResponse),
            (b"[]", provider.MalformedPhotographicResponse),
            (b'{"message": "not-an-object"}', provider.PhotographicResponseFieldError),
            (b'{"message": {"role": "assistant"}}', provider.PhotographicResponseFieldError),
            (b'{"message": {"content": 5}}', provider.PhotographicResponseFieldError),
            (b'{"message": {"content": "   "}}', provider.PhotographicResponseFieldError),
            (
                b'{"message": {"content": "{\\"verdict\\":\\"changed\\""}}',
                provider.MalformedPhotographicResponse,
            ),
            (b'{"message": {"content": "\\"text\\""}}', provider.MalformedPhotographicResponse),
        ]
        for payload, expected in cases:
            with self.subTest(payload=payload):
                server = self.stub(raw_response(payload))
                self.configure(server.url)
                with self.assertRaises(expected):
                    self.compare()
                server.close()

    def test_substituted_model_is_rejected(self):
        payload = json.dumps({"model": "substitute", "message": {
            "content": json.dumps({"verdict": "changed", "summary": "A box moved."})
        }}).encode()
        server = self.stub(raw_response(payload))
        self.configure(server.url)
        with self.assertRaisesRegex(provider.PhotographicResponseFieldError, "model identity"):
            self.compare()

    def test_missing_and_invalid_response_fields_fail_typed(self) -> None:
        cases = [
            {"verdict": "changed"},
            {"summary": "x"},
            {"verdict": "maybe", "summary": "x"},
            {"verdict": "uncertain", "summary": "x"},
            {"verdict": "changed", "summary": ""},
            {"verdict": "changed", "summary": "   "},
            {"verdict": "changed", "summary": "x" * (provider.PHOTOGRAPHIC_MAX_SUMMARY_CHARS + 1)},
            {"verdict": "changed", "summary": 7},
            {"verdict": "changed", "summary": "x", "confidence": 0.9},
            {"verdict": "changed", "summary": "line one\nline two"},
            [],
        ]
        for content in cases:
            with self.subTest(content=content):
                server = self.stub(
                    lambda path, body, content=content: ollama_response(content)
                )
                self.configure(server.url)
                with self.assertRaises(provider.PhotographicResponseError):
                    self.compare()
                server.close()

    def test_answer_bearing_output_is_rejected(self) -> None:
        cases = [
            {"verdict": "changed", "summary": "x", "expectedVerdict": "changed"},
            {"verdict": "changed", "summary": "x", "answerKey": "changed"},
            {"verdict": "changed", "summary": "The expected verdict is changed."},
            {"verdict": "changed", "summary": "ground truth: changed"},
            {"verdict": "changed", "summary": "answer key says changed"},
        ]
        for content in cases:
            with self.subTest(content=content):
                server = self.stub(
                    lambda path, body, content=content: ollama_response(content)
                )
                self.configure(server.url)
                with self.assertRaises(provider.AnswerBearingOutputError):
                    self.compare()
                server.close()

    def test_answer_bearing_outer_response_key_is_rejected(self) -> None:
        document = {
            "model": "stub-vision",
            "message": {
                "role": "assistant",
                "content": json.dumps({"verdict": "changed", "summary": "x"}),
            },
            "answerKey": "changed",
        }
        server = self.stub(raw_response(json.dumps(document).encode("utf-8")))
        self.configure(server.url)
        with self.assertRaises(provider.AnswerBearingOutputError):
            self.compare()

    def test_answer_bearing_input_rejected_before_http(self) -> None:
        server = self.stub(
            lambda path, body: ollama_response(
                {"verdict": "changed", "summary": "A visible arrangement difference is present."}
            )
        )
        self.configure(server.url)

        keyed_png = make_png(
            self.root / "keyed.png", (10, 10, 10), {"AnswerKey": "changed"}
        )
        with self.assertRaises(provider.AnswerBearingInputError):
            self.compare(keyed_png, self.after)
        self.assertEqual(len(server.requests), 0)

        keyed_png_two = make_png(
            self.root / "keyed-two.png", (10, 10, 10), {"Description": "ground truth: changed"}
        )
        with self.assertRaises(provider.AnswerBearingInputError):
            self.compare(self.before, keyed_png_two)
        self.assertEqual(len(server.requests), 0)

        answer_doc = self.root / "answer-key.json"
        answer_doc.write_text(json.dumps({"expectedVerdict": "changed"}), encoding="utf-8")
        with self.assertRaises(provider.AnswerBearingInputError):
            self.compare(answer_doc, self.after)
        self.assertEqual(len(server.requests), 0)

        text_file = self.root / "plain.txt"
        text_file.write_text("not an image", encoding="utf-8")
        with self.assertRaises(provider.PhotographicInputError):
            self.compare(text_file, self.after)
        self.assertEqual(len(server.requests), 0)

        ppm_before, ppm_after = provider.write_scene(self.root / "ppm", "added")
        with self.assertRaises(provider.PhotographicInputError):
            self.compare(ppm_before, ppm_after)
        self.assertEqual(len(server.requests), 0)

        with self.assertRaises(provider.PhotographicInputError):
            self.compare(self.root / "missing-before.png", self.after)
        self.assertEqual(len(server.requests), 0)

    def test_compressed_ztxt_answer_bearing_input_rejected_before_http(self) -> None:
        server = self.stub(
            lambda path, body: ollama_response(
                {"verdict": "changed", "summary": "A visible arrangement difference is present."}
            )
        )
        self.configure(server.url)
        image = Image.new("RGB", (24, 18), (10, 20, 30))
        info = PngImagePlugin.PngInfo()
        info.add_text("Description", "ground truth: changed", zip=True)
        compressed = self.root / "compressed-ztxt.png"
        image.save(compressed, format="PNG", pnginfo=info)
        with self.assertRaises(provider.AnswerBearingInputError):
            self.compare(compressed, self.after)
        self.assertEqual(len(server.requests), 0)

    def test_bounded_response_and_content_limits(self) -> None:
        too_big = b"x" * (provider.PHOTOGRAPHIC_MAX_RESPONSE_BYTES + 10)
        server = self.stub(raw_response(too_big))
        self.configure(server.url)
        with self.assertRaises(provider.PhotographicResponseError):
            self.compare()
        server.close()

        oversized_content = (
            '{"verdict": "changed", "summary": "'
            + "x" * (provider.PHOTOGRAPHIC_MAX_CONTENT_CHARS + 10)
            + '"}'
        )
        server = self.stub(lambda path, body: ollama_response(oversized_content))
        self.configure(server.url)
        with self.assertRaises(provider.PhotographicResponseError):
            self.compare()

    def test_prompt_contains_no_answer_hints_or_paths(self) -> None:
        prompt = provider.PHOTOGRAPHIC_PROMPT
        self.assertFalse(provider._answer_bearing_text(prompt))
        for token in (
            "expected",
            "answer key",
            "ground truth",
            "pair-01",
            "pair-02",
            "pair-03",
            "changed-arrangement",
            "unchanged-arrangement",
            "unusable-view",
            "first.png",
            "second.png",
            "manifest",
        ):
            self.assertNotIn(token, prompt.lower())
        self.assertIn("first image is the earlier observation", prompt)
        self.assertIn("second image is the later observation", prompt)
        request = provider.build_photographic_request(
            "stub-vision", self.before.read_bytes(), self.after.read_bytes()
        )
        self.assertEqual(
            request["messages"][0]["content"], provider.PHOTOGRAPHIC_PROMPT
        )
        self.assertEqual(len(request["messages"][0]["images"]), 2)

    def test_synthetic_pixel_provider_behavior_unchanged_and_no_fallback(self) -> None:
        before, after = provider.write_scene(self.root / "synthetic", "added")
        result = provider.compare_observations(
            before,
            after,
            provider=provider.SYNTHETIC_PROVIDER,
            observation_class="synthetic-development",
        )
        self.assertEqual(result["verdict"], "changed")
        self.assertIs(result["photographic"], False)
        self.assertEqual(result["provider"], provider.SYNTHETIC_PROVIDER)
        with mock.patch.dict(os.environ, {}, clear=False):
            for key in self.ENV_KEYS:
                os.environ.pop(key, None)
            with self.assertRaises(provider.PhotographicProviderUnavailable):
                provider.compare_observations(
                    before,
                    after,
                    provider=provider.PHOTOGRAPHIC_PROVIDER,
                    observation_class="synthetic-development",
                )


if __name__ == "__main__":
    unittest.main()
