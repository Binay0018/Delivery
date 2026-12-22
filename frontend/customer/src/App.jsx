import { Route, Routes } from 'react-router-dom';
import { useAuth } from '@shared/auth.jsx';
import { APP_NAME, OTHER_APP_URL } from '@shared/config.js';
import AuthPage from '@shared/components/AuthPage.jsx';
import Layout from '@shared/components/Layout.jsx';
import LoadingScreen from '@shared/components/LoadingScreen.jsx';
import NotFoundPage from '@shared/components/NotFoundPage.jsx';
import RoleMismatch from '@shared/components/RoleMismatch.jsx';
import NewOrderPage from './pages/NewOrderPage.jsx';
import OrderDetailPage from './pages/OrderDetailPage.jsx';
import MockCheckoutPage from './pages/MockCheckoutPage.jsx';
import OrdersPage from './pages/OrdersPage.jsx';
import ProfilePage from './pages/ProfilePage.jsx';

const driverAppUrl = OTHER_APP_URL || 'http://localhost:5174';

export default function App() {
  const { user, initializing } = useAuth();

  if (initializing) {
    return <LoadingScreen label="Restoring your session..." />;
  }

  if (!user) {
    return (
      <AuthPage
        appRole="customer"
        headline="Send it. Track it. Done."
        description="Create delivery orders and watch every step in real time — from dispatch to your recipient's door."
        otherAppUrl={driverAppUrl}
        otherAppLabel="Driver app"
      />
    );
  }

  if (user.role !== 'customer') {
    return (
      <RoleMismatch
        expectedRole="customer"
        otherAppUrl={driverAppUrl}
        otherAppLabel="Driver app"
      />
    );
  }

  return (
    <Layout
      appName={`${APP_NAME} Customer`}
      subtitle="Orders and live tracking"
      otherAppUrl={driverAppUrl}
      otherAppLabel="Driver app"
    >
      <Routes>
        <Route path="/" element={<OrdersPage />} />
        <Route path="/orders/new" element={<NewOrderPage />} />
        <Route path="/orders/:orderId" element={<OrderDetailPage />} />
        <Route path="/mock-checkout/:paymentId" element={<MockCheckoutPage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Layout>
  );
}
