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
    item = {
        "rfilename": prepare_ai_model.REMOTE_PATH,
        "size": size,
    }
    if lfs_oid:
        item["lfs"] = {"oid": "sha256:" + lfs_oid, "size": size}
    return {"siblings": [item]}


def test_pinned_nawah_q8_model_metadata_is_under_100mb_and_raw_hash_is_pinned():
    payload = _payload(prepare_ai_model.EXPECTED_XET_HASH)
    with patch("tools.prepare_ai_model._request", return_value=_Response(payload)):
        metadata = prepare_ai_model._get_pinned_metadata()
    assert metadata["repo_id"] == "oddadmix/Nawah-50M-RAG-Support-2K"
    assert metadata["revision"] == "7cf707c"
    assert metadata["filename"] == "nawah-rag-grpo-q8_0.gguf"
    assert metadata["sha256"] == prepare_ai_model.EXPECTED_SHA256
    assert metadata["xet_hash"] == prepare_ai_model.EXPECTED_XET_HASH
    assert metadata["size_bytes"] < prepare_ai_model.MAX_MODEL_SIZE_BYTES
    assert metadata["size_metadata_available"] is True


def test_pinned_nawah_metadata_supports_missing_xet_oid_but_rejects_changed_hash():
    payload = _payload()
    with patch("tools.prepare_ai_model._request", return_value=_Response(payload)):
        metadata = prepare_ai_model._get_pinned_metadata()
    assert metadata["sha256"] == prepare_ai_model.EXPECTED_SHA256
    assert metadata["size_metadata_available"] is True

    payload["siblings"][0]["lfs"] = {"oid": "sha256:" + ("0" * 64)}
    with patch("tools.prepare_ai_model._request", return_value=_Response(payload)):
        with pytest.raises(RuntimeError, match="metadata changed"):
            prepare_ai_model._get_pinned_metadata()


def test_nawah_model_metadata_rejects_a_model_above_the_strict_limit():
    payload = _payload(size=100_000_001)
    with patch("tools.prepare_ai_model._request", return_value=_Response(payload)):
        with pytest.raises(RuntimeError, match="Unexpected pinned Nawah"):
            prepare_ai_model._get_pinned_metadata()


def test_nawah_model_metadata_uses_pinned_size_when_api_omits_size():
    payload = {"siblings": [{"rfilename": prepare_ai_model.REMOTE_PATH}]}
    with patch("tools.prepare_ai_model._request", return_value=_Response(payload)):
        metadata = prepare_ai_model._get_pinned_metadata()
    assert metadata["size_bytes"] == prepare_ai_model.APPROXIMATE_SIZE_BYTES
    assert metadata["size_metadata_available"] is False
