"""Single-request offline recognizer. PCM in stdin, JSON in stdout, no files/network."""
import ctypes as C
import json
import os
import resource
import sys

ROOT = "/opt/usd-voice"
MAX_BYTES = 16_000 * 2 * 15

def recognize(audio):
    if not 3200 <= len(audio) <= MAX_BYTES or len(audio) % 2:
        raise ValueError("Invalid PCM")
    # Keep a runaway decoder from exhausting the competition server.
    resource.setrlimit(resource.RLIMIT_CPU, (15, 16))
    resource.setrlimit(resource.RLIMIT_AS, (480 * 1024**2, 480 * 1024**2))
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    # The wheel can use OpenBLAS/OpenMP internally. Enforce one thread even
    # when launched outside the API (CI, diagnostics, Windows LAN Docker).
    for variable in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "GOTO_NUM_THREADS", "MKL_NUM_THREADS", "BLIS_NUM_THREADS"):
        os.environ[variable] = "1"
    os.environ["OMP_DYNAMIC"] = "FALSE"
    os.environ["OMP_WAIT_POLICY"] = "PASSIVE"
    if hasattr(os, "sched_getaffinity"):
        allowed = os.sched_getaffinity(0)
        if allowed:
            os.sched_setaffinity(0, {min(allowed)})
    lib = C.CDLL(ROOT + "/libvosk.so")
    def bind(name, args, result):
        fn = getattr(lib, name)
        fn.argtypes = args
        fn.restype = result
        return fn
    ptr = C.c_void_p
    bind("vosk_set_log_level", [C.c_int], None)(-1)
    model_new = bind("vosk_model_new", [C.c_char_p], ptr)
    model_free = bind("vosk_model_free", [ptr], None)
    rec_new = bind("vosk_recognizer_new", [ptr, C.c_float], ptr)
    rec_free = bind("vosk_recognizer_free", [ptr], None)
    accept = bind("vosk_recognizer_accept_waveform", [ptr, C.c_char_p, C.c_int], C.c_int)
    result = bind("vosk_recognizer_result", [ptr], C.c_char_p)
    final = bind("vosk_recognizer_final_result", [ptr], C.c_char_p)
    model = model_new((ROOT + "/vosk-model-small-ru-0.22").encode())
    if not model:
        raise RuntimeError("Model not ready")
    rec = None
    parts = []
    try:
        rec = rec_new(model, 16000.0)
        if not rec:
            raise RuntimeError("Recognizer not ready")
        for offset in range(0, len(audio), 8000):
            chunk = audio[offset:offset+8000]
            accepted = accept(rec, chunk, len(chunk))
            if accepted < 0:
                raise RuntimeError("Decoder rejected input")
            if accepted == 1:
                parts.append(json.loads(result(rec)).get("text", ""))
        parts.append(json.loads(final(rec)).get("text", ""))
        return " ".join(p.strip() for p in parts if p.strip())[:500]
    finally:
        if rec:
            rec_free(rec)
        model_free(model)

if __name__ == "__main__":
    try:
        audio = sys.stdin.buffer.read(MAX_BYTES + 1)
        print(json.dumps({"text": recognize(audio)}, ensure_ascii=False))
    except Exception:
        # Never print the recording or its transcript to diagnostics.
        sys.exit(1)
