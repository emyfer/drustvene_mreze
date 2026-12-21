import { lazy, Suspense } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider } from "../context/AuthContext";
import ProtectedRoute from "../components/ProtectedRoute";
import { ConfirmProvider } from "../components/ConfirmDialog";

import ConsentGate, { ConsentPage } from "../components/ConsentGate";

import Login from "../pages/Login";
import AuthCallback from "../pages/AuthCallback";
import Register from "../pages/Register";
import Events from "../pages/Events";
import Groups from "../pages/Groups";
import JoinGroup from "../pages/JoinGroup";
import Me from "../pages/Me";

// Administracija se učitava zasebno, samo kad je administrator otvori
const Admin = lazy(() => import("../pages/Admin"));

export default function AppRouter() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ConfirmProvider>
          <ConsentGate />
          <Routes>
            {/* Javne rute */}
            <Route path="/obavijest" element={<ConsentPage />} />
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route path="/auth/callback" element={<AuthCallback />} />

            {/* Zaštićene rute — Navbar + layout unutar ProtectedRoute */}
            <Route element={<ProtectedRoute />}>
              <Route path="/events" element={<Events />} />
              <Route path="/events/:eventId" element={<Events />} />
              <Route path="/groups" element={<Groups />} />
              <Route path="/join/:token" element={<JoinGroup />} />
              <Route path="/me" element={<Me />} />
              <Route
                path="/admin"
                element={
                  <Suspense
                    fallback={
                      <p className="text-sm text-gray-400">Učitavanje…</p>
                    }
                  >
                    <Admin />
                  </Suspense>
                }
              />
            </Route>

            {/* Fallback */}
            <Route path="*" element={<Navigate to="/events" replace />} />
          </Routes>
        </ConfirmProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
