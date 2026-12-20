import { describe, expect, it } from 'vitest';
import { isResolutionNoteValid, sortIssues, isSosIssue } from '@admin/pages/issues.logic.js';

describe('issues admin logic', () => {
  it('requires a resolution note of at least 5 chars', () => {
    expect(isResolutionNoteValid('')).toBe(false);
    expect(isResolutionNoteValid('ok')).toBe(false);
    expect(isResolutionNoteValid('fixed')).toBe(true);
  });

  it('sorts SOS rows first and highlights SOS', () => {
    const items = [
      { _id:'1', type:'other', createdAt:'2026-12-20T10:00:00Z' },
      { _id:'2', type:'sos', createdAt:'2026-12-20T09:00:00Z' },
      { _id:'3', type:'damaged', createdAt:'2026-12-20T11:00:00Z' },
    ];
    const sorted = sortIssues(items);
    expect(sorted[0].type).toBe('sos');
    expect(isSosIssue(sorted[0])).toBe(true);
    expect(isSosIssue(sorted[1])).toBe(false);
  });
});