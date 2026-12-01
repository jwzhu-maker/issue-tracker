import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path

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
        payload, keys = checked_manifest(self.archive, fingerprint)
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

    def test_r2_pagination_rejects_repeated_token(self):
        provider = Cloudflare("a" * 32, "db", "bucket", Path("wrangler.json"))
        provider.s3 = lambda *_: {"IsTruncated": True, "NextContinuationToken": "unchanged"}
        with self.assertRaisesRegex(ValueError, "did not advance"):
            provider.inventory()


if __name__ == "__main__":
    unittest.main()
