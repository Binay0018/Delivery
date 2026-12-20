import { formatCurrency } from '../format.js';

export default function FareBreakdown({ pricing }) {
  if (!pricing) return null;

  const baseLabel =
    pricing.includedKm != null ? `Base fare (incl. ${pricing.includedKm} km)` : 'Base fare';
  const distanceLabel =
    Number(pricing.billableDistanceKm) > 0
      ? `Distance charge (${pricing.billableDistanceKm} km)`
      : 'Distance charge';
  const gstLabel = `GST (${Math.round(Number(pricing.gstRate || 0) * 100)}%)`;

  const rows = [
    [baseLabel, pricing.baseFare],
    [distanceLabel, pricing.distanceCharge],
    ['Time charge', pricing.timeCharge],
    ...(Number(pricing.minimumFareAdjustment) > 0
      ? [['Minimum fare adjustment', pricing.minimumFareAdjustment]]
      : []),
    ['Platform fee', pricing.platformFee],
    [gstLabel, pricing.gstAmount],
  ];

  return (
    <div className="fare-breakdown">
      <dl className="fare-rows">
        {rows.map(([label, amount]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{formatCurrency(amount, pricing.currency)}</dd>
          </div>
        ))}
      </dl>
      <div className="fare-total">
        <span>Total</span>
        <strong>{formatCurrency(pricing.total, pricing.currency)}</strong>
      </div>
    </div>
  );
}
