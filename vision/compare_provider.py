#!/usr/bin/env python3
"""Deterministic synthetic observation comparison.

The provider reads the bytes it is given. It does not accept an expected
finding, and it never reports photographic recognition. The generated ONNX
fixture in this crate is a different, explicit provider and is not a fallback.

The optional ``photographic`` provider is a real, explicitly configured local
HTTP vision adapter. It only talks to a loopback endpoint, sends only the
ordered image bytes, and fails closed with typed errors. When it is invoked on
synthetic observations it still reports ``photographic: false`` and preserves
the synthetic observation class; it never substitutes a fixture or pixel diff.
"""

from __future__ import annotations

import base64
import hashlib
import http.client
import ipaddress
import json
import os
import re
import socket
import subprocess
import time
import zlib
from urllib.parse import urlsplit
from pathlib import Path

SYNTHETIC_PROVIDER = "clawcopter.synthetic-pixel.v1"
PHOTOGRAPHIC_PROVIDER = "photographic"
VISION_FIXTURE_PROVIDER = "vision-fixture"
SYNTHETIC_CLASSES = ("synthetic-development", "synthetic-fixture")

PHOTOGRAPHIC_ENDPOINT_ENV = "CLAWCOPTER_PHOTOGRAPHIC_ENDPOINT"
PHOTOGRAPHIC_MODEL_ENV = "CLAWCOPTER_PHOTOGRAPHIC_MODEL"
PHOTOGRAPHIC_TIMEOUT_ENV = "CLAWCOPTER_PHOTOGRAPHIC_TIMEOUT"
PHOTOGRAPHIC_DEFAULT_TIMEOUT_S = 120.0
PHOTOGRAPHIC_MAX_TIMEOUT_S = 300.0
PHOTOGRAPHIC_MAX_IMAGE_BYTES = 8 * 1024 * 1024
PHOTOGRAPHIC_MAX_RESPONSE_BYTES = 256 * 1024
PHOTOGRAPHIC_MAX_CONTENT_CHARS = 2048
PHOTOGRAPHIC_MAX_SUMMARY_CHARS = 240
PHOTOGRAPHIC_VERDICTS = ("changed", "unchanged", "insufficient_evidence")

# Neutral prompt: ordered roles only. No filenames, scene labels, expected
# verdict, answer key or fixture metadata are interpolated.
PHOTOGRAPHIC_PROMPT = (
    "You are comparing two ordered images of the same indoor scene. "
    "The first image is the earlier observation. "
    "The second image is the later observation. "
    "Compare only what is visibly arranged in the scene. "
    "Return exactly one JSON object with exactly two fields:\n"
    '{"verdict": "changed" | "unchanged" | "insufficient_evidence", '
    '"summary": "<one short sentence>"}\n'
    "Decide in this order: "
    'first, if either image is too dark, blurred, obscured or otherwise '
    'unusable for comparison, the verdict is "insufficient_evidence"; '
    "otherwise, if a visible arrangement difference exists between the two "
    'images, the verdict is "changed"; '
    'otherwise the verdict is "unchanged". '
    "In summary, describe only visible layout differences or why the view is "
    "unusable. Do not speculate about contents, ownership or value. "
    "Do not include any other fields or text."
)

PHOTOGRAPHIC_RESPONSE_FORMAT = {
    "type": "object",
    "properties": {
        "verdict": {"type": "string", "enum": list(PHOTOGRAPHIC_VERDICTS)},
        "summary": {"type": "string"},
    },
    "required": ["verdict", "summary"],
    "additionalProperties": False,
}

_HEADER = re.compile(br"P6\n(\d+) (\d+)\n255\n")

_ANSWER_KEY_EXACT = {
    "answer",
    "answerkey",
    "answer_key",
    "correctanswer",
    "correct_answer",
    "correctverdict",
    "correct_verdict",
    "expected",
    "expectedfinding",
    "expected_finding",
    "expectedverdict",
    "expected_verdict",
    "expectedresult",
    "expected_result",
    "giftcount",
    "gift_count",
    "expected_present_count",
    "groundtruth",
    "ground_truth",
    "label",
    "labels",
    "referenceverdict",
    "reference_verdict",
    "truth",
}
_ANSWER_TEXT_MARKERS = (
    "expectedverdict",
    "expected_verdict",
    "expected verdict",
    "answerkey",
    "answer_key",
    "answer key",
    "groundtruth",
    "ground_truth",
    "ground truth",
    "expectedfinding",
    "expected_finding",
    "expected finding",
    "expected_present_count",
    "gift count",
    "giftcount",
    "correct answer",
    "golden answer",
    "reference verdict",
)


