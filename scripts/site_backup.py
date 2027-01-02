#!/usr/bin/env python3
"""Operator-only, offline Issue Tracker D1/R2 paired recovery."""
import argparse
import hashlib
import json
import math
import os
import re
import shutil
import sqlite3
import subprocess
import sys
from contextlib import closing, contextmanager
from datetime import datetime, timezone
from graphlib import CycleError, TopologicalSorter
from pathlib import Path

FORMAT = "issue-tracker/d1-r2/2"
CHUNK = 1024 * 1024
HEX = re.compile(r"[0-9a-f]{64}\Z")
HEXTEXT = re.compile(r"(?:[0-9A-F]{2})*\Z")
QUERY_BYTES = 60_000
# The site deletes its visitor logs after 31 days. A backup would keep them for longer.
TRAFFIC_LOGS = "!traffic/"
COMMIT = re.compile(r"[0-9a-f]{40}\Z")
METADATA = (
    "CacheControl", "ContentDisposition", "ContentEncoding", "ContentLanguage",
    "ContentType", "Expires", "Metadata",
)


def digest(path):
    if not path.is_file() or path.is_symlink():
        raise ValueError("Backup member is missing or is not a regular file")
    result = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(CHUNK), b""):
            result.update(block)
    return result.hexdigest()


def object_path(root, key):
    return root / "objects" / hashlib.sha256(key.encode("utf-8")).hexdigest()


@contextmanager
def new_directory(destination):
    # Never follow a pre-existing symlink or replace an existing backup/restore.
    destination.mkdir(mode=0o700)
    try:
        yield
    except BaseException:
        shutil.rmtree(destination)
        raise


def run_json(command, label):
    result = subprocess.run(
        command, check=False, capture_output=True, text=True,
        env={**os.environ, "AWS_PAGER": "", "AWS_CLI_AUTO_PROMPT": "off"},
    )
    if result.returncode:
        # Provider output can contain signed URLs or sensitive object names.
        raise ValueError(f"{label} failed (exit {result.returncode})")
    return json.loads(result.stdout)


class Cloudflare:
    def __init__(self, account, database, bucket, config):
        if not re.fullmatch(r"[0-9a-f]{32}", account):
            raise ValueError("Expected a 32-character Cloudflare account ID")
        self.account = account
        self.database = database
        self.bucket = bucket
        self.config = config

    def export_database(self, path):
        result = subprocess.run(
            ["wrangler", "d1", "export", self.database, "--remote", "--config",
             str(self.config), "--output", str(path)],
            check=False, capture_output=True,
            env={**os.environ, "CLOUDFLARE_ACCOUNT_ID": self.account},
        )
        if result.returncode or not path.is_file() or not path.stat().st_size:
            raise ValueError(f"D1 export did not create a full SQL dump (exit {result.returncode})")

    def query(self, sql):
        """Run one read-only statement on the live D1 database and return its rows."""
        result = subprocess.run(
            ["wrangler", "d1", "execute", self.database, "--remote", "--json", "--config",
             str(self.config), "--command", sql],
            check=False, capture_output=True, text=True,
            env={**os.environ, "CLOUDFLARE_ACCOUNT_ID": self.account},
        )
        if result.returncode:
            raise ValueError(f"D1 query failed (exit {result.returncode})")
        response = json.loads(result.stdout)
        if not isinstance(response, list) or len(response) != 1 or response[0].get("success") is False:
            raise ValueError("D1 query returned an unexpected response")
        return response[0]["results"]

    def s3(self, operation, *args):
        return run_json([
            "aws", "s3api", operation, "--endpoint-url",
            f"https://{self.account}.r2.cloudflarestorage.com", "--region", "auto",
            "--bucket", self.bucket, "--no-cli-pager", "--output", "json", *args,
        ], f"R2 {operation}")

    def inventory(self):
        entries, tokens, token = {}, set(), None
        while True:
            args = ["--no-paginate"] + (["--continuation-token=" + token] if token else [])
            page = self.s3("list-objects-v2", *args)
            for item in page.get("Contents", []):
                key = item["Key"]
                if key in entries:
                    raise ValueError("R2 inventory changed or returned a duplicate key")
                entries[key] = {k: item[k] for k in ("ETag", "Size", "LastModified")}
            if not page.get("IsTruncated"):
                return entries
            token = page.get("NextContinuationToken")
            if not token or token in tokens:
                raise ValueError("R2 inventory pagination did not advance")
            tokens.add(token)

    def download(self, key, item, path):
        return self.s3("get-object", "--key=" + key, "--if-match=" + item["ETag"], str(path))


