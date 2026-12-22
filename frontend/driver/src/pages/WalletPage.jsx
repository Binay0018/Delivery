import { useEffect, useState } from 'react';
import { api, describeApiError } from '@shared/api.js';

export default function WalletPage() {
  const [wallet, setWallet] = useState({ balancePaise: 0, entries: [] });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => { (async () => { try { const r = await api.get('/api/v1/drivers/me/wallet'); setWallet(r.data || { balancePaise: 0, entries: [] }); } catch(e){ setError(describeApiError(e)); } finally { setLoading(false); } })(); }, []);
  return <div className="stack-lg">
    <div className="page-head"><div><p className="eyebrow">Earnings</p><h1>Wallet</h1><p className="muted">Track your delivery earnings.</p></div></div>
    {error && <div className="notice error" role="alert">{error}</div>}
    <div className="card">
      {loading ? <p className="muted">Loading...</p> : <>
        <h2>Balance</h2>
        <p style={{fontSize:28,fontWeight:800,marginTop:8}}>₹{((wallet.balancePaise||0)/100).toFixed(2)}</p>
        <p className="muted" style={{marginTop:8}}>Earnings are credited after completed deliveries.</p>
        <strong>Recent ledger entries</strong>
        {wallet.entries?.length ? (
          <ul style={{margin:0,paddingLeft:18,marginTop:8}}>
            {wallet.entries.slice(0, 20).map((entry) => (
              <li key={entry._id || entry.id} style={{marginBottom:6}}>
                {entry.type}: ₹{((entry.amountPaise || 0) / 100).toFixed(2)} {entry.note ? `— ${entry.note}` : ''}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted" style={{marginTop:8}}>No ledger entries yet.</p>
        )}
      </>}
    </div>
  </div>;
}
