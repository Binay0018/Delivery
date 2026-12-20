import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@shared/auth.jsx';
import OrderCard from '@shared/components/OrderCard.jsx';
import { useOrders } from '@shared/useOrders.js';
import { ORDER_STATUS, statusLabel } from '@shared/format.js';

const FILTERS = [
  'all',
  ORDER_STATUS.PENDING,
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
  const activeCount = orders.filter(
    (order) => order.status !== ORDER_STATUS.DELIVERED && order.status !== ORDER_STATUS.CANCELLED,
  ).length;

  return (
    <div className="stack-lg">
      <div className="page-head">
        <div>
          <p className="eyebrow">Dashboard</p>
          <h1>Your orders</h1>
          <p className="muted">
            {orders.length === 0
              ? 'Create your first delivery to get started.'
              : `${orders.length} order${orders.length === 1 ? '' : 's'} · ${activeCount} active`}
          </p>
        </div>
        <div className="head-actions">
          <Link className="btn btn-primary" to="/orders/new">
            + New order
          </Link>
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

      {loading && <p className="muted">Loading orders...</p>}

      {!loading && visibleOrders.length === 0 && (
        <div className="card empty-state">
          <h2>{orders.length === 0 ? 'No orders yet' : 'No orders with that status'}</h2>
          <p className="muted">
            {orders.length === 0
              ? 'Create a delivery and we will keep this page updated as its status changes.'
              : 'Try a different status filter.'}
          </p>
          {orders.length === 0 && (
            <Link className="btn btn-primary" to="/orders/new">
              Create an order
            </Link>
          )}
        </div>
      )}

      <div className="card-grid">
        {visibleOrders.map((order) => (
          <div key={order.id} className="stack-sm">
            <OrderCard order={order} actionLabel="Track order" />
            <Link className="btn btn-ghost btn-block" to="/orders/new" state={{ prefillOrder: order }} style={{minHeight:44}}>
              Book again
            </Link>
          </div>
        ))}
      </div>
    </div>
  );
}
