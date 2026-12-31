/**
 * Multi-currency invoice & coupon calculator.
 * BUG: Tax is currently computed on raw subtotal BEFORE applying discounts!
 */
export function calculateInvoice(items, options = {}) {
  const taxRate = options.taxRate ?? 0;
  const couponPct = options.couponPct ?? 0;
  const fixedCredit = options.fixedCredit ?? 0;

  const subtotal = items.reduce((sum, item) => sum + item.price * item.qty, 0);
  const tax = subtotal * taxRate;
  const percentDiscount = subtotal * (couponPct / 100);
  const total = subtotal + tax - percentDiscount - fixedCredit;

  return {
    subtotal,
    discount: percentDiscount + fixedCredit,
    tax,
    total,
  };
}
