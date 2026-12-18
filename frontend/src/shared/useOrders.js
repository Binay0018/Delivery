import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';

/**
 * Loads the role-scoped order list and keeps it fresh from socket events.
 * Customers get their own orders; drivers get assigned orders (server-side).
 */
export function useOrders(socket) {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setError('');
      const res = await api.get('/api/v1/orders?limit=100');
      setOrders(res.data.orders);
    } catch (loadError) {
      setError(loadError?.message || 'Could not load orders.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!socket) return undefined;

    const onOrderUpdated = ({ order } = {}) => {
      if (!order?.id) return;

      setOrders((previous) => {
        const index = previous.findIndex((item) => item.id === order.id);
        if (index === -1) return [order, ...previous];
        const next = [...previous];
        next[index] = order;
        return next;
      });
    };

    // Re-sync after a disconnect so updates missed while offline are shown.
    const onConnect = () => load();

    socket.on('order:updated', onOrderUpdated);
    socket.on('connect', onConnect);

    return () => {
      socket.off('order:updated', onOrderUpdated);
      socket.off('connect', onConnect);
    };
  }, [socket, load]);

  return { orders, loading, error, reload: load };
}
