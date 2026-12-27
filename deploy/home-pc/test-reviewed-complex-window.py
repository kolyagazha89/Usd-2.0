#!/usr/bin/env python3
"""Lifecycle regressions and optional real native PG18 disposable fixture."""
import ctypes
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

P = Path(__file__).parent
def load(name):
    spec = importlib.util.spec_from_file_location(name, P / (name + ".py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod
w=load("reviewed-complex-window")
p=load("reviewed-complex-plan")
PLAN={"transition":"fixture", "old":"a"*40, "new":"b"*40}
PROFILE="c"*64
def permit(nonce="a"*32):
    return {"version":1,"purpose":w.PURPOSE,"nonce":nonce,"plan_sha":w.digest(PLAN),
            "profile_sha":PROFILE,"backup_policy":"disposable-fixture","not_before":1,
            "expires":1000,"window_seconds":60}
BASE={"plan_sha":w.digest(PLAN),"db":"1"*64,"history":"2"*64,"rows":"3"*64,"images":"4"*64}

class Adapter:
    mode="disposable-fixture"
    def __init__(self, fail=""): self.fail=fail; self.steps=[]
    def record(self, name):
        self.steps.append(name)
        if self.fail==name: raise RuntimeError(name)
        return True
    def preflight(self,*args): self.record("preflight");return dict(BASE)
    def revalidate_baseline(self,*args): return self.record("baseline")
    def quiesce(self,*args): self.record("quiesce")
    def backup_and_rehearse(self,plan,baseline,permit,profile):
        self.record("backup")
        return {"nonce":permit["nonce"],"baseline_sha":w.digest(baseline),"profile_sha":profile,
                "archive":"a"*64,"media":"b"*64,"restore":"d"*64,"writers_quiesced":True,
                "backup_verified":True,"restore_verified":True,"rollback_verified":True}
    def revalidate_for_mutation(self,*args): return self.record("revalidate")
    def apply(self,*args): self.record("apply")
    def verify_database(self,*args): return self.record("verify")
    def promote_pin(self,*args): self.record("pin")
    def resume_compatible_old(self,*args): return self.record("old")
    def release_and_accept(self,*args): return self.record("release")
    def resume_original(self,*args): return self.record("resume_original")

class Lifecycle(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.path=Path(self.temp.name)
    def tearDown(self): self.temp.cleanup()
    def execute(self,adapter,approval=None,verify=lambda p:True,**kwargs):
        return w.execute(PLAN,approval or permit(),PROFILE,adapter,w.Journal(self.path),verify,
                         clock=lambda:100,monotonic=lambda:0,**kwargs)
    def test_denial_no_backup_or_quiesce(self):
        a=Adapter()
        with self.assertRaises(w.Refused):self.execute(a,verify=lambda p:False)
        self.assertEqual(a.steps,[])
        with self.assertRaises(w.Refused):self.execute(a,dict(permit(),plan_sha="0"*64))
        self.assertEqual(a.steps,[])
    def test_lab_unready_before_downtime(self):
        a=Adapter("preflight")
        with self.assertRaises(RuntimeError):self.execute(a)
        self.assertEqual(a.steps,["preflight"])
        self.assertFalse((self.path/"active.json").exists())
    def test_safe_abort_and_no_replay(self):
        for i,phase in enumerate(("quiesce","backup","revalidate")):
            a=Adapter(phase); approval=permit(str(i)*32)
            with self.assertRaises(RuntimeError):self.execute(a,approval)
            self.assertEqual(a.steps[-1],"resume_original")
            self.assertNotIn("apply",a.steps)
            self.assertFalse((self.path/"active.json").exists())
            with self.assertRaises(FileExistsError):self.execute(Adapter(),approval)
    def test_post_mutation_guard_survives_failure_and_blocks_new_nonce(self):
        a=Adapter("apply")
        with self.assertRaises(RuntimeError): self.execute(a)
        self.assertEqual(json.loads((self.path/"active.json").read_text())["phase"],"RECOVERY_REQUIRED")
        self.assertNotIn("resume_original",a.steps)
        b=Adapter()
        with self.assertRaises(w.Refused): self.execute(b,permit("b"*32))
        self.assertEqual(b.steps,[])
    def test_app_failure_keeps_guard(self):
        a=Adapter("release")
        with self.assertRaises(RuntimeError):self.execute(a)
        self.assertTrue((self.path/"active.json").exists())
    def test_success_exact_order_and_consumed_nonce(self):
        a=Adapter()
        self.assertEqual(self.execute(a),"APP_ACCEPTED")
        self.assertEqual(a.steps,["preflight","baseline","quiesce","backup","revalidate","apply","verify","pin","old","release"])
        self.assertFalse((self.path/"active.json").exists())
        self.assertEqual(json.loads((self.path/("completed-"+permit()["nonce"]+".json")).read_text())["phase"],"APP_ACCEPTED")
    def test_no_production_adapter(self):
        a=Adapter();a.mode="production"
        with self.assertRaises(w.Refused): self.execute(a)
        self.assertEqual(a.steps,[])
    def test_bad_evidence_never_applies(self):
        a=Adapter()
        original=a.backup_and_rehearse
        a.backup_and_rehearse=lambda *args:dict(original(*args),restore_verified=False)
        with self.assertRaises(w.Refused):self.execute(a)
        self.assertEqual(a.steps[-1],"resume_original")
        self.assertNotIn("apply",a.steps)

# Native PG18 proof: two disposable databases on a loopback-only test cluster.
# This is a semantic fixture snapshot, not an actual pg_dump/RustFS host backup.
class PG:
    def __init__(self,path):
        self.path=path
        self.lib=ctypes.CDLL("libpq.so.5")
        for n,args,restype in (
            ("PQconnectdb",[ctypes.c_char_p],ctypes.c_void_p),
            ("PQstatus",[ctypes.c_void_p],ctypes.c_int),
            ("PQexec",[ctypes.c_void_p,ctypes.c_char_p],ctypes.c_void_p),
            ("PQresultStatus",[ctypes.c_void_p],ctypes.c_int),
            ("PQntuples",[ctypes.c_void_p],ctypes.c_int),
            ("PQnfields",[ctypes.c_void_p],ctypes.c_int),
            ("PQgetvalue",[ctypes.c_void_p,ctypes.c_int,ctypes.c_int],ctypes.c_char_p),
            ("PQerrorMessage",[ctypes.c_void_p],ctypes.c_char_p),
            ("PQclear",[ctypes.c_void_p],None),
            ("PQfinish",[ctypes.c_void_p],None)):
            f=getattr(self.lib,n); f.argtypes=args;f.restype=restype
    def query(self,db,sql):
        c=self.lib.PQconnectdb(f"host=127.0.0.1 port={self.path} dbname={db}".encode())
        try:
            if self.lib.PQstatus(c)!=0: raise RuntimeError(self.lib.PQerrorMessage(c))
            r=self.lib.PQexec(c,sql.encode())
            try:
                if self.lib.PQresultStatus(r) not in (1,2): raise RuntimeError(self.lib.PQerrorMessage(c))
                return [[self.lib.PQgetvalue(r,i,j).decode() for j in range(self.lib.PQnfields(r))]
                        for i in range(self.lib.PQntuples(r))]
            finally:self.lib.PQclear(r)
        finally:self.lib.PQfinish(c)

SQL="""ALTER TABLE item ADD COLUMN normalized text;
UPDATE item SET normalized=lower(label);
CREATE FUNCTION fixture_normalize() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.normalized=lower(NEW.label); RETURN NEW; END $$;
CREATE TRIGGER item_normalize BEFORE INSERT OR UPDATE ON item FOR EACH ROW EXECUTE FUNCTION fixture_normalize();
INSERT INTO history VALUES('complex');"""

@unittest.skipUnless(os.environ.get("USD_PG18_NATIVE"), "native PG18 fixture binaries not supplied")
class NativePG18(unittest.TestCase):
    def test_real_complex_migration_and_semantic_rehearsal(self):
        native=Path(os.environ["USD_PG18_NATIVE"]).resolve()
        with tempfile.TemporaryDirectory(prefix="usd-complex-fixture-") as tmp:
            root=Path(tmp);data=root/"db";sock=root/"socket";sock.mkdir(mode=0o700)
            env=dict(os.environ,LD_LIBRARY_PATH=str(native/"lib"))
            def run(name,*args):
                subprocess.run([str(native/"bin"/name),*map(str,args)],env=env,check=True,
                               stdout=subprocess.DEVNULL,stderr=subprocess.PIPE,timeout=60)
            run("initdb","-D",data,"-L",native/"share"/"postgresql","--no-locale","--encoding=UTF8","-A","trust")
            try: run("pg_ctl","-D",data,"-l",root/"postgres.log","-o","-h 127.0.0.1 -p 55463 -c unix_socket_directories=''", "-w","start")
            except BaseException:
                print((root/"postgres.log").read_text()); raise
            try:
                pg=PG(55463)
                self.assertTrue(pg.query("postgres","SHOW server_version")[0][0].startswith("18."))
                for db in ("source","lab"):
                    pg.query("postgres","CREATE DATABASE "+db)
                    pg.query(db,"CREATE TABLE item(id int PRIMARY KEY,label text); CREATE TABLE history(name text PRIMARY KEY); INSERT INTO history VALUES('baseline')")
                pg.query("source","INSERT INTO item VALUES(1,'HeLLo'),(2,'World')")
                class Real(Adapter):
                    def __init__(self):super().__init__();self.quiet=False
                    def read_baseline(self):
                        identity=pg.query("source","SELECT system_identifier::text FROM pg_control_system()")
                        return dict(BASE,db=w.digest(identity),history=w.digest(pg.query("source","SELECT name FROM history ORDER BY name")),
                                    rows=w.digest(pg.query("source","SELECT id,label FROM item ORDER BY id")))
                    def preflight(self,*args):self.record("preflight");return self.read_baseline()
                    def revalidate_baseline(self,plan,baseline):return self.read_baseline()==baseline
                    def quiesce(self,*a):super().quiesce(*a);self.quiet=True
                    def backup_and_rehearse(self,*args):
                        assert self.quiet
                        proof=super().backup_and_rehearse(*args)
                        rows=pg.query("source","SELECT id,label FROM item ORDER BY id")
                        archive=json.dumps(rows).encode();(root/"fixture.json").write_bytes(archive)
                        # Independent lab reconstruction of this fixture's exact row snapshot.
                        for id,label in json.loads((root/"fixture.json").read_bytes()):
                            assert label.isalpha() and id.isdecimal()
                            pg.query("lab",f"INSERT INTO item VALUES({id},'{label}')")
                        pg.query("lab",SQL)
                        assert pg.query("lab","SELECT id,label,normalized FROM item ORDER BY id")==[[id,label,label.lower()] for id,label in rows]
                        pg.query("lab","INSERT INTO item(id,label) VALUES(3,'LegacyWrite')")
                        assert pg.query("lab","SELECT normalized FROM item WHERE id=3")==[["legacywrite"]]
                        proof["archive"]=w.digest(rows);proof["restore"]=w.digest(pg.query("lab","SELECT name FROM history ORDER BY name"))
                        return proof
                    def revalidate_for_mutation(self,plan,baseline,evidence):
                        return self.quiet and self.read_baseline()==baseline and evidence["archive"]==baseline["rows"]
                    def apply(self,*a):assert self.quiet;super().apply(*a);pg.query("source",SQL)
                    def verify_database(self,*a):
                        return pg.query("source","SELECT id,label,normalized FROM item ORDER BY id")==[["1","HeLLo","hello"],["2","World","world"]] and pg.query("source","SELECT count(*) FROM history")==[["2"]]
                    def resume_compatible_old(self,*a):
                        self.quiet=False
                        pg.query("source","INSERT INTO item(id,label) VALUES(3,'OldApi')")
                        return pg.query("source","SELECT normalized FROM item WHERE id=3")==[["oldapi"]]
                    def release_and_accept(self,*a):
                        return pg.query("source","SELECT name FROM history ORDER BY name")==[["baseline"],["complex"]]
                state=root/"state";state.mkdir(mode=0o700)
                a=Real()
                # Real independently signed fixture approval, not a mock PASS.
                key=root/"key.pem"; pub=root/"pub.pem"; body=root/"permit.json"; sig=root/"permit.sig"
                subprocess.run(["openssl","genpkey","-algorithm","ED25519","-out",str(key)],check=True,
                               stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
                subprocess.run(["openssl","pkey","-in",str(key),"-pubout","-out",str(pub)],check=True)
                def sign(value):
                    body.write_bytes(p.canonical(value))
                    subprocess.run(["openssl","pkeyutl","-sign","-inkey",str(key),"-rawin","-in",str(body),"-out",str(sig)],check=True)
                def verify(value):
                    raw=body.read_bytes()
                    assert p.decode_json(raw,canonical_only=True)==value
                    p.verify_ed25519(raw,sig.read_bytes(),pub.read_bytes())
                    return True
                # A failed real rehearsal proof aborts and leaves the source untouched.
                class Bad(Real):
                    def backup_and_rehearse(self,*args):
                        return dict(super().backup_and_rehearse(*args),restore_verified=False)
                sign(permit())
                bad=Bad()
                with self.assertRaises(w.Refused):
                    w.execute(PLAN,permit(),PROFILE,bad,w.Journal(state),verify,
                              clock=lambda:100,monotonic=lambda:0)
                self.assertEqual(pg.query("source","SELECT count(*) FROM information_schema.columns WHERE table_name='item' AND column_name='normalized'"),[["0"]])
                self.assertEqual(pg.query("source","SELECT name FROM history"),[["baseline"]])
                self.assertEqual(bad.steps[-1],"resume_original")
                pg.query("postgres","DROP DATABASE lab")
                pg.query("postgres","CREATE DATABASE lab")
                pg.query("lab","CREATE TABLE item(id int PRIMARY KEY,label text); CREATE TABLE history(name text PRIMARY KEY); INSERT INTO history VALUES('baseline')")
                approval=permit("b"*32);sign(approval)
                self.assertEqual(w.execute(PLAN,approval,PROFILE,a,w.Journal(state),verify,
                                           clock=lambda:100,monotonic=lambda:0),"APP_ACCEPTED")
                self.assertFalse((state/"active.json").exists())
            finally:run("pg_ctl","-D",data,"-m","fast","-w","stop")

if __name__=="__main__":unittest.main()
