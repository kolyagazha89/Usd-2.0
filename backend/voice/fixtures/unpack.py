"""Verify immutable synthetic PCM fixtures using only the Python standard library."""
import gzip
import hashlib
import json
import pathlib
import sys

root = pathlib.Path(__file__).resolve().parent
out = pathlib.Path(sys.argv[1])
manifest = json.loads((root / "manifest.json").read_text(encoding="utf-8"))
for name in ("voice", "plate"):
    entry = manifest[name]
    compressed = root / (name + ".pcm.gz")
    assert compressed.stat().st_size == entry["gzipBytes"], "Fixture archive size changed"
    with gzip.open(compressed, "rb") as stream:
        raw = stream.read(480001)
    assert 3200 <= len(raw) <= 480000 and len(raw) % 2 == 0
    assert len(raw) == entry["bytes"], "Fixture PCM size changed"
    assert hashlib.sha256(raw).hexdigest() == entry["sha256"], "Fixture checksum changed"
    (out / ("usd-" + name + "-fixture.pcm")).write_bytes(raw)
    print(f"Verified synthetic {name} fixture: {len(raw)} bytes")
