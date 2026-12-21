const crypto = require('crypto');
const express = require('express');
const router = express.Router();
const pool = require('../db/pool');
const validate = require('../middleware/validate');
const { metricsLimiter } = require('../middleware/rateLimit');
const { deriveMetricsKey } = require('../services/metrics');

/**
 * Metrike štiti ključ izveden iz VAPID_PRIVATE_KEY (zaglavlje X-Metrics-Key).
 * Ispis ključa: npm run metrics-key. Bez VAPID_PRIVATE_KEY endpoint ne postoji (404).
 */
function metricsKey(req, res, next) {
  const expected = deriveMetricsKey();
  if (!expected) return next('router');

  const given = String(req.headers['x-metrics-key'] || '');
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  if (!crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ error: 'Neispravan ključ za metrike.' });
  }
  next();
}

router.use(metricsLimiter, metricsKey);

// GET /api/metrics/daily-active-users?days=14
router.get('/daily-active-users',
  validate({ days: { type: 'string', pattern: /^\d{1,3}$/, patternMessage: 'days mora biti broj od 1 do 365.' } }, 'query'),
  async (req, res, next) => {
    try {
      const days = Math.min(Math.max(parseInt(req.query.days, 10) || 14, 1), 365);
      const { rows } = await pool.query(
        `SELECT to_char(d::date, 'YYYY-MM-DD') AS day,
                COALESCE(v.active_users, 0) AS active_users
         FROM generate_series(
                (now() AT TIME ZONE 'Europe/Zagreb')::date - ($1::int - 1),
                (now() AT TIME ZONE 'Europe/Zagreb')::date,
                interval '1 day') AS d
         LEFT JOIN daily_active_users v ON v.day = d::date
         ORDER BY d DESC`,
        [days],
      );
      res.json({ timezone: 'Europe/Zagreb', days: rows });
    } catch (err) {
      next(err);
    }
  },
);

// GET /api/metrics/cancelled-confirmed
// Sažetak: udio korisnika koji su imali barem jedno potvrđeno druženje koje je poslije otkazano.
// Dva nazivnika: svi registrirani korisnici i korisnici koji su ikad imali potvrđeno druženje
// (glas 'yes' na druženju koje je sada potvrđeno/završeno ili je bilo potvrđeno pa otkazano).
router.get('/cancelled-confirmed', async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `WITH had_confirmed AS (
         SELECT v.user_id
         FROM event_votes v JOIN events e ON e.id = v.event_id
         WHERE v.vote = 'yes' AND e.deleted_at IS NULL AND e.status IN ('confirmed', 'finished')
         UNION
         SELECT user_id FROM event_cancellations
       ),
       t AS (
         SELECT (SELECT count(*) FROM users)                          AS total_users,
                (SELECT count(*) FROM had_confirmed)                  AS users_with_confirmed_event,
                (SELECT count(DISTINCT user_id) FROM event_cancellations)  AS users_with_cancelled_event,
                (SELECT count(DISTINCT event_id) FROM event_cancellations) AS cancelled_events
       )
       SELECT total_users::int, users_with_confirmed_event::int,
              users_with_cancelled_event::int, cancelled_events::int,
              round(users_with_cancelled_event::numeric / nullif(total_users, 0), 4)::float8
                AS share_of_all_users,
              round(users_with_cancelled_event::numeric / nullif(users_with_confirmed_event, 0), 4)::float8
                AS share_of_users_with_confirmed_event
       FROM t`,
    );
    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
});

// GET /api/metrics/cancelled-confirmed/users
// Za svakog korisnika: broj različitih potvrđenih druženja koja su mu poslije otkazana (i 0).
router.get('/cancelled-confirmed/users', async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT u.id AS user_id,
              COALESCE(c.n, 0)::int AS cancelled_events
       FROM users u
       LEFT JOIN (
         SELECT user_id, count(DISTINCT event_id) AS n
         FROM event_cancellations
         GROUP BY user_id
       ) c ON c.user_id = u.id
       ORDER BY cancelled_events DESC, u.created_at`,
    );
    res.json({ users: rows });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
