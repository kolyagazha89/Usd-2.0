#!/usr/bin/python3 -I
"""Durable, root-only release-copy authorization. A consumed attempt is not a backup."""
import fcntl
import json
import os
from pathlib import Path
import re
import stat
import sys
import time

STATE = Path('/var/lib/usd-deployer')
LOCK = Path('/run/lock/usd-home-deploy.lock')
SHA = re.compile(r'[0-9a-f]{40}')
MARKER = re.compile(r'([0-9a-f]{40})\.([12])\.json')
ROOT_UID = 0
LIMIT = 3
WINDOW = 86400

class Denied(Exception):
    pass

def require(test, reason='BACKUP_BUDGET_STATE_INVALID'):
    if not test:
        raise Denied(reason)

def fsync_dir(path):
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)

def private(path, directory=False):
    st = path.lstat()
    require(st.st_uid == ROOT_UID and not st.st_mode & 0o077
            and (stat.S_ISDIR(st.st_mode) if directory else
                 stat.S_ISREG(st.st_mode) and st.st_nlink == 1))
    return st

def lock():
    require(os.geteuid() == ROOT_UID and os.environ.get('USD_DEPLOY_LOCK_HELD') == '1')
    st = LOCK.lstat()
    fd = os.fstat(9)
    require(stat.S_ISREG(st.st_mode) and st.st_uid == ROOT_UID and not st.st_mode & 0o022
            and os.readlink('/proc/self/fd/9') == str(LOCK)
            and (st.st_dev, st.st_ino) == (fd.st_dev, fd.st_ino))
    fcntl.flock(9, fcntl.LOCK_EX | fcntl.LOCK_NB)

def canonical(record):
    return json.dumps(record, sort_keys=True, separators=(',', ':'), allow_nan=False).encode('ascii')

def read_record(path, now):
    st = private(path)
    require(0 < st.st_size <= 1024)
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, 'rb') as f:
        seen = os.fstat(f.fileno())
        require((seen.st_dev, seen.st_ino, seen.st_size) == (st.st_dev, st.st_ino, st.st_size))
        raw = f.read(1025)
    record = json.loads(raw)
    match = MARKER.fullmatch(path.name)
    require(type(record) is dict and set(record) == {'version','candidate','previous','schema_pin','attempt','started_at'}
            and match and record['candidate'] == match[1]
            and type(record['attempt']) is int and record['attempt'] == int(match[2])
            and type(record['version']) is int and record['version'] == 1
            and all(type(record[k]) is str and SHA.fullmatch(record[k]) for k in ('candidate','previous','schema_pin'))
            and type(record['started_at']) is int and 0 < record['started_at'] <= now
            and raw == canonical(record))
    return record

def reserve(candidate, previous, pin, reviewed=False, *, now=None):
    """Call only after read-only release checks, while holding the host lock."""
    now = int(time.time()) if now is None else now
    require(all(type(s) is str and SHA.fullmatch(s) for s in (candidate, previous, pin))
            and candidate != previous and type(now) is int and now > 0)
    private(STATE, directory=True)
    require(not os.path.lexists(STATE/'schema-mutation-intent.json'), 'SCHEMA_MUTATION_UNRESOLVED')
    if reviewed:
        require(not os.path.lexists(STATE/'failed-release-sha'), 'QUARANTINED')
    directory = STATE/'backup-copy-attempts'
    if not os.path.lexists(directory):
        directory.mkdir(mode=0o700)
    private(directory, directory=True)
    # A prior process may have crashed after mkdir but before the directory
    # entry itself was durable. Re-sync the parent on every admission.
    fsync_dir(STATE)
    records = {}
    recent = 0
    for path in directory.iterdir():
        record = read_record(path, now)
        records[(record['candidate'], record['attempt'])] = record
        recent += int(record['started_at'] >= now - WINDOW)
    for (sha, number), record in records.items():
        if number == 2:
            first = records.get((sha, 1))
            require(first is not None and
                    all(record[k] == first[k] for k in ('previous','schema_pin'))
                    and record['started_at'] >= first['started_at'])
    first = records.get((candidate, 1))
    if reviewed:
        require(first is not None and (candidate, 2) not in records
                and first['previous'] == previous and first['schema_pin'] == pin,
                'BACKUP_ATTEMPT_CONSUMED')
        attempt = 2
    else:
        require(first is None, 'BACKUP_ATTEMPT_CONSUMED')
        attempt = 1
    require(recent < LIMIT, 'BACKUP_DAILY_BUDGET')
    record = {'version':1,'candidate':candidate,'previous':previous,'schema_pin':pin,
              'attempt':attempt,'started_at':now}
    # Never overwrite, rename away or erase a marker. A crash before full
    # fsync leaves no copy invocation, and any partial file fails closed.
    target = directory/f'{candidate}.{attempt}.json'
    fd = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, 'wb') as f:
        f.write(canonical(record))
        f.flush()
        os.fsync(f.fileno())
    fsync_dir(directory)

def main(argv):
    try:
        require(len(argv) == 5 and argv[1] in ('automatic','reviewed'))
        lock()
        reserve(*argv[2:], reviewed=argv[1]=='reviewed')
    except Denied as exc:
        print(str(exc))
        return 1
    except (OSError, ValueError, UnicodeError, TypeError):
        print('BACKUP_BUDGET_STATE_INVALID')
        return 1
    return 0

if __name__ == '__main__':
    os.umask(0o077)
    sys.exit(main(sys.argv))
