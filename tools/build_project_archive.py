#!/usr/bin/env python
"""Create a complete source ZIP plus the generated offline frontend bundle."""
from __future__ import print_function
import argparse
import os
import subprocess
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_NAME = "BakryERP-V9.4.21-R6.5-Full-Project.zip"

def build_archive(output=None):
    destination = Path(output) if output else ROOT / DEFAULT_NAME
    if not destination.is_absolute():
        destination = ROOT / destination
    destination.parent.mkdir(parents=True, exist_ok=True)
    raw_paths = subprocess.check_output(["git", "ls-files", "-z"], cwd=str(ROOT))
    tracked_paths = [item.decode("utf-8") for item in raw_paths.split(b"\0") if item]
    frontend_bundle = ROOT / "frontend_bundle.zip"
    if not frontend_bundle.is_file():
        raise RuntimeError("Run tools/build_frontend_bundle.py before packaging the project.")
    temporary = destination.with_name(destination.name + ".tmp")
    with zipfile.ZipFile(str(temporary), "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
        for relative in tracked_paths:
            if relative == "frontend_bundle.zip":
                continue
            source = ROOT / relative
            if source.is_file():
                archive.write(str(source), relative.replace("\\", "/"))
        archive.write(str(frontend_bundle), "frontend_bundle.zip")
    os.replace(str(temporary), str(destination))
    with zipfile.ZipFile(str(destination), "r") as archive:
        broken = archive.testzip()
        if broken:
            raise RuntimeError("Corrupt project ZIP entry: " + broken)
        names = set(archive.namelist())
        required = {"index.html", "release.json", "desktop/main.py", "frontend_bundle.zip", "tools/build_project_archive.py"}
        missing = sorted(required - names)
        if missing:
            raise RuntimeError("Project ZIP is missing required files: " + ", ".join(missing))
    return destination

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", default=DEFAULT_NAME, help="ZIP destination path.")
    args = parser.parse_args()
    result = build_archive(args.output)
    print("[project-archive] Created and verified: {0} ({1} bytes)".format(result, result.stat().st_size))

if __name__ == "__main__":
    main()
