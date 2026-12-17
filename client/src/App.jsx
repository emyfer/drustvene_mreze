import { useEffect } from 'react';
import AppRouter from './routes/AppRouter';

const baseUrl = import.meta.env.VITE_API_URL || 'http://localhost:3000';

function App() {
  useEffect(() => {
    fetch(`${baseUrl}/`)
      .then((res) => res.text())
      .then((data) => console.log('Backend says:', data))
      .catch((err) => console.error('Error connecting to backend:', err));
  }, []);

  return <AppRouter />;
}

export default App;
