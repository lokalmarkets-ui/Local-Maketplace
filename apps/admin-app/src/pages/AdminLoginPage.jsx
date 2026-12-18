import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAdminState } from '../context/AdminStateContext.jsx';
import { getApiConfigError } from '../services/adminApi.js';

export function AdminLoginPage() {
  const { user, loading, signIn } = useAdminState();
  const navigate = useNavigate();
  const location = useLocation();
  const configError = getApiConfigError();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(configError || '');
  const [submitting, setSubmitting] = useState(false);

  if (loading) return <main className="auth-page" role="status">Restoring secure session…</main>;
  if (user) return <Navigate to="/admin/dashboard" replace />;

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await signIn({ email, password });
      navigate(location.state?.from || '/admin/dashboard', { replace: true });
    } catch (requestError) {
      setError(requestError.message || 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="auth-page">
      <form className="auth-card" onSubmit={handleSubmit} aria-labelledby="admin-login-title">
        <div className="auth-mark" aria-hidden="true">L</div>
        <p className="auth-eyebrow">LOKAL MARKET</p>
        <h1 id="admin-login-title">Admin sign in</h1>
        <p className="auth-subtitle">Use your authorized staff account to continue.</p>
        <label htmlFor="admin-email">Email address</label>
        <input id="admin-email" type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} />
        <label htmlFor="admin-password">Password</label>
        <input id="admin-password" type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
        {error && <p className="auth-error" role="alert">{error}</p>}
        <button type="submit" disabled={submitting}>{submitting ? 'Signing in…' : 'Sign in securely'}</button>
      </form>
    </main>
  );
}
