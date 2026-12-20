import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../../admin/src/pages');

function read(name) {
  return fs.readFileSync(path.join(root, name), 'utf8');
}

describe('admin UI API contract', () => {
  it('uses PATCH (not POST) for order cancel endpoint', () => {
    const detail = read('OrderDetailPage.jsx');
    expect(detail).toContain("api.patch(`/api/v1/orders/${id}/cancel`");
    expect(detail).not.toContain("api.post(`/api/v1/orders/${id}/cancel`");
  });

  it('uses correct admin issue resolve path', () => {
    const issues = read('IssuesPage.jsx');
    expect(issues).toContain("api.patch(`/api/v1/admin/issues/${selected._id}`");
    expect(issues).not.toContain('/resolve`');
  });

  it('uses admin assign endpoint with POST', () => {
    const detail = read('OrderDetailPage.jsx');
    expect(detail).toContain("api.post(`/api/v1/admin/orders/${id}/assign`");
  });
});