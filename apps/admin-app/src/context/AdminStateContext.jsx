import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { login as authenticate, logout as endSession, restoreSession } from '../services/adminApi.js';

const AdminStateContext = createContext(null);

export function AdminStateProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    restoreSession()
      .then((session) => {
        if (active) setUser(session);
      })
      .catch(() => {
        if (active) setUser(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const signIn = useCallback(async (credentials) => {
    const session = await authenticate(credentials);
    setUser(session);
    return session;
  }, []);

  const signOut = useCallback(async () => {
    await endSession();
    setUser(null);
  }, []);

  const value = useMemo(() => ({ user, loading, signIn, signOut }), [user, loading, signIn, signOut]);
  return <AdminStateContext.Provider value={value}>{children}</AdminStateContext.Provider>;
}

export function useAdminState() {
  const context = useContext(AdminStateContext);
  if (!context) throw new Error('useAdminState must be used within AdminStateProvider');
  return context;
}
