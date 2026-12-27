#!/usr/bin/env python3
"""Deterministic tests; never use Docker or production data."""
import copy
import hashlib
import importlib.util
from pathlib import Path
import unittest
from unittest.mock import patch

HERE=Path(__file__).parent
SPEC=importlib.util.spec_from_file_location('data_check',HERE/'rehearse-schema-data-check.py')
check=importlib.util.module_from_spec(SPEC); SPEC.loader.exec_module(check)


def col(name, num):
    return dict(name=name,num=num,type=25,typmod=-1,collation=100,notnull=False,generated='',identity='')


def table(name, oid, cols):
    return dict(name=name,oid=oid,schema='public',kind='r',columns=cols)


def historical(name='20261225000000_old',digest='a'*64):
    return dict(name=name,checksum='f'*64,finished=True,rolledback=False,digest=digest)


def line(name, marker):
    return name+'|'+hashlib.sha256(marker.encode()).hexdigest()+'\n'


class FakeDB:
    def __init__(self):
        self.tables=[table('Article',123,[col('id',1),col('text',2)]),
                     table('Empty',234,[col('id',1)]),
                     table('_prisma_migrations',345,[col('id',1),col('migration_name',2)])]
        self.history=[historical()]
        self.rows=sorted([line('Article','A'),line('Article','A'),line('Article','B')])
        self.query=None
    def json(self,sql):
        return copy.deepcopy(self.tables if sql==check.METADATA_SQL else self.history)
    def lines(self,sql):
        self.query=sql
        return iter(self.rows)


class Integrity(unittest.TestCase):
    def setUp(self):
        self.db=FakeDB(); self.baseline=check.snapshot(self.db)

    def test_additive_column_and_table_ok_only_original_projection(self):
        self.db.tables[0]['columns'].append(col('newNullable',3))
        self.db.tables.append(table('NewTable',456,[col('id',1)]))
        self.db.history.append(historical('20261226000000_new'))
        check.verify(self.db,self.baseline)
        self.assertIn('t."id"::text, t."text"::text',self.db.query)
        self.assertNotIn('newNullable',self.db.query)
        self.assertNotIn('NewTable',self.db.query)
        self.assertIn('ORDER BY relation COLLATE "C", row_hash COLLATE "C"',self.db.query)
        self.assertEqual(self.baseline['hashes']['Empty']['rows'],0)
        self.assertEqual(self.baseline['hashes']['Article']['rows'],3)

    def test_same_count_update_and_duplicate_loss_fail(self):
        self.db.rows=sorted([line('Article','A'),line('Article','B'),line('Article','B')])
        with self.assertRaisesRegex(check.Refused,'row values or multiplicity'):
            check.verify(self.db,self.baseline)
        self.db.rows.pop()
        with self.assertRaises(check.Refused): check.verify(self.db,self.baseline)

    def test_drop_rename_type_ordinal_and_relation_recreation_fail(self):
        original=copy.deepcopy(self.db.tables)
        for mutate in [lambda t:t.pop(0), lambda t:t[0].update(name='Renamed'),
                       lambda t:t[0].update(oid=999),lambda t:t[0]['columns'].pop(1),
                       lambda t:t[0]['columns'][1].update(name='renamed'),
                       lambda t:t[0]['columns'][1].update(type=23),
                       lambda t:t[0]['columns'][1].update(num=3),
                       lambda t:t[0].update(schema='unexpected')]:
            self.db.tables=copy.deepcopy(original); mutate(self.db.tables)
            with self.assertRaises(check.Refused): check.verify(self.db,self.baseline)

    def test_historical_records_full_digest_and_completed_history(self):
        for history in [[historical(digest='b'*64)], [historical(),historical()],
                        [historical(),dict(historical('20261226000000_new'),finished=False)],
                        [historical(),dict(historical('20261226000000_new'),rolledback=True)],
                        [historical(),historical('20261224000000_wrong_order')], []]:
            self.db.history=history
            with self.assertRaises(check.Refused): check.verify(self.db,self.baseline)

    def test_untrusted_identifiers_and_malformed_stream_fail(self):
        self.db.tables[0]['columns'][1]['name']='name\"; DROP TABLE old;--'
        with self.assertRaises(check.Refused):check.snapshot(self.db)
        tables=self.baseline['tables']
        for rows in [['Article|not-a-sha\n'],[line('Unknown','A')], [line('Article','A').rstrip()],
                     sorted([line('Article','A'),line('Article','B')],reverse=True)]:
            with self.assertRaises(check.Refused):check.fingerprint(tables,rows)

    def test_guard_refuses_production_and_unverified_disposable(self):
        with patch.object(check,'docker_capture') as call:
            with self.assertRaises(check.Refused):check.DisposableDatabase('usd-home-db-1')
            call.assert_not_called()
            call.return_value=[]
            with self.assertRaises(check.Refused):check.DisposableDatabase('usd-migration-rehearsal-123-456-db')

    def test_guard_and_sql_binding_installer_and_cleanup(self):
        network='usd-migration-rehearsal-123-456'
        container={'Id':'lab-id','Name':'/'+network+'-db','State':{'Running':True},'Config':{'Labels':{'usd.migration.disposable':'true'}},
           'NetworkSettings':{'Networks':{network:{'NetworkID':'net-id'}}},'HostConfig':{'PortBindings':{},'Privileged':False},
           'Mounts':[{'Type':'volume','Name':network+'-data','Destination':'/var/lib/postgresql','RW':True}]}
        net={'Name':network,'Internal':True,'Id':'net-id','Containers':{'lab-id':{}},'Labels':{'usd.migration.disposable':'true'}}
        volume={'Name':network+'-data','Driver':'local','Labels':{'usd.migration.disposable':'true'}}
        with patch.object(check,'docker_capture',side_effect=[[container],[net],[volume]]):
            check.DisposableDatabase(network+'-db')
        for field in ('PortBindings','Privileged'):
            c=copy.deepcopy(container); c['HostConfig'][field]=True
            with patch.object(check,'docker_capture',return_value=[c]),self.assertRaises(check.Refused):
                check.DisposableDatabase(network+'-db')
        for net_mutation in [{'Id':'wrong'}, {'Internal':False}, {'Containers':{'other':{}}}]:
            with patch.object(check,'docker_capture',side_effect=[[container],[{**net,**net_mutation}]]),self.assertRaises(check.Refused):
                check.DisposableDatabase(network+'-db')
        for mount_mutation in [{'Destination':'/wrong'}, {'RW':False}]:
            c=copy.deepcopy(container); c['Mounts'][0].update(mount_mutation)
            with patch.object(check,'docker_capture',side_effect=[[c],[net]]),self.assertRaises(check.Refused):
                check.DisposableDatabase(network+'-db')
        with patch.object(check,'docker_capture',side_effect=[[container],[net],[{**volume,'Labels':{}}]]),self.assertRaises(check.Refused):
            check.DisposableDatabase(network+'-db')
        script=(HERE/'rehearse-schema-on-backup.sh').read_text()
        installer=(HERE/'install-local-deployer.sh').read_text()
        self.assertIn('python3 -I -B "$helper" snapshot "$db" "$baseline"',script)
        self.assertIn('python3 -I -B "$helper" verify "$db" "$baseline"',script)
        self.assertLess(script.index('snapshot "$db"'),script.index('prisma migrate deploy'))
        self.assertLess(script.index('prisma migrate status'),script.index('verify "$db"'))
        self.assertIn('rm -f -- "$baseline"',script)
        self.assertIn('install -o root -g root -m 0640 rehearse-schema-data-check.py /usr/local/libexec/rehearse-schema-data-check.py',installer)
        daily=(HERE/'install-daily-backup.sh').read_text()
        self.assertIn('install -o root -g root -m 0640 rehearse-schema-data-check.py /usr/local/libexec/rehearse-schema-data-check.py',daily)



