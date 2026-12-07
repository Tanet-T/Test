from cleanmytv.cli import main
from cleanmytv.presets import GUIDES, PRESETS, guide_text


def test_every_brand_has_a_guide_and_presets_cover_adapters():
    for brand in ("samsung", "lg", "sony", "roku", "androidtv", "unknown"):
        assert GUIDES[brand]
        assert "1." in guide_text(brand)
    for p in PRESETS.values():
        assert p["sony"]["pictureMode"] and p["lg"]["pictureMode"]


def test_apply_unsupported_brand_prints_guide(capsys):
    assert main(["apply", "192.168.1.50", "--brand", "samsung"]) == 2
    assert "Filmmaker" in capsys.readouterr().out


def test_presets_command(capsys):
    assert main(["presets"]) == 0
    assert "cinema" in capsys.readouterr().out
