import { useEffect, useState } from "react";
import {
  getPushState,
  enablePush,
  disablePush,
  dismissPushPrompt,
} from "../push";

const HINTS = {
  unsupported:
    "Ovaj preglednik ne podržava push obavijesti. Prvo instaliraj aplikaciju.",
  denied: "Obavijesti su blokirane u postavkama preglednika.",
};

export default function PushToggle() {
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    getPushState()
      .then(setState)
      .catch(() => setState("off"));
  }, []);

  async function toggle() {
    setBusy(true);
    setError("");
    dismissPushPrompt(); // korisnik je sam odlučio, traka se više ne nudi
    try {
      if (state === "on") await disablePush();
      else await enablePush();
      setState(await getPushState());
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (state === null) return null;
  const canToggle = state === "on" || state === "off";

  return (
    <div className="bg-white border border-gray-200 rounded-2xl p-6 mb-5">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-gray-800">Push obavijesti</p>
          <p className="text-xs text-gray-400 mt-0.5">
            {canToggle
              ? state === "on"
                ? "Uključene na ovom uređaju."
                : "Isključene na ovom uređaju."
              : HINTS[state]}
          </p>
        </div>
        {canToggle && (
          <button
            onClick={toggle}
            disabled={busy}
            className="text-sm text-blue-600 hover:text-blue-800 font-medium disabled:opacity-50 shrink-0"
          >
            {busy ? "Trenutak…" : state === "on" ? "Isključi" : "Uključi"}
          </button>
        )}
      </div>
      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
    </div>
  );
}
