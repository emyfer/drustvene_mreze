// Tamna tema: klasa "dark" na <html>. Izbor se pamti u localStorage;
// dok korisnik ništa nije odabrao, prati postavku sustava.
// (Isti početni izbor radi i skripta u index.html, da stranica ne "trepne".)

const KEY = "theme";

export function getTheme() {
  const saved = localStorage.getItem(KEY);
  if (saved === "dark" || saved === "light") return saved;
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

export function applyTheme(theme) {
  document.documentElement.classList.toggle("dark", theme === "dark");
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", theme === "dark" ? "#0f172a" : "#ffffff");
}

export function setTheme(theme) {
  localStorage.setItem(KEY, theme);
  applyTheme(theme);
}
