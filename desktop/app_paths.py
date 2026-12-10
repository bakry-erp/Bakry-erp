"""Resolve read-only application assets and per-user writable Windows data paths."""
from __future__ import annotations
import os
import sys
from pathlib import Path


def app_root() -> Path:
    if getattr(sys, "frozen", False):
        return (Path(getattr(sys, "_MEIPASS")) / "app").resolve()
    return Path(__file__).resolve().parents[1]


def data_root() -> Path:
    if os.name == "nt":
        base = Path(os.environ.get("LOCALAPPDATA") or (Path.home() / "AppData" / "Local"))
    else:
        base = Path(os.environ.get("XDG_DATA_HOME") or (Path.home() / ".local" / "share"))
    target = base / "BakryERP"
    target.mkdir(parents=True, exist_ok=True)
    # Keep all writable state outside Program Files / the replaceable app folder.
    # Existing database filenames stay at the root for backward compatibility.
    for name in ("backups", "logs", "exports", "imports", "migration-safety", "صورة القضايا"):
        (target / name).mkdir(parents=True, exist_ok=True)
    return target


def log_root() -> Path:
    target = data_root() / "logs"
    target.mkdir(parents=True, exist_ok=True)
    return target
