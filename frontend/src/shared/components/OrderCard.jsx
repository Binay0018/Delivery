import { Link } from 'react-router-dom';
import { formatAddress, formatCurrency, formatDateTime } from '../format.js';
import StatusBadge from './StatusBadge.jsx';

export default function OrderCard({ order, actionLabel = 'View details', showCustomer = false }) {
  return (
    <article className="card order-card">
      <div className="order-card-head">
        <div>
          <p className="eyebrow">Order</p>
          <h3>{order.orderNumber}</h3>
        </div>
        <StatusBadge status={order.status} />
      </div>

      <div className="route">
        <div className="route-stop">
          <span className="route-dot pickup" aria-hidden="true" />
          <div>
            <span className="route-label">Pickup</span>
            <p>{formatAddress(order.pickup)}</p>
          </div>
        </div>
        <div className="route-stop">
          <span className="route-dot dropoff" aria-hidden="true" />
          <div>
            <span className="route-label">Dropoff</span>
            <p>{formatAddress(order.dropoff)}</p>
          </div>
        </div>
      </div>

      <dl className="meta-grid">
        <div>
          <dt>Recipient</dt>
          <dd>{order.recipient?.name || '—'}</dd>
        </div>
        {showCustomer && (
          <div>
            <dt>Customer</dt>
            <dd>{order.customer?.name || '—'}</dd>
          </div>
        )}
        {order.driver?.name && (
          <div>
            <dt>Driver</dt>
            <dd>{order.driver.name}</dd>
          </div>
        )}
        {(order.pricing?.serviceName || order.serviceType) && (
          <div>
            <dt>Vehicle</dt>
            <dd>{order.pricing?.serviceName || order.serviceType}</dd>
          </div>
        )}
        {order.pricing?.total != null && (
          <div>
            <dt>Fare</dt>
            <dd>{formatCurrency(order.pricing.total, order.pricing.currency)}</dd>
          </div>
        )}
        <div>
          <dt>Created</dt>
          <dd>{formatDateTime(order.createdAt)}</dd>
        </div>
      </dl>

      <div className="card-actions">
        <Link className="btn btn-primary" to={`/orders/${order.id}`}>
          {actionLabel}
        </Link>
      </div>
    </article>
  );
}
