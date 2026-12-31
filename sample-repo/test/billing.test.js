import test from "node:test";
import assert from "node:assert/strict";
import { calculateInvoice } from "../src/billing.js";

test("applies percentage coupon before computing tax", () => {
  const res = calculateInvoice([{ price: 100, qty: 1 }], {
    couponPct: 20,
    taxRate: 0.1,
  });
  assert.equal(res.subtotal, 100);
  assert.equal(res.discount, 20);
  assert.equal(res.tax, 8);
  assert.equal(res.total, 88);
});

test("applies percentage coupon and fixed credit before tax", () => {
  const res = calculateInvoice(
    [
      { price: 40, qty: 2 },
      { price: 20, qty: 1 },
    ],
    {
      couponPct: 10,
      fixedCredit: 10,
      taxRate: 0.1,
    },
  );
  assert.equal(res.subtotal, 100);
  assert.equal(res.discount, 20);
  assert.equal(res.tax, 8);
  assert.equal(res.total, 88);
});
