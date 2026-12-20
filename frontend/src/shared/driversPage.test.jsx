import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('@shared/api.js', () => ({
  api: { get: vi.fn(async () => ({ data: { data: { drivers: [] }, meta: { total: 0, page: 1, totalPages: 1 } } })), patch: vi.fn(), getUri: vi.fn(() => '') },
  describeApiError: (e) => e?.message || 'err',
}));
vi.mock('@admin/App.jsx', () => ({
  useToast: () => ({ push: vi.fn() }),
}));

import DriversPage from '@admin/pages/DriversPage.jsx';

describe('DriversPage', () => {
  it('renders pending tab, filters and table headers', () => {
    const html = renderToStaticMarkup(<DriversPage onChanged={() => {}} />);
    expect(html).toContain('Pending');
    expect(html).toContain('Approved');
    expect(html).toContain('Rejected');
    expect(html).toContain('Search');
    expect(html).toContain('Name');
    expect(html).toContain('Documents');
    expect(html).toContain('Status');
  });
});