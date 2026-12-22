import { Route, Routes } from 'react-router-dom';
import { useAuth } from '@shared/auth.jsx';
import { APP_NAME, OTHER_APP_URL } from '@shared/config.js';
import AuthPage from '@shared/components/AuthPage.jsx';
import Layout from '@shared/components/Layout.jsx';
import LoadingScreen from '@shared/components/LoadingScreen.jsx';
import NotFoundPage from '@shared/components/NotFoundPage.jsx';
import RoleMismatch from '@shared/components/RoleMismatch.jsx';
import OrderDetailPage from './pages/OrderDetailPage.jsx';
import OrdersPage from './pages/OrdersPage.jsx';
import ProfilePage from './pages/ProfilePage.jsx';
import WalletPage from './pages/WalletPage.jsx';

const customerAppUrl = OTHER_APP_URL || 'http://localhost:5173';

export default function App() {
  const { user, initializing } = useAuth();

  if (initializing) {
    return <LoadingScreen label="Restoring your session..." />;
  }

  if (!user) {
    return (
      <AuthPage
        appRole="driver"
        headline="Every delivery, on the map."
        description="See assigned jobs, update delivery status as you go, and share live GPS with customers."
        otherAppUrl={customerAppUrl}
        otherAppLabel="Customer app"
      />
    );
  }

  if (user.role !== 'driver') {
    return (
      <RoleMismatch
        expectedRole="driver"
        otherAppUrl={customerAppUrl}
        otherAppLabel="Customer app"
      />
    );
  }

  return (
    <Layout
      appName={`${APP_NAME} Driver`}
      subtitle="Assigned deliveries and GPS"
      otherAppUrl={customerAppUrl}
      otherAppLabel="Customer app"
    >
      <Routes>
        <Route path="/" element={<OrdersPage />} />
        <Route path="/orders/:orderId" element={<OrderDetailPage />} />
        <Route path="/wallet" element={<WalletPage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Layout>
  );
}
