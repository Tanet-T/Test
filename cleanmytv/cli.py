"""Command line: cleanmytv scan | apply | guide | presets."""

from __future__ import annotations

import argparse
import os
import sys
from typing import List, Optional

from . import __version__
from .adapters import AUTOMATABLE
from .discovery import BRANDS, discover, identify
from .presets import COMMON_TIPS, PRESETS, get_preset, guide_text


def cmd_scan(args) -> int:
    print(f"กำลังค้นหาทีวีในเครือข่าย ({args.timeout:.0f} วินาที)...")
    tvs = discover(timeout=args.timeout)
    if not tvs:
        print("ไม่พบทีวี: เช็กว่าทีวีเปิดอยู่และอยู่ WiFi วงเดียวกัน หรือใช้ 'cleanmytv apply <IP>' ถ้ารู้ IP")
        return 1
    for tv in tvs:
        auto = "ปรับอัตโนมัติได้" if tv.brand in AUTOMATABLE else "ใช้คู่มือรีโมต"
        print(f"  {tv.ip:<15} {tv.brand:<10} {tv.label()}  [{auto}]")
    return 0


def cmd_apply(args) -> int:
    preset = get_preset(args.preset)
    brand = args.brand
    if not brand:
        tv = identify(args.ip)
        brand = tv.brand
        print(f"ตรวจพบ {args.ip} เป็น: {brand}")

    if brand not in AUTOMATABLE:
        print(f"ยี่ห้อ '{brand}' ยังปรับผ่านเครือข่ายไม่ได้ — ทำตามคู่มือนี้ด้วยรีโมตแทน:\n")
        print(guide_text(brand, args.preset))
        return 2

    print(f"{'[ทดลอง ไม่เปลี่ยนจริง] ' if args.dry_run else ''}ใช้ preset '{args.preset}' กับ {brand} @ {args.ip}")
    try:
        if brand == "sony":
            from .adapters.sony import SonyBravia

            psk = args.psk or os.environ.get("CLEANMYTV_SONY_PSK", "")
            notes = SonyBravia(args.ip, psk).apply(preset["sony"], dry_run=args.dry_run)
        else:
            from .adapters import lg

            print("ถ้าทีวีขึ้นหน้าต่างขออนุญาต ให้กด 'Accept/ยอมรับ' ด้วยรีโมต")
            notes = lg.apply(args.ip, preset["lg"], dry_run=args.dry_run)
    except Exception as exc:  # report cleanly; network errors are expected here
        print(f"ปรับไม่สำเร็จ: {str(exc).strip() or type(exc).__name__} (เช็กว่าทีวีเปิดอยู่และ IP ถูกต้อง)", file=sys.stderr)
        print(f"\nทางเลือก: cleanmytv guide {brand} --preset {args.preset}", file=sys.stderr)
        return 1

    for note in notes:
        print(f"  - {note}")
    print("\nสิ่งที่ควรเช็กเองด้วยรีโมต:")
    for tip in COMMON_TIPS:
        print(f"  - {tip}")
    return 0


def cmd_guide(args) -> int:
    print(guide_text(args.brand, args.preset))
    return 0


def cmd_presets(_args) -> int:
    for name, p in PRESETS.items():
        print(f"{name:<12} {p['title']}")
    return 0


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="cleanmytv", description="ค้นหาทีวีใน WiFi เดียวกันแล้วปรับภาพให้สวยแบบตรงต้นฉบับ")
    p.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    sub = p.add_subparsers(dest="command", required=True)

    s = sub.add_parser("scan", help="ค้นหาทีวีในเครือข่าย")
    s.add_argument("--timeout", type=float, default=4.0)
    s.set_defaults(func=cmd_scan)

    a = sub.add_parser("apply", help="ปรับภาพทีวีที่ IP ที่ระบุ")
    a.add_argument("ip")
    a.add_argument("--preset", default="cinema", choices=list(PRESETS))
    a.add_argument("--brand", choices=[b for b in BRANDS if b != "unknown"], help="ข้ามการตรวจยี่ห้อ")
    a.add_argument("--psk", help="Sony Pre-Shared Key (หรือตั้ง CLEANMYTV_SONY_PSK)")
    a.add_argument("--dry-run", action="store_true", help="แสดงสิ่งที่จะเปลี่ยนโดยไม่เปลี่ยนจริง")
    a.set_defaults(func=cmd_apply)

    g = sub.add_parser("guide", help="คู่มือปรับด้วยรีโมตตามยี่ห้อ")
    g.add_argument("brand", choices=list(BRANDS))
    g.add_argument("--preset", default="cinema", choices=list(PRESETS))
    g.set_defaults(func=cmd_guide)

    sub.add_parser("presets", help="รายชื่อ preset").set_defaults(func=cmd_presets)
    return p


def main(argv: Optional[List[str]] = None) -> int:
    args = build_parser().parse_args(argv)
    return args.func(args)
