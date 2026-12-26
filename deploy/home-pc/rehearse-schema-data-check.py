#!/usr/bin/env python3
"""Private fingerprints of an isolated PostgreSQL rehearsal, not live DB approval.

The CLI accepts only a disposable rehearsal container on its own internal
network. SQL is read-only and writes no database objects. Only JSON schema
metadata and SHA-256 digests of rows are returned, never column values.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys


MAX_TABLES = 512
MAX_COLUMNS = 1600
MAX_SQL_BYTES = 2 * 1024 * 1024
HEX = re.compile(r"[0-9a-f]{64}")
NAME = re.compile(r"[A-Za-z_][A-Za-z0-9_]{0,62}")
MIGRATION = re.compile(r"[0-9]{14}_[a-z0-9_]+")
CONTAINER = re.compile(r"(usd-migration-rehearsal-[0-9]+-[0-9]+)-db")
PG_OPTIONS = ("-c default_transaction_read_only=on -c statement_timeout=540000 "
              "-c lock_timeout=5000 -c work_mem=8MB -c temp_file_limit=1048576 "
              "-c search_path=pg_catalog -c row_security=off -c max_parallel_workers_per_gather=0 -c jit=off "
              "-c TimeZone=UTC -c DateStyle=ISO,YMD -c IntervalStyle=iso_8601 "
              "-c bytea_output=hex -c extra_float_digits=3")

# Physical identity within the *same disposable restore* plus column identity,
# type, collation, and generated/identity modes. New columns may be present
# after migration; all previously live columns must still be identical.
METADATA_SQL = """
SELECT jsonb_agg(jsonb_build_object('name', r.relname, 'oid', r.oid::bigint, 'schema', n.nspname,
  'kind', r.relkind, 'columns', COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'name', a.attname, 'num', a.attnum, 'type', a.atttypid::bigint,
      'typmod', a.atttypmod, 'collation', a.attcollation::bigint,
      'notnull', a.attnotnull, 'generated', a.attgenerated,
      'identity', a.attidentity) ORDER BY a.attnum)
    FROM pg_attribute a WHERE a.attrelid=r.oid AND a.attnum>0
      AND NOT a.attisdropped), '[]'::jsonb)) ORDER BY r.relname COLLATE "C")
