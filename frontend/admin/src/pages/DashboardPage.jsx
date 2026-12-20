import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, describeApiError } from '@shared/api.js';
import { ErrorState } from '../components/ui.jsx';

export default function DashboardPage({ pendingDrivers = 0 }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true); setError('');
    try {
      const res = await api.get('/api/v1/admin/analytics/summary');
      setData(res.data?.data || null);
    } catch (e) { setError(describeApiError(e)); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  const cards = [
    { label: 'Orders today', value: data?.ordersToday ?? '', to: '/orders' },
    { label: 'Revenue today', value: data ? `?${Number(data.revenueToday||0).toFixed(2)}` : '', to: '/payments' },
    { label: 'Active drivers', value: data?.activeDriversNow ?? '', to: '/live' },
    { label: 'Open issues', value: data?.openIssues ?? '', to: '/issues' },
    { label: 'Pending approvals', value: pendingDrivers, to: '/drivers', accent: true },
  ];

  return <div>
    {error && <ErrorState message={error} onRetry={load} />}
    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(180px,1fr))',gap:12,marginBottom:16}}>
      {cards.map(c => (
        <Link key={c.label} to={c.to} style={{textDecoration:'none'}}>
          <div style={{background:'#fff',border:'1px solid #E5E7EB',borderRadius:12,padding:16,boxShadow:'0 1px 2px rgba(0,0,0,.04)'}}>
            <div style={{fontSize:13,color:'#6B7280'}}>{c.label}</div>
            <div style={{fontSize:30,fontWeight:800,color:c.accent ? '#F97316' : '#1E3A8A',marginTop:6}}>{String(c.value)}</div>
            {c.accent && pendingDrivers > 0 && <div style={{fontSize:12,color:'#9A3412',marginTop:4}}>Drivers waiting for approval</div>}
          </div>
        </Link>
      ))}
    </div>
    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(260px,1fr))',gap:12}}>
      <div style={{background:'#fff',border:'1px solid #E5E7EB',borderRadius:12,padding:16}}>
        <h3 style={{marginTop:0,color:'#111827'}}>Performance</h3>
        {loading && <div style={{color:'#6B7280'}}>Loading...</div>}
        {data && <div style={{display:'grid',gap:8,fontSize:14}}>
          <div><span style={{color:'#6B7280'}}>Acceptance rate:</span> <strong>{data.acceptanceRate == null ? '' : `${data.acceptanceRate}%`}</strong></div>
          <div><span style={{color:'#6B7280'}}>Cancellation rate:</span> <strong>{data.cancellationRate == null ? '' : `${data.cancellationRate}%`}</strong></div>
          <div><span style={{color:'#6B7280'}}>Avg delivery time:</span> <strong>{data.averageDeliveryMinutes == null ? '' : `${data.averageDeliveryMinutes} min`}</strong></div>
        </div>}
      </div>
      <div style={{background:'#fff',border:'1px solid #E5E7EB',borderRadius:12,padding:16}}>
        <h3 style={{marginTop:0,color:'#111827'}}>Quick links</h3>
        <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
          <Link to="/drivers" style={{color:'#1E3A8A'}}>Review drivers</Link>
          <Link to="/orders" style={{color:'#1E3A8A'}}>View orders</Link>
          <Link to="/issues" style={{color:'#1E3A8A'}}>Open issues</Link>
          <Link to="/live" style={{color:'#1E3A8A'}}>Live map</Link>
        </div>
        <p style={{fontSize:13,color:'#6B7280',marginBottom:0}}>Charts and full ops panels are being built in follow-up commits.</p>
      </div>
    </div>
  </div>;
}