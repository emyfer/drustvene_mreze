import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
} from "react";
import { api } from "../api";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true); // inicijalna provjera tokena

  // Pokušaj učitati korisnika iz tokena pri prvom mountu
  useEffect(() => {
    const token = localStorage.getItem("token");
    if (!token) {
      setLoading(false);
      return;
    }

    api
      .get("/api/users/me")
      .then(setUser)
      .catch(() => localStorage.removeItem("token"))
      .finally(() => setLoading(false));
  }, []);

  const login = useCallback(async (email, password) => {
    const { token, user } = await api.post("/api/users/login", {
      email,
      password,
    });
    localStorage.setItem("token", token);
    setUser(user);
    return user;
  }, []);

  const register = useCallback(async (fields) => {
    const { token, user } = await api.post("/api/users/register", fields);
    localStorage.setItem("token", token);
    setUser(user);
    return user;
  }, []);

  const loginWithToken = useCallback(async (token) => {
    localStorage.setItem("token", token);
    try {
      const me = await api.get("/api/users/me");
      setUser(me);
      return me;
    } catch (err) {
      localStorage.removeItem("token");
      throw err;
    }
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem("token");
    setUser(null);
  }, []);

  const updateUser = useCallback((patch) => {
    setUser((prev) => ({ ...prev, ...patch }));
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        login,
        loginWithToken,
        register,
        logout,
        updateUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth mora biti unutar <AuthProvider>");
  return ctx;
}