def statements(source):
    """Stream complete SQLite statements, including multiline triggers and strings."""
    pending = []
    # newline="" keeps a carriage return inside a string literal as it is.
    with source.open(encoding="utf-8-sig", newline="") as stream:
        for line in stream:
            pieces = line.split(";")
            for part in pieces[:-1]:
                pending.append(part + ";")
                candidate = "".join(pending)
                if sqlite3.complete_statement(candidate):
                    yield candidate
                    pending.clear()
            pending.append(pieces[-1])
    tail = "".join(pending)
    if tail.strip():
        # SQLite accepts a trailing comment or a final statement without a semicolon.
        yield tail


def restore_sql(source, target, keys, *, enforce_foreign_keys=False, checks=None):
    # Only checked backup payloads are accepted. Restrict SQLite to this fresh DB,
    # including when a supplied SQL dump contains an unexpected statement.
    def authorize(action, arg, value, _schema, _trigger):
        if action in (sqlite3.SQLITE_ATTACH, sqlite3.SQLITE_DETACH):
            return sqlite3.SQLITE_DENY
        if action == sqlite3.SQLITE_PRAGMA and (arg or "").lower() not in {
            "foreign_keys", "defer_foreign_keys", "integrity_check", "foreign_key_check", "table_info",
        }:
            return sqlite3.SQLITE_DENY
        return sqlite3.SQLITE_OK

    with closing(sqlite3.connect(target, isolation_level=None)) as db:
        db.execute("PRAGMA trusted_schema=OFF")
        if enforce_foreign_keys:
            db.execute("PRAGMA foreign_keys=ON")
        db.set_authorizer(authorize)
        for statement in statements(source):
            db.execute(statement)
        if checks is not None:
            apply_exact_text(db, checks["tables"], checks["exact_text"])
            if database_fingerprints(db.execute, checks["tables"]) != checks["fingerprints"]:
                raise ValueError("Restored database differs from the D1 fingerprints")
        tables = set(row[0] for row in db.execute("SELECT name FROM sqlite_schema WHERE type='table'"))
        if not {"workspaces", "users", "sessions", "issues", "files", "d1_migrations"} <= tables:
            raise ValueError("SQL dump is missing required Issue Tracker or migration tables")
        if db.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
            raise ValueError("Restored SQLite integrity check failed")
        if db.execute("PRAGMA foreign_key_check").fetchone() is not None:
            raise ValueError("Restored database has invalid foreign keys")
        # Databases from before migration 0062 have no Knowledge attachments.
        for table in ("files", "knowledge_files") if keys is not None else ():
            for key, size in db.execute(f"SELECT id, size FROM {table}") if table in tables else ():
                if keys.get(key) != size:
                    raise ValueError("Attachment in the database is missing from R2 or has a different size")
        if not db.execute("SELECT 1 FROM d1_migrations LIMIT 1").fetchone():
            raise ValueError("D1 migration history is empty")
        db.commit()


# Wrangler's D1 dump writes text that contains a line break as
# replace(replace('...\n...','\r',char(13)),'\n',char(10)). Text that also contains a
# literal backslash-n or backslash-r cannot be told apart, so replaying the dump would
# turn those two characters into a line break. Capture reads the exact bytes of such
# cells, and per-column fingerprints, from D1 itself. Every restore applies the exact
# text and must then reproduce the fingerprints.
AMBIGUOUS = ("typeof({c})='text' AND instr({c},'\\')>0 "
             "AND (instr({c},char(10))>0 OR instr({c},char(13))>0)")


