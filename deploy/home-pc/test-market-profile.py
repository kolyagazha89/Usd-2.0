#!/usr/bin/env python3
"""Offline contract tests. Real composed model and routing run separately in CI."""
import copy
import importlib.util
from pathlib import Path
import stat
import unittest
from unittest.mock import patch
from types import SimpleNamespace

spec = importlib.util.spec_from_file_location("edge", Path(__file__).with_name("verify-market-profile.py"))
edge = importlib.util.module_from_spec(spec)
spec.loader.exec_module(edge)

PORT = {"host_ip": "127.0.0.1", "published": "18081", "target": 8080, "protocol": "tcp"}
BIND = {"type": "bind", "source": str(edge.NGINX), "target": edge.TARGET, "read_only": True,
        "bind": {"create_host_path": False}}


class Contract(unittest.TestCase):
    def model(self):
        return {"name": "usd-home", "services": {"market-edge": {"profiles": ["market-edge"],
                "ports": [copy.deepcopy(PORT)], "volumes": [copy.deepcopy(BIND)]}}}

    def test_contract(self):
        edge.validate(self.model())

    def test_old_compose_and_unsafe_overrides_fail(self):
        for key, value in (("profiles", []), ("ports", [dict(PORT, host_ip="0.0.0.0")]),
                           ("ports", [PORT, PORT]), ("ports", [dict(PORT, published="18080")]),
                           ("volumes", [dict(BIND, source="/home/usd/market-edge.conf")]),
                           ("volumes", [dict(BIND, read_only=False)]),
                           ("volumes", [dict(BIND, bind={"create_host_path": True})])):
            with self.subTest(key=key, value=value), self.assertRaises(ValueError):
                model = self.model()
                model["services"]["market-edge"][key] = value
                edge.validate(model)
        with self.assertRaises(ValueError):
            edge.validate({"name": "usd-home", "services": {"frontend": {}}})

    def test_snapshot_ancestry(self):
        def probe(bad, uid=0, gid=0, mode=0):
            def fake(path):
                if path == bad:
                    return SimpleNamespace(st_uid=uid, st_gid=gid, st_mode=mode)
                return SimpleNamespace(st_uid=0, st_gid=0, st_mode=(
                    stat.S_IFREG | 0o644 if path == edge.NGINX else stat.S_IFDIR | 0o755))
            with patch.object(Path, "lstat", fake):
                edge.trusted_file(edge.NGINX)
        probe(None)
        for path, uid, gid, mode in ((edge.NGINX.parent, 1000, 0, stat.S_IFDIR | 0o755),
                                    (edge.NGINX.parent, 0, 0, stat.S_IFDIR | 0o775),
                                    (edge.NGINX, 0, 0, stat.S_IFLNK | 0o777),
                                    (edge.NGINX, 0, 1000, stat.S_IFREG | 0o644)):
            with self.subTest(path=path, mode=mode), self.assertRaises(ValueError):
                probe(path, uid, gid, mode)


if __name__ == "__main__":
    unittest.main()
