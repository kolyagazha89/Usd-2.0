# Synthetic voice test fixtures

These are generated speech, not recordings of any participant. They contain no actual personal data. Format: mono signed 16-bit little-endian PCM, 16000 Hz, gzip compressed. Only CI uses these files; the production image does not need them.

Generated using eSpeak NG and FFmpeg on Ubuntu 24.04:
- voice: `espeak-ng -v ru -s 140`, phrase «добрый день один два три четыре пять».
- plate: `espeak-ng -v ru -s 125`, phrase «анна один восемь пять тамара сергей девяносто три».
- Conversion: `ffmpeg -i input.wav -ar 16000 -ac 1 -f s16le output.pcm`.
- Compression: Python `gzip.compress(raw, compresslevel=9, mtime=0)`.

The manifest locks the exact original audio. Run `python3 backend/voice/fixtures/unpack.py /tmp` before the existing Docker smoke test. The model still has to recognize real audio, including both phonetic letters, and reject silence with networking disabled. No runtime package installation is needed for fixture preparation.
