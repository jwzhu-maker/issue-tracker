# Full-site D1 and R2 recovery: operator tool

This is separate from the in-app project TAR export. It preserves the **entire
native D1 SQL dump** (including multiple workspaces, credential records and
migration history) and every R2 object except the traffic archive in one fingerprinted
directory. It does not send data through the Issue Tracker website or create a web
backup endpoint.

The traffic archive under `!traffic/` holds visitor IP addresses, which the site deletes
after 31 days. Capture leaves it out, so a backup cannot keep them for longer. A backup
captured with an earlier version of this tool can still contain these logs. Delete it
once you have a new one.

**Hosting boundary:** capture requires provider access to export the live D1
database and to list/read the exact live R2 bucket. The current ChatGPT Sites
deployment does not expose those provider credentials or a supported paired
storage restore. Do not treat this tool, or merging its PR, as clearing the
rollout gate for #65. The tested recovery output is local SQLite, an ordered D1 import
file, and R2 bytes with their original keys and supported S3 metadata. Hosted
recovery and database rebinding were not exercised. Neither this tool nor Sites version restore rolls back live data.

## Capture with owner-controlled Cloudflare storage

1. Use a private, encrypted volume with room for the SQL dump, temporary SQLite
   validation copy, and all R2 files. The backup itself is **not encrypted by
   the script**. It contains private issue data, password hashes, session and
   token records, and attachments. Never put it in Git, shared folders, or logs.
2. Verify that the named D1 database and R2 bucket are the bindings of the
   exact deployed Worker revision. Supply a matching Wrangler configuration.
   Use approved Wrangler and AWS CLI credentials with only D1 export and read-query,
   R2 list, and get permissions as needed. Use secret storage or the provider's credential
   mechanism; never paste secrets into a command or into this document.
3. Pause **all** writers, including direct API calls, session/account updates,
   uploads, cleanup, scheduled maintenance and mail jobs; drain in-flight work.
   Do not just block the frontend. Keep the stop in effect through capture.
   The flag below is an operator attestation, not a lock. The inventory
   recheck detects some concurrent changes, but cannot replace this barrier.
   Have a separate reconciliation plan for writes and revocations after backup.

```sh
python3 scripts/site_backup.py capture \
  --account "$CF_ACCOUNT_ID" --database "$D1_DATABASE_NAME" --bucket "$R2_BUCKET" \
  --config "$WRANGLER_CONFIG" --commit "$DEPLOYED_COMMIT" --writers-drained \
  --destination "$ENCRYPTED_BACKUP_ROOT/incident-pair"
```

Wrangler's D1 dump writes text that contains a line break with `\n` and `\r` markers,
so text that also contains a literal backslash-n or backslash-r (Windows paths, code,
logs) cannot be told apart in the dump. Capture therefore runs read-only queries on the
live D1 database after the export. It stores the exact bytes of every such cell in
`exact-text.json`, and records per-column fingerprints in the manifest: row counts,
value counts, byte lengths, line feeds and backslashes. Capture fails unless the dump,
corrected with the exact text, reproduces every fingerprint. Backups from the first
version of this tool lack these checks and are refused; capture a new one.

Record the printed manifest SHA-256 in a separate trusted private location and
keep that fingerprint with the release decision. A failed run cleans up its
incomplete output on ordinary errors; after an interrupted process, never use
its directory unless a fingerprint was successfully recorded and verification
passes. Keep the verified backup immutable and restrict access.

## Rehearse recovery

```sh
python3 scripts/site_backup.py recover-local \
  --backup "$ENCRYPTED_BACKUP_ROOT/incident-pair" \
  --manifest-sha256 "$EXPECTED_FINGERPRINT" \
  --destination "$ENCRYPTED_BACKUP_ROOT/fresh-rehearsal"
```

The destination must not exist. The tool verifies the manifest and all payload
hashes, imports SQL into a fresh local SQLite database, applies the exact text with
the affected tables' triggers suspended, and requires the D1 fingerprints. It then
checks integrity/foreign keys and verifies that each attachment row has a matching
object and size. It
re-reads the copied SQL, manifest and attachments. The result contains
`database.sqlite` for inspection plus the exact native `database.sql`, `exact-text.json`, object
bytes in `objects/`, and `manifest.json` with original object keys and metadata.
The local paths of objects are the SHA-256 of the original key, not the object
keys themselves.

## Prepare SQL for a fresh D1 target

Wrangler’s native local dump did not import directly into fresh local D1:
dependent rows appeared before their referenced tables. Keep the original
dump and manifest intact. Generate an ordered SQL file from the verified pair
in a new private directory on the same encrypted volume:

```sh
python3 scripts/site_backup.py prepare-d1-import \
  --backup "$ENCRYPTED_BACKUP_ROOT/incident-pair" \
  --manifest-sha256 "$EXPECTED_FINGERPRINT" \
  --destination "$ENCRYPTED_BACKUP_ROOT/ordered-import"
```

The command checks the SQL and every object against the manifest, writes all
tables before inserting data in foreign-key order, and restores sequences before
installing indexes, views and triggers. It checks the generated SQL by replaying
it with foreign keys enabled and comparing the result with the D1 fingerprints. Text
containing a carriage return or NUL is written as its exact UTF-8 bytes. It refuses cyclic foreign keys and virtual tables.
It does not connect to D1 or R2. Treat the resulting SQL like the original
backup, and allow room for the ordered SQL and a temporary SQLite copy.

For a local rehearsal, use a disposable Wrangler configuration and a fresh
local persistence directory. This command does not apply the migrations first:
the import contains both schema and applied migration history.

```sh
wrangler d1 execute "$DISPOSABLE_DB" --local --config "$REHEARSAL_CONFIG" \
  --persist-to "$EMPTY_LOCAL_STATE" \
  --file "$ENCRYPTED_BACKUP_ROOT/ordered-import/database.d1.sql"
```

Restore each attachment into the paired isolated R2 target using the original
key, bytes and metadata from the manifest. The tool does not upload objects.
The local rehearsal compared all 18 tables, including 23 migration records and
sequences, and verified the original app’s sign-in, workspace isolation, and
attachment reads and writes with two synthetic workspaces. Do not use the local
result as evidence that the hosted provider accepts the same import.

## Before claiming this is a live rollback path

- Prove a supported extraction **and** restoration method for the actual host.
- Rehearse importing the ordered SQL into a new isolated D1 database and writing
  each object under its **original** key into a new private R2 bucket. Recover
  their ordinary HTTP/custom metadata from the manifest, then re-read and hash
  every object. Do not import over existing production data. D1 and R2 are
  separate operations; keep traffic/jobs and outbound mail off until both pass.
- Bind the matching old Worker version to that pair. Retrieve required runtime
  secrets/configuration from their existing protected source, not from this
  archive. Verify existing sign-ins, scoped reads/writes and attachment bytes in
  at least two workspaces, plus attachment write/download. Test that stale
  sessions or tokens revoked after the snapshot cannot become valid again.
  Reconcile post-backup writes and outbound mail history before any live switch.
- This PR makes no claim about native Sites backup, live cutover, recovery time,
  safe credential reuse after a rollback, or rolling back newer production writes.
  Keep production unchanged until the actual restore has been rehearsed and the
  go/no-go criteria have been agreed.

Provider references: [D1 import/export](https://developers.cloudflare.com/d1/best-practices/import-export-data/),
[R2 conditional operations](https://developers.cloudflare.com/r2/api/s3/conditional-operations/).

Run tests with `python3 -m unittest discover -s scripts -p site_backup_test.py -v`.
