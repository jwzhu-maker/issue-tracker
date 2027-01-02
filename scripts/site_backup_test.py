import json
import sqlite3
import subprocess
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest import mock

from site_backup import Cloudflare, capture, checked_manifest, object_path, prepare_d1_import, recover

COMMIT = "a" * 40
SQL = """
PRAGMA defer_foreign_keys=ON;
CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY, name TEXT);
INSERT INTO d1_migrations VALUES(1, '0001_fixture.sql');
CREATE TABLE workspaces (id TEXT PRIMARY KEY);
INSERT INTO workspaces VALUES ('issue-tracker'), ('second');
CREATE TABLE users (id INTEGER PRIMARY KEY, workspace TEXT REFERENCES workspaces(id),
                    email TEXT, password TEXT, role TEXT);
INSERT INTO users VALUES (1,'issue-tracker','test@example.invalid','dummy-owner-hash','owner'),
                         (2,'second','test@example.invalid','dummy-member-hash','reporter');
CREATE TABLE sessions (token TEXT PRIMARY KEY, user_id INTEGER REFERENCES users(id));
INSERT INTO sessions VALUES ('fake-token',1);
CREATE TABLE issues (id INTEGER PRIMARY KEY, workspace TEXT REFERENCES workspaces(id), notes BLOB);
INSERT INTO issues VALUES (1,'issue-tracker', X'00FF'),(2,'second', X'0102');
CREATE TABLE files (id TEXT PRIMARY KEY, size INTEGER, issue_id INTEGER REFERENCES issues(id));
INSERT INTO files VALUES ('attachment-1',3,1), ('attachment-2',4,2);
CREATE TABLE api_tokens (id INTEGER PRIMARY KEY, revoked_at INTEGER);
INSERT INTO api_tokens VALUES(1,123);
"""


class FakeCloudflare:
    objects = {"attachment-1": b"a\x00z", "attachment-2": b"\xffxyz", "../../not-a-path": b"extra"}
    sql = SQL

    def inventory(self):
        return {key: {"ETag": '"dummy-etag"', "LastModified": "fixed", "Size": len(contents)}
                for key, contents in self.objects.items()}

    def export_database(self, path):
        path.write_text(self.sql, encoding="utf-8")

    def download(self, key, item, path):
        path.write_bytes(self.objects[key])
        return {"ETag": item["ETag"], "ContentLength": len(self.objects[key]),
                "ContentType": "application/octet-stream", "Metadata": {"origin": "fixture"}}

    # The live database. By default it holds exactly what the dump describes.
    source = None

    def query(self, sql):
        with closing(sqlite3.connect(self.source or ":memory:")) as db:
            if not self.source:
                db.executescript(self.sql)
            cursor = db.execute(sql)
            names = [column[0] for column in cursor.description]
            return [dict(zip(names, row)) for row in cursor.fetchall()]


def d1_literal(value):
    """Write a value the way Wrangler's D1 export does, including its line-break encoding."""
    if value is None:
        return "NULL"
    if isinstance(value, (int, float)):
        return repr(value)
    if isinstance(value, bytes):
        return "X'" + value.hex() + "'"
    quoted = value.replace("'", "''")
    if "\n" not in value and "\r" not in value:
        return "'" + quoted + "'"
    quoted = quoted.replace("\r", "\\r").replace("\n", "\\n")
    return "replace(replace('" + quoted + "','\\r',char(13)),'\\n',char(10))"


def d1_dump(database):
    with closing(sqlite3.connect(database)) as db:
        lines = ["PRAGMA defer_foreign_keys=TRUE;"]
        for name, sql in db.execute("SELECT name, sql FROM sqlite_schema WHERE type='table' ORDER BY rowid"):
            lines.append(sql + ";")
            for row in db.execute(f'SELECT * FROM "{name}"'):
                lines.append(f'INSERT INTO "{name}" VALUES(' + ",".join(map(d1_literal, row)) + ");")
        lines += [sql + ";" for (sql,) in db.execute(
            "SELECT sql FROM sqlite_schema WHERE type IN ('index','trigger') AND sql IS NOT NULL ORDER BY rowid")]
        return "\n".join(lines) + "\n"


class BackupTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.archive = self.root / "archive"
        self.restored = self.root / "restored"
        self.provider = FakeCloudflare()

    def test_roundtrip_preserves_both_projects_credentials_revocations_and_objects(self):
        fingerprint = capture(self.provider, self.archive, COMMIT)
        payload, keys, checks = checked_manifest(self.archive, fingerprint)
        self.assertEqual(checks["exact_text"], [])
        self.assertEqual(checks["fingerprints"]["users"][0], 2)
        self.assertEqual(payload["code_commit"], COMMIT)
        self.assertEqual(payload["objects"][0]["metadata"]["Metadata"], {"origin": "fixture"})
        self.assertEqual(keys, {k: len(v) for k, v in self.provider.objects.items()})
        self.assertEqual(recover(self.archive, fingerprint, self.restored), 3)
        for key, contents in self.provider.objects.items():
            self.assertEqual(object_path(self.restored, key).read_bytes(), contents)
        with closing(sqlite3.connect(self.restored / "database.sqlite")) as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM workspaces").fetchone(), (2,))
            self.assertEqual(db.execute("SELECT password,role FROM users ORDER BY id").fetchall(),
                             [("dummy-owner-hash", "owner"), ("dummy-member-hash", "reporter")])
            self.assertEqual(db.execute("SELECT token FROM sessions").fetchone(), ("fake-token",))
            self.assertEqual(db.execute("SELECT revoked_at FROM api_tokens").fetchone(), (123,))
            self.assertEqual(db.execute("SELECT notes FROM issues WHERE id=1").fetchone(), (b"\x00\xff",))
        with self.assertRaises(FileExistsError):
            recover(self.archive, fingerprint, self.restored)

    def test_actual_tracker_migrations_restore_to_a_fresh_database(self):
        source = self.root / "native-source.sqlite"
        migrations = sorted((Path(__file__).resolve().parents[1] / "drizzle").glob("*.sql"))
        self.assertTrue(migrations)
        with closing(sqlite3.connect(source)) as db:
            db.execute("CREATE TABLE d1_migrations(id INTEGER PRIMARY KEY, name TEXT)")
            for migration in migrations:
                db.executescript(migration.read_text(encoding="utf-8"))
                db.execute("INSERT INTO d1_migrations(name) VALUES(?)", (migration.name,))
            db.commit()
            expected = dict(db.execute("SELECT type || ':' || name, sql FROM sqlite_schema WHERE sql IS NOT NULL"))
            self.provider.sql = "\n".join(db.iterdump()) + "\n"
        self.provider.objects = {}
        fingerprint = capture(self.provider, self.archive, COMMIT)
        self.assertEqual(recover(self.archive, fingerprint, self.restored), 0)
        with closing(sqlite3.connect(self.restored / "database.sqlite")) as db:
            actual = dict(db.execute("SELECT type || ':' || name, sql FROM sqlite_schema WHERE sql IS NOT NULL"))
            self.assertEqual(expected, actual)
            self.assertEqual(db.execute("SELECT name FROM d1_migrations ORDER BY id").fetchall(),
                             [(m.name,) for m in migrations])

    def test_ordered_d1_sql_restores_fk_graph_sequences_and_trigger_side_effects(self):
        self.provider.sql += """
        CREATE TABLE zz_parent(id INTEGER PRIMARY KEY AUTOINCREMENT);
        INSERT INTO zz_parent(id) VALUES (1), (4);
        DELETE FROM zz_parent WHERE id=4;
        CREATE TABLE aa_child(id INTEGER PRIMARY KEY, parent INTEGER REFERENCES zz_parent(id), note TEXT);
        INSERT INTO aa_child VALUES (1, 1, CAST(X'610062' AS TEXT));
        CREATE TABLE audit (message TEXT);
        CREATE TRIGGER audit_child AFTER INSERT ON aa_child BEGIN
          INSERT INTO audit VALUES ('trigger; fired');
        END;
        """
        fingerprint = capture(self.provider, self.archive, COMMIT)
        target = self.root / "prepared"
        self.assertEqual(prepare_d1_import(self.archive, fingerprint, target), 3)
        self.assertEqual([x.name for x in target.iterdir()], ["database.d1.sql"])
        with closing(sqlite3.connect(":memory:")) as db:
            db.execute("PRAGMA foreign_keys=ON")
            db.executescript((target / "database.d1.sql").read_text())
            self.assertEqual(db.execute("PRAGMA foreign_key_check").fetchall(), [])
            self.assertEqual(db.execute("SELECT hex(note) FROM aa_child").fetchone(), ("610062",))
            self.assertEqual(db.execute("SELECT * FROM audit").fetchall(), [])
            self.assertEqual(db.execute("INSERT INTO zz_parent DEFAULT VALUES").lastrowid, 5)
            db.execute("INSERT INTO aa_child VALUES (2,5,'new')")
            self.assertEqual(db.execute("SELECT * FROM audit").fetchall(), [("trigger; fired",)])
        with self.assertRaises(FileExistsError):
            prepare_d1_import(self.archive, fingerprint, target)

    def test_ordered_d1_sql_refuses_tampered_pair_and_cyclic_schema(self):
        fingerprint = capture(self.provider, self.archive, COMMIT)
        object_path(self.archive, "attachment-2").write_bytes(b"nope")
        with self.assertRaisesRegex(ValueError, "checksum"):
            prepare_d1_import(self.archive, fingerprint, self.restored)
        self.assertFalse(self.restored.exists())
        self.provider.sql += "CREATE TABLE cycle(id INTEGER PRIMARY KEY, parent REFERENCES cycle(id));"
        other = self.root / "cyclic"
        other_fingerprint = capture(self.provider, other, COMMIT)
        with self.assertRaisesRegex(ValueError, "acyclic"):
            prepare_d1_import(other, other_fingerprint, self.restored)
        self.assertFalse(self.restored.exists())

    def test_missing_attachment_blocks_snapshot_and_leaves_no_partial_output(self):
        self.provider.objects = {"attachment-2": b"\xffxyz"}
        with self.assertRaisesRegex(ValueError, "Attachment"):
            capture(self.provider, self.archive, COMMIT)
        self.assertFalse(self.archive.exists())

    def test_missing_knowledge_attachment_blocks_snapshot(self):
        self.provider.sql += ("CREATE TABLE knowledge_files (id TEXT PRIMARY KEY, size INTEGER);\n"
                              "INSERT INTO knowledge_files VALUES ('page-file',5);\n")
        with self.assertRaisesRegex(ValueError, "Attachment"):
            capture(self.provider, self.archive, COMMIT)
        self.assertFalse(self.archive.exists())
        self.provider.objects = {**self.provider.objects, "page-file": b"bytes"}
        fingerprint = capture(self.provider, self.archive, COMMIT)
        self.assertEqual(recover(self.archive, fingerprint, self.restored), 4)

    def test_visitor_traffic_logs_stay_out_of_the_backup(self):
        log = "!traffic/v1/2026-12-31/101500123-00000000-0000-4000-8000-000000000000.ndjson.gz"
        attachments = self.provider.objects
        self.provider.objects = {**attachments, log: b"192.0.2.1"}
        original, downloads = self.provider.download, []

        def download(key, item, path):
            downloads.append(key)
            # A new batch of visits during the capture is not a change to the site's data.
            self.provider.objects[log.replace("101500123", "101510456")] = b"192.0.2.2"
            return original(key, item, path)
        self.provider.download = download
        fingerprint = capture(self.provider, self.archive, COMMIT)
        self.assertEqual(sorted(downloads), sorted(attachments))
        _, keys, _ = checked_manifest(self.archive, fingerprint)
        self.assertEqual(set(keys), set(attachments))
        self.assertEqual(recover(self.archive, fingerprint, self.restored), len(attachments))

    def test_changed_bucket_blocks_snapshot(self):
        original = self.provider.inventory
        def changed():
            self.provider.inventory = lambda: {}
            return original()
        self.provider.inventory = changed
        with self.assertRaisesRegex(ValueError, "inventory changed"):
            capture(self.provider, self.archive, COMMIT)
        self.assertFalse(self.archive.exists())

    def test_wrong_fingerprint_or_tampered_object_blocks_recovery(self):
        fingerprint = capture(self.provider, self.archive, COMMIT)
        with self.assertRaisesRegex(ValueError, "fingerprint"):
            recover(self.archive, "0" * 64, self.restored)
        object_path(self.archive, "attachment-1").write_bytes(b"xxx")
        with self.assertRaisesRegex(ValueError, "checksum"):
            recover(self.archive, fingerprint, self.restored)
        self.assertFalse(self.restored.exists())

    def test_sql_cannot_attach_another_database(self):
        self.provider.sql += f"ATTACH DATABASE '{self.root / 'escape.sqlite'}' AS extra;"
        with self.assertRaises(sqlite3.DatabaseError):
            capture(self.provider, self.archive, COMMIT)
        self.assertFalse((self.root / "escape.sqlite").exists())
        self.assertFalse(self.archive.exists())

    def test_text_that_the_d1_dump_encodes_ambiguously_restores_exactly(self):
        source = self.root / "live.sqlite"
        texts = {
            1: "C:\\new\\reports\nsecond line\r\nliteral \\r too",  # literal escapes and real breaks
            2: "only a literal \\n, no line break",
            3: "a real\nline break",
            4: "plain",
        }
        with closing(sqlite3.connect(source)) as db:
            db.executescript(SQL)
            db.execute("CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT)")
            db.executemany("INSERT INTO notes VALUES (?, ?)", texts.items())
            # The application's role trigger must not fire while text is corrected.
            db.execute("CREATE TABLE revoked (user_id INTEGER)")
            db.execute("UPDATE users SET role='C:\\new\nadmin' WHERE id=1")
            db.execute("CREATE TRIGGER revoke AFTER UPDATE OF role ON users BEGIN INSERT INTO revoked VALUES (NEW.id); END")
            db.commit()
        self.provider.sql = d1_dump(source)
        with closing(sqlite3.connect(":memory:")) as naive:
            naive.executescript(self.provider.sql)
            self.assertNotEqual(naive.execute("SELECT body FROM notes WHERE id=1").fetchone()[0], texts[1])
        self.provider.source = source
        fingerprint = capture(self.provider, self.archive, COMMIT)
        exact = json.loads((self.archive / "exact-text.json").read_text(encoding="utf-8"))
        self.assertEqual({(cell["table"], cell["key"][0]) for cell in exact}, {("notes", 1), ("users", 1)})
        recover(self.archive, fingerprint, self.restored)
        prepared = self.root / "prepared"
        prepare_d1_import(self.archive, fingerprint, prepared)
        with closing(sqlite3.connect(":memory:")) as ordered:
            ordered.executescript((prepared / "database.d1.sql").read_text(encoding="utf-8"))
            for db in (sqlite3.connect(self.restored / "database.sqlite"), ordered):
                with closing(db) if db is not ordered else mock.MagicMock():
                    self.assertEqual(dict(db.execute("SELECT id, body FROM notes")), texts)
                    self.assertEqual(db.execute("SELECT role FROM users WHERE id=1").fetchone(), ("C:\\new\nadmin",))
                    self.assertEqual(db.execute("SELECT * FROM revoked").fetchall(), [])
                    self.assertEqual(db.execute("SELECT name FROM sqlite_schema WHERE type='trigger'").fetchall(), [("revoke",)])

    def test_backup_that_cannot_reproduce_d1_fails_capture_and_tampered_text_fails_recovery(self):
        source = self.root / "live.sqlite"
        with closing(sqlite3.connect(source)) as db:
            db.executescript(SQL)
            db.execute("INSERT INTO api_tokens VALUES (2, NULL)")
            db.commit()
        self.provider.source = source  # The dump below misses the second token.
        with self.assertRaisesRegex(ValueError, "fingerprints"):
            capture(self.provider, self.archive, COMMIT)
        self.assertFalse(self.archive.exists())
        self.provider.source = None
        fingerprint = capture(self.provider, self.archive, COMMIT)
        (self.archive / "exact-text.json").write_text("[]\n ", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "Exact text checksum"):
            recover(self.archive, fingerprint, self.restored)
        self.assertFalse(self.restored.exists())

    def test_d1_queries_go_through_wrangler_and_fail_closed(self):
        provider = Cloudflare("a" * 32, "db", "bucket", Path("wrangler.json"))
        reply = json.dumps([{"results": [{"n": 1}], "success": True}])
        with mock.patch("site_backup.subprocess.run",
                        return_value=subprocess.CompletedProcess([], 0, reply, "")) as run:
            self.assertEqual(provider.query("SELECT 1 AS n"), [{"n": 1}])
        command = run.call_args.args[0]
        self.assertEqual(command[:5], ["wrangler", "d1", "execute", "db", "--remote"])
        self.assertIn("--json", command)
        self.assertEqual(command[-2:], ["--command", "SELECT 1 AS n"])
        for result in (subprocess.CompletedProcess([], 1, "", "denied"),
                       subprocess.CompletedProcess([], 0, json.dumps([{"success": False}]), "")):
            with mock.patch("site_backup.subprocess.run", return_value=result):
                with self.assertRaises(ValueError):
                    provider.query("SELECT 1")

    def test_r2_pagination_rejects_repeated_token(self):
        provider = Cloudflare("a" * 32, "db", "bucket", Path("wrangler.json"))
        provider.s3 = lambda *_: {"IsTruncated": True, "NextContinuationToken": "unchanged"}
        with self.assertRaisesRegex(ValueError, "did not advance"):
            provider.inventory()


if __name__ == "__main__":
    unittest.main()
