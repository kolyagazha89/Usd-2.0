"""Download pinned, verified build-time Vosk assets. Never used at runtime."""
import hashlib
import io
import pathlib
import platform
import urllib.request
import zipfile

ROOT = pathlib.Path("/opt/usd-voice")
WHEELS = {
    "x86_64": (
        "https://files.pythonhosted.org/packages/fc/ca/83398cfcd557360a3d7b2d732aee1c5f6999f68618d1645f38d53e14c9ff/vosk-0.3.45-py3-none-manylinux_2_12_x86_64.manylinux2010_x86_64.whl",
        "25e025093c4399d7278f543568ed8cc5460ac3a4bf48c23673ace1e25d26619f",
    ),
    "aarch64": (
        "https://files.pythonhosted.org/packages/a4/23/3130a69fa0bf4f5566a52e415c18cd854bf561547bb6505666a6eb1bb625/vosk-0.3.45-py3-none-manylinux2014_aarch64.whl",
        "54efb47dd890e544e9e20f0316413acec7f8680d04ec095c6140ab4e70262704",
    ),
}
MODEL = "vosk-model-small-ru-0.22"
MODEL_SHA = "961d5ff98a17f4aa6de69864d0aa71fa5bac682301d2b5d17a3f24c5c99a46d4"
MODEL_URLS = [
    "https://alphacephei.com/vosk/models/" + MODEL + ".zip",
    "https://huggingface.co/rhasspy/vosk-models/resolve/e7ac2109d134b5f2404ba95389b2fb51916d4cab/ru/" + MODEL + ".zip",
]

def verified_download(urls, digest, maximum):
    for url in urls:
        try:
            with urllib.request.urlopen(url, timeout=90) as response:
                data = response.read(maximum + 1)
            if len(data) <= maximum and hashlib.sha256(data).hexdigest() == digest:
                return data
        except (OSError, ValueError):
            pass
    raise RuntimeError("USD voice: pinned asset unavailable or checksum mismatch")

def main():
    ROOT.mkdir(parents=True, exist_ok=True)
    wheel, digest = WHEELS[platform.machine()]
    with zipfile.ZipFile(io.BytesIO(verified_download([wheel], digest, 15_000_000))) as archive:
        # Only the native C ABI, no Python package installation or extra dependencies.
        for item in archive.namelist():
            if item == "vosk/libvosk.so" or item.startswith("vosk.libs/") and not item.endswith("/"):
                destination = ROOT / pathlib.PurePosixPath(item).name
                destination.write_bytes(archive.read(item))
        for item in archive.namelist():
            if item.endswith("/LICENSE") or item.endswith("/LICENSE.txt"):
                (ROOT / "VOSK-LICENSE").write_bytes(archive.read(item))
    assert (ROOT / "libvosk.so").is_file()
    # Both sources must match the same verified model bytes.
    with zipfile.ZipFile(io.BytesIO(verified_download(MODEL_URLS, MODEL_SHA, 60_000_000))) as archive:
        for item in archive.infolist():
            relative = pathlib.PurePosixPath(item.filename)
            if not relative.parts or relative.parts[0] != MODEL or ".." in relative.parts:
                raise RuntimeError("Unexpected model archive path")
            if item.is_dir():
                continue
            target = ROOT / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(archive.read(item))
    assert (ROOT / MODEL / "am" / "final.mdl").is_file()

if __name__ == "__main__":
    main()
