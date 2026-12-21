const crypto = require("crypto");
const express = require("express");
const router = express.Router();
const validate = require("../middleware/validate");
const { metricsLimiter } = require("../middleware/rateLimit");
const m = require("../services/metrics");
const { deriveMetricsKey } = m;

/**
 * Metrike štiti ključ izveden iz VAPID_PRIVATE_KEY (zaglavlje X-Metrics-Key).
 * Ispis ključa: npm run metrics-key. Bez VAPID_PRIVATE_KEY endpoint ne postoji (404).
 */
function metricsKey(req, res, next) {
  const expected = deriveMetricsKey();
  if (!expected) return next("router");

  const given = String(req.headers["x-metrics-key"] || "");
  const a = crypto.createHash("sha256").update(given).digest();
  const b = crypto.createHash("sha256").update(expected).digest();
  if (!crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ error: "Neispravan ključ za metrike." });
  }
  next();
}

router.use(metricsLimiter, metricsKey);

// GET /api/metrics/daily-active-users?days=14
router.get(
  "/daily-active-users",
  validate(
    {
      days: {
        type: "string",
        pattern: /^\d{1,3}$/,
        patternMessage: "days mora biti broj od 1 do 365.",
      },
    },
    "query",
  ),
  async (req, res, next) => {
    try {
      const days = Math.min(
        Math.max(parseInt(req.query.days, 10) || 14, 1),
        365,
      );
      res.json({
        timezone: "Europe/Zagreb",
        days: await m.dailyActiveUsers(days),
      });
    } catch (err) {
      next(err);
    }
  },
);

// GET /api/metrics/cancelled-confirmed  (opis upita u services/metrics.js)
router.get("/cancelled-confirmed", async (req, res, next) => {
  try {
    res.json(await m.cancelledConfirmedSummary());
  } catch (err) {
    next(err);
  }
});

// GET /api/metrics/cancelled-confirmed/users
router.get("/cancelled-confirmed/users", async (req, res, next) => {
  try {
    res.json({ users: await m.cancelledConfirmedPerUser() });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
