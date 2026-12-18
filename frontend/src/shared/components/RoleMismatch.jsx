import { useAuth } from '../auth.jsx';

export default function RoleMismatch({ expectedRole, otherAppUrl, otherAppLabel }) {
  const { user, logout } = useAuth();
  const canUseOtherApp = user?.role === (expectedRole === 'customer' ? 'driver' : 'customer');

  return (
    <div className="auth-layout single">
      <section className="card auth-card">
        <p className="eyebrow">Wrong app</p>
        <h1>This app is for {expectedRole} accounts</h1>
        <p className="muted">
          You are signed in as <strong>{user?.name}</strong> with the{' '}
          <strong>{user?.role}</strong> role.
        </p>

        <div className="stack-actions">
          {canUseOtherApp && otherAppUrl && (
            <a className="btn btn-primary btn-block" href={otherAppUrl}>
              Open the {otherAppLabel}
            </a>
          )}
          <button type="button" className="btn btn-ghost btn-block" onClick={logout}>
            Sign out
          </button>
        </div>
      </section>
    </div>
  );
}
