#!/usr/bin/env python3
"""Fail-closed, additive-only Prisma migration gate for USD home auto releases.

Invoked by the root-owned builder with its exclusive inherited lock. --check
never mutates the DB. --apply requires the fresh release-approved.sh preflight
receipt (including full restored-backup rehearsal), then upgrades the SAME live
DB and atomically advances the root-owned schema pin. It never resets/resolves
Prisma history, restarts PostgreSQL or claims a DB downgrade on image rollback.

Only CREATE TABLE / indexes on newly created tables / their foreign keys and
nullable ADD COLUMN on existing tables are accepted. Ordinary release bundles
may include up to 64 independently checked SQL files, subject to aggregate
byte, statement and parser-work caps. The one reviewed USD
sport-platform bundle is additionally pinned by exact migration names and byte
checksums. Installing that helper requires an explicitly supervised host review;
all other complex migrations remain refused.
"""
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import signal
import stat
import subprocess
import sys
import tempfile
import time
import uuid
from urllib.parse import urlsplit

SOURCE = Path("/opt/usd-release-source")
STATE = Path("/var/lib/usd-deployer")
POLICY = STATE / "schema-pin"
# ProtectSystem=full mounts /etc read-only. Copy the original operator
# approval once, then atomically advance only the root-owned StateDirectory.
RECEIPT = STATE / "initial-preflight"
INTENT = STATE / "schema-mutation-intent.json"
INTENT_OWNER_UID = 0
INTENT_MAX_BYTES = 4096
LOCK = "/run/lock/usd-home-deploy.lock"
SHA = re.compile(r"^[0-9a-f]{40}$")
MIGRATION = re.compile(r"^backend/prisma/migrations/([0-9]{14}_[a-z0-9_]+)/migration\.sql$")
IDENT = r'"[A-Za-z_][A-Za-z0-9_]*"'
NAMES = rf"{IDENT}(?:\s*,\s*{IDENT})*"
TYPE = r"(?:TEXT|VARCHAR\([1-9][0-9]{0,4}\)|INTEGER|BIGINT|SMALLINT|BOOLEAN|TIMESTAMPTZ(?:\([0-6]\))?|TIMESTAMP(?:\([0-6]\))?|DATE|UUID|JSONB|BYTEA|DOUBLE PRECISION|DECIMAL\([1-9][0-9]?,[0-9]{1,2}\))"
DEFAULT = r"(?:CURRENT_TIMESTAMP|true|false|-?[0-9]+|'[A-Za-z0-9_ -]{0,120}')"


# Count limits are resource guards, never permission to expand SQL grammar.
# 64 supports substantial release batches. The 1 MB / 2,000 statements / 12,000
# parser-work ceilings limit total work even if many individually valid files
# approach their 100 kB / 150 statement limits. The table-local allowance is
# reset per file (never carry CREATE TABLE names into another migration).
MAX_ADDITIVE_MIGRATIONS = 64
MAX_SQL_BYTES_PER_FILE = 100_000
MAX_STATEMENTS_PER_FILE = 150
MAX_SQL_BYTES_PER_BUNDLE = 1_000_000
MAX_STATEMENTS_PER_BUNDLE = 2_000
MAX_VALIDATION_UNITS_PER_BUNDLE = 12_000


class BundleBudget:
    """One ordinary additive candidate, including already-applied files.

    Validation units count the bounded two passes over statements/column
    clauses (and a single pass over the exact Stage exception clauses). They
    are structural work counters, not a promise of DDL execution time.
    """

    def __init__(self) -> None:
        self.statements = 0
        self.validation_units = 0

    def add_statements(self, count: int) -> None:
        self.statements += count
        if self.statements > MAX_STATEMENTS_PER_BUNDLE:
            raise ValueError("Automatic additive bundle exceeds aggregate SQL statement limit")
        self.add_validation_units(2 * count)

    def add_validation_units(self, count: int) -> None:
        self.validation_units += count
        if self.validation_units > MAX_VALIDATION_UNITS_PER_BUNDLE:
            raise ValueError("Automatic additive bundle exceeds aggregate SQL validation-work limit")


# PR #723: five previously unreleased DDL migrations. Private evidence has
# a dedicated table. Legacy MediaUpload and MediaTargetType stay unchanged.
# No existing application rows are updated or deleted. The last migration
# changes the FK on the new, initially empty classification-entry table only.
# These exact bytes are reviewed together, not a generic ENUM/ALTER/DROP permit.
# The host must install this root-owned helper explicitly before the release.
REVIEWED_SPORT_MIGRATIONS = {
    "20261211120000_external_achievements": "7101af6248531821c0c4d85a6efa6f9020dec4a88176cf1013aca6ad063f0650",
    "20261211164000_external_achievement_review": "e441d6514900ee9705afe9b0a916cf180041d2a8148b9e288ce8cd6cac9b5a2d",
    "20261211170000_external_achievement_proof": "e63c4b9df373c7f7c7bff93c92868981350714ae766c84ec33312cb4e083dee4",
    "20261211182000_approved_season_classification": "00027de948465484804c999b43863a80a5d39c07eb1059de96ba2501935e5c66",
    "20261211184500_season_classification_participant_retention": "05bbb064835307b5d0191ba12582f5effafed652a91495d60712ef5d83ec5f13",
}


def run(*args: str) -> str:
    try:
        return subprocess.check_output(args, text=True, stderr=subprocess.DEVNULL).strip()
    except subprocess.CalledProcessError as exc:
        raise ValueError("Trusted command failed: " + args[0]) from exc


