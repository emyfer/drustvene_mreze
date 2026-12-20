import { useEffect, useState } from 'react';
import AppRouter from './routes/AppRouter';

const baseUrl = import.meta.env.VITE_API_URL || 'http://localhost:5000';

function App() {
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);

  useEffect(() => {
    let active = true;

    const refreshUser = async () => {
      try {
        const response = await fetch(`${baseUrl}/api/auth/me`, {
          credentials: 'include',
          cache: 'no-store',
        });
        const data = response.ok ? await response.json() : null;
        if (active) setUser(data?.user ?? null);
      } catch {
        if (active) setUser(null);
      } finally {
        if (active) setAuthLoading(false);
      }
    };

    refreshUser();

    window.addEventListener('focus', refreshUser);
    window.addEventListener('pageshow', refreshUser);

    return () => {
      active = false;
      window.removeEventListener('focus', refreshUser);
      window.removeEventListener('pageshow', refreshUser);
    };
  }, []);

  return (
    <AppRouter
      user={authLoading ? null : user}
      setUser={setUser}
    />
  );
}

export default App;
