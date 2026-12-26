"""Authenticated local inference worker; one pinned Quyet model per process."""

from __future__ import annotations

import ctypes
import gc
import hashlib
import hmac
import json
import math
import os
import sys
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
_EMBEDDING_CHUNK_ROWS = 16_384
_LOAD_PATCH_LOCK = threading.Lock()


def _trim_malloc() -> None:
    """Ask glibc to return freed heap arenas back to the OS on Linux."""
    if sys.platform.startswith("linux"):
        try:
            ctypes.CDLL("libc.so.6").malloc_trim(0)
        except (OSError, AttributeError):
            pass


class _HalfEmbedding(nn.Module):
    """Stores large token embeddings in float16 and upcasts retrieved slices to float32."""

    def __init__(
        self,
        emb: nn.Embedding | None = None,
        *,
        weight_fp16: torch.Tensor | None = None,
        padding_idx: int | None = None,
    ) -> None:
        super().__init__()
        if emb is not None:
            weight_fp16 = emb.weight.detach().to(torch.float16)
            padding_idx = emb.padding_idx
        if weight_fp16 is None:
            raise ValueError("weight_fp16 or emb is required")
        self.register_buffer("weight", weight_fp16)
        self.padding_idx = padding_idx

    @classmethod
    def from_weight(
        cls, weight_fp16: torch.Tensor, padding_idx: int | None
    ) -> _HalfEmbedding:
        return cls(weight_fp16=weight_fp16, padding_idx=padding_idx)

    def forward(self, input_ids: torch.Tensor) -> torch.Tensor:
        return F.embedding(input_ids, self.weight, padding_idx=self.padding_idx).to(
            torch.float32
        )


class _Int8WeightLinear(nn.Module):
    """Stores large encoder Linear weights as symmetric per-channel int8 with float16 scales."""

    def __init__(
        self,
        linear: nn.Linear | None = None,
        *,
        weight: torch.Tensor | None = None,
        bias: torch.Tensor | None = None,
    ) -> None:
        super().__init__()
        if linear is not None:
            weight = linear.weight
            bias = linear.bias
        if weight is None:
            raise ValueError("weight or linear is required")
        w = weight.detach().to(torch.float32)
        scale = w.abs().amax(dim=1, keepdim=True).clamp(min=1e-8) / 127.0
        q = torch.round(w / scale).clamp(-127, 127).to(torch.int8)
        self.register_buffer("weight_i8", q)
        self.register_buffer("scale", scale.to(torch.float16))
        if bias is not None:
            self.register_buffer("bias", bias.detach().to(torch.float32))
        else:
            self.bias = None

    @classmethod
    def from_tensors(
        cls, weight: torch.Tensor, bias: torch.Tensor | None
    ) -> _Int8WeightLinear:
        return cls(weight=weight, bias=bias)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        w = self.weight_i8.to(x.dtype) * self.scale.to(x.dtype)
        return F.linear(x, w, self.bias)


def _compress_module_weights(module: nn.Module) -> None:
    for name in [child_name for child_name, _ in module.named_children()]:
        child = getattr(module, name)
        if isinstance(child, nn.Embedding) and child.weight.numel() >= 100_000:
            setattr(module, name, _HalfEmbedding(child))
            del child
            gc.collect()
        elif isinstance(child, nn.Linear) and child.weight.numel() >= 65_536:
            setattr(module, name, _Int8WeightLinear(child))
            del child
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
    _trim_malloc()
    return "fp16_emb_int8_linear"


def _materialize_meta_buffers(root: nn.Module) -> None:
    """Re-instantiate modules whose non-persistent buffers remain on the meta device."""
    for name in [child_name for child_name, _ in root.named_children()]:
        child = getattr(root, name)
        _materialize_meta_buffers(child)
        has_meta_buffer = any(
            buf is not None and buf.device.type == "meta"
            for _, buf in child.named_buffers(recurse=False)
        )
        if has_meta_buffer and hasattr(child, "config"):
            try:
                rebuilt = type(child)(child.config, device="cpu")
            except TypeError:
                rebuilt = type(child)(child.config)
            setattr(root, name, rebuilt)


