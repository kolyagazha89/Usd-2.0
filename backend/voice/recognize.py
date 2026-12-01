"""Local Vosk model worker: bounded framed PCM input, fresh decoder per request."""
import ctypes as C
import json
import os
import resource
import struct
import sys
import time
from resource_guard import ResourceGuard, MAX_VIRTUAL_BYTES

ROOT = "/opt/usd-voice"
MAX_BYTES = 16_000 * 2 * 15
MAX_REQUESTS = 8
# Explicit plate retry only; unrestricted recognition remains the default.
# Full words are easier to distinguish acoustically than isolated consonants.
PLATE_GRAMMAR = json.dumps(('а вэ в е и ка к эм м эн н о эр р эс с тэ т у ха х эй би кей эйч оу пи си ти уай икс экс анна антон альфа василий виктор браво елена эхо константин кило мария михаил майк николай отель олег оскар роман папа семен семён сергей чарли тамара тимофей танго ульяна янки харитон как номер госномер регион ноль нуль один одна два две три четыре пять шесть семь восемь девять десять одиннадцать двенадцать тринадцать четырнадцать пятнадцать шестнадцать семнадцать восемнадцать девятнадцать двадцать тридцать сорок пятьдесят шестьдесят семьдесят восемьдесят девяносто сто двести триста четыреста пятьсот шестьсот семьсот восемьсот девятьсот первый второй третий четвертый пятый шестой седьмой восьмой девятый [unk]').split(), ensure_ascii=False).encode('utf-8')

def diagnostic(stage, started, enabled):
    if enabled:
        # Fixed stage names and numeric metrics only. Never log any audio/text.
        rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
        print(f"USD voice {stage}: {time.monotonic()-started:.3f}s, peak RSS {rss} KiB", file=sys.stderr, flush=True)

class Model:
    def __init__(self):
        # Thread limits also apply when launched directly by CI.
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
        bind("vosk_set_log_level", [C.c_int], None)(0 if "--diagnostics" in sys.argv else -1)
        self.model_free = bind("vosk_model_free", [ptr], None)
        self.rec_new = bind("vosk_recognizer_new", [ptr, C.c_float], ptr)
        self.rec_grammar = bind("vosk_recognizer_new_grm", [ptr, C.c_float, C.c_char_p], ptr)
        self.rec_free = bind("vosk_recognizer_free", [ptr], None)
        self.accept = bind("vosk_recognizer_accept_waveform", [ptr, C.c_char_p, C.c_int], C.c_int)
        self.result = bind("vosk_recognizer_result", [ptr], C.c_char_p)
        self.final = bind("vosk_recognizer_final_result", [ptr], C.c_char_p)
        self.model = bind("vosk_model_new", [C.c_char_p], ptr)((ROOT + "/vosk-model-small-ru-0.22").encode())
        if not self.model:
            raise RuntimeError("Model not ready")

    def close(self):
        if self.model:
            self.model_free(self.model)
            self.model = None

    def recognize(self, audio, plate=False):
        rec = self.rec_grammar(self.model, 16000.0, PLATE_GRAMMAR) if plate else self.rec_new(self.model, 16000.0)
        if not rec:
            raise RuntimeError("Recognizer not ready")
        parts = []
        try:
            for offset in range(0, len(audio), 8000):
                chunk = audio[offset:offset+8000]
                accepted = self.accept(rec, chunk, len(chunk))
                if accepted < 0:
                    raise RuntimeError("Decoder rejected input")
                if accepted == 1:
                    parts.append(json.loads(self.result(rec)).get("text", ""))
            parts.append(json.loads(self.final(rec)).get("text", ""))
            return " ".join(p.strip() for p in parts if p.strip())[:500]
        finally:
            self.rec_free(rec)

def read_exact(stream, length):
    data = stream.read(length)
    if len(data) != length:
        raise ValueError("Truncated PCM frame")
    return data

def reply(value):
    print(json.dumps(value, ensure_ascii=False), flush=True)

def main():
    enabled = "--diagnostics" in sys.argv
    # Fixed per-process CPU/memory/lifetime bounds. A separate cold-load
    # wall deadline allows the model to load once, not for every participant.
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    resource.setrlimit(resource.RLIMIT_CPU, (90, 91))
    # Native libraries reserve virtual ranges beyond resident RAM.
    # Bound actual RSS independently and retain a hard virtual-address ceiling.
    resource.setrlimit(resource.RLIMIT_AS, (MAX_VIRTUAL_BYTES, MAX_VIRTUAL_BYTES))
    guard = ResourceGuard(diagnostics=enabled)
    guard.phase('load', 45)
    guard.start()
    started = time.monotonic()
    if enabled:
        print('USD voice: loading model', file=sys.stderr, flush=True)
    model = Model()
    guard.phase('idle', 60)
    diagnostic("model ready", started, enabled)
    reply({"ready": True})
    try:
        for _ in range(MAX_REQUESTS):
            # Also exit on idle EOF or if the parent stops sending data.
            guard.phase('idle', 60)
            header = sys.stdin.buffer.read(4)
            if not header:
                break
            if len(header) != 4:
                raise ValueError("Truncated PCM header")
            frame = struct.unpack("<I", header)[0]
            plate = bool(frame & 0x80000000)
            length = frame & 0x7fffffff
            if not 3200 <= length <= MAX_BYTES or length % 2:
                raise ValueError("Invalid PCM")
            audio = read_exact(sys.stdin.buffer, length)
            started = time.monotonic()
            if enabled:
                print('USD voice: decoding frame', file=sys.stderr, flush=True)
            guard.phase('decode', 19)
            text = model.recognize(audio, plate=plate)
            guard.phase('idle', 60)
            diagnostic("request completed", started, enabled)
            reply({"text": text})
            del audio, text
    finally:
        guard.phase('cleanup', 5)
        model.close()
        guard.close()

if __name__ == "__main__":
    try:
        main()
    except Exception:
        if "--diagnostics" in sys.argv:
            print("USD voice worker failed", file=sys.stderr, flush=True)
        sys.exit(1)