class ComparisonError(Exception):
    """The observations could not be compared."""


class PhotographicProviderUnavailable(ComparisonError):
    """The real photographic adapter is not selected or not installed."""


class PhotographicConfigurationError(PhotographicProviderUnavailable):
    """Endpoint or model configuration is missing or not loopback HTTP."""


class SyntheticRelabelError(ComparisonError):
    """A synthetic provider was asked to pretend its inputs were photographs."""


class MissingProviderError(ComparisonError):
    """The requested comparison provider does not exist."""


class VisionFixtureUnavailable(ComparisonError):
    """The explicit ONNX fixture provider could not run. No fallback is used."""


class PhotographicInputError(ComparisonError):
    """A photographic observation is unreadable, empty or not an image."""


class AnswerBearingError(ComparisonError):
    """An answer key or expected verdict was present in input or output."""


class AnswerBearingInputError(AnswerBearingError):
    """The observations carried an answer key, expected verdict or manifest."""


class AnswerBearingOutputError(AnswerBearingError):
    """The model response carried an answer key or expected verdict."""


class PhotographicResponseError(ComparisonError):
    """The local vision endpoint returned an invalid or unbounded response."""


class MalformedPhotographicResponse(PhotographicResponseError):
    """The HTTP body or model content was not valid bounded JSON."""


class PhotographicResponseFieldError(PhotographicResponseError):
    """The structured model response was missing or had invalid fields."""


class PhotographicEndpointError(PhotographicProviderUnavailable):
    """The configured loopback vision endpoint was unreachable or failed."""


class PhotographicTimeoutError(PhotographicEndpointError):
    """The local vision endpoint did not answer within the configured timeout."""


class PhotographicHTTPError(PhotographicEndpointError):
    """The local vision endpoint answered with a non-success HTTP status."""


class PhotographicConfig:
    __slots__ = ("endpoint", "host", "port", "model", "timeout")

    def __init__(
        self, endpoint: str, host: str, port: int, model: str, timeout: float
    ) -> None:
        self.endpoint = endpoint
        self.host = host
        self.port = port
        self.model = model
        self.timeout = timeout


def sha256_file(path: Path | str) -> str:
    data = Path(path).read_bytes()
    return hashlib.sha256(data).hexdigest()


def write_ppm(path: Path | str, width: int, height: int, pixels: bytes) -> None:
    """Write a binary P6 PPM. pixels is width*height*3 raw RGB bytes."""
    if len(pixels) != width * height * 3:
        raise ComparisonError("PPM body length does not match dimensions")
    header = f"P6\n{width} {height}\n255\n".encode("ascii")
    Path(path).write_bytes(header + pixels)


def write_scene(directory: Path | str, scene: str) -> tuple[Path, Path]:
    """Create a deterministic before/after pair. scene selects the pixels."""
    root = Path(directory)
    root.mkdir(parents=True, exist_ok=True)
    before = root / "before.ppm"
    after = root / "after.ppm"
    write_ppm(before, 32, 32, _scene_pixels(scene, "before"))
    write_ppm(after, 32, 32, _scene_pixels(scene, "after"))
    return before, after


def _scene_pixels(scene: str, role: str) -> bytes:
    if scene not in {"added", "unchanged", "ambiguous", "removed", "dark"}:
        raise ComparisonError(f"unknown synthetic scene {scene!r}")
    out = bytearray()
    for y in range(32):
        for x in range(32):
            if scene == "dark":
                colour = (1, 1, 1)
                if role == "after" and (x, y) == (4, 4):
                    colour = (5, 5, 5)
            else:
                colour = (20, 90, 30)
                marker = 8 <= x < 18 and 8 <= y < 18
                if scene == "added" and role == "after" and marker:
                    colour = (220, 20, 20)
                elif scene == "removed" and role == "before" and marker:
                    colour = (220, 20, 20)
                elif scene == "ambiguous" and role == "after" and (x, y) in {
                    (1, 1),
                    (3, 8),
                    (10, 2),
                    (20, 14),
                    (30, 30),
                }:
                    colour = (40, 110, 50)
            out.extend(colour)
    return bytes(out)


def read_ppm(path: Path | str) -> tuple[int, int, bytes]:
    file_path = Path(path)
    try:
        data = file_path.read_bytes()
    except OSError as exc:
        raise ComparisonError(f"unreadable observation {file_path}: {exc}") from exc
    if not data:
        raise ComparisonError(f"empty observation {file_path}")
    match = _HEADER.match(data)
    if match is None:
        raise ComparisonError(f"observation is not a supported PPM: {file_path}")
    width = int(match.group(1))
    height = int(match.group(2))
    if not 2 <= width <= 256 or not 2 <= height <= 256:
        raise ComparisonError("PPM dimensions are outside the synthetic range")
    body = data[match.end() :]
    if len(body) != width * height * 3:
        raise ComparisonError(f"truncated PPM: {file_path}")
    return width, height, body


