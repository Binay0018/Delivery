import { NavLink } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { THEME } from '../theme.js';
import NotificationBell from './NotificationBell.jsx';

export default function Layout({
  appName,
  subtitle,
  otherAppUrl,
  otherAppLabel,
  children,
}) {
  const { user, logout } = useAuth();

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            {THEME.logoText}
          </div>
          <div>
            <p className="brand-name">{appName}</p>
            <p className="brand-subtitle">{subtitle}</p>
          </div>
        </div>

        <nav className="topbar-nav" aria-label="Primary">
          <NavLink
            to="/"
            end
            className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
          >
            Orders
          </NavLink>
          {otherAppUrl && (
            <a className="nav-link" href={otherAppUrl}>
              {otherAppLabel}
            </a>
          )}
        </nav>

        <div className="topbar-actions">
          <NotificationBell />
          <div className="user-chip" title={user?.email}>
            <span className="avatar" aria-hidden="true">
              {user?.name?.slice(0, 1).toUpperCase() || '?'}
            </span>
            <div className="user-chip-text">
              <strong>{user?.name}</strong>
              <small>{user?.role}</small>
            </div>
          </div>
          <button type="button" className="btn btn-ghost" onClick={logout}>
            Sign out
          </button>
        </div>
      </header>

      <main className="page">{children}</main>

      <footer className="footer">
        <span>{appName}</span>
        <span>
          Map data ©{' '}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
            OpenStreetMap
          </a>{' '}
          contributors
        </span>
      </footer>
    </div>
  );
}
