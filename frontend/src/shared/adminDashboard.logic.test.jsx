/** @vitest-environment jsdom */
import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { BarChart, LineChart } from '@admin/components/Charts.jsx';
import { validatePricingRow } from '@admin/pages/PricingPage.jsx';
import { validateRefund, refundableAmount } from '@admin/pages/PaymentsPage.jsx';
import { rangeToFrom } from '@admin/pages/DashboardPage.jsx';

describe('admin charts', () => {
  it('renders bars for sample data', () => {
    const html = renderToStaticMarkup(<BarChart data={[{date:'2026-12-01',count:3},{date:'2026-12-02',count:5}]} valueKey="count" label="Orders" />);
    expect(html).toContain('<rect');
    expect(html).toContain('Orders');
  });

  it('renders line points for sample data', () => {
    const html = renderToStaticMarkup(<LineChart data={[{date:'2026-12-01',amountRupees:100},{date:'2026-12-02',amountRupees:250}]} valueKey="amountRupees" label="INR" />);
    expect(html).toContain('<circle');
    expect(html).toContain('INR');
  });

  it('shows empty state when no data', () => {
    const bar = renderToStaticMarkup(<BarChart data={[]} />);
    const line = renderToStaticMarkup(<LineChart data={[]} />);
    expect(bar).toContain('No data for this range');
    expect(line).toContain('No data for this range');
  });
});

describe('dashboard range selector query', () => {
  it('changes from/to range based on selected days', () => {
    const now = new Date('2026-12-20T12:00:00Z');
    const r7 = rangeToFrom(7, now);
    const r30 = rangeToFrom(30, now);
    expect(r7.to).toBe(now.toISOString());
    expect(r7.from).toBe(new Date('2026-12-13T12:00:00Z').toISOString());
    expect(r30.from).toBe(new Date('2026-11-20T12:00:00Z').toISOString());
    expect(r30.to).toBe(r7.to);
  });
});

describe('pricing validation', () => {
  it('rejects negatives and requires capacity > 0', () => {
    const errs = validatePricingRow({ baseFare:-1, includedKm:0, perKm:0, perMinute:0, minimumFare:0, platformFee:0, gstRate:0, capacityKg:0 });
    expect(errs.baseFare).toBeTruthy();
    expect(errs.capacityKg).toBe('Capacity must be > 0');
  });
  it('accepts valid row', () => {
    const errs = validatePricingRow({ baseFare:50, includedKm:2, perKm:10, perMinute:1, minimumFare:60, platformFee:5, gstRate:5, capacityKg:10 });
    expect(Object.keys(errs).length).toBe(0);
  });
});

describe('refund cap', () => {
  it('rejects amount above refundable maximum', () => {
    const p = { amountPaise: 5000, refundedPaise: 2000 }; // refundable 3000
    expect(refundableAmount(p)).toBe(3000);
    expect(validateRefund(31, p).ok).toBe(false);
    expect(validateRefund(30, p).ok).toBe(true);
    expect(validateRefund(0, p).ok).toBe(false);
  });
});