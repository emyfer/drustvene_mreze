import { useEffect, useRef, useState } from "react";

// Polje za datum (dd.mm.yyyy.) i vrijeme (hh:mm, 00:00-23:59).
// Vrijednost je ista kao kod <input type="datetime-local">: "YYYY-MM-DDTHH:mm" ili ''.
// onChange dobiva { target: { name, value } }, pa radi s postojećim handle(e).

const pad = (n) => String(n).padStart(2, "0");

function splitValue(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value || "");
  if (!m) return { date: "", time: "" };
  return { date: `${m[3]}.${m[2]}.${m[1]}.`, time: `${m[4]}:${m[5]}` };
}

// Dok korisnik tipka: samo znamenke, točke i dvotočka se umeću same.
function maskDate(text) {
  const d = text.replace(/\D/g, "").slice(0, 8);
  if (d.length <= 2) return d;
  if (d.length <= 4) return `${d.slice(0, 2)}.${d.slice(2)}`;
  return `${d.slice(0, 2)}.${d.slice(2, 4)}.${d.slice(4)}`;
}
function maskTime(text) {
  const d = text.replace(/\D/g, "").slice(0, 4);
  return d.length <= 2 ? d : `${d.slice(0, 2)}:${d.slice(2)}`;
}

function parseDate(text) {
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})\.?$/.exec(text.trim());
  if (!m) return null;
  const [day, month, year] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(year, month - 1, day);
  if (
    d.getFullYear() !== year ||
    d.getMonth() !== month - 1 ||
    d.getDate() !== day
  )
    return null;
  return `${year}-${pad(month)}-${pad(day)}`;
}
function parseTime(text) {
  const m = /^(\d{1,2})(?::(\d{2}))?$/.exec(text.trim());
  if (!m) return null;
  const [h, min] = [Number(m[1]), Number(m[2] ?? 0)];
  if (h > 23 || min > 59) return null;
  return `${pad(h)}:${pad(min)}`;
}

const inputClass =
  "border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500";

export default function DateTimeInput({
  name,
  value,
  onChange,
  required = false,
}) {
  const initial = splitValue(value);
  const [dateText, setDateText] = useState(initial.date);
  const [timeText, setTimeText] = useState(initial.time);
  const dateRef = useRef(null);
  const timeRef = useRef(null);
  const pickerRef = useRef(null);

  const isoDate = parseDate(dateText);
  const isoTime = parseTime(timeText);

  // Javi roditelju novu vrijednost i postavi poruke za provjeru forme
  useEffect(() => {
    const empty = !dateText && !timeText;
    const next = isoDate && isoTime ? `${isoDate}T${isoTime}` : "";
    if (next !== (value || "")) onChange({ target: { name, value: next } });

    let dateMsg = "";
    let timeMsg = "";
    if (!(empty && !required)) {
      if (!isoDate)
        dateMsg = dateText
          ? "Datum mora biti u obliku dd.mm.yyyy."
          : "Unesi datum.";
      if (!isoTime)
        timeMsg = timeText
          ? "Vrijeme mora biti u obliku hh:mm (00:00-23:59)."
          : "Unesi vrijeme.";
    }
    dateRef.current?.setCustomValidity(dateMsg);
    timeRef.current?.setCustomValidity(timeMsg);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dateText, timeText]);

  function openPicker() {
    const el = pickerRef.current;
    if (!el) return;
    try {
      el.showPicker();
    } catch {
      el.focus();
      el.click();
    }
  }

  return (
    <div className="flex gap-2">
      <div className="relative flex-1 min-w-0">
        <input
          ref={dateRef}
          type="text"
          inputMode="numeric"
          placeholder="dd.mm.yyyy."
          aria-label="Datum"
          value={dateText}
          onChange={(e) => setDateText(maskDate(e.target.value))}
          onBlur={() =>
            isoDate && setDateText(splitValue(`${isoDate}T00:00`).date)
          }
          required={required}
          className={`${inputClass} w-full pr-10`}
        />
        <button
          type="button"
          onClick={openPicker}
          aria-label="Odaberi datum u kalendaru"
          className="absolute inset-y-0 right-0 px-3 text-gray-500 hover:text-gray-700"
        >
          📅
        </button>
        {/* Skriveno izvorno polje služi samo za kalendar */}
        <input
          ref={pickerRef}
          type="date"
          tabIndex={-1}
          aria-hidden="true"
          value={isoDate || ""}
          onChange={(e) => {
            const v = e.target.value; // YYYY-MM-DD
            if (v) setDateText(splitValue(`${v}T00:00`).date);
          }}
          className="absolute right-0 bottom-0 w-0 h-0 opacity-0 pointer-events-none"
        />
      </div>
      <input
        ref={timeRef}
        type="text"
        inputMode="numeric"
        placeholder="hh:mm"
        aria-label="Vrijeme"
        value={timeText}
        onChange={(e) => setTimeText(maskTime(e.target.value))}
        onBlur={() => isoTime && setTimeText(isoTime)}
        required={required}
        className={`${inputClass} w-24 shrink-0 text-center`}
      />
    </div>
  );
}
