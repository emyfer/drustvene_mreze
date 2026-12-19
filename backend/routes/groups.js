const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const validate = require('../middleware/validate');
const c = require('../controllers/groupsController');

// Sve rute zahtijevaju autentifikaciju
router.use(auth);

// Grupe
router.get('/',          c.listMyGroups);
router.post('/',
  validate({ name: { required: true, minLength: 1, maxLength: 200 } }),
  c.createGroup
);
router.get('/:id',       c.getGroup);
router.patch('/:id',     c.updateGroup);
router.delete('/:id',    c.deleteGroup);

// Pozivnice — inbox (mora biti prije /:id ruta)
router.get('/invitations/inbox',          c.listInbox);
router.patch('/invitations/:invId',
  validate({ action: { required: true, oneOf: ['accepted', 'declined'] } }),
  c.respondToInvitation
);

// Članovi
router.get('/:id/members',              c.listMembers);
router.patch('/:id/members/:userId',
  validate({ role: { required: true, oneOf: ['admin', 'member'] } }),
  c.updateMemberRole
);
router.delete('/:id/members/:userId',   c.removeMember);

// Slanje i opoziv pozivnica
router.post('/:id/invitations',
  validate({ username: { required: true, minLength: 1 } }),
  c.sendInvitation
);
router.delete('/:id/invitations/:invId', c.revokeInvitation);

module.exports = router;
