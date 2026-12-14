from pathlib import Path
import asyncio
import zipfile

import httpx

from desktop.ui_server import create_ui_app


def test_ui_server_serves_frontend_bundle_resource_and_rejects_traversal(tmp_path: Path):
    resources = tmp_path / "resources"
    resources.mkdir()
    bundle = resources / "frontend_bundle.zip"
    with zipfile.ZipFile(bundle, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("index.html", "<html>offline-bakry</html>")
        archive.writestr("js/app.js", "window.bakry = true;")
    app = create_ui_app(tmp_path)

    async def run():
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            index = await client.get("/")
            script = await client.get("/js/app.js?v=test")
            traversal = await client.get("/%2e%2e/secret.txt")
        return index, script, traversal

    index, script, traversal = asyncio.run(run())
    assert index.status_code == 200 and "offline-bakry" in index.text
    assert script.status_code == 200 and "window.bakry" in script.text
    assert traversal.status_code in (400, 404)
    app.state.frontend_archive.close()
