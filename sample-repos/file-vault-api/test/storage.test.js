import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { resolveTenantFilePath } from "../src/storage.js";

test("allows normal relative file path inside tenant baseDir", () => {
  const base = resolve("/tmp/tenant-vault-root");
  const out = resolveTenantFilePath(base, "reports/q4.pdf");
  assert.ok(out.startsWith(base));
});

test("rejects parent directory traversal ../", () => {
  const base = resolve("/tmp/tenant-vault-root");
  assert.throws(() => resolveTenantFilePath(base, "../../etc/passwd"));
});
