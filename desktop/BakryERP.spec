# -*- mode: python ; coding: utf-8 -*-
from pathlib import Path
from PyInstaller.utils.hooks import collect_submodules

# SPECPATH is the directory containing this spec file (desktop/).
# The application assets and database/ directory are one level above it.
ROOT = Path(SPECPATH).resolve().parent.parent

# Analysis.datas expects exactly (source, destination-directory) pairs.
# PyInstaller's Tree() produces TOC-style entries and must not be expanded here.
# Build ordinary data pairs so nested app assets retain their relative folders.
asset_dirs = [
    "css", "database", "fonts", "icons", "js", "owner-app", "vendor", "webfonts"
]
datas = []
for name in asset_dirs:
    source_root = ROOT / name
    if not source_root.is_dir():
        continue
    for source_file in source_root.rglob("*"):
        if not source_file.is_file():
            continue
        if "__pycache__" in source_file.parts or source_file.suffix.lower() in {".pyc", ".pyo"}:
            continue
        relative_parent = source_file.relative_to(source_root).parent
        destination = Path("app") / name / relative_parent
        datas.append((str(source_file), destination.as_posix()))

for name in (
    "index.html", "owner.html", "sqlite-test.html", "manifest.webmanifest",
    "owner.manifest.webmanifest", "release.json", "sw.js"
):
    source_file = ROOT / name
    if source_file.is_file():
        datas.append((str(source_file), "app"))

hiddenimports = []
for package in ("fastapi", "starlette", "uvicorn", "httpx", "cryptography"):
    hiddenimports += collect_submodules(package)

analysis = Analysis(
    [str(ROOT / "desktop" / "main.py")],
    pathex=[str(ROOT / "desktop"), str(ROOT)],
    binaries=[], datas=datas, hiddenimports=hiddenimports,
    hookspath=[], hooksconfig={}, runtime_hooks=[],
    excludes=["tkinter", "matplotlib", "numpy", "pandas"],
    noarchive=False, optimize=1,
)
pyz = PYZ(analysis.pure)
exe = EXE(
    pyz, analysis.scripts, [], exclude_binaries=True,
    name="BakryERP", debug=False, bootloader_ignore_signals=False,
    strip=False, upx=True, upx_exclude=[], runtime_tmpdir=None,
    console=False, disable_windowed_traceback=False,
    argv_emulation=False, target_arch=None, codesign_identity=None, entitlements_file=None,
)
coll = COLLECT(
    exe, analysis.binaries, analysis.datas, strip=False, upx=True,
    upx_exclude=[], name="BakryERP",
)
