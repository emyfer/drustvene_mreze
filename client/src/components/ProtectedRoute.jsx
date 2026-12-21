import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { rememberRedirect } from "../postLoginRedirect";
import Navbar from "./Navbar";
import PushPrompt from "./PushPrompt";

export default function ProtectedRoute() {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-gray-400 text-sm">
        Učitavanje…
      </div>
    );
  }

  if (!user) {
    // Zapamti traženu stranicu (npr. link na događaj) da se nakon prijave vratimo na nju
    rememberRedirect(location.pathname + location.search);
    return <Navigate to="/login" replace />;
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <Navbar />
      <main className="max-w-5xl mx-auto px-4 py-6">
        <PushPrompt />
        <Outlet />
      </main>
    </div>
  );
}
