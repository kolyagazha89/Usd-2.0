"""Enforce actual RAM and wall time while ctypes is in native code."""
import os
import threading
import time

MIB = 1024**2
MAX_RSS_BYTES = 512 * MIB
MAX_VIRTUAL_BYTES = 2 * 1024 * MIB

def resident_bytes():
    with open("/proc/self/statm", encoding="ascii") as stat:
        return int(stat.read().split()[1]) * os.sysconf("SC_PAGE_SIZE")

class ResourceGuard:
    def __init__(self, max_rss_bytes=MAX_RSS_BYTES, interval=0.05, diagnostics=False):
        self.max_rss_bytes = max_rss_bytes
        self.interval = interval
        self.diagnostics = diagnostics
        self._stop = threading.Event()
        self._lock = threading.Lock()
        self._phase = "initial"
        self._deadline = time.monotonic() + 45
        self._thread = threading.Thread(target=self._watch, daemon=True)

    def phase(self, name, seconds):
        with self._lock:
            self._phase = name
            self._deadline = time.monotonic() + seconds

    def start(self):
        self._thread.start()

    def close(self):
        self._stop.set()
        self._thread.join(timeout=1)

    def _abort(self, reason):
        if self.diagnostics:
            os.write(2, f"USD voice guard: {reason}\n".encode("ascii"))
        os._exit(70)

    def _watch(self):
        while not self._stop.wait(self.interval):
            try:
                rss = resident_bytes()
            except (OSError, ValueError, IndexError):
                self._abort("RSS measurement unavailable")
                return
            with self._lock:
                if rss > self.max_rss_bytes:
                    self._abort("RSS limit exceeded")
                if time.monotonic() >= self._deadline:
                    self._abort(self._phase + " deadline exceeded")