def private(path: Path, *, directory: bool = False) -> None:
    st = path.lstat()
    if path.is_symlink() or st.st_uid != 0 or st.st_mode & 0o077:
        raise ValueError("Unsafe root-only migration state")
    if (directory and not stat.S_ISDIR(st.st_mode)) or (
        not directory and not stat.S_ISREG(st.st_mode)
    ):
        raise ValueError("Unexpected migration state type")


def locked() -> None:
    if os.environ.get("USD_DEPLOY_LOCK_HELD") != "1":
        raise ValueError("Auto migration requires inherited exclusive lock")
    info = os.lstat(LOCK)
    descriptor = os.fstat(9)
    if (os.readlink("/proc/self/fd/9") != LOCK or not stat.S_ISREG(info.st_mode)
            or info.st_uid != 0 or info.st_mode & 0o022
            or (info.st_dev, info.st_ino) != (descriptor.st_dev, descriptor.st_ino)):
        raise ValueError("Auto migration requires trusted deployment lock")
    fcntl.flock(9, fcntl.LOCK_EX | fcntl.LOCK_NB)


def intent_exists() -> bool:
    # Unlike Path.exists(), a dangling symlink or another unexpected file
    # type MUST block all releases rather than be treated as absence.
    try:
        INTENT.lstat()
        return True
    except FileNotFoundError:
        return False


def require_no_intent() -> None:
    if intent_exists():
        raise ValueError("Unresolved durable schema mutation intent; independent recovery review required")