def _marker(red: int, green: int, blue: int) -> bool:
    return red >= 200 and green <= 60 and blue <= 60


def compare_ppm_bytes(
    before: bytes,
    after: bytes,
    *,
    width: int,
    height: int,
    before_sha256: str,
    after_sha256: str,
    observation_class: str,
) -> dict:
    changed = 0
    added = 0
    removed = 0
    luminance = 0
    for index in range(0, len(before), 3):
        before_px = before[index : index + 3]
        after_px = after[index : index + 3]
        if max(abs(before_px[channel] - after_px[channel]) for channel in range(3)) >= 16:
            changed += 1
        before_marker = _marker(*before_px)
        after_marker = _marker(*after_px)
        if after_marker and not before_marker:
            added += 1
        if before_marker and not after_marker:
            removed += 1
        luminance += sum(after_px)
    mean_luminance = luminance / (width * height * 3)

    if mean_luminance < 18 or (0 < changed < 16 and added < 16 and removed < 16):
        verdict = "insufficient_evidence"
        abstained = True
        summary = (
            "Insufficient evidence. The view does not support a confident conclusion."
        )
    elif changed == 0:
        verdict = "unchanged"
        abstained = False
        summary = "No observable change between the ordered observations."
    elif added >= 16 and removed < 16:
        verdict = "changed"
        abstained = False
        summary = "A visible addition is present. Its contents are unknown."
    elif removed >= 16 and added < 16:
        verdict = "changed"
        abstained = False
        summary = (
            "A previously visible region is absent. "
            "Removal is not confirmed as a counted object."
        )
    else:
        verdict = "changed"
        abstained = False
        summary = "The arrangement changed. No distinct addition was isolated."

    return {
        "ok": True,
        "provider": SYNTHETIC_PROVIDER,
        "photographic": False,
        "observationClass": observation_class,
        "verdict": verdict,
        "abstained": abstained,
        "summary": summary,
        "changedPixels": changed,
        "addedMarkerPixels": added,
        "removedMarkerPixels": removed,
        "width": width,
        "height": height,
        "beforeSha256": before_sha256,
        "afterSha256": after_sha256,
    }


def _invalid(summary: str, observation_class: str, provider: str) -> dict:
    return {
        "ok": False,
        "provider": provider,
        "photographic": False,
        "observationClass": observation_class,
        "verdict": "invalid_observation",
        "abstained": True,
        "summary": summary,
        "changedPixels": 0,
        "addedMarkerPixels": 0,
        "removedMarkerPixels": 0,
        "width": 0,
        "height": 0,
        "beforeSha256": "",
        "afterSha256": "",
    }


def _compare_vision_fixture(before: Path, after: Path, observation_class: str) -> dict:
    binary = os.environ.get("CLAWCOPTER_VISION_BIN", "")
    if not binary or not Path(binary).is_file():
        raise VisionFixtureUnavailable(
            "vision-fixture provider is not available; refusing synthetic-pixel fallback"
        )
    model = os.environ.get("CLAWCOPTER_VISION_MODEL", "")
    if not model:
        raise VisionFixtureUnavailable("vision-fixture model path is not configured")
    completed = subprocess.run(
        [
            binary,
            "inspect",
            "--before",
            str(before),
            "--after",
            str(after),
            "--model",
            model,
            "--fixture-mode",
            "--json",
        ],
        check=False,
        capture_output=True,
        text=True,
        timeout=120,
    )
    if completed.returncode != 0:
        raise VisionFixtureUnavailable(
            "vision-fixture failed; refusing synthetic-pixel fallback: "
            + completed.stderr.strip()
        )
    import json

    try:
        report = json.loads(completed.stdout)
    except json.JSONDecodeError as exc:
        raise VisionFixtureUnavailable("vision-fixture returned non-JSON") from exc
    evidence = report.get("evidence") if isinstance(report, dict) else None
    summary = report.get("summary") if isinstance(report, dict) else None
    if not isinstance(evidence, dict) or evidence.get("scope") != "synthetic-fixture":
        raise SyntheticRelabelError("vision-fixture output is not labelled synthetic")
    if evidence.get("generatedFixtureModel") is not True:
        raise SyntheticRelabelError("vision-fixture model is not the generated fixture")
    if not isinstance(summary, dict):
        raise VisionFixtureUnavailable("vision-fixture report has no summary")
    verdict = summary.get("verdict")
    if verdict == "uncertain":
        verdict = "insufficient_evidence"
    if verdict not in {"changed", "unchanged", "insufficient_evidence"}:
        raise VisionFixtureUnavailable(f"unsupported vision verdict {verdict!r}")
    return {
        "ok": True,
        "provider": VISION_FIXTURE_PROVIDER,
        "photographic": False,
        "observationClass": observation_class,
        "verdict": verdict,
        "abstained": bool(summary.get("abstained")),
        "summary": f"Synthetic ONNX fixture verdict: {verdict}. Not photographic recognition.",
        "changedPixels": 0,
        "addedMarkerPixels": 0,
        "removedMarkerPixels": 0,
        "width": 0,
        "height": 0,
        "beforeSha256": sha256_file(before),
        "afterSha256": sha256_file(after),
    }


