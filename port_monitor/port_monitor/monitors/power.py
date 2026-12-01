import ctypes
import glob
import os
import platform
from typing import Optional
from ..utils import run_command
from .base import BaseMonitor

class SYSTEM_POWER_STATUS(ctypes.Structure):
    _fields_ = [
        ("ACLineStatus", ctypes.c_byte),
        ("BatteryFlag", ctypes.c_byte),
        ("BatteryLifePercent", ctypes.c_byte),
        ("SystemStatusFlag", ctypes.c_byte),
        ("BatteryLifeTime", ctypes.c_ulong),
        ("BatteryFullLifeTime", ctypes.c_ulong),
    ]

def get_power_state() -> Optional[bool]:
    system = platform.system()
    if system == "Windows":
        try:
            status = SYSTEM_POWER_STATUS()
            ok = ctypes.windll.kernel32.GetSystemPowerStatus(ctypes.byref(status))
            if not ok:
                return None
            if status.ACLineStatus == 1:
                return True
            if status.ACLineStatus == 0:
                return False
            return None
        except Exception:
            return None

    if system == "Linux":
        candidates = []
        for path in glob.glob("/sys/class/power_supply/*"):
            try:
                supply_type = open(os.path.join(path, "type"), encoding="utf-8").read().strip().lower()
            except OSError:
                continue
            if supply_type in {"mains", "usb", "usb_c", "usb_pd", "usb_pd_drp"}:
                try:
                    online = open(os.path.join(path, "online"), encoding="utf-8").read().strip()
                    candidates.append(online == "1")
                except OSError:
                    continue
        if candidates:
            return any(candidates)
        return None

    if system == "Darwin":
        output = run_command(["/usr/bin/pmset", "-g", "batt"])
        if not output:
            return None
        if "AC Power" in output:
            return True
        if "Battery Power" in output:
            return False
        return None

    return None

def get_power_details() -> dict:
    """
    Returns power connection state and whether the power cable is USB Type-C / data-capable.
    Standard barrel/non-data AC chargers return dataCapable=False (allowed).
    USB-C / USB-PD power cables return dataCapable=True (blocked/alerted because data transfer is possible).
    """
    system = platform.system()
    if system == "Windows":
        connected = get_power_state()
        if not connected:
            return {"connected": False, "powerType": "BATTERY", "dataCapable": False, "label": "Battery"}
        # Check for active USB Type-C / UCSI / USB-PD power delivery controllers
        usbc_active = False
        try:
            out = run_command([
                "powershell",
                "-NoProfile",
                "-Command",
                "Get-PnpDevice -Status OK -ErrorAction SilentlyContinue | Where-Object { $_.FriendlyName -match 'UCSI|USB Type-C|USB-C|Power Delivery|Billboard' } | Select-Object -First 1 -ExpandProperty FriendlyName",
            ])
            if out and out.strip():
                usbc_active = True
        except Exception:
            usbc_active = False
        if usbc_active:
            return {
                "connected": True,
                "powerType": "USB_C_PD",
                "dataCapable": True,
                "label": "USB Type-C Power Cable (Data-Capable)",
            }
        return {
            "connected": True,
            "powerType": "AC_BARREL",
            "dataCapable": False,
            "label": "AC Barrel Charger (Non-Data)",
        }

    if system == "Linux":
        mains_online = False
        usbc_online = False
        for path in glob.glob("/sys/class/power_supply/*"):
            try:
                supply_type = open(os.path.join(path, "type"), encoding="utf-8").read().strip().lower()
                online = open(os.path.join(path, "online"), encoding="utf-8").read().strip() == "1"
            except OSError:
                continue
            if online and supply_type in {"usb", "usb_c", "usb_pd", "usb_pd_drp"}:
                usbc_online = True
            elif online and supply_type == "mains":
                mains_online = True
        if usbc_online:
            return {
                "connected": True,
                "powerType": "USB_C_PD",
                "dataCapable": True,
                "label": "USB Type-C Power Cable (Data-Capable)",
            }
        if mains_online:
            return {
                "connected": True,
                "powerType": "AC_BARREL",
                "dataCapable": False,
                "label": "AC Barrel Charger (Non-Data)",
            }
        return {"connected": False, "powerType": "BATTERY", "dataCapable": False, "label": "Battery"}

    connected = get_power_state()
    return {
        "connected": connected,
        "powerType": "AC_BARREL" if connected else "BATTERY",
        "dataCapable": False,
        "label": "AC Power Connected" if connected else "Battery",
    }


class PowerMonitor(BaseMonitor):
    def __init__(self) -> None:
        self._last_state: Optional[bool] = None

    def start(self) -> bool:
        self._last_state = get_power_state()
        return True

    def stop(self) -> None:
        pass

    def get_state(self) -> Optional[bool]:
        return get_power_state()