def table_plan(database):
    """Tables of a restored dump with their visible columns and primary-key columns."""
    with closing(sqlite3.connect(database)) as db:
        plan = []
        for (table,) in db.execute("SELECT name FROM sqlite_schema WHERE type='table' "
                                   "AND name NOT LIKE 'sqlite^_%' ESCAPE '^' ORDER BY name"):
            columns = [name for name, hidden in db.execute(
                "SELECT name, hidden FROM pragma_table_xinfo(?) ORDER BY cid", (table,)) if hidden == 0]
            keys = [name for name, _ in sorted(db.execute(
                "SELECT name, pk FROM pragma_table_info(?) WHERE pk>0", (table,)), key=lambda row: row[1])]
            plan.append([table, columns, keys])
        return plan


def batched(parts):
    """Join SELECTs with UNION ALL into statements that stay below D1's length limit."""
    batch, size = [], 0
    for part in parts:
        if batch and size + len(part) > QUERY_BYTES:
            yield " UNION ALL ".join(batch)
            batch, size = [], 0
        batch.append(part)
        size += len(part) + 11
    if batch:
        yield " UNION ALL ".join(batch)


def fingerprint_parts(plan):
    for table, columns, _ in plan:
        measures = []
        for column in columns:
            c = identifier(column)
            size = f"length(CAST({c} AS BLOB))"
            measures.append(
                f"json_array(count({c}), CAST(total({size}) AS INTEGER), "
                f"CAST(total({size}-length(CAST(replace({c},char(10),'') AS BLOB))) AS INTEGER), "
                f"CAST(total({size}-length(CAST(replace({c},'\\','') AS BLOB))) AS INTEGER))")
        # D1 allows 32 arguments per SQL function.
        groups = [f"json_array({', '.join(measures[i:i + 30])})" for i in range(0, len(measures), 30)]
        yield (f"SELECT {sql_literal(table)} AS t, json_array(count(*), {', '.join(groups) or 'NULL'}) AS f "
               f"FROM {identifier(table)}")


def database_fingerprints(run, plan):
    """Row counts plus per-column counts, byte lengths, line feeds and backslashes."""
    found = {}
    for sql in batched(fingerprint_parts(plan)):
        for row in rows_of(run(sql)):
            found[row["t"]] = json.loads(row["f"])
    if set(found) != {table for table, _, _ in plan}:
        raise ValueError("D1 fingerprints do not cover every table")
    return found


def rows_of(result):
    if isinstance(result, list):
        return result
    names = [column[0] for column in result.description]
    return [dict(zip(names, row)) for row in result.fetchall()]


def exact_text_parts(plan):
    for table, columns, keys in plan:
        key = f"json_array({', '.join(map(identifier, keys))})" if keys else "NULL"
        for column in columns:
            yield (f"SELECT {sql_literal(table)} AS t, {sql_literal(column)} AS c, {key} AS k, "
                   f"hex({identifier(column)}) AS h FROM {identifier(table)} "
                   f"WHERE {AMBIGUOUS.format(c=identifier(column))}")


def remote_exact_text(provider, plan):
    cells = []
    for sql in batched(exact_text_parts(plan)):
        for row in provider.query(sql):
            if row["k"] is None:
                raise ValueError("Text that the D1 dump cannot represent is in a table without a primary key")
            cells.append({"table": row["t"], "column": row["c"], "key": json.loads(row["k"]), "hex": row["h"]})
    return sorted(cells, key=lambda cell: json.dumps(cell, sort_keys=True))


