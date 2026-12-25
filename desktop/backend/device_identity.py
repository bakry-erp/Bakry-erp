"""Stable, privacy-preserving Windows device binding for offline licenses.

The fingerprint combines Windows MachineGuid and the system-volume serial.
It deliberately returns only a SHA-256 digest; raw machine identifiers never
leave this process. This is a practical copy-resistance signal, not a TPM-grade
or unspoofable hardware identity.
"""
from __future__ import annotations

import ctypes
import hashlib
import os
import re
from ctypes import wintypes


DOMAIN = b"BakryERP.DeviceBinding.v1"


def derive_device_fingerprint(machine_guid: str, volume_serial: int) -> str:
    guid = str(machine_guid or "").strip().lower()
    if not re.fullmatch(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", guid):
        raise ValueError("تعذر قراءة معرّف تثبيت Windows بصورة صحيحة.")
    try:
        serial = int(volume_serial)
    except (TypeError, ValueError):
        raise ValueError("تعذر قراءة الرقم التعريفي لقرص النظام.") from None
    if serial <= 0 or serial > 0xFFFFFFFF:
        raise ValueError("رقم قرص النظام غير صالح.")
    material = DOMAIN + b"|" + guid.encode("ascii") + b"|" + format(serial, "08x").encode("ascii")
    return hashlib.sha256(material).hexdigest()


def _read_machine_guid() -> str:
    if os.name != "nt":
        raise RuntimeError("ربط الترخيص ببصمة الجهاز متاح داخل نسخة Windows فقط.")
    import winreg

    key_path = r"SOFTWARE\\Microsoft\\Cryptography"
    access = winreg.KEY_READ | getattr(winreg, "KEY_WOW64_64KEY", 0)
    try:
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, key_path, 0, access) as key:
            value, _ = winreg.QueryValueEx(key, "MachineGuid")
    except OSError:
        # Windows 7 installations may expose only the process registry view.
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, key_path, 0, winreg.KEY_READ) as key:
            value, _ = winreg.QueryValueEx(key, "MachineGuid")
    return str(value or "")


def _read_system_volume_serial() -> int:
    if os.name != "nt":
        raise RuntimeError("ربط الترخيص ببصمة الجهاز متاح داخل نسخة Windows فقط.")
    root = os.environ.get("SystemDrive", "C:")
    if not root.endswith("\\\\"):
        root += "\\\\"
    serial = wintypes.DWORD()
    get_volume = ctypes.windll.kernel32.GetVolumeInformationW
    get_volume.argtypes = [
        wintypes.LPCWSTR, wintypes.LPWSTR, wintypes.DWORD,
        ctypes.POINTER(wintypes.DWORD), ctypes.POINTER(wintypes.DWORD),
        ctypes.POINTER(wintypes.DWORD), wintypes.LPWSTR, wintypes.DWORD
    ]
    get_volume.restype = wintypes.BOOL
    ok = get_volume(root, None, 0, ctypes.byref(serial), None, None, None, 0)
    if not ok:
        raise OSError("تعذر قراءة الرقم التعريفي لقرص Windows.")
    return int(serial.value)


def get_device_fingerprint() -> str:
    """Return the digest for this Windows installation or fail closed."""
    if os.name != "nt":
        raise RuntimeError("تعذر الحصول على بصمة Windows في هذا النظام.")
    return derive_device_fingerprint(_read_machine_guid(), _read_system_volume_serial())
