from __future__ import annotations

import base64
import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from desktop.backend import native_sqlite
from desktop.backend.api import EXPECTED_ORIGIN, create_api_app
from desktop.backend.device_identity import derive_device_fingerprint, get_device_fingerprint


ROOT = Path(__file__).resolve().parents[2]


def _token(payload: dict) -> str:
    raw = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    return "BKRY1." + base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=") + ".signature"


def test_device_fingerprint_is_stable_and_changes_with_windows_installation():
    guid = "12345678-1234-4234-8234-123456789abc"
    first = derive_device_fingerprint(guid, 123456789)
    assert first == derive_device_fingerprint(guid.upper(), 123456789)
    assert first != derive_device_fingerprint("12345678-1234-4234-8234-123456789abd", 123456789)
    assert first != derive_device_fingerprint(guid, 123456790)
    assert len(first) == 64


@pytest.mark.parametrize(
    "guid,serial",
    [
        ("", 123),
        ("not-a-guid", 123),
        ("12345678-1234-4234-8234-123456789abc", 0),
        ("12345678-1234-4234-8234-123456789abc", -1),
    ],
)
def test_device_fingerprint_rejects_missing_or_invalid_identifiers(guid, serial):
    with pytest.raises(ValueError):
        derive_device_fingerprint(guid, serial)


def test_native_license_binding_accepts_legacy_and_matching_device_but_rejects_copy(monkeypatch):
    fingerprint = "a" * 64
    monkeypatch.setattr(native_sqlite, "get_device_fingerprint", lambda: fingerprint)
    # Previously activated licenses without the optional claim remain readable.
    native_sqlite.NativeSQLiteEngine._assert_license_device_binding(_token({"licenseId": "legacy"}))
    native_sqlite.NativeSQLiteEngine._assert_license_device_binding(
        _token({"licenseId": "bound", "deviceFingerprint": fingerprint})
    )
    with pytest.raises(RuntimeError, match="Windows"):
        native_sqlite.NativeSQLiteEngine._assert_license_device_binding(
            _token({"licenseId": "copied", "deviceFingerprint": "b" * 64})
        )


def test_native_license_binding_rejects_malformed_fingerprint(monkeypatch):
    monkeypatch.setattr(native_sqlite, "get_device_fingerprint", lambda: "a" * 64)
    with pytest.raises(RuntimeError, match="غير صالحة"):
        native_sqlite.NativeSQLiteEngine._assert_license_device_binding(
            _token({"licenseId": "bad", "deviceFingerprint": "not-a-hash"})
        )


def test_authenticated_api_exposes_only_hashed_device_identity(monkeypatch, tmp_path):
    fingerprint = "c" * 64
    monkeypatch.setattr("desktop.backend.api.get_device_fingerprint", lambda: fingerprint)
    token = "local-device-token-" + ("x" * 40)
    app = create_api_app(ROOT, tmp_path, desktop_token=token)
    headers = {
        "Origin": EXPECTED_ORIGIN,
        "Host": "127.0.0.1:18081",
        "X-Bakry-Desktop-Token": token,
    }
    with TestClient(app) as client:
        response = client.get("/device-identity", headers=headers)
        assert response.status_code == 200
        body = response.json()
        assert body["fingerprint"] == fingerprint
        assert body["hardwareBinding"] is True
        assert body["rawIdentifiersExposed"] is False
        denied = client.get("/device-identity", headers={"Origin": EXPECTED_ORIGIN, "Host": "127.0.0.1:18081"})
        assert denied.status_code == 403

def test_windows_device_fingerprint_can_be_read_without_admin():
    import os
    if os.name != "nt":
        pytest.skip("Windows registry and volume identity are unavailable on this test host.")
    fingerprint = get_device_fingerprint()
    assert len(fingerprint) == 64
    assert all(char in "0123456789abcdef" for char in fingerprint)
