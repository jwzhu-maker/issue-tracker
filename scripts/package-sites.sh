#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
test -s dist/server/index.js
test -s dist/client/tracker.js
cmp .openai/hosting.json dist/.openai/hosting.json
diff -qr drizzle dist/.openai/drizzle
node --input-type=module <<'JS'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const readJson = file => JSON.parse(readFileSync(file, "utf8"));
const { d1 } = readJson(".openai/hosting.json");
const config = readJson("dist/server/wrangler.json");
const binding = config.d1_databases.find(database => database.binding === d1);
assert.ok(binding?.migrations_dir, "Missing D1 migration directory in the built Worker");
assert.equal(resolve("dist/server", binding.migrations_dir), resolve("drizzle"));
const journal = readJson("drizzle/meta/_journal.json");
for (const entry of journal.entries) {
  assert.ok(readFileSync(`drizzle/${entry.tag}.sql`, "utf8").trim(), `Empty migration: ${entry.tag}`);
}
JS

mkdir -p outputs
archive="outputs/issue-tracker-$(git rev-parse HEAD).tar"
pending="$(mktemp "outputs/.package-XXXXXXXX")"
trap 'rm -f "$pending"' EXIT
tar --exclude='*.map' --exclude='.vite' --exclude='.wrangler' \
  -cf "$pending" .openai/hosting.json drizzle dist/.openai dist/server dist/client
mv "$pending" "$archive"
echo "$archive"
