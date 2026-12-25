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


def test_pinned_xet_model_metadata_uses_raw_file_sha_not_xet_object_hash():
    payload = {
        "siblings": [{
            "rfilename": prepare_ai_model.FILENAME,
            "size": prepare_ai_model.APPROXIMATE_SIZE_BYTES,
            "lfs": {
                "oid": "sha256:" + prepare_ai_model.EXPECTED_XET_HASH,
                "size": prepare_ai_model.APPROXIMATE_SIZE_BYTES,
            },
        }]
    }
    with patch("tools.prepare_ai_model._request", return_value=_Response(payload)):
        metadata = prepare_ai_model._get_pinned_file_metadata()
    assert metadata["sha256"] == prepare_ai_model.EXPECTED_SHA256
    assert metadata["xet_hash"] == prepare_ai_model.EXPECTED_XET_HASH
    assert metadata["size_metadata_available"] is True


def test_pinned_xet_model_metadata_supports_missing_lfs_oid_but_not_changed_hash():
    payload = {
        "siblings": [{
            "rfilename": prepare_ai_model.FILENAME,
            "size": prepare_ai_model.APPROXIMATE_SIZE_BYTES,
        }]
    }
    with patch("tools.prepare_ai_model._request", return_value=_Response(payload)):
        metadata = prepare_ai_model._get_pinned_file_metadata()
    assert metadata["sha256"] == prepare_ai_model.EXPECTED_SHA256
    assert metadata["size_metadata_available"] is True

    payload["siblings"][0]["lfs"] = {"oid": "sha256:" + ("0" * 64)}
    with patch("tools.prepare_ai_model._request", return_value=_Response(payload)):
        with pytest.raises(RuntimeError, match="metadata changed"):
            prepare_ai_model._get_pinned_file_metadata()


def test_pinned_xet_model_metadata_uses_conservative_size_when_api_omits_size():
    payload = {"siblings": [{"rfilename": prepare_ai_model.FILENAME}]}
    with patch("tools.prepare_ai_model._request", return_value=_Response(payload)):
        metadata = prepare_ai_model._get_pinned_file_metadata()
    assert metadata["size_bytes"] == prepare_ai_model.APPROXIMATE_SIZE_BYTES
    assert metadata["size_metadata_available"] is False