def _answer_bearing_key(key: str) -> bool:
    normalized = key.strip().lower().replace("-", "_")
    if normalized in _ANSWER_KEY_EXACT:
        return True
    return any(
        marker in normalized
        for marker in (
            "expectedverdict",
            "expected_verdict",
            "answerkey",
            "answer_key",
            "groundtruth",
            "ground_truth",
            "expectedfinding",
            "expected_finding",
            "expected_present_count",
            "giftcount",
            "gift_count",
        )
    )


def _answer_bearing_text(text: str) -> bool:
    lowered = text.lower()
    return any(marker in lowered for marker in _ANSWER_TEXT_MARKERS)


def _assert_no_answer_bearing(value: object, *, error_type: type[AnswerBearingError], context: str) -> None:
    if isinstance(value, dict):
        for key, item in value.items():
            if isinstance(key, str) and _answer_bearing_key(key):
                raise error_type(f"answer-bearing field {key!r} rejected in {context}")
            _assert_no_answer_bearing(item, error_type=error_type, context=context)
    elif isinstance(value, list):
        for item in value:
            _assert_no_answer_bearing(item, error_type=error_type, context=context)
    elif isinstance(value, str):
        if _answer_bearing_text(value):
            raise error_type(f"answer-bearing text rejected in {context}")


def _is_synthetic_class(observation_class: str) -> bool:
    return observation_class in SYNTHETIC_CLASSES or observation_class.startswith(
        "synthetic-"
    )


def _load_photographic_config() -> PhotographicConfig:
    endpoint = os.environ.get(PHOTOGRAPHIC_ENDPOINT_ENV, "").strip()
    model = os.environ.get(PHOTOGRAPHIC_MODEL_ENV, "").strip()
    if not endpoint:
        raise PhotographicConfigurationError(
            "photographic provider requires explicit loopback endpoint configuration "
            f"({PHOTOGRAPHIC_ENDPOINT_ENV}); refusing synthetic fallback"
        )
    if not model:
        raise PhotographicConfigurationError(
            "photographic provider requires explicit model configuration "
            f"({PHOTOGRAPHIC_MODEL_ENV}); refusing synthetic fallback"
        )
    if len(model) > 200 or any(ord(character) < 32 for character in model):
        raise PhotographicConfigurationError(
            "photographic provider model configuration is invalid"
        )
    raw_timeout = os.environ.get(
        PHOTOGRAPHIC_TIMEOUT_ENV, str(PHOTOGRAPHIC_DEFAULT_TIMEOUT_S)
    ).strip()
    try:
        timeout = float(raw_timeout)
    except ValueError as exc:
        raise PhotographicConfigurationError(
            f"photographic provider {PHOTOGRAPHIC_TIMEOUT_ENV} must be a number of seconds"
        ) from exc
    if not 0.05 <= timeout <= PHOTOGRAPHIC_MAX_TIMEOUT_S:
        raise PhotographicConfigurationError(
            f"photographic provider {PHOTOGRAPHIC_TIMEOUT_ENV} must be between 0.05 and "
            f"{PHOTOGRAPHIC_MAX_TIMEOUT_S:g} seconds"
        )

    try:
        parsed = urlsplit(endpoint)
        port = parsed.port
    except ValueError as exc:
        raise PhotographicConfigurationError(
            "photographic provider endpoint is not a valid loopback HTTP URL"
        ) from exc
    if parsed.scheme != "http":
        raise PhotographicConfigurationError(
            "photographic provider endpoint must use loopback http:// only"
        )
    if parsed.username is not None or parsed.password is not None:
        raise PhotographicConfigurationError(
            "photographic provider endpoint must not include credentials"
        )
    if parsed.query or parsed.fragment:
        raise PhotographicConfigurationError(
            "photographic provider endpoint must not include a query or fragment"
        )
    if parsed.path not in ("", "/"):
        raise PhotographicConfigurationError(
            "photographic provider endpoint must be a base URL without a path"
        )
    hostname = parsed.hostname
    if not hostname:
        raise PhotographicConfigurationError(
            "photographic provider endpoint is missing a host"
        )
    if port is None:
        port = 80
    if not 1 <= port <= 65535:
        raise PhotographicConfigurationError(
            "photographic provider endpoint port is outside the valid range"
        )

    host = _loopback_host(hostname, port)
    return PhotographicConfig(
        endpoint=endpoint.rstrip("/"),
        host=host,
        port=port,
        model=model,
        timeout=timeout,
    )


