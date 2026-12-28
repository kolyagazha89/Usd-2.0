#!/usr/bin/env python3
"""Retention for verified *local* release-media copies; dry-run unless explicitly authorized.

No PostgreSQL, paired coordinated archives, S3, or unsealed legacy copies are touched.
"""
import argparse
import contextlib
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import time

MOUNT=Path("/srv/usd-s3")
DEST=MOUNT/"backups"/"rustfs"
MANIFESTS=MOUNT/"backups"/"rustfs-manifests"
LOCK=Path("/run/lock/usd-home-deploy.lock")
POLICY=Path("/etc/usd-deployer/local-media-retention.json")
GUARD=Path("/var/lib/usd-deployer/schema-mutation-intent.json")
MOUNTINFO=Path("/proc/self/mountinfo")
LABEL=re.compile(r"media[0-9a-f]{40}[0-9]{8}T[0-9]{6}Z[0-9]{1,14}")
POLICY_BODY={"version":1,"allow_delete_verified_local_duplicates":True,
             "keep_newest_per_group":2,"minimum_age_days":7,
             "max_delete_count":20,"max_delete_bytes":20*1024**3}
ROOT_UID=0
MAX_MANIFESTS=4096
MAX_ENTRIES=250000

def require(ok, message):
    if not ok: raise RuntimeError(message)

def canonical(value):
    return json.dumps(value,sort_keys=True,separators=(",",":"),ensure_ascii=True).encode()

def sha(value):
    return hashlib.sha256(canonical(value)).hexdigest()

def private_dir(path, device):
    st=path.lstat()
    require(stat.S_ISDIR(st.st_mode) and st.st_uid==ROOT_UID and not st.st_mode&0o077
            and st.st_dev==device,"untrusted private directory")
    return st

def trusted_file(path, device):
    st=path.lstat()
    require(stat.S_ISREG(st.st_mode) and st.st_uid==ROOT_UID and st.st_nlink==1
            and not st.st_mode&0o077 and st.st_dev==device,"untrusted private file")
    return st

def mount_device():
    require(os.geteuid()==ROOT_UID,"root required")
    require(MOUNT.resolve()==MOUNT and MOUNT.is_mount() and
            subprocess.check_output(["findmnt","-n","-o","SOURCE","--mountpoint",str(MOUNT)],
                                    text=True).strip()=="/dev/sdb1","second disk identity mismatch")
    device=MOUNT.stat().st_dev
    for p in (MOUNT/"backups",DEST):
        s=p.lstat()
        require(stat.S_ISDIR(s.st_mode) and s.st_uid==ROOT_UID and not s.st_mode&0o022
                and s.st_dev==device,"untrusted backup path")
    private_dir(DEST,device)
    assert_managed_roots()
    return device

@contextlib.contextmanager
def locked():
    # The release builder inherits fd 9; flock on the same description does not
    # release the parent's lock when our descriptor closes.
    st=LOCK.lstat()
    require(stat.S_ISREG(st.st_mode) and st.st_uid==ROOT_UID and not st.st_mode&0o022
            and st.st_nlink==1,"untrusted deployment lock")
    fd=None
    try:
        try:
            s=os.fstat(9)
            if (s.st_dev,s.st_ino)==(st.st_dev,st.st_ino): fd=os.dup(9)
        except OSError: pass
        if fd is None: fd=os.open(LOCK,os.O_RDONLY|os.O_NOFOLLOW)
        s=os.fstat(fd)
        require((s.st_dev,s.st_ino)==(st.st_dev,st.st_ino),"deployment lock changed")
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        yield
    finally:
        if fd is not None: os.close(fd)

def file_hash(path, expected):
    digest=hashlib.sha256()
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW)
    with os.fdopen(fd,"rb") as stream:
        require(os.fstat(stream.fileno())==expected,"file changed before hash")
        for chunk in iter(lambda:stream.read(1024*1024),b""): digest.update(chunk)
        actual=os.fstat(stream.fileno())
        require((actual.st_ino,actual.st_dev,actual.st_size,actual.st_mtime_ns,actual.st_ctime_ns)==
                (expected.st_ino,expected.st_dev,expected.st_size,expected.st_mtime_ns,expected.st_ctime_ns),
                "file changed while hashing")
    return digest.hexdigest()

