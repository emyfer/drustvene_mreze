import { useEffect, useState } from 'react';
import AppRouter from './routes/AppRouter';

const baseUrl = import.meta.env.VITE_API_URL || 'http://localhost:5000';

function App() {
  const [user, setUser] = useState(null);

  useEffect(() => {
    fetch(`${baseUrl}/api/auth/me`, { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => setUser(data?.user ?? null))
      .catch(() => setUser(null));
  }, []);

  return <AppRouter user={user} setUser={setUser} />;
}

export default App;
