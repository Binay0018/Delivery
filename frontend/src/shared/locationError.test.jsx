/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LocationErrorBoundary,
  locationErrorMessage,
  locationErrorType,
} from './LocationErrorBoundary.jsx';
import { geolocationErrorMessage } from './useLocationSharing.js';

describe('location error mapping', () => {
  it('maps code 1 (denied) to the permission message', () => {
    expect(locationErrorType(1)).toBe('permission-denied');
    expect(locationErrorMessage(1)).toBe('Location permission denied.');
    expect(geolocationErrorMessage({ code: 1 })).toMatch(/permission was denied/i);
  });

  it('maps code 2 (unavailable) to the unavailable message', () => {
    expect(locationErrorType(2)).toBe('position-unavailable');
    expect(locationErrorMessage(2)).toBe('Unable to determine your location. Please try again.');
    expect(geolocationErrorMessage({ code: 2 })).toMatch(/location is unavailable/i);
  });

  it('maps code 3 (timeout) to the timeout message', () => {
    expect(locationErrorType(3)).toBe('timeout');
    expect(locationErrorMessage(3)).toBe('Location request timed out. Please try again.');
    expect(geolocationErrorMessage({ code: 3 })).toMatch(/timed out/i);
  });
});

describe('LocationErrorBoundary', () => {
  afterEach(cleanup);

  it('renders the denied message and enable-location help for code 1', () => {
    render(<LocationErrorBoundary enabled={false} errorCode={1} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Location permission denied.');
    expect(screen.getByText('How to enable location')).toBeInTheDocument();
  });

  it('renders the unavailable message for code 2', () => {
    render(<LocationErrorBoundary enabled={false} errorCode={2} />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Unable to determine your location. Please try again.',
    );
  });

  it('renders the timeout message for code 3', () => {
    render(<LocationErrorBoundary enabled={false} errorCode={3} />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Location request timed out. Please try again.',
    );
  });

  it('reports the mapped type to onError', async () => {
    const onError = vi.fn();
    render(<LocationErrorBoundary enabled={false} errorCode={2} onError={onError} />);
    expect(onError).toHaveBeenCalledWith('position-unavailable');
  });

  it('shows nothing when permission is granted and no error code is given', async () => {
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: { query: vi.fn().mockResolvedValue({ state: 'granted' }) },
    });
    const { container } = render(<LocationErrorBoundary enabled />);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(container.textContent).toBe('');
  });
});
