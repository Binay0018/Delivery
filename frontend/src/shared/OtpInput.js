import { createElement } from 'react';

export default function OtpInput({ value, onChange, disabled = false, label = 'OTP code', hint = '' }) {
  return createElement(
    'label',
    { className: 'field' },
    createElement('span', null, label),
    createElement('input', {
      type: 'text',
      inputMode: 'numeric',
      pattern: '\\d{4}',
      maxLength: 4,
      value,
      onChange: (event) => onChange(event.target.value.replace(/\D/g, '').slice(0, 4)),
      placeholder: '4-digit code',
      disabled,
      'aria-label': '4-digit OTP code',
    }),
    hint ? createElement('span', { className: 'muted small' }, hint) : null,
  );
}
