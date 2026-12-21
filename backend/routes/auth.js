const express = require("express");
const passport = require("passport");
const { Strategy: GoogleStrategy } = require("passport-google-oauth20");
const c = require("../controllers/authController");

const router = express.Router();

const googleEnabled = !!(
  process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
);

if (googleEnabled) {
  passport.use(
    new GoogleStrategy(
      {
        clientID: process.env.GOOGLE_CLIENT_ID,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        callbackURL: `${process.env.BACKEND_URL || "http://localhost:5000"}/auth/google/callback`,
      },
      async (_at, _rt, profile, done) => {
        try {
          done(null, await c.findOrCreateGoogleUser(profile));
        } catch (err) {
          done(err);
        }
      },
    ),
  );
} else {
  console.warn(
    "GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET nisu postavljeni: Google prijava je isključena.",
  );
}

function requireGoogle(req, res, next) {
  if (!googleEnabled)
    return res
      .status(503)
      .json({ error: "Google prijava nije konfigurirana." });
  next();
}

// Bez sesija: JWT se izdaje u callbacku
router.get(
  "/google",
  requireGoogle,
  passport.authenticate("google", {
    scope: ["profile", "email"],
    session: false,
  }),
);

router.get(
  "/google/callback",
  requireGoogle,
  passport.authenticate("google", {
    session: false,
    failureRedirect: "/auth/google/failure",
  }),
  c.googleCallback,
);

router.get("/google/failure", c.googleFailure);

module.exports = router;