def _loopback_host(hostname: str, port: int) -> str:
    try:
        address = ipaddress.ip_address(hostname)
    except ValueError:
        if hostname.lower() != "localhost":
            raise PhotographicConfigurationError(
                "photographic provider endpoint host must be a loopback address"
            ) from None
        try:
            infos = socket.getaddrinfo(
                "localhost", port, type=socket.SOCK_STREAM
            )
        except OSError as exc:
            raise PhotographicConfigurationError(
                "photographic provider localhost did not resolve"
            ) from exc
        addresses: list[str] = []
        for info in infos:
            raw_address = str(info[4][0]).split("%", 1)[0]
            try:
                resolved = ipaddress.ip_address(raw_address)
            except ValueError as exc:
                raise PhotographicConfigurationError(
                    "photographic provider localhost resolved to a non-IP address"
                ) from exc
            if not resolved.is_loopback:
                raise PhotographicConfigurationError(
                    "photographic provider localhost resolved outside loopback"
                )
            addresses.append(str(resolved))
        if not addresses:
            raise PhotographicConfigurationError(
                "photographic provider localhost resolved to no loopback address"
            )
        # Prefer IPv4 for the common 127.0.0.1 local Ollama listener.
        for candidate in addresses:
            if candidate == "127.0.0.1":
                return candidate
        return addresses[0]
    if not address.is_loopback:
        raise PhotographicConfigurationError(
            "photographic provider endpoint host must be a loopback address"
        )
    return str(address)


def _sniff_image_type(data: bytes) -> str | None:
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if data.startswith(b"\xff\xd8\xff"):
        return "jpeg"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    return None


def _png_metadata_text(data: bytes) -> list[str]:
    max_metadata_text = 1024 * 1024

    def _inflate(compressed: bytes) -> bytes:
        decompressor = zlib.decompressobj()
        try:
            inflated = decompressor.decompress(compressed, max_metadata_text + 1)
        except zlib.error as exc:
            raise ValueError("invalid compressed PNG metadata") from exc
        if (
            len(inflated) > max_metadata_text
            or not decompressor.eof
            or decompressor.unconsumed_tail
            or decompressor.flush()
        ):
            raise ValueError("invalid or unbounded compressed PNG metadata")
        return inflated

    chunks: list[str] = []
    position = 8
    while position + 8 <= len(data):
        length = int.from_bytes(data[position : position + 4], "big")
        chunk_type = data[position + 4 : position + 8]
        start = position + 8
        end = start + length
        if end + 4 > len(data):
            raise PhotographicInputError("truncated PNG metadata chunk")
        payload = data[start:end]
        if chunk_type == b"tEXt":
            chunks.append(payload.decode("latin-1", "ignore"))
        elif chunk_type == b"zTXt":
            separator = payload.find(b"\0")
            if separator < 0 or separator + 2 > len(payload):
                raise ValueError("malformed PNG zTXt chunk")
            if payload[separator + 1] != 0:
                raise ValueError("unsupported PNG zTXt compression method")
            keyword = payload[:separator]
            inflated = _inflate(payload[separator + 2 :])
            chunks.append(
                (keyword + b"\0" + inflated).decode("latin-1", "ignore")
            )
        elif chunk_type == b"iTXt":
            separator = payload.find(b"\0")
            if separator < 0 or separator + 2 > len(payload):
                raise ValueError("malformed PNG iTXt chunk")
            keyword = payload[:separator]
            compressed_flag = payload[separator + 1]
            if compressed_flag not in (0, 1):
                raise ValueError("malformed PNG iTXt compression flag")
            if payload[separator + 2] != 0:
                raise ValueError("unsupported PNG iTXt compression method")
            rest = payload[separator + 3 :]
            language_end = rest.find(b"\0")
            if language_end < 0:
                raise ValueError("malformed PNG iTXt language tag")
            rest = rest[language_end + 1 :]
            translated_end = rest.find(b"\0")
            if translated_end < 0:
                raise ValueError("malformed PNG iTXt translated keyword")
            text_bytes = rest[translated_end + 1 :]
            if compressed_flag == 1:
                text_bytes = _inflate(text_bytes)
            chunks.append(
                (keyword + b"\0" + text_bytes).decode("latin-1", "ignore")
            )
        position = end + 4
        if chunk_type == b"IEND":
            break
    return chunks


