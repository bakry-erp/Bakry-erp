from __future__ import annotations

from pathlib import Path
import os
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import app_paths


def test_user_data_root_creates_persistent_data_subfolders(monkeypatch, tmp_path: Path):
    base = tmp_path / "local-data"
    # Windows intentionally uses LOCALAPPDATA; XDG_DATA_HOME is a Unix
    # convention and must not override the stable Windows per-user data path.
    if os.name == "nt":
        monkeypatch.setenv("LOCALAPPDATA", str(base))
    else:
        monkeypatch.setenv("XDG_DATA_HOME", str(base))

    root = app_paths.data_root()

    assert root == base / "BakryERP"
    for name in ("backups", "logs", "exports", "imports", "migration-safety"):
        assert (root / name).is_dir()
    assert app_paths.log_root() == root / "logs"


def test_frozen_app_root_points_to_resource_root(monkeypatch, tmp_path: Path):
    monkeypatch.setattr(app_paths.sys, "frozen", True, raising=False)
    monkeypatch.setattr(app_paths.sys, "_MEIPASS", str(tmp_path), raising=False)
    assert app_paths.app_root() == tmp_path.resolve()
