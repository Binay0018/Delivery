import { useEffect, useState } from 'react';
import { useAuth } from '@shared/auth.jsx';
import { api, describeApiError } from '@shared/api.js';

export default function ProfilePage() {
  const { user, logout } = useAuth();
  const [addresses, setAddresses] = useState([]);
  const [error, setError] = useState('');
  useEffect(() => { (async () => { try { const r = await api.get('/api/v1/auth/addresses'); setAddresses(r.data?.data?.addresses || []); } catch(e){ setError(describeApiError(e)); } })(); }, []);
  return <div className="stack-lg">
    <div className="page-head"><div><p className="eyebrow">Account</p><h1>Profile</h1><p className="muted">Your account details and saved places.</p></div></div>
    <div className="card"><h2>{user?.name}</h2><p className="muted">{user?.email}</p><p className="muted" style={{marginTop:8}}>Role: {user?.role}</p></div>
    <div className="card stack-md">
      <h2>Saved addresses</h2>
      {error && <div className="notice error" role="alert">{error}</div>}
      {addresses.length === 0 ? <p className="muted">No saved addresses yet. Your pickup/dropoff addresses are saved after you place an order.</p> : (
        <ul style={{margin:0,paddingLeft:18}}>{addresses.map((a,i)=><li key={i} style={{marginBottom:6}}><strong>{a.label || 'Address'}:</strong> {a.address}</li>)}</ul>
      )}
    </div>
    <button type="button" className="btn btn-ghost" onClick={logout} style={{minHeight:44}}>Sign out</button>
  </div>;
}
