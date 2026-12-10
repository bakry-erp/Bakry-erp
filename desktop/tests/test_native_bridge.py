from pathlib import Path
import hashlib

import pytest

from desktop.native_bridge import DesktopNativeBridge


def test_case_image_storage_uses_safe_unique_names_and_can_be_previewed(tmp_path: Path):
    bridge = DesktopNativeBridge(tmp_path / "user-data")
    source = tmp_path / "report.png"
    source.write_bytes(b"\x89PNG\r\n\x1a\n" + b"sample image bytes")

    first = bridge._store_case_image_path(str(source), "أحمد / محمد", "123/2026")
    second = bridge._store_case_image_path(str(source), "أحمد / محمد", "123/2026")
    assert first["stored"] and second["stored"]
    assert first["filename"] != second["filename"]
    assert (bridge.case_dir / first["filename"]).is_file()
    preview = bridge.read_case_image(first["filename"])
    assert preview["mimeType"] == "image/png"
    assert preview["contentBase64"]


def test_case_image_storage_rejects_non_image_and_unsupported_extensions(tmp_path: Path):
    bridge = DesktopNativeBridge(tmp_path / "user-data")
    source = tmp_path / "not-image.txt"
    source.write_text("not an image", encoding="utf-8")
    with pytest.raises(ValueError):
        bridge._store_case_image_path(str(source), "عميل", "55")


def test_download_host_validation_and_streaming_sha256(tmp_path: Path):
    assert DesktopNativeBridge._trusted_download_url("https://github.com/owner/repo/releases/download/tag/app.exe").startswith("https://")
    with pytest.raises(RuntimeError):
        DesktopNativeBridge._trusted_download_url("http://github.com/app.exe")
    with pytest.raises(RuntimeError):
        DesktopNativeBridge._trusted_download_url("https://evil.example/app.exe")
    target = tmp_path / "installer.exe"
    payload = b"installer-test-content"
    target.write_bytes(payload)
    assert DesktopNativeBridge._sha256_file(target) == hashlib.sha256(payload).hexdigest()


def test_windows_installer_architecture_uses_native_os_architecture(monkeypatch):
    import desktop.native_bridge as bridge_module

    with monkeypatch.context() as patch:
        patch.setattr(bridge_module.os, "name", "nt")
        patch.setattr(bridge_module.platform, "release", lambda: "7")
        patch.setattr(bridge_module.platform, "version", lambda: "6.1.7601")
        patch.setattr(bridge_module.platform, "machine", lambda: "x86")
        patch.setenv("PROCESSOR_ARCHITECTURE", "x86")
        patch.setenv("PROCESSOR_ARCHITEW6432", "AMD64")
        assert DesktopNativeBridge._windows_target_key() == "windows7_x64"
    with monkeypatch.context() as patch:
        patch.setattr(bridge_module.os, "name", "nt")
        patch.setattr(bridge_module.platform, "release", lambda: "7")
        patch.setattr(bridge_module.platform, "version", lambda: "6.1.7601")
        patch.setattr(bridge_module.platform, "machine", lambda: "x86")
        patch.delenv("PROCESSOR_ARCHITEW6432", raising=False)
        patch.setenv("PROCESSOR_ARCHITECTURE", "x86")
        assert DesktopNativeBridge._windows_target_key() == "windows7_x86"
