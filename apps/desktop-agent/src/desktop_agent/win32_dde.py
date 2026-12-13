"""Native Windows DDEML client via user32.dll ctypes (non-elevated, compatible with XQLite & XQ)."""

from __future__ import annotations

import ctypes
import sys
from ctypes import wintypes
from typing import Any

APPCMD_CLIENTONLY = 0x00000010
CP_WINUNICODE = 1200
CF_TEXT = 1
CF_UNICODETEXT = 13
XTYP_REQUEST = 0x20B0
DMLERR_NO_ERROR = 0


class Win32DDEClient:
    """Minimal native Windows DDEML client using user32.dll (zero Excel dependency)."""

    user32: Any
    id_inst: Any
    _msg: Any
    hconv: ctypes.c_void_p | None
    service_name: str | None
    _str_handles: dict[str, ctypes.c_void_p]

    def __init__(self) -> None:
        if sys.platform != "win32":
            raise RuntimeError("Windows DDE is only supported on Windows.")
        win_dll = getattr(ctypes, "WinDLL", None)
        if win_dll is None:
            raise RuntimeError("ctypes.WinDLL is unavailable on this platform.")
        self.user32 = win_dll("user32", use_last_error=True)
        self._setup_signatures()
        self.id_inst = wintypes.DWORD(0)
        cb_factory = ctypes.WINFUNCTYPE
        self._cb_type = cb_factory(
            ctypes.c_void_p,
            wintypes.UINT,
            wintypes.UINT,
            ctypes.c_void_p,
            ctypes.c_void_p,
            ctypes.c_void_p,
            ctypes.c_void_p,
            ctypes.c_void_p,
            ctypes.c_void_p,
        )
        self._cb = self._cb_type(self._dde_callback)
        res = self.user32.DdeInitializeW(
            ctypes.byref(self.id_inst),
            self._cb,
            APPCMD_CLIENTONLY,
            0,
        )
        if res != DMLERR_NO_ERROR:
            raise RuntimeError(f"DdeInitializeW failed with code {res}")

        self.hconv: ctypes.c_void_p | None = None
        self.service_name: str | None = None
        self._str_handles: dict[str, ctypes.c_void_p] = {}
        self._msg = wintypes.MSG()

    @staticmethod
    def _dde_callback(*_args: Any) -> int:
        return 0

    def _setup_signatures(self) -> None:
        u = self.user32
        u.DdeInitializeW.argtypes = [
            ctypes.POINTER(wintypes.DWORD),
            ctypes.c_void_p,
            wintypes.DWORD,
            wintypes.DWORD,
        ]
        u.DdeInitializeW.restype = wintypes.UINT
        u.DdeUninitialize.argtypes = [wintypes.DWORD]
        u.DdeUninitialize.restype = wintypes.BOOL
        u.DdeCreateStringHandleW.argtypes = [wintypes.DWORD, wintypes.LPCWSTR, ctypes.c_int]
        u.DdeCreateStringHandleW.restype = ctypes.c_void_p
        u.DdeFreeStringHandle.argtypes = [wintypes.DWORD, ctypes.c_void_p]
        u.DdeFreeStringHandle.restype = wintypes.BOOL
        u.DdeConnect.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p]
        u.DdeConnect.argtypes[0] = wintypes.DWORD
        u.DdeConnect.restype = ctypes.c_void_p
        u.DdeDisconnect.argtypes = [ctypes.c_void_p]
        u.DdeDisconnect.restype = wintypes.BOOL
        u.DdeClientTransaction.argtypes = [
            ctypes.c_void_p,
            wintypes.DWORD,
            ctypes.c_void_p,
            ctypes.c_void_p,
            wintypes.UINT,
            wintypes.UINT,
            wintypes.DWORD,
            ctypes.POINTER(wintypes.DWORD),
        ]
        u.DdeClientTransaction.restype = ctypes.c_void_p
        u.DdeGetData.argtypes = [ctypes.c_void_p, ctypes.c_void_p, wintypes.DWORD, wintypes.DWORD]
        u.DdeGetData.restype = wintypes.DWORD
        u.DdeFreeDataHandle.argtypes = [ctypes.c_void_p]
        u.DdeFreeDataHandle.restype = wintypes.BOOL
        u.PeekMessageW.argtypes = [
            ctypes.POINTER(wintypes.MSG),
            wintypes.HWND,
            wintypes.UINT,
            wintypes.UINT,
            wintypes.UINT,
        ]
        u.PeekMessageW.restype = wintypes.BOOL
        u.TranslateMessage.argtypes = [ctypes.POINTER(wintypes.MSG)]
        u.TranslateMessage.restype = wintypes.BOOL
        u.DispatchMessageW.argtypes = [ctypes.POINTER(wintypes.MSG)]
        u.DispatchMessageW.restype = ctypes.c_ssize_t

    def pump_messages(self, max_msgs: int = 64) -> None:
        pm_remove = 0x0001
        for _ in range(max_msgs):
            if not self.user32.PeekMessageW(ctypes.byref(self._msg), None, 0, 0, pm_remove):
                break
            self.user32.TranslateMessage(ctypes.byref(self._msg))
            self.user32.DispatchMessageW(ctypes.byref(self._msg))

    def _get_str_handle(self, text: str) -> ctypes.c_void_p | None:
        h = self._str_handles.get(text)
        if h:
            return h
        h = self.user32.DdeCreateStringHandleW(self.id_inst, text, CP_WINUNICODE)
        if h:
            if len(self._str_handles) > 2048:
                for old_h in self._str_handles.values():
                    self.user32.DdeFreeStringHandle(self.id_inst, old_h)
                self._str_handles.clear()
            self._str_handles[text] = h
        return h

    def connect(self, services: list[str], topic: str = "Quote") -> bool:
        self.disconnect()
        h_topic = self.user32.DdeCreateStringHandleW(self.id_inst, topic, CP_WINUNICODE)
        try:
            for svc in services:
                h_svc = self.user32.DdeCreateStringHandleW(self.id_inst, svc, CP_WINUNICODE)
                try:
                    hconv = self.user32.DdeConnect(self.id_inst, h_svc, h_topic, None)
                    if hconv:
                        self.hconv = hconv
                        self.service_name = svc
                        return True
                finally:
                    self.user32.DdeFreeStringHandle(self.id_inst, h_svc)
        finally:
            self.user32.DdeFreeStringHandle(self.id_inst, h_topic)
        return False

    def request_item(self, item: str, timeout_ms: int = 180) -> str | None:
        if not self.hconv:
            return None
        h_item = self._get_str_handle(item)
        if not h_item:
            return None
        for fmt in (CF_UNICODETEXT, CF_TEXT):
            result_code = wintypes.DWORD(0)
            h_data = self.user32.DdeClientTransaction(
                None, 0, self.hconv, h_item, fmt, XTYP_REQUEST, timeout_ms, ctypes.byref(result_code)
            )
            if not h_data:
                continue
            try:
                size = self.user32.DdeGetData(h_data, None, 0, 0)
                if size <= 0 or size > 65536:
                    continue
                buf = ctypes.create_string_buffer(size)
                self.user32.DdeGetData(h_data, buf, size, 0)
                raw_bytes = buf.raw
                if fmt == CF_UNICODETEXT:
                    text = raw_bytes.decode("utf-16-le", errors="ignore").rstrip("\x00").strip()
                else:
                    text = raw_bytes.split(b"\x00", 1)[0].decode("cp950", errors="replace").strip()
                if text:
                    return text
            finally:
                self.user32.DdeFreeDataHandle(h_data)
        return None

    def disconnect(self) -> None:
        if self.hconv:
            self.user32.DdeDisconnect(self.hconv)
            self.hconv = None
            self.service_name = None

    def close(self) -> None:
        self.disconnect()
        if self.id_inst.value:
            for h in self._str_handles.values():
                self.user32.DdeFreeStringHandle(self.id_inst, h)
            self._str_handles.clear()
            self.user32.DdeUninitialize(self.id_inst)
            self.id_inst = wintypes.DWORD(0)
