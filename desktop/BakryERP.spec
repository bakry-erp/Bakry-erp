# -*- mode: python ; coding: utf-8 -*-
from pathlib import Path
from PyInstaller.building.datastruct import Tree
from PyInstaller.utils.hooks import collect_submodules

ROOT = Path(SPECPATH).resolve().parent.parent

# Copy the current web app intact into the frozen bundle. The Windows process serves
# these existing assets from /app; writable database, logs and backups live in AppData.
asset_dirs = [
    "css", "database", "fonts", "icons", "js", "owner-app", "vendor", "webfonts"
]
datas = []
for name in asset_dirs:
    path = ROOT / name
    if path.is_dir():
        datas += Tree(str(path), prefix=f"app/{name}")
for name in ("index.html", "owner.html", "sqlite-test.html", "manifest.webmanifest", "owner.manifest.webmanifest", "release.json", "sw.js"):
    path = ROOT / name
    if path.is_file(): datas.append((str(path), "app"))

hiddenimports = []
for package in ("fastapi", "starlette", "uvicorn", "httpx", "cryptography"):
    hiddenimports += collect_submodules(package)

analysis = Analysis(
    [str(ROOT / "desktop" / "main.py")],
    pathex=[str(ROOT / "desktop"), str(ROOT)],
    binaries=[], datas=datas, hiddenimports=hiddenimports,
    hookspath=[], hooksconfig={}, runtime_hooks=[], excludes=["tkinter", "matplotlib", "numpy", "pandas"],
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
