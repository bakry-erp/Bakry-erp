#!/usr/bin/env python
"""Prepare hash-pinned offline llama.cpp runtimes at build time only."""
from __future__ import print_function

import argparse
import hashlib
import shutil
import tempfile
import time
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RUNTIME_ROOT = Path("desktop/resources/ai/runtimes")
RUNTIMES = (
    {
        "name": "llama.cpp Windows 10+ x64 CPU b13641",
        "directory": "win-x64-cpu-b13641",
        "pe_machine": 0x8664,
        "archive": "llama-b13641-bin-win-cpu-x64.zip",
        "url": "https://github.com/ggml-org/llama.cpp/releases/download/b13641/llama-b13641-bin-win-cpu-x64.zip",
        "sha256": "5c34bc1bc5c2fd1b2f4c592a6948df1d5d2bfae42ccf55b010b24eb3d8858caf",
    },
    {
        "name": "llama.cpp Windows ARM64 CPU b13641",
        "directory": "win-arm64-cpu",
        "pe_machine": 0xAA64,
        "archive": "llama-b13641-bin-win-cpu-arm64.zip",
        "url": "https://github.com/ggml-org/llama.cpp/releases/download/b13641/llama-b13641-bin-win-cpu-arm64.zip",
        "sha256": "2db7f96c0c80cc06d502add0f724e5f5ca2a7623ce130963164b8c54a7439188",
    },
    {
        "name": "llama.cpp Windows 7 x64 community SSE4.2 b10333",
        "directory": "win-x64-win7",
        "pe_machine": 0x8664,
        "archive": "llama-cpp-win7-sse42.zip",
        "url": "https://github.com/cloudwithax/llama-cpp-win7/releases/download/b10333/llama-cpp-win7-sse42.zip",
        "sha256": "5a0573c6a63aa3b3c4e860e7135f9d3284b9d90923fcd5c851828f6414c69529",
    },
)
LICENSE_NAME = "LICENSE-LLAMA-CPP-MIT.txt"
README_NAME = "BAKRY_RUNTIME_README_AR.txt"
RUNNER_NAME = "llama-completion.exe"
SIDECAR_NAMES = ("llama-completion-impl.dll", "libllama-completion-impl.dll")


