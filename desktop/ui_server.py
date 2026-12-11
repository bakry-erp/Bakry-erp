"""Local static UI host and same-origin reverse proxy to port 18081."""
from __future__ import annotations
from contextlib import asynccontextmanager
import inspect
from pathlib import Path

import httpx
from fastapi import FastAPI, Request
from fastapi.responses import Response, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.gzip import GZipMiddleware

API_BASE = "http://127.0.0.1:18081"


def create_ui_app(app_root: Path) -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI):
        # Reuse one localhost connection pool for RPC bursts instead of creating a
        # new TCP client for every database request.
        app.state.api_client = httpx.AsyncClient(timeout=190, limits=httpx.Limits(max_connections=32, max_keepalive_connections=16))
        try:
            yield
        finally:
            await app.state.api_client.aclose()

    app = FastAPI(title="Bakry ERP Desktop UI", docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)
    app.add_middleware(GZipMiddleware, minimum_size=900)

    @app.api_route("/api/local-sqlite/{path:path}", methods=["GET", "POST"])
    async def proxy_api(path: str, request: Request):
        # Browser-originated API traffic is same-origin on 18080; API stays loopback-private.
        origin = request.headers.get("origin")
        fetch_site = request.headers.get("sec-fetch-site", "")
        if origin not in (None, "http://127.0.0.1:18080") or (origin is None and fetch_site not in {"same-origin", "none"}):
            return JSONResponse({"error": "مصدر الطلب غير معتمد."}, status_code=403)
        url = f"{API_BASE}/{path}"
        headers = {k: v for k, v in request.headers.items() if k.lower() not in {"host", "content-length", "connection"}}
        headers["origin"] = "http://127.0.0.1:18080"
        headers["host"] = "127.0.0.1:18081"
        body = await request.body()
        try:
            # Native dialogs (Save As, folder chooser, scanner acquisition) can
            # remain open while the user interacts with Windows. Give these RPCs
            # a longer proxy timeout than ordinary local SQLite requests.
            timeout = 900 if path.startswith("native/") else 190
            client = request.app.state.api_client
            request_method = client.request
            request_kwargs = {
                "params": request.query_params,
                "content": body,
                "headers": headers,
            }
            # httpx accepts a per-request timeout. Small test adapters and
            # compatible third-party transports may expose the same request
            # contract without that optional keyword; do not let that adapter
            # detail break the local bridge round-trip.
            try:
                parameters = inspect.signature(request_method).parameters.values()
                supports_timeout = any(
                    parameter.name == "timeout" or parameter.kind == inspect.Parameter.VAR_KEYWORD
                    for parameter in parameters
                )
            except (TypeError, ValueError):
                supports_timeout = True
            if supports_timeout:
                request_kwargs["timeout"] = timeout
            upstream = await request_method(request.method, url, **request_kwargs)
            forward_headers = {}
            for name in ("content-type", "cache-control"):
                if name in upstream.headers: forward_headers[name] = upstream.headers[name]
            return Response(upstream.content, status_code=upstream.status_code, headers=forward_headers)
        except httpx.HTTPError as exc:
            return JSONResponse({"error": "تعذر الاتصال بخادم SQLite المحلي.", "detail": str(exc)[:250]}, status_code=503)

    @app.get("/health")
    async def health():
        return {"ok": True, "service": "bakry-local-ui"}

    # Static mount is intentionally last so it cannot shadow the local API proxy.
    app.mount("/", StaticFiles(directory=str(app_root), html=True, check_dir=True), name="app")
    return app
