// Automatski prijedlozi druženja u grupama.
// Jednom dnevno: svaka grupa (barem 2 člana) koja u sljedećih 7 dana nema nijedno
// druženje (osim otkazanih) dobiva prijedlog u stanju 'proposed'.
// Termin i mjesto uzimaju se iz dosadašnjih druženja grupe:
//   - najčešći dan u tjednu i vrijeme početka (zadano: petak 19:00),
//   - najčešća lokacija (zadano: bez lokacije).
// Prijedlog je uvijek unutar sljedećih 7 dana (od sutra nadalje).
const pool = require("../db/pool");

const JOB_NAME = "auto_group_events";
const TZ = "Europe/Zagreb";
const CHECK_MS = 30 * 60 * 1000; // provjera svakih 30 min; posao se izvrši najviše jednom dnevno
const RUN_FROM_HOUR = 9; // ne prije 9 h po zagrebačkom vremenu (obavijesti ne u ponoć)
const DEFAULT_DOW = 5; // ISO: 1 = ponedjeljak ... 7 = nedjelja
const DEFAULT_TIME = "19:00";

// Nema li grupa druženja u sljedećih 7 dana ($1 = id grupe)
const NO_UPCOMING = `
  NOT EXISTS (
    SELECT 1 FROM events e
    WHERE e.group_id = g.id AND e.deleted_at IS NULL AND e.status <> 'cancelled'
      AND e.starts_at > now() AND e.starts_at <= now() + interval '7 days'
  )`;

// Atomarno "zauzmi" današnje pokretanje. Vraća true samo prvom pozivu u danu,
// pa posao ne radi dvaput ni kad više backenda dijeli bazu.
async function claimToday() {
  const { rows } = await pool.query(
    `INSERT INTO scheduled_jobs (name, last_run_on)
     VALUES ($1, (now() AT TIME ZONE $2)::date)
     ON CONFLICT (name) DO UPDATE SET last_run_on = EXCLUDED.last_run_on
       WHERE scheduled_jobs.last_run_on < EXCLUDED.last_run_on
     RETURNING name`,
    [JOB_NAME, TZ],
  );
  return rows.length > 0;
}

async function findCandidates() {
  const { rows } = await pool.query(
    `SELECT g.id, g.name, mc.n AS members,
            COALESCE(p.dow, $2) AS dow,
            COALESCE(p.t, $3) AS start_time,
            loc.location_name, loc.address
     FROM groups g
     CROSS JOIN LATERAL (
       SELECT count(*)::int AS n FROM group_members m WHERE m.group_id = g.id
     ) mc
     LEFT JOIN LATERAL (
       SELECT extract(isodow FROM e.starts_at AT TIME ZONE $1)::int AS dow,
              to_char(e.starts_at AT TIME ZONE $1, 'HH24:MI') AS t
       FROM events e
       WHERE e.group_id = g.id AND e.deleted_at IS NULL AND e.status <> 'cancelled'
       GROUP BY 1, 2
       ORDER BY count(*) DESC, max(e.starts_at) DESC
       LIMIT 1
     ) p ON true
     LEFT JOIN LATERAL (
       SELECT e.location_name, e.address
       FROM events e
       WHERE e.group_id = g.id AND e.deleted_at IS NULL AND e.status <> 'cancelled'
         AND e.location_name IS NOT NULL
       GROUP BY 1, 2
       ORDER BY count(*) DESC, max(e.starts_at) DESC
       LIMIT 1
     ) loc ON true
     WHERE g.deleted_at IS NULL AND mc.n >= 2 AND ${NO_UPCOMING}`,
    [TZ, DEFAULT_DOW, DEFAULT_TIME],
  );
  return rows;
}

async function createForGroup(g) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Termin: prvi dan od sutra (1..7 dana) koji je željeni dan u tjednu, u željeno vrijeme
    const { rows } = await client.query(
      `INSERT INTO events
         (group_id, title, description, starts_at, timezone,
          location_name, address, min_participants, status, is_auto)
       SELECT g.id, $2::text, $3::text,
              ((t.d + (($4::int - extract(isodow FROM t.d)::int + 6) % 7 + 1)) + $5::time) AT TIME ZONE $6::text,
              $6::text, $7::text, $8::text, $9::int, 'proposed', true
       FROM groups g, (SELECT (now() AT TIME ZONE $6::text)::date AS d) t
       WHERE g.id = $1::uuid AND ${NO_UPCOMING}
       RETURNING *`,
      [
        g.id,
        `Događaj grupe ${g.name}`,
        "Automatski prijedlog prema dosadašnjim događajima grupe. Glasaj dolaziš li. " +
          "Svaki član može promijeniti termin ili mjesto (tada se glasovi brišu).",
        g.dow,
        g.start_time,
        TZ,
        g.location_name,
        g.address,
        Math.max(2, Math.ceil(g.members / 2)),
      ],
    );
    const event = rows[0];
    if (!event) {
      await client.query("ROLLBACK");
      return null;
    } // u međuvremenu je netko dodao druženje

    await client.query(
      `INSERT INTO notifications (user_id, type, event_id, group_id, payload, dedupe_key)
       SELECT m.user_id, 'event_new_group', $1::uuid, $2::uuid,
              jsonb_build_object('title', $3::text, 'starts_at', $4::timestamptz,
                                 'group_name', $5::text, 'auto', true),
              'new_event:' || $1::text
       FROM group_members m
       WHERE m.group_id = $2::uuid
       ON CONFLICT DO NOTHING`,
      [event.id, g.id, event.title, event.starts_at, g.name],
    );
    await client.query("COMMIT");
    return event;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function runAutoEvents() {
  const groups = await findCandidates();
  let created = 0;
  for (const g of groups) {
    try {
      if (await createForGroup(g)) created++;
    } catch (err) {
      console.error(
        `Automatski prijedlog za grupu ${g.id} nije stvoren:`,
        err.message,
      );
    }
  }
  if (created)
    console.log(`Automatski prijedlozi događaja: stvoreno ${created}.`);
  return created;
}

async function tick() {
  const { rows } = await pool.query(
    "SELECT extract(hour FROM now() AT TIME ZONE $1)::int AS h",
    [TZ],
  );
  if (rows[0].h < RUN_FROM_HOUR) return;
  if (!(await claimToday())) return;
  await runAutoEvents();
}

function startAutoEventsWorker() {
  let running = false;
  const safeTick = async () => {
    if (running) return;
    running = true;
    try {
      await tick();
    } catch (err) {
      console.error("Automatski prijedlozi:", err.message);
    } finally {
      running = false;
    }
  };
  setTimeout(safeTick, 60 * 1000); // prva provjera minutu nakon pokretanja
  setInterval(safeTick, CHECK_MS);
}

module.exports = { startAutoEventsWorker, runAutoEvents, findCandidates };
