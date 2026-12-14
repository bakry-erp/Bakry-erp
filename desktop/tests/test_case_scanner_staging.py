from __future__ import annotations

import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import native_bridge
DesktopNativeBridge = native_bridge.DesktopNativeBridge


JPEG_FIXTURE = (
    b"\xff\xd8\xff\xc0\x00\x11\x08"
    b"\x00\x10\x00\x10\x03\x01\x11\x00"
    b"\x02\x11\x00\x03\x11\x00"
    b"\xff\xd9"
)


def _stage_jpeg(bridge: DesktopNativeBridge, tmp_path: Path) -> str:
    source = tmp_path / "sample.jpg"
    source.write_bytes(JPEG_FIXTURE)
    return bridge._stage_case_image_path(str(source))["pendingId"]


def _select_existing_destination(bridge: DesktopNativeBridge, destination: Path) -> None:
    destination.mkdir(parents=True, exist_ok=True)
    bridge.preferences_path.write_text(
        json.dumps({
            "caseImageDirectory": str(destination),
            "caseImageDirectories": [str(destination)],
            "unrelatedPreference": "keep-me",
        }, ensure_ascii=False),
        encoding="utf-8",
    )


def test_case_scan_staging_is_separate_from_selected_image_folder_and_preserves_preference(tmp_path: Path):
    data_dir = tmp_path / "user-data"
    destination = tmp_path / "user-picked-case-images"
    bridge = DesktopNativeBridge(data_dir)
    _select_existing_destination(bridge, destination)

    pending_id = _stage_jpeg(bridge, tmp_path)
    pending_path = bridge._pending_path(pending_id)
    preferences_before = bridge.preferences_path.read_text(encoding="utf-8")

    assert pending_path.exists()
    assert pending_path.parent == (data_dir / ".pending-case-images").resolve()
    assert pending_path.parent != destination.resolve()
    assert not list(destination.iterdir())
    assert bridge.read_pending_case_image(pending_id)["mimeType"] == "image/jpeg"
    assert bridge.preferences_path.read_text(encoding="utf-8") == preferences_before


def test_image_format_commits_each_page_into_existing_selected_folder(tmp_path: Path):
    bridge = DesktopNativeBridge(tmp_path / "user-data")
    destination = tmp_path / "chosen-images"
    _select_existing_destination(bridge, destination)
    pending_ids = [_stage_jpeg(bridge, tmp_path), _stage_jpeg(bridge, tmp_path)]

    result = bridge.finalize_pending_case_images(pending_ids, "اسم العميل", "قضية-10", "image")

    assert result["stored"] is True
    assert result["format"] == "image"
    assert len(result["files"]) == 2
    assert Path(result["folderPath"]).resolve() == destination.resolve()
    for filename in result["files"]:
        assert (destination / filename).read_bytes() == JPEG_FIXTURE
    assert all(not list(bridge.pending_case_image_dir.glob(pid + ".*")) for pid in pending_ids)
    prefs = json.loads(bridge.preferences_path.read_text(encoding="utf-8"))
    assert prefs["caseImageDirectory"] == str(destination)
    assert prefs["unrelatedPreference"] == "keep-me"


def test_pdf_format_builds_one_multi_page_pdf_in_existing_selected_folder(tmp_path: Path):
    bridge = DesktopNativeBridge(tmp_path / "user-data")
    destination = tmp_path / "chosen-pdf-folder"
    _select_existing_destination(bridge, destination)
    pending_ids = [_stage_jpeg(bridge, tmp_path), _stage_jpeg(bridge, tmp_path)]

    result = bridge.finalize_pending_case_images(pending_ids, "اسم العميل", "قضية-11", "pdf")

    assert result["stored"] is True
    assert result["format"] == "pdf"
    assert len(result["files"]) == 1
    pdf_path = destination / result["files"][0]
    pdf = pdf_path.read_bytes()
    assert pdf.startswith(b"%PDF-1.4")
    assert b"/Count 2" in pdf
    assert pdf.endswith(b"%%EOF")
    assert result["bytes"] == len(pdf)
    assert all(not list(bridge.pending_case_image_dir.glob(pid + ".*")) for pid in pending_ids)
    prefs = json.loads(bridge.preferences_path.read_text(encoding="utf-8"))
    assert prefs["caseImageDirectory"] == str(destination)


def test_invalid_scanner_image_is_rejected_without_touching_selected_folder(tmp_path: Path):
    bridge = DesktopNativeBridge(tmp_path / "user-data")
    destination = tmp_path / "chosen-images"
    _select_existing_destination(bridge, destination)
    bad = tmp_path / "not-an-image.jpg"
    bad.write_bytes(b"not a jpeg")

    import pytest
    with pytest.raises(ValueError):
        bridge._stage_case_image_path(str(bad))
    assert not list(destination.iterdir())
    assert json.loads(bridge.preferences_path.read_text(encoding="utf-8"))["caseImageDirectory"] == str(destination)
