#!/usr/bin/env python
"""Fetch the pinned Nawah-50M Arabic RAG model (Q8_0, under 100 MB) at build time."""
from __future__ import print_function

import argparse
import hashlib
import json
import os
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MODEL_ID = "oddadmix/Nawah-50M-RAG-Support-2K"
REVISION = "7cf707c"
FILENAME = "nawah-rag-grpo-q8_0.gguf"
REMOTE_PATH = "gguf/" + FILENAME
EXPECTED_SHA256 = "96bcc83418bb0caf90658d9320ee744110e17c3c759668af1f333c250c75d214"
EXPECTED_XET_HASH = "1fb6e427141cce4a693ee9bc376614ec59523fe8e5949c8bcca103f385106c51"
APPROXIMATE_SIZE_BYTES = 57_000_000
MAX_MODEL_SIZE_BYTES = 100_000_000
MIN_SIZE = 50_000_000
MAX_SIZE = 65_000_000
DESTINATION_ROOT = ROOT / "desktop" / "resources" / "ai" / "models"
DESTINATION = DESTINATION_ROOT / FILENAME
MANIFEST_NAME = "nawah-rag-q8.manifest.json"
LICENSE_NAME = "LICENSE-Nawah-Apache-2.0.txt"
NOTICE_NAME = "NOTICE-Nawah-RAG.txt"
LICENSE_URL = "https://www.apache.org/licenses/LICENSE-2.0.txt"
BLOCK_SIZE = 2 * 1024 * 1024


def _request(url, accept="application/json", timeout=180):
    request = urllib.request.Request(
        url,
        headers={
            "User-Agent": "BakryERP-HF40-pinned-Nawah-builder/1.0",
            "Accept": accept,
        },
    )
    return urllib.request.urlopen(request, timeout=timeout)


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
        (item for item in siblings if item.get("rfilename") == REMOTE_PATH),
        None,
    )
    if not match:
        raise RuntimeError("The pinned Nawah GGUF file was not found at the pinned revision.")
    lfs = match.get("lfs") or {}
    xet_hash = str(lfs.get("oid") or match.get("oid") or "").strip()
    if xet_hash.startswith("sha256:"):
        xet_hash = xet_hash.split(":", 1)[1]
    if xet_hash and xet_hash.lower() not in (EXPECTED_XET_HASH, EXPECTED_SHA256):
        raise RuntimeError("Pinned Nawah file metadata changed; refusing to package.")
    size = int(lfs.get("size") or match.get("size") or 0)
    if size and not (MIN_SIZE <= size <= MAX_SIZE):
        raise RuntimeError("Unexpected pinned Nawah model size: {} bytes.".format(size))
    return {
        "repo_id": MODEL_ID,
        "revision": REVISION,
        "filename": FILENAME,
        "remote_path": REMOTE_PATH,
        "size_bytes": size or APPROXIMATE_SIZE_BYTES,
        "size_metadata_available": bool(size),
        "sha256": EXPECTED_SHA256,
        "xet_hash": EXPECTED_XET_HASH,
        "license": "Apache-2.0",
        "download_url": "https://huggingface.co/{}/resolve/{}/{}".format(
            MODEL_ID, REVISION, urllib.parse.quote(REMOTE_PATH, safe="/")
        ),
    }


def _download_verified(metadata, destination, force=False):
    destination.parent.mkdir(parents=True, exist_ok=True)
    partial = destination.with_suffix(destination.suffix + ".part")
    if destination.is_file() and not force:
        size = destination.stat().st_size
        if size <= MAX_MODEL_SIZE_BYTES and _sha256(destination) == EXPECTED_SHA256:
            return EXPECTED_SHA256
        destination.unlink()
    last_error = None
    for attempt in range(1, 4):
        try:
            digest = hashlib.sha256()
            received = 0
            request = urllib.request.Request(
                metadata["download_url"],
                headers={
                    "User-Agent": "BakryERP-HF40-pinned-Nawah-builder/1.0",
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
                            raise RuntimeError("Nawah GGUF exceeded the strict 100 MB model limit.")
                        if received and received % (16 * 1024 * 1024) < BLOCK_SIZE:
                            print("Nawah model download: {} MiB".format(received // (1024 * 1024)))
            actual_hash = digest.hexdigest().lower()
            if received < MIN_SIZE or received > MAX_SIZE:
                raise RuntimeError("Unexpected downloaded Nawah size: {} bytes.".format(received))
            if metadata.get("size_metadata_available") and received != metadata["size_bytes"]:
                raise RuntimeError(
                    "Nawah size mismatch: received {}, expected {}.".format(
                        received, metadata["size_bytes"]
                    )
                )
            if actual_hash != EXPECTED_SHA256:
                raise RuntimeError(
                    "Nawah raw SHA-256 mismatch: received {}, expected {}.".format(
                        actual_hash, EXPECTED_SHA256
                    )
                )
            with open(str(partial), "rb") as stream:
                if stream.read(4) != b"GGUF":
                    raise RuntimeError("Downloaded Nawah file does not have a GGUF header.")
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
    raise RuntimeError("Could not fetch the pinned Nawah model: {}".format(last_error))


def prepare_model(force=False, root=ROOT):
    destination_root = Path(root) / "desktop" / "resources" / "ai" / "models"
    destination = destination_root / FILENAME
    manifest_path = destination_root / MANIFEST_NAME
    metadata = _get_pinned_metadata()
    digest = _download_verified(metadata, destination, force=force)
    if destination.stat().st_size >= MAX_MODEL_SIZE_BYTES:
        raise RuntimeError("Model exceeds the strict 100 MB limit.")
    metadata["verified_sha256"] = digest
    metadata["verified_size_bytes"] = destination.stat().st_size
    metadata["verified_at_build"] = True
    manifest_path.write_text(
        json.dumps(metadata, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    license_path = destination_root / LICENSE_NAME
    if not license_path.is_file():
        with _request(LICENSE_URL, "text/plain", timeout=60) as response:
            license_text = response.read().decode("utf-8")
        if "Apache License" not in license_text or "Version 2.0, January 2004" not in license_text:
            raise RuntimeError("The Apache-2.0 license text could not be verified.")
        license_path.write_text(license_text, encoding="utf-8")
    notice = (
        "Nawah-50M-RAG-Support-2K Q8_0 GGUF\n"
        "Source model: https://huggingface.co/" + MODEL_ID + "\n"
        "Pinned revision: " + REVISION + "\n"
        "Remote file: " + REMOTE_PATH + "\n"
        "Raw file SHA-256: " + EXPECTED_SHA256 + "\n"
        "Separate Xet hash: " + EXPECTED_XET_HASH + "\n"
        "License: Apache-2.0 (model card).\n"
        "This model answers only from supplied context passages; it is not a general-knowledge or financial calculator.\n"
    )
    (destination_root / NOTICE_NAME).write_text(notice, encoding="utf-8")
    return metadata


if __name__ == "__main__":
    parser = argparse.ArgumentParser(
        description="Download and verify the pinned Nawah-50M Q8_0 model (<100 MB)."
    )
    parser.add_argument("--force", action="store_true", help="Download the pinned file again.")
    args = parser.parse_args()
    result = prepare_model(force=args.force)
    print("PASS: Nawah Q8_0 is present and hash-verified.")
    print("File:", result["filename"])
    print("Size:", result["verified_size_bytes"], "bytes")
    print("SHA-256:", result["verified_sha256"])
    print("Model limit:", MAX_MODEL_SIZE_BYTES, "bytes")
    print("Pinned revision:", result["revision"])
