import { useEffect, useState } from 'react';
import AppRouter from './routes/AppRouter';

const baseUrl = import.meta.env.VITE_API_URL || 'http://localhost:5000';

function App() {
  const [user, setUser] = useState(null);

  const fetchMe = useCallback(() => {
    fetch(`${baseUrl}/api/auth/me`, {
      credentials: 'include',
      cache: 'no-store',
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => setUser(data?.user ?? null))
      .catch(() => setUser(null));
  }, []);

  useEffect(() => {
    fetchMe();

    const onFocusOrShow = () => fetchMe();
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') fetchMe();
    };

    window.addEventListener('focus', onFocusOrShow);
    window.addEventListener('pageshow', onFocusOrShow);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.removeEventListener('focus', onFocusOrShow);
      window.removeEventListener('pageshow', onFocusOrShow);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [fetchMe]);

  return <AppRouter user={user} setUser={setUser} />;
}

export default App;

