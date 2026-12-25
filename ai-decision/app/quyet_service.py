"""Authenticated local inference worker; one pinned Quyet model per process."""

from __future__ import annotations

import gc
import hashlib
import hmac
import json
import math
import os
import threading
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

import quyet
import torch
import torch.nn as nn
import torch.nn.functional as F
from fastapi import FastAPI, Header, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from starlette.concurrency import run_in_threadpool

from config.rubrics import RUBRICS, VERSION

MODEL_ID = "chinhnc/Quyet-1.0-Small"
REVISION = "233167bba5df61b5375a522bf8a042d8d2189379"
DEFAULT_MODEL = Path.home() / ".cache/danasea/quyet-small/models" / REVISION
MAX_BODY_BYTES = 32_768


class _HalfEmbedding(nn.Module):
    """Stores large token embeddings in float16 and upcasts retrieved slices to float32."""

    def __init__(self, emb: nn.Embedding) -> None:
        super().__init__()
        self.register_buffer("weight", emb.weight.detach().to(torch.float16))
        self.padding_idx = emb.padding_idx

    def forward(self, input_ids: torch.Tensor) -> torch.Tensor:
        return F.embedding(input_ids, self.weight, padding_idx=self.padding_idx).to(
            torch.float32
        )


class _Int8WeightLinear(nn.Module):
    """Stores large encoder Linear weights as symmetric per-channel int8 with float16 scales."""

    def __init__(self, linear: nn.Linear) -> None:
        super().__init__()
        w = linear.weight.detach().to(torch.float32)
        scale = w.abs().amax(dim=1, keepdim=True).clamp(min=1e-8) / 127.0
        q = torch.round(w / scale).clamp(-127, 127).to(torch.int8)
        self.register_buffer("weight_i8", q)
        self.register_buffer("scale", scale.to(torch.float16))
        if linear.bias is not None:
            self.register_buffer("bias", linear.bias.detach().to(torch.float32))
        else:
            self.bias = None

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        w = self.weight_i8.to(x.dtype) * self.scale.to(x.dtype)
        return F.linear(x, w, self.bias)


def _compress_module_weights(module: nn.Module) -> None:
    for name, child in list(module.named_children()):
        if isinstance(child, nn.Embedding) and child.weight.numel() >= 100_000:
            setattr(module, name, _HalfEmbedding(child))
        elif isinstance(child, nn.Linear) and child.weight.numel() >= 65_536:
            setattr(module, name, _Int8WeightLinear(child))
        else:
            _compress_module_weights(child)


def compress_encoder_in_memory(quyet_model: Any) -> str:
    """Compress the loaded encoder in RAM without altering on-disk safetensors weights."""
    inner = getattr(quyet_model, "model", None)
    encoder = getattr(inner, "encoder", None)
    if encoder is None:
        return "fp32"
    _compress_module_weights(encoder)
    gc.collect()
    return "fp16_emb_int8_linear"


class DecisionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    task: str = Field(min_length=1, max_length=40)
    state: dict[str, Any]


def verify_model(path: Path) -> None:
    manifest = path / "MANIFEST.sha256"
    if (
        hashlib.sha256(manifest.read_bytes()).hexdigest()
        != "9ef88d40e9fe14003195b15d181e3bd7bb2802ba5100998c198338b7a640a457"
    ):
        raise ValueError("The model manifest does not match the pinned Small release")
    for line in manifest.read_text().splitlines():
        if not line.strip():
            continue
        expected, name = line.split(maxsplit=1)
        name = name.strip().lstrip("*")
        candidate = (path / name).resolve()
        if not candidate.is_relative_to(path.resolve()):
            raise ValueError("Invalid model manifest path")
        with candidate.open("rb") as stream:
            actual = hashlib.file_digest(stream, "sha256").hexdigest()
        if actual != expected:
            raise ValueError(f"Model checksum mismatch: {name}")


def validate_response(response: dict, questions: dict) -> None:
    answers = response.get("answers", {})
    if set(answers) != set(questions):
        raise ValueError("Incomplete decision response")
    for name, answer in answers.items():
        if answer.get("type") != questions[name]["type"] or answer.get("truncated"):
            raise ValueError("Invalid decision type or truncated state")
        if answer["type"] == "noul":
            value = answer["noul"]
            if (
                not isinstance(value, (int, float))
                or not math.isfinite(value)
                or not 0 <= value <= 1
            ):
                raise ValueError("Invalid Noul probability")
            continue
        probabilities = answer["probabilities"]
        if any(
            not math.isfinite(p) or not 0 <= p <= 1 for p in probabilities.values()
        ) or not math.isclose(sum(probabilities.values()), 1, abs_tol=0.001):
            raise ValueError("Invalid decision distribution")
        if answer["type"] == "choice" and (
            set(probabilities) != set(questions[name]["criteria"])
            or answer["choice"] not in probabilities
        ):
            raise ValueError("Invalid choice labels")
        if (
            answer["type"] == "score"
            and not 0 <= answer["score"] <= len(questions[name]["criteria"]) - 1
        ):
            raise ValueError("Invalid rubric score")


