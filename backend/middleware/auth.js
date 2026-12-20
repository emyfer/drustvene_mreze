const jwt = require("jsonwebtoken");

/**
 * Provjerava JWT iz Authorization: Bearer <token> headera.
 * Uspješna provjera dodaje req.user = { id, email } i poziva next().
 */
function auth(req, res, next) {
  const header = req.headers["authorization"];
  if (!header || !header.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Nedostaje autorizacijski token." });
  }

  const token = header.slice(7);
  try {
    const payload = jwt.verify(
      token,
      process.env.JWT_SECRET || "privremeni-test-secret",
    );
    req.user = { id: payload.sub, email: payload.email };
    next();
  } catch (err) {
    return res.status(401).json({ error: "Nevažeći ili istekli token." });
  }
}

module.exports = auth;
