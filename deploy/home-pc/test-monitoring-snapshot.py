import importlib.util
import pathlib
import tempfile
import unittest
from unittest.mock import patch
spec=importlib.util.spec_from_file_location('monitoring',pathlib.Path(__file__).with_name('monitoring-snapshot.py'))
module=importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

class MonitoringTests(unittest.TestCase):
    def test_bytes_units(self):
        self.assertEqual(module.bytes_value('1.5MiB'),1572864)
        self.assertIsNone(module.bytes_value('unknown'))
    def test_receipt_projection(self):
        raw={'version':1,'postgres_major':18,'revision':'a'*40,'completed_at':'2026-01-01T00:00:00+00:00','database_sha256':'b'*64,'media_inventory_sha256':'c'*64,'database_remote':'PRIVATE'}
        with patch.object(module,'trusted_json',return_value=raw):
            self.assertEqual(module.backup_receipt(),{'completedAt':raw['completed_at'],'revision':raw['revision']})
        with patch.object(module,'trusted_json',return_value={**raw,'database_sha256':'bad'}):
            self.assertIsNone(module.backup_receipt())
    def test_container_allowlist(self):
        def command(args):
            if args[0]=='ps': return 'usd-home-db-1\nother-private\n'
            if args[0]=='stats': return '{"Name":"usd-home-db-1","CPUPerc":"2.4%","MemUsage":"100MiB / 640MiB"}'
            if args[0]=='inspect':
                self.assertEqual(args[-1],'usd-home-db-1')
                return 'running 2 671088640'
            raise AssertionError(args)
        with patch.object(module,'command',side_effect=command):
            self.assertEqual(module.services(),[{'name':'db','state':'running','restarts':2,'cpuPercent':2.4,'memoryUsed':104857600,'memoryLimit':671088640}])

if __name__=='__main__': unittest.main()
