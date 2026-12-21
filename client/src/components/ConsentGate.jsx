import { useState } from "react";
import { Link, useLocation } from "react-router-dom";

// Povećaj kad se tekst obavijesti promijeni: tada se svi pitaju ponovno.
export const CONSENT_VERSION = "1";
const STORAGE_KEY = "consent_version";

function hasConsent() {
  try {
    return localStorage.getItem(STORAGE_KEY) === CONSENT_VERSION;
  } catch {
    return false;
  }
}

export function ConsentText() {
  return (
    <div className="space-y-3 text-sm text-gray-700">
      <p>
        Druško je dio studentskog projekta i koristi se u eksperimentalnom
        razdoblju. Prije korištenja molimo te da pročitaš što se prikuplja.
      </p>
      <div>
        <h3 className="font-semibold text-gray-900">
          Koji se podaci prikupljaju
        </h3>
        <ul className="list-disc pl-5 mt-1 space-y-1">
          <li>
            podaci o računu: ime, e-mail adresa i šifrirana lozinka (ili Google
            identifikator)
          </li>
          <li>članstvo u grupama i pozivnice</li>
          <li>druženja koja stvaraš, tvoji glasovi i komentari</li>
          <li>
            obavijesti koje ti šalje aplikacija i, ako ih uključiš, podaci za
            push obavijesti
          </li>
          <li>tehnički zapisi o greškama (bez lozinki i sadržaja zahtjeva).</li>
        </ul>
      </div>
      <div>
        <h3 className="font-semibold text-gray-900">Svrha i čuvanje</h3>
        <p className="mt-1">
          Podaci služe samo za rad aplikacije i za analizu eksperimenta u sklopu
          studentskog projekta. Ne prodaju se i ne dijele se trećim stranama.
          Čuvaju se do završetka projekta, nakon čega se brišu.
        </p>
      </div>
      <div>
        <h3 className="font-semibold text-gray-900">Tvoja prava</h3>
        <p className="mt-1">
          Korištenje je dobrovoljno. Brisanje računa i podataka možeš zatražiti
          kod projektnog tima: <strong>drusko.drumre@gmail.com</strong>.
        </p>
      </div>
    </div>
  );
}

export default function ConsentGate() {
  const location = useLocation();
  const [accepted, setAccepted] = useState(hasConsent);
  const [declined, setDeclined] = useState(false);

  // Stranica s punim tekstom mora ostati dostupna bez pristanka.
  if (accepted || location.pathname === "/obavijest") return null;

  function accept() {
    try {
      localStorage.setItem(STORAGE_KEY, CONSENT_VERSION);
    } catch {
      // Bez localStorage-a pristanak vrijedi samo do zatvaranja stranice.
    }
    setAccepted(true);
  }

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="consent-title"
    >
      <div className="w-full max-w-lg max-h-full overflow-y-auto rounded-xl bg-white shadow-xl p-5">
        <h2 id="consent-title" className="text-lg font-bold text-gray-900 mb-3">
          Obavijest o eksperimentu
        </h2>

        {declined ? (
          <p className="text-sm text-gray-700">
            Bez pristanka ne možemo omogućiti korištenje aplikacije. Ako se
            predomisliš, vrati se na obavijest.
          </p>
        ) : (
          <ConsentText />
        )}

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 mt-5">
          {declined ? (
            <button
              onClick={() => setDeclined(false)}
              className="text-sm font-medium px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors"
            >
              Vrati se na obavijest
            </button>
          ) : (
            <>
              <button
                onClick={() => setDeclined(true)}
                className="text-sm font-medium px-4 py-2 rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 transition-colors"
              >
                Ne pristajem
              </button>
              <button
                onClick={accept}
                className="text-sm font-medium px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors"
              >
                Pročitao/la sam i pristajem
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function ConsentPage() {
  return (
    <div className="max-w-lg mx-auto p-4">
      <h1 className="text-xl font-bold text-gray-900 mb-3">
        Obavijest o eksperimentu
      </h1>
      <ConsentText />
      <Link
        to="/"
        className="inline-block mt-5 text-sm text-blue-600 hover:underline"
      >
        Natrag
      </Link>
    </div>
  );
}
