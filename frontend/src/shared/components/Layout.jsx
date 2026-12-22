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
  const isDriver = user?.role === 'driver';
  const navItems = isDriver
    ? [
        { to: '/', label: 'Jobs', end: true, icon: '\u25A4' },
        { to: '/wallet', label: 'Wallet', icon: '\u25AD' },
        { to: '/profile', label: 'Profile', icon: '\u25C9' },
      ]
    : [
        { to: '/orders/new', label: 'Book', icon: '\uFF0B' },
        { to: '/', label: 'Orders', end: true, icon: '\u2630' },
        { to: '/profile', label: 'Profile', icon: '\u25C9' },
      ];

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
          {navItems.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
              {item.label}
            </NavLink>
          ))}
          {otherAppUrl && (
            <a className="nav-link" href={otherAppUrl}>{otherAppLabel}</a>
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

      <nav className="bottom-nav" aria-label="Primary mobile">
        {navItems.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => `bottom-nav-link${isActive ? ' active' : ''}`}>
            <span className="bottom-nav-icon" aria-hidden="true">{item.icon}</span>
            <span>{item.label}</span>
          </NavLink>
        ))}
      </nav>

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
