import { useState } from "react";
import { getTheme, setTheme } from "../theme";

export default function ThemeToggle({ className = "" }) {
  const [theme, setThemeState] = useState(getTheme);

  function toggle() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    setThemeState(next);
  }

  const isDark = theme === "dark";
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={isDark ? "Prebaci na svijetlu temu" : "Prebaci na tamnu temu"}
      title={isDark ? "Svijetla tema" : "Tamna tema"}
      className={`text-lg leading-none p-1 shrink-0 ${className}`}
    >
      {isDark ? "☀️" : "🌙"}
    </button>
  );
}
