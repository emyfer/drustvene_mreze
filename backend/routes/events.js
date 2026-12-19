const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const validate = require('../middleware/validate');
const c = require('../controllers/eventsController');

router.use(auth);

// Posebne rute moraju biti PRIJE /:id
router.get('/suggested', c.suggestedEvents);
router.get('/past',      c.pastEvents);

// CRUD
router.get('/',    c.listEvents);
router.post('/',
  validate({
    title:     { required: true, minLength: 1, maxLength: 300 },
    starts_at: { required: true },
  }),
  c.createEvent
);
router.get('/:id',    c.getEvent);
router.patch('/:id',  c.updateEvent);
router.delete('/:id', c.deleteEvent);

// Glasanje
router.put('/:id/vote',
  validate({ choice: { required: true, oneOf: ['yes', 'no', 'maybe'] } }),
  c.vote
);
router.delete('/:id/vote', c.deleteVote);
router.get('/:id/votes',   c.listVotes);

// Komentari
router.get('/:id/comments', c.listComments);
router.post('/:id/comments',
  validate({ body: { required: true, minLength: 1 } }),
  c.addComment
);
router.patch('/:id/comments/:commentId',
  validate({ body: { required: true, minLength: 1 } }),
  c.updateComment
);
router.delete('/:id/comments/:commentId', c.deleteComment);

module.exports = router;
