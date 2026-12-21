const express = require("express");
const router = express.Router();
const auth = require("../middleware/auth");
const validate = require("../middleware/validate");
const {
  loginLimiter,
  registerLimiter,
  passwordLimiter,
} = require("../middleware/rateLimit");
const c = require("../controllers/usersController");

validate.uuidParams(router);

const TIMEZONE = { type: "timezone" };
const USERNAME = {
  minLength: 3,
  maxLength: 30,
  pattern: /^[a-zA-Z0-9_]+$/,
  patternMessage: "Korisničko ime smije sadržavati samo slova, brojeve i _.",
};

// Registracija
router.post(
  "/register",
  registerLimiter,
  validate({
    email: { required: true, type: "email", maxLength: 254 },
    // bcrypt ignorira sve iza 72 bajta, pa je veća lozinka varljiva
    password: { required: true, type: "string", minLength: 8, maxLength: 72 },
    display_name: {
      required: true,
      type: "string",
      trim: true,
      minLength: 1,
      maxLength: 100,
    },
    username: { required: true, ...USERNAME },
    bio: { type: "string", maxLength: 1000 },
    timezone: TIMEZONE,
  }),
  c.register,
);

// Login
router.post(
  "/login",
  loginLimiter,
  validate({
    email: { required: true, type: "email", maxLength: 254 },
    // Veći limit od registracije da se ne zaključaju postojeći računi
    password: { required: true, type: "string", maxLength: 1000 },
  }),
  c.login,
);

// Pretraga po usernameu — mora biti PRIJE /me i /:id
router.get(
  "/search",
  auth,
  validate({ username: { type: "string", maxLength: 30 } }, "query"),
  c.searchByUsername,
);

// Vlastiti profil
router.get("/me", auth, c.getMe);
router.patch(
  "/me",
  auth,
  validate({
    display_name: { type: "string", trim: true, minLength: 1, maxLength: 100 },
    username: { ...USERNAME },
    bio: { type: "string", maxLength: 1000 },
    timezone: TIMEZONE,
  }),
  c.updateMe,
);
router.patch(
  "/me/password",
  auth,
  passwordLimiter,
  validate({
    current_password: { required: true, type: "string", maxLength: 1000 },
    new_password: {
      required: true,
      type: "string",
      minLength: 8,
      maxLength: 72,
    },
  }),
  c.changePassword,
);

// Javni profil korisnika
router.get("/:id", auth, c.getUserById);

module.exports = router;
