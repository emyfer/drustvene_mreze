import { useCallback, useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../context/AuthContext";
import { useConfirm } from "../components/ConfirmDialog";

// Administratorsko sučelje aplikacije. Učitava se lazy (vidi AppRouter), pa ga obični
// korisnici ne preuzimaju. Prava provjerava backend (/api/admin vraća 404 ostalima).

const TABS = [
  ["metrics", "Metrike"],
  ["users", "Korisnici"],
  ["groups", "Grupe"],
  ["events", "Druženja"],
  ["audit", "Zapis radnji"],
];

const PAGE = 50;

const p2 = (n) => String(n).padStart(2, "0");
function fmtDate(iso, withTime = false) {
  if (!iso) return "–";
  const d = new Date(iso);
  const date = `${p2(d.getDate())}.${p2(d.getMonth() + 1)}.${d.getFullYear()}.`;
  return withTime ? `${date} ${p2(d.getHours())}:${p2(d.getMinutes())}` : date;
}
// "2026-12-21" -> "21.12.2026."
// "YYYY-MM-DD" n dana ranije (računa se u UTC-u da ljetno vrijeme ne pomakne dan)
function daysAgo(day, n) {
  if (!day) return null;
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}
// 4 od 10 -> "40 %"
function share(part, whole) {
  return whole ? `${Math.round((part / whole) * 100)} %` : "0 %";
}
function fmtDay(day) {
  if (!day) return "–";
  const [y, m, d] = day.split("-");
  return `${d}.${m}.${y}.`;
}
function pct(x) {
  return x == null ? "–" : `${(x * 100).toFixed(1).replace(".", ",")} %`;
}

const STATUS_LABEL = {
  proposed: "Predloženo",
  confirmed: "Potvrđeno",
  cancelled: "Otkazano",
  finished: "Završeno",
};

const ACTION_LABEL = {
  user_block: "Blokiran korisnik",
  user_unblock: "Odblokiran korisnik",
  group_delete: "Obrisana grupa",
  group_restore: "Vraćena grupa",
  event_delete: "Obrisano druženje",
  event_restore: "Vraćeno druženje",
  admin_grant: "Dodan administrator",
  admin_revoke: "Uklonjen administrator",
};

export default function Admin() {
  const { user } = useAuth();
  const [tab, setTab] = useState("metrics");

  // Link se ne prikazuje običnim korisnicima, a backend ionako odbija zahtjeve
  if (!user?.is_app_admin) return <Navigate to="/events" replace />;

  return (
    <div>
      <h1 className="text-xl font-bold text-gray-900 mb-4">Administracija</h1>
      <div className="flex gap-1 overflow-x-auto border-b border-gray-200 mb-5">
        {TABS.map(([key, label]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`px-3 py-2 text-sm font-medium whitespace-nowrap border-b-2 -mb-px transition-colors ${
              tab === key
                ? "border-blue-600 text-blue-600"
                : "border-transparent text-gray-500 hover:text-gray-800"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "metrics" && <MetricsTab />}
      {tab === "users" && <UsersTab />}
      {tab === "groups" && <GroupsTab />}
      {tab === "events" && <EventsTab />}
      {tab === "audit" && <AuditTab />}
    </div>
  );
}

// ── Zajednički dijelovi ──────────────────────────────────────────────────────

function ErrorBox({ error, onRetry }) {
  if (!error) return null;
  return (
    <div className="mb-4 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 flex items-center justify-between gap-3">
      <span>{error}</span>
      {onRetry && (
        <button onClick={onRetry} className="text-red-700 underline shrink-0">
          Pokušaj ponovno
        </button>
      )}
    </div>
  );
}

function Card({ title, children }) {
  return (
    <div className="bg-white border border-gray-200 rounded-2xl p-5 mb-5">
      {title && (
        <p className="text-sm font-semibold text-gray-800 mb-3">{title}</p>
      )}
      {children}
    </div>
  );
}

function Stat({ label, value, hint }) {
  return (
    <div className="bg-white border border-gray-200 rounded-xl p-4">
      <p className="text-xs text-gray-500">{label}</p>
      <p className="text-2xl font-semibold text-gray-900 mt-1">
        {value ?? "–"}
      </p>
      {hint && <p className="text-xs text-gray-400 mt-1">{hint}</p>}
    </div>
  );
}

// Popis s pretragom, filtrom statusa i stranicama. render(items, reload) crta tablicu.
function useList(path, { q, status, offset }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    const params = new URLSearchParams({
      limit: String(PAGE),
      offset: String(offset),
    });
    if (q.trim()) params.set("q", q.trim());
    if (status) params.set("status", status);
    try {
      setData(await api.get(`${path}?${params}`));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [path, q, status, offset]);

  useEffect(() => {
    const t = setTimeout(load, 250); // pričekaj da korisnik završi s tipkanjem
    return () => clearTimeout(t);
  }, [load]);

  return { data, error, loading, reload: load, setError };
}

function ListShell({ path, statuses, placeholder, children }) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState(statuses ? statuses[0][0] : "");
  const [offset, setOffset] = useState(0);
  const list = useList(path, { q, status, offset });
  const total = list.data?.total ?? 0;

  return (
    <div>
      <div className="flex flex-wrap gap-2 mb-4">
        {placeholder && (
          <input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setOffset(0);
            }}
            placeholder={placeholder}
            className="flex-1 min-w-48 text-sm border border-gray-300 rounded-lg px-3 py-2 bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        )}
        {statuses && (
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setOffset(0);
            }}
            className="text-sm border border-gray-300 rounded-lg px-3 py-2 bg-white text-gray-900"
          >
            {statuses.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        )}
      </div>

      <ErrorBox error={list.error} onRetry={list.reload} />

      {!list.data && list.loading && (
        <p className="text-sm text-gray-400">Učitavanje…</p>
      )}
      {list.data && list.data.items.length === 0 && (
        <p className="text-sm text-gray-400">Nema rezultata.</p>
      )}
      {list.data && list.data.items.length > 0 && (
        <div className="bg-white border border-gray-200 rounded-2xl overflow-x-auto">
          {children(list.data.items, list.reload, list.setError)}
        </div>
      )}

      {total > PAGE && (
        <div className="flex items-center justify-between mt-3 text-sm text-gray-500">
          <span>
            {offset + 1}–{Math.min(offset + PAGE, total)} od {total}
          </span>
          <span className="flex gap-3">
            <button
              disabled={offset === 0}
              onClick={() => setOffset((o) => Math.max(0, o - PAGE))}
              className="text-blue-600 disabled:text-gray-300"
            >
              Prethodna
            </button>
            <button
              disabled={offset + PAGE >= total}
              onClick={() => setOffset((o) => o + PAGE)}
              className="text-blue-600 disabled:text-gray-300"
            >
              Sljedeća
            </button>
          </span>
        </div>
      )}
    </div>
  );
}

const TH =
  "text-left text-xs font-semibold text-gray-500 uppercase px-4 py-2 whitespace-nowrap";
const TD = "px-4 py-2 text-sm text-gray-800 align-top";

// Gumb koji pita za potvrdu, pozove API i osvježi popis
function useAction() {
  const confirmDialog = useConfirm();
  const [busy, setBusy] = useState(null);
  return {
    busy,
    async run(id, confirm, request, reload, setError) {
      if (confirm && !(await confirmDialog(confirm))) return;
      setBusy(id);
      setError("");
      try {
        await request();
        await reload();
      } catch (err) {
        setError(err.message);
      } finally {
        setBusy(null);
      }
    },
  };
}

// ── Metrike ──────────────────────────────────────────────────────────────────

function MetricsTab() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      setData(await api.get(`/api/admin/overview?days=${days}`));
    } catch (err) {
      setError(err.message);
    }
  }, [days]);

  useEffect(() => {
    load();
  }, [load]);

  if (error) return <ErrorBox error={error} onRetry={load} />;
  if (!data) return <p className="text-sm text-gray-400">Učitavanje…</p>;

  const t = data.totals;
  const c = data.cancelled_confirmed;
  const dau = [...data.daily_active_users].reverse(); // od najstarijeg
  const today = data.daily_active_users[0]?.active_users ?? 0;
  const todayDay = data.daily_active_users[0]?.day; // "YYYY-MM-DD", zagrebački dan
  const avg = dau.length
    ? dau.reduce((s, d) => s + d.active_users, 0) / dau.length
    : 0;

  return (
    <div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
        <Stat
          label="Korisnici"
          value={t.users}
          hint={`${t.new_users_7d} novih u 7 dana${t.blocked_users ? `, ${t.blocked_users} blokiranih` : ""}`}
        />
        <Stat
          label="Aktivni danas"
          value={today}
          hint={`prosjek po danu ${avg.toFixed(1).replace(".", ",")}`}
        />
        <Stat
          label="Aktivni u zadnjih 7 dana"
          value={t.active_users_7d}
          hint={`${share(t.active_users_7d, t.users)} korisnika bilo je ovdje barem jednom od ${fmtDay(daysAgo(todayDay, 6))}`}
        />
        <Stat
          label="Aktivni u zadnjih 30 dana"
          value={t.active_users_30d}
          hint={`${share(t.active_users_30d, t.users)} korisnika bilo je ovdje barem jednom od ${fmtDay(daysAgo(todayDay, 29))}`}
        />
        <Stat label="Grupe" value={t.groups} />
        <Stat label="Druženja" value={t.events} />
        <Stat label="Potvrđena" value={data.events_by_status.confirmed ?? 0} />
        <Stat label="Otkazana" value={data.events_by_status.cancelled ?? 0} />
      </div>

      <Card title="Dnevno aktivni korisnici">
        <div className="flex items-center gap-2 mb-3">
          {[7, 14, 30, 90].map((n) => (
            <button
              key={n}
              onClick={() => setDays(n)}
              className={`text-xs px-2 py-1 rounded-md ${
                days === n
                  ? "bg-blue-600 text-white"
                  : "bg-gray-100 text-gray-600 hover:bg-gray-200"
              }`}
            >
              {n} dana
            </button>
          ))}
        </div>
        <DauChart days={dau} />
        <p className="text-xs text-gray-400 mt-2">
          Korisnik je aktivan ako je taj dan poslao barem jedan prijavljeni
          zahtjev (i automatsko osvježavanje se broji). Dani po zagrebačkom
          vremenu.
        </p>
      </Card>

      <Card title="Potvrđena druženja koja su poslije otkazana">
        <div className="grid grid-cols-2 gap-3 mb-4">
          <Stat
            label="Udio svih korisnika"
            value={pct(c.share_of_all_users)}
            hint={`${c.users_with_cancelled_event} od ${c.total_users}`}
          />
          <Stat
            label="Udio korisnika s potvrđenim druženjem"
            value={pct(c.share_of_users_with_confirmed_event)}
            hint={`${c.users_with_cancelled_event} od ${c.users_with_confirmed_event}`}
          />
        </div>
        <p className="text-sm text-gray-600 mb-2">
          Otkazanih potvrđenih druženja: <b>{c.cancelled_events}</b>
        </p>
        {data.cancelled_confirmed_users.length > 0 ? (
          <table className="w-full">
            <thead>
              <tr className="border-b border-gray-200">
                <th className={TH}>Korisnik</th>
                <th className={`${TH} text-right`}>Otkazanih</th>
              </tr>
            </thead>
            <tbody>
              {data.cancelled_confirmed_users.map((u) => (
                <tr
                  key={u.user_id}
                  className="border-b border-gray-100 last:border-0"
                >
                  <td className={TD}>
                    {u.display_name}{" "}
                    <span className="text-gray-400">@{u.username}</span>
                  </td>
                  <td className={`${TD} text-right`}>{u.cancelled_events}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="text-sm text-gray-400">
            Nijednom korisniku još nije otkazano potvrđeno druženje.
          </p>
        )}
        <p className="text-xs text-gray-400 mt-2">
          Bilježi se od 21.12.2026. Ranija otkazivanja i obrisana druženja se ne
          broje.
        </p>
      </Card>
    </div>
  );
}

// Stupčasti graf bez biblioteke
function DauChart({ days }) {
  const max = Math.max(1, ...days.map((d) => d.active_users));
  return (
    <div>
      <div className="flex items-end gap-px h-40 border-b border-gray-200">
        {days.map((d) => (
          <div
            key={d.day}
            className="flex-1 h-full flex flex-col justify-end group relative"
            title={`${fmtDay(d.day)}: ${d.active_users}`}
          >
            <div
              className="bg-blue-500 group-hover:bg-blue-700 rounded-t-sm min-h-px"
              style={{ height: `${(d.active_users / max) * 100}%` }}
            />
          </div>
        ))}
      </div>
      <div className="flex justify-between text-xs text-gray-400 mt-1">
        <span>{fmtDay(days[0]?.day)}</span>
        <span>najviše {max}</span>
        <span>{fmtDay(days[days.length - 1]?.day)}</span>
      </div>
    </div>
  );
}

// ── Korisnici ────────────────────────────────────────────────────────────────

function UsersTab() {
  const { user: me } = useAuth();
  const action = useAction();

  return (
    <ListShell
      path="/api/admin/users"
      placeholder="Pretraži po imenu, @usernameu ili e-mailu"
      statuses={[
        ["all", "Svi"],
        ["active", "Aktivni"],
        ["blocked", "Blokirani"],
      ]}
    >
      {(items, reload, setError) => (
        <table className="w-full">
          <thead>
            <tr className="border-b border-gray-200">
              <th className={TH}>Korisnik</th>
              <th className={TH}>Registriran</th>
              <th className={TH}>Zadnja aktivnost</th>
              <th className={`${TH} text-right`}>Grupe</th>
              <th className={TH} />
            </tr>
          </thead>
          <tbody>
            {items.map((u) => (
              <tr key={u.id} className="border-b border-gray-100 last:border-0">
                <td className={TD}>
                  <p className="font-medium">
                    {u.display_name}
                    {u.is_app_admin && (
                      <span className="ml-2 text-xs text-blue-600">
                        Administrator
                      </span>
                    )}
                    {u.disabled_at && (
                      <span className="ml-2 text-xs text-red-600">
                        Blokiran {fmtDate(u.disabled_at)}
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-gray-400">
                    @{u.username} · {u.email}
                  </p>
                </td>
                <td className={`${TD} whitespace-nowrap`}>
                  {fmtDate(u.created_at)}
                </td>
                <td className={`${TD} whitespace-nowrap`}>
                  {fmtDay(u.last_active)}
                </td>
                <td className={`${TD} text-right`}>{u.group_count}</td>
                <td className={`${TD} text-right whitespace-nowrap`}>
                  {!u.is_app_admin && u.id !== me.id && (
                    <button
                      disabled={action.busy === u.id}
                      onClick={() =>
                        action.run(
                          u.id,
                          u.disabled_at
                            ? null
                            : {
                                title: "Blokirati korisnika?",
                                message: `${u.display_name} se više neće moći prijaviti, a trenutna prijava odmah prestaje vrijediti. Podaci ostaju i blokada se može ukloniti.`,
                                confirmText: "Blokiraj",
                                danger: true,
                              },
                          () =>
                            u.disabled_at
                              ? api.delete(`/api/admin/users/${u.id}/block`)
                              : api.post(`/api/admin/users/${u.id}/block`),
                          reload,
                          setError,
                        )
                      }
                      className={`text-xs disabled:opacity-50 ${
                        u.disabled_at
                          ? "text-blue-600 hover:text-blue-800"
                          : "text-red-500 hover:text-red-700"
                      }`}
                    >
                      {u.disabled_at ? "Odblokiraj" : "Blokiraj"}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </ListShell>
  );
}

// ── Grupe i druženja ─────────────────────────────────────────────────────────

const DELETED_FILTER = [
  ["active", "Aktivne"],
  ["deleted", "Obrisane"],
  ["all", "Sve"],
];

function DeleteRestoreButton({ item, kind, name, action, reload, setError }) {
  const base = `/api/admin/${kind}/${item.id}`;
  const deleted = !!item.deleted_at;
  return (
    <button
      disabled={action.busy === item.id}
      onClick={() =>
        action.run(
          item.id,
          deleted
            ? null
            : {
                title:
                  kind === "groups" ? "Obrisati grupu?" : "Obrisati druženje?",
                message: `„${name}” više neće biti vidljivo korisnicima. Brisanje se može poništiti na ovoj stranici.`,
                confirmText: "Obriši",
                danger: true,
              },
          () => (deleted ? api.post(`${base}/restore`) : api.delete(base)),
          reload,
          setError,
        )
      }
      className={`text-xs disabled:opacity-50 ${
        deleted
          ? "text-blue-600 hover:text-blue-800"
          : "text-red-500 hover:text-red-700"
      }`}
    >
      {deleted ? "Vrati" : "Obriši"}
    </button>
  );
}

function GroupsTab() {
  const action = useAction();
  return (
    <ListShell
      path="/api/admin/groups"
      placeholder="Pretraži po nazivu"
      statuses={DELETED_FILTER}
    >
      {(items, reload, setError) => (
        <table className="w-full">
          <thead>
            <tr className="border-b border-gray-200">
              <th className={TH}>Grupa</th>
              <th className={TH}>Stvorena</th>
              <th className={`${TH} text-right`}>Članovi</th>
              <th className={`${TH} text-right`}>Druženja</th>
              <th className={TH} />
            </tr>
          </thead>
          <tbody>
            {items.map((g) => (
              <tr key={g.id} className="border-b border-gray-100 last:border-0">
                <td className={TD}>
                  <p className="font-medium">
                    {g.name}
                    {g.deleted_at && (
                      <span className="ml-2 text-xs text-red-600">
                        Obrisana {fmtDate(g.deleted_at)}
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-gray-400">
                    Vlasnik: {g.owner_name ?? "–"}
                  </p>
                </td>
                <td className={`${TD} whitespace-nowrap`}>
                  {fmtDate(g.created_at)}
                </td>
                <td className={`${TD} text-right`}>{g.member_count}</td>
                <td className={`${TD} text-right`}>{g.event_count}</td>
                <td className={`${TD} text-right`}>
                  <DeleteRestoreButton
                    item={g}
                    kind="groups"
                    name={g.name}
                    action={action}
                    reload={reload}
                    setError={setError}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </ListShell>
  );
}

function EventsTab() {
  const action = useAction();
  return (
    <ListShell
      path="/api/admin/events"
      placeholder="Pretraži po nazivu druženja ili grupe"
      statuses={DELETED_FILTER}
    >
      {(items, reload, setError) => (
        <table className="w-full">
          <thead>
            <tr className="border-b border-gray-200">
              <th className={TH}>Druženje</th>
              <th className={TH}>Početak</th>
              <th className={TH}>Status</th>
              <th className={`${TH} text-right`}>Dolazi</th>
              <th className={TH} />
            </tr>
          </thead>
          <tbody>
            {items.map((e) => (
              <tr key={e.id} className="border-b border-gray-100 last:border-0">
                <td className={TD}>
                  <p className="font-medium">
                    {e.title}
                    {e.is_auto && (
                      <span className="ml-2 text-xs text-gray-400">
                        automatsko
                      </span>
                    )}
                    {e.deleted_at && (
                      <span className="ml-2 text-xs text-red-600">
                        Obrisano {fmtDate(e.deleted_at)}
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-gray-400">
                    {e.group_name ?? "Bez grupe"}
                    {e.group_deleted && " (grupa obrisana)"}
                  </p>
                </td>
                <td className={`${TD} whitespace-nowrap`}>
                  {fmtDate(e.starts_at, true)}
                </td>
                <td className={`${TD} whitespace-nowrap`}>
                  {STATUS_LABEL[e.status] ?? e.status}
                </td>
                <td className={`${TD} text-right`}>{e.yes_count}</td>
                <td className={`${TD} text-right`}>
                  <DeleteRestoreButton
                    item={e}
                    kind="events"
                    name={e.title}
                    action={action}
                    reload={reload}
                    setError={setError}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </ListShell>
  );
}

// ── Zapis radnji ─────────────────────────────────────────────────────────────

function AuditTab() {
  return (
    <ListShell path="/api/admin/audit">
      {(items) => (
        <table className="w-full">
          <thead>
            <tr className="border-b border-gray-200">
              <th className={TH}>Vrijeme</th>
              <th className={TH}>Administrator</th>
              <th className={TH}>Radnja</th>
              <th className={TH}>Cilj</th>
            </tr>
          </thead>
          <tbody>
            {items.map((l) => (
              <tr key={l.id} className="border-b border-gray-100 last:border-0">
                <td className={`${TD} whitespace-nowrap`}>
                  {fmtDate(l.created_at, true)}
                </td>
                <td className={TD}>
                  {l.admin_name ?? (
                    <span className="text-gray-400">skripta</span>
                  )}
                </td>
                <td className={TD}>{ACTION_LABEL[l.action] ?? l.action}</td>
                <td className={TD}>
                  {l.details?.name ||
                    l.details?.display_name ||
                    l.details?.email ||
                    "–"}
                  {l.details?.email && l.details?.display_name && (
                    <span className="text-xs text-gray-400">
                      {" "}
                      · {l.details.email}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </ListShell>
  );
}
