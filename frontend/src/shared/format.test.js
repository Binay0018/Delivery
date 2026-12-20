import { describe, expect, it } from 'vitest';
import {
  ORDER_STATUS,
  customerCanCancel,
  driverNextAction,
  formatAddress,
  formatCurrency,
  formatDateTime,
  formatDistance,
  formatDuration,
  formatTime,
  isTerminalStatus,
  statusLabel,
  trackingActive,
  validCoordinates,
} from './format.js';

describe('order format helpers', () => {
  it('maps known statuses to labels and falls back for unknown values', () => {
    expect(statusLabel('pending')).toBe('Pending');
    expect(statusLabel('picked_up')).toBe('Picked up');
    expect(statusLabel('in_transit')).toBe('In transit');
    expect(statusLabel('delivered')).toBe('Delivered');
    expect(statusLabel(undefined)).toBe('Unknown');
  });

  it('describes the driver next action along the state machine', () => {
    expect(driverNextAction(ORDER_STATUS.ASSIGNED)).toEqual({
      nextStatus: ORDER_STATUS.PICKED_UP,
      label: 'Confirm pickup',
    });
    expect(driverNextAction(ORDER_STATUS.PICKED_UP)).toEqual({
      nextStatus: ORDER_STATUS.IN_TRANSIT,
      label: 'Start transit',
    });
    expect(driverNextAction(ORDER_STATUS.IN_TRANSIT)).toEqual({
      nextStatus: ORDER_STATUS.DELIVERED,
      label: 'Mark delivered',
    });
    expect(driverNextAction(ORDER_STATUS.PENDING)).toBeNull();
    expect(driverNextAction(ORDER_STATUS.DELIVERED)).toBeNull();
    expect(driverNextAction(ORDER_STATUS.CANCELLED)).toBeNull();
  });

  it('matches backend cancellation and tracking rules', () => {
    expect(customerCanCancel(ORDER_STATUS.PENDING)).toBe(true);
    expect(customerCanCancel(ORDER_STATUS.ASSIGNED)).toBe(true);
    expect(customerCanCancel(ORDER_STATUS.PICKED_UP)).toBe(false);
    expect(customerCanCancel(ORDER_STATUS.IN_TRANSIT)).toBe(false);

    expect(trackingActive(ORDER_STATUS.ASSIGNED)).toBe(true);
    expect(trackingActive(ORDER_STATUS.PICKED_UP)).toBe(true);
    expect(trackingActive(ORDER_STATUS.IN_TRANSIT)).toBe(true);
    expect(trackingActive(ORDER_STATUS.PENDING)).toBe(false);
    expect(trackingActive(ORDER_STATUS.DELIVERED)).toBe(false);

    expect(isTerminalStatus(ORDER_STATUS.DELIVERED)).toBe(true);
    expect(isTerminalStatus(ORDER_STATUS.CANCELLED)).toBe(true);
    expect(isTerminalStatus(ORDER_STATUS.IN_TRANSIT)).toBe(false);
  });

  it('formats addresses, dates and coordinates defensively', () => {
    expect(formatAddress({ address: '12 MG Road', lat: 12.9716, lng: 77.5946 })).toBe(
      '12 MG Road (12.9716, 77.5946)',
    );
    expect(formatAddress({ address: '12 MG Road', lat: null, lng: null })).toBe('12 MG Road');
    expect(formatAddress(null)).toBe('—');

    expect(formatDateTime('2026-01-02T03:04:05.000Z')).toContain('2026');
    expect(formatDateTime('not-a-date')).toBe('—');
    expect(formatDateTime(null)).toBe('—');
    expect(formatTime('2026-01-02T03:04:05.000Z')).not.toBe('—');
    expect(formatTime('')).toBe('—');

    expect(validCoordinates({ lat: 12.9716, lng: 77.5946 })).toBe(true);
    expect(validCoordinates({ lat: 0, lng: 0 })).toBe(true);
    expect(validCoordinates({ lat: null, lng: 77.5946 })).toBe(false);
    expect(validCoordinates({})).toBe(false);
    expect(validCoordinates(undefined)).toBe(false);
  });

  it('formats INR fares, distances and durations for the booking UI', () => {
    expect(formatCurrency(52.5)).toBe('₹52.50');
    expect(formatCurrency(140.7, 'INR')).toBe('₹140.70');
    expect(formatCurrency(123456.78)).toContain('1,23,456.78');
    expect(formatCurrency(0)).toBe('₹0.00');
    expect(formatCurrency(null)).toBe('—');
    expect(formatCurrency(undefined)).toBe('—');
    expect(formatCurrency('not-a-number')).toBe('—');

    expect(formatDistance(0)).toBe('0 m');
    expect(formatDistance(850)).toBe('850 m');
    expect(formatDistance(1000)).toBe('1.0 km');
    expect(formatDistance(1300)).toBe('1.3 km');
    expect(formatDistance(-1)).toBe('—');
    expect(formatDistance(null)).toBe('—');

    expect(formatDuration(30)).toBe('1 min');
    expect(formatDuration(600)).toBe('10 min');
    expect(formatDuration(3600)).toBe('1 hr');
    expect(formatDuration(5400)).toBe('1 hr 30 min');
    expect(formatDuration(-5)).toBe('—');
    expect(formatDuration(undefined)).toBe('—');
  });
});
