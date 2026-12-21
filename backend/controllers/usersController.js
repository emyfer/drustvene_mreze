const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const pool = require("../db/pool");

const SALT_ROUNDS = 12;

function signToken(userId, email) {
  return jwt.sign({ sub: userId, email }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || "7d",
  });
}

// POST /api/users/register
async function register(req, res, next) {
  try {
    const { email, password, display_name, username, bio, timezone } = req.body;

    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);

    const { rows } = await pool.query(
      `INSERT INTO users (email, password_hash, display_name, username, bio, timezone)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, email, display_name, username, bio, timezone, created_at`,
      [
        email,
        passwordHash,
        display_name,
        username,
        bio || null,
        timezone || "Europe/Zagreb",
      ],
    );

    const user = rows[0];
    const token = signToken(user.id, user.email);

    res.status(201).json({ token, user });
  } catch (err) {
    next(err);
  }
}

// POST /api/users/login
async function login(req, res, next) {
  try {
    const { email, password } = req.body;

    const { rows } = await pool.query("SELECT * FROM users WHERE email = $1", [
      email,
    ]);

    const user = rows[0];
    if (!user || !user.password_hash) {
      return res.status(401).json({ error: "Neispravni podaci za prijavu." });
    }

    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) {
      return res.status(401).json({ error: "Neispravni podaci za prijavu." });
    }
    // Poruka o blokadi tek nakon točne lozinke, da se ne otkriva stanje tuđeg računa
    if (user.disabled_at) {
      return res
        .status(403)
        .json({ error: "Račun je blokiran.", code: "account_disabled" });
    }

    const token = signToken(user.id, user.email);
    const { password_hash, google_id, disabled_at, ...safeUser } = user;
    safeUser.has_password = true;

    res.json({ token, user: safeUser });
  } catch (err) {
    next(err);
  }
}

// GET /api/users/me
async function getMe(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT id, email, display_name, username, bio, timezone, created_at, updated_at,
              (password_hash IS NOT NULL) AS has_password, is_app_admin
       FROM users WHERE id = $1`,
      [req.user.id],
    );

    if (!rows[0])
      return res.status(404).json({ error: "Korisnik nije pronađen." });
    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
}

// PATCH /api/users/me
async function updateMe(req, res, next) {
  try {
    const { display_name, username, bio, timezone } = req.body;

    const { rows } = await pool.query(
      `UPDATE users
       SET display_name = COALESCE($1, display_name),
           username     = COALESCE($2, username),
           bio          = COALESCE($3, bio),
           timezone     = COALESCE($4, timezone)
       WHERE id = $5
       RETURNING id, email, display_name, username, bio, timezone, created_at, updated_at`,
      [
        display_name ?? null,
        username ?? null,
        bio ?? null,
        timezone ?? null,
        req.user.id,
      ],
    );

    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
}

// PATCH /api/users/me/password
async function changePassword(req, res, next) {
  try {
    const { current_password, new_password } = req.body;

    const { rows } = await pool.query(
      "SELECT password_hash FROM users WHERE id = $1",
      [req.user.id],
    );
    const user = rows[0];

    if (!user || !user.password_hash) {
      return res
        .status(400)
        .json({ error: "Ovaj račun nema lozinku (OAuth)." });
    }

    const match = await bcrypt.compare(current_password, user.password_hash);
    if (!match) {
      return res.status(401).json({ error: "Trenutna lozinka nije ispravna." });
    }

    const newHash = await bcrypt.hash(new_password, SALT_ROUNDS);
    await pool.query("UPDATE users SET password_hash = $1 WHERE id = $2", [
      newHash,
      req.user.id,
    ]);

    res.json({ message: "Lozinka uspješno promijenjena." });
  } catch (err) {
    next(err);
  }
}

// GET /api/users/search?username=
async function searchByUsername(req, res, next) {
  try {
    const { username } = req.query;
    if (!username)
      return res.status(400).json({ error: "Parametar username je obavezan." });

    const { rows } = await pool.query(
      `SELECT id, display_name, username, bio
       FROM users
       WHERE username = $1`,
      [username.replace(/^@/, "")], // prihvati i "@korisnik" i "korisnik"
    );

    if (!rows[0])
      return res.status(404).json({ error: "Korisnik nije pronađen." });
    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
}

// GET /api/users/:id
async function getUserById(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT id, display_name, username, bio, timezone, created_at
       FROM users WHERE id = $1`,
      [req.params.id],
    );

    if (!rows[0])
      return res.status(404).json({ error: "Korisnik nije pronađen." });
    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
}

module.exports = {
  register,
  login,
  getMe,
  updateMe,
  changePassword,
  searchByUsername,
  getUserById,
};
