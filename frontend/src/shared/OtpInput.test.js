import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import OtpInput from './OtpInput.js';

describe('OtpInput', () => {
  it('renders 4-digit input with label and hint', () => {
    const html = renderToStaticMarkup(
      createElement(OtpInput, { value: '1234', onChange: () => {}, label: 'Pickup OTP (from customer)', hint: '2 attempt(s) left.' })
    );
    expect(html).toContain('Pickup OTP (from customer)');
    expect(html).toContain('4-digit code');
    expect(html).toContain('2 attempt(s) left.');
    expect(html).toContain('maxLength="4"');
    expect(html).toContain('inputMode="numeric"');
  });

  it('renders locked/disabled state', () => {
    const html = renderToStaticMarkup(
      createElement(OtpInput, { value: '', onChange: () => {}, disabled: true, hint: 'OTP locked after too many wrong attempts. Ask admin to override.' })
    );
    expect(html).toContain('disabled');
    expect(html).toContain('OTP locked');
  });
});
