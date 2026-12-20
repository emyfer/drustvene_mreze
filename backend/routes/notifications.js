const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const validate = require('../middleware/validate');
const c = require('../controllers/notificationsController');

router.use(auth);

// Obavijesti
router.get('/',                   c.listNotifications);
router.get('/unread-count',       c.unreadCount);
router.patch('/read-all',         c.markAllRead);
router.patch('/:id/read',         c.markRead);
router.delete('/:id',             c.deleteNotification);

// Postavke
router.get('/preferences',           c.getPreferences);
router.put('/preferences/:type',
  validate({
    in_app: {},
    email:  {},
    push:   {},
  }),
  c.upsertPreference
);

// Web push
router.get('/push-public-key',       c.getPushPublicKey);
router.get('/push-subscriptions',    c.listPushSubscriptions);
router.post('/push-subscriptions',
  validate({
    endpoint: { required: true },
    p256dh:   { required: true },
    auth:     { required: true },
  }),
  c.addPushSubscription
);
router.delete('/push-subscriptions/:subId', c.deletePushSubscription);

module.exports = router;
