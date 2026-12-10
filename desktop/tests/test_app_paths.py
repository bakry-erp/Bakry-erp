from __future__ import annotations

from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import app_paths


def test_user_data_root_creates_persistent_data_subfolders(monkeypatch, tmp_path: Path):
    base = tmp_path / "local-data"
    monkeypatch.setenv("XDG_DATA_HOME", str(base))

    root = app_paths.data_root()

    assert root == base / "BakryERP"
    for name in ("backups", "logs", "exports", "imports", "migration-safety"):
        assert (root / name).is_dir()
    assert app_paths.log_root() == root / "logs"
