#!/usr/bin/env python3
"""Use only synthetic files/labels. No docker, live sockets, privileged writes or restarts."""
from pathlib import Path
import runpy
import tempfile
import unittest
from unittest.mock import patch


api = runpy.run_path(str(Path(__file__).with_name("prepare-market-snapshot.py")))
D, P, BASE, EDGE, LOCAL = (api[k] for k in ("D", "P", "BASE", "EDGE", "LOCAL"))


class Preparation(unittest.TestCase):
    def fake_probe(self, wrong_service=None, label=None, wrong=None, busy=False):
        def read(args):
            if args[0] == "ss":
                return "occupied" if busy else ""
            if args[1] == "ps":
                service = args[-1].split("=")[-1]
                return "" if service == "market-edge" else service + "-id"
            query, service = args[-2], args[-1].split("-")[0]
            if service == wrong_service and label in query:
                return wrong
            if "config_files" in query:
                return ",".join(str(D / name) for name in (BASE, LOCAL))
            if "working_dir" in query:
                return str(P)
            return "true"
        return read

    def test_strict_provenance(self):
        api["labels"](self.fake_probe())
        for svc in ("api", "frontend", "db"):
            for key, wrong in (("working_dir", "/other"),
                               ("config_files", f"{P / BASE},{P / LOCAL}"),
                               ("config_files", f"{D / LOCAL},{D / BASE}"),
                               ("Running", "false")):
                with self.subTest(svc=svc, key=key), self.assertRaises(ValueError):
                    api["labels"](self.fake_probe(svc, key, wrong))
        with self.assertRaises(ValueError):
            api["labels"](self.fake_probe(busy=True))

    def test_staged_default_must_equal_original(self):
        base = {"services": {name: {"image": "test"} for name in ("api", "frontend", "db")}}
        for value in ({"services": {}}, {"services": dict(base["services"], **{"market-edge": {}})},
                      {"services": dict(base["services"], db={"image": "changed"})}):
            with self.subTest(value=value), patch.dict(api["verify_candidate"].__globals__, model=lambda _: value):
                with self.assertRaises(ValueError):
                    api["verify_candidate"](Path("synthetic"), base, lambda _: self.fail("unexpected acceptance"))

    def test_failures_restore_both_files_and_modes(self):
        for had_edge in (True, False):
            for point in (EDGE, BASE, "final verification"):
                with self.subTest(had_edge=had_edge, point=point), tempfile.TemporaryDirectory() as tmp:
                    dest = Path(tmp)
                    before = {BASE: (b"old base", 0o640), EDGE: (b"old conf", 0o600) if had_edge else None}
                    for name, old in before.items():
                        if old:
                            (dest / name).write_bytes(old[0])
                            (dest / name).chmod(old[1])
                    def fail(name):
                        if name == point:
                            raise ValueError("injected fixture failure")
                    with self.assertRaisesRegex(ValueError, "fixture"):
                        api["transaction"](dest, {BASE: b"new base", EDGE: b"new conf"}, before,
                                           lambda: fail("final verification"), fail)
                    self.assertEqual((dest / BASE).read_bytes(), before[BASE][0])
                    self.assertEqual((dest / BASE).stat().st_mode & 0o777, 0o640)
                    self.assertEqual((dest / EDGE).exists(), had_edge)
                    if had_edge:
                        self.assertEqual((dest / EDGE).read_bytes(), before[EDGE][0])
                        self.assertEqual((dest / EDGE).stat().st_mode & 0o777, 0o600)

    def test_unreplaceable_second_target_does_not_prevent_first_rollback(self):
        # A failed rename (e.g. immutable base) did not change that destination.
        # Rollback must NOT retry replacing it before restoring the first file.
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp)
            (dest / BASE).write_bytes(b"old")
            before = {BASE: (b"old", 0o644), EDGE: None}
            real_rename = api["os"].replace
            def reject_base(src, target):
                if target == dest / BASE:
                    raise PermissionError("cannot replace base")
                return real_rename(src, target)
            with patch.object(api["os"], "replace", reject_base), self.assertRaises(PermissionError):
                api["transaction"](dest, {BASE: b"new", EDGE: b"edge"}, before, lambda: None)
            self.assertEqual((dest / BASE).read_bytes(), b"old")
            self.assertFalse((dest / EDGE).exists())

    def test_success_installs_pair(self):
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp)
            (dest / BASE).write_bytes(b"old")
            (dest / LOCAL).write_bytes(b"custom retained overlay")
            api["transaction"](dest, {BASE: b"new", EDGE: b"edge"}, {BASE: (b"old", 0o644), EDGE: None},
                               lambda: None)
            self.assertEqual((dest / LOCAL).read_bytes(), b"custom retained overlay")
            self.assertEqual((dest / BASE).read_bytes(), b"new")
            self.assertEqual((dest / EDGE).read_bytes(), b"edge")


if __name__ == "__main__":
    unittest.main()
