import { NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import ThemeToggle from "./ThemeToggle";

const linkClass = ({ isActive }) =>
  `text-sm font-medium transition-colors ${
    isActive ? "text-blue-600" : "text-gray-600 hover:text-gray-900"
  }`;

export default function Navbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  function handleLogout() {
    logout();
    navigate("/login");
  }

  return (
    <nav className="sticky top-0 z-50 bg-white border-b border-gray-200">
      <div className="max-w-5xl mx-auto px-3 sm:px-4 h-14 flex items-center gap-3 sm:gap-6">
        {/* Logo */}
        <NavLink to="/events" className="sm:mr-2 shrink-0" aria-label="Druško">
          <img
            src="/logo-light.svg"
            alt="Druško"
            className="h-7 sm:h-8 w-auto dark:hidden"
          />
          <img
            src="/logo-dark.svg"
            alt="Druško"
            className="h-7 sm:h-8 w-auto hidden dark:block"
          />
        </NavLink>

        {/* Navigacijske veze (ne smiju se stisnuti) */}
        <div className="flex items-center gap-3 sm:gap-5 shrink-0">
          <NavLink to="/events" className={linkClass}>
            Događaji
          </NavLink>
          <NavLink to="/groups" className={linkClass}>
            Grupe
          </NavLink>
        </div>

        {/* Desna strana: zauzima ostatak, ime se skraćuje */}
        <div className="flex items-center justify-end gap-2 sm:gap-4 flex-1 min-w-0">
          <NavLink
            to="/me"
            title={user?.display_name}
            aria-label="Moj profil"
            className={(args) => `${linkClass(args)} min-w-0 flex items-center`}
          >
            {/* Na mobitelu ikona, na većim zaslonima ime */}
            <svg
              className="w-6 h-6 sm:hidden"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <circle cx="12" cy="8" r="4" />
              <path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" strokeLinecap="round" />
            </svg>
            <span className="hidden sm:block truncate">
              {user?.display_name}
            </span>
          </NavLink>
          <ThemeToggle />
          {/* Na mobitelu je odjava na stranici Moj profil */}
          <button
            onClick={handleLogout}
            className="hidden sm:block text-sm text-gray-500 hover:text-red-600 transition-colors shrink-0"
          >
            Odjava
          </button>
        </div>
      </div>
    </nav>
  );
}
