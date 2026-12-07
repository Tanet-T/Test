"""LG webOS via bscpylgtv (pip install 'cleanmytv[lg]').

The first connection shows a pairing prompt on the TV: accept it with the remote.
The key is stored in a local file so later runs connect without the prompt.
"""

from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Dict, List

DEFAULT_KEY_FILE = Path.home() / ".cleanmytv" / "lg_keys.sqlite"


class LGError(RuntimeError):
    pass


async def _apply(ip: str, preset: Dict[str, list], dry_run: bool, key_file: Path) -> List[str]:
    try:
        from bscpylgtv import WebOsClient
    except ImportError as exc:
        raise LGError("ต้องติดตั้งก่อน: pip install 'cleanmytv[lg]'") from exc

    key_file.parent.mkdir(parents=True, exist_ok=True)
    client = await WebOsClient.create(ip, key_file_path=str(key_file), ping_interval=None, states=[])
    notes: List[str] = []
    try:
        await client.connect()
        current = await client.get_picture_settings(keys=list(preset))
        for key, prefs in preset.items():
            now = current.get(key) if isinstance(current, dict) else None
            if now in [str(p) for p in prefs[:1]]:
                notes.append(f"{key}: เป็น {now} อยู่แล้ว")
                continue
            if dry_run:
                notes.append(f"{key}: {now} → จะลอง {prefs} ตามลำดับ")
                continue
            for value in prefs:
                try:
                    await client.set_settings("picture", {key: value})
                    notes.append(f"{key}: {now} → {value}")
                    break
                except Exception:
                    continue
            else:
                notes.append(f"{key}: ทีวีไม่รับค่าใดใน {prefs} — ข้าม")
    finally:
        await client.disconnect()
    return notes


def apply(ip: str, preset: Dict[str, list], dry_run: bool = False, key_file: Path = DEFAULT_KEY_FILE) -> List[str]:
    return asyncio.run(_apply(ip, preset, dry_run, key_file))
