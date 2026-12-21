import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "../api";
import NotFoundState from "../components/NotFoundState";

// Stranica za pozivni link /join/:token. Neprijavljenog korisnika ProtectedRoute
// šalje na prijavu i nakon nje vraća ovamo.
export default function JoinGroup() {
  const { token } = useParams();
  const navigate = useNavigate();
  const [group, setGroup] = useState(null);
  const [loading, setLoading] = useState(true);
  const [invalid, setInvalid] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .get(`/api/groups/join/${encodeURIComponent(token)}`)
      .then(setGroup)
      .catch((err) => {
        if (err.status === 404 || err.status === 400) setInvalid(err.message);
        else setError(err.message);
      })
      .finally(() => setLoading(false));
  }, [token]);

  function openGroup(groupId) {
    navigate("/groups", { replace: true, state: { openGroupId: groupId } });
  }

  async function join() {
    setBusy(true);
    setError("");
    try {
      const res = await api.post(
        `/api/groups/join/${encodeURIComponent(token)}`,
      );
      openGroup(res.group_id);
    } catch (err) {
      if (err.status === 404) setInvalid(err.message);
      else setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <p className="text-sm text-gray-400">Učitavanje…</p>;

  if (invalid) {
    return (
      <NotFoundState
        title="Link ne vrijedi"
        message={invalid}
        actionLabel="Moje grupe"
        onAction={() => navigate("/groups", { replace: true })}
      />
    );
  }

  return (
    <div className="max-w-md mx-auto bg-white border border-gray-200 rounded-2xl p-6">
      {group ? (
        <>
          <p className="text-xs font-semibold text-gray-500 uppercase mb-1">
            Poziv u grupu
          </p>
          <h1 className="text-xl font-bold text-gray-900">{group.name}</h1>
          {group.description && (
            <p className="text-sm text-gray-600 mt-2 whitespace-pre-line">
              {group.description}
            </p>
          )}
          <p className="text-xs text-gray-400 mt-2">
            {group.member_count} {group.member_count === 1 ? "član" : "članova"}
          </p>

          {error && <p className="mt-4 text-sm text-red-600">{error}</p>}

          <div className="mt-5 flex gap-2">
            {group.already_member ? (
              <button
                onClick={() => openGroup(group.id)}
                className="flex-1 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium py-2 rounded-lg transition-colors"
              >
                Već si član, otvori grupu
              </button>
            ) : (
              <>
                <button
                  onClick={() => navigate("/groups", { replace: true })}
                  disabled={busy}
                  className="flex-1 border border-gray-300 text-gray-700 hover:bg-gray-50 text-sm font-medium py-2 rounded-lg transition-colors disabled:opacity-50"
                >
                  Odustani
                </button>
                <button
                  onClick={join}
                  disabled={busy}
                  className="flex-1 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium py-2 rounded-lg transition-colors disabled:opacity-50"
                >
                  {busy ? "Trenutak…" : "Pridruži se"}
                </button>
              </>
            )}
          </div>
        </>
      ) : (
        <p className="text-sm text-red-600">{error}</p>
      )}
    </div>
  );
}
