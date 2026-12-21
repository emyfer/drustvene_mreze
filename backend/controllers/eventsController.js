const pool = require("../db/pool");

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Provjeri da korisnik smije vidjeti event (javni ili član grupe). */
async function assertCanSee(eventId, userId) {
  const { rows } = await pool.query(
    `SELECT e.id FROM events e
     WHERE e.id = $1
       AND e.deleted_at IS NULL
       AND (
         e.group_id IS NULL
         OR EXISTS (
           SELECT 1 FROM group_members gm
           JOIN groups g ON g.id = gm.group_id
           WHERE gm.group_id = e.group_id
             AND gm.user_id = $2
             AND g.deleted_at IS NULL
         )
       )`,
    [eventId, userId],
  );
  if (!rows[0]) {
    const err = new Error("Događaj nije pronađen ili mu nemaš pristup.");
    err.status = 404;
    throw err;
  }
}

/**
 * Provjeri smije li korisnik uređivati/brisati događaj i vrati ga.
 * Smije kreator, a automatski prijedlog (is_auto) i svaki član njegove grupe.
 */
async function assertCanModify(eventId, userId) {
  const { rows } = await pool.query(
    `SELECT e.*,
            EXISTS (SELECT 1 FROM group_members gm
                    WHERE gm.group_id = e.group_id AND gm.user_id = $2) AS is_member
     FROM events e WHERE e.id = $1 AND e.deleted_at IS NULL`,
    [eventId, userId],
  );
  const ev = rows[0];
  if (!ev) {
    const e = new Error("Događaj nije pronađen.");
    e.status = 404;
    throw e;
  }
  if (ev.created_by !== userId && !(ev.is_auto && ev.is_member)) {
    const e = new Error("Događaj može mijenjati samo onaj tko ga je stvorio.");
    e.status = 403;
    throw e;
  }
  return ev;
}

// ── Popis i pretraga ──────────────────────────────────────────────────────────

// GET /api/events — vidljiva nadolazeća druženja
async function listEvents(req, res, next) {
  try {
    const { group_id, status, limit = 20, offset = 0 } = req.query;

    let query = `
      SELECT e.id, e.title, e.description, e.starts_at, e.ends_at,
             e.timezone, e.location_name, e.address, e.status,
             e.min_participants, e.price_cents, e.is_auto,
             event_effective_end(e.starts_at, e.ends_at) AS effective_ends_at,
             event_effective_status(e.status, e.starts_at, e.ends_at) AS effective_status,
             e.group_id, e.created_by, e.created_at,
             (SELECT name FROM groups WHERE id = e.group_id) AS group_name,
             vc.yes_count, vc.no_count, vc.maybe_count,
             u.username AS creator_username
      FROM events e
      LEFT JOIN event_vote_counts vc ON vc.event_id = e.id
      LEFT JOIN users u ON u.id = e.created_by
      WHERE e.deleted_at IS NULL
        AND (
          e.group_id IS NULL
          OR EXISTS (
            SELECT 1 FROM group_members gm
            JOIN groups g ON g.id = gm.group_id
            WHERE gm.group_id = e.group_id AND gm.user_id = $1 AND g.deleted_at IS NULL
          )
        )
    `;
    const params = [req.user.id];

    if (group_id) {
      params.push(group_id);
      query += ` AND e.group_id = $${params.length}`;
    }
    if (status) {
      params.push(status);
      query += ` AND event_effective_status(e.status, e.starts_at, e.ends_at) = $${params.length}`;
    }
    // Samo druženja koja još nisu počela (npr. kartica "Prijedlozi")
    if (req.query.upcoming === "true") {
      query += " AND e.starts_at > now()";
    }

    params.push(Number(limit), Number(offset));
    query += ` ORDER BY e.starts_at LIMIT $${params.length - 1} OFFSET $${params.length}`;

    const { rows } = await pool.query(query, params);
    res.json(rows);
  } catch (err) {
    next(err);
  }
}

