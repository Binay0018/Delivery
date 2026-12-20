import { describe, expect, it } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import StatusBadge from './components/StatusBadge.jsx';
import { ORDER_STATUS, customerCanCancel, statusLabel } from './format.js';

describe('Phase 2.6 dispatch UI helpers', () => {
  it('labels and allows cancel for no_driver_found', () => {
    expect(ORDER_STATUS.NO_DRIVER_FOUND).toBe('no_driver_found');
    expect(statusLabel('no_driver_found')).toBe('No driver found');
    expect(customerCanCancel('no_driver_found')).toBe(true);
  });

  it('renders StatusBadge for no_driver_found', () => {
    const html = renderToStaticMarkup(React.createElement(StatusBadge, { status: 'no_driver_found' }));
    expect(html).toContain('No driver found');
    expect(html).toContain('status-no_driver_found');
  });
});