def create_app(
    model: Any = None,
    api_key: str | None = None,
    max_queue_depth: int | None = None,
    queue_wait_seconds: float | None = None,
) -> FastAPI:
    resolved_queue_depth = max(
        1,
        max_queue_depth
        if max_queue_depth is not None
        else int(os.getenv("QUYET_MAX_QUEUE_DEPTH", "8")),
    )
    resolved_wait_seconds = max(
        0.01,
        queue_wait_seconds
        if queue_wait_seconds is not None
        else float(os.getenv("QUYET_QUEUE_WAIT_SECONDS", "0.6")),
    )
    queue_slots = threading.Semaphore(resolved_queue_depth)
    infer_lock = threading.Lock()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        secret = api_key or os.getenv("AI_QUYET_API_KEY", "")
        if not secret or len(secret) < 24:
            raise ValueError("AI_QUYET_API_KEY must contain at least 24 characters")
        app.state.api_key = secret
        if model is None:
            os.environ["HF_HUB_OFFLINE"] = "1"
            os.environ["TRANSFORMERS_OFFLINE"] = "1"
            os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
            torch.set_num_threads(int(os.getenv("QUYET_CPU_THREADS", "2")))
            torch.set_num_interop_threads(1)
            torch.manual_seed(0)
            path = Path(os.getenv("QUYET_MODEL_DIR", str(DEFAULT_MODEL)))
            verify_model(path)
            loaded = await run_in_threadpool(quyet.load, str(path), device="cpu")
            compress_flag = os.getenv("QUYET_COMPRESS_ENCODER", "1").strip().lower()
            if compress_flag not in ("0", "false", "no"):
                app.state.compression_mode = await run_in_threadpool(
                    compress_encoder_in_memory, loaded
                )
            else:
                app.state.compression_mode = "fp32"
            app.state.model = loaded
        else:
            app.state.model = model
            app.state.compression_mode = "custom"
        yield
        app.state.model = None

    app = FastAPI(
        title="DANASEA Quyet Decisions",
        lifespan=lifespan,
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
    )

    @app.get("/health")
    def health() -> dict:
        if getattr(app.state, "model", None) is None:
            raise HTTPException(status_code=503, detail="Model is not loaded")
        return {
            "status": "UP",
            "model": MODEL_ID,
            "revision": REVISION,
            "rubricVersion": VERSION,
            "compressionMode": getattr(app.state, "compression_mode", "unknown"),
        }

    def infer(body: DecisionRequest) -> dict:
        if not queue_slots.acquire(blocking=False):
            raise HTTPException(
                status_code=429,
                detail="The inference worker queue is full",
                headers={"Retry-After": "1"},
            )
        try:
            if not infer_lock.acquire(timeout=resolved_wait_seconds):
                raise HTTPException(
                    status_code=429,
                    detail="The inference worker is busy",
                    headers={"Retry-After": "1"},
                )
            try:
                started = time.perf_counter()
                questions = RUBRICS[body.task]
                response = app.state.model.predict(
                    body.state, questions, strict=True
                )
                validate_response(response, questions)
                return {
                    "model": MODEL_ID,
                    "revision": REVISION,
                    "rubricVersion": VERSION,
                    "task": body.task,
                    "latencyMs": round((time.perf_counter() - started) * 1000, 2),
                    "answers": response["answers"],
                    "warnings": response.get("warnings", []),
                    "calibratedOnDanasea": False,
                }
            except (ValueError, KeyError, TypeError) as exception:
                raise HTTPException(
                    status_code=422,
                    detail="The input or model output does not satisfy the decision contract",
                ) from exception
            finally:
                infer_lock.release()
        finally:
            queue_slots.release()

    @app.post("/v1/decisions")
    async def decide(
        request: Request, authorization: str | None = Header(default=None)
    ) -> dict:
        expected = "Bearer " + app.state.api_key
        if authorization is None or not hmac.compare_digest(authorization, expected):
            raise HTTPException(status_code=401, detail="Invalid service credentials")
        if (
            request.headers.get("content-type", "").split(";", 1)[0]
            != "application/json"
        ):
            raise HTTPException(
                status_code=415, detail="Content-Type must be application/json"
            )
        data = bytearray()
        async for chunk in request.stream():
            data.extend(chunk)
            if len(data) > MAX_BODY_BYTES:
                raise HTTPException(
                    status_code=413, detail="Decision input is too large"
                )
        try:
            body = DecisionRequest.model_validate(json.loads(data))
        except (ValidationError, ValueError, RecursionError) as exception:
            raise HTTPException(
                status_code=422, detail="Invalid decision request"
            ) from exception
        if body.task not in RUBRICS:
            raise HTTPException(status_code=422, detail="Unknown decision task")
        return await run_in_threadpool(infer, body)

    return app


app = create_app()
