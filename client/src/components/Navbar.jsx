import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import ThemeToggle from './ThemeToggle';

const linkClass = ({ isActive }) =>
  `text-sm font-medium transition-colors ${
    isActive ? 'text-blue-600' : 'text-gray-600 hover:text-gray-900'
  }`;

export default function Navbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  function handleLogout() {
    logout();
    navigate('/login');
  }

  return (
    <nav className="sticky top-0 z-50 bg-white border-b border-gray-200">
      <div className="max-w-5xl mx-auto px-4 h-14 flex items-center gap-3 sm:gap-6">
        {/* Logo */}
        <NavLink to="/events" className="sm:mr-2 shrink-0" aria-label="Druško">
          <img src="/logo-light.svg" alt="Druško" className="h-8 w-auto dark:hidden" />
          <img src="/logo-dark.svg" alt="Druško" className="h-8 w-auto hidden dark:block" />
        </NavLink>

        {/* Navigacijske veze */}
        <div className="flex items-center gap-4 sm:gap-5 flex-1 min-w-0">
          <NavLink to="/events" className={linkClass}>Događaji</NavLink>
          <NavLink to="/groups" className={linkClass}>Grupe</NavLink>
        </div>

        {/* Desna strana */}
        <div className="flex items-center gap-3 sm:gap-4 min-w-0">
          <NavLink to="/me" className={args => `${linkClass(args)} truncate max-w-[5.5rem] sm:max-w-none`}>
            {user?.display_name}
          </NavLink>
          <ThemeToggle />
          <button
            onClick={handleLogout}
            className="text-sm text-gray-500 hover:text-red-600 transition-colors shrink-0"
          >
            Odjava
          </button>
        </div>
      </div>
    </nav>
  );
}
