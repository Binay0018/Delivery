export function buildOrdersQuery(filters, page = 1) {
  const qs = new URLSearchParams({ page: String(page), limit: '20' });
  if (filters.status) qs.set('status', filters.status);
  if (filters.from) qs.set('from', new Date(filters.from).toISOString());
  if (filters.to) { const t = new Date(filters.to); t.setHours(23,59,59,999); qs.set('to', t.toISOString()); }
  if (filters.vehicleType) qs.set('vehicleType', filters.vehicleType);
  if (filters.search?.trim()) qs.set('search', filters.search.trim());
  return qs.toString();
}

export function isReasonValid(reason, min = 5) {
  return String(reason || '').trim().length >= min;
}

export function validateRefundAmount(amountRupees, refundablePaise) {
  const amountPaise = Math.round(Number(amountRupees) * 100);
  if (!Number.isInteger(amountPaise) || amountPaise <= 0) return { ok: false, message: 'Enter a valid refund amount' };
  if (amountPaise > refundablePaise) return { ok: false, message: `Refund cannot exceed refundable amount` };
  return { ok: true, amountPaise };
}