import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { consumeRedirect } from "../postLoginRedirect";

// Backend preusmjerava ovdje s tokenom u fragmentu: /auth/callback#token=...
export default function AuthCallback() {
  const { loginWithToken } = useAuth();
  const navigate = useNavigate();
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;

    const token = new URLSearchParams(window.location.hash.slice(1)).get(
      "token",
    );
    window.history.replaceState(null, "", window.location.pathname);

    if (!token) {
      navigate("/login?error=google", { replace: true });
      return;
    }

    loginWithToken(token)
      .then(() => navigate(consumeRedirect(), { replace: true }))
      .catch(() => navigate("/login?error=google", { replace: true }));
  }, [loginWithToken, navigate]);

  return <p className="p-8 text-center text-sm text-gray-500">Prijava…</p>;
}