def _assign_direct_tensors(
    mod: nn.Module, prefix: str, sf: Any, keys: set[str], used_keys: set[str]
) -> None:
    for pname in [name for name, _ in mod.named_parameters(recurse=False)]:
        pkey = f"{prefix}.{pname}" if prefix else pname
        if pkey not in keys:
            raise ValueError(f"Missing parameter in safetensors: {pkey}")
        used_keys.add(pkey)
        setattr(
            mod,
            pname,
            nn.Parameter(sf.get_tensor(pkey).clone(), requires_grad=False),
        )
    for bname in [name for name, _ in mod.named_buffers(recurse=False)]:
        bkey = f"{prefix}.{bname}" if prefix else bname
        if bkey in keys:
            used_keys.add(bkey)
            mod.register_buffer(bname, sf.get_tensor(bkey).clone())


def _load_compressed_encoder_weights(
    model: nn.Module,
    safetensors_path: Path,
    embedding_chunk_rows: int = _EMBEDDING_CHUNK_ROWS,
) -> None:
    """Stream safetensors directly into a meta-device model while compressing encoder weights."""
    from safetensors import safe_open

    with safe_open(str(safetensors_path), framework="pt", device="cpu") as sf:
        keys = set(sf.keys())
        used_keys: set[str] = set()
        _assign_direct_tensors(model, "", sf, keys, used_keys)

        def assign_children(mod: nn.Module, prefix: str, in_encoder: bool) -> None:
            for name in [child_name for child_name, _ in mod.named_children()]:
                child = getattr(mod, name)
                child_prefix = f"{prefix}.{name}" if prefix else name
                child_in_encoder = in_encoder or (prefix == "" and name == "encoder")
                if (
                    child_in_encoder
                    and isinstance(child, nn.Embedding)
                    and child.weight.numel() >= 100_000
                ):
                    w_key = f"{child_prefix}.weight"
                    if w_key not in keys:
                        raise ValueError(f"Missing embedding weight in safetensors: {w_key}")
                    used_keys.add(w_key)
                    sl = sf.get_slice(w_key)
                    rows, cols = sl.get_shape()
                    fp16_w = torch.empty((rows, cols), dtype=torch.float16)
                    for start in range(0, rows, embedding_chunk_rows):
                        end = min(start + embedding_chunk_rows, rows)
                        fp16_w[start:end].copy_(sl[start:end].to(torch.float16))
                    setattr(
                        mod,
                        name,
                        _HalfEmbedding.from_weight(fp16_w, child.padding_idx),
                    )
                    del fp16_w, sl
                elif (
                    child_in_encoder
                    and isinstance(child, nn.Linear)
                    and child.weight.numel() >= 65_536
                ):
                    w_key = f"{child_prefix}.weight"
                    b_key = f"{child_prefix}.bias"
                    if w_key not in keys:
                        raise ValueError(f"Missing linear weight in safetensors: {w_key}")
                    used_keys.add(w_key)
                    w = sf.get_tensor(w_key)
                    if child.bias is not None:
                        if b_key not in keys:
                            raise ValueError(f"Missing linear bias in safetensors: {b_key}")
                        used_keys.add(b_key)
                        b = sf.get_tensor(b_key).clone()
                    else:
                        b = None
                    setattr(mod, name, _Int8WeightLinear.from_tensors(w, b))
                    del w, b
                else:
                    _assign_direct_tensors(child, child_prefix, sf, keys, used_keys)
                    assign_children(child, child_prefix, child_in_encoder)

        assign_children(model, "", False)

    if keys != used_keys:
        missing = sorted(keys - used_keys)
        extra = sorted(used_keys - keys)
        raise ValueError(
            f"Safetensors key mismatch during streaming load: unused={missing[:5]}, unexpected={extra[:5]}"
        )

    _materialize_meta_buffers(model)
    meta_params = [
        name for name, param in model.named_parameters() if param.device.type == "meta"
    ]
    meta_buffers = [
        name for name, buf in model.named_buffers() if buf.device.type == "meta"
    ]
    if meta_params or meta_buffers:
        raise RuntimeError(
            f"Unmaterialized meta tensors remain: params={meta_params}, buffers={meta_buffers}"
        )


