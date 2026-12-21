import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

// Zamjena za window.confirm: const confirm = useConfirm(); if (!(await confirm({...}))) return;
const ConfirmContext = createContext(null);

export function useConfirm() {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error("useConfirm mora biti unutar <ConfirmProvider>");
  return ctx;
}

export function ConfirmProvider({ children }) {
  const [dialog, setDialog] = useState(null); // { title, message, confirmText, cancelText, danger }
  const resolver = useRef(null);
  const cancelBtn = useRef(null);
  const lastFocused = useRef(null);

  const confirm = useCallback((options = {}) => {
    lastFocused.current = document.activeElement;
    setDialog({
      title: "Jeste li sigurni?",
      confirmText: "Potvrdi",
      cancelText: "Odustani",
      danger: false,
      ...options,
    });
    return new Promise((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const close = useCallback((result) => {
    resolver.current?.(result);
    resolver.current = null;
    setDialog(null);
    lastFocused.current?.focus?.();
  }, []);

  useEffect(() => {
    if (!dialog) return;
    cancelBtn.current?.focus(); // sigurniji zadani izbor
    const onKey = (e) => {
      if (e.key === "Escape") close(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [dialog, close]);

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {dialog && (
        <div
          className="fixed inset-0 z-[100] bg-black/40 flex items-end sm:items-center justify-center sm:p-4"
          onClick={(e) => e.target === e.currentTarget && close(false)}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirm-title"
            aria-describedby="confirm-message"
            className="bg-white rounded-t-2xl sm:rounded-2xl shadow-xl w-full max-w-sm p-6"
          >
            <div className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className={`shrink-0 flex h-10 w-10 items-center justify-center rounded-full text-lg ${
                  dialog.danger
                    ? "bg-red-100 text-red-600"
                    : "bg-blue-100 text-blue-600"
                }`}
              >
                {dialog.danger ? "⚠" : "?"}
              </span>
              <div className="min-w-0">
                <h2 id="confirm-title" className="font-bold text-gray-900">
                  {dialog.title}
                </h2>
                {dialog.message && (
                  <p
                    id="confirm-message"
                    className="mt-1 text-sm text-gray-600 break-words"
                  >
                    {dialog.message}
                  </p>
                )}
              </div>
            </div>

            <div className="mt-6 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <button
                ref={cancelBtn}
                type="button"
                onClick={() => close(false)}
                className="px-4 py-2.5 sm:py-2 text-sm font-medium rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {dialog.cancelText}
              </button>
              <button
                type="button"
                onClick={() => close(true)}
                className={`px-4 py-2.5 sm:py-2 text-sm font-medium rounded-lg text-white transition-colors focus:outline-none focus:ring-2 focus:ring-offset-2 ${
                  dialog.danger
                    ? "bg-red-600 hover:bg-red-700 focus:ring-red-500"
                    : "bg-blue-600 hover:bg-blue-700 focus:ring-blue-500"
                }`}
              >
                {dialog.confirmText}
              </button>
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  );
}
