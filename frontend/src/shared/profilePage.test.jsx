/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockGet = vi.fn();

vi.mock('@shared/auth.jsx', () => ({
  useAuth: () => ({
    user: { name: 'Test Customer', email: 'test@example.com', role: 'customer' },
    logout: vi.fn(),
  }),
}));

vi.mock('@shared/api.js', () => ({
  api: { get: (...args) => mockGet(...args) },
  describeApiError: (error) => error?.message || 'API error',
}));

import ProfilePage from '@customer/pages/ProfilePage.jsx';

describe('ProfilePage saved addresses', () => {
  beforeEach(() => {
    mockGet.mockReset();
  });

  afterEach(cleanup);

  it('lists the saved addresses returned by the API', async () => {
    mockGet.mockResolvedValue({
      data: {
        data: {
          addresses: [
            { label: 'Home', address: '123 Test St' },
            { label: 'Work', address: '456 Sample Ave' },
          ],
        },
      },
    });

    render(<ProfilePage />);

    expect(await screen.findByText(/123 Test St/, { selector: 'li' })).toBeInTheDocument();
    expect(await screen.findByText(/456 Sample Ave/, { selector: 'li' })).toBeInTheDocument();
    expect(mockGet).toHaveBeenCalledWith('/api/v1/auth/addresses');
  });

  it('shows the empty state when there are no addresses', async () => {
    mockGet.mockResolvedValue({ data: { data: { addresses: [] } } });

    render(<ProfilePage />);

    expect(await screen.findByText(/No saved addresses yet/)).toBeInTheDocument();
  });

  it('shows an error notice when the API call fails', async () => {
    mockGet.mockRejectedValue(new Error('Network error'));

    render(<ProfilePage />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Network error');
  });
});