def _load_quyet_model(path: Path, compress: bool) -> tuple[Any, str]:
    """Load the pinned Quyet model, streaming encoder compression on CPU when enabled."""
    if not compress:
        loaded = quyet.load(str(path), device="cpu")
        return loaded, "fp32"

    target_weights = (path / "model.safetensors").resolve()
    if not target_weights.is_file():
        loaded = quyet.load(str(path), device="cpu")
        mode = compress_encoder_in_memory(loaded)
        return loaded, mode

    with _LOAD_PATCH_LOCK:
        try:
            import quyet.encoder.modeling as encoder_modeling
            import quyet.encoder.runtime as encoder_runtime
            import safetensors.torch as safetensors_torch
        except ImportError:
            loaded = quyet.load(str(path), device="cpu")
            mode = compress_encoder_in_memory(loaded)
            return loaded, mode

        orig_runtime_build = getattr(encoder_runtime, "build_model", None)
        orig_modeling_build = getattr(encoder_modeling, "build_model", None)
        orig_safetensors_load = getattr(safetensors_torch, "load_file", None)
        orig_runtime_load = getattr(encoder_runtime, "load_file", None)
        orig_build = orig_runtime_build or orig_modeling_build
        orig_load_file = orig_safetensors_load or orig_runtime_load
        if orig_build is None or orig_load_file is None:
            loaded = quyet.load(str(path), device="cpu")
            mode = compress_encoder_in_memory(loaded)
            return loaded, mode

        sentinel = object()
        streamed = False

        def _patched_build_model(config: dict[str, Any]) -> nn.Module:
            nonlocal streamed
            with torch.device("meta"):
                built = orig_build(config)
            _load_compressed_encoder_weights(built, target_weights)
            orig_load_state_dict = built.load_state_dict

            def _one_shot_load_state_dict(
                state_dict: Any, *args: Any, **kwargs: Any
            ) -> Any:
                built.load_state_dict = orig_load_state_dict
                if state_dict is sentinel:
                    return None
                return orig_load_state_dict(state_dict, *args, **kwargs)

            built.load_state_dict = _one_shot_load_state_dict  # type: ignore[method-assign]
            streamed = True
            return built

        def _patched_load_file(
            filename: str | os.PathLike[str], *args: Any, **kwargs: Any
        ) -> Any:
            if streamed and Path(filename).resolve() == target_weights:
                return sentinel
            return orig_load_file(filename, *args, **kwargs)

        loaded = None
        try:
            if orig_runtime_build is not None:
                encoder_runtime.build_model = _patched_build_model
            if orig_modeling_build is not None:
                encoder_modeling.build_model = _patched_build_model
            if orig_safetensors_load is not None:
                safetensors_torch.load_file = _patched_load_file
            if orig_runtime_load is not None:
                encoder_runtime.load_file = _patched_load_file
            loaded = quyet.load(str(path), device="cpu")
        except ValueError:
            raise
        except (ImportError, AttributeError, RuntimeError):
            streamed = False
            loaded = None
        finally:
            if orig_runtime_build is not None:
                encoder_runtime.build_model = orig_runtime_build
            if orig_modeling_build is not None:
                encoder_modeling.build_model = orig_modeling_build
            if orig_safetensors_load is not None:
                safetensors_torch.load_file = orig_safetensors_load
            if orig_runtime_load is not None:
                encoder_runtime.load_file = orig_runtime_load

    if loaded is None:
        gc.collect()
        loaded = quyet.load(str(path), device="cpu")
        mode = compress_encoder_in_memory(loaded)
        return loaded, mode

    if streamed:
        gc.collect()
        _trim_malloc()
        return loaded, "fp16_emb_int8_linear"

    mode = compress_encoder_in_memory(loaded)
    return loaded, mode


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
            compress_flag = os.getenv("QUYET_COMPRESS_ENCODER", "1").strip().lower()
            compress_enabled = compress_flag not in ("0", "false", "no")
            loaded, compression_mode = await run_in_threadpool(
                _load_quyet_model, path, compress_enabled
            )
            app.state.compression_mode = compression_mode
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
