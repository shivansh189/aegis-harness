import test from "node:test";
import assert from "node:assert/strict";
import { buildSelectQuery } from "../src/query.js";

test("parameterizes WHERE filter values instead of string interpolation", () => {
  const q = buildSelectQuery({
    table: "orders",
    filters: { customer_id: "cust_1' OR '1'='1" },
  });
  assert.ok(q.sql.includes("$1"), "Expected positional parameter $1");
  assert.ok(!q.sql.includes("OR '1'='1"), "Raw untrusted value must not appear in SQL string");
  assert.deepEqual(q.params, ["cust_1' OR '1'='1"]);
});