// GET /api/events/suggested
async function suggestedEvents(req, res, next) {
  try {
    const { limit = 20 } = req.query;
    const { rows } = await pool.query(
      `SELECT e.*, event_effective_end(e.starts_at, e.ends_at) AS effective_ends_at,
             event_effective_status(e.status, e.starts_at, e.ends_at) AS effective_status,
              (SELECT name FROM groups WHERE id = e.group_id) AS group_name,
              s.score, u.username AS creator_username
       FROM suggested_events($1, $2) s
       JOIN events e ON e.id = s.event_id
       LEFT JOIN users u ON u.id = e.created_by`,
      [req.user.id, Number(limit)],
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
}

// GET /api/events/past
async function pastEvents(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT e.*, event_effective_end(e.starts_at, e.ends_at) AS effective_ends_at,
             event_effective_status(e.status, e.starts_at, e.ends_at) AS effective_status,
              (SELECT name FROM groups WHERE id = e.group_id) AS group_name,
              u.username AS creator_username
       FROM past_events($1) e
       LEFT JOIN users u ON u.id = e.created_by`,
      [req.user.id],
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
}

// GET /api/events/:id
async function getEvent(req, res, next) {
  try {
    await assertCanSee(req.params.id, req.user.id);

    const { rows } = await pool.query(
      `SELECT e.*, event_effective_end(e.starts_at, e.ends_at) AS effective_ends_at,
             event_effective_status(e.status, e.starts_at, e.ends_at) AS effective_status,
              vc.yes_count, vc.no_count, vc.maybe_count,
              mv.vote AS my_vote,
              (SELECT name FROM groups WHERE id = e.group_id) AS group_name,
              u.username AS creator_username
       FROM events e
       LEFT JOIN event_vote_counts vc ON vc.event_id = e.id
       LEFT JOIN event_votes mv ON mv.event_id = e.id AND mv.user_id = $2
       LEFT JOIN users u ON u.id = e.created_by
       WHERE e.id = $1`,
      [req.params.id, req.user.id],
    );
    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
}

// POST /api/events
async function createEvent(req, res, next) {
  try {
    const {
      title,
      description,
      starts_at,
      ends_at,
      timezone,
      location_name,
      address,
      group_id,
      min_participants,
      price_cents,
    } = req.body;

    // Ako je grupno, korisnik mora biti član grupe
    if (group_id) {
      const { rows } = await pool.query(
        "SELECT 1 FROM group_members WHERE group_id = $1 AND user_id = $2",
        [group_id, req.user.id],
      );
      if (!rows[0])
        return res.status(403).json({ error: "Nisi član te grupe." });
    }

    const { rows } = await pool.query(
      `INSERT INTO events
         (title, description, starts_at, ends_at, timezone,
          location_name, address, group_id, created_by, min_participants, price_cents, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       RETURNING *`,
      [
        title,
        description || null,
        starts_at,
        ends_at || null,
        timezone || "Europe/Zagreb",
        location_name || null,
        address || null,
        group_id || null,
        req.user.id,
        min_participants || null,
        price_cents || null,
        // Ako min_participants nije postavljen ili je 0, odmah potvrdi
        !min_participants || Number(min_participants) === 0
          ? "confirmed"
          : "proposed",
      ],
    );
    const event = rows[0];

    // Obavijest: javni događaj svim korisnicima, grupni članovima grupe (bez autora).
    // Greška ovdje ne smije srušiti stvaranje događaja.
    try {
      await pool.query(
        `INSERT INTO notifications (user_id, type, actor_id, event_id, group_id, payload, dedupe_key)
         SELECT u.id,
                CASE WHEN $3::uuid IS NULL THEN 'event_new_public' ELSE 'event_new_group' END,
                $2::uuid, $1::uuid, $3::uuid,
                jsonb_build_object(
                  'title', $4::text,
                  'starts_at', $5::timestamptz,
                  'actor_name', (SELECT display_name FROM users WHERE id = $2::uuid),
                  'group_name', (SELECT name FROM groups WHERE id = $3::uuid)
                ),
                'new_event:' || $1::text
         FROM users u
         WHERE u.id <> $2::uuid
           AND ($3::uuid IS NULL
                OR EXISTS (SELECT 1 FROM group_members m WHERE m.group_id = $3::uuid AND m.user_id = u.id))
         ON CONFLICT DO NOTHING`,
        [event.id, req.user.id, event.group_id, event.title, event.starts_at],
      );
    } catch (err) {
      console.error("Obavijest o novom događaju nije stvorena:", err.message);
    }

    res.status(201).json(event);
  } catch (err) {
    next(err);
  }
}

// Polja čija promjena kod automatskog prijedloga briše glasove
const AUTO_TRACKED = [
  "title",
  "description",
  "starts_at",
  "ends_at",
  "timezone",
  "location_name",
  "address",
  "status",
  "min_participants",
  "price_cents",
];
const norm = (v) => (v instanceof Date ? v.getTime() : (v ?? null));
const sameValue = (a, b) => norm(a) === norm(b);

// PATCH /api/events/:id
// Automatski prijedlog smije urediti svaki član grupe. Ako se nešto stvarno promijeni,
// glasovi se brišu, status se vraća na 'proposed' (osim ako je otkazan),
// a ostali članovi dobivaju obavijest 'event_auto_updated'.
async function updateEvent(req, res, next) {
  const client = await pool.connect();
  try {
    const before = await assertCanModify(req.params.id, req.user.id);

    const {
      title,
      description,
      starts_at,
      ends_at,
      timezone,
      location_name,
      address,
      status,
      min_participants,
      price_cents,
    } = req.body;

    await client.query("BEGIN");
    const { rows } = await client.query(
      `UPDATE events SET
         title           = COALESCE($1,  title),
         description     = COALESCE($2,  description),
         starts_at       = COALESCE($3,  starts_at),
         ends_at         = COALESCE($4,  ends_at),
         timezone        = COALESCE($5,  timezone),
         location_name   = COALESCE($6,  location_name),
         address         = COALESCE($7,  address),
         status          = COALESCE($8,  status),
         min_participants= COALESCE($9,  min_participants),
         price_cents     = COALESCE($10, price_cents)
       WHERE id = $11 AND deleted_at IS NULL
       RETURNING *`,
      [
        title ?? null,
        description ?? null,
        starts_at ?? null,
        ends_at ?? null,
        timezone ?? null,
        location_name ?? null,
        address ?? null,
        status ?? null,
        min_participants ?? null,
        price_cents ?? null,
        req.params.id,
      ],
    );
    let event = rows[0];

    const changed =
      before.is_auto &&
      AUTO_TRACKED.some((k) => !sameValue(before[k], event[k]));
    if (changed) {
      await client.query("DELETE FROM event_votes WHERE event_id = $1", [
        event.id,
      ]);
      if (event.status !== "cancelled" && event.status !== "proposed") {
        ({
          rows: [event],
        } = await client.query(
          `UPDATE events SET status = 'proposed' WHERE id = $1 RETURNING *`,
          [event.id],
        ));
      }
      await client.query(
        `INSERT INTO notifications (user_id, type, actor_id, event_id, group_id, payload)
         SELECT m.user_id, 'event_auto_updated', $2::uuid, $1::uuid, $3::uuid,
                jsonb_build_object(
                  'title', $4::text,
                  'starts_at', $5::timestamptz,
                  'actor_name', (SELECT display_name FROM users WHERE id = $2::uuid),
                  'group_name', (SELECT name FROM groups WHERE id = $3::uuid)
                )
         FROM group_members m
         WHERE m.group_id = $3::uuid AND m.user_id <> $2::uuid`,
        [event.id, req.user.id, event.group_id, event.title, event.starts_at],
      );
    }
    await client.query("COMMIT");
    res.json(event);
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}

// DELETE /api/events/:id — soft delete
async function deleteEvent(req, res, next) {
  try {
    await assertCanModify(req.params.id, req.user.id);

    const { rowCount } = await pool.query(
      `UPDATE events SET deleted_at = now()
       WHERE id = $1 AND deleted_at IS NULL`,
      [req.params.id],
    );
    if (rowCount === 0)
      return res.status(404).json({ error: "Događaj nije pronađen." });

    res.json({ message: "Događaj obrisan." });
  } catch (err) {
    next(err);
  }
}

// ── Glasanje ──────────────────────────────────────────────────────────────────

// PUT /api/events/:id/vote — INSERT ili UPDATE glasa
async function vote(req, res, next) {
  try {
    const { choice } = req.body; // 'yes' | 'no' | 'maybe'

    // Trigger check_vote_allowed baca iznimku ako nije dopušteno
    const { rows } = await pool.query(
      `INSERT INTO event_votes (event_id, user_id, vote)
       VALUES ($1, $2, $3)
       ON CONFLICT (event_id, user_id)
       DO UPDATE SET vote = EXCLUDED.vote
       RETURNING *`,
      [req.params.id, req.user.id, choice],
    );
    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
}

// DELETE /api/events/:id/vote — povlačenje glasa
async function deleteVote(req, res, next) {
  try {
    const { rowCount } = await pool.query(
      "DELETE FROM event_votes WHERE event_id = $1 AND user_id = $2",
      [req.params.id, req.user.id],
    );
    if (rowCount === 0)
      return res.status(404).json({ error: "Glas nije pronađen." });
    res.json({ message: "Glas povučen." });
  } catch (err) {
    next(err);
  }
}

// GET /api/events/:id/votes
async function listVotes(req, res, next) {
  try {
    await assertCanSee(req.params.id, req.user.id);

    const { rows } = await pool.query(
      `SELECT u.id, u.display_name, ev.vote, ev.voted_at
       FROM event_votes ev
       JOIN users u ON u.id = ev.user_id
       WHERE ev.event_id = $1
       ORDER BY ev.voted_at`,
      [req.params.id],
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
}

// ── Komentari ─────────────────────────────────────────────────────────────────

// GET /api/events/:id/comments
async function listComments(req, res, next) {
  try {
    await assertCanSee(req.params.id, req.user.id);

    const { rows } = await pool.query(
      `SELECT ec.id, ec.parent_id, ec.body, ec.created_at, ec.edited_at,
              ec.deleted_at, u.id AS user_id, u.display_name
       FROM event_comments ec
       LEFT JOIN users u ON u.id = ec.user_id
       WHERE ec.event_id = $1
       ORDER BY ec.created_at`,
      [req.params.id],
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
}

// POST /api/events/:id/comments
async function addComment(req, res, next) {
  try {
    const { body, parent_id } = req.body;

    // Trigger check_comment_allowed baca iznimku ako nije dopušteno
    const { rows } = await pool.query(
      `INSERT INTO event_comments (event_id, user_id, body, parent_id)
       VALUES ($1, $2, $3, $4)
       RETURNING id, event_id, user_id, parent_id, body, created_at`,
      [req.params.id, req.user.id, body, parent_id || null],
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    next(err);
  }
}

// PATCH /api/events/:id/comments/:commentId
async function updateComment(req, res, next) {
  try {
    const { body } = req.body;

    const { rows, rowCount } = await pool.query(
      `UPDATE event_comments
       SET body = $1, edited_at = now()
       WHERE id = $2 AND user_id = $3 AND event_id = $4 AND deleted_at IS NULL
       RETURNING id, body, edited_at`,
      [body, req.params.commentId, req.user.id, req.params.id],
    );
    if (rowCount === 0)
      return res
        .status(404)
        .json({ error: "Komentar nije pronađen ili nemaš ovlasti." });
    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
}

// DELETE /api/events/:id/comments/:commentId — soft delete
async function deleteComment(req, res, next) {
  try {
    const { rowCount } = await pool.query(
      `UPDATE event_comments
       SET body = '[obrisano]', deleted_at = now()
       WHERE id = $1 AND user_id = $2 AND event_id = $3 AND deleted_at IS NULL`,
      [req.params.commentId, req.user.id, req.params.id],
    );
    if (rowCount === 0)
      return res
        .status(404)
        .json({ error: "Komentar nije pronađen ili nemaš ovlasti." });
    res.json({ message: "Komentar obrisan." });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listEvents,
  suggestedEvents,
  pastEvents,
  getEvent,
  createEvent,
  updateEvent,
  deleteEvent,
  vote,
  deleteVote,
  listVotes,
  listComments,
  addComment,
  updateComment,
  deleteComment,
};