def sync_directory(directory: Path) -> None:
    fd = os.open(directory, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def bind_database(service: str, short_id: str) -> str:
    full_id = run("docker", "inspect", "-f", "{{.Id}}", short_id)
    if (not re.fullmatch(r"[a-f0-9]{64}", full_id)
            or not re.fullmatch(r"[a-f0-9]{12,64}", short_id)
            or not full_id.startswith(short_id)):
        raise ValueError("Cannot bind schema mutation to the exact " + service + " container")
    return full_id


def mutation_binding(old: str, new: str, old_tree: str, new_tree: str,
                     api: str, db: str, image_id: str) -> dict:
    # Existing receipt is root-private and binds the same old/new/DB only;
    # additionally bind its exact file identity/content and full containers
    # so replacing the receipt or DB/API between prepare and apply fails.
    info = RECEIPT.stat()
    receipt_digest = hashlib.sha256(json.dumps([
        info.st_dev, info.st_ino, info.st_mtime_ns, info.st_size,
        hashlib.sha256(RECEIPT.read_bytes()).hexdigest(),
    ], separators=(",", ":")).encode()).hexdigest()
    return {"old": old, "new": new, "old_tree": old_tree, "new_tree": new_tree,
            "api": bind_database("API", api), "db": bind_database("DB", db),
            "image": image_id, "receipt": receipt_digest}


def unique_intent_fields(pairs):
    fields = {}
    for key, value in pairs:
        if key in fields:
            raise ValueError("Duplicate durable schema intent field")
        fields[key] = value
    return fields


def read_intent() -> dict:
    private(INTENT)
    fd = os.open(INTENT, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as stream:
        info = os.fstat(stream.fileno())
        if (not stat.S_ISREG(info.st_mode) or info.st_uid != INTENT_OWNER_UID
                or info.st_mode & 0o077 or info.st_size > INTENT_MAX_BYTES):
            raise ValueError("Untrusted durable schema mutation intent")
        raw = stream.read(INTENT_MAX_BYTES + 1)
    if len(raw) > INTENT_MAX_BYTES:
        raise ValueError("Durable schema mutation intent is oversized")
    data = json.loads(raw, object_pairs_hook=unique_intent_fields)
    fields = {"protocol", "nonce", "phase", "old", "new", "old_tree", "new_tree",
              "api", "db", "image", "receipt"}
    if (not isinstance(data, dict) or set(data) != fields
            or type(data["protocol"]) is not int or data["protocol"] != 1
            or data["phase"] not in ("prepared", "applying", "verified")
            or not all(isinstance(data[k], str) and SHA.fullmatch(data[k])
                       for k in ("old", "new", "old_tree", "new_tree"))
            or data["old"] == data["new"] or data["old_tree"] == data["new_tree"]
            or not all(isinstance(data[k], str) and re.fullmatch(r"[a-f0-9]{64}", data[k])
                       for k in ("nonce", "api", "db", "receipt"))
            or not isinstance(data["image"], str) or not re.fullmatch(r"sha256:[a-f0-9]{64}", data["image"])):
        raise ValueError("Malformed durable schema mutation intent")
    return data


def write_intent(data: dict, *, replace: bool) -> None:
    private(STATE, directory=True)
    fd, temporary = tempfile.mkstemp(prefix=".schema-intent-", dir=STATE)
    try:
        with os.fdopen(fd, "wb") as stream:
            os.fchmod(stream.fileno(), 0o600)
            stream.write((json.dumps(data, sort_keys=True, separators=(",", ":")) + "\n").encode())
            stream.flush()
            os.fsync(stream.fileno())
        if replace:
            os.replace(temporary, INTENT)
        else:
            # Link rather than overwrite any existing inode; even a malformed
            # marker is unresolved and must survive the refused attempt.
            os.link(temporary, INTENT, follow_symlinks=False)
        sync_directory(STATE)
    finally:
        Path(temporary).unlink(missing_ok=True)


def prepare_intent(binding: dict) -> str:
    locked()
    require_no_intent()
    nonce = secrets.token_hex(32)
    write_intent({"protocol": 1, "nonce": nonce, "phase": "prepared", **binding}, replace=False)
    return nonce


def intent_matches(binding: dict, nonce: str, phase: str) -> dict:
    if not isinstance(nonce, str) or not re.fullmatch(r"[a-f0-9]{64}", nonce):
        raise ValueError("Exact in-process schema mutation token required")
    data = read_intent()
    if data != {"protocol": 1, "nonce": nonce, "phase": phase, **binding}:
        raise ValueError("Schema mutation intent does not match exact transition, phase or runtime")
    return data


def consume_intent(binding: dict, nonce: str) -> None:
    locked()
    data = intent_matches(binding, nonce, "prepared")
    # The token is single-use even if the same --apply command is replayed.
    # Persist the new phase before any call capable of executing SQL.
    write_intent({**data, "phase": "applying"}, replace=True)


def finish_intent(binding: dict, nonce: str) -> None:
    """Only called after apply_or_reconcile verified DB and promoted the pin.

    No public recovery/clear command exists. A crash or error before the
    confirmed boundary always leaves the host blocked, including later main.
    """
    locked()
    data = intent_matches(binding, nonce, "applying")
    private(POLICY)
    if POLICY.read_text().strip() != binding["new_tree"] or os.path.lexists(RECEIPT):
        raise ValueError("Verified schema pin or consumed receipt is not established")
    if (bind_database("API", container("api")) != binding["api"]
            or bind_database("DB", container("db")) != binding["db"]):
        raise ValueError("Runtime identity changed before schema mutation finalization")
    # Ensure successful policy promotion durably preceded resolution even
    # across a power loss; the old helper only fsynced the temporary pin file.
    sync_directory(STATE)
    write_intent({**data, "phase": "verified"}, replace=True)
    archive = STATE / ("schema-mutation-verified-" + nonce + ".json")
    os.link(INTENT, archive, follow_symlinks=False)
    sync_directory(STATE)
    INTENT.unlink()
    sync_directory(STATE)


def split_items(body: str) -> list[str]:
    """Split comma-delimited column definitions, honoring type parentheses."""
    result, depth, quote, start = [], 0, "", 0
    for i, ch in enumerate(body):
        if ch == "'" and quote != '"':
            quote = "" if quote == "'" else "'"
        elif ch == '"' and quote != "'":
            quote = "" if quote == '"' else '"'
        elif not quote:
            if ch == "(":
                depth += 1
            elif ch == ")":
                depth -= 1
                if depth < 0:
                    raise ValueError("Unbalanced table definition")
            elif ch == "," and depth == 0:
                result.append(body[start:i].strip())
                start = i + 1
    if depth or quote:
        raise ValueError("Unbalanced table definition")
    result.append(body[start:].strip())
    return result


def check_additive_sql(sql: str, budget: BundleBudget | None = None) -> None:
    if len(sql.encode("utf-8")) > MAX_SQL_BYTES_PER_FILE or "\x00" in sql or "/*" in sql or "*/" in sql or "$" in sql:
        raise ValueError("Nonstandard SQL cannot be auto migrated")
    sql = re.sub(r"--[^\n]*", "", sql)
    statements = [x.strip() for x in sql.split(";") if x.strip()]
    if not statements or len(statements) > MAX_STATEMENTS_PER_FILE:
        raise ValueError("Missing or excessively large SQL migration")
    if budget is not None:
        budget.add_statements(len(statements))
    created: set[str] = set()
    # First pass identifies new tables. A forward reference to a new table
    # is allowed, but adding an index/FK to an existing table is not.
    for statement in statements:
        m = re.fullmatch(rf"CREATE TABLE ({IDENT})\s*\((.*)\)", statement, re.S | re.I)
        if m:
            if m.group(1) in created:
                raise ValueError("Duplicate CREATE TABLE")
            created.add(m.group(1))
            items = split_items(m.group(2))
            if not items:
                raise ValueError("Empty table")
            if budget is not None:
                budget.add_validation_units(2 * len(items))
            # Resolve column types before validating CHECK constraints.
            # Only a new table may have a bounded numeric CHECK, and only
            # on a newly declared integer column.
            columns: dict[str, str] = {}
            for item in items:
                column = re.fullmatch(
                    rf"({IDENT})\s+({TYPE})(?:\s+PRIMARY KEY)?(?:\s+NOT NULL)?"
                    rf"(?:\s+DEFAULT\s+(?:{DEFAULT}|NOW\(\)))?",
                    item, re.I,
                )
                if column:
                    name, column_type = column.group(1), column.group(2).upper()
                    if name in columns:
                        raise ValueError("Duplicate CREATE TABLE column")
                    if re.search(r"\bDEFAULT\s+NOW\(\)", item, re.I) and not re.fullmatch(
                        r"TIMESTAMPTZ(?:\([0-6]\))?|TIMESTAMP(?:\([0-6]\))?",
                        column_type, re.I,
                    ):
                        raise ValueError("NOW default requires a new timestamp column")
                    columns[name] = column_type
            for item in items:
                column = re.fullmatch(
                    rf"({IDENT})\s+({TYPE})(?:\s+PRIMARY KEY)?(?:\s+NOT NULL)?"
                    rf"(?:\s+DEFAULT\s+(?:{DEFAULT}|NOW\(\)))?",
                    item, re.I,
                )
                primary = re.fullmatch(
                    rf"CONSTRAINT\s+{IDENT}\s+PRIMARY KEY\s*\(\s*{NAMES}\s*\)",
                    item, re.I,
                )
                # A constrained FK on the NEW table is additive even if its
                # referenced parent table already exists. ALTERing an old
                # table's constraints remains forbidden.
                foreign = re.fullmatch(
                    rf"CONSTRAINT\s+{IDENT}\s+FOREIGN KEY\s*\(\s*{NAMES}\s*\)"
                    rf"\s+REFERENCES\s+{IDENT}\s*\(\s*{NAMES}\s*\)"
                    rf"\s+ON DELETE\s+(?:CASCADE|RESTRICT|SET NULL|NO ACTION)"
                    rf"\s+ON UPDATE\s+(?:CASCADE|RESTRICT|SET NULL|NO ACTION)",
                    item, re.I,
                )
                # Literal-only status enum on a BRAND NEW table.
                literal = r"'[A-Za-z0-9_ -]{1,64}'"
                enum_check = re.fullmatch(
                    rf"CONSTRAINT\s+{IDENT}\s+CHECK\s*\(\s*{IDENT}\s+IN\s*"
                    rf"\(\s*{literal}(?:\s*,\s*{literal}){{1,31}}\s*\)\s*\)",
                    item, re.I,
                )
                nonnegative = re.fullmatch(
                    rf"CONSTRAINT\s+{IDENT}\s+CHECK\s*\(\s*({IDENT})\s*>=\s*0\s*\)",
                    item, re.I,
                )
                safe_nonnegative = (
                    nonnegative is not None
                    and columns.get(nonnegative.group(1)) in ("SMALLINT", "INTEGER", "BIGINT")
                )
                if not (column or primary or foreign or enum_check or safe_nonnegative):
                    raise ValueError("Unsafe CREATE TABLE definition")
    approved = 0
    for statement in statements:
        m = re.fullmatch(rf"CREATE TABLE ({IDENT})\s*\((.*)\)", statement, re.S | re.I)
        if m:
            approved += 1
            continue
        m = re.fullmatch(
            rf"CREATE\s+(?:UNIQUE\s+)?INDEX\s+{IDENT}\s+ON\s+({IDENT})\s*\(\s*{NAMES}\s*\)",
            statement, re.I
        )
        if m and m.group(1) in created:
            approved += 1
            continue
        m = re.fullmatch(
            rf"ALTER TABLE\s+({IDENT})\s+ADD CONSTRAINT\s+{IDENT}\s+"
            rf"FOREIGN KEY\s*\(\s*{NAMES}\s*\)\s+REFERENCES\s+{IDENT}"
            rf"\s*\(\s*{NAMES}\s*\)\s+ON DELETE\s+(?:CASCADE|RESTRICT|SET NULL|NO ACTION)"
            rf"\s+ON UPDATE\s+(?:CASCADE|RESTRICT|SET NULL|NO ACTION)",
            statement, re.I
        )
        if m and m.group(1) in created:
            approved += 1
            continue
        m = re.fullmatch(
            rf"ALTER TABLE\s+({IDENT})\s+ADD COLUMN\s+{IDENT}\s+{TYPE}(?:\s+NULL)?",
            statement, re.I,
        )
        # General policy: only one nullable column on an existing table.
        if m and m.group(1) not in created:
            approved += 1
            continue
        m = re.fullmatch(rf"ALTER TABLE\s+({IDENT})\s+(.+)", statement, re.I | re.S)
        if m and m.group(1) == '"Stage"':
            # Precisely reviewed, immutable Nov 19 migration. Static defaults
            # preserve the existing Stage rows (no UPDATE, DELETE, DROP or
            # dynamic expression); no other default/backfill is authorized.
            reviewed_stage_columns = (
                'ADD COLUMN "criticalNoticeBaseline" JSONB',
                'ADD COLUMN "criticalNoticeRevision" INTEGER NOT NULL DEFAULT 0',
                "ADD COLUMN \"criticalNoticeState\" VARCHAR(16) NOT NULL DEFAULT 'IDLE'",
                'ADD COLUMN "criticalNoticeSentAt" TIMESTAMPTZ(3)',
            )
            items = split_items(m.group(2))
            if budget is not None:
                budget.add_validation_units(len(items))
            additions = tuple(" ".join(item.split()) for item in items)
            if additions == reviewed_stage_columns:
                approved += 1
                continue
        raise ValueError("Unsafe or unsupported SQL statement in automatic migration")
    if approved != len(statements):
        raise ValueError("SQL migration validation incomplete")


def container(service: str) -> str:
    ids = run("docker", "ps", "-q", "--filter", "label=com.docker.compose.project=usd-home",
              "--filter", "label=com.docker.compose.service=" + service).splitlines()
    if len(ids) != 1:
        raise ValueError("Expected exactly one production " + service)
    return ids[0]


def query(db: str, sql: str) -> str:
    return run("docker", "exec", "-e", "PGTZ=UTC", db, "sh", "-c",
               'exec psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -c "$1"',
               "usd-auto-schema-read-only", sql)


# Preserve both records, including failed-attempt metadata.
FLOOR = '20261222153000_market_sandbox_paid_cancellation'
FROZEN = '9b886cb576e0a4450eefa529bf0d7a7517d7e1bc0d0ee83997e10e68e4f1b050'
ROLLED = dict(name='20261005160000_site_settings',
              checksum='00370ce9950831fe3f0a217f3a9bf706d490f0c4954550b3bf14c6040bf0444c',
              finished=False, rolledback=True,
              digest='cb26c103644ab2a50889a55af67675dd17429532568d215aebdca3421022b2c5')
PAIR = dict(name=ROLLED['name'],
            checksum='848c4c2e12efd8484fd873bcf9bcce3513b539b198bf402304296dec79a14662',
            finished=True, rolledback=False,
            digest='dd25596bc867bdfbe9339de658dba1088b12ad33c6e66f6329e3a43fe30129d0')
AUDIT_SQL = """SELECT json_agg(json_build_object(
 'name',t.migration_name,'checksum',t.checksum,'finished',t.finished_at IS NOT NULL,
 'rolledback',t.rolled_back_at IS NOT NULL,
 'digest',encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex')))
 FROM public."_prisma_migrations" t"""

def audit_history(rows):
    import hashlib
    valid = (isinstance(rows,list) and 119 <= len(rows) <= 8192
             and all(type(r) is dict and set(r)==set(ROLLED)
                     and type(r['finished']) is bool and type(r['rolledback']) is bool
                     and isinstance(r['name'],str) and re.fullmatch('[0-9]{14}_[a-z0-9_]+',r['name'])
                     and all(isinstance(r[k],str) and re.fullmatch('[a-f0-9]{64}',r[k])
                             for k in ('checksum','digest')) for r in rows))
    if not valid or [r for r in rows if r['rolledback']] != [ROLLED] or rows.count(PAIR)!=1:
        raise ValueError('Unrecognized historical migration attempt')
    original = sorted(r['digest'] for r in rows if r['name'] <= FLOOR)
    if len(original)!=119 or hashlib.sha256(''.join(original).encode('ascii')).hexdigest()!=FROZEN:
        raise ValueError('Historical migration row drift')
    completed = [r for r in rows if not r['rolledback']]
    if len({r['name'] for r in completed}) != len(completed) or not all(r['finished'] for r in completed):
        raise ValueError('Duplicate or incomplete migration')
    return completed


def history(db: str) -> list[dict]:
    rows = json.loads(query(db, AUDIT_SQL))
    if any(r.get('rolledback') is True or r.get('digest')==PAIR['digest'] for r in rows):
        rows = audit_history(rows)
    return [dict(name=r['name'],sha=r['checksum'],finished=r['finished'],rolled_back=r['rolledback']) for r in rows]


def row_counts(db: str) -> dict[str, int]:
    statement = query(db, """SELECT string_agg(format(
        'SELECT %L AS table_name, count(*) AS row_count FROM %I.%I',
        tablename, schemaname, tablename), ' UNION ALL ')
        FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'""")
    if not statement:
        raise ValueError("No application tables in production")
    return {name: int(count) for name, count in
            (line.rsplit("|", 1) for line in query(db, statement).splitlines())}


def verify_live_history(expected: dict[str, str], required: set[str],
                        allowed_pending: set[str], db: str) -> list[str]:
    applied = set()
    for row in history(db):
        if row.get("rolled_back") is True:
            continue
        name = row.get("name")
        if not row.get("finished") or name not in expected or name in applied:
            raise ValueError("Unknown, duplicate or unfinished live Prisma migration")
        if row.get("sha") != expected[name]:
            raise ValueError("Live migration checksum mismatch")
        applied.add(name)
    if not required.issubset(applied) or not (set(expected) - applied).issubset(allowed_pending):
        raise ValueError("Live migration history does not match deployed source")
    return sorted(set(expected) - applied)


def migration_tree(source: str) -> dict[str, tuple[str, str, str]]:
    """Regular SQL blobs only: name -> (path, file mode, immutable blob)."""
    records = run("git", "-C", str(SOURCE), "ls-tree", "-r",
                  source, "--", "backend/prisma/migrations").splitlines()
    result = {}
    for record in records:
        parts = record.split("\t", 1)
        if len(parts) != 2:
            raise ValueError("Malformed Prisma migration tree metadata")
        entry, path = parts
        match = MIGRATION.fullmatch(path)
        if not match:
            continue
        # A symlink blob contains a target path rather than runtime SQL; a
        # differing tree entry cannot establish reviewed source bytes.
        regular = re.fullmatch(r"(100(?:644|755)) blob ([0-9a-f]{40})", entry)
        if not regular:
            raise ValueError("SQL migration is not an immutable regular Git file")
        name = match.group(1)
        if name in result:
            raise ValueError("Duplicate Prisma migration tree entry")
        result[name] = (path, regular[1], regular[2])
    if not result:
        raise ValueError("No trusted migration history in schema source")
    return result


def review_unchanged_history(source: str, db: str) -> None:
    """Read-only recovery review for an application-only release, never SQL apply."""
    expected = {}
    for name, (path, _, _) in migration_tree(source).items():
        body = subprocess.check_output(["git", "-C", str(SOURCE), "show", source + ":" + path],
                                       stderr=subprocess.DEVNULL)
        expected[name] = hashlib.sha256(body).hexdigest()
    if run("docker", "inspect", "-f", "{{.State.Health.Status}}", db) != "healthy":
        raise ValueError("Production DB is unhealthy during read-only schema review")
    verify_live_history(expected, set(expected), set(), db)


def verify_sport_media_rollback(db: str) -> None:
    """Check actual catalog and rows without disclosing keys or account data."""
    # The October SQL migrations left four extra SITE_* labels in PostgreSQL.
    # Prisma 1da70983 can only deserialize three labels, even on a later
    # recovery attempt. No completed or pending private upload may leak here.
    compatible = query(db, """
        SELECT (SELECT array_agg(enumlabel::text ORDER BY enumsortorder)
                FROM pg_enum WHERE enumtypid = 'public."MediaTargetType"'::regtype)
               = ARRAY['PARTICIPANT_PHOTO', 'CAR_PHOTO', 'SITE_LOGO',
                       'SITE_MOBILE_LOGO', 'SITE_FAVICON', 'SITE_IMAGE', 'SITE_ASSET']
          AND NOT EXISTS (
            SELECT 1 FROM public."MediaUpload"
             WHERE "targetType"::text NOT IN ('PARTICIPANT_PHOTO', 'CAR_PHOTO', 'SITE_ASSET')
                OR "objectKey" LIKE 'usd/private-achievements/%'
          )
    """)
    if compatible != "t":
        raise ValueError("Unsafe media rollback: review legacy enum and upload inventory")


def migration_state(old: str, new: str, db: str) -> tuple[list[str], dict[str, str]]:
    statuses = run("git", "-C", str(SOURCE), "diff", "--name-status", old, new,
                   "--", "backend/prisma").splitlines()
    added = []
    for line in statuses:
        parts = line.split("\t")
        if len(parts) != 2:
            raise ValueError("Prisma changes include renames or unsupported operations")
        change, path = parts
        if change == "M" and path == "backend/prisma/schema.prisma":
            continue
        match = MIGRATION.fullmatch(path)
        if change != "A" or not match:
            raise ValueError("Existing migration or unapproved Prisma file changed")
        added.append(match.group(1))
    reviewed_sport = set(added) == set(REVIEWED_SPORT_MIGRATIONS)
    if not added or len(set(added)) != len(added):
        raise ValueError("Missing or duplicate new migration files")
    if not reviewed_sport and (len(added) > MAX_ADDITIVE_MIGRATIONS or set(added) & REVIEWED_SPORT_MIGRATIONS.keys()):
        raise ValueError("Auto upgrade requires 1-64 ordinary additive migrations or the complete reviewed sport bundle")
    before_migrations = migration_tree(old)
    old_names = set(before_migrations)
    if min(added) <= max(old_names):
        raise ValueError("New migration names must follow existing history")
    after_migrations = migration_tree(new)
    if (set(after_migrations) != old_names | set(added)
            or len(after_migrations) != len(old_names) + len(added)):
        raise ValueError("Candidate migration set is not an additive continuation")
    if any(after_migrations[name] != original for name, original in before_migrations.items()):
        raise ValueError("Historical migration Git mode, path or blob changed")

    # Inspect immutable blob sizes before loading any newly added SQL. This
    # prevents one huge Git object (or a batch of large files) from exhausting
    # the validator's workload or memory before its per-file SQL checks run.
    new_sizes = {}
    cumulative_bytes = 0
    for name, (path, _, _) in after_migrations.items():
        if name not in added:
            continue
        size_text = run("git", "-C", str(SOURCE), "cat-file", "-s", new + ":" + path)
        if not re.fullmatch(r"[0-9]{1,6}", size_text) or not 1 <= int(size_text) <= MAX_SQL_BYTES_PER_FILE:
            raise ValueError("New SQL migration exceeds per-file byte limit or is empty")
        size = int(size_text)
        new_sizes[name] = size
        cumulative_bytes += size
        if not reviewed_sport and cumulative_bytes > MAX_SQL_BYTES_PER_BUNDLE:
            raise ValueError("Automatic additive bundle exceeds aggregate SQL byte limit")

    # Historical checksum and live-history verification remain exact. The
    # aggregate budget applies to *all* newly added ordinary SQL, not just
    # files that remain pending on a partial/reconciliation attempt.
    budget = BundleBudget() if not reviewed_sport else None
    expected = {}
    for name, (path, _, _) in after_migrations.items():
        body = subprocess.check_output(["git", "-C", str(SOURCE), "show", new + ":" + path],
                                       stderr=subprocess.DEVNULL)
        expected[name] = hashlib.sha256(body).hexdigest()
        if name in new_sizes:
            if len(body) != new_sizes[name]:
                raise ValueError("New SQL migration bytes differ from checked Git object size")
            if reviewed_sport:
                if expected[name] != REVIEWED_SPORT_MIGRATIONS[name]:
                    raise ValueError("Reviewed sport migration checksum mismatch")
            else:
                check_additive_sql(body.decode("utf-8"), budget)
    pending = verify_live_history(expected, old_names, set(added), db)
    if reviewed_sport:
        verify_sport_media_rollback(db)
    else:
        # Prisma deploy executes names in order. With larger bundles a finished
        # later migration but missing earlier one is not an ordinary interrupted
        # apply; require independent recovery review. Existing operator-reviewed
        # rolled-back records remain non-applied under verify_live_history;
        # they do not justify skipping any earlier candidate migration.
        ordered = sorted(added)
        if pending != ordered[len(ordered) - len(pending):]:
            raise ValueError("Ordinary additive live history must be a completed migration prefix")
    return pending, expected


def run_migration(image: str, api: str, runtime_url: str) -> None:
    name = "usd-safe-migrate-" + uuid.uuid4().hex
    fd, path = tempfile.mkstemp(prefix="safe-migration-env.", dir=STATE)
    try:
        with os.fdopen(fd, "w") as f:
            f.write("DATABASE_URL=" + runtime_url + "\n")
        with (STATE / "safe-migration.log").open("w") as output:
            os.chmod(STATE / "safe-migration.log", 0o600)
            subprocess.run([
                "docker", "create", "--name", name, "--memory=512m", "--memory-swap=512m",
                "--label", "usd.safe-migration=true", "--network", "container:" + api,
                "--env-file", path, "--entrypoint", "timeout", image,
                "540s", "/app/node_modules/.bin/prisma", "migrate", "deploy",
            ], check=True, stdout=subprocess.DEVNULL, stderr=output, timeout=30)
            result = subprocess.run(["docker", "start", "--attach", name],
                                    stdout=output, stderr=subprocess.STDOUT, timeout=600)
            if result.returncode:
                raise ValueError("Live additive migration failed; see private safe-migration.log")
    finally:
        previous = {sig: signal.getsignal(sig) for sig in (signal.SIGINT, signal.SIGTERM)}
        for sig in previous:
            signal.signal(sig, signal.SIG_IGN)
        try:
            removed = subprocess.run(["docker", "rm", "-f", name],
                                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=30)
            if removed.returncode:
                raise ValueError("CRITICAL: migration container cleanup failed")
        finally:
            for sig, handler in previous.items():
                signal.signal(sig, handler)
            Path(path).unlink(missing_ok=True)


def promote_schema(tree: str) -> None:
    """Atomically advance the reviewed pin, reporting only safe failure metadata.

    A successful live Prisma migration can leave the previous pin behind if
    the filesystem rejects replacement (for example an immutable pin). Do not
    hide the OS errno: without it, every retry looks like a migration failure.
    Never print exception strings, filenames or database credentials.
    """
    private(POLICY)
    phase = "create"
    path = None
    try:
        fd, path = tempfile.mkstemp(prefix=".usd-auto-schema.", dir=POLICY.parent)
        phase = "write"
        with os.fdopen(fd, "w") as f:
            f.write(tree + "\n")
            f.flush()
            os.fsync(f.fileno())
        phase = "chmod"
        os.chmod(path, 0o600)
        phase = "rename"
        os.replace(path, POLICY)
        path = None  # os.replace consumed the temporary file
        phase = "directory fsync"
        sync_directory(POLICY.parent)
    except OSError as exc:
        raise ValueError(
            "Verified live schema, but atomic schema-policy promotion failed "
            f"during {phase} (errno {exc.errno}, {type(exc).__name__})"
        ) from exc
    finally:
        if path is not None:
            Path(path).unlink(missing_ok=True)


def apply_or_reconcile(
    old: str, new: str, api: str, db: str, image_id: str, runtime_url: str,
    original: dict[str, int], new_tree: str, pending: list[str],
) -> None:
    """Complete a previously applied migration without rerunning its SQL.

    A container can finish Prisma migrate deploy successfully while a later
    verification, cleanup or policy-write step fails. The root deployer will
    quarantine that release. A separate unresolved mutation intent now blocks
    all subsequent automatic releases, even after main advances. The normal
    same-process full-receipt path may reconcile previously completed SQL only
    if no unresolved mutation intent exists. No migrate resolve/reset and no
    blind pin updates.
    """
    if pending:
        print("Live migration required; Prisma will apply: " + ", ".join(pending), flush=True)
        try:
            run_migration(image_id, api, runtime_url)
        except (OSError, subprocess.SubprocessError) as exc:
            raise ValueError(
                "Prisma execution or migration-container cleanup failed; "
                "inspect read-only live migration history before retrying"
            ) from exc
    else:
        print(
            "All candidate Prisma migrations already recorded on live DB; "
            "verify integrity and reconcile the schema pin without replaying SQL",
            flush=True,
        )
    try:
        pending_after, _ = migration_state(old, new, db)
    except (OSError, subprocess.SubprocessError) as exc:
        raise ValueError("Post-migration Prisma checksum/history verification failed") from exc
    if pending_after:
        raise ValueError("Migration history still contains pending migrations")
    print("Post-migration checksums and live history verified", flush=True)
    try:
        unchanged_db = container("db") == db
        healthy = run("docker", "inspect", "-f", "{{.State.Health.Status}}", db) == "healthy"
    except (OSError, subprocess.SubprocessError) as exc:
        raise ValueError("Post-migration PostgreSQL container/health query failed") from exc
    if not unchanged_db or not healthy:
        raise ValueError("Production DB changed or became unhealthy")
    try:
        current = row_counts(db)
    except (OSError, subprocess.SubprocessError) as exc:
        raise ValueError("Post-migration PostgreSQL row-count query failed") from exc
    if any(table not in current or current[table] < count for table, count in original.items()):
        raise ValueError("Live migration removed a table or reduced stored rows")
    print("Post-migration PostgreSQL health and existing row counts verified", flush=True)
    try:
        promote_schema(new_tree)
    except (OSError, subprocess.SubprocessError) as exc:
        raise ValueError("Verified live schema, but atomic schema-policy promotion failed") from exc
    # A stale receipt cannot authorize another SQL execution. The schema pin
    # is already promoted; if unlink fails, report the precise post-pin phase.
    try:
        RECEIPT.unlink()
    except OSError as exc:
        raise ValueError("Live schema policy promoted, but preflight receipt cleanup failed") from exc
    print("Additive live schema and root-owned schema pin reconciled; DB preserved", flush=True)


def main(argv: list[str]) -> int:
    if (len(argv) != 5 or argv[1] not in ("--check", "--prepare-intent", "--apply") or
            not all(SHA.fullmatch(value) for value in argv[2:])):
        raise ValueError("Usage: safe-schema-migration.py <--check|--prepare-intent|--apply> NEW_SHA OLD_SHA APPROVED_TREE")
    if os.geteuid() != 0:
        raise ValueError("Automatic schema checks require root")
    mode, new, old, approved = argv[1:]
    locked()
    private(STATE, directory=True)
    if mode != "--apply":
        require_no_intent()
    private(POLICY)
    if POLICY.read_text().strip() != approved:
        raise ValueError("Approved schema policy changed during release")
    source_st = SOURCE.lstat()
    if SOURCE.is_symlink() or source_st.st_uid != 0 or source_st.st_mode & 0o022:
        raise ValueError("Untrusted release source")
    old_tree = run("git", "-C", str(SOURCE), "rev-parse", old + ":backend/prisma")
    new_tree = run("git", "-C", str(SOURCE), "rev-parse", new + ":backend/prisma")
    if old_tree != approved or (new_tree == approved and mode != "--check"):
        raise ValueError("Unapproved schema source transition")
    api, db = container("api"), container("db")
    if run("docker", "inspect", "-f", "{{.Config.Image}}", api) != "ghcr.io/kolyagazha89/usd-2.0-api:" + old:
        raise ValueError("Live API is not the verified previous release")
    if new_tree == approved:
        review_unchanged_history(new, db)
        print("Unchanged approved schema and complete live migration history verified; no SQL or policy changes")
        return 0
    pending, expected = migration_state(old, new, db)
    if mode != "--prepare-intent":
        print("Additive-only migration review passed; pending: " + (", ".join(pending) or "none"))
    if mode == "--check":
        return 0
    # Every pre-apply refusal must identify its phase without exposing the
    # connection URL, Docker environment, filesystem details or credentials.
    try:
        private(RECEIPT)
    except OSError as exc:
        raise ValueError("Preflight receipt unavailable: " + type(exc).__name__) from exc
    try:
        valid_receipt = (
            0 <= time.time() - RECEIPT.stat().st_mtime <= 7200
            and RECEIPT.read_text().splitlines() == [new, old, db]
        )
    except OSError as exc:
        raise ValueError("Preflight receipt unreadable: " + type(exc).__name__) from exc
    if not valid_receipt:
        raise ValueError("Fresh full-backup restore receipt does not match live DB")
    image_tag = "ghcr.io/kolyagazha89/usd-2.0-api:" + new
    try:
        image_revision = run("docker", "image", "inspect", "--format",
                             '{{index .Config.Labels "org.opencontainers.image.revision"}}', image_tag)
        image_id = run("docker", "image", "inspect", "--format", "{{.Id}}", image_tag)
    except OSError as exc:
        raise ValueError("Candidate image inspect unavailable: " + type(exc).__name__) from exc
    if image_revision != new or not re.fullmatch(r"sha256:[a-f0-9]{64}", image_id):
        raise ValueError("Migration image does not match approved source")
    try:
        runtime_raw = run("docker", "inspect", "-f", "{{json .Config.Env}}", api)
        runtime = json.loads(runtime_raw)
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ValueError("Live API environment metadata unreadable: " + type(exc).__name__) from exc
    if not isinstance(runtime, list) or any(not isinstance(v, str) for v in runtime):
        raise ValueError("Unexpected live API environment metadata")
    urls = [x[len("DATABASE_URL="):] for x in runtime if x.startswith("DATABASE_URL=")]
    if len(urls) != 1 or "\n" in urls[0] or "\r" in urls[0]:
        raise ValueError("Unsafe runtime database environment")
    try:
        parsed = urlsplit(urls[0])
    except ValueError as exc:
        raise ValueError("Invalid runtime database address") from exc
    if parsed.scheme not in ("postgres", "postgresql") or parsed.hostname != "db" or parsed.port != 5432:
        raise ValueError("Live migration must target local PostgreSQL")
    binding = mutation_binding(old, new, old_tree, new_tree, api, db, image_id)
    if mode == "--prepare-intent":
        # stdout is ONLY the private single-use handoff token consumed by the
        # builder. All diagnostics go to stderr; it must never log this value.
        print(prepare_intent(binding))
        return 0
    nonce = os.environ.pop("USD_SCHEMA_MUTATION_TOKEN", "")
    intent_matches(binding, nonce, "prepared")
    try:
        original = row_counts(db)
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ValueError("Production pre-migration row-count query failed: " + type(exc).__name__) from exc
    consume_intent(binding, nonce)
    apply_or_reconcile(old, new, api, db, image_id, urls[0], original, new_tree, pending)
    finish_intent(binding, nonce)
    return 0


if __name__ == "__main__":
    try:
        def interrupt(*_args):
            raise InterruptedError("Automatic schema migration interrupted")
        signal.signal(signal.SIGTERM, interrupt)
        sys.exit(main(sys.argv))
    except (ValueError, OSError, subprocess.SubprocessError, UnicodeDecodeError,
            json.JSONDecodeError, InterruptedError) as exc:
        # Never print database URLs or Docker environment values.
        # Root-only journal: a type/errno identifies the failure class
        # without leaking secrets, database rows, paths or Docker env.
        if isinstance(exc, ValueError):
            message = str(exc)
        elif isinstance(exc, OSError):
            message = "Automatic schema migration OS failure: " + type(exc).__name__ + (
                " (errno " + str(exc.errno) + ")" if exc.errno is not None else "")
        else:
            message = "Automatic schema migration failed: " + type(exc).__name__
        print(message, file=sys.stderr)
        sys.exit(1)
