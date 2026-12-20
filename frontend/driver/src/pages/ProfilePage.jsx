import { useAuth } from '@shared/auth.jsx';

export default function ProfilePage() {
  const { user, logout } = useAuth();
  return <div className="stack-lg">
    <div className="page-head"><div><p className="eyebrow">Account</p><h1>Profile</h1><p className="muted">Your driver account.</p></div></div>
    <div className="card"><h2>{user?.name}</h2><p className="muted">{user?.email}</p><p className="muted" style={{marginTop:8}}>Role: {user?.role}</p></div>
    <button type="button" className="btn btn-ghost" onClick={logout} style={{minHeight:44}}>Sign out</button>
  </div>;
}
