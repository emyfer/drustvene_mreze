const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const validate = require('../middleware/validate');
const c = require('../controllers/tagsController');

router.use(auth);

// Tagovi
router.get('/',   c.listTags);
router.post('/',
  validate({ name: { required: true, minLength: 1, maxLength: 100 } }),
  c.createTag
);

// Tagovi na događajima — registrirat će se i u events routeru
router.get('/events/:eventId/tags',  c.listEventTags);
router.put('/events/:eventId/tags',
  validate({ tag_ids: { required: true } }),
  c.setEventTags
);

// Interesi korisnika
router.get('/interests/me',  c.listMyInterests);
router.put('/interests/me',
  validate({ tag_ids: { required: true } }),
  c.setMyInterests
);

module.exports = router;
