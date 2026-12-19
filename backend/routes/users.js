const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const validate = require('../middleware/validate');
const c = require('../controllers/usersController');

// Registracija
router.post('/register',
  validate({
    email:        { required: true, type: 'email' },
    password:     { required: true, minLength: 8 },
    display_name: { required: true, minLength: 1, maxLength: 100 },
    username:     {
      required: true, minLength: 3, maxLength: 30,
      pattern: /^[a-zA-Z0-9_]+$/,
      patternMessage: 'Username smije sadržavati samo slova, brojeve i _.',
    },
  }),
  c.register
);

// Login
router.post('/login',
  validate({
    email:    { required: true, type: 'email' },
    password: { required: true },
  }),
  c.login
);

// Pretraga po usernameu — mora biti PRIJE /me i /:id
router.get('/search', auth, c.searchByUsername);

// Vlastiti profil
router.get('/me', auth, c.getMe);
router.patch('/me', auth, c.updateMe);
router.patch('/me/password',
  auth,
  validate({
    current_password: { required: true },
    new_password:     { required: true, minLength: 8 },
  }),
  c.changePassword
);

// Javni profil korisnika
router.get('/:id', auth, c.getUserById);

module.exports = router;
