#!/usr/bin/env python
"""Fetch the pinned DigitalAhmed Egyptian-Arabic GGUF for offline installer bundling."""
from __future__ import print_function

import argparse
import hashlib
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MODEL_ID = "mradermacher/DigitalAhmed-V3-qwen2.5-0.5B-GGUF"
REVISION = "f6e6ce1a69705db8a887e7faa7062b93af3273a4"
EXPECTED_SHA256 = "2a9a384c9e1fc2b60b551a469598b2bfc15eea62ca44c082986a04cd5d7a2312"
EXPECTED_XET_HASH = "b9d5ca6b315a9953b2dd4f238c5318381a3f84469983a6cbb3639c79e09a4ce2"
APPROXIMATE_SIZE_BYTES = 398_000_000
MAX_MODEL_SIZE_BYTES = 400_000_000
FILENAME = "DigitalAhmed-V3-qwen2.5-0.5B.Q4_K_M.gguf"
DESTINATION = ROOT / "desktop" / "resources" / "ai" / "models"
MANIFEST_NAME = "digitalahmed-v3-q4_k_m.manifest.json"
LICENSE_NAME = "LICENSE-DigitalAhmed-Apache-2.0.txt"
NOTICE_NAME = "NOTICE-DigitalAhmed.txt"
LICENSE_URL = "https://www.apache.org/licenses/LICENSE-2.0.txt"
MIN_SIZE = 300_000_000
MAX_SIZE = MAX_MODEL_SIZE_BYTES
BLOCK_SIZE = 2 * 1024 * 1024


def _request(url, accept="application/json"):
    request = urllib.request.Request(
        url,
        headers={
            "User-Agent": "BakryERP-HF40-pinned-model-builder/1.0",
            "Accept": accept,
        },
    )
    return urllib.request.urlopen(request, timeout=180)


def _sha256(path):
    digest = hashlib.sha256()
    with open(str(path), "rb") as stream:
        for block in iter(lambda: stream.read(BLOCK_SIZE), b""):
            digest.update(block)
    return digest.hexdigest()


def _get_pinned_metadata():
    query = urllib.parse.urlencode({"blobs": "true"})
    url = "https://huggingface.co/api/models/{}/revision/{}?{}".format(
        MODEL_ID, REVISION, query
    )
    with _request(url) as response:
        payload = json.loads(response.read().decode("utf-8"))
    siblings = payload.get("siblings") or []
    match = next(
        (item for item in siblings if item.get("rfilename") == FILENAME),
        None,
    )
    if not match:
        raise RuntimeError(
            "Pinned Hugging Face revision does not contain the expected Q4_K_M file."
        )
    lfs = match.get("lfs") or {}
    oid = str(lfs.get("oid") or match.get("oid") or "").strip()
    if oid.startswith("sha256:"):
        oid = oid.split(":", 1)[1]
    if oid:
        if len(oid) != 64 or any(ch not in "0123456789abcdefABCDEF" for ch in oid):
            raise RuntimeError("Hugging Face returned an invalid SHA-256 for the model file.")
        if oid.lower() not in (EXPECTED_SHA256, EXPECTED_XET_HASH):
            raise RuntimeError("Pinned Hugging Face file/Xet metadata changed; refusing to package.")
    # Xet-backed files can omit sibling.lfs.oid from the model-info endpoint.
    # This digest was read from the exact pinned file page and identifies the raw file,
    # not the Xet object hash.
    oid = EXPECTED_SHA256
    size = int(lfs.get("size") or match.get("size") or 0)
    if size and (size < MIN_SIZE or size > MAX_MODEL_SIZE_BYTES):
        raise RuntimeError(
            "Unexpected pinned model size: {} bytes (expected {}–{}).".format(
                size, MIN_SIZE, MAX_SIZE
            )
        )
    return {
        "repo_id": MODEL_ID,
        "revision": REVISION,
        "filename": FILENAME,
        "size_bytes": size or APPROXIMATE_SIZE_BYTES,
        "size_metadata_available": bool(size),
        "sha256": EXPECTED_SHA256,
        "xet_hash": EXPECTED_XET_HASH,
        "license": "Apache-2.0",
        "download_url": "https://huggingface.co/{}/resolve/{}/{}".format(
            MODEL_ID, REVISION, urllib.parse.quote(FILENAME)
        ),
    }


