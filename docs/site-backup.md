# Full-site D1 and R2 recovery: operator tool

This is separate from the in-app project TAR export. It preserves the **entire
native D1 SQL dump** (including multiple workspaces, credential records and
migration history) and every R2 object in one fingerprinted directory. It does not
send data through the Issue Tracker website or create a web backup endpoint.

**Hosting boundary:** capture requires provider access to export the live D1
database and to list/read the exact live R2 bucket. The current ChatGPT Sites
deployment does not expose those provider credentials or a supported paired
storage restore. Do not treat this tool, or merging its PR, as clearing the
rollout gate for #65. The tested recovery output is local SQLite and R2 bytes
with their keys and supported S3 metadata, not a hosted recovery or database
rebinding. Neither this tool nor Sites version restore rolls back live data.

## Capture with owner-controlled Cloudflare storage

1. Use a private, encrypted volume with room for the SQL dump, temporary SQLite
   validation copy, and all R2 files. The backup itself is **not encrypted by
   the script**. It contains private issue data, password hashes, session and
   token records, and attachments. Never put it in Git, shared folders, or logs.
2. Verify that the named D1 database and R2 bucket are the bindings of the
   exact deployed Worker revision. Supply a matching Wrangler configuration.
   Use approved Wrangler and AWS CLI credentials with only export, list, and get
   permissions as needed. Use secret storage or the provider's credential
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
hashes, imports SQL into a fresh local SQLite database, checks integrity/foreign
keys and verifies that each attachment row has a matching object and size. It
re-reads the copied SQL, manifest and attachments. The result contains
`database.sqlite` for inspection plus the exact native `database.sql`, object
bytes in `objects/`, and `manifest.json` with original object keys and metadata.
The local paths of objects are the SHA-256 of the original key, not the object
keys themselves.

## Before claiming this is a live rollback path

- Prove a supported extraction **and** restoration method for the actual host.
- Rehearse importing the native SQL into a new isolated D1 database and writing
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
