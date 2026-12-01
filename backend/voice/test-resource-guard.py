"""Regression: native calls must not bypass real wall/RSS safety limits."""
import pathlib
import subprocess
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parent

class GuardTest(unittest.TestCase):
    def run_child(self, code):
        return subprocess.run([sys.executable, "-c", code], cwd=ROOT,
                              capture_output=True, timeout=5)

    def test_native_blocking_call_cannot_outlive_deadline(self):
        result = self.run_child("""
from resource_guard import ResourceGuard, resident_bytes
import ctypes
guard = ResourceGuard(max_rss_bytes=128*1024**2, interval=0.025, diagnostics=True)
guard.phase('load', 0.2)
guard.start()
ctypes.CDLL(None).sleep(30)
""")
        self.assertEqual(result.returncode, 70)
        self.assertIn(b"deadline", result.stderr)

    def test_rss_limit_counts_resident_pages_not_reserved_address_space(self):
        result = self.run_child("""
from resource_guard import ResourceGuard, resident_bytes
import mmap, time
guard = ResourceGuard(max_rss_bytes=resident_bytes()+32*1024**2, interval=0.025, diagnostics=True)
guard.phase('load', 3)
guard.start()
# Large virtual mapping alone must not trigger the RSS guard.
mapping = mmap.mmap(-1, 256*1024**2)
time.sleep(0.15)
print('reserved', flush=True)
for offset in range(0, 64*1024**2, 4096):
    mapping[offset] = 1
time.sleep(1)
""")
        self.assertEqual(result.returncode, 70)
        self.assertIn(b"reserved", result.stdout)
        self.assertIn(b"RSS", result.stderr)

    def test_successful_phase_can_be_replaced_and_worker_stopped(self):
        result = self.run_child("""
from resource_guard import ResourceGuard, resident_bytes
import time
guard = ResourceGuard(max_rss_bytes=128*1024**2, interval=0.025, diagnostics=True)
guard.phase('load', 0.2)
guard.start()
guard.phase('idle', 1)
time.sleep(0.3)
guard.close()
print('ok')
""")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), b"ok")

if __name__ == "__main__":
    unittest.main()
