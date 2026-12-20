import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('@shared/auth.jsx', () => ({
  useAuth: () => ({ user: { name: 'Cust', role: 'customer' }, logout: () => {} }),
}));

import RoleMismatch from '@shared/components/RoleMismatch.jsx';

describe('Role guard / mismatch', () => {
  it('shows mismatch screen for non-admin user', () => {
    const html = renderToStaticMarkup(<RoleMismatch expectedRole="admin" otherAppUrl="http://localhost:5173" otherAppLabel="customer app" />);
    expect(html).toContain('This app is for admin accounts');
    expect(html).toContain('customer');
    expect(html).toContain('Sign out');
  });
});