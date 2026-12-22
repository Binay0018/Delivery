import { useState } from 'react';
import { describeApiError } from '../api.js';
import { useAuth } from '../auth.jsx';
import { APP_NAME } from '../config.js';
import { THEME } from '../theme.js';

export default function AuthPage({
  appRole,
  headline,
  description,
  otherAppUrl,
  otherAppLabel,
  allowRegister = true,
}) {
  const { login, register, notice, clearNotice } = useAuth();
  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function switchMode(nextMode) {
    setMode(nextMode);
    setError('');
    clearNotice();
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');

    if (mode === 'register' && password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      if (mode === 'login') {
        await login({ email: email.trim(), password });
      } else {
        await register({
          name: name.trim(),
          email: email.trim(),
          password,
          role: appRole,
        });
      }
    } catch (submitError) {
      setError(describeApiError(submitError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-layout">
      <section className="auth-hero">
        <div className="brand-mark large" aria-hidden="true">
          {THEME.logoText}
        </div>
        <p className="eyebrow">{APP_NAME}</p>
        <h1>{headline}</h1>
        <p className="auth-description">{description}</p>
        <ul className="auth-points">
          <li>Real-time order status updates over Socket.IO</li>
          <li>Live driver location on an OpenStreetMap/Leaflet map</li>
          <li>In-app notifications for every delivery milestone</li>
        </ul>
      </section>

      <section className="card auth-card">
        <div className="auth-tabs" role="tablist" aria-label="Authentication mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            className={mode === 'login' ? 'active' : ''}
            onClick={() => switchMode('login')}
          >
            Sign in
          </button>
          {allowRegister && (
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              className={mode === 'register' ? 'active' : ''}
              onClick={() => switchMode('register')}
            >
              Create account
            </button>
          )}
        </div>

        <h2>{mode === 'login' ? 'Welcome back' : `Create a ${appRole} account`}</h2>

        {notice && (
          <p className="notice" role="status">
            {notice}
          </p>
        )}

        <form onSubmit={handleSubmit} className="form-stack" noValidate>
          {mode === 'register' && (
            <label className="field">
              <span>Full name</span>
              <input
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value)}
                autoComplete="name"
                minLength={2}
                maxLength={80}
                required
                placeholder="Asha Kumar"
              />
            </label>
          )}

          <label className="field">
            <span>Email</span>
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              required
              placeholder="you@example.com"
            />
          </label>

          <div className="field-group">
            <label className="field">
              <span>Password</span>
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                aria-describedby={mode === 'register' ? 'auth-password-hint' : undefined}
                minLength={mode === 'register' ? 8 : 1}
                maxLength={72}
                required
                placeholder="••••••••"
              />
            </label>
            {mode === 'register' && (
              <small id="auth-password-hint" className="field-hint">
                At least 8 characters, including a letter and a number.
              </small>
            )}
          </div>

          {mode === 'register' && (
            <label className="field">
              <span>Confirm password</span>
              <input
                type="password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                autoComplete="new-password"
                minLength={8}
                maxLength={72}
                required
                placeholder="••••••••"
              />
            </label>
          )}

          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}

          <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
            {busy
              ? 'Please wait...'
              : mode === 'login'
                ? 'Sign in'
                : `Create ${appRole} account`}
          </button>
        </form>

        {otherAppUrl && (
          <p className="auth-switch">
            Looking for the {otherAppLabel}? <a href={otherAppUrl}>Open it here</a>
          </p>
        )}
      </section>
    </div>
  );
}