def mount_entries():
    # st_dev and ismount miss same-device bind mounts. Inspect actual kernel
    # namespace, including escaped spaces/backslashes in mountpoint names.
    entries=[]
    def absolute_path(raw):
        # Linux mountinfo encodes only these four characters. Reject
        # unknown escapes and paths that pathlib would silently normalize.
        require(re.fullmatch(r"(?:[^\\]|\\(?:040|011|012|134))*",raw),"untrusted mountpoint escape")
        path=re.sub(r"\\([0-7]{3})",lambda m:chr(int(m.group(1),8)),raw)
        require(path=="/" or (path.startswith("/") and
                all(x not in ("",".","..") for x in path[1:].split("/"))),
                "untrusted mountpoint")
        return Path(path)
    for line in MOUNTINFO.read_text().splitlines():
        require(line.count(" - ")==1,"untrusted mount inventory")
        left,right=line.split(" - ")
        rows=left.split(" "); filesystem=right.split(" ")
        require(len(rows)>=6 and len(filesystem)==3 and all(rows) and all(filesystem)
                and re.fullmatch(r"[0-9]+",rows[0]) and re.fullmatch(r"[0-9]+",rows[1])
                and re.fullmatch(r"[0-9]+:[0-9]+",rows[2]),"untrusted mount inventory")
        target=absolute_path(rows[4])
        # Docker's nsfs network namespace bind mounts have a kernel token
        # as root, not a path. Retain the entry for nested mount checks;
        # it cannot satisfy the dedicated HDD or managed-root assertions.
        if filesystem[0]=="nsfs" and re.fullmatch(r"net:\[[1-9][0-9]*\]",rows[3]):
            root=Path(rows[3])
        else:
            root=absolute_path(rows[3])
        entries.append((target,root,rows[2]))
    require(any(target==Path("/") for target,_,_ in entries),"missing root mount inventory")
    return entries

def assert_managed_roots():
    entries=mount_entries()
    hdd=[(root,dev) for target,root,dev in entries if target==MOUNT]
    require(hdd and len(set(hdd))==1 and hdd[0][0]==Path("/"),"unexpected backup disk mount root")
    for target,root,dev in entries:
        if target in (MOUNT/"backups",DEST,MANIFESTS):
            require(root==Path("/")/target.relative_to(MOUNT) and dev==hdd[0][1],
                    "managed backup path is an unexpected mount alias")

def assert_no_mounts(path, include_root=True):
    require(not any((include_root and m==path) or path in m.parents for m,_,_ in mount_entries()),
            "nested or bound mount under snapshot path")

def inventory(path,device):
    assert_no_mounts(path)
    root=private_dir(path,device)
    entries=[]
    size=0
    def scan(directory):
        nonlocal size
        for p in sorted(directory.iterdir()):
            st=p.lstat()
            require(st.st_dev==device and st.st_uid==ROOT_UID and not st.st_mode&0o022,
                    "unsafe snapshot entry")
            require(len(entries)<MAX_ENTRIES,"snapshot inventory limit")
            item={"path":p.relative_to(path).as_posix(),"mode":stat.S_IMODE(st.st_mode),
                  "uid":st.st_uid,"gid":st.st_gid,
                  "xattrs":{n:os.getxattr(p,n,follow_symlinks=False).hex()
                            for n in sorted(os.listxattr(p,follow_symlinks=False))}}
            if stat.S_ISDIR(st.st_mode):
                item["kind"]="dir"; entries.append(item); scan(p)
            else:
                require(stat.S_ISREG(st.st_mode) and st.st_nlink==1,"unsupported snapshot entry")
                item.update(kind="file",size=st.st_size,mtime_ns=st.st_mtime_ns,
                            sha256=file_hash(p,st)); entries.append(item); size+=st.st_size
    scan(path)
    require(any(e["kind"]=="file" for e in entries),"empty snapshot")
    assert_no_mounts(path)
    root2=path.lstat()
    require((root.st_dev,root.st_ino,root.st_ctime_ns)==(root2.st_dev,root2.st_ino,root2.st_ctime_ns),
            "snapshot changed")
    root_metadata={"mode":stat.S_IMODE(root.st_mode),"uid":root.st_uid,"gid":root.st_gid,
                   "xattrs":{n:os.getxattr(path,n,follow_symlinks=False).hex()
                             for n in sorted(os.listxattr(path,follow_symlinks=False))}}
    return {"fingerprint":sha({"root":root_metadata,"entries":entries}),"bytes":size,"entries":len(entries),
            "inode":root.st_ino,"ctime_ns":root.st_ctime_ns}

def sync_dir(path):
    fd=os.open(path,os.O_DIRECTORY|os.O_RDONLY|os.O_NOFOLLOW)
    try: os.fsync(fd)
    finally: os.close(fd)

