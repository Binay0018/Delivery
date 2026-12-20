/** @vitest-environment jsdom */
import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

const mockGet = vi.fn();
const mockPatch = vi.fn();
vi.mock('@shared/api.js', () => ({
  api: {
    get: (...args) => mockGet(...args),
    patch: (...args) => mockPatch(...args),
    getUri: () => '/doc',
  },
  describeApiError: (e) => e?.message || 'err',
}));
vi.mock('@admin/App.jsx', () => ({
  useToast: () => ({ push: vi.fn() }),
}));

import DriversPage from '@admin/pages/DriversPage.jsx';

const pendingDriver = {
  user: { id: 'd1', _id: 'd1', name: 'Pending One', email: 'p1@test.com', phone: '999' },
  approvalStatus: 'pending',
  vehicleType: 'two_wheeler',
  vehicleNumber: 'KA01',
  missingFields: [],
  documents: [{ kind: 'driving_license' }, { kind: 'vehicle_rc' }, { kind: 'insurance' }],
};

describe('DriversPage DOM interaction', () => {
  beforeEach(() => {
    mockGet.mockReset();
    mockPatch.mockReset();
    mockGet.mockImplementation((url) => {
      if (url.startsWith('/api/v1/admin/drivers?')) {
        return Promise.resolve({ data: { data: { drivers: [pendingDriver] }, meta: { total: 1, page: 1, totalPages: 1 } } });
      }
      if (url.includes('/api/v1/admin/drivers/d1')) {
        return Promise.resolve({ data: { data: { driver: pendingDriver, audit: [] } } });
      }
      return Promise.resolve({ data: { data: {}, meta: { total: 0 } } });
    });
  });

  it('reject dialog requires reason >= 5 chars and enables submit when valid', async () => {
    render(<DriversPage onChanged={() => {}} />);

    // wait for row
    expect(await screen.findByText('Pending One')).toBeInTheDocument();

    // open review
    fireEvent.click(screen.getByRole('button', { name: 'Review' }));
    expect(await screen.findByText(/Review: Pending One/)).toBeInTheDocument();

    // open reject dialog
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    expect(await screen.findByText('Reject driver', { selector: 'h3' })).toBeInTheDocument();

    const reasonBox = screen.getByPlaceholderText('Reason for rejection...');
    const submit = screen.getByRole('button', { name: 'Reject driver' });
    expect(submit).toBeDisabled();

    fireEvent.change(reasonBox, { target: { value: 'no' } });
    expect(submit).toBeDisabled();

    fireEvent.change(reasonBox, { target: { value: 'Documents unclear' } });
    expect(submit).not.toBeDisabled();
  });
});