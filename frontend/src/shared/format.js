export const ORDER_STATUS = Object.freeze({
  PENDING: 'pending',
  NO_DRIVER_FOUND: 'no_driver_found',
  ASSIGNED: 'assigned',
  PICKED_UP: 'picked_up',
  IN_TRANSIT: 'in_transit',
  DELIVERED: 'delivered',
  CANCELLED: 'cancelled',
});

const STATUS_LABELS = Object.freeze({
  [ORDER_STATUS.PENDING]: 'Pending',
  [ORDER_STATUS.NO_DRIVER_FOUND]: 'No driver found',
  [ORDER_STATUS.ASSIGNED]: 'Assigned',
  [ORDER_STATUS.PICKED_UP]: 'Picked up',
  [ORDER_STATUS.IN_TRANSIT]: 'In transit',
  [ORDER_STATUS.DELIVERED]: 'Delivered',
  [ORDER_STATUS.CANCELLED]: 'Cancelled',
});

export function statusLabel(status) {
  return STATUS_LABELS[status] ?? status ?? 'Unknown';
}

export function isTerminalStatus(status) {
  return status === ORDER_STATUS.DELIVERED || status === ORDER_STATUS.CANCELLED;
}

export function trackingActive(status) {
  return (
    status === ORDER_STATUS.ASSIGNED ||
    status === ORDER_STATUS.PICKED_UP ||
    status === ORDER_STATUS.IN_TRANSIT
  );
}

export function customerCanCancel(status) {
  return status === ORDER_STATUS.PENDING || status === ORDER_STATUS.NO_DRIVER_FOUND || status === ORDER_STATUS.ASSIGNED;
}

export function driverNextAction(status) {
  switch (status) {
    case ORDER_STATUS.ASSIGNED:
      return { nextStatus: ORDER_STATUS.PICKED_UP, label: 'Confirm pickup' };
    case ORDER_STATUS.PICKED_UP:
      return { nextStatus: ORDER_STATUS.IN_TRANSIT, label: 'Start transit' };
    case ORDER_STATUS.IN_TRANSIT:
      return { nextStatus: ORDER_STATUS.DELIVERED, label: 'Mark delivered' };
    default:
      return null;
  }
}

export function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

export function formatTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';

  return new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(date);
}

export function formatCurrency(amount, currency = 'INR') {
  const value = Number(amount);
  if (amount === null || amount === undefined || amount === '' || !Number.isFinite(value)) {
    return '—';
  }

  if (currency === 'INR') {
    const formatted = new Intl.NumberFormat('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
    return `₹${formatted}`;
  }

  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(value);
  } catch {
    return `${currency} ${value.toFixed(2)}`;
  }
}

export function formatDistance(meters) {
  const value = Number(meters);
  if (meters === null || meters === undefined || meters === '' || !Number.isFinite(value) || value < 0) {
    return '—';
  }
  if (value < 1000) return `${Math.round(value)} m`;
  return `${(value / 1000).toFixed(1)} km`;
}

export function formatDuration(seconds) {
  const value = Number(seconds);
  if (seconds === null || seconds === undefined || seconds === '' || !Number.isFinite(value) || value < 0) {
    return '—';
  }

  const minutes = Math.max(1, Math.ceil(value / 60));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return remainingMinutes > 0 ? `${hours} hr ${remainingMinutes} min` : `${hours} hr`;
}

export function formatAddress(address) {
  if (!address) return '—';
  const parts = [address.address];
  if (Number.isFinite(address.lat) && Number.isFinite(address.lng)) {
    parts.push(`(${address.lat.toFixed(4)}, ${address.lng.toFixed(4)})`);
  }
  return parts.join(' ');
}

export function validCoordinates(value) {
  return Boolean(
    value &&
      value.lat !== null &&
      value.lat !== undefined &&
      value.lng !== null &&
      value.lng !== undefined &&
      Number.isFinite(Number(value.lat)) &&
      Number.isFinite(Number(value.lng)),
  );
}
