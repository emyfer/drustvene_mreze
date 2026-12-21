import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { getPushState, enablePush, isPushPromptDismissed, dismissPushPrompt } from "../push";

/**
 * Traka na vrhu stranice koja korisniku jednom predloži uključivanje push obavijesti.
 * Nestaje nakon uključivanja ili klika na „Ne sada” i više se ne vraća na tom uređaju.
 */
export default function PushPrompt() {
  const location = useLocation();
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (isPushPromptDismissed()) return;
    let cancelled = false;
    getPushState()
      .then((state) => {
        if (!cancelled && state === "off") setVisible(true);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  async function enable() {
    setBusy(true);
    setError("");
    try {
      await enablePush();
      dismissPushPrompt();
      setVisible(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function later() {
    dismissPushPrompt();
    setVisible(false);
  }

  if (!visible || location.pathname === "/me") return null;

  return (
    <div className="mb-5 rounded-2xl border border-blue-200 bg-blue-50 p-4">
      <p className="text-sm font-semibold text-gray-800">
        Uključi obavijesti
      </p>
      <p className="text-sm text-gray-600 mt-0.5">
        Javit ćemo ti kad se druženje potvrdi ili otkaže, kad dobiješ pozivnicu
        u grupu i kad netko promijeni plan. Obavijesti možeš kasnije isključiti
        na stranici Moj profil.
      </p>
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      <div className="flex gap-2 mt-3">
        <button
          onClick={enable}
          disabled={busy}
          className="text-sm font-medium px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors disabled:opacity-50"
        >
          {busy ? "Trenutak…" : "Uključi obavijesti"}
        </button>
        <button
          onClick={later}
          disabled={busy}
          className="text-sm font-medium px-4 py-2 rounded-lg text-gray-600 hover:bg-blue-100 transition-colors disabled:opacity-50"
        >
          Ne sada
        </button>
      </div>
    </div>
  );
}
