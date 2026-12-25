#!/usr/bin/env python
"""Package a statically linked, source-built llama.cpp CLI for one Windows target."""
from __future__ import print_function

import argparse
import hashlib
import json
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE_REPOSITORY = "https://github.com/Amengh/llama.cpp-windows7"
SOURCE_COMMIT = "f3e05920c2db79e72d0abf85788bc2ba9b551435"
LICENSE_RELATIVE = Path("third_party") / "llama.cpp-windows7" / "LICENSE"
TARGETS = {
    "win-x64-win7": {"machine": 0x8664, "architecture": "x64", "min_windows": "Windows 7 SP1"},
    "win-x64-cpu": {"machine": 0x8664, "architecture": "x64", "min_windows": "Windows 7 SP1"},
    "win-x86-cpu": {"machine": 0x014c, "architecture": "x86", "min_windows": "Windows 7 SP1"},
}
RUNTIME_ROOT = Path("desktop") / "resources" / "ai" / "runtimes"
MAX_RUNTIME_SIZE_BYTES = 100_000_000


def sha256(path):
    digest = hashlib.sha256()
    with open(str(path), "rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def pe_machine(path):
    with open(str(path), "rb") as stream:
        if stream.read(2) != b"MZ":
            return None
        stream.seek(0x3C)
        raw_offset = stream.read(4)
        if len(raw_offset) != 4:
            return None
        offset = int.from_bytes(raw_offset, "little")
        stream.seek(offset)
        if stream.read(4) != b"PE\0\0":
            return None
        raw_machine = stream.read(2)
        return int.from_bytes(raw_machine, "little") if len(raw_machine) == 2 else None


def inspect_imports(runner, objdump=None):
    imports = []
    if objdump:
        result = subprocess.run(
            [objdump, "-p", str(runner)],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            universal_newlines=True,
            encoding="utf-8",
            errors="replace",
            check=False,
        )
        if result.returncode:
            raise RuntimeError("objdump could not inspect llama-cli.exe: " + result.stderr[-1000:])
        for line in result.stdout.splitlines():
            marker = "DLL Name:"
            marker_index = line.lower().find(marker.lower())
            if marker_index >= 0:
                name = line[marker_index + len(marker):].split(")", 1)[0].strip().lower()
                if name:
                    imports.append(name)
    else:
        # PyInstaller already installs pefile in the existing Windows build
        # environment. Prefer it over a hard-coded MSYS2 path so x86/x64 and
        # Windows 7 builders inspect the same PE import table reliably.
        try:
            import pefile
            image = pefile.PE(str(runner), fast_load=True)
            image.parse_data_directories(
                directories=[pefile.DIRECTORY_ENTRY["IMAGE_DIRECTORY_ENTRY_IMPORT"]]
            )
            for entry in getattr(image, "DIRECTORY_ENTRY_IMPORT", []):
                name = getattr(entry, "dll", b"")
                if isinstance(name, bytes):
                    name = name.decode("ascii", "replace")
                if name:
                    imports.append(str(name).strip().lower())
        except Exception as exc:
            raise RuntimeError("Could not inspect PE imports with pefile: " + str(exc))
    if not imports:
        raise RuntimeError("No PE import table was found; static runtime verification is inconclusive.")
    forbidden = ("libstdc++", "libgcc", "libgcc_s", "libwinpthread", "libgomp", "libomp", "libatomic", "libssp", "libquadmath", "libgfortran", "msys-2.0", "msys-1.0", "cygwin1.dll")
    unexpected = [name for name in imports if any(token in name for token in forbidden)]
    if unexpected:
        raise RuntimeError(
            "llama-cli.exe still depends on a non-system runtime DLL: " + ", ".join(unexpected)
        )
    return sorted(set(imports))


def package_runtime(runner, target, root=ROOT, objdump=None):
    if target not in TARGETS:
        raise ValueError("Unsupported Windows AI runtime target: " + target)
    runner = Path(runner).resolve()
    if not runner.is_file() or runner.name.lower() != "llama-cli.exe":
        raise RuntimeError("The source-built llama-cli.exe is missing.")
    spec = TARGETS[target]
    actual_machine = pe_machine(runner)
    if actual_machine != spec["machine"]:
        raise RuntimeError(
            "PE architecture mismatch for {}: got {}, expected {}.".format(
                target, actual_machine, spec["machine"]
            )
        )
    if runner.stat().st_size < 500_000:
        raise RuntimeError("llama-cli.exe is unexpectedly small; refusing to package it.")
    if runner.stat().st_size >= MAX_RUNTIME_SIZE_BYTES:
        raise RuntimeError(
            "The embedded llama.cpp runtime must remain below 100 MB; got {} bytes.".format(
                runner.stat().st_size
            )
        )
    imports = inspect_imports(runner, objdump)
    root = Path(root).resolve()
    destination = root / RUNTIME_ROOT / target
    destination.mkdir(parents=True, exist_ok=True)
    packaged_runner = destination / "llama-cli.exe"
    shutil.copy2(str(runner), str(packaged_runner))
    license_source = root / LICENSE_RELATIVE
    if not license_source.is_file():
        raise RuntimeError("The pinned llama.cpp source MIT license is missing.")
    shutil.copy2(str(license_source), str(destination / "LICENSE-LLAMA-CPP-MIT.txt"))
    digest = sha256(packaged_runner)
    runtime_manifest = {
        "schema_version": 1,
        "product": "Bakry AI",
        "runtime": "llama.cpp llama-cli",
        "source_repository": SOURCE_REPOSITORY,
        "source_commit": SOURCE_COMMIT,
        "target": target,
        "architecture": spec["architecture"],
        "pe_machine": "0x{:04x}".format(spec["machine"]),
        "minimum_windows": spec["min_windows"],
        "static_linking": True,
        "openmp": False,
        "runner": "llama-cli.exe",
        "runner_size_bytes": packaged_runner.stat().st_size,
        "max_runtime_size_bytes": MAX_RUNTIME_SIZE_BYTES,
        "under_100mb": packaged_runner.stat().st_size < MAX_RUNTIME_SIZE_BYTES,
        "runner_sha256": digest,
        "pe_imports": imports,
        "license": "MIT",
        "network_required_at_runtime": False,
    }
    manifest_path = destination / "bakry-runtime.json"
    manifest_path.write_text(
        json.dumps(runtime_manifest, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    readme = (
        "Bakry AI — local, offline llama.cpp runtime\n"
        "Target: {target}\n"
        "Minimum Windows: {minimum}\n"
        "Source repository: {source}\n"
        "Pinned source commit: {commit}\n"
        "Runner SHA-256: {digest}\n"
        "Build profile: static link, OpenMP disabled, generic CPU baseline.\n"
        "Runtime does not download files or connect to a network.\n"
        "The MIT license is included in this directory.\n"
    ).format(
        target=target,
        minimum=spec["min_windows"],
        source=SOURCE_REPOSITORY,
        commit=SOURCE_COMMIT,
        digest=digest,
    )
    (destination / "BAKRY_RUNTIME_README_AR.txt").write_text(readme, encoding="utf-8")
    print("PASS: packaged", target, packaged_runner.stat().st_size, "bytes")
    print("SHA-256:", digest)
    print("PE imports:", ", ".join(imports))
    return runtime_manifest


if __name__ == "__main__":
    parser = argparse.ArgumentParser(
        description="Package a statically linked llama.cpp runtime built from pinned source."
    )
    parser.add_argument("--runner", required=True, help="Path to the source-built llama-cli.exe.")
    parser.add_argument("--target", required=True, choices=sorted(TARGETS))
    parser.add_argument("--objdump", default="", help="Optional PE inspector executable; pefile is used when omitted.")
    args = parser.parse_args()
    package_runtime(args.runner, args.target, objdump=args.objdump or None)
