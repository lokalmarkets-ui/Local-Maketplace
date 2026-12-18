import { Navigate, useLocation } from 'react-router-dom';
import { useAdminState } from '../../context/AdminStateContext.jsx';
import { canAccess } from '../../services/adminApi.js';

export function AdminRouteGuard({ permission, children }) {
  const { user, loading } = useAdminState();
  const location = useLocation();
  if (loading) return <main className="auth-page" role="status">Restoring secure session…</main>;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (permission && !canAccess(user, permission)) {
    return <main className="auth-page"><section className="auth-card"><h1>Access denied</h1><p>Your role does not have permission to view this section.</p></section></main>;
  }
  return children;
}
