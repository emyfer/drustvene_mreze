import { useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { api } from "../api";
import PushToggle from "../components/PushToggle";

export default function Me() {
  const { user, logout, updateUser } = useAuth();

  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({
    display_name: user?.display_name ?? "",
    username: user?.username ?? "",
    bio: user?.bio ?? "",
  });
  const [pwForm, setPwForm] = useState({
    current_password: "",
    new_password: "",
    confirm: "",
  });
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pwSection, setPwSection] = useState(false);

  function handleForm(e) {
    setForm((f) => ({ ...f, [e.target.name]: e.target.value }));
  }

  async function saveProfile(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setMsg("");
    try {
      const updated = await api.patch("/api/users/me", form);
      updateUser(updated);
      setMsg("Profil ažuriran.");
      setEditing(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function changePassword(e) {
    e.preventDefault();
    if (pwForm.new_password !== pwForm.confirm) {
      setError("Lozinke se ne poklapaju.");
      return;
    }
    setBusy(true);
    setError("");
    setMsg("");
    try {
      await api.patch("/api/users/me/password", {
        current_password: pwForm.current_password,
        new_password: pwForm.new_password,
      });
      setMsg("Lozinka promijenjena.");
      setPwForm({ current_password: "", new_password: "", confirm: "" });
      setPwSection(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-lg mx-auto">
      <h1 className="text-xl font-bold text-gray-900 mb-6">Moj profil</h1>

      {msg && (
        <p className="mb-4 rounded-lg bg-green-50 border border-green-200 text-green-700 text-sm px-4 py-3">
          {msg}
        </p>
      )}
      {error && (
        <p className="mb-4 rounded-lg bg-red-50   border border-red-200   text-red-700   text-sm px-4 py-3">
          {error}
        </p>
      )}

      {/* Profil kartica */}
      <div className="bg-white border border-gray-200 rounded-2xl p-6 mb-5">
        {!editing ? (
          <div>
            <div className="flex items-start justify-between mb-4">
              <div>
                <p className="text-lg font-semibold text-gray-900">
                  {user?.display_name}
                </p>
                <p className="text-sm text-gray-400">@{user?.username}</p>
                <p className="text-sm text-gray-500">{user?.email}</p>
              </div>
              <button
                onClick={() => {
                  setEditing(true);
                  setMsg("");
                  setError("");
                }}
                className="text-sm text-blue-600 hover:text-blue-800 font-medium"
              >
                Uredi
              </button>
            </div>
            {user?.bio && <p className="text-sm text-gray-600">{user.bio}</p>}
            {!user?.bio && (
              <p className="text-sm text-gray-400 italic">Nema biografije.</p>
            )}
            <p className="text-xs text-gray-400 mt-3">
              Vremenska zona: {user?.timezone}
            </p>
          </div>
        ) : (
          <form onSubmit={saveProfile} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Ime i prezime
              </label>
              <input
                name="display_name"
                value={form.display_name}
                onChange={handleForm}
                required
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Korisničko ime
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm select-none">
                  @
                </span>
                <input
                  name="username"
                  value={form.username}
                  onChange={handleForm}
                  required
                  minLength={3}
                  maxLength={30}
                  pattern="[a-zA-Z0-9_]+"
                  className="w-full border border-gray-300 rounded-lg pl-7 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <p className="mt-1 text-xs text-gray-400">
                Slova, brojevi i _ (3–30 znakova).
              </p>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Biografija
              </label>
              <textarea
                name="bio"
                value={form.bio}
                onChange={handleForm}
                rows={3}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
              />
            </div>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="flex-1 border border-gray-300 text-gray-700 rounded-lg py-2 text-sm hover:bg-gray-50"
              >
                Odustani
              </button>
              <button
                type="submit"
                disabled={busy}
                className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg py-2 text-sm font-medium"
              >
                {busy ? "Spremanje…" : "Spremi"}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Promjena lozinke (samo računi koji imaju lozinku, ne Google-only) */}
      {user?.has_password !== false && (
        <div className="bg-white border border-gray-200 rounded-2xl p-6 mb-5">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold text-gray-800">Lozinka</p>
            <button
              onClick={() => {
                setPwSection((s) => !s);
                setMsg("");
                setError("");
              }}
              className="text-sm text-blue-600 hover:text-blue-800 font-medium"
            >
              {pwSection ? "Zatvori" : "Promijeni"}
            </button>
          </div>

          {pwSection && (
            <form onSubmit={changePassword} className="mt-4 space-y-3">
              {["current_password", "new_password", "confirm"].map(
                (field, i) => (
                  <div key={field}>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      {["Trenutna lozinka", "Nova lozinka", "Ponovi novu"][i]}
                    </label>
                    <input
                      type="password"
                      value={pwForm[field]}
                      onChange={(e) =>
                        setPwForm((f) => ({ ...f, [field]: e.target.value }))
                      }
                      required
                      minLength={field !== "current_password" ? 8 : undefined}
                      className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                ),
              )}
              <button
                type="submit"
                disabled={busy}
                className="w-full bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg py-2 text-sm font-medium mt-1"
              >
                {busy ? "Mijenjanje…" : "Promijeni lozinku"}
              </button>
            </form>
          )}
        </div>
      )}

      <PushToggle />

      {user?.is_app_admin && (
        <Link
          to="/admin"
          className="block bg-white border border-gray-200 rounded-2xl p-4 mb-5 text-sm font-semibold text-gray-800 hover:bg-gray-50"
        >
          Administracija aplikacije →
        </Link>
      )}

      <Link
        to="/obavijest"
        className="block text-center text-sm text-blue-600 hover:underline"
      >
        Obavijest o eksperimentu i podacima
      </Link>

      {/* Odjava */}
      <button
        onClick={logout}
        className="w-full border border-red-200 text-red-600 hover:bg-red-50 rounded-2xl py-3 text-sm font-medium transition-colors"
      >
        Odjavi se
      </button>
    </div>
  );
}
