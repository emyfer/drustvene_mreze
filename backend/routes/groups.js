const express = require("express");
const router = express.Router();
const auth = require("../middleware/auth");
const validate = require("../middleware/validate");
const c = require("../controllers/groupsController");

validate.uuidParams(router);

// Token pozivnog linka: base64url, provjera prije upita u bazu
router.param("token", (req, res, next, token) => {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) {
    return res.status(404).json({ error: "Link za pozivanje nije valjan." });
  }
  next();
});

// Sve rute zahtijevaju autentifikaciju
router.use(auth);

// Pridruživanje preko linka (mora biti prije /:id ruta)
router.get("/join/:token", c.previewJoin);
router.post("/join/:token", c.joinByLink);

// Grupe
router.get("/", c.listMyGroups);
router.post(
  "/",
  validate({
    name: {
      required: true,
      type: "string",
      trim: true,
      minLength: 1,
      maxLength: 200,
    },
    description: { type: "string", maxLength: 2000 },
  }),
  c.createGroup,
);
router.get("/:id", c.getGroup);
router.patch(
  "/:id",
  validate({
    name: { type: "string", trim: true, minLength: 1, maxLength: 200 },
    description: { type: "string", maxLength: 2000 },
  }),
  c.updateGroup,
);
router.delete("/:id", c.deleteGroup);

// Pozivnice — inbox (mora biti prije /:id ruta)
router.get("/invitations/inbox", c.listInbox);
router.patch(
  "/invitations/:invId",
  validate({ action: { required: true, oneOf: ["accepted", "declined"] } }),
  c.respondToInvitation,
);

// Članovi
router.get("/:id/members", c.listMembers);
router.patch(
  "/:id/members/:userId",
  validate({ role: { required: true, oneOf: ["admin", "member"] } }),
  c.updateMemberRole,
);
router.delete("/:id/members/:userId", c.removeMember);

// Slanje i opoziv pozivnica
router.post(
  "/:id/invitations",
  validate({
    username: {
      required: true,
      type: "string",
      trim: true,
      minLength: 1,
      maxLength: 30,
    },
  }),
  c.sendInvitation,
);
router.delete("/:id/invitations/:invId", c.revokeInvitation);

// Pozivni link (admin/owner)
router.get("/:id/invite-link", c.getInviteLink);
router.post("/:id/invite-link", c.createInviteLink);
router.delete("/:id/invite-link", c.revokeInviteLink);

module.exports = router;
