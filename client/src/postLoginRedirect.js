// Pamti stranicu na koju korisnik želi nakon prijave (npr. link na događaj).
// sessionStorage preživi i odlazak na Google prijavu i povratak.
const KEY = "postLoginRedirect";

// Prihvaća samo putanje unutar aplikacije (sprječava open redirect).
function isSafe(path) {
  return (
    typeof path === "string" &&
    path.startsWith("/") &&
    !path.startsWith("//") &&
    !path.includes("\\")
  );
}

export function rememberRedirect(path) {
  if (isSafe(path)) sessionStorage.setItem(KEY, path);
}

export function consumeRedirect(fallback = "/events") {
  const path = sessionStorage.getItem(KEY);
  sessionStorage.removeItem(KEY);
  return isSafe(path) ? path : fallback;
}
