import { describe, expect, it } from 'vitest';
import { buildOrdersQuery, isReasonValid, validateRefundAmount } from '@admin/pages/orderActions.logic.js';

describe('orders admin logic', () => {
  it('builds query from filter state', () => {
    const qs = buildOrdersQuery({ status:'pending', from:'2026-12-01', to:'2026-12-02', vehicleType:'two_wheeler', search:'  LT-123  ' }, 2);
    expect(qs).toContain('page=2');
    expect(qs).toContain('status=pending');
    expect(qs).toContain('vehicleType=two_wheeler');
    expect(qs).toContain('search=LT-123');
    expect(qs).toContain('from=');
    expect(qs).toContain('to=');
  });

  it('cancel/override reason requires at least 5 chars', () => {
    expect(isReasonValid('')).toBe(false);
    expect(isReasonValid('nope')).toBe(false);
    expect(isReasonValid('valid reason')).toBe(true);
  });

  it('refund rejects amount above refundable maximum', () => {
    expect(validateRefundAmount(50, 3000).ok).toBe(false); // 5000 paise > 3000
    expect(validateRefundAmount(30, 3000).ok).toBe(true);
    expect(validateRefundAmount(30.01, 3000).ok).toBe(false);
    expect(validateRefundAmount(0, 3000).ok).toBe(false);
  });
});