def _looks_like_json_answer_document(data: bytes) -> bool:
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        return False
    stripped = text.lstrip()
    if not stripped or stripped[0] not in "{[":
        return False
    try:
        document = json.loads(stripped)
    except json.JSONDecodeError:
        return False
    try:
        _assert_no_answer_bearing(
            document, error_type=AnswerBearingInputError, context="input document"
        )
    except AnswerBearingError:
        return True
    return False


def _load_photographic_image(path: Path | str, role: str) -> tuple[bytes, str]:
    file_path = Path(path)
    try:
        data = file_path.read_bytes()
    except OSError as exc:
        raise PhotographicInputError(
            f"unreadable {role} observation {file_path}: {exc}"
        ) from exc
    if not data:
        raise PhotographicInputError(f"empty {role} observation {file_path}")
    if len(data) > PHOTOGRAPHIC_MAX_IMAGE_BYTES:
        raise PhotographicInputError(
            f"{role} observation exceeds {PHOTOGRAPHIC_MAX_IMAGE_BYTES} bytes"
        )
    image_type = _sniff_image_type(data)
    if image_type is None:
        if _looks_like_json_answer_document(data):
            raise AnswerBearingInputError(
                f"answer-bearing input document rejected for {role} observation"
            )
        raise PhotographicInputError(
            f"{role} observation is not a supported PNG, JPEG or WebP image"
        )
    try:
        if image_type == "png":
            for text in _png_metadata_text(data):
                _assert_no_answer_bearing(
                    text,
                    error_type=AnswerBearingInputError,
                    context="image metadata",
                )
        else:
            lowered = data.lower()
            for marker in _ANSWER_TEXT_MARKERS:
                if marker.encode("ascii") in lowered:
                    raise AnswerBearingInputError(
                        "answer-bearing input metadata rejected"
                    )
    except AnswerBearingError:
        raise
    except (ValueError, IndexError) as exc:
        raise PhotographicInputError(
            f"{role} observation metadata is malformed"
        ) from exc
    return data, hashlib.sha256(data).hexdigest()


def build_photographic_request(
    model: str, before_bytes: bytes, after_bytes: bytes
) -> dict:
    """Build the ordered loopback request. No answer hints are interpolated."""
    if PHOTOGRAPHIC_PROMPT != PHOTOGRAPHIC_PROMPT.strip() or not PHOTOGRAPHIC_PROMPT:
        raise PhotographicConfigurationError("photographic prompt is invalid")
    try:
        _assert_no_answer_bearing(
            PHOTOGRAPHIC_PROMPT,
            error_type=AnswerBearingInputError,
            context="prompt",
        )
    except AnswerBearingError as exc:
        raise PhotographicConfigurationError(
            "photographic prompt must not contain answer-bearing hints"
        ) from exc
    return {
        "model": model,
        "stream": False,
        "think": False,
        "format": PHOTOGRAPHIC_RESPONSE_FORMAT,
        "options": {
            "temperature": 0,
            "num_predict": 160,
            "num_ctx": 8192,
        },
        "messages": [
            {
                "role": "user",
                "content": PHOTOGRAPHIC_PROMPT,
                "images": [
                    base64.b64encode(before_bytes).decode("ascii"),
                    base64.b64encode(after_bytes).decode("ascii"),
                ],
            }
        ],
    }


