import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { formatDateTime } from '../format.js';

export default function NotificationBell({ orderBasePath = '/orders' }) {
  const { socket } = useAuth();
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const panelRef = useRef(null);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      setLoading(true);
      try {
        const res = await api.get('/api/v1/notifications?limit=20');
        if (cancelled) return;
        setNotifications(res.data.notifications);
        setUnreadCount(res.meta?.unreadCount ?? 0);
        setError('');
      } catch (loadError) {
        if (!cancelled) setError(loadError?.message || 'Could not load notifications.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!socket) return undefined;

    const onNotification = (notification) => {
      if (!notification?.id) return;
      setNotifications((previous) => {
        if (previous.some((item) => item.id === notification.id)) return previous;
        return [notification, ...previous].slice(0, 30);
      });
      setUnreadCount((count) => count + 1);
    };

    socket.on('notification:new', onNotification);
    return () => socket.off('notification:new', onNotification);
  }, [socket]);

  useEffect(() => {
    if (!open) return undefined;

    const onPointerDown = (event) => {
      if (panelRef.current && !panelRef.current.contains(event.target)) {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
    };
  }, [open]);

  async function markRead(notification) {
    if (notification.readAt) return;

    try {
      const res = await api.patch(`/api/v1/notifications/${notification.id}/read`);
      const updated = res.data.notification;
      setNotifications((previous) =>
        previous.map((item) => (item.id === updated.id ? updated : item)),
      );
      setUnreadCount((count) => Math.max(0, count - 1));
      setError('');
    } catch (markError) {
      setError(markError?.message || 'Could not update notification.');
    }
  }

  async function markAllRead() {
    try {
      await api.patch('/api/v1/notifications/read-all');
      const now = new Date().toISOString();
      setNotifications((previous) =>
        previous.map((item) => (item.readAt ? item : { ...item, readAt: now })),
      );
      setUnreadCount(0);
      setError('');
    } catch (markError) {
      setError(markError?.message || 'Could not update notifications.');
    }
  }

  return (
    <div className="notification-wrapper" ref={panelRef}>
      <button
        type="button"
        className="notification-button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-haspopup="true"
      >
        <span aria-hidden="true">🔔</span>
        <span className="notification-button-label">Alerts</span>
        {unreadCount > 0 && (
          <span className="notification-count">{unreadCount > 99 ? '99+' : unreadCount}</span>
        )}
      </button>

      {open && (
        <div className="notification-panel" role="dialog" aria-label="Notifications">
          <div className="notification-panel-head">
            <strong>Notifications</strong>
            <button
              type="button"
              className="btn btn-link"
              onClick={markAllRead}
              disabled={unreadCount === 0}
            >
              Mark all read
            </button>
          </div>

          {error && <p className="form-error">{error}</p>}
          {loading && <p className="muted notification-empty">Loading...</p>}
          {!loading && notifications.length === 0 && (
            <p className="muted notification-empty">No notifications yet.</p>
          )}

          <ul className="notification-list">
            {notifications.map((notification) => {
              const orderId = notification.data?.orderId;
              return (
                <li
                  key={notification.id}
                  className={`notification-item ${notification.readAt ? '' : 'unread'}`}
                >
                  <div className="notification-item-head">
                    <strong>{notification.title}</strong>
                    {!notification.readAt && (
                      <button
                        type="button"
                        className="btn btn-link"
                        onClick={() => markRead(notification)}
                      >
                        Mark read
                      </button>
                    )}
                  </div>
                  <p>{notification.message}</p>
                  <div className="notification-meta">
                    <span>{formatDateTime(notification.createdAt)}</span>
                    {orderId && (
                      <Link
                        to={`${orderBasePath}/${orderId}`}
                        onClick={() => {
                          markRead(notification);
                          setOpen(false);
                        }}
                      >
                        Open order
                      </Link>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