FROM pg_class r JOIN pg_namespace n ON n.oid=r.relnamespace
WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema' AND r.relkind IN ('r','p');
"""
HISTORY_SQL = """
SELECT COALESCE(jsonb_agg(jsonb_build_object(
  'name', t.migration_name, 'checksum', t.checksum,
  'finished', t.finished_at IS NOT NULL, 'rolledback', t.rolled_back_at IS NOT NULL,
  'digest', encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex'))
  ORDER BY t.migration_name COLLATE "C"), '[]'::jsonb)
FROM public."_prisma_migrations" t;
"""


class Refused(ValueError):
    """Fixed safe failure reason; no row values or DB connection details."""


def require(condition, reason):
    if not condition:
        raise Refused(reason)


def valid_name(value):
    return isinstance(value, str) and NAME.fullmatch(value) is not None


def quoted(name):
    require(valid_name(name), "Unsupported application identifier")
    return '"' + name + '"'


def metadata(payload):
    require(isinstance(payload, list) and 2 <= len(payload) <= MAX_TABLES,
            "Unexpected application relation inventory")
    tables = {}
    column_keys = {'name', 'num', 'type', 'typmod', 'collation', 'notnull', 'generated', 'identity'}
    for row in payload:
        require(isinstance(row, dict) and set(row) == {'name','oid','schema','kind','columns'},
                "Malformed relation inventory")
        name, oid, kind, cols = (row[k] for k in ('name','oid','kind','columns'))
        require(row['schema']=='public' and valid_name(name) and name not in tables and type(oid) is int and oid > 0
                and kind in ('r','p') and isinstance(cols, list) and 1 <= len(cols) <= MAX_COLUMNS,
                "Unexpected application relation or column identity")
        names, nums = set(), set()
        for col in cols:
            require(isinstance(col, dict) and set(col) == column_keys and valid_name(col['name'])
                    and col['name'] not in names and type(col['num']) is int and col['num'] > 0
                    and col['num'] not in nums and type(col['type']) is int and col['type'] > 0
                    and type(col['typmod']) is int and type(col['collation']) is int
                    and type(col['notnull']) is bool and col['generated'] in ('','s','v')
                    and col['identity'] in ('','a','d'), "Unexpected application column metadata")
            names.add(col['name']); nums.add(col['num'])
        require([c['num'] for c in cols] == sorted(nums), "Malformed column ordinal order")
        tables[name] = row
    require('_prisma_migrations' in tables, "Restored archive has no Prisma history table")
    return tables


def history(payload):
    require(isinstance(payload, list) and 1 <= len(payload) <= 8192,
            "Missing or oversized Prisma migration history")
    result = {}
    for row in payload:
        require(isinstance(row, dict) and set(row) == {'name','checksum','finished','rolledback','digest'},
                "Malformed Prisma migration history")
        name = row['name']
        require(isinstance(name, str) and MIGRATION.fullmatch(name) and name not in result
                and isinstance(row['checksum'], str) and HEX.fullmatch(row['checksum'])
                and isinstance(row['digest'], str) and HEX.fullmatch(row['digest'])
                and row['finished'] is True and row['rolledback'] is False,
                "Duplicate, invalid, unfinished or rolled-back Prisma migration")
        result[name] = row
    return result


def original_columns(before, after):
    require(before.keys() <= after.keys(), "Pre-existing application relation missing or renamed")
    for name, old in before.items():
        new = after[name]
        require((old['oid'],old['kind']) == (new['oid'],new['kind']),
                "Pre-existing application relation recreated or changed")
        cols = {col['name']: col for col in new['columns']}
        require(all(cols.get(col['name']) == col for col in old['columns']),
                "Pre-existing application column missing, renamed or changed")
    require(before['_prisma_migrations'] == after['_prisma_migrations'],
            "Prisma historical table shape changed")


def verify_history(before, after):
    require(all(after.get(name) == value for name,value in before.items()),
            "Historical Prisma migration records changed")
    require(all(name > max(before) for name in after.keys() - before.keys()),
            "New Prisma migration names are not an appended continuation")


def projection_sql(tables):
    # Cast each *original* column to text, preserving exact textual values of
    # JSON, arrays, bytea, etc. pinned server rendering settings below. ROW to
    # JSONB distinguishes NULL from text 'null' and cannot concatenate values
    # ambiguously. A UNION emits only (ASCII relation name, row SHA256). Sort
    # externally in PostgreSQL (bounded work_mem + temp_file_limit), rather
    # than collecting strings/rows in memory on the small host. Duplicates
    # deliberately appear more than once. Empty-table digests are retained.
    selects=[]
    for name, row in sorted(tables.items()):
        if name == '_prisma_migrations':
            continue
        columns=', '.join('t.' + quoted(col['name']) + '::text' for col in row['columns'])
        selects.append(f"SELECT '{name}'::text AS relation, encode(sha256(convert_to(to_jsonb(ROW({columns}))::text,'UTF8')),'hex') AS row_hash FROM public.{quoted(name)} t")
    require(bool(selects), "Restored archive contains no application rows to fingerprint")
    sql = 'SELECT relation,row_hash FROM (' + '\nUNION ALL\n'.join(selects) + ') h ORDER BY relation COLLATE "C", row_hash COLLATE "C";\n'
    require(len(sql.encode()) <= MAX_SQL_BYTES, "Original column projection exceeds rehearsal resource limit")
    return sql


def fingerprint(tables, lines):
    digests={name: hashlib.sha256() for name in tables if name != '_prisma_migrations'}
    counts={name:0 for name in digests}
    previous=None
    for line in lines:
        if isinstance(line,bytes):
            line=line.decode('ascii')
        require(isinstance(line,str) and line.endswith('\n'), "Incomplete application fingerprint stream")
        parts=line[:-1].split('|')
        require(len(parts) == 2 and parts[0] in digests and HEX.fullmatch(parts[1]),
                "Unexpected application fingerprint output")
        name, digest=parts
        key=(name,digest)
        require(previous is None or previous <= key, "Fingerprint stream is not in deterministic order")
        previous=key
        digests[name].update(digest.encode('ascii') + b'\n')
        counts[name]+=1
    return {name:{'rows':counts[name],'digest':digest.hexdigest()} for name,digest in digests.items()}


def docker_capture(*args):
    result=subprocess.run(['docker',*args], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                          timeout=30, check=True)
    return json.loads(result.stdout)


class DisposableDatabase:
    def __init__(self, name):
        match=CONTAINER.fullmatch(name)
        require(match, "Only an isolated rehearsal container may be checked")
        network=match[1]
        records=docker_capture('inspect',name)
        require(isinstance(records,list) and len(records)==1, "Unverified disposable container")
        c=records[0]
        require(c['Name']=='/'+name and c['State']['Running'] is True
                and c['Config']['Labels'].get('usd.migration.disposable')=='true'
                and set(c['NetworkSettings']['Networks'])=={network}
                and not (c['HostConfig'].get('PortBindings') or c['HostConfig'].get('Privileged')),
                "Unverified disposable container isolation")
        nets=docker_capture('network','inspect',network)
        require(isinstance(nets,list) and len(nets)==1 and nets[0]['Name']==network
                and nets[0]['Internal'] is True
                and nets[0]['Id']==c['NetworkSettings']['Networks'][network]['NetworkID']
                and set(nets[0]['Containers'])=={c['Id']}
                and nets[0]['Labels'].get('usd.migration.disposable')=='true',
                "Unverified disposable internal network")
        mounts=c.get('Mounts',[])
        require(len(mounts)==1 and mounts[0]['Type']=='volume'
                and mounts[0]['Name']==network+'-data'
                and mounts[0]['Destination']=='/var/lib/postgresql' and mounts[0]['RW'] is True,
                "Unverified disposable data volume")
        volumes=docker_capture('volume','inspect',network+'-data')
        require(isinstance(volumes,list) and len(volumes)==1
                and volumes[0]['Name']==network+'-data'
                and volumes[0]['Driver']=='local'
                and volumes[0]['Labels'].get('usd.migration.disposable')=='true',
                "Unverified disposable volume ownership")
        self.name=name

    def lines(self, sql, timeout_seconds=600):
        require(len(sql.encode()) <= MAX_SQL_BYTES, "Rehearsal SQL exceeds resource limit")
        # Host timeout independently bounds a stalled Docker/psql process.
        # psql errors can include raw values: keep stderr private/discarded.
        cmd=['timeout','--kill-after=5s',str(timeout_seconds)+'s','docker','exec','-i','-e','PGOPTIONS='+PG_OPTIONS,
             self.name,'psql','-X','-v','ON_ERROR_STOP=1','-U','usd','-d','usd','-qAt','-F','|']
        with subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                              stderr=subprocess.DEVNULL) as p:
            try:
                p.stdin.write(sql.encode()); p.stdin.close()
                while True:
                    line=p.stdout.readline(MAX_SQL_BYTES+1)
                    if not line:
                        break
                    require(len(line)<=MAX_SQL_BYTES, "Rehearsal fingerprint output exceeds resource limit")
                    yield line
                require(p.wait()==0, "Disposable read-only fingerprint query failed or timed out")
            finally:
                if p.poll() is None:
                    p.kill(); p.wait()

    def json(self, sql):
        # Metadata only; check bounded serialized result before decoding.
        lines=self.lines(sql, timeout_seconds=30)
        try:
            payload=next(lines)
            require(len(payload)<=MAX_SQL_BYTES, "Rehearsal metadata exceeds resource limit")
            require(next(lines,None) is None, "Unexpected multiple metadata rows")
            return json.loads(payload)
        finally:
            lines.close()


def snapshot(db):
    tables=metadata(db.json(METADATA_SQL))
    historical=history(db.json(HISTORY_SQL))
    hashes=fingerprint(tables, db.lines(projection_sql(tables)))
    return {'version':1,'tables':tables,'history':historical,'hashes':hashes}


def verify(db, baseline):
    require(isinstance(baseline,dict) and set(baseline)=={'version','tables','history','hashes'}
            and type(baseline['version']) is int and baseline['version']==1,
            "Malformed private baseline")
    before=metadata(list(baseline['tables'].values()))
    historical=history(list(baseline['history'].values()))
    after=metadata(db.json(METADATA_SQL))
    original_columns(before,after)
    verify_history(historical, history(db.json(HISTORY_SQL)))
    require(fingerprint(before,db.lines(projection_sql(before)))==baseline['hashes'],
            "Pre-existing application row values or multiplicity changed; supervised review required")


def private_file(path):
    fd=os.open(path, os.O_RDWR | os.O_NOFOLLOW)
    try:
        info=os.fstat(fd)
        require(stat.S_ISREG(info.st_mode) and info.st_uid==os.geteuid()
                and not info.st_mode & 0o077 and info.st_nlink==1
                and info.st_size<=MAX_SQL_BYTES,"Untrusted private baseline file")
        return os.fdopen(fd,'r+',encoding='utf-8')
    except BaseException:
        os.close(fd)
        raise


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action',choices=['snapshot','verify'])
    parser.add_argument('db')
    parser.add_argument('baseline',type=Path)
    args=parser.parse_args()
    with private_file(args.baseline) as baseline:
        db=DisposableDatabase(args.db)
        if args.action=='snapshot':
            require(os.fstat(baseline.fileno()).st_size==0,"Refusing nonempty private baseline")
            payload=json.dumps(snapshot(db),sort_keys=True,separators=(',',':'))
            require(len(payload.encode())<=MAX_SQL_BYTES,"Private baseline exceeds resource limit")
            baseline.write(payload)
        else:
            verify(db,json.loads(baseline.read(MAX_SQL_BYTES+1)))
    return 0


if __name__=='__main__':
    try:
        sys.exit(main())
    except Refused as exc:
        print('Rehearsal data check refused: '+str(exc),file=sys.stderr)
    except (OSError,ValueError,TypeError,KeyError,AttributeError,StopIteration,subprocess.SubprocessError):
        print('Rehearsal data check refused: disposable fingerprint or metadata unavailable',file=sys.stderr)
    sys.exit(1)
