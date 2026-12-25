#!/usr/bin/env python
"""Backward-compatible alias for the now-bundled DigitalAhmed model preparer."""
from __future__ import print_function

from tools.prepare_ai_model import MAX_MODEL_SIZE_BYTES, prepare_model


if __name__ == "__main__":
    result = prepare_model()
    print("PASS: DigitalAhmed Q4_K_M is verified for offline installer bundling.")
    print("File:", result["filename"])
    print("Size:", result["verified_size_bytes"], "bytes")
    print("SHA-256:", result["verified_sha256"])
    print("Maximum model size:", MAX_MODEL_SIZE_BYTES, "bytes")