def apply_exact_text(db, plan, cells):
    if not cells:
        return
    tables = {table: (set(columns), keys) for table, columns, keys in plan}
    touched = sorted({cell["table"] for cell in cells})
    # Replacing a value must not run the application's triggers.
    triggers = db.execute(
        "SELECT name, sql FROM sqlite_schema WHERE type='trigger' AND tbl_name IN (SELECT value FROM json_each(?))",
        (json.dumps(touched),)).fetchall()
    db.execute("BEGIN")
    for name, _ in triggers:
        db.execute(f"DROP TRIGGER {identifier(name)}")
    for cell in cells:
        columns, keys = tables.get(cell["table"], (set(), []))
        if (cell["column"] not in columns or not keys or not isinstance(cell["key"], list)
                or len(cell["key"]) != len(keys) or not HEXTEXT.fullmatch(cell["hex"])):
            raise ValueError("Invalid exact text entry")
        where = " AND ".join(f"{identifier(key)} IS ?" for key in keys)
        changed = db.execute(
            f"UPDATE {identifier(cell['table'])} SET {identifier(cell['column'])}=CAST(? AS TEXT) WHERE {where}",
            (bytes.fromhex(cell["hex"]), *cell["key"])).rowcount
        if changed != 1:
            raise ValueError("Exact text does not match one restored row")
    for _, sql in triggers:
        db.execute(sql)
    db.execute("COMMIT")


def checked_manifest(root, expected):
    if not HEX.fullmatch(expected) or digest(root / "manifest.json") != expected:
        raise ValueError("Manifest fingerprint differs from the expected value")
    payload = json.loads((root / "manifest.json").read_text(encoding="utf-8"))
    if payload.get("format") != FORMAT or not COMMIT.fullmatch(payload["code_commit"]):
        raise ValueError("Unsupported backup format or missing code revision")
    sql = root / "database.sql"
    if digest(sql) != payload["database_sha256"]:
        raise ValueError("SQL checksum mismatch")
    objects = root / "objects"
    if objects.is_symlink() or not objects.is_dir():
        raise ValueError("Invalid R2 objects directory")
    keys, paths = {}, set()
    for value in payload["objects"]:
        key = value["key"]
        path = object_path(root, key)
        size = value["size"]
        if key in keys or path.name in paths or not isinstance(size, int) or size < 0:
            raise ValueError("Invalid or duplicate R2 inventory entry")
        keys[key] = size
        paths.add(path.name)
        if digest(path) != value["sha256"] or path.stat().st_size != size:
            raise ValueError("R2 object checksum or size mismatch")
    if set(x.name for x in objects.iterdir()) != paths:
        raise ValueError("R2 files do not match the complete inventory")
    if set(x.name for x in root.iterdir()) != {"database.sql", "objects", "manifest.json", "exact-text.json"}:
        raise ValueError("Unexpected file in backup")
    checks = payload["database_checks"]
    if digest(root / "exact-text.json") != checks["exact_text_sha256"]:
        raise ValueError("Exact text checksum mismatch")
    exact = json.loads((root / "exact-text.json").read_text(encoding="utf-8"))
    return payload, keys, {"tables": checks["tables"], "fingerprints": checks["fingerprints"], "exact_text": exact}


def saved_objects(provider):
    return {key: item for key, item in provider.inventory().items() if not key.startswith(TRAFFIC_LOGS)}