def _download_verified(metadata, destination):
    destination.parent.mkdir(parents=True, exist_ok=True)
    partial = destination.with_suffix(destination.suffix + ".part")
    last_error = None
    for attempt in range(1, 4):
        try:
            digest = hashlib.sha256()
            received = 0
            request = urllib.request.Request(
                metadata["download_url"] + "?download=true",
                headers={
                    "User-Agent": "BakryERP-HF40-pinned-model-builder/1.0",
                    "Accept": "application/octet-stream",
                },
            )
            with urllib.request.urlopen(request, timeout=300) as response:
                with open(str(partial), "wb") as output:
                    while True:
                        block = response.read(BLOCK_SIZE)
                        if not block:
                            break
                        output.write(block)
                        digest.update(block)
                        received += len(block)
                        if received > MAX_MODEL_SIZE_BYTES:
                            raise RuntimeError("DigitalAhmed GGUF exceeds the 400 MB bundled-model limit.")
                        if received and received % (64 * 1024 * 1024) < BLOCK_SIZE:
                            print("DigitalAhmed download: {} MiB".format(received // (1024 * 1024)))
            actual_hash = digest.hexdigest()
            if received < MIN_SIZE or received > MAX_MODEL_SIZE_BYTES:
                raise RuntimeError("Unexpected downloaded model size: {} bytes.".format(received))
            if metadata.get("size_metadata_available") and received != metadata["size_bytes"]:
                raise RuntimeError(
                    "Model size mismatch: received {}, expected {}.".format(
                        received, metadata["size_bytes"]
                    )
                )
            if actual_hash.lower() != metadata["sha256"]:
                raise RuntimeError(
                    "Model SHA-256 mismatch: received {}, expected {}.".format(
                        actual_hash, metadata["sha256"]
                    )
                )
            with open(str(partial), "rb") as stream:
                if stream.read(4) != b"GGUF":
                    raise RuntimeError("Downloaded file does not have a GGUF header.")
            os.replace(str(partial), str(destination))
            return actual_hash
        except Exception as exc:
            last_error = exc
            try:
                if partial.exists():
                    partial.unlink()
            except OSError:
                pass
            if attempt < 3:
                time.sleep(attempt * 3)
    raise RuntimeError("Could not fetch the pinned model: {}".format(last_error))


def prepare_model(force=False, root=ROOT):
    destination_root = Path(root) / "desktop" / "resources" / "ai" / "models"
    destination = destination_root / FILENAME
    manifest_path = destination_root / MANIFEST_NAME
    metadata = _get_pinned_metadata()
    for stale_name in ("nawah-rag-grpo-q8_0.gguf", "nawah-rag-q8.manifest.json"):
        stale_path = destination_root / stale_name
        if stale_path.is_file():
            stale_path.unlink()
    if destination.is_file() and not force:
        actual_size = destination.stat().st_size
        actual_hash = _sha256(destination)
        if actual_size == metadata["size_bytes"] and actual_hash == metadata["sha256"]:
            print("Verified cached DigitalAhmed Q4_K_M:", actual_size, "bytes")
        else:
            destination.unlink()
            _download_verified(metadata, destination)
    else:
        _download_verified(metadata, destination)
    if destination.stat().st_size > MAX_MODEL_SIZE_BYTES:
        raise RuntimeError("DigitalAhmed model exceeds the 400 MB bundled-model limit.")
    metadata["verified_sha256"] = _sha256(destination)
    metadata["verified_size_bytes"] = destination.stat().st_size
    metadata["verified_at_build"] = True
    manifest_path.write_text(
        json.dumps(metadata, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    # Include the complete Apache-2.0 license text with the model payload.
    license_path = destination_root / LICENSE_NAME
    if not license_path.is_file():
        with _request(LICENSE_URL, "text/plain") as response:
            license_text = response.read().decode("utf-8")
        if "Apache License" not in license_text or "Version 2.0, January 2004" not in license_text:
            raise RuntimeError("The Apache-2.0 license text could not be verified.")
        license_path.write_text(license_text, encoding="utf-8")
    notice = (
        "DigitalAhmed V3 Q4_K_M\n"
        "Source model: https://huggingface.co/" + MODEL_ID + "\n"
        "Pinned revision: " + REVISION + "\n"
        "File: " + FILENAME + "\n"
        "License metadata: Apache-2.0 (Hugging Face model card).\n"
        "Bakry AI maintains its own product identity and does not impersonate the model author.\n"
    )
    (destination_root / NOTICE_NAME).write_text(notice, encoding="utf-8")
    return metadata


if __name__ == "__main__":
    parser = argparse.ArgumentParser(
        description="Download and verify the pinned DigitalAhmed GGUF at build time."
    )
    parser.add_argument("--force", action="store_true", help="Download the pinned file again.")
    args = parser.parse_args()
    result = prepare_model(force=args.force)
    print("PASS: DigitalAhmed Q4_K_M is present and hash-verified.")
    print("File:", result["filename"])
    print("Size:", result["verified_size_bytes"])
    print("SHA-256:", result["verified_sha256"])
    print("Source revision:", result["revision"])
    print("Maximum bundled model size:", MAX_MODEL_SIZE_BYTES, "bytes")
