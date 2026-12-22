import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { api } from '@shared/api.js';
import { AuthProvider, useAuth } from '@shared/auth.jsx';
import AuthPage from '@shared/components/AuthPage.jsx';
import NotFoundPage from '@shared/components/NotFoundPage.jsx';
import RoleMismatch from '@shared/components/RoleMismatch.jsx';
import { Layout } from './components/Layout.jsx';
import { Toasts } from './components/ui.jsx';
import DashboardPage from './pages/DashboardPage.jsx';
import DriversPage from './pages/DriversPage.jsx';
import OrdersPage from './pages/OrdersPage.jsx';
import OrderDetailPage from './pages/OrderDetailPage.jsx';
import LiveMapPage from './pages/LiveMapPage.jsx';
import IssuesPage from './pages/IssuesPage.jsx';

import PaymentsPage from './pages/PaymentsPage.jsx';
import PricingPage from './pages/PricingPage.jsx';
import OutboxPage from './pages/OutboxPage.jsx';

const ToastCtx = createContext({ push: () => {} });
export function useToast() { return useContext(ToastCtx); }

function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const push = useCallback((message, tone='success', link=null) => {
    const id = Date.now() + Math.random();
    setToasts(t => [...t, { id, message, tone, link }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 4000);
  }, []);
  return <ToastCtx.Provider value={{ push }}><Toasts toasts={toasts} />{children}</ToastCtx.Provider>;
}

function AuthedApp() {
  const { user, initializing: isLoading } = useAuth();
  const [pendingDrivers, setPendingDrivers] = useState(0);
  const [openIssues, setOpenIssues] = useState(0);
  const refreshPending = useCallback(async () => {
    try {
      const res = await api.get('/api/v1/admin/drivers?approvalStatus=pending&limit=1&page=1');
      setPendingDrivers(res.meta?.total ?? 0);
    } catch { /* ignore badge */ }
  }, []);
  const refreshIssues = useCallback(async () => {
    try {
      const res = await api.get('/api/v1/admin/issues?status=open&page=1&limit=1');
      setOpenIssues(res.data?.data?.total ?? res.data?.meta?.total ?? (res.data?.data?.issues?.length ?? 0));
    } catch { /* ignore badge */ }
  }, []);
  useEffect(() => { if (user?.role === 'admin') { refreshPending(); refreshIssues(); } }, [user, refreshPending, refreshIssues]);

  if (isLoading) return <div style={{padding:24,fontFamily:'system-ui'}}>Loading...</div>;
  if (!user) {
    return (
      <AuthPage
        appRole="admin"
        headline="Admin sign in"
        description="Manage drivers, orders, payments and dispatch."
        allowRegister={false}
      />
    );
  }
  if (user.role !== 'admin') return <RoleMismatch expectedRole="admin" />;

  return (
    <ToastProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout pendingDrivers={pendingDrivers} openIssues={openIssues} />}>
            <Route path="/" element={<DashboardPage pendingDrivers={pendingDrivers} />} />
            <Route path="/drivers" element={<DriversPage onChanged={refreshPending} />} />
            <Route path="/orders" element={<OrdersPage />} />
            <Route path="/orders/:id" element={<OrderDetailPage />} />
            <Route path="/issues" element={<IssuesPage onChanged={refreshIssues} />} />
            <Route path="/live" element={<LiveMapPage />} />
            <Route path="/map" element={<LiveMapPage />} />
            <Route path="/payments" element={<PaymentsPage />} />
            <Route path="/pricing" element={<PricingPage />} />
            <Route path="/outbox" element={<OutboxPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </ToastProvider>
  );
}

export function App() {
  return <AuthProvider><AuthedApp /></AuthProvider>;
}