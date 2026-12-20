import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, describeApiError } from '@shared/api.js';

export default function MockCheckoutPage() {
  const { paymentId } = useParams();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function act(action) {
    setBusy(true);
    setError('');
    try {
      await api.post(`/api/v1/mock-gateway/payments/${paymentId}/action`, { action });
      navigate(-1);
    } catch (e) {
      setError(describeApiError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack-lg">
      <div className="card">
        <p className="eyebrow">Mock checkout</p>
        <h1>Complete payment</h1>
        <p className="muted">This simulates a payment gateway. The gateway posts a signed webhook to the server; the browser does not mark payment paid.</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="row-actions" style={{ marginTop: 12 }}>
          <button className="btn btn-primary" disabled={busy} onClick={() => act('success')}>{busy ? 'Processing...' : 'Pay success'}</button>
          <button className="btn btn-danger" disabled={busy} onClick={() => act('failure')}>Pay failure</button>
          <Link className="btn btn-ghost" to="/">Cancel</Link>
        </div>
      </div>
    </div>
  );
}
