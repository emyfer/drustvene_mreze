const jwt = require("jsonwebtoken");
const pool = require("../db/pool");
const { trackActivity } = require("../services/metrics");

/**
 * Provjerava JWT iz Authorization: Bearer <token> headera i stanje računa u bazi.
 * Uspješna provjera dodaje req.user = { id, email, is_app_admin } i poziva next().
 * Blokirani ili obrisani korisnik dobiva 401 i sa starim tokenom.
 */
async function auth(req, res, next) {
  const header = req.headers["authorization"];
  if (!header || !header.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Nedostaje autorizacijski token." });
  }

  let payload;
  try {
    payload = jwt.verify(header.slice(7), process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({ error: "Nevažeći ili istekli token." });
  }

  try {
    const { rows } = await pool.query(
      "SELECT is_app_admin, disabled_at FROM users WHERE id = $1",
      [payload.sub],
    );
    if (!rows[0]) {
      return res.status(401).json({ error: "Nevažeći ili istekli token." });
    }
    if (rows[0].disabled_at) {
      return res
        .status(401)
        .json({ error: "Račun je blokiran.", code: "account_disabled" });
    }
    req.user = {
      id: payload.sub,
      email: payload.email,
      is_app_admin: rows[0].is_app_admin,
    };
  } catch (err) {
    return next(err); // baza nedostupna -> 503 iz error handlera
  }

  trackActivity(payload.sub);
  next();
}

/**
 * Pušta dalje samo administratore aplikacije. Ide nakon auth.
 * Ostalima izlazi iz routera (next('router')), pa dobiju običan 404
 * i ne vide da admin sučelje postoji.
 */
function requireAppAdmin(req, res, next) {
  if (req.user?.is_app_admin === true) return next();
  next("router");
}

module.exports = auth;
module.exports.requireAppAdmin = requireAppAdmin;
