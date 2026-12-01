"""Real decoder smoke: one cold load, silence and two synthetic utterances."""
import json
import pathlib
import struct
import subprocess
import sys
import time

speech = pathlib.Path(sys.argv[1]).read_bytes()
assert 3200 <= len(speech) <= 480000 and len(speech) % 2 == 0
plate_speech = pathlib.Path(sys.argv[2]).read_bytes()
assert 3200 <= len(plate_speech) <= 480000 and len(plate_speech) % 2 == 0
samples = ((bytes(32000), False), (speech, False), (plate_speech, True), (bytes(32000), True), (speech, False))
payload = b"".join(struct.pack("<I", len(s) | (0x80000000 if plate else 0)) + s for s, plate in samples)
started = time.monotonic()
# Preserve exit diagnostics (including OOMKilled) before removing the container.
container = subprocess.check_output(
    ["docker", "create", "-i", "--network", "none", "--memory", "896m", "--cpus", "2",
     "-e", "MALLOC_ARENA_MAX=2", "-e", "LD_LIBRARY_PATH=/opt/usd-voice",
     "--entrypoint", "/usr/bin/python3", "usd-api-runtime-audit:pr",
     "/opt/usd-voice/recognize.py", "--diagnostics"], text=True
).strip()
try:
    result = subprocess.run(["docker", "start", "-ai", container], input=payload,
                            stdout=subprocess.PIPE, timeout=115)
    state = json.loads(subprocess.check_output(
        ["docker", "inspect", "--format", "{{json .State}}", container], text=True))
    print("USD voice container:", json.dumps({key: state.get(key) for key in ("ExitCode", "OOMKilled", "Error")}))
    assert result.returncode == 0 and state["ExitCode"] == 0 and not state["OOMKilled"], "Native worker did not finish normally"
finally:
    subprocess.run(["docker", "rm", "-f", container], check=False, stdout=subprocess.DEVNULL)
lines = [json.loads(line) for line in result.stdout.splitlines()]
assert lines[0] == {"ready": True}, "Model did not signal readiness"
assert len(lines) == 6, "Expected five separate replies from one model"
assert lines[1] == {"text": ""}, "Silence must not produce words"
for reply in (lines[2], lines[5]):
    assert isinstance(reply.get("text"), str) and reply["text"].strip(), "No Russian speech recognized"
    assert any(word in reply["text"].lower() for word in ("добрый", "день", "один", "два", "три", "четыре", "пять")), "Expected at least one spoken word"
assert lines[4]["text"] == "", "Plate-only silence must not invent a number"
plate_text = lines[3]["text"].lower()
assert "тамара" in plate_text and ("сергей" in plate_text or "семен" in plate_text or "семён" in plate_text), f"Phonetic plate letters missing in synthetic fixture: {plate_text}"
print(f"USD disconnected voice smoke: full and plate-only decoders, five replies in {time.monotonic()-started:.2f}s")
