import { useState, useEffect } from "react";
import { api } from "../api";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useConfirm } from "../components/ConfirmDialog";

// ── Helpers ───────────────────────────────────────────────────────────────────

const ROLE_LABEL = { owner: "Vlasnik", admin: "Admin", member: "Član" };

// ── Kartica grupe ─────────────────────────────────────────────────────────────

function GroupCard({ group, onClick }) {
  return (
    <button
      onClick={onClick}
      className="w-full text-left bg-white border border-gray-200 rounded-xl p-5 hover:shadow-md transition-shadow"
    >
      <div className="flex items-center justify-between mb-1">
        <h3 className="font-semibold text-gray-900">{group.name}</h3>
        <span className="text-xs text-gray-400">
          {ROLE_LABEL[group.my_role]}
        </span>
      </div>
      <p className="text-sm text-gray-500 line-clamp-2">
        {group.description || "Bez opisa."}
      </p>
    </button>
  );
}

// ── Detail grupe (panel desno / modal) ────────────────────────────────────────

function GroupDetail({ group, onClose, onLeave, onStale }) {
  const { user } = useAuth();
  const confirmDialog = useConfirm();
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [invUsername, setInvUsername] = useState("");
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");

  // Kod 403/404 grupa je možda obrisana ili je korisnik uklonjen, ili mu se promijenila uloga.
  // Roditelj ponovno učita popis grupa pa zatvori detalje ili osvježi ulogu.
  function handleError(err) {
    setError(err.message);
    if (err.status === 403 || err.status === 404) onStale(group);
  }

  useEffect(() => {
    api
      .get(`/api/groups/${group.id}/members`)
      .then(setMembers)
      .catch(handleError)
      .finally(() => setLoading(false));
  }, [group.id]);

  async function invite(e) {
    e.preventDefault();
    setError("");
    setMsg("");
    try {
      await api.post(`/api/groups/${group.id}/invitations`, {
        username: invUsername.replace(/^@/, ""),
      });
      setMsg(`Pozivnica poslana korisniku @${invUsername.replace(/^@/, "")}!`);
      setInvUsername("");
    } catch (err) {
      handleError(err);
    }
  }

  async function leave() {
    const isOwner = group.my_role === "owner";
    const alone = isOwner && members.length <= 1;
    const message = alone
      ? `Ti si jedini član, pa će se grupa „${group.name}” obrisati.`
      : isOwner
        ? "Vlasništvo će automatski prijeći na najstarijeg člana."
        : `Više nećeš vidjeti događaje grupe „${group.name}”.`;
    if (
      !(await confirmDialog({
        title: alone ? "Napustiti i obrisati grupu?" : "Napustiti grupu?",
        message,
        confirmText: "Napusti",
        danger: true,
      }))
    )
      return;
    try {
      await api.delete(`/api/groups/${group.id}/members/${user.id}`);
      onLeave(group.id);
      onClose();
    } catch (err) {
      handleError(err);
    }
  }

  async function deleteGroup() {
    if (
      !(await confirmDialog({
        title: "Obrisati grupu?",
        message: `Grupa „${group.name}” bit će obrisana za sve članove.`,
        confirmText: "Obriši grupu",
        danger: true,
      }))
    )
      return;
    try {
      await api.delete(`/api/groups/${group.id}`);
      onLeave(group.id);
      onClose();
    } catch (err) {
      handleError(err);
    }
  }

  // Samo vlasnik: postavi ili ukloni administratora
  const [roleBusy, setRoleBusy] = useState(null);
  async function setRole(m, role) {
    if (
      role === "member" &&
      !(await confirmDialog({
        title: "Ukloniti admina?",
        message: `${m.display_name} više neće moći pozivati članove ni upravljati linkom za pozivanje.`,
        confirmText: "Ukloni admina",
      }))
    )
      return;
    setError("");
    setMsg("");
    setRoleBusy(m.id);
    try {
      await api.patch(`/api/groups/${group.id}/members/${m.id}`, { role });
      setMembers((list) =>
        list.map((x) => (x.id === m.id ? { ...x, role } : x)),
      );
      setMsg(
        role === "admin"
          ? `${m.display_name} je sada admin.`
          : `${m.display_name} više nije admin.`,
      );
    } catch (err) {
      handleError(err);
    } finally {
      setRoleBusy(null);
    }
  }

  async function removeMember(m) {
    if (
      !(await confirmDialog({
        title: "Izbaciti člana?",
        message: `${m.display_name} će biti uklonjen iz grupe.`,
        confirmText: "Izbaci",
        danger: true,
      }))
    )
      return;
    try {
      await api.delete(`/api/groups/${group.id}/members/${m.id}`);
      setMembers((list) => list.filter((x) => x.id !== m.id));
    } catch (err) {
      handleError(err);
    }
  }

  const canManage = group.my_role === "owner" || group.my_role === "admin";

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center sm:p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-xl w-full max-w-md max-h-[92dvh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-gray-100">
          <div>
            <h2 className="font-bold text-lg text-gray-900">{group.name}</h2>
            <p className="text-xs text-gray-400">{ROLE_LABEL[group.my_role]}</p>
          </div>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 text-xl"
          >
            ✕
          </button>
        </div>

        <div className="overflow-y-auto flex-1 p-5 space-y-5">
          {error && <p className="text-red-600 text-sm">{error}</p>}
          {msg && <p className="text-green-600 text-sm">{msg}</p>}

          {/* Opis */}
          {group.description && (
            <p className="text-sm text-gray-600">{group.description}</p>
          )}

          {/* Članovi */}
          <div>
            <p className="text-xs font-semibold text-gray-500 uppercase mb-2">
              Članovi
            </p>
            {loading ? (
              <p className="text-sm text-gray-400">Učitavanje…</p>
            ) : (
              <ul className="space-y-1">
                {members.map((m) => (
                  <li
                    key={m.id}
                    className="flex items-center justify-between text-sm"
                  >
                    <span className="text-gray-800">
                      {m.display_name}
                      <span className="ml-2 text-xs text-gray-400">
                        {ROLE_LABEL[m.role]}
                      </span>
                    </span>
                    {group.my_role === "owner" && m.id !== user.id && (
                      <span className="flex items-center gap-3 shrink-0">
                        <button
                          onClick={() =>
                            setRole(m, m.role === "admin" ? "member" : "admin")
                          }
                          disabled={roleBusy === m.id}
                          className="text-xs text-blue-600 hover:text-blue-800 disabled:opacity-50"
                        >
                          {m.role === "admin"
                            ? "Ukloni admina"
                            : "Postavi za admina"}
                        </button>
                        <button
                          onClick={() => removeMember(m)}
                          className="text-xs text-red-600 hover:text-red-800"
                        >
                          Ukloni
                        </button>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Pošalji pozivnicu */}
          {canManage && (
            <div>
              <p className="text-xs font-semibold text-gray-500 uppercase mb-2">
                Pozovi korisnika
              </p>
              <form onSubmit={invite} className="flex gap-2">
                <div className="relative flex-1">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm select-none">
                    @
                  </span>
                  <input
                    value={invUsername}
                    onChange={(e) => setInvUsername(e.target.value)}
                    placeholder="korisničko ime"
                    className="w-full text-sm border border-gray-300 rounded-lg pl-7 pr-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <button
                  type="submit"
                  className="bg-blue-600 hover:bg-blue-700 text-white text-sm px-3 rounded-lg transition-colors"
                >
                  Pozovi
                </button>
              </form>
            </div>
          )}

          {canManage && (
            <InviteLinkSection groupId={group.id} onError={handleError} />
          )}
        </div>

        {/* Podnožje */}
        <div className="p-4 border-t border-gray-100 space-y-1">
          <button
            onClick={leave}
            className="w-full text-sm text-red-600 hover:text-red-800 py-2 transition-colors"
          >
            Napusti grupu
          </button>
          {group.my_role === "owner" && (
            <button
              onClick={deleteGroup}
              className="w-full text-sm text-red-600 hover:text-red-800 font-medium py-2 transition-colors"
            >
              Obriši grupu
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Kreiranje grupe ────────────────────────────────────────────────────────────

// ── Pozivni link (admin/owner) ────────────────────────────────────────────────

// dd.mm.yyyy. HH:MM (lokalno vrijeme), bez razmaka u datumu
function formatDate(iso) {
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}. ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function InviteLinkSection({ groupId, onError }) {
  const confirmDialog = useConfirm();
  const [link, setLink] = useState(undefined); // undefined = učitavanje, null = nema linka
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    api
      .get(`/api/groups/${groupId}/invite-link`)
      .then(setLink)
      .catch((err) => {
        setLink(null);
        onError(err);
      });
  }, [groupId]);

  const url = link ? `${window.location.origin}/join/${link.token}` : "";

  async function create() {
    if (link) {
      const ok = await confirmDialog({
        title: "Novi link za pozivanje?",
        message:
          "Trenutni link prestat će vrijediti. Tko ga još nije iskoristio, trebat će novi.",
        confirmText: "Stvori novi",
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      setLink(await api.post(`/api/groups/${groupId}/invite-link`));
      setCopied(false);
    } catch (err) {
      onError(err);
    } finally {
      setBusy(false);
    }
  }

  async function revoke() {
    const ok = await confirmDialog({
      title: "Poništiti link?",
      message:
        "Link više neće raditi. Članovi koji su se već pridružili ostaju u grupi.",
      confirmText: "Poništi",
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await api.delete(`/api/groups/${groupId}/invite-link`);
      setLink(null);
    } catch (err) {
      onError(err);
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard nije dostupan (npr. http na mobitelu): označi tekst za ručno kopiranje
      document.getElementById(`invite-link-${groupId}`)?.select();
    }
  }

  if (link === undefined) return null;

  return (
    <div>
      <p className="text-xs font-semibold text-gray-500 uppercase mb-2">
        Link za pozivanje
      </p>
      {link ? (
        <div className="space-y-2">
          <div className="flex gap-2">
            <input
              id={`invite-link-${groupId}`}
              readOnly
              value={url}
              onFocus={(e) => e.target.select()}
              className="flex-1 min-w-0 text-sm border border-gray-300 rounded-lg px-3 py-2 bg-gray-50 text-gray-700"
            />
            <button
              onClick={copy}
              className="bg-blue-600 hover:bg-blue-700 text-white text-sm px-3 rounded-lg transition-colors whitespace-nowrap"
            >
              {copied ? "Kopirano ✓" : "Kopiraj"}
            </button>
          </div>
          <p className="text-xs text-gray-400">
            Svatko s linkom može se pridružiti do {formatDate(link.expires_at)}.
          </p>
          <div className="flex gap-4">
            <button
              onClick={create}
              disabled={busy}
              className="text-xs text-blue-600 hover:text-blue-800 disabled:opacity-50"
            >
              Novi link
            </button>
            <button
              onClick={revoke}
              disabled={busy}
              className="text-xs text-red-600 hover:text-red-800 disabled:opacity-50"
            >
              Poništi link
            </button>
          </div>
        </div>
      ) : (
        <button
          onClick={create}
          disabled={busy}
          className="text-sm text-blue-600 hover:text-blue-800 font-medium disabled:opacity-50"
        >
          {busy ? "Trenutak…" : "+ Stvori link za pozivanje"}
        </button>
      )}
    </div>
  );
}

function CreateGroupModal({ onClose, onCreate }) {
  const [form, setForm] = useState({ name: "", description: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const g = await api.post("/api/groups", form);
      onCreate(g);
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
      <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-xl w-full max-w-sm p-5 sm:p-6 max-h-[92dvh] overflow-y-auto">
        <div className="flex items-center justify-between mb-5">
          <h2 className="font-bold text-lg text-gray-900">Nova grupa</h2>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 text-xl"
          >
            ✕
          </button>
        </div>

        {error && <p className="mb-3 text-red-600 text-sm">{error}</p>}

        <form onSubmit={submit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Naziv *
            </label>
            <input
              name="name"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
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
              rows={3}
              onChange={(e) =>
                setForm((f) => ({ ...f, description: e.target.value }))
              }
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
            />
          </div>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 border border-gray-300 text-gray-700 rounded-lg py-2 text-sm hover:bg-gray-50"
            >
              Odustani
            </button>
            <button
              type="submit"
              disabled={busy}
              className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg py-2 text-sm font-medium"
            >
              {busy ? "Stvaranje…" : "Stvori"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Inbox pozivnica ────────────────────────────────────────────────────────────

function InvitationsInbox({ onAccepted }) {
  const [invitations, setInvitations] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get("/api/groups/invitations/inbox")
      .then(setInvitations)
      .finally(() => setLoading(false));
  }, []);

  async function respond(invId, action) {
    try {
      await api.patch(`/api/groups/invitations/${invId}`, { action });
      setInvitations((prev) => prev.filter((i) => i.id !== invId));
      if (action === "accepted") onAccepted();
    } catch (err) {
      console.error(err);
    }
  }

  if (loading || invitations.length === 0) return null;

  return (
    <div className="mb-5 bg-blue-50 border border-blue-200 rounded-xl p-4">
      <p className="text-sm font-semibold text-blue-800 mb-3">
        Pozivnice ({invitations.length})
      </p>
      <ul className="space-y-2">
        {invitations.map((inv) => (
          <li
            key={inv.id}
            className="flex items-center justify-between text-sm"
          >
            <span className="text-gray-800">
              <span className="font-medium">{inv.group_name}</span>
              {inv.invited_by_name && (
                <span className="text-gray-400"> od {inv.invited_by_name}</span>
              )}
            </span>
            <div className="flex gap-2">
              <button
                onClick={() => respond(inv.id, "accepted")}
                className="text-green-600 hover:text-green-800 font-medium"
              >
                Prihvati
              </button>
              <button
                onClick={() => respond(inv.id, "declined")}
                className="text-red-600 hover:text-red-800"
              >
                Odbij
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ── Glavna stranica ───────────────────────────────────────────────────────────

export default function Groups() {
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(null);
  const [showCreate, setShowCreate] = useState(false);
  const [notice, setNotice] = useState("");

  function loadGroups() {
    setLoading(true);
    api
      .get("/api/groups")
      .then(setGroups)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }

  // Detalji grupe javili su 403/404: ponovno učitaj popis. Ako grupe više nema,
  // zatvori detalje i objasni zašto, inače osvježi podatke (npr. promijenjenu ulogu).
  async function handleStale(stale) {
    try {
      const fresh = await api.get("/api/groups");
      setGroups(fresh);
      const current = fresh.find((g) => g.id === stale.id);
      if (current) {
        setSelected(current);
      } else {
        setSelected(null);
        setNotice(
          `Grupa „${stale.name}” više nije dostupna: obrisana je ili si uklonjen iz nje.`,
        );
      }
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    loadGroups();
  }, []);

  // Dolazak sa stranice /join: otvori grupu kojoj se korisnik upravo pridružio
  const location = useLocation();
  const navigate = useNavigate();
  const openGroupId = location.state?.openGroupId;
  useEffect(() => {
    if (!openGroupId || loading) return;
    const g = groups.find((x) => x.id === openGroupId);
    if (g) setSelected(g);
    navigate(location.pathname, { replace: true, state: null });
  }, [openGroupId, loading, groups]);

  return (
    <div>
      <div className="flex items-center justify-between mb-5">
        <h1 className="text-xl font-bold text-gray-900">Grupe</h1>
        <button
          onClick={() => setShowCreate(true)}
          className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-4 py-2 rounded-lg transition-colors whitespace-nowrap"
        >
          + Nova grupa
        </button>
      </div>

      <InvitationsInbox onAccepted={loadGroups} />

      {loading && <p className="text-sm text-gray-400">Učitavanje…</p>}
      {notice && (
        <div className="flex items-start justify-between gap-3 mb-4 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-sm px-3 py-2">
          <span>{notice}</span>
          <button
            onClick={() => setNotice("")}
            className="text-amber-700 hover:text-amber-900 leading-none"
            aria-label="Zatvori obavijest"
          >
            ✕
          </button>
        </div>
      )}
      {error && (
        <p className="rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3">
          {error}
        </p>
      )}
      {!loading && !error && groups.length === 0 && (
        <p className="text-sm text-gray-400">
          Nisi član nijedne grupe. Stvori novu i pozovi prijatelje!
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {groups.map((g) => (
          <GroupCard key={g.id} group={g} onClick={() => setSelected(g)} />
        ))}
      </div>

      {selected && (
        <GroupDetail
          group={selected}
          onClose={() => setSelected(null)}
          onStale={handleStale}
          onLeave={(id) => setGroups((prev) => prev.filter((g) => g.id !== id))}
        />
      )}

      {showCreate && (
        <CreateGroupModal
          onClose={() => setShowCreate(false)}
          onCreate={(g) => setGroups((prev) => [g, ...prev])}
        />
      )}
    </div>
  );
}
