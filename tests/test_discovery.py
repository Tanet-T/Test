from cleanmytv.discovery import (
    build_msearch, classify, merge_replies, parse_description, parse_ssdp_response, probe_brand,
)

LG_REPLY = (
    b"HTTP/1.1 200 OK\r\nCACHE-CONTROL: max-age=1800\r\n"
    b"LOCATION: http://192.168.1.20:1754/\r\nSERVER: WebOS/4.1.0 UPnP/1.0\r\n"
    b"ST: urn:dial-multiscreen-org:service:dial:1\r\nUSN: uuid:abc::urn:dial-multiscreen-org:service:dial:1\r\n\r\n"
)
ROUTER_REPLY = (
    b"HTTP/1.1 200 OK\r\nLOCATION: http://192.168.1.1:5000/rootDesc.xml\r\n"
    b"SERVER: Linux UPnP/1.1 MiniUPnPd/2.1\r\nST: urn:schemas-upnp-org:device:InternetGatewayDevice:1\r\n\r\n"
)
SONY_XML = """<?xml version="1.0"?><root xmlns="urn:schemas-upnp-org:device-1-0"><device>
<friendlyName>Living Room</friendlyName><manufacturer>Sony Corporation</manufacturer>
<modelName>KD-55X85J</modelName></device></root>"""


def test_msearch_format():
    msg = build_msearch().decode()
    assert msg.startswith("M-SEARCH * HTTP/1.1\r\n") and msg.endswith("\r\n\r\n")
    assert 'MAN: "ssdp:discover"' in msg


def test_parse_ssdp_lowercases_headers():
    h = parse_ssdp_response(LG_REPLY)
    assert h["server"].startswith("WebOS") and h["location"] == "http://192.168.1.20:1754/"


def test_classify_prefers_sony_over_android():
    assert classify("Android/9 Sony BRAVIA") == "sony"
    assert classify("Linux/4.4 UPnP/1.0 Samsung Tizen") == "samsung"
    assert classify("nothing here") == "unknown"


def test_parse_description():
    d = parse_description(SONY_XML)
    assert d == {"friendlyName": "Living Room", "manufacturer": "Sony Corporation", "modelName": "KD-55X85J"}
    assert parse_description("<not xml") == {}


def test_merge_keeps_tvs_and_drops_router():
    replies = [
        ("192.168.1.20", parse_ssdp_response(LG_REPLY)),
        ("192.168.1.1", parse_ssdp_response(ROUTER_REPLY)),
    ]
    tvs = merge_replies(replies, describe=lambda url: {})
    assert [(t.ip, t.brand) for t in tvs] == [("192.168.1.20", "lg")]


def test_merge_uses_description_and_ignores_foreign_location():
    headers = {"location": "http://192.168.1.30:52323/dmr.xml", "st": "urn:schemas-upnp-org:device:MediaRenderer:1"}
    foreign = {"location": "http://10.0.0.9/evil.xml", "st": "upnp:rootdevice"}
    seen = []

    def describe(url):
        seen.append(url)
        return parse_description(SONY_XML)

    tvs = merge_replies([("192.168.1.30", foreign), ("192.168.1.30", headers)], describe=describe)
    assert seen == ["http://192.168.1.30:52323/dmr.xml"]
    assert tvs[0].brand == "sony" and tvs[0].label() == "Living Room / KD-55X85J"


def test_probe_brand_by_port():
    assert probe_brand("x", is_open=lambda ip, port: port == 8060) == "roku"
    assert probe_brand("x", is_open=lambda ip, port: False) is None
