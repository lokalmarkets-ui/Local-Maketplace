import { Outlet } from 'react-router-dom';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAdminState } from '../context/AdminStateContext.jsx';

export function AdminLayout() {
  const { user, signOut } = useAdminState();
  const navigate = useNavigate();
  const [error, setError] = useState('');

  async function handleSignOut() {
    setError('');
    try {
      await signOut();
      navigate('/login', { replace: true });
    } catch (requestError) {
      setError(requestError.message || 'Unable to end your session.');
    }
  }

  return (
    <main className="admin-root" aria-label="LOKAL MARKET Admin Panel">
      <div className="admin-session">
        <span>{user?.name} · {user?.role}</span>
        <button type="button" onClick={handleSignOut}>Sign out</button>
        {error && <span className="admin-session-error" role="alert">{error}</span>}
      </div>
      <Outlet />
    </main>
  );
}
