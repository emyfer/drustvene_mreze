const pool = require("../db/pool");
const crypto = require("crypto");

/**
 * Ključ za /api/metrics izvodi se iz VAPID_PRIVATE_KEY (HMAC), pa se sam privatni
 * ključ nikad ne šalje preko mreže. Bez VAPID_PRIVATE_KEY vraća null (metrike isključene).
 */
function deriveMetricsKey() {
  const secret = process.env.VAPID_PRIVATE_KEY;
  if (!secret) return null;
  return crypto.createHmac("sha256", secret).update("metrics-v1").digest("hex");
}

const TZ = "Europe/Zagreb";
const dayFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

// Korisnici koje smo danas već upisali. Štedi upis u bazu: najviše jedan po korisniku i danu po procesu.
let seenDay = "";
const seen = new Set();

/**
 * Bilježi da je korisnik danas koristio aplikaciju. Ne čeka bazu i nikad ne baca grešku,
 * pa metrika ne može pokvariti zahtjev.
 */
function trackActivity(userId) {
  try {
    const today = dayFmt.format(new Date()); // YYYY-MM-DD po zagrebačkom vremenu
    if (today !== seenDay) {
      seenDay = today;
      seen.clear();
    }
    if (!userId || seen.has(userId)) return;
    seen.add(userId);

    pool
      .query(
        `INSERT INTO user_activity (user_id, day) VALUES ($1, $2::date)
         ON CONFLICT DO NOTHING`,
        [userId, today],
      )
      .catch((err) => {
        seen.delete(userId); // pokušaj ponovno pri sljedećem zahtjevu
        console.error(
          JSON.stringify({
            level: "warn",
            msg: "metrics: upis aktivnosti nije uspio",
            code: err.code,
          }),
        );
      });
  } catch {
    // metrika je sporedna
  }
}

// ── Upiti metrika (koriste ih /api/metrics i /api/admin) ──────────────────────

// Dnevno aktivni korisnici za zadnjih `days` dana, uključujući dane s 0.
async function dailyActiveUsers(days) {
  const { rows } = await pool.query(
    `SELECT to_char(d::date, 'YYYY-MM-DD') AS day,
            COALESCE(v.active_users, 0)::int AS active_users
     FROM generate_series(
            (now() AT TIME ZONE 'Europe/Zagreb')::date - ($1::int - 1),
            (now() AT TIME ZONE 'Europe/Zagreb')::date,
            interval '1 day') AS d
     LEFT JOIN daily_active_users v ON v.day = d::date
     ORDER BY d DESC`,
    [days],
  );
  return rows;
}

// Udio korisnika koji su imali barem jedno potvrđeno druženje koje je poslije otkazano.
// Dva nazivnika: svi registrirani korisnici i korisnici koji su ikad imali potvrđeno druženje
// (glas 'yes' na druženju koje je sada potvrđeno/završeno ili je bilo potvrđeno pa otkazano).
async function cancelledConfirmedSummary() {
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
  return rows[0];
}

// Za svakog korisnika broj različitih potvrđenih druženja koja su mu poslije otkazana.
// onlyNonZero=true vraća samo korisnike s barem jednim (za admin sučelje, s imenima).
async function cancelledConfirmedPerUser({
  onlyNonZero = false,
  withNames = false,
} = {}) {
  const { rows } = await pool.query(
    `SELECT u.id AS user_id,
            ${withNames ? "u.display_name, u.username," : ""}
            COALESCE(c.n, 0)::int AS cancelled_events
     FROM users u
     ${onlyNonZero ? "" : "LEFT"} JOIN (
       SELECT user_id, count(DISTINCT event_id) AS n
       FROM event_cancellations
       GROUP BY user_id
     ) c ON c.user_id = u.id
     ORDER BY cancelled_events DESC, u.created_at`,
  );
  return rows;
}

module.exports = {
  trackActivity,
  deriveMetricsKey,
  dailyActiveUsers,
  cancelledConfirmedSummary,
  cancelledConfirmedPerUser,
};
