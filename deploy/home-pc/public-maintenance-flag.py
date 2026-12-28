#!/usr/bin/python3 -I
"""Root-only, one-window public maintenance flag. No deployment or SQL action."""
import fcntl
import json
import os
from pathlib import Path
import re
import stat
import sys
import tempfile
import urllib.error
import urllib.request

DIRECTORY=Path('/run/usd-public-maintenance')
LOCK=Path('/run/lock/usd-home-deploy.lock')
NONCE=re.compile(r'[a-zA-Z0-9_-]{16,80}')

class Refused(RuntimeError): pass
def require(value, message):
    if not value: raise Refused(message)

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kw): return None

def request(url):
    opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedirect())
    try: response=opener.open(urllib.request.Request(url,method='GET'),timeout=6)
    except urllib.error.HTTPError as error: response=error
    with response:
        return response.status,response.headers.get('X-USD-Maintenance'),response.read(1025)

def status():
    code,flag,body=request('http://127.0.0.1:18080/usd-maintenance-status')
    if code==204 and flag=='idle':return 'idle'
    if code==503 and flag=='planned':
        try:
            if json.loads(body)=={'state':'updating'}:return 'planned'
        except ValueError:pass
    return 'unknown'

def ready():
    return request('http://127.0.0.1:13000/prisma/ready')[0]==204

def public_ready():
    return request('http://127.0.0.1:18080/usd-maintenance-ready')[0]==204

def check_dir(directory,uid=0):
    st=directory.lstat()
    require(stat.S_ISDIR(st.st_mode) and st.st_uid==uid and stat.S_IMODE(st.st_mode)==0o755 and directory.resolve()==directory,'UNTRUSTED_FLAG_DIRECTORY')

def sync_dir(directory):
    fd=os.open(directory,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:os.fsync(fd)
    finally:os.close(fd)

def create_marker(path,nonce):
    fd,temp=tempfile.mkstemp(prefix='.marker-',dir=path.parent)
    try:
        with os.fdopen(fd,'wb') as stream:
            stream.write(nonce.encode('ascii')+b'\n');stream.flush();os.fsync(stream.fileno())
        # Publish only a fully fsynced marker, without overwriting any inode.
        os.link(temp,path,follow_symlinks=False)
    finally:Path(temp).unlink(missing_ok=True)
    sync_dir(path.parent)

def read_marker(path,uid=0):
    st=path.lstat()
    require(stat.S_ISREG(st.st_mode) and st.st_uid==uid and stat.S_IMODE(st.st_mode)==0o600 and st.st_nlink==1 and st.st_size<=81,'UNTRUSTED_FLAG_FILE')
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW)
    with os.fdopen(fd,'rb') as stream:
        opened=os.fstat(stream.fileno())
        require((st.st_dev,st.st_ino)==(opened.st_dev,opened.st_ino),'FLAG_FILE_CHANGED')
        raw=stream.read(82)
    require(raw.endswith(b'\n') and NONCE.fullmatch(raw[:-1].decode('ascii')),'INVALID_FLAG_FILE')
    return raw[:-1].decode('ascii')

def begin(directory,nonce,probe=status,uid=0,local_ready=ready,proxy_ready=public_ready):
    check_dir(directory,uid);path=directory/'active'
    require(NONCE.fullmatch(nonce) and not os.path.lexists(path),'FLAG_ALREADY_ACTIVE_OR_INVALID')
    require(probe()=='idle' and local_ready() is True and proxy_ready() is True,'FRONTEND_MAINTENANCE_PROTOCOL_UNAVAILABLE')
    create_marker(path,nonce)
    try:require(probe()=='planned','FRONTEND_FLAG_NOT_OBSERVED')
    except BaseException:
        # Only undo the marker just created in this root-owned directory,
        # before any callers may stop writers.
        require(read_marker(path,uid)==nonce,'FLAG_SCOPE_CHANGED')
        path.unlink();sync_dir(directory);raise

def clear(directory,nonce,local_ready=ready,probe=status,proxy_ready=public_ready,uid=0):
    check_dir(directory,uid);path=directory/'active'
    require(NONCE.fullmatch(nonce) and read_marker(path,uid)==nonce,'FLAG_SCOPE_CHANGED')
    require(local_ready() is True,'API_NOT_READY')
    path.unlink();sync_dir(directory)
    try:require(probe()=='idle' and proxy_ready() is True,'PUBLIC_READINESS_UNVERIFIED')
    except BaseException:
        # Reestablish the same marker on failed recovery proof, never claim
        # that a service is ready because the flag alone was removed.
        create_marker(path,nonce);raise

def check_lock():
    require(os.geteuid()==0 and sys.flags.isolated==1 and os.environ.get('USD_DEPLOY_LOCK_HELD')=='1','ROOT_DEPLOY_LOCK_REQUIRED')
    st=LOCK.lstat();fd=os.fstat(9)
    require(stat.S_ISREG(st.st_mode) and st.st_uid==0 and not st.st_mode&0o022 and (st.st_dev,st.st_ino)==(fd.st_dev,fd.st_ino) and os.readlink('/proc/self/fd/9')==str(LOCK),'UNTRUSTED_DEPLOY_LOCK')
    fcntl.flock(9,fcntl.LOCK_EX|fcntl.LOCK_NB)

def main(argv):
    require(len(argv)==2 and argv[0] in ('begin','clear') and NONCE.fullmatch(argv[1]),'USAGE: begin|clear NONCE')
    check_lock();os.umask(0o077)
    (begin if argv[0]=='begin' else clear)(DIRECTORY,argv[1])
    print('PUBLIC_MAINTENANCE_'+('ACTIVE' if argv[0]=='begin' else 'CLEARED'))

if __name__=='__main__':
    try:main(sys.argv[1:])
    except (Refused,OSError,ValueError,TypeError):
        print('Public maintenance flag refused; verify exact scope and readiness',file=sys.stderr);sys.exit(1)