def _post_loopback_json(
    config: PhotographicConfig, payload: dict
) -> tuple[bytes, int, float]:
    body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    started = time.monotonic()
    connection = http.client.HTTPConnection(
        config.host, config.port, timeout=config.timeout
    )
    try:
        connection.request(
            "POST",
            "/api/chat",
            body=body,
            headers={
                "Content-Type": "application/json",
                "Accept": "application/json",
                "Connection": "close",
            },
        )
        response = connection.getresponse()
        status = response.status
        content_length = response.getheader("Content-Length")
        if content_length is not None:
            try:
                declared_length = int(content_length)
            except ValueError as exc:
                raise PhotographicResponseError(
                    "local vision endpoint returned an invalid Content-Length"
                ) from exc
            if declared_length > PHOTOGRAPHIC_MAX_RESPONSE_BYTES:
                raise PhotographicResponseError(
                    "local vision endpoint response exceeds the byte bound"
                )
        raw = response.read(PHOTOGRAPHIC_MAX_RESPONSE_BYTES + 1)
    except TimeoutError as exc:
        raise PhotographicTimeoutError(
            f"local vision endpoint timed out after {config.timeout:g}s"
        ) from exc
    except PhotographicResponseError:
        raise
    except (OSError, http.client.HTTPException) as exc:
        raise PhotographicEndpointError(
            f"local vision endpoint is unreachable: {exc}"
        ) from exc
    finally:
        connection.close()
    elapsed_ms = (time.monotonic() - started) * 1000.0
    if len(raw) > PHOTOGRAPHIC_MAX_RESPONSE_BYTES:
        raise PhotographicResponseError(
            "local vision endpoint response exceeds the byte bound"
        )
    return raw, status, elapsed_ms


def _duration_ms(value: object) -> float | None:
    if isinstance(value, int) and value >= 0:
        return round(value / 1_000_000.0, 2)
    return None


def _parse_photographic_response(raw: bytes, config: PhotographicConfig) -> dict:
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise MalformedPhotographicResponse(
            "local vision endpoint response is not UTF-8 JSON"
        ) from exc
    try:
        outer = json.loads(text)
    except json.JSONDecodeError as exc:
        raise MalformedPhotographicResponse(
            "local vision endpoint response is not valid JSON"
        ) from exc
    if not isinstance(outer, dict):
        raise MalformedPhotographicResponse(
            "local vision endpoint response is not a JSON object"
        )
    if "error" in outer and outer.get("error"):
        raise PhotographicResponseError(
            f"local vision endpoint reported an error: {str(outer['error'])[:200]}"
        )
    _assert_no_answer_bearing(
        outer,
        error_type=AnswerBearingOutputError,
        context="provider response",
    )
    message = outer.get("message")
    if not isinstance(message, dict):
        raise PhotographicResponseFieldError(
            "local vision endpoint response is missing message"
        )
    content = message.get("content")
    if not isinstance(content, str):
        raise PhotographicResponseFieldError(
            "local vision endpoint response is missing message.content"
        )
    content = content.strip()
    if not content:
        raise PhotographicResponseFieldError(
            "local vision endpoint response content is empty"
        )
    if len(content) > PHOTOGRAPHIC_MAX_CONTENT_CHARS:
        raise PhotographicResponseError(
            "local vision endpoint response content exceeds the character bound"
        )
    try:
        inner = json.loads(content)
    except json.JSONDecodeError as exc:
        raise MalformedPhotographicResponse(
            "model content is not valid JSON"
        ) from exc
    if not isinstance(inner, dict):
        raise MalformedPhotographicResponse("model content is not a JSON object")
    _assert_no_answer_bearing(
        inner,
        error_type=AnswerBearingOutputError,
        context="model output",
    )
    required = {"verdict", "summary"}
    missing = sorted(required - set(inner))
    if missing:
        raise PhotographicResponseFieldError(
            f"model output missing required fields: {', '.join(missing)}"
        )
    extra = sorted(set(inner) - required)
    if extra:
        raise PhotographicResponseFieldError(
            f"model output has unexpected fields: {', '.join(extra)}"
        )
    verdict = inner["verdict"]
    if not isinstance(verdict, str) or verdict not in PHOTOGRAPHIC_VERDICTS:
        raise PhotographicResponseFieldError(
            "model output verdict is not a supported value"
        )
    summary = inner["summary"]
    if not isinstance(summary, str):
        raise PhotographicResponseFieldError("model output summary is not a string")
    summary = summary.strip()
    if not summary:
        raise PhotographicResponseFieldError("model output summary is empty")
    if len(summary) > PHOTOGRAPHIC_MAX_SUMMARY_CHARS:
        raise PhotographicResponseFieldError(
            "model output summary exceeds the character bound"
        )
    if any(ord(character) < 32 and character not in "\t" for character in summary):
        raise PhotographicResponseFieldError(
            "model output summary contains control characters"
        )
    if _answer_bearing_text(summary):
        raise AnswerBearingOutputError("model output summary is answer-bearing")
    if outer.get("model") != config.model:
        raise PhotographicResponseFieldError("provider model identity missing or mismatched")
    return {
        "verdict": verdict,
        "summary": summary,
        "inference": {
            "model": config.model,
            "modelReported": outer.get("model") if isinstance(outer.get("model"), str) else None,
            "elapsedMs": None,
            "totalDurationMs": _duration_ms(outer.get("total_duration")),
            "loadDurationMs": _duration_ms(outer.get("load_duration")),
            "promptEvalDurationMs": _duration_ms(outer.get("prompt_eval_duration")),
            "evalDurationMs": _duration_ms(outer.get("eval_duration")),
            "promptEvalCount": outer.get("prompt_eval_count")
            if isinstance(outer.get("prompt_eval_count"), int)
            else None,
            "evalCount": outer.get("eval_count")
            if isinstance(outer.get("eval_count"), int)
            else None,
            "doneReason": outer.get("done_reason")
            if isinstance(outer.get("done_reason"), str)
            else None,
            "promptSha256": hashlib.sha256(
                PHOTOGRAPHIC_PROMPT.encode("utf-8")
            ).hexdigest(),
        },
    }


