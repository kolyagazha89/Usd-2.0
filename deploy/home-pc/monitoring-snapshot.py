#!/usr/bin/env python3
"""Root-only, read-only host collector. Exports strictly allowlisted operational data."""
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import tempfile
from datetime import datetime, timezone

OUT = Path('/var/lib/usd-monitoring')
RECEIPT = Path('/var/lib/usd-deployer/daily-backup-last-success.json')
DOCKER = ['docker', '--host', 'unix:///var/run/docker.sock']
NAMES = {'usd-home-api-1': 'api', 'usd-home-db-1': 'db',
         'usd-home-frontend-1': 'frontend', 'usd-s3-rustfs-1': 'rustfs',
         'usd-home-caddy-1': 'caddy'}
UNITS = {'B':1,'kB':1000,'KB':1000,'MB':1000**2,'GB':1000**3,'TB':1000**4,
         'KiB':1024,'MiB':1024**2,'GiB':1024**3,'TiB':1024**4}

def bytes_value(raw):
    match = re.fullmatch(r'\s*(\d+(?:\.\d+)?)\s*([A-Za-z]+)\s*', str(raw))
    if not match or match[2] not in UNITS:
        return None
    result = int(float(match[1]) * UNITS[match[2]])
    return result if 0 <= result < 2**53 else None

def trusted_json(path):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, 'rb') as stream:
        info = os.fstat(stream.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_uid != 0 or info.st_mode & 0o077:
            raise ValueError('Untrusted private receipt')
        raw = stream.read(16385)
        if len(raw) > 16384:
            raise ValueError('Oversized receipt')
        return json.loads(raw)

def backup_receipt(path=RECEIPT):
    try:
        row = trusted_json(path)
        # This receipt is committed only after the actual daily full restore and remote verification.
        if row.get('version') != 1 or row.get('postgres_major') != 18:
            return None
        if not all(re.fullmatch(r'[a-f0-9]{64}', str(row.get(k,''))) for k in ('database_sha256','media_inventory_sha256')):
            return None
        revision = row.get('revision')
        when = row.get('completed_at')
        if not isinstance(revision,str) or not re.fullmatch(r'[a-f0-9]{40}',revision):
            return None
        if not isinstance(when,str):
            return None
        completed = datetime.fromisoformat(when)
        if completed.tzinfo is None or completed > datetime.now(timezone.utc):
            return None
        return {'completedAt': completed.isoformat(), 'revision': revision}
    except (OSError,ValueError,TypeError,AttributeError):
        return None

def command(args):
    # No inherited DOCKER_HOST/contexts or arbitrary command strings.
    return subprocess.run(DOCKER + args, check=True, capture_output=True, text=True,
                          timeout=15, env={'PATH':'/usr/bin:/bin','HOME':'/root','LANG':'C' }).stdout

def disk(name,path):
    try:
        s = os.statvfs(path)
        return {'name':name,'total':s.f_blocks*s.f_frsize,'available':s.f_bavail*s.f_frsize}
    except OSError:
        return None

def services():
    try:
        raw = command(['ps','-a','--format','{{.Names}}'])
        names = [name for name in raw.splitlines() if name in NAMES]
    except (OSError,subprocess.SubprocessError):
        return []
    if not names:
        return []
    try:
        stats = {row['Name']:row for row in map(json.loads,command(['stats','--no-stream','--format','{{json .}}',*names]).splitlines()) if row.get('Name') in NAMES}
    except (OSError,subprocess.SubprocessError,ValueError,KeyError):
        stats = {}
    result = []
    for name in names:
        try:
            # Only these fields are requested: never inspect environment, mounts or credentials.
            state,restarts,limit = command(['inspect','--format','{{.State.Status}} {{.RestartCount}} {{.HostConfig.Memory}}',name]).strip().split()
            if state not in ('running','exited','restarting','paused','created','dead'):
                continue
            row = stats.get(name,{})
            cpu = str(row.get('CPUPerc','')).rstrip('%')
            cpu = float(cpu) if re.fullmatch(r'\d+(?:\.\d+)?',cpu) else None
            memory = bytes_value(str(row.get('MemUsage','')).split('/')[0])
            result.append({'name':NAMES[name],'state':state,'restarts':int(restarts),
                           'cpuPercent':cpu,'memoryUsed':memory,'memoryLimit':int(limit) or None})
        except (OSError,subprocess.SubprocessError,ValueError,TypeError):
            continue
    return result

def write_report(directory,report):
    if directory.is_symlink() or not directory.is_dir():
        raise ValueError('Monitoring directory must be precreated')
    info = directory.stat()
    if info.st_uid != 0 or info.st_mode & 0o022:
        raise ValueError('Monitoring directory must be root-controlled')
    fd, name = tempfile.mkstemp(prefix='.snapshot-',dir=directory)
    try:
        with os.fdopen(fd,'w') as stream:
            json.dump(report,stream,ensure_ascii=False,allow_nan=False)
            stream.flush()
            os.fsync(stream.fileno())
            os.fchmod(stream.fileno(),0o644)
        os.replace(name,directory/'status.json')
    finally:
        if os.path.exists(name):
            os.unlink(name)

def main():
    if os.geteuid() != 0:
        raise SystemExit('Run as root')
    disks = [disk('Ubuntu','/')]
    try:
        docker_root = command(['info','--format','{{.DockerRootDir}}']).strip()
        if docker_root.startswith('/'):
            disks.append(disk('Docker',docker_root))
    except (OSError,subprocess.SubprocessError):
        pass
    if os.path.ismount('/srv/usd-s3'):
        disks.append(disk('RustFS','/srv/usd-s3'))
    service_rows = services()
    write_report(OUT,{'version':1,'sampledAt':datetime.now(timezone.utc).isoformat(),
                      'disks':[d for d in disks if d], 'services':service_rows,
                      'backup':backup_receipt()})

if __name__ == '__main__':
    main()
