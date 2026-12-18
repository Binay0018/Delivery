import { useState } from 'react';
import { useAuth } from '@shared/auth.jsx';
import OrderCard from '@shared/components/OrderCard.jsx';
import { useOrders } from '@shared/useOrders.js';
import { ORDER_STATUS, statusLabel, trackingActive } from '@shared/format.js';

const FILTERS = [
  'all',
  ORDER_STATUS.ASSIGNED,
  ORDER_STATUS.PICKED_UP,
  ORDER_STATUS.IN_TRANSIT,
  ORDER_STATUS.DELIVERED,
  ORDER_STATUS.CANCELLED,
];

export default function OrdersPage() {
  const { socket } = useAuth();
  const { orders, loading, error, reload } = useOrders(socket);
  const [filter, setFilter] = useState('all');

  const visibleOrders = filter === 'all' ? orders : orders.filter((order) => order.status === filter);
  const activeCount = orders.filter((order) => trackingActive(order.status)).length;

  return (
    <div className="stack-lg">
      <div className="page-head">
        <div>
          <p className="eyebrow">Driver dashboard</p>
          <h1>Assigned deliveries</h1>
          <p className="muted">
            {orders.length === 0
              ? 'New jobs appear here as soon as dispatch assigns them to you.'
              : `${orders.length} deliver${orders.length === 1 ? 'y' : 'ies'} · ${activeCount} active`}
          </p>
        </div>
      </div>

      {error && (
        <div className="notice error" role="alert">
          <span>{error}</span>
          <button type="button" className="btn btn-ghost" onClick={reload}>
            Retry
          </button>
        </div>
      )}

      <div className="toolbar">
        <label className="field inline">
          <span>Filter by status</span>
          <select value={filter} onChange={(event) => setFilter(event.target.value)}>
            {FILTERS.map((status) => (
              <option key={status} value={status}>
                {status === 'all' ? 'All statuses' : statusLabel(status)}
              </option>
            ))}
          </select>
        </label>
      </div>

      {loading && <p className="muted">Loading deliveries...</p>}

      {!loading && visibleOrders.length === 0 && (
        <div className="card empty-state">
          <h2>{orders.length === 0 ? 'No deliveries assigned yet' : 'No deliveries with that status'}</h2>
          <p className="muted">
            {orders.length === 0
              ? 'Keep this page open. When an admin assigns an order to you, it appears here with a notification.'
              : 'Try a different status filter.'}
          </p>
        </div>
      )}

      <div className="card-grid">
        {visibleOrders.map((order) => (
          <OrderCard
            key={order.id}
            order={order}
            showCustomer
            actionLabel="Open delivery"
          />
        ))}
      </div>
    </div>
  );
}
