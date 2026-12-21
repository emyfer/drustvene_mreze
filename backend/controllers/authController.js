const jwt = require("jsonwebtoken");
const pool = require("../db/pool");

const CLIENT_URL = () => process.env.CLIENT_URL || "http://localhost:5173";

function signToken(userId, email) {
  return jwt.sign({ sub: userId, email }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || "7d",
  });
}

// Generira slobodan username (3-30 znakova, [a-zA-Z0-9_]) iz e-maila/imena.
async function uniqueUsername(email, displayName) {
  const source = (email ? email.split("@")[0] : displayName) || "user";
  let base = source.replace(/[^a-zA-Z0-9_]/g, "_").slice(0, 24);
  if (base.length < 3) base = (base + "user").slice(0, 24);

  let candidate = base;
  for (let i = 0; i < 20; i++) {
    const { rowCount } = await pool.query(
      "SELECT 1 FROM users WHERE username = $1",
      [candidate],
    );
    if (!rowCount) return candidate;
    candidate = `${base}${Math.floor(1000 + Math.random() * 9000)}`;
  }
  throw new Error("Nije moguće generirati korisničko ime.");
}

/**
 * Passport verify callback. Redoslijed:
 *  1. korisnik s istim google_id -> prijava
 *  2. korisnik s istim e-mailom (Google ga je verificirao) -> poveži račun
 *  3. inače stvori novog korisnika
 */
async function findOrCreateGoogleUser(profile) {
  const email = profile.emails?.[0]?.value;
  const verified = profile.emails?.[0]?.verified !== false;
  if (!email) throw new Error("Google račun nema e-mail adresu.");

  const cols = "id, email, display_name, username, disabled_at";

  let { rows } = await pool.query(
    `SELECT ${cols} FROM users WHERE google_id = $1`,
    [profile.id],
  );
  if (rows[0]) return rows[0];

  if (verified) {
    ({ rows } = await pool.query(
      `UPDATE users SET google_id = $1 WHERE email = $2 AND google_id IS NULL RETURNING ${cols}`,
      [profile.id, email],
    ));
    if (rows[0]) return rows[0];
  }

  const displayName = (profile.displayName || email.split("@")[0]).slice(
    0,
    100,
  );
  const username = await uniqueUsername(email, displayName);
  ({ rows } = await pool.query(
    `INSERT INTO users (email, google_id, display_name, username)
     VALUES ($1, $2, $3, $4) RETURNING ${cols}`,
    [email, profile.id, displayName, username],
  ));
  return rows[0];
}

// GET /api/auth/google/callback (nakon passport.authenticate)
function googleCallback(req, res) {
  if (req.user.disabled_at) {
    return res.redirect(`${CLIENT_URL()}/login?error=blocked`);
  }
  const token = signToken(req.user.id, req.user.email);
  // Token u fragmentu (#) ne ide na poslužitelj niti u logove.
  res.redirect(
    `${CLIENT_URL()}/auth/callback#token=${encodeURIComponent(token)}`,
  );
}

function googleFailure(req, res) {
  res.redirect(`${CLIENT_URL()}/login?error=google`);
}

module.exports = { findOrCreateGoogleUser, googleCallback, googleFailure };
