const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const validate = require('../middleware/validate');
const c = require('../controllers/notificationsController');

validate.uuidParams(router);

router.use(auth);

// Obavijesti
router.get('/',
  validate({
    limit:  { isInt: true, min: 1, max: 100 },
    offset: { isInt: true, min: 0, max: 1000000 },
  }, 'query'),
  c.listNotifications
);
router.get('/unread-count',       c.unreadCount);
router.patch('/read-all',         c.markAllRead);
router.patch('/:id/read',         c.markRead);
router.delete('/:id',             c.deleteNotification);

// Postavke
router.get('/preferences',           c.getPreferences);
router.put('/preferences/:type',
  validate({
    in_app: { type: 'boolean' },
    email:  { type: 'boolean' },
    push:   { type: 'boolean' },
  }),
  c.upsertPreference
);

// Web push
router.get('/push-public-key',       c.getPushPublicKey);
router.get('/push-subscriptions',    c.listPushSubscriptions);
router.post('/push-subscriptions',
  validate({
    endpoint: { required: true, type: 'string', maxLength: 2000 },
    p256dh:   { required: true, type: 'string', maxLength: 500 },
    auth:     { required: true, type: 'string', maxLength: 500 },
  }),
  c.addPushSubscription
);
router.delete('/push-subscriptions/:subId', c.deletePushSubscription);

module.exports = router;
