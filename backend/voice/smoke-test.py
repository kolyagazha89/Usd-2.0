"""Real decoder smoke: one cold load, silence and two synthetic utterances."""
import json
import pathlib
import struct
import subprocess
import sys
import time

speech = pathlib.Path(sys.argv[1]).read_bytes()
assert 3200 <= len(speech) <= 480000 and len(speech) % 2 == 0
samples = (bytes(32000), speech, speech)
payload = b"".join(struct.pack("<I", len(s)) + s for s in samples)
started = time.monotonic()
result = subprocess.run(
    ["docker", "run", "--rm", "-i", "--network", "none", "--memory", "896m", "--cpus", "2",
     "--entrypoint", "/usr/bin/python3", "usd-api-runtime-audit:pr",
     "/opt/usd-voice/recognize.py", "--diagnostics"],
    input=payload, stdout=subprocess.PIPE, timeout=115, check=True,
)
lines = [json.loads(line) for line in result.stdout.splitlines()]
assert lines[0] == {"ready": True}, "Model did not signal readiness"
assert len(lines) == 4, "Expected three separate replies from one model"
assert lines[1] == {"text": ""}, "Silence must not produce words"
for reply in lines[2:]:
    assert isinstance(reply.get("text"), str) and reply["text"].strip(), "No Russian speech recognized"
    assert any(word in reply["text"].lower() for word in ("добрый", "день", "один", "два", "три", "четыре", "пять")), "Expected at least one spoken word"
print(f"USD disconnected voice smoke: cold load plus three replies in {time.monotonic()-started:.2f}s")
