"""Find TVs on the local network using SSDP plus a few well-known ports."""

from __future__ import annotations

import socket
import time
import urllib.request
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from typing import Callable, Dict, Iterable, List, Optional
from urllib.parse import urlparse

SSDP_ADDR = ("239.255.255.250", 1900)

BRANDS = ("sony", "lg", "samsung", "roku", "androidtv", "unknown")

# Order matters: Sony Bravia sets also say "Android", and Sony's own API is the better route.
_BRAND_KEYWORDS = [
    ("sony", ("sony", "bravia")),
    ("lg", ("lg electronics", "webos", "lge-")),
    ("samsung", ("samsung", "tizen")),
    ("roku", ("roku",)),
    ("androidtv", ("android", "google tv", "philips", "tcl", "xiaomi", "hisense")),
]

# Port that answers -> brand, checked when SSDP says nothing useful.
PORT_HINTS = [
    (3001, "lg"),
    (3000, "lg"),
    (8002, "samsung"),
    (8001, "samsung"),
    (8060, "roku"),
    (5555, "androidtv"),
]

_TV_DEVICE_HINTS = ("mediarenderer", "dial-multiscreen", "tvdevice", "roku:ecp", "lge-com")


@dataclass
class TV:
    ip: str
    brand: str = "unknown"
    name: str = ""
    model: str = ""
    evidence: List[str] = field(default_factory=list)

    def label(self) -> str:
        parts = [p for p in (self.name, self.model) if p]
        return " / ".join(parts) or "(ไม่ทราบชื่อ)"


def build_msearch(st: str = "ssdp:all", mx: int = 2) -> bytes:
    return (
        "M-SEARCH * HTTP/1.1\r\n"
        f"HOST: {SSDP_ADDR[0]}:{SSDP_ADDR[1]}\r\n"
        'MAN: "ssdp:discover"\r\n'
        f"MX: {mx}\r\n"
        f"ST: {st}\r\n\r\n"
    ).encode("ascii")


def parse_ssdp_response(data: bytes) -> Dict[str, str]:
    """Parse an SSDP reply into a dict with lower-cased header names."""
    headers: Dict[str, str] = {}
    lines = data.decode("utf-8", errors="replace").split("\r\n")
    for line in lines[1:]:
        if ":" in line:
            key, value = line.split(":", 1)
            headers[key.strip().lower()] = value.strip()
    return headers


def classify(*texts: str) -> str:
    blob = " ".join(t for t in texts if t).lower()
    for brand, keywords in _BRAND_KEYWORDS:
        if any(k in blob for k in keywords):
            return brand
    return "unknown"


def looks_like_tv(headers: Dict[str, str]) -> bool:
    blob = " ".join(headers.get(k, "") for k in ("st", "nt", "usn", "server")).lower()
    return any(h in blob for h in _TV_DEVICE_HINTS)


def parse_description(xml_text: str) -> Dict[str, str]:
    """Pull friendlyName / manufacturer / modelName out of a UPnP device description."""
    out: Dict[str, str] = {}
    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError:
        return out
    for el in root.iter():
        tag = el.tag.rsplit("}", 1)[-1]
        if tag in ("friendlyName", "manufacturer", "modelName") and tag not in out and el.text:
            out[tag] = el.text.strip()
    return out


def fetch_description(location: str, timeout: float = 2.0) -> Dict[str, str]:
    try:
        with urllib.request.urlopen(location, timeout=timeout) as resp:  # noqa: S310 (LAN URL from SSDP)
            return parse_description(resp.read(200_000).decode("utf-8", errors="replace"))
    except Exception:
        return {}


def ssdp_search(timeout: float = 3.0, targets: Iterable[str] = ("ssdp:all",)) -> List[tuple]:
    """Send M-SEARCH and collect (ip, headers) replies until timeout."""
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
    sock.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 2)
    sock.settimeout(0.5)
    replies = []
    try:
        for st in targets:
            sock.sendto(build_msearch(st), SSDP_ADDR)
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            try:
                data, (ip, _port) = sock.recvfrom(65507)
            except socket.timeout:
                continue
            replies.append((ip, parse_ssdp_response(data)))
    finally:
        sock.close()
    return replies


def port_open(ip: str, port: int, timeout: float = 0.6) -> bool:
    try:
        with socket.create_connection((ip, port), timeout=timeout):
            return True
    except OSError:
        return False


def probe_brand(ip: str, is_open: Callable[[str, int], bool] = port_open) -> Optional[str]:
    for port, brand in PORT_HINTS:
        if is_open(ip, port):
            return brand
    return None


def merge_replies(
    replies: Iterable[tuple],
    describe: Callable[[str], Dict[str, str]] = fetch_description,
) -> List[TV]:
    """Group SSDP replies by IP and turn the ones that look like TVs into TV records."""
    by_ip: Dict[str, List[Dict[str, str]]] = {}
    for ip, headers in replies:
        by_ip.setdefault(ip, []).append(headers)

    tvs: List[TV] = []
    for ip, all_headers in by_ip.items():
        servers = [h.get("server", "") for h in all_headers]
        usns = [h.get("usn", "") + " " + h.get("st", "") for h in all_headers]
        tv = TV(ip=ip, brand=classify(*servers, *usns))
        is_tv = any(looks_like_tv(h) for h in all_headers) or tv.brand != "unknown"

        for loc in sorted({h["location"] for h in all_headers if h.get("location")}):
            if urlparse(loc).hostname != ip:
                continue  # never follow a LOCATION that points somewhere else
            desc = describe(loc)
            if desc:
                tv.name = tv.name or desc.get("friendlyName", "")
                tv.model = tv.model or desc.get("modelName", "")
                brand = classify(desc.get("manufacturer", ""), desc.get("modelName", ""))
                if brand != "unknown":
                    tv.brand = brand
                    is_tv = True
                break

        if is_tv:
            tv.evidence.append("ssdp")
            tvs.append(tv)
    return tvs


def discover(timeout: float = 3.0, probe_unknown: bool = True) -> List[TV]:
    tvs = merge_replies(ssdp_search(timeout))
    if probe_unknown:
        for tv in tvs:
            if tv.brand == "unknown":
                guess = probe_brand(tv.ip)
                if guess:
                    tv.brand = guess
                    tv.evidence.append("port")
    return sorted(tvs, key=lambda t: tuple(int(p) for p in t.ip.split(".")))


def identify(ip: str) -> TV:
    """Identify a TV at a known IP (when SSDP is blocked on the network)."""
    tv = TV(ip=ip)
    guess = probe_brand(ip)
    if guess:
        tv.brand = guess
        tv.evidence.append("port")
    else:
        from .adapters.sony import is_bravia

        if port_open(ip, 80) and is_bravia(ip):
            tv.brand = "sony"
            tv.evidence.append("sony-api")
    return tv
