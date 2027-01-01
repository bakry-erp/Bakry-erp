from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import patch

import pytest

from tools import package_ai_runtime


def test_runtime_packager_reads_standard_objdump_dll_name_lines():
    fake = SimpleNamespace(
        returncode=0,
        stdout=(
            "The Import Tables (interpreted .idata section contents)\n"
            "  DLL Name: KERNEL32.dll\n"
            "  DLL Name: USER32.dll\n"
            "  DLL Name: ADVAPI32.dll\n"
        ),
        stderr="",
    )
    with patch("tools.package_ai_runtime.subprocess.run", return_value=fake):
        imports = package_ai_runtime.inspect_imports("llama-cli.exe", "objdump")
    assert imports == ["advapi32.dll", "kernel32.dll", "user32.dll"]


def test_runtime_packager_rejects_dynamic_gcc_runtime_dependencies():
    fake = SimpleNamespace(
        returncode=0,
        stdout=(
            "DLL Name: KERNEL32.dll\n"
            "DLL Name: libstdc++-6.dll\n"
            "DLL Name: libwinpthread-1.dll\n"
        ),
        stderr="",
    )
    with patch("tools.package_ai_runtime.subprocess.run", return_value=fake):
        with pytest.raises(RuntimeError, match="non-system runtime DLL"):
            package_ai_runtime.inspect_imports("llama-cli.exe", "objdump")


def test_runtime_packager_rejects_missing_or_unreadable_pe_import_tables():
    fake = SimpleNamespace(returncode=0, stdout="PE header\n", stderr="")
    with patch("tools.package_ai_runtime.subprocess.run", return_value=fake):
        with pytest.raises(RuntimeError, match="No PE import table"):
            package_ai_runtime.inspect_imports("llama-cli.exe", "objdump")