def capture(provider, root, code_commit):
    if not COMMIT.fullmatch(code_commit):
        raise ValueError("Supply the exact deployed code commit as a 40-character SHA")
    with new_directory(root):
        (root / "objects").mkdir(mode=0o700)
        inventory = saved_objects(provider)
        sql = root / "database.sql"
        provider.export_database(sql)
        test_db = root / ".database-check.sqlite"
        restore_sql(sql, test_db, None)
        plan = table_plan(test_db)
        test_db.unlink()
        checks = {"tables": plan, "fingerprints": database_fingerprints(provider.query, plan),
                  "exact_text": remote_exact_text(provider, plan)}
        objects = []
        for key, item in sorted(inventory.items()):
            path = object_path(root, key)
            response = provider.download(key, item, path)
            if (path.stat().st_size != item["Size"] or response.get("ETag") != item["ETag"]
                    or response.get("ContentLength") != item["Size"]):
                raise ValueError("R2 object changed during capture")
            objects.append({
                "key": key, "size": item["Size"], "sha256": digest(path),
                "metadata": {field: response[field] for field in METADATA if field in response},
            })
        if saved_objects(provider) != inventory:
            raise ValueError("R2 inventory changed during capture")
        restore_sql(sql, test_db, {obj["key"]: obj["size"] for obj in objects}, checks=checks)
        test_db.unlink()
        exact = root / "exact-text.json"
        exact.write_text(json.dumps(checks["exact_text"], ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        manifest = {
            "format": FORMAT, "captured_at": datetime.now(timezone.utc).isoformat(),
            "code_commit": code_commit, "database_sha256": digest(sql), "objects": objects,
            "database_checks": {"tables": plan, "fingerprints": checks["fingerprints"],
                                "exact_text_sha256": digest(exact), "exact_text_cells": len(checks["exact_text"])},
        }
        manifest_path = root / "manifest.json"
        manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        fingerprint = digest(manifest_path)
        checked_manifest(root, fingerprint)
    return fingerprint


def recover(root, expected, destination):
    payload, keys, checks = checked_manifest(root, expected)
    with new_directory(destination):
        shutil.copyfile(root / "database.sql", destination / "database.sql")
        if digest(destination / "database.sql") != payload["database_sha256"]:
            raise ValueError("Copied SQL failed readback")
        shutil.copyfile(root / "exact-text.json", destination / "exact-text.json")
        if digest(destination / "exact-text.json") != payload["database_checks"]["exact_text_sha256"]:
            raise ValueError("Copied exact text failed readback")
        restore_sql(destination / "database.sql", destination / "database.sqlite", keys, checks=checks)
        (destination / "objects").mkdir(mode=0o700)
        for item in payload["objects"]:
            path = object_path(destination, item["key"])
            shutil.copyfile(object_path(root, item["key"]), path)
            if digest(path) != item["sha256"]:
                raise ValueError("Restored attachment failed readback")
        shutil.copyfile(root / "manifest.json", destination / "manifest.json")
        if digest(destination / "manifest.json") != expected:
            raise ValueError("Copied manifest failed readback")
    return len(keys)


def identifier(value):
    return '"' + value.replace('"', '""') + '"'


def sql_literal(value):
    if value is None:
        return "NULL"
    if isinstance(value, int):
        return str(value)
    if isinstance(value, float):
        return repr(value) if math.isfinite(value) else ("9e999" if value > 0 else "-9e999")
    if isinstance(value, bytes):
        return "X'" + value.hex() + "'"
    # SQL source cannot contain a literal NUL, and tools may rewrite a bare carriage
    # return. Write such text as its exact UTF-8 bytes.
    if "\0" in value or "\r" in value:
        return "CAST(X'" + value.encode("utf-8").hex() + "' AS TEXT)"
    return "'" + value.replace("'", "''") + "'"


def write_ordered_import(database, output):
    with closing(sqlite3.connect(database)) as db:
        schema = dict(db.execute(
            "SELECT name, sql FROM sqlite_schema WHERE type='table' "
            "AND name NOT GLOB 'sqlite_*' ORDER BY name"
        ))
        if any(not ddl or re.match(r"CREATE\s+VIRTUAL\s+TABLE", ddl, re.I) for ddl in schema.values()):
            raise ValueError("Unsupported table in D1 import")
        deps = {
            table: {target for (target,) in db.execute(
                'SELECT "table" FROM pragma_foreign_key_list(?)', (table,))}
            for table in schema
        }
        if any(not refs <= schema.keys() for refs in deps.values()):
            raise ValueError("D1 import has an unknown foreign-key target")
        try:
            order = tuple(TopologicalSorter({t: sorted(d) for t, d in deps.items()}).static_order())
        except CycleError as error:
            raise ValueError("D1 import requires acyclic foreign-key dependencies") from error

        def write_rows(stream, table, columns):
            names = ", ".join(map(identifier, columns))
            name = identifier(table)
            for row in db.execute(f"SELECT {names} FROM {name}"):
                stream.write(f"INSERT INTO {name} ({names}) VALUES ("
                             + ",".join(map(sql_literal, row)) + ");\n")

        with output.open("x", encoding="utf-8", newline="\n") as stream:
            for table in order:
                stream.write(schema[table] + ";\n")
            for table in order:
                cols = [name for name, hidden in db.execute(
                    "SELECT name, hidden FROM pragma_table_xinfo(?) ORDER BY cid", (table,))
                    if hidden == 0]
                write_rows(stream, table, cols)
            if db.execute("SELECT 1 FROM sqlite_schema WHERE name='sqlite_sequence'").fetchone():
                stream.write("DELETE FROM sqlite_sequence;\n")
                write_rows(stream, "sqlite_sequence", ("name", "seq"))
            # Replaying rows with app triggers enabled would change the snapshot.
            for (ddl,) in db.execute(
                "SELECT sql FROM sqlite_schema WHERE type IN ('index','trigger','view') "
                "AND sql IS NOT NULL ORDER BY CASE type WHEN 'index' THEN 0 "
                "WHEN 'view' THEN 1 ELSE 2 END, name"
            ):
                stream.write(ddl + ";\n")


def prepare_d1_import(root, fingerprint, destination):
    """Build a local SQL import candidate without connecting to the provider."""
    payload, keys, checks = checked_manifest(root, fingerprint)
    with new_directory(destination):
        native = destination / ".checked-source.sql"
        shutil.copyfile(root / "database.sql", native)
        if digest(native) != payload["database_sha256"]:
            raise ValueError("Copied SQL failed readback")
        scratch = destination / ".restore-check.sqlite"
        restore_sql(native, scratch, keys, checks=checks)
        ordered = destination / "database.d1.sql"
        write_ordered_import(scratch, ordered)
        scratch.unlink()
        # The ordered file writes every value exactly, so it needs no corrections.
        restore_sql(ordered, scratch, keys, enforce_foreign_keys=True, checks={**checks, "exact_text": []})
        scratch.unlink()
        native.unlink()
    return len(keys)


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    actions = parser.add_subparsers(dest="action", required=True)
    backup = actions.add_parser("capture", help="Capture using owner-controlled D1 and R2")
    backup.add_argument("--account", required=True)
    backup.add_argument("--database", required=True)
    backup.add_argument("--bucket", required=True)
    backup.add_argument("--config", required=True, type=Path)
    backup.add_argument("--commit", required=True)
    backup.add_argument("--destination", required=True, type=Path)
    backup.add_argument("--writers-drained", required=True, action="store_true",
                        help="Attest that all writes, scheduled jobs and mail are paused and drained")
    recovery = actions.add_parser("recover-local", help="Verify and restore to a fresh local directory")
    recovery.add_argument("--backup", required=True, type=Path)
    recovery.add_argument("--manifest-sha256", required=True)
    recovery.add_argument("--destination", required=True, type=Path)
    ordered = actions.add_parser("prepare-d1-import", help="Create ordered SQL from a verified pair (offline)")
    ordered.add_argument("--backup", required=True, type=Path)
    ordered.add_argument("--manifest-sha256", required=True)
    ordered.add_argument("--destination", required=True, type=Path)
    args = parser.parse_args()
    try:
        if args.action == "capture":
            provider = Cloudflare(args.account, args.database, args.bucket, args.config)
            print("Manifest SHA-256:", capture(provider, args.destination, args.commit))
        elif args.action == "prepare-d1-import":
            print("D1 import SQL prepared; verified paired R2 objects:",
                  prepare_d1_import(args.backup, args.manifest_sha256, args.destination))
        else:
            print("Verified R2 objects:", recover(args.backup, args.manifest_sha256, args.destination))
    except (OSError, ValueError, KeyError, sqlite3.Error):
        # Don't expose SQL data, account names, keys, or private paths in CLI logs.
        print("Backup operation failed; no completed output was retained. Check inputs, storage access, and consistency.",
              file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
