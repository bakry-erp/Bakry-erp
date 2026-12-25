from __future__ import annotations

import json
from unittest.mock import patch

import pytest

from tools import prepare_ai_model


class _Response:
    def __init__(self, value):
        self.payload = json.dumps(value).encode("utf-8")
    def __enter__(self):
        return self
    def __exit__(self, *_args):
        return False
    def read(self):
        return self.payload


def _payload(lfs_oid=None, size=prepare_ai_model.APPROXIMATE_SIZE_BYTES):
    item = {"rfilename": prepare_ai_model.FILENAME, "size": size}
    if lfs_oid:
        item["lfs"] = {"oid": "sha256:" + lfs_oid, "size": size}
    return {"siblings": [item]}


def test_pinned_digitalahmed_q4_model_metadata_is_under_400mb_and_raw_hash_is_pinned():
    payload = _payload(prepare_ai_model.EXPECTED_XET_HASH)
    with patch("tools.prepare_ai_model._request", return_value=_Response(payload)):
        metadata = prepare_ai_model._get_pinned_metadata()
    assert metadata["repo_id"] == "mradermacher/DigitalAhmed-V3-qwen2.5-0.5B-GGUF"
    assert metadata["revision"] == "f6e6ce1a69705db8a887e7faa7062b93af3273a4"
    assert metadata["filename"] == "DigitalAhmed-V3-qwen2.5-0.5B.Q4_K_M.gguf"
    assert metadata["sha256"] == prepare_ai_model.EXPECTED_SHA256
    assert metadata["xet_hash"] == prepare_ai_model.EXPECTED_XET_HASH
    assert metadata["size_bytes"] <= prepare_ai_model.MAX_MODEL_SIZE_BYTES
    assert metadata["size_metadata_available"] is True


def test_pinned_digitalahmed_metadata_supports_missing_lfs_oid_but_rejects_changed_hash():
    payload = _payload()
    with patch("tools.prepare_ai_model._request", return_value=_Response(payload)):
        metadata = prepare_ai_model._get_pinned_metadata()
    assert metadata["sha256"] == prepare_ai_model.EXPECTED_SHA256
    assert metadata["size_metadata_available"] is True
    payload["siblings"][0]["lfs"] = {"oid": "sha256:" + ("0" * 64)}
    with patch("tools.prepare_ai_model._request", return_value=_Response(payload)):
        with pytest.raises(RuntimeError, match="metadata changed"):
            prepare_ai_model._get_pinned_metadata()


def test_digitalahmed_model_metadata_rejects_a_model_above_400mb():
    payload = _payload(size=400_000_001)
    with patch("tools.prepare_ai_model._request", return_value=_Response(payload)):
        with pytest.raises(RuntimeError, match="Unexpected pinned model size"):
            prepare_ai_model._get_pinned_metadata()


def test_digitalahmed_model_metadata_uses_pinned_size_when_api_omits_size():
    payload = {"siblings": [{"rfilename": prepare_ai_model.FILENAME}]}
    with patch("tools.prepare_ai_model._request", return_value=_Response(payload)):
        metadata = prepare_ai_model._get_pinned_metadata()
    assert metadata["size_bytes"] == prepare_ai_model.APPROXIMATE_SIZE_BYTES
    assert metadata["size_metadata_available"] is False
