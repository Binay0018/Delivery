import React, { useEffect, useState } from 'react';
import { api, describeApiError } from '@shared/api.js';
import { AuthProvider, useAuth } from '@shared/auth.jsx';
import AuthPage from '@shared/components/AuthPage.jsx';
import RoleMismatch from '@shared/components/RoleMismatch.jsx';

function Dashboard() {
  const { user, logout } = useAuth();
  const [stats, setStats] = useState({ orders: null, issues: null, error: '' });
  useEffect(() => {
    let alive = true;
    async function load() {
      try {
        const [ordersRes, issuesRes] = await Promise.all([
          api.get('/api/v1/orders'),
          api.get('/api/v1/admin/issues?status=open').catch(() => ({ data: { data: { total: 0, issues: [] } } })),
        ]);
        if (!alive) return;
        const orders = ordersRes.data?.data?.orders || ordersRes.data?.orders || [];
        const issues = issuesRes.data?.data?.issues || [];
        setStats({ orders: orders.length, issues: issues.length, error: '' });
      } catch (e) {
        if (!alive) return;
        setStats((s) => ({ ...s, error: describeApiError(e) }));
      }
    }
    load();
    return () => { alive = false; };
  }, []);
  return (
    <div style={{ padding: 24, fontFamily: 'system-ui, sans-serif', maxWidth: 1100, margin: '0 auto' }}>
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom: 16 }}>
        <div>
          <p style={{ margin:0, color:'#666' }}>BhejoDost Admin</p>
          <h1 style={{ margin:0 }}>Operations Dashboard</h1>
          <p style={{ margin:'4px 0 0', color:'#666' }}>Signed in as {user?.name} ({user?.role})</p>
        </div>
        <button className="btn" onClick={logout}>Logout</button>
      </div>
      {stats.error && <div className="card" style={{ marginBottom: 12 }}>Error: {stats.error}</div>}
      <div style={{ display:'grid', gridTemplateColumns:'repeat(4,minmax(0,1fr))', gap: 12 }}>
        {[['Orders (visible)', stats.orders ?? '...'], ['Open issues', stats.issues ?? '...'], ['Role', 'admin'], ['Status', 'Live']].map(([label, value]) => (
          <div key={label} className="card" style={{ padding: 16 }}>
            <div style={{ color:'#666', fontSize: 13 }}>{label}</div>
            <div style={{ fontSize: 28, fontWeight: 700 }}>{String(value)}</div>
          </div>
        ))}
      </div>
      <div className="card" style={{ marginTop: 16, padding: 16 }}>
        <h2 style={{ marginTop: 0 }}>Admin foundation</h2>
        <p style={{ color:'#444' }}>This Vite admin app is wired to shared auth/API/socket. Use admin API endpoints for orders, drivers, payments, issues, refunds, payouts and OTP override. (Full tables/charts/map are a follow-up iteration.)</p>
      </div>
    </div>
  );
}

function Guard() {
  const { user, isLoading } = useAuth();
  if (isLoading) return <div style={{ padding: 24 }}>Loading...</div>;
  if (!user) return <AuthPage title="BhejoDost Admin" subtitle="Admin sign in" allowRegister={false} />;
  if (user.role !== 'admin') return <RoleMismatch expected="admin" />;
  return <Dashboard />;
}

export function App() {
  return <AuthProvider><Guard /></AuthProvider>;
}