def _sha256(path):
    digest = hashlib.sha256()
    with open(str(path), "rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def _pe_machine(path):
    """Return the PE COFF machine value, or None for a non-PE file."""
    with open(str(path), "rb") as stream:
        if stream.read(2) != b"MZ":
            return None
        stream.seek(0x3C)
        offset_bytes = stream.read(4)
        if len(offset_bytes) != 4:
            return None
        offset = int.from_bytes(offset_bytes, byteorder="little")
        stream.seek(offset)
        if stream.read(4) != b"PE\0\0":
            return None
        machine = stream.read(2)
        return int.from_bytes(machine, byteorder="little") if len(machine) == 2 else None


def _runtime_ready(directory, item):
    runner = directory / RUNNER_NAME
    return (
        runner.is_file()
        and _pe_machine(runner) == item["pe_machine"]
        and any((directory / name).is_file() for name in SIDECAR_NAMES)
        and (directory / LICENSE_NAME).is_file()
        and (directory / README_NAME).is_file()
        and item["sha256"].lower() in (directory / README_NAME).read_text(encoding="utf-8-sig").lower()
        and (item["directory"] != "win-x64-win7" or (directory / "README-LICENSE-SCOPE_AR.txt").is_file())
    )


def _safe_extract(archive, destination):
    with zipfile.ZipFile(str(archive), "r") as package:
        bad_member = package.testzip()
        if bad_member:
            raise RuntimeError("Damaged runtime archive member: " + bad_member)
        root = destination.resolve()
        for member in package.infolist():
            relative = Path(member.filename)
            if relative.is_absolute() or ".." in relative.parts:
                raise RuntimeError("Unsafe runtime archive path: " + member.filename)
            mode = (member.external_attr >> 16) & 0o170000
            if mode == 0o120000:
                raise RuntimeError("Runtime archive contains a symbolic link: " + member.filename)
            target = (destination / relative).resolve()
            try:
                target.relative_to(root)
            except ValueError:
                raise RuntimeError("Runtime archive path escaped its extraction directory")
            if member.is_dir():
                target.mkdir(parents=True, exist_ok=True)
                continue
            target.parent.mkdir(parents=True, exist_ok=True)
            with package.open(member, "r") as source, open(str(target), "wb") as output:
                shutil.copyfileobj(source, output)


def _download(url, target):
    last_error = None
    for attempt in range(3):
        try:
            request = urllib.request.Request(url, headers={"User-Agent": "BakryERP-pinned-runtime-build"})
            with urllib.request.urlopen(request, timeout=180) as response, open(str(target), "wb") as output:
                shutil.copyfileobj(response, output)
            return
        except Exception as exc:
            last_error = exc
            if attempt < 2:
                time.sleep(2 ** attempt)
    raise RuntimeError("Could not download pinned runtime: " + str(last_error))


def _prepare_one(root, item):
    runtime_root = root / RUNTIME_ROOT
    target = runtime_root / item["directory"]
    if _runtime_ready(target, item):
        print("Verified bundled AI runtime:", item["directory"])
        return

    license_source = runtime_root / "win-x64-cpu" / LICENSE_NAME
    if not license_source.is_file():
        raise RuntimeError("The llama.cpp MIT license is missing: " + str(license_source))

    with tempfile.TemporaryDirectory(prefix="bakry-ai-runtime-") as temporary:
        work = Path(temporary)
        archive = work / item["archive"]
        _download(item["url"], archive)
        actual = _sha256(archive)
        if actual != item["sha256"]:
            raise RuntimeError("Runtime SHA-256 mismatch for " + item["archive"] + ": " + actual)
        extracted = work / "extracted"
        extracted.mkdir()
        _safe_extract(archive, extracted)
        if not (extracted / RUNNER_NAME).is_file():
            raise RuntimeError("Runtime entry point missing from " + item["archive"])
        machine = _pe_machine(extracted / RUNNER_NAME)
        if machine != item["pe_machine"]:
            raise RuntimeError("Runtime PE architecture mismatch for " + item["archive"])
        if not any((extracted / name).is_file() for name in SIDECAR_NAMES):
            raise RuntimeError("Runtime completion DLL missing from " + item["archive"])

        target.mkdir(parents=True, exist_ok=True)
        for source in extracted.rglob("*"):
            if source.is_file():
                destination = target / source.relative_to(extracted)
                destination.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(str(source), str(destination))
        shutil.copy2(str(license_source), str(target / LICENSE_NAME))
        readme = [
            "Bakry ERP local offline runtime",
            item["name"],
            "Pinned archive SHA-256: " + item["sha256"],
            "The installed application does not download runtimes or contact the network.",
        ]
        if item["directory"] == "win-x64-win7":
            readme.extend([
                "Community source: https://github.com/cloudwithax/llama-cpp-win7/releases/tag/b10333",
                "The upstream llama.cpp MIT license is included. The release archive has no separate license file for its Win7 patch.",
            ])
            scope_note = (
                "هذا ملف ترخيص MIT الرسمي لمصدر ggml-org/llama.cpp عند b10333:\n"
                "https://github.com/ggml-org/llama.cpp/blob/b10333/LICENSE\n\n"
                "مستودع cloudwithax/llama-cpp-win7 لا يحتوي ملف LICENSE مستقلًا. لذلك يغطي\n"
                "هذا الملف ترخيص المصدر upstream فقط، ولا يثبت ترخيص تعديلات التوافق التي\n"
                "أجراها ناشر حزمة Windows 7. أُدرجت الحزمة كتبعيات اختيارية مع هذه الملاحظة؛\n"
                "ولا يعني ذلك أن ترخيص تعديلات التوافق قد حُسم.\n"
            )
            (target / "README-LICENSE-SCOPE_AR.txt").write_text(scope_note, encoding="utf-8")
        (target / README_NAME).write_text("\n".join(readme) + "\n", encoding="utf-8")
        if not _runtime_ready(target, item):
            raise RuntimeError("Prepared runtime failed its completeness check: " + item["directory"])
        print("Downloaded and verified pinned AI runtime:", item["directory"])


def ensure_ai_runtimes(root=ROOT, only=None):
    root = Path(root).resolve()
    selected_names = set(only or [])
    known_names = {item["directory"] for item in RUNTIMES}
    unknown = selected_names - known_names
    if unknown:
        raise ValueError("Unknown AI runtime target(s): " + ", ".join(sorted(unknown)))
    selected = [item for item in RUNTIMES if not selected_names or item["directory"] in selected_names]
    if not selected:
        raise ValueError("No AI runtime target selected.")
    for item in selected:
        _prepare_one(root, item)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Prepare only approved, hash-pinned offline llama.cpp runtimes.")
    parser.add_argument(
        "--only",
        action="append",
        choices=sorted(item["directory"] for item in RUNTIMES),
        help="Prepare only this runtime directory. May be supplied more than once.",
    )
    args = parser.parse_args()
    ensure_ai_runtimes(only=args.only)
