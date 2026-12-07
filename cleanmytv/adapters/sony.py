"""Sony Bravia via its local REST API (IP control with a Pre-Shared Key).

Enable on the TV: Settings → Network & Internet → Home network → IP control →
Authentication → "Normal and Pre-Shared Key", then set a Pre-Shared Key.
"""

from __future__ import annotations

import json
import urllib.request
from typing import Callable, Dict, List, Optional, Tuple


class BraviaError(RuntimeError):
    pass


def _post(url: str, body: dict, headers: Dict[str, str], timeout: float) -> dict:
    req = urllib.request.Request(
        url,
        data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json", **headers},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:  # noqa: S310 (LAN TV)
        return json.loads(resp.read().decode("utf-8"))


def is_bravia(ip: str, timeout: float = 2.0, post: Callable = _post) -> bool:
    """getInterfaceInformation needs no key and answers only on Bravia sets."""
    try:
        res = post(
            f"http://{ip}/sony/system",
            {"method": "getInterfaceInformation", "id": 33, "params": [], "version": "1.0"},
            {},
            timeout,
        )
    except Exception:
        return False
    return "result" in res


def choose_value(prefs: List, candidates: List[dict]) -> Optional[str]:
    """Pick the first preferred value the TV offers. Returns the value as a string."""
    enum = [str(c["value"]) for c in candidates if "value" in c]
    ranges = [c for c in candidates if "min" in c and "max" in c]
    for pref in prefs:
        if enum:
            if str(pref) in enum:
                return str(pref)
            continue
        if ranges:
            lo, hi = ranges[0]["min"], ranges[0]["max"]
            if pref == "min":
                return str(lo)
            if pref == "max":
                return str(hi)
            if isinstance(pref, (int, float)) and lo <= pref <= hi:
                return str(pref)
    return None


class SonyBravia:
    def __init__(self, ip: str, psk: str, timeout: float = 5.0, post: Callable = _post):
        if not psk:
            raise BraviaError("Sony ต้องใช้ Pre-Shared Key (--psk) ที่ตั้งไว้ในทีวี")
        self.ip, self.psk, self.timeout, self._post = ip, psk, timeout, post
        self._id = 0

    def call(self, service: str, method: str, params: list, version: str = "1.0"):
        self._id += 1
        res = self._post(
            f"http://{self.ip}/sony/{service}",
            {"method": method, "id": self._id, "params": params, "version": version},
            {"X-Auth-PSK": self.psk},
            self.timeout,
        )
        if "error" in res:
            code, msg = (res["error"] + [None, None])[:2]
            if code in (401, 403):
                raise BraviaError(f"Pre-Shared Key ไม่ถูกต้อง ({code} {msg})")
            raise BraviaError(f"{method}: {code} {msg}")
        return res.get("result", [])

    def picture_settings(self) -> Dict[str, dict]:
        result = self.call("video", "getPictureQualitySettings", [{"target": ""}])
        items = result[0] if result else []
        return {it["target"]: it for it in items if "target" in it}

    def plan(self, preset: Dict[str, list]) -> Tuple[List[dict], List[str]]:
        """Work out which settings to send. Returns (settings, notes)."""
        current = self.picture_settings()
        changes, notes = [], []
        for target, prefs in preset.items():
            info = current.get(target)
            if info is None:
                notes.append(f"{target}: ทีวีรุ่นนี้ไม่มีค่านี้ — ข้าม")
                continue
            if info.get("isAvailable") is False:
                notes.append(f"{target}: ปรับไม่ได้ในโหมด/อินพุตปัจจุบัน — ข้าม")
                continue
            value = choose_value(prefs, info.get("candidate", []))
            if value is None:
                notes.append(f"{target}: ไม่มีค่าที่ต้องการ {prefs} — ข้าม")
            elif str(info.get("currentValue")) == value:
                notes.append(f"{target}: เป็น {value} อยู่แล้ว")
            else:
                changes.append({"target": target, "value": value})
                notes.append(f"{target}: {info.get('currentValue')} → {value}")
        return changes, notes

    def apply(self, preset: Dict[str, list], dry_run: bool = False) -> List[str]:
        changes, notes = self.plan(preset)
        if changes and not dry_run:
            # pictureMode first: other values are stored per picture mode.
            changes.sort(key=lambda c: c["target"] != "pictureMode")
            for change in changes:
                self.call("video", "setPictureQualitySettings", [{"settings": [change]}])
        return notes
