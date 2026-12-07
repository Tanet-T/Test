"""Picture presets and step-by-step remote-control guides.

Automatic presets list *preferences* rather than fixed values: each setting gives
the values to try in order, and the adapter picks the first one the TV offers.
"min" / "max" mean the lowest / highest value the TV allows.
"""

from __future__ import annotations

from typing import Dict, List

PRESETS: Dict[str, dict] = {
    "cinema": {
        "title": "ภาพตรงต้นฉบับ (ห้องมืด/ดูหนัง)",
        "sony": {
            "pictureMode": ["cinema", "cinemaPro", "cinemaHome", "custom"],
            "colorTemperature": ["expert1", "warm2", "warm"],
            "sharpness": [50],
            "lightSensor": ["off"],
        },
        "lg": {
            "pictureMode": ["filmMaker", "expert2", "expert1", "cinema"],
        },
    },
    "bright-room": {
        "title": "ห้องสว่าง ดูทั่วไปกลางวัน (ยังไม่จัดจ้าแบบ Vivid)",
        "sony": {
            "pictureMode": ["custom", "standard"],
            "colorTemperature": ["expert1", "warm1", "neutral"],
            "sharpness": [50],
            "lightSensor": ["on"],
        },
        "lg": {
            "pictureMode": ["expert1", "normal", "cinema"],
        },
    },
    "game": {
        "title": "เล่นเกม (หน่วงต่ำ)",
        "sony": {
            "pictureMode": ["game", "graphics"],
            "colorTemperature": ["expert1", "warm1", "neutral"],
            "sharpness": [50],
        },
        "lg": {
            "pictureMode": ["game"],
        },
    },
}

# Things every preset wants that most TVs only let you change on the remote.
COMMON_TIPS = [
    "ปิดระบบทำภาพลื่น (Motion Smoothing) ถ้าดูหนัง — ไม่งั้นจะเป็น 'soap opera effect'",
    "ปิด Noise Reduction / MPEG Noise Reduction เมื่อดูจากสตรีมมิ่งคุณภาพดี",
    "ปิดโหมดประหยัดพลังงาน (Energy Saving / Eco) เพราะทำให้ภาพมืดและกระพริบความสว่าง",
    "ปรับ Brightness/Backlight ตามแสงห้อง: ห้องมืดลดลง ห้องสว่างเพิ่มขึ้น",
]

GUIDES: Dict[str, List[str]] = {
    "samsung": [
        "Settings → Picture → Picture Mode → เลือก 'Filmmaker Mode' (หรือ 'Movie')",
        "Settings → Picture → Expert Settings → Picture Clarity Settings → Off",
        "Expert Settings → Sharpness → 0",
        "Expert Settings → Color Tone → Warm2",
        "Expert Settings → Contrast Enhancer → Off",
        "General → Power and Energy Saving → ปิด Brightness Optimization / Energy Saving",
        "โหมดเกม: Settings → Connection → Game Mode Settings → Game Mode → On",
    ],
    "lg": [
        "Settings (ปุ่มเฟือง) → All Settings → Picture → Picture Mode → 'Filmmaker Mode' หรือ 'Cinema'",
        "Picture → Advanced Settings → Clarity → TruMotion → Off",
        "Clarity → Noise Reduction และ MPEG Noise Reduction → Off",
        "Picture → Advanced Settings → Color → Color Temperature → Warm 50",
        "General → Power Saving / Energy Saving → Off",
        "ปิด AI Picture Pro และ AI Brightness ถ้าต้องการภาพตรงต้นฉบับ",
        "โหมดเกม: Picture Mode → Game Optimizer",
    ],
    "sony": [
        "ปุ่ม Quick Settings / Settings → Display & Sound → Picture",
        "Picture Mode → 'Custom' หรือ 'Cinema' (ห้องมืดใช้ Cinema)",
        "Colour Temperature → Expert 1",
        "Sharpness → 50 (ค่ากลางของ Sony คือไม่เติมความคม)",
        "Motion → Motionflow → Off (หรือ True Cinema) และ CineMotion → Auto",
        "Brightness → Light Sensor → Off ถ้าดูห้องมืด",
        "โหมดเกม: Picture Mode → Game",
    ],
    "roku": [
        "เปิดวิดีโอค้างไว้ แล้วกดปุ่ม * (ดอกจัน) บนรีโมต → Picture settings",
        "Picture mode → Movie",
        "Advanced picture settings → Sharpness → 0",
        "Color temperature → Warm",
        "Action smoothing / Motion → Off",
    ],
    "androidtv": [
        "Settings → Device Preferences (หรือ Display & Sound) → Picture",
        "Picture mode → Movie / Cinema / Filmmaker (ชื่อขึ้นกับยี่ห้อ)",
        "Color temperature → Warm",
        "Sharpness ลดลงจนเส้นขอบตัวหนังสือไม่มีขอบขาว",
        "ปิด Motion / MEMC / Smooth motion และ Dynamic contrast",
    ],
}
GUIDES["unknown"] = GUIDES["androidtv"]


def get_preset(name: str) -> dict:
    try:
        return PRESETS[name]
    except KeyError:
        raise KeyError(f"ไม่รู้จัก preset '{name}' (มี: {', '.join(PRESETS)})") from None


def guide_text(brand: str, preset: str = "cinema") -> str:
    steps = GUIDES.get(brand, GUIDES["unknown"])
    lines = [f"คู่มือปรับด้วยรีโมต — {brand} / preset: {preset} ({get_preset(preset)['title']})", ""]
    lines += [f"{i}. {s}" for i, s in enumerate(steps, 1)]
    lines += ["", "ทริกเพิ่มเติม:"] + [f"- {t}" for t in COMMON_TIPS]
    return "\n".join(lines)
