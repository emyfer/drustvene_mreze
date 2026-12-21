import { useState, useEffect, useRef } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../context/AuthContext";
import DateTimeInput from "../components/DateTimeInput";
import { useConfirm } from "../components/ConfirmDialog";
import NotFoundState from "../components/NotFoundState";

// ── Helpers ───────────────────────────────────────────────────────────────────

function formatDate(iso) {
  if (!iso) return "—";
  return new Date(iso)
    .toLocaleString("hr-HR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    })
    .replace(/(\d)\.\s+(?=\d+\.)/g, "$1."); // "20. 12. 2026." -> "20.12.2026."
}

const DEFAULT_DURATION_MS = 3 * 60 * 60 * 1000; // isto kao u bazi: starts_at + 3 h

// Kraj druženja: ends_at, a ako nije zadan, početak + 3 sata (procjena).
function getEnd(event) {
  if (event.ends_at) return { iso: event.ends_at, estimated: false };
  const iso = new Date(
    new Date(event.starts_at).getTime() + DEFAULT_DURATION_MS,
  ).toISOString();
  return { iso, estimated: true };
}

// Potvrđeno druženje čiji je kraj prošao prikazuje se kao završeno (bez cron joba).
function getStatus(event) {
  if (event.status === "confirmed" && new Date(getEnd(event).iso) < new Date())
    return "finished";
  return event.status;
}

const STATUS_LABEL = {
  proposed: { text: "Prijedlog", cls: "bg-yellow-100 text-yellow-800" },
  confirmed: { text: "Potvrđeno", cls: "bg-green-100  text-green-800" },
  cancelled: { text: "Otkazano", cls: "bg-red-100    text-red-800" },
  finished: { text: "Završeno", cls: "bg-gray-100   text-gray-600" },
};

const VOTE_CHOICES = [
  {
    value: "yes",
    label: "✓ Dolazim",
    cls: "bg-green-600 hover:bg-green-700 text-white",
  },
  {
    value: "maybe",
    label: "? Možda",
    cls: "bg-yellow-500 hover:bg-yellow-600 text-white",
  },
  {
    value: "no",
    label: "✗ Ne mogu",
    cls: "bg-red-500 hover:bg-red-600 text-white",
  },
];

// ── Kartica ───────────────────────────────────────────────────────────────────

function EventCard({ event, onClick }) {
  const st = STATUS_LABEL[getStatus(event)] ?? STATUS_LABEL.proposed;
  const end = getEnd(event);
  return (
    <button
      onClick={onClick}
      className="w-full text-left bg-white border border-gray-200 rounded-xl p-5 hover:shadow-md transition-shadow"
    >
      <div className="flex items-start justify-between gap-2 mb-2">
        <h3 className="font-semibold text-gray-900 leading-snug break-words min-w-0">
          {event.title}
        </h3>
        <span
          className={`shrink-0 text-xs font-medium px-2 py-0.5 rounded-full ${st.cls}`}
        >
          {st.text}
        </span>
      </div>

      <p className="text-sm text-gray-500 mb-3 line-clamp-2">
        {event.description || "Bez opisa."}
      </p>

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-400">
        {event.group_name && (
          <span className="font-medium text-blue-600">
            👥 {event.group_name}
          </span>
        )}
        <span>📅 {formatDate(event.starts_at)}</span>
        <span>
          🏁 {formatDate(end.iso)}
          {end.estimated && " (procjena)"}
        </span>
        {event.location_name && <span>📍 {event.location_name}</span>}
        {event.price_cents ? (
          <span>💶 {(event.price_cents / 100).toFixed(2)} EUR</span>
        ) : (
          <span>Besplatno</span>
        )}
      </div>

      {/* Glasovi + kreator */}
      <div className="mt-3 flex items-center justify-between text-xs text-gray-500">
        <div className="flex gap-3">
          <span className="text-green-600 font-medium">
            ✓ {event.yes_count ?? 0}
          </span>
          <span className="text-yellow-600 font-medium">
            ? {event.maybe_count ?? 0}
          </span>
          <span className="text-red-600 font-medium">
            ✗ {event.no_count ?? 0}
          </span>
        </div>
        {event.is_auto ? (
          <span className="text-gray-400">🤖 Automatski prijedlog</span>
        ) : (
          event.creator_username && (
            <span className="text-gray-400">@{event.creator_username}</span>
          )
        )}
      </div>
    </button>
  );
}

// ── Modal detalji ─────────────────────────────────────────────────────────────

function EventDetail({ eventId, onClose, onUpdate, onDelete }) {
  const { user } = useAuth();
  const confirmDialog = useConfirm();
  const [event, setEvent] = useState(null);
  const [comments, setComments] = useState([]);
  const [newComment, setNewComment] = useState("");
  const [loading, setLoading] = useState(true);
  const [voting, setVoting] = useState(false);
  const [editing, setEditing] = useState(false);
  const [voters, setVoters] = useState([]);
  const [copied, setCopied] = useState(false);

  async function handleShare() {
    const url = `${window.location.origin}/events/${eventId}`;
    // Na mobitelu otvori izbornik za dijeljenje, inače kopiraj link
    if (navigator.share) {
      try {
        await navigator.share({ title: event?.title, url });
        return;
      } catch (err) {
        if (err.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Kopiraj link:", url);
    }
  }
  const [error, setError] = useState("");
  const [gone, setGone] = useState(false); // druženje ne postoji ili ga korisnik više ne smije vidjeti

  // Greška pri radnji. Kod 403/404 provjeri postoji li druženje još i je li dostupno,
  // pa ili osvježi prikaz (npr. promijenjene ovlasti) ili prikaži "nije dostupno".
  async function handleError(err) {
    setError(err.message);
    if (err.status !== 403 && err.status !== 404) return;
    try {
      setEvent(await api.get(`/api/events/${eventId}`));
    } catch (e2) {
      if ([400, 403, 404].includes(e2.status)) setGone(true);
    }
    onUpdate(); // osvježi listu u pozadini
  }

  useEffect(() => {
    setLoading(true);
    setGone(false);
    setError("");
    Promise.all([
      api.get(`/api/events/${eventId}`),
      api.get(`/api/events/${eventId}/comments`),
      api.get(`/api/events/${eventId}/votes`),
    ])
      .then(([ev, cm, vt]) => {
        setEvent(ev);
        setComments(cm);
        setVoters(vt);
      })
      .catch((err) => {
        if ([400, 403, 404].includes(err.status)) setGone(true);
        else setError(err.message);
      })
      .finally(() => setLoading(false));
  }, [eventId]);

  async function castVote(choice) {
    setVoting(true);
    try {
      await api.put(`/api/events/${eventId}/vote`, { choice });
      const [updated, vt] = await Promise.all([
        api.get(`/api/events/${eventId}`),
        api.get(`/api/events/${eventId}/votes`),
      ]);
      setEvent(updated);
      setVoters(vt);
      onUpdate(updated); // glasanje može promijeniti status, osvježi listu
    } catch (err) {
      handleError(err);
    } finally {
      setVoting(false);
    }
  }

  async function postComment(e) {
    e.preventDefault();
    if (!newComment.trim()) return;
    try {
      await api.post(`/api/events/${eventId}/comments`, { body: newComment });
      const updated = await api.get(`/api/events/${eventId}/comments`);
      setComments(updated);
      setNewComment("");
    } catch (err) {
      handleError(err);
    }
  }

  function handleUpdated(updated) {
    setEvent(updated);
    onUpdate(updated); // osvježi karticu u listi
    setEditing(false);
  }

  async function handleDelete() {
    if (
      !(await confirmDialog({
        title: "Obrisati događaj?",
        message: "Događaj, glasovi i komentari bit će obrisani.",
        confirmText: "Obriši",
        danger: true,
      }))
    )
      return;
    try {
      await api.delete(`/api/events/${eventId}`);
      onDelete(eventId);
      onClose();
    } catch (err) {
      handleError(err);
    }
  }

  // Automatski prijedlog smije uređivati svaki član (grupni događaj ionako vide samo članovi)
  const isCreator =
    user && event && (event.created_by === user.id || event.is_auto);

  return (
    <>
      <div
        className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center sm:p-4"
        onClick={(e) => e.target === e.currentTarget && onClose()}
      >
        <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-xl w-full max-w-lg max-h-[92dvh] flex flex-col">
          {/* Zaglavlje */}
          <div className="flex items-center justify-between p-5 border-b border-gray-100">
            <div className="min-w-0 pr-4">
              <h2 className="font-bold text-lg text-gray-900 leading-tight break-words">
                {loading
                  ? "Učitavanje…"
                  : gone
                    ? "Događaj nije dostupan"
                    : event?.title}
              </h2>
              {event?.is_auto ? (
                <p className="text-xs text-gray-400 mt-0.5">
                  🤖 Automatski prijedlog: svaki član grupe ga može urediti ili
                  obrisati
                </p>
              ) : (
                event?.creator_username && (
                  <p className="text-xs text-gray-400 mt-0.5">
                    @{event.creator_username}
                  </p>
                )
              )}
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {!gone && (
                <button
                  onClick={handleShare}
                  className="text-sm text-blue-600 hover:text-blue-800 font-medium"
                >
                  {copied ? "Kopirano ✓" : "Podijeli"}
                </button>
              )}
              {isCreator && !gone && (
                <>
                  <button
                    onClick={() => setEditing(true)}
                    className="text-sm text-blue-600 hover:text-blue-800 font-medium"
                  >
                    Uredi
                  </button>
                  <button
                    onClick={handleDelete}
                    className="text-sm text-red-600 hover:text-red-800 font-medium"
                  >
                    Obriši
                  </button>
                </>
              )}
              <button
                onClick={onClose}
                className="text-gray-400 hover:text-gray-600 text-xl leading-none p-1"
              >
                ✕
              </button>
            </div>
          </div>

          {/* Sadržaj */}
          <div className="overflow-y-auto flex-1 p-5 space-y-5">
            {error && !gone && <p className="text-red-600 text-sm">{error}</p>}

            {gone && (
              <NotFoundState
                title="Događaj nije dostupan"
                message="Možda je obrisan ili više nisi član grupe kojoj pripada. Provjeri link ili se vrati na popis."
                actionLabel="Natrag na događaje"
                onAction={onClose}
              />
            )}

            {!loading && !gone && event && (
              <>
                {/* Meta */}
                <div className="text-sm text-gray-500 space-y-1">
                  <p>📅 Početak: {formatDate(event.starts_at)}</p>
                  <p>
                    🏁 Kraj: {formatDate(getEnd(event).iso)}
                    {getEnd(event).estimated && " (procjena)"}
                  </p>
                  {event.location_name && (
                    <p>
                      📍 {event.location_name}
                      {event.address && `, ${event.address}`}
                    </p>
                  )}
                  {event.price_cents ? (
                    <p>💶 {(event.price_cents / 100).toFixed(2)} EUR</p>
                  ) : (
                    <p>Besplatno</p>
                  )}
                </div>

                {/* Opis */}
                {event.description && (
                  <p className="text-sm text-gray-700 leading-relaxed">
                    {event.description}
                  </p>
                )}

                {/* Glasanje */}
                <div>
                  <p className="text-xs font-semibold text-gray-500 uppercase mb-2">
                    Glasanje
                  </p>
                  <div className="flex gap-2 flex-wrap mb-2">
                    {VOTE_CHOICES.map((v) => (
                      <button
                        key={v.value}
                        disabled={voting}
                        onClick={() => castVote(v.value)}
                        className={`flex-1 sm:flex-none text-sm sm:text-xs font-medium px-3 py-2.5 sm:py-1.5 rounded-lg transition-colors disabled:opacity-50 ${v.cls}
                          ${event.my_vote === v.value ? "ring-2 ring-offset-1 ring-gray-400" : ""}`}
                      >
                        {v.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-3 text-xs text-gray-500">
                    <span className="text-green-600 font-medium">
                      ✓ {event.yes_count ?? 0}
                    </span>
                    <span className="text-yellow-600 font-medium">
                      ? {event.maybe_count ?? 0}
                    </span>
                    <span className="text-red-600 font-medium">
                      ✗ {event.no_count ?? 0}
                    </span>
                  </div>
                  {voters.length > 0 && (
                    <div className="mt-3 space-y-2">
                      {VOTE_CHOICES.map((v) => {
                        const list = voters.filter((x) => x.vote === v.value);
                        if (!list.length) return null;
                        return (
                          <div key={v.value} className="text-xs">
                            <span className="font-medium text-gray-600">
                              {v.label} ({list.length}):{" "}
                            </span>
                            <span className="text-gray-700">
                              {list.map((x) => x.display_name).join(", ")}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Komentari */}
                <div>
                  <p className="text-xs font-semibold text-gray-500 uppercase mb-2">
                    Komentari
                  </p>
                  <div className="space-y-2 mb-3">
                    {comments.length === 0 && (
                      <p className="text-sm text-gray-400">Nema komentara.</p>
                    )}
                    {comments
                      .filter((c) => !c.deleted_at)
                      .map((c) => (
                        <div
                          key={c.id}
                          className="bg-gray-50 rounded-lg px-3 py-2"
                        >
                          <p className="text-xs font-medium text-gray-700">
                            {c.display_name ?? "Obrisani korisnik"}
                          </p>
                          <p className="text-sm text-gray-800">{c.body}</p>
                        </div>
                      ))}
                  </div>

                  <form onSubmit={postComment} className="flex gap-2">
                    <input
                      value={newComment}
                      onChange={(e) => setNewComment(e.target.value)}
                      placeholder="Napiši komentar…"
                      className="flex-1 text-sm border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <button
                      type="submit"
                      className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-4 rounded-lg transition-colors"
                    >
                      Pošalji
                    </button>
                  </form>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {editing && event && (
        <EditEventModal
          event={event}
          onClose={() => setEditing(false)}
          onSave={handleUpdated}
        />
      )}
    </>
  );
}

// ── Modal uređivanje ──────────────────────────────────────────────────────────

function EditEventModal({ event, onClose, onSave }) {
  // Pretvori ISO timestamp u format koji datetime-local razumije
  function toLocalInput(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  const [form, setForm] = useState({
    title: event.title ?? "",
    description: event.description ?? "",
    starts_at: toLocalInput(event.starts_at),
    ends_at: toLocalInput(event.ends_at),
    location_name: event.location_name ?? "",
    address: event.address ?? "",
    price_cents: event.price_cents ? (event.price_cents / 100).toFixed(2) : "",
    min_participants: event.min_participants ?? "",
    status: event.status ?? "proposed",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function handle(e) {
    setForm((f) => ({ ...f, [e.target.name]: e.target.value }));
  }

  async function submit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const payload = {
        title: form.title || undefined,
        description: form.description || undefined,
        starts_at: form.starts_at
          ? new Date(form.starts_at).toISOString()
          : undefined,
        ends_at: form.ends_at
          ? new Date(form.ends_at).toISOString()
          : undefined,
        location_name: form.location_name || undefined,
        address: form.address || undefined,
        price_cents: form.price_cents
          ? Math.round(parseFloat(form.price_cents) * 100)
          : undefined,
        min_participants:
          form.min_participants !== ""
            ? parseInt(form.min_participants, 10)
            : undefined,
        status: form.status,
      };
      const updated = await api.patch(`/api/events/${event.id}`, payload);
      onSave(updated);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/40 flex items-end sm:items-center justify-center sm:p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-xl w-full max-w-md max-h-[92dvh] flex flex-col">
        <div className="flex items-center justify-between p-5 border-b border-gray-100">
          <h2 className="font-bold text-lg text-gray-900">Uredi događaj</h2>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 text-xl"
          >
            ✕
          </button>
        </div>

        <div className="overflow-y-auto flex-1 p-5">
          {error && <p className="mb-4 text-red-600 text-sm">{error}</p>}
          {event.is_auto && (
            <p className="mb-4 text-sm text-yellow-800 bg-yellow-100 rounded-lg px-3 py-2">
              Ovo je automatski prijedlog. Ako ga promijeniš, svi dosadašnji
              glasovi se brišu, a članovi grupe dobivaju obavijest.
            </p>
          )}

          <form onSubmit={submit} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Naziv *
              </label>
              <input
                name="title"
                value={form.title}
                onChange={handle}
                required
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Opis
              </label>
              <textarea
                name="description"
                value={form.description}
                onChange={handle}
                rows={3}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Početak *
              </label>
              <DateTimeInput
                name="starts_at"
                value={form.starts_at}
                onChange={handle}
                required
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Kraj
              </label>
              <DateTimeInput
                name="ends_at"
                value={form.ends_at}
                onChange={handle}
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Lokacija
              </label>
              <input
                name="location_name"
                value={form.location_name}
                onChange={handle}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Adresa
              </label>
              <input
                name="address"
                value={form.address}
                onChange={handle}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Cijena (EUR)
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                name="price_cents"
                value={form.price_cents}
                onChange={handle}
                placeholder="0 = besplatno"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Minimalni broj sudionika
              </label>
              <input
                type="number"
                min="1"
                step="1"
                name="min_participants"
                value={form.min_participants}
                onChange={handle}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <p className="mt-1 text-xs text-gray-400">
                Prijedlog se potvrđuje kad toliko ljudi odabere „Dolazim”.
                Vrijednost se ne može obrisati, samo promijeniti.
              </p>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Status
              </label>
              <select
                name="status"
                value={form.status}
                onChange={handle}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
              >
                <option value="proposed">Prijedlog</option>
                <option value="confirmed">Potvrđeno</option>
                <option value="cancelled">Otkazano</option>
              </select>
            </div>

            <div className="flex gap-3 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 border border-gray-300 text-gray-700 rounded-lg py-2 text-sm hover:bg-gray-50 transition-colors"
              >
                Odustani
              </button>
              <button
                type="submit"
                disabled={busy}
                className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg py-2 text-sm font-medium transition-colors"
              >
                {busy ? "Spremanje…" : "Spremi"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

// ── Form kreiranje ─────────────────────────────────────────────────────────────

function CreateEventModal({ onClose, onCreate }) {
  const [form, setForm] = useState({
    title: "",
    description: "",
    starts_at: "",
    ends_at: "",
    location_name: "",
    price_cents: "",
    min_participants: "",
    group_id: "",
  });
  const [groups, setGroups] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Učitaj grupe kojima korisnik pripada
  useEffect(() => {
    api
      .get("/api/groups")
      .then(setGroups)
      .catch(() => {});
  }, []);

  function handle(e) {
    setForm((f) => ({ ...f, [e.target.name]: e.target.value }));
  }

  async function submit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const payload = {
        ...form,
        starts_at: new Date(form.starts_at).toISOString(),
        ends_at: form.ends_at
          ? new Date(form.ends_at).toISOString()
          : undefined,
        price_cents: form.price_cents
          ? Math.round(parseFloat(form.price_cents) * 100)
          : undefined,
        group_id: form.group_id || undefined,
        min_participants: form.min_participants
          ? parseInt(form.min_participants, 10)
          : undefined,
      };
      const ev = await api.post("/api/events", payload);
      onCreate(ev);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center sm:p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-xl w-full max-w-md p-5 sm:p-6 max-h-[92dvh] overflow-y-auto">
        <div className="flex items-center justify-between mb-5">
          <h2 className="font-bold text-lg text-gray-900">Novi događaj</h2>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 text-xl"
          >
            ✕
          </button>
        </div>

        {error && <p className="mb-4 text-red-600 text-sm">{error}</p>}

        <form onSubmit={submit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Naziv *
            </label>
            <input
              name="title"
              value={form.title}
              onChange={handle}
              required
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Opis
            </label>
            <textarea
              name="description"
              value={form.description}
              onChange={handle}
              rows={3}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Datum i vrijeme *
            </label>
            <DateTimeInput
              name="starts_at"
              value={form.starts_at}
              onChange={handle}
              required
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Kraj
            </label>
            <DateTimeInput
              name="ends_at"
              value={form.ends_at}
              onChange={handle}
            />
            <p className="mt-1 text-xs text-gray-400">
              Ako nije postavljeno, podrazumijeva se 3 sata nakon početka.
            </p>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Lokacija
            </label>
            <input
              name="location_name"
              value={form.location_name}
              onChange={handle}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Minimalni broj sudionika
            </label>
            <input
              type="number"
              min="1"
              step="1"
              name="min_participants"
              value={form.min_participants}
              onChange={handle}
              placeholder="Prazno = odmah potvrđeno"
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <p className="mt-1 text-xs text-gray-400">
              Događaj postaje potvrđen kad toliko ljudi odabere „Dolazim”. Ako
              ostane prazno, potvrđen je odmah.
            </p>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Cijena (EUR)
            </label>
            <input
              type="number"
              min="0"
              step="0.01"
              name="price_cents"
              value={form.price_cents}
              onChange={handle}
              placeholder="0 = besplatno"
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Grupa
            </label>
            <select
              name="group_id"
              value={form.group_id}
              onChange={handle}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
            >
              <option value="">— Javni događaj —</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-gray-400">
              {form.group_id
                ? "Vidljivo samo članovima odabrane grupe."
                : "Vidljivo svima."}
            </p>
          </div>

          <div className="flex gap-3 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 border border-gray-300 text-gray-700 rounded-lg py-2 text-sm hover:bg-gray-50 transition-colors"
            >
              Odustani
            </button>
            <button
              type="submit"
              disabled={busy}
              className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg py-2 text-sm font-medium transition-colors"
            >
              {busy ? "Stvaranje…" : "Stvori"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Glavna stranica ───────────────────────────────────────────────────────────

// ── Filter po grupi ───────────────────────────────────────────────────────────

function GroupFilter({ value, onChange, groups, events }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const options = [
    { value: "", label: "Sve grupe", count: events.length },
    {
      value: "public",
      label: "Javni događaji",
      count: events.filter((e) => !e.group_id).length,
    },
    ...groups.map((g) => ({
      value: g.id,
      label: g.name,
      count: events.filter((e) => e.group_id === g.id).length,
    })),
  ];
  const current = options.find((o) => o.value === value) ?? options[0];

  return (
    <div ref={ref} className="relative mb-5 w-full sm:w-72">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`w-full flex items-center gap-2 rounded-full border px-3 py-2 text-sm font-medium shadow-sm transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 ${
          value
            ? "bg-blue-50 border-blue-300 text-blue-700"
            : "bg-white border-gray-300 text-gray-700 hover:border-gray-400"
        }`}
      >
        <span>👥</span>
        <span className="flex-1 text-left truncate">{current.label}</span>
        <span className="text-xs opacity-60">{current.count}</span>
        <svg
          className={`h-4 w-4 shrink-0 text-gray-400 transition-transform ${open ? "rotate-180" : ""}`}
          viewBox="0 0 20 20"
          fill="currentColor"
          aria-hidden="true"
        >
          <path
            fillRule="evenodd"
            d="M5.23 7.21a.75.75 0 011.06.02L10 11.17l3.71-3.94a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
            clipRule="evenodd"
          />
        </svg>
      </button>

      {open && (
        <ul
          role="listbox"
          className="absolute z-30 mt-2 w-full max-h-72 overflow-y-auto bg-white border border-gray-200 rounded-xl shadow-lg py-1"
        >
          {options.map((o) => (
            <li
              key={o.value || "all"}
              role="option"
              aria-selected={o.value === value}
            >
              <button
                type="button"
                onClick={() => {
                  onChange(o.value);
                  setOpen(false);
                }}
                className={`w-full flex items-center gap-2 px-4 py-2 text-sm text-left transition-colors ${
                  o.value === value
                    ? "bg-blue-50 text-blue-700 font-medium"
                    : "text-gray-700 hover:bg-gray-50"
                }`}
              >
                <span className="flex-1 truncate">{o.label}</span>
                <span className="text-xs text-gray-400">{o.count}</span>
                {o.value === value && <span>✓</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function Events() {
  const { eventId: selectedId } = useParams(); // /events/:eventId otvara detalje
  const navigate = useNavigate();
  const setSelectedId = (id) => navigate(id ? `/events/${id}` : "/events");
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [tab, setTab] = useState("upcoming"); // 'upcoming' | 'suggested' | 'past'
  const [groups, setGroups] = useState([]);
  const [groupFilter, setGroupFilter] = useState(""); // '' = sve, 'public' = bez grupe, inače id grupe

  useEffect(() => {
    api
      .get("/api/groups")
      .then(setGroups)
      .catch(() => {});
  }, []);

  const visibleEvents = events.filter((ev) =>
    !groupFilter
      ? true
      : groupFilter === "public"
        ? !ev.group_id
        : ev.group_id === groupFilter,
  );
  function loadEvents(silent = false) {
    if (!silent) setLoading(true);
    setError("");
    const path =
      tab === "suggested"
        ? "/api/events?status=proposed&upcoming=true"
        : tab === "past"
          ? "/api/events/past"
          : "/api/events?status=confirmed";

    return api
      .get(path)
      .then(setEvents)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    loadEvents();
  }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div>
      {/* Zaglavlje */}
      <div className="flex items-center justify-between mb-5">
        <h1 className="text-xl font-bold text-gray-900">Događaji</h1>
        <button
          onClick={() => setShowCreate(true)}
          className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-4 py-2 rounded-lg transition-colors whitespace-nowrap"
        >
          + Novi događaj
        </button>
      </div>

      {/* Tabovi */}
      <div className="flex gap-1 mb-5 bg-gray-100 p-1 rounded-lg w-full sm:w-fit">
        {[
          ["upcoming", "Nadolazeći"],
          ["suggested", "Prijedlozi"],
          ["past", "Prošli"],
        ].map(([key, label]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`flex-1 sm:flex-none text-sm font-medium px-3 sm:px-4 py-2 sm:py-1.5 rounded-md transition-colors ${
              tab === key
                ? "bg-white text-gray-900 shadow-sm"
                : "text-gray-500 hover:text-gray-700"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Filter po grupi */}
      <GroupFilter
        value={groupFilter}
        onChange={setGroupFilter}
        groups={groups}
        events={events}
      />

      {/* Lista */}
      {loading && <p className="text-sm text-gray-400">Učitavanje…</p>}
      {error && (
        <p className="rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3">
          {error}
        </p>
      )}
      {!loading && !error && visibleEvents.length === 0 && (
        <p className="text-sm text-gray-400">
          Nema događaja. Pozovi prijatelje na druženje!
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {visibleEvents.map((ev) => (
          <EventCard
            key={ev.id}
            event={ev}
            onClick={() => setSelectedId(ev.id)}
          />
        ))}
      </div>

      {/* Modali */}
      {selectedId && (
        <EventDetail
          eventId={selectedId}
          onClose={() => setSelectedId(null)}
          onUpdate={() => loadEvents(true)}
          onDelete={(id) => {
            setEvents((prev) => prev.filter((e) => e.id !== id));
            setSelectedId(null);
          }}
        />
      )}
      {showCreate && (
        <CreateEventModal
          onClose={() => setShowCreate(false)}
          onCreate={() => loadEvents(true)}
        />
      )}
    </div>
  );
}
