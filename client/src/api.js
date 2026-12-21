const BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000';

function getToken() {
  return localStorage.getItem('token');
}

async function request(path, options = {}) {
  const token = getToken();

  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options.headers,
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    // fetch baca TypeError kad nema mreže, poslužitelj je ugašen ili CORS/DNS ne uspije.
    // Sirova poruka preglednika ("Failed to fetch") korisniku ništa ne govori.
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    const err = new Error(
      offline
        ? 'Nema internetske veze. Provjeri mrežu i pokušaj ponovno.'
        : 'Nije moguće spojiti se na poslužitelj. Provjeri internetsku vezu i pokušaj ponovno.'
    );
    err.status = 0;
    err.kind = 'network';
    throw err;
  }

  const data = await res.json().catch(() => null);

  if (!res.ok) {
    // Račun je blokiran dok je korisnik prijavljen: odjavi i prikaži razlog na prijavi
    if (res.status === 401 && data?.code === 'account_disabled' && token) {
      localStorage.removeItem('token');
      window.location.assign('/login?error=blocked');
    }
    let message = data?.error || `HTTP ${res.status}`;
    if (data?.requestId) message += ` (šifra greške: ${data.requestId.slice(0, 8)})`;
    const err = new Error(message);
    err.status = res.status;
    err.data = data;
    throw err;
  }

  return data;
}

export const api = {
  get:    (path)         => request(path, { method: 'GET' }),
  post:   (path, body)   => request(path, { method: 'POST',   body }),
  patch:  (path, body)   => request(path, { method: 'PATCH',  body }),
  put:    (path, body)   => request(path, { method: 'PUT',    body }),
  delete: (path)         => request(path, { method: 'DELETE' }),
};
