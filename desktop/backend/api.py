"""Loopback-only FastAPI RPC service for the native SQLite engine."""
from __future__ import annotations

import json
import logging
import secrets
import threading
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import httpx
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from .native_sqlite import NativeSQLiteEngine
from .local_ai import LocalAIEngine
from .device_identity import get_device_fingerprint

UPDATE_MANIFEST_URL = "https://raw.githubusercontent.com/bakry-erp/Bakry-erp/main/release.json"
MAX_RPC_BODY = 256 * 1024 * 1024
EXPECTED_ORIGIN = "http://127.0.0.1:18080"


def create_api_app(app_root: Path, data_dir: Path, desktop_token: str | None = None, native_bridge=None) -> FastAPI:
    engine = NativeSQLiteEngine(app_root=app_root, data_dir=data_dir)
    local_ai = LocalAIEngine(data_dir=data_dir, app_root=app_root)
    token = desktop_token or secrets.token_urlsafe(48)
    progress_store: dict[str, dict[str, Any]] = {}
    progress_lock = threading.Lock()
    log = logging.getLogger("bakry.desktop.api")

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        # Discover the bundled, architecture-matched AI engine and GGUF model
        # automatically. This only inspects local packaged files; it never
        # downloads anything or blocks startup on model inference.
        try:
            await run_in_threadpool(local_ai.auto_configure)
        except Exception:
            log.exception("Could not auto-configure the bundled offline AI runtime")
        yield
        try:
            await run_in_threadpool(engine.close_business)
        except Exception:
            log.exception("Could not cleanly close the native SQLite database")

    app = FastAPI(title="Bakry ERP Local SQLite API", docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)
    app.state.engine = engine
    app.state.local_ai = local_ai
    app.state.desktop_token = token
    app.state.native_bridge = native_bridge

    def check_origin(request: Request) -> bool:
        origin = request.headers.get("origin", "")
        host = request.headers.get("host", "")
        # The UI reverse-proxies requests; the browser origin remains the UI origin.
        return origin == EXPECTED_ORIGIN and host in {"127.0.0.1:18081", "localhost:18081"}

    def check_token(request: Request) -> bool:
        supplied = request.headers.get("x-bakry-desktop-token", "")
        return bool(supplied) and secrets.compare_digest(supplied, token)

    @app.get("/health")
    async def health(request: Request):
        return {"ok": True, "service": "bakry-local-sqlite-api", "engine": "SQLite Native/Python", "schemaVersion": 8}

    @app.get("/bootstrap")
    async def bootstrap(request: Request):
        if not check_origin(request):
            return JSONResponse({"error": "مصدر طلب غير معتمد."}, status_code=403)
        return {"token": token, "apiVersion": 1, "service": "Bakry ERP Desktop"}

    @app.post("/rpc")
    async def rpc(request: Request):
        if not check_origin(request) or not check_token(request):
            return JSONResponse({"error": "تم رفض طلب غير مصرح به إلى محرك SQLite المحلي."}, status_code=403)
        body = await request.body()
        if len(body) > MAX_RPC_BODY:
            return JSONResponse({"error": "حجم طلب التخزين يتجاوز الحد المسموح."}, status_code=413)
        try:
            envelope = json.loads(body or b"{}")
            action = str(envelope.get("action") or "")
            payload = envelope.get("payload") or {}
            if not action or not isinstance(payload, dict):
                return JSONResponse({"error": "بنية طلب SQLite غير صالحة."}, status_code=400)
            request_id = str(envelope.get("requestId") or "")[:120]
            def report_progress(report: dict):
                if not request_id:
                    return
                with progress_lock:
                    progress_store[request_id] = {**report, "updatedAt": __import__("time").time()}
            if action in ("database-import-json-batch", "database-restore-sqlite-batched") and request_id:
                with progress_lock:
                    progress_store[request_id] = {"phase": "starting", "percent": 18, "processed": 0, "total": int(payload.get("totalRecords") or 0)}
            result = await run_in_threadpool(engine.dispatch, action, payload, report_progress if action in ("database-import-json-batch", "database-restore-sqlite-batched") else None)
            if request_id:
                with progress_lock:
                    progress_store.pop(request_id, None)
            return JSONResponse(result, headers={"Cache-Control": "no-store"})
        except ValueError as exc:
            request_id = str(locals().get("envelope", {}).get("requestId") or "")[:120]
            if request_id:
                with progress_lock: progress_store.pop(request_id, None)
            return JSONResponse({"error": str(exc), "name": "ValueError"}, status_code=400)
        except TypeError as exc:
            request_id = str(locals().get("envelope", {}).get("requestId") or "")[:120]
            if request_id:
                with progress_lock: progress_store.pop(request_id, None)
            return JSONResponse({"error": str(exc), "name": "TypeError"}, status_code=400)
        except RuntimeError as exc:
            request_id = str(locals().get("envelope", {}).get("requestId") or "")[:120]
            if request_id:
                with progress_lock: progress_store.pop(request_id, None)
            log.warning("Rejected SQLite RPC action: %s", exc)
            return JSONResponse({"error": str(exc), "name": "RuntimeError"}, status_code=409)
        except Exception as exc:
            request_id = str(locals().get("envelope", {}).get("requestId") or "")[:120]
            if request_id:
                with progress_lock: progress_store.pop(request_id, None)
            log.exception("Unhandled SQLite RPC failure")
            return JSONResponse({"error": "حدث خطأ داخلي أثناء تنفيذ عملية SQLite المحلية.", "detail": str(exc)[:500]}, status_code=500)

    @app.get("/device-identity")
    async def local_device_identity(request: Request):
        if not check_origin(request) or not check_token(request):
            return JSONResponse({"error": "تم رفض طلب قراءة هوية جهاز Windows."}, status_code=403)
        try:
            fingerprint = await run_in_threadpool(get_device_fingerprint)
            return JSONResponse({
                "fingerprint": fingerprint,
                "algorithm": "sha256-machine-guid-system-volume-serial-v1",
                "hardwareBinding": True,
                "rawIdentifiersExposed": False
            }, headers={"Cache-Control": "no-store"})
        except Exception as exc:
            log.warning("Windows device identity unavailable: %s", exc)
            return JSONResponse({
                "error": "تعذر قراءة بصمة جهاز Windows؛ لن يتم إصدار ترخيص مرتبط بالجهاز.",
                "detail": str(exc)[:240]
            }, status_code=503)

    @app.get("/ai/status")
    async def local_ai_status(request: Request):
        if not check_origin(request) or not check_token(request):
            return JSONResponse({"error": "تم رفض طلب غير مصرح به إلى المساعد المحلي."}, status_code=403)
        return JSONResponse(local_ai.status(), headers={"Cache-Control": "no-store"})

    @app.post("/ai/auto-configure")
    async def local_ai_auto_configure(request: Request):
        if not check_origin(request) or not check_token(request):
            return JSONResponse({"error": "تم رفض طلب غير مصرح به إلى إعدادات المساعد المحلي."}, status_code=403)
        result = await run_in_threadpool(local_ai.auto_configure)
        return JSONResponse(result, headers={"Cache-Control": "no-store"})

    @app.post("/ai/config")
    async def local_ai_config(request: Request):
        if not check_origin(request) or not check_token(request):
            return JSONResponse({"error": "تم رفض طلب غير مصرح به إلى إعدادات المساعد المحلي."}, status_code=403)
        try:
            body = await request.json()
            result = await run_in_threadpool(local_ai.configure, str(body.get("runner") or ""), str(body.get("model") or ""), int(body.get("contextSize") or 4096), int(body.get("threads") or 0))
            return JSONResponse(result, headers={"Cache-Control": "no-store"})
        except ValueError as exc:
            return JSONResponse({"error": str(exc)}, status_code=400)

    @app.post("/ai/memory/index")
    async def local_ai_memory_index(request: Request):
        if not check_origin(request) or not check_token(request):
            return JSONResponse({"error": "تم رفض طلب غير مصرح به إلى المساعد المحلي."}, status_code=403)
        try:
            body = await request.json()
            messages = body.get("messages") if isinstance(body.get("messages"), list) else []
            return JSONResponse(await run_in_threadpool(local_ai.index_memory, messages), headers={"Cache-Control": "no-store"})
        except Exception:
            return JSONResponse({"available": False, "indexed": 0}, status_code=503)

    @app.get("/ai/memory/search")
    async def local_ai_memory_search(request: Request):
        if not check_origin(request) or not check_token(request):
            return JSONResponse({"error": "تم رفض طلب غير مصرح به إلى المساعد المحلي."}, status_code=403)
        query = str(request.query_params.get("q") or "")[:200]
        return JSONResponse(await run_in_threadpool(local_ai.search_memory, query), headers={"Cache-Control": "no-store"})

    @app.post("/ai/memory/clear")
    async def local_ai_memory_clear(request: Request):
        if not check_origin(request) or not check_token(request):
            return JSONResponse({"error": "تم رفض طلب غير مصرح به إلى المساعد المحلي."}, status_code=403)
        return JSONResponse(await run_in_threadpool(local_ai.clear_memory), headers={"Cache-Control": "no-store"})

    @app.post("/ai/cancel")
    async def local_ai_cancel(request: Request):
        if not check_origin(request) or not check_token(request):
            return JSONResponse({"error": "تم رفض طلب إيقاف المساعد المحلي."}, status_code=403)
        return JSONResponse(await run_in_threadpool(local_ai.cancel), headers={"Cache-Control": "no-store"})

    @app.post("/ai/chat")
    async def local_ai_chat(request: Request):
        if not check_origin(request) or not check_token(request):
            return JSONResponse({"error": "تم رفض طلب غير مصرح به إلى المساعد المحلي."}, status_code=403)
        try:
            body = await request.json()
            prompt = str(body.get("prompt") or "")
            context = body.get("dataContext") if isinstance(body.get("dataContext"), dict) else {}
            history = body.get("history") if isinstance(body.get("history"), list) else []
            result = await run_in_threadpool(local_ai.chat, prompt, context, history)
            return JSONResponse(result, headers={"Cache-Control": "no-store"})
        except ValueError as exc:
            return JSONResponse({"error": str(exc)}, status_code=400)
        except RuntimeError as exc:
            return JSONResponse({"error": str(exc)}, status_code=503)

    @app.get("/native/health")
    async def native_health(request: Request):
        if not check_origin(request) or not check_token(request):
            return JSONResponse({"error": "تم رفض طلب فحص خدمة Windows المحلية."}, status_code=403)
        bridge = app.state.native_bridge
        if bridge is None:
            return JSONResponse({"ok": False, "ready": False, "error": "لم يتم تسجيل جسر Windows داخل الخدمة المحلية."}, status_code=503)
        try:
            status = await run_in_threadpool(bridge.invoke_native, "get_native_status", [])
            return JSONResponse({"ok": True, **status}, headers={"Cache-Control": "no-store"})
        except Exception as exc:
            log.exception("Native Windows bridge health check failed")
            return JSONResponse({"ok": False, "ready": False, "error": str(exc)[:300]}, status_code=503)

    @app.post("/native/rpc")
    async def native_rpc(request: Request):
        if not check_origin(request) or not check_token(request):
            return JSONResponse({"error": "تم رفض طلب غير مصرح به إلى خدمات Windows المحلية."}, status_code=403)
        raw = await request.body()
        if len(raw) > MAX_RPC_BODY:
            return JSONResponse({"error": "حجم طلب خدمة Windows يتجاوز الحد المسموح."}, status_code=413)
        bridge = app.state.native_bridge
        if bridge is None:
            return JSONResponse({"error": "جسر Windows الأصلي غير مسجل داخل الخدمة المحلية."}, status_code=503)
        try:
            envelope = json.loads(raw or b"{}")
            if not isinstance(envelope, dict):
                return JSONResponse({"error": "صيغة طلب خدمة Windows غير صالحة."}, status_code=400)
            method = str(envelope.get("method") or "")
            args = envelope.get("args") or []
            if not isinstance(args, list):
                return JSONResponse({"error": "قائمة معاملات خدمة Windows غير صالحة."}, status_code=400)
            result = await run_in_threadpool(bridge.invoke_native, method, args)
            return JSONResponse(result, headers={"Cache-Control": "no-store"})
        except PermissionError as exc:
            return JSONResponse({"error": str(exc), "name": "PermissionError"}, status_code=403)
        except ValueError as exc:
            return JSONResponse({"error": str(exc), "name": "ValueError"}, status_code=400)
        except RuntimeError as exc:
            log.warning("Native Windows RPC unavailable: %s", exc)
            return JSONResponse({"error": str(exc), "name": "RuntimeError"}, status_code=503)
        except Exception as exc:
            log.exception("Unhandled native Windows RPC failure")
            return JSONResponse({"error": "حدث خطأ أثناء تنفيذ خدمة Windows المحلية.", "detail": str(exc)[:500]}, status_code=500)

    @app.get("/progress/{request_id}")
    async def rpc_progress(request_id: str, request: Request):
        if not check_origin(request) or not check_token(request):
            return JSONResponse({"error": "تم رفض طلب متابعة عملية SQLite."}, status_code=403)
        with progress_lock:
            report = progress_store.get(str(request_id)[:120])
        return JSONResponse({"progress": report}, headers={"Cache-Control": "no-store"})

    @app.get("/updates/manifest")
    async def update_manifest(request: Request):
        if not check_origin(request) or not check_token(request):
            return JSONResponse({"error": "تم رفض طلب فحص التحديثات."}, status_code=403)
        manifest_url = str(__import__("os").environ.get("BAKRY_UPDATE_MANIFEST_URL", UPDATE_MANIFEST_URL))
        parsed = urlparse(manifest_url)
        if parsed.scheme != "https" or parsed.hostname not in {"raw.githubusercontent.com", "github.com"}:
            return JSONResponse({"error": "مصدر بيان التحديث غير معتمد."}, status_code=500)
        try:
            async with httpx.AsyncClient(timeout=25, follow_redirects=True) as client:
                response = await client.get(manifest_url, headers={"Accept": "application/json", "Cache-Control": "no-cache"})
                response.raise_for_status()
                manifest = response.json()
            if not isinstance(manifest, dict): raise ValueError("بيان التحديث ليس كائن JSON.")
            return JSONResponse(manifest, headers={"Cache-Control": "no-store"})
        except Exception as exc:
            log.warning("Manual release check failed: %s", exc)
            return JSONResponse({"error": "تعذر جلب بيان التحديث من GitHub.", "detail": str(exc)[:300]}, status_code=502)

    return app
