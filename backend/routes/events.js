const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const validate = require('../middleware/validate');
const c = require('../controllers/eventsController');

validate.uuidParams(router);

router.use(auth);

const PAGING = {
  limit:  { isInt: true, min: 1, max: 100 },
  offset: { isInt: true, min: 0, max: 1000000 },
};

// Kraj mora biti nakon početka (kad su oba poslana; inače provjerava baza)
const endAfterStart = (value, body) => {
  if (!body.starts_at || Number.isNaN(Date.parse(body.starts_at))) return null;
  return Date.parse(value) <= Date.parse(body.starts_at)
    ? 'Kraj druženja mora biti nakon početka.'
    : null;
};

// Polja zajednička za stvaranje i uređivanje (min_participants i price_cents zasebno)
const commonFields = {
  title:         { type: 'string', trim: true, minLength: 1, maxLength: 300 },
  description:   { type: 'string', maxLength: 5000 },
  starts_at:     { type: 'datetime' },
  ends_at:       { type: 'datetime', custom: endAfterStart },
  timezone:      { type: 'timezone' },
  location_name: { type: 'string', maxLength: 300 },
  address:       { type: 'string', maxLength: 500 },
  price_cents:   { isInt: true, min: 1, max: 2000000000 },
};

// Posebne rute moraju biti PRIJE /:id
router.get('/suggested', validate({ limit: PAGING.limit }, 'query'), c.suggestedEvents);
router.get('/past',      validate({ limit: PAGING.limit }, 'query'), c.pastEvents);

// CRUD
router.get('/',
  validate({
    ...PAGING,
    group_id: { type: 'uuid' },
    status:   { oneOf: ['proposed', 'confirmed', 'cancelled', 'finished'] },
  }, 'query'),
  c.listEvents
);
router.post('/',
  validate({
    ...commonFields,
    title:            { ...commonFields.title, required: true },
    starts_at:        { ...commonFields.starts_at, required: true },
    group_id:         { type: 'uuid' },
    // Na stvaranju 0 znači "bez minimuma" i druženje se odmah potvrđuje
    min_participants: { isInt: true, min: 0, max: 100000 },
  }),
  c.createEvent
);
router.get('/:id',    c.getEvent);
router.patch('/:id',
  validate({
    ...commonFields,
    min_participants: { isInt: true, min: 1, max: 100000 },
    status:           { oneOf: ['proposed', 'confirmed', 'cancelled', 'finished'] },
  }),
  c.updateEvent
);
router.delete('/:id', c.deleteEvent);

// Glasanje
router.put('/:id/vote',
  validate({ choice: { required: true, oneOf: ['yes', 'no', 'maybe'] } }),
  c.vote
);
router.delete('/:id/vote', c.deleteVote);
router.get('/:id/votes',   c.listVotes);

// Komentari
const COMMENT = { required: true, type: 'string', trim: true, minLength: 1, maxLength: 2000 };
router.get('/:id/comments', c.listComments);
router.post('/:id/comments',
  validate({ body: COMMENT }),
  c.addComment
);
router.patch('/:id/comments/:commentId',
  validate({ body: COMMENT }),
  c.updateComment
);
router.delete('/:id/comments/:commentId', c.deleteComment);

module.exports = router;