class HistoricalRollbackIntegrity(unittest.TestCase):
    def setUp(self):
        self.rows = [check.ROLLED.copy(), check.PAIR.copy()]
        self.rows += [
            historical(f"20261006000000_fixture_{i:03d}",
                       hashlib.sha256(f"fixture-{i}".encode()).hexdigest())
            for i in range(117)
        ]
        self.frozen = hashlib.sha256("".join(
            sorted(row["digest"] for row in self.rows)).encode("ascii")).hexdigest()

    def test_snapshot_retains_the_exact_original_attempt(self):
        with patch.object(check, "FROZEN", self.frozen):
            before = check.history(self.rows)
            self.assertEqual(before["!audit:" + check.ROLLED["name"]], check.ROLLED)
            after = check.history(self.rows + [historical("20261227000000_later", "8"*64)])
            check.verify_history(before, after)
            self.assertEqual(len(after), len(before) + 1)

    def test_restore_refuses_missing_or_changed_audit_attempt(self):
        with patch.object(check, "FROZEN", self.frozen):
            before = check.history(self.rows)
            for payload in (
                self.rows[1:],
                self.rows[:1] + self.rows[2:],
                [dict(self.rows[0], digest="e"*64)] + self.rows[1:],
                self.rows[:2] + [dict(self.rows[2], digest="e"*64)] + self.rows[3:],
            ):
                with self.subTest(payload_size=len(payload)), self.assertRaises(check.Refused):
                    check.verify_history(before, check.history(payload))

if __name__=='__main__':unittest.main()
