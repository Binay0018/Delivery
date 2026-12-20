import { describe, expect, it } from 'vitest';
import { canApproveDriver, isRejectReasonValid, missingDriverDocs, applyDriverUpdate } from '@admin/pages/driverApprovals.logic.js';

describe('driver approvals logic', () => {
  it('disables approval when a required document is missing', () => {
    const driver = {
      documents: [{ kind: 'driving_license' }, { kind: 'vehicle_rc' }], // missing insurance
      missingFields: [],
    };
    expect(missingDriverDocs(driver)).toContain('insurance');
    expect(canApproveDriver(driver)).toBe(false);
  });

  it('allows approval when docs and fields are complete', () => {
    const driver = {
      documents: [{ kind: 'driving_license' }, { kind: 'vehicle_rc' }, { kind: 'insurance' }],
      missingFields: [],
    };
    expect(canApproveDriver(driver)).toBe(true);
  });

  it('requires reject reason of at least 5 characters', () => {
    expect(isRejectReasonValid('')).toBe(false);
    expect(isRejectReasonValid('no')).toBe(false);
    expect(isRejectReasonValid('bad')).toBe(false);
    expect(isRejectReasonValid('clear')).toBe(true);
    expect(isRejectReasonValid('  docs missing  ')).toBe(true);
  });

  it('updates the approved row without full reload', () => {
    const rows = [{ user: { id: 'd1' }, approvalStatus: 'pending' }, { user: { id: 'd2' }, approvalStatus: 'pending' }];
    const updated = { user: { id: 'd1' }, approvalStatus: 'approved' };
    const next = applyDriverUpdate(rows, updated);
    expect(next[0].approvalStatus).toBe('approved');
    expect(next[1].approvalStatus).toBe('pending');
  });
});