def seal(label):
    """Only invoked after the original copy/checksum gate succeeds under lock."""
    if not LABEL.fullmatch(label):
        return  # Noncanonical and manual legacy labels remain unsealed.
    device=mount_device()
    assert_no_mounts(DEST,include_root=False)
    assert_no_mounts(MANIFESTS,include_root=False)
    MANIFESTS.mkdir(mode=0o700,exist_ok=True)
    private_dir(MANIFESTS,device)
    evidence=inventory(DEST/label,device)
    receipt={"version":1,"label":label,"verified_at":int(time.time()),**evidence}
    tmp=MANIFESTS/("."+label+".pending")
    final=MANIFESTS/(label+".json")
    require(not final.exists() and not final.is_symlink(),"receipt already exists")
    fd=os.open(tmp,os.O_CREAT|os.O_EXCL|os.O_WRONLY|os.O_NOFOLLOW,0o600)
    with os.fdopen(fd,"wb") as stream:
        stream.write(canonical(receipt)); stream.flush(); os.fsync(stream.fileno())
    # Hard link succeeds only when the final name is absent.
    os.link(tmp,final,follow_symlinks=False); tmp.unlink()
    sync_dir(MANIFESTS)

def read_receipt(path,device,now,verify=True):
    st=trusted_file(path,device)
    require(st.st_size<4096,"oversized receipt")
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW)
    with os.fdopen(fd,"rb") as stream:
        require(os.fstat(stream.fileno())==st,"receipt changed")
        value=json.load(stream)
    keys={"version","label","verified_at","fingerprint","bytes","entries","inode","ctime_ns"}
    require(type(value)==dict and set(value)==keys and value["version"]==1
            and LABEL.fullmatch(value["label"]) and path.name==value["label"]+".json"
            and re.fullmatch(r"[a-f0-9]{64}",value["fingerprint"])
            and all(type(value[k])==int and value[k]>0 for k in
                    ("verified_at","bytes","entries","inode","ctime_ns"))
            and value["verified_at"]<=now,"invalid receipt")
    evidence={k:value[k] for k in ("fingerprint","bytes","entries","inode","ctime_ns")}
    if verify:
        require(inventory(DEST/value["label"],device)==evidence,"snapshot differs from receipt")
    else:
        root=private_dir(DEST/value["label"],device)
        require((root.st_ino,root.st_ctime_ns)==(value["inode"],value["ctime_ns"]),"snapshot root changed")
    return value

def plan(device,now):
    # systemd ReadWritePaths may mount the exact managed root; nested mounts
    # (including candidates/receipt files themselves) are never permitted.
    assert_no_mounts(DEST,include_root=False)
    assert_no_mounts(MANIFESTS,include_root=False)
    if not MANIFESTS.exists() and not MANIFESTS.is_symlink():
        return [],sum(1 for _ in DEST.iterdir()),0
    private_dir(MANIFESTS,device)
    paths=sorted(MANIFESTS.glob("*.json"))
    require(len(paths)<=MAX_MANIFESTS,"receipt inventory limit")
    groups={}; invalid=0; sealed=set()
    for path in paths:
        try:
            rec=read_receipt(path,device,now,verify=False)
            groups.setdefault(rec["fingerprint"],[]).append(rec); sealed.add(rec["label"])
        except (OSError,ValueError,TypeError,RuntimeError):
            invalid+=1
    # An invalid receipt may be a race, corruption or crash; no deletion until
    # an operator reviews it. Unknown/unsealed directories are *never* candidates.
    unknown=sum(1 for p in DEST.iterdir() if p.name not in sealed)
    candidates=[]; total=0
    for group in groups.values():
        group.sort(key=lambda r:(r["verified_at"],r["label"]),reverse=True)
        for rec in group[2:]:
            if now-rec["verified_at"]<7*86400: continue
            if len(candidates)>=20 or total+rec["bytes"]>20*1024**3: continue
            try:
                for r in [rec,*group[:2]]:
                    require(read_receipt(MANIFESTS/(r["label"]+".json"),device,now)==r,"candidate or keeper changed")
            except (OSError,ValueError,TypeError,RuntimeError):
                invalid+=1; continue
            candidates.append((rec,group[:2]));total+=rec["bytes"]
    return candidates,unknown,invalid

def authorized():
    st=trusted_file(POLICY,POLICY.parent.stat().st_dev)
    require(POLICY.parent.resolve()==POLICY.parent and POLICY.parent.stat().st_uid==ROOT_UID
            and not POLICY.parent.stat().st_mode&0o022,"untrusted policy directory")
    require(st.st_size<4096,"oversized policy")
    with os.fdopen(os.open(POLICY,os.O_RDONLY|os.O_NOFOLLOW),"rb") as stream:
        require(os.fstat(stream.fileno())==st and json.load(stream)==POLICY_BODY,"invalid explicit retention policy")

