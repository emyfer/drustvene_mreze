import { useEffect } from 'react';
import AppRouter from './routes/AppRouter';

const baseUrl = import.meta.env.VITE_API_URL || 'http://localhost:5000';

/* function App() {
  useEffect(() => {
    fetch(`${baseUrl}/`)
      .then((res) => res.text())
      .then((data) => console.log('Backend says:', data))
      .catch((err) => console.error('Error connecting to backend:', err));
  }, []);

  return <AppRouter />;
}
 */

function App() {
  useEffect(() => {
    fetch(`${baseUrl}/api/db-test`)
      .then((res) => res.json())
      .then((data) => console.log('Test cijelog lanca:', data))
      .catch((err) => console.error('Greška pri spajanju:', err));
  }, []);

  return <AppRouter />;
}
export default App;
