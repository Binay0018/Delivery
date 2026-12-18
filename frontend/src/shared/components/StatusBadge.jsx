import { statusLabel } from '../format.js';

export default function StatusBadge({ status }) {
  return (
    <span className={`badge status-badge status-${status}`}>
      {statusLabel(status)}
    </span>
  );
}