def review_legacy(labels):
    """Review-only: equality cannot demonstrate a completed historic backup."""
    require(len(set(labels))==len(labels) and all(LABEL.fullmatch(n) for n in labels),
            "invalid or repeated snapshot labels")
    with locked():
        device=mount_device()
        proofs=[inventory(DEST/n,device) for n in labels]
        same=len({p["fingerprint"] for p in proofs})==1
        print(json.dumps({"mode":"legacy-review-only","labels":labels,
                          "exact_stored_tree_equality":same,"proofs":proofs,
                          "deletion_authorized":False,
                          "requires_independent_restore_review":True},sort_keys=True))
        require(same,"legacy snapshot content or stored metadata differs")

def utc_day(now):
    return time.strftime("%Y%m%d",time.gmtime(now))

def reserve_daily_pass(device, now):
    # Spend the entire daily allowance before deleting anything. Never retry a
    # partially completed pass automatically, including after a service crash.
    # UTC day marker is durable and root-private, distinct from *.json receipts.
    private_dir(MANIFESTS,device)
    day=utc_day(now)
    marker=MANIFESTS/(".rotation-spent-"+day)
    fd=os.open(marker,os.O_CREAT|os.O_EXCL|os.O_WRONLY|os.O_NOFOLLOW,0o600)
    with os.fdopen(fd,"wb") as stream:
        stream.write(canonical({"version":1,"utc_day":day}));stream.flush();os.fsync(stream.fileno())
    sync_dir(MANIFESTS)
    return day

def rotate(apply=False):
    with locked():
        device=mount_device();now=int(time.time())
        if apply:
            authorized()
            require(not os.path.lexists(GUARD),"unresolved schema mutation guard; retention refused")
        candidates,unknown,invalid=plan(device,now)
        print(json.dumps({"mode":"apply" if apply else "dry-run","unknown_retained":unknown,
                          "invalid_receipts":invalid,"candidate_count":len(candidates),
                          "candidate_bytes":sum(rec["bytes"] for rec,_ in candidates),
                          "disk_free_bytes":shutil.disk_usage(MOUNT).free,
                          "candidates":[rec["label"] for rec,_ in candidates]},sort_keys=True))
        if not apply: return
        require(invalid==0,"invalid receipts; deletion refused")
        require(shutil.rmtree.avoids_symlink_attacks,"safe recursive deletion unavailable")
        day=reserve_daily_pass(device,int(time.time())) if candidates else None
        for rec,keepers in candidates:
            # Fresh independent verification of both retained copies before
            # every removal, and an exact victim recheck. Same-disk redundancy
            # is NOT evidence of a separate physical recovery point.
            for keep in keepers:
                require(read_receipt(MANIFESTS/(keep["label"]+".json"),device,now)==keep,
                        "retained copy changed")
            victim=DEST/rec["label"]
            receipt=MANIFESTS/(rec["label"]+".json")
            require(read_receipt(receipt,device,now)==rec,"candidate changed")
            quarantine=DEST/(".retiring-"+rec["label"])
            require(not quarantine.exists() and not quarantine.is_symlink(),"retirement path exists")
            require(utc_day(int(time.time()))==day,"UTC day changed; further retirement refused")
            assert_no_mounts(victim)
            os.rename(victim,quarantine); sync_dir(DEST)
            # If interrupted, the private quarantine and receipt remain
            # visible to review. Subsequent runs refuse the invalid receipt.
            require(quarantine.lstat().st_ino==rec["inode"],"retired inode changed")
            assert_no_mounts(quarantine)
            shutil.rmtree(quarantine);sync_dir(DEST)
            receipt.unlink();sync_dir(MANIFESTS)
            print("removed verified duplicate "+rec["label"],flush=True)

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply",action="store_true",help="requires explicitly reviewed root-only policy")
    parser.add_argument("--review-legacy",nargs=3,metavar=("VICTIM","KEEP1","KEEP2"),help="read-only exact tree and metadata comparison; never deletes")
    args=parser.parse_args()
    try:
        require(not (args.apply and args.review_legacy),"legacy review cannot apply")
        if args.review_legacy: review_legacy(args.review_legacy)
        else: rotate(args.apply)
    except (OSError,ValueError,TypeError,RuntimeError,subprocess.CalledProcessError) as error:
        print("BLOCK: "+str(error),file=sys.stderr);sys.exit(1)
