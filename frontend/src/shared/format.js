export const ORDER_STATUS = Object.freeze({
  PENDING: 'pending',
  ASSIGNED: 'assigned',
  PICKED_UP: 'picked_up',
  IN_TRANSIT: 'in_transit',
  DELIVERED: 'delivered',
  CANCELLED: 'cancelled',
});

const STATUS_LABELS = Object.freeze({
  [ORDER_STATUS.PENDING]: 'Pending',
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
  return status === ORDER_STATUS.PENDING || status === ORDER_STATUS.ASSIGNED;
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