def _compare_photographic(
    before: Path, after: Path, observation_class: str
) -> dict:
    config = _load_photographic_config()
    synthetic_class = _is_synthetic_class(observation_class)
    if not synthetic_class and observation_class != "recorded-photo":
        raise MissingProviderError(
            f"observation class {observation_class!r} is not valid for "
            f"{PHOTOGRAPHIC_PROVIDER}"
        )
    before_bytes, before_sha = _load_photographic_image(before, "before")
    after_bytes, after_sha = _load_photographic_image(after, "after")
    payload = build_photographic_request(config.model, before_bytes, after_bytes)
    raw, status, elapsed_ms = _post_loopback_json(config, payload)
    if status != 200:
        preview = raw[:200].decode("utf-8", "replace")
        raise PhotographicHTTPError(
            f"local vision endpoint returned HTTP {status}: {preview}"
        )
    parsed = _parse_photographic_response(raw, config)
    parsed["inference"]["elapsedMs"] = round(elapsed_ms, 2)
    verdict = parsed["verdict"]
    return {
        "ok": True,
        "provider": PHOTOGRAPHIC_PROVIDER,
        "photographic": observation_class == "recorded-photo",
        "observationClass": observation_class,
        "verdict": verdict,
        "abstained": verdict == "insufficient_evidence",
        "summary": parsed["summary"],
        "changedPixels": 0,
        "addedMarkerPixels": 0,
        "removedMarkerPixels": 0,
        "width": 0,
        "height": 0,
        "beforeSha256": before_sha,
        "afterSha256": after_sha,
        "inference": parsed["inference"],
        "syntheticInput": synthetic_class,
    }


def compare_observations(
    before_path: Path | str,
    after_path: Path | str,
    *,
    provider: str,
    observation_class: str,
) -> dict:
    """Compare two observations with the selected provider.

    The real photographic adapter requires explicit loopback endpoint/model
    configuration and fails closed. Synthetic providers refuse a recorded-photo
    class. vision-fixture is never replaced with synthetic-pixel and neither
    synthetic provider is a fallback for photographic.
    """
    if observation_class == "recorded-photo" and provider != PHOTOGRAPHIC_PROVIDER:
        raise SyntheticRelabelError(
            "refusing to relabel these observations as photographs"
        )
    if provider == PHOTOGRAPHIC_PROVIDER:
        return _compare_photographic(
            Path(before_path), Path(after_path), observation_class
        )
    if provider == VISION_FIXTURE_PROVIDER:
        if observation_class not in SYNTHETIC_CLASSES:
            raise SyntheticRelabelError("vision-fixture only accepts synthetic classes")
        return _compare_vision_fixture(Path(before_path), Path(after_path), observation_class)
    if provider != SYNTHETIC_PROVIDER:
        raise MissingProviderError(f"comparison provider {provider!r} is not available")
    if observation_class not in SYNTHETIC_CLASSES:
        raise MissingProviderError(
            f"observation class {observation_class!r} is not valid for {provider}"
        )

    try:
        before_sha = sha256_file(before_path)
        after_sha = sha256_file(after_path)
        before_w, before_h, before_px = read_ppm(before_path)
        after_w, after_h, after_px = read_ppm(after_path)
    except (OSError, ComparisonError) as exc:
        return _invalid(str(exc), observation_class, provider)
    if (before_w, before_h) != (after_w, after_h):
        return _invalid("observation dimensions differ", observation_class, provider)
    return compare_ppm_bytes(
        before_px,
        after_px,
        width=before_w,
        height=before_h,
        before_sha256=before_sha,
        after_sha256=after_sha,
        observation_class=observation_class,
    )
