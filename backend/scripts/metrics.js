// Ispis dnevnog broja aktivnih korisnika: node scripts/metrics.js [broj_dana]
require("dotenv").config();
const pool = require("../db/pool");

(async () => {
  const days = Math.min(Math.max(parseInt(process.argv[2], 10) || 14, 1), 365);
  const { rows } = await pool.query(
    `SELECT to_char(day, 'YYYY-MM-DD') AS dan, active_users AS aktivnih_korisnika
     FROM daily_active_users
     WHERE day > (now() AT TIME ZONE 'Europe/Zagreb')::date - $1::int
     ORDER BY day DESC`,
    [days],
  );
  console.table(rows);

  const { rows: c } = await pool.query(
    `WITH had AS (
       SELECT v.user_id FROM event_votes v JOIN events e ON e.id = v.event_id
       WHERE v.vote = 'yes' AND e.deleted_at IS NULL AND e.status IN ('confirmed', 'finished')
       UNION SELECT user_id FROM event_cancellations
     )
     SELECT (SELECT count(*) FROM users)::int AS svi_korisnici,
            (SELECT count(*) FROM had)::int AS s_potvrdjenim,
            (SELECT count(DISTINCT user_id) FROM event_cancellations)::int AS s_otkazanim,
            (SELECT count(DISTINCT event_id) FROM event_cancellations)::int AS otkazani_dogadaji`,
  );
  console.log("Potvrđeni događaji koji su poslije otkazani:");
  console.table(c);
  const { rows: per } = await pool.query(
    `SELECT user_id, count(DISTINCT event_id)::int AS otkazanih
     FROM event_cancellations GROUP BY user_id ORDER BY otkazanih DESC`,
  );
  console.log("Po korisniku (samo oni s barem jednim otkazanim):");
  console.table(per);
  await pool.end();
})().catch((err) => {
  console.error("Greška:", err.message);
  process.exit(1);
});
