import pytest

from cleanmytv.adapters.sony import BraviaError, SonyBravia, choose_value, is_bravia
from cleanmytv.presets import PRESETS

SETTINGS = [[
    {"target": "pictureMode", "currentValue": "vivid", "isAvailable": True,
     "candidate": [{"value": "vivid"}, {"value": "standard"}, {"value": "cinema"}, {"value": "custom"}]},
    {"target": "colorTemperature", "currentValue": "cool", "isAvailable": True,
     "candidate": [{"value": "cool"}, {"value": "neutral"}, {"value": "warm1"}, {"value": "expert1"}]},
    {"target": "sharpness", "currentValue": "50", "isAvailable": True,
     "candidate": [{"min": 0, "max": 100, "step": 1}]},
    {"target": "lightSensor", "currentValue": "on", "isAvailable": False, "candidate": [{"value": "on"}, {"value": "off"}]},
]]


class FakeTV:
    def __init__(self, error=None):
        self.calls, self.error = [], error

    def __call__(self, url, body, headers, timeout):
        self.calls.append((url, body, headers))
        if self.error:
            return {"error": self.error, "id": body["id"]}
        if body["method"] == "getPictureQualitySettings":
            return {"result": SETTINGS, "id": body["id"]}
        return {"result": [], "id": body["id"]}


def test_choose_value():
    assert choose_value(["cinemaPro", "cinema"], [{"value": "cinema"}]) == "cinema"
    assert choose_value(["x"], [{"value": "cinema"}]) is None
    assert choose_value(["min"], [{"min": 0, "max": 100}]) == "0"
    assert choose_value([150, 50], [{"min": 0, "max": 100}]) == "50"


def test_apply_cinema_sends_only_needed_changes_picture_mode_first():
    fake = FakeTV()
    notes = SonyBravia("192.168.1.30", "0000", post=fake).apply(PRESETS["cinema"]["sony"])
    sets = [c[1]["params"][0]["settings"][0] for c in fake.calls if c[1]["method"] == "setPictureQualitySettings"]
    assert sets == [{"target": "pictureMode", "value": "cinema"}, {"target": "colorTemperature", "value": "expert1"}]
    assert all(c[2] == {"X-Auth-PSK": "0000"} for c in fake.calls)
    assert any("sharpness: เป็น 50" in n for n in notes)
    assert any("lightSensor" in n and "ข้าม" in n for n in notes)


def test_dry_run_sends_nothing():
    fake = FakeTV()
    SonyBravia("ip", "0000", post=fake).apply(PRESETS["cinema"]["sony"], dry_run=True)
    assert [c[1]["method"] for c in fake.calls] == ["getPictureQualitySettings"]


def test_bad_psk_and_missing_psk():
    with pytest.raises(BraviaError, match="Pre-Shared Key"):
        SonyBravia("ip", "bad", post=FakeTV(error=[403, "Forbidden"])).picture_settings()
    with pytest.raises(BraviaError):
        SonyBravia("ip", "")


def test_is_bravia():
    assert is_bravia("ip", post=lambda *a: {"result": [{"productName": "BRAVIA"}]})
    def boom(*a):
        raise OSError("refused")
    assert not is_bravia("ip", post=boom)
