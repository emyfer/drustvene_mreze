const express = require("express");
const router = express.Router();
const auth = require("../middleware/auth");
const validate = require("../middleware/validate");
const c = require("../controllers/tagsController");

validate.uuidParams(router);

router.use(auth);

// Tagovi
router.get(
  "/",
  validate({ q: { type: "string", maxLength: 100 } }, "query"),
  c.listTags,
);
router.post(
  "/",
  validate({
    name: {
      required: true,
      type: "string",
      trim: true,
      minLength: 1,
      maxLength: 100,
    },
  }),
  c.createTag,
);

// Tagovi na događajima — registrirat će se i u events routeru
router.get("/events/:eventId/tags", c.listEventTags);
router.put(
  "/events/:eventId/tags",
  validate({ tag_ids: { required: true, type: "intArray", maxItems: 50 } }),
  c.setEventTags,
);

// Interesi korisnika
router.get("/interests/me", c.listMyInterests);
router.put(
  "/interests/me",
  validate({ tag_ids: { required: true, type: "intArray", maxItems: 50 } }),
  c.setMyInterests,
);

module.exports = router;
