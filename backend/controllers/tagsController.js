const pool = require("../db/pool");

// ── Tagovi ────────────────────────────────────────────────────────────────────

// GET /api/tags
async function listTags(req, res, next) {
  try {
    const { q } = req.query;
    let query = "SELECT id, name FROM tags";
    const params = [];

    if (q) {
      params.push(`%${q}%`);
      query += ` WHERE name ILIKE $1`;
    }

    query += " ORDER BY name";

    const { rows } = await pool.query(query, params);
    res.json(rows);
  } catch (err) {
    next(err);
  }
}

// POST /api/tags — kreiranje novog taga (admin/svaki korisnik, ovisno o politici)
async function createTag(req, res, next) {
  try {
    const { name } = req.body;

    const { rows } = await pool.query(
      `INSERT INTO tags (name) VALUES ($1)
       ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
       RETURNING id, name`,
      [name.trim()],
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    next(err);
  }
}

// ── Tagovi na događajima ──────────────────────────────────────────────────────

// GET /api/events/:eventId/tags
async function listEventTags(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT t.id, t.name
       FROM event_tags et
       JOIN tags t ON t.id = et.tag_id
       WHERE et.event_id = $1
       ORDER BY t.name`,
      [req.params.eventId],
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
}

// PUT /api/events/:eventId/tags — zamjena svih tagova na događaju
async function setEventTags(req, res, next) {
  const client = await pool.connect();
  try {
    const { tag_ids } = req.body; // array of integers
    const { eventId } = req.params;

    // Provjeri da je korisnik kreator
    const { rows: ev } = await client.query(
      "SELECT created_by FROM events WHERE id = $1 AND deleted_at IS NULL",
      [eventId],
    );
    if (!ev[0])
      return res.status(404).json({ error: "Događaj nije pronađen." });
    if (ev[0].created_by !== req.user.id) {
      return res
        .status(403)
        .json({
          error: "Tagove može mijenjati samo onaj tko je stvorio događaj.",
        });
    }

    await client.query("BEGIN");
    await client.query("DELETE FROM event_tags WHERE event_id = $1", [eventId]);

    if (tag_ids && tag_ids.length > 0) {
      const values = tag_ids.map((_, i) => `($1, $${i + 2})`).join(", ");
      await client.query(
        `INSERT INTO event_tags (event_id, tag_id) VALUES ${values}`,
        [eventId, ...tag_ids],
      );
    }

    await client.query("COMMIT");

    const { rows } = await client.query(
      `SELECT t.id, t.name FROM event_tags et JOIN tags t ON t.id = et.tag_id WHERE et.event_id = $1 ORDER BY t.name`,
      [eventId],
    );
    res.json(rows);
  } catch (err) {
    await client.query("ROLLBACK");
    next(err);
  } finally {
    client.release();
  }
}

// ── Interesi korisnika ────────────────────────────────────────────────────────

// GET /api/users/me/interests
async function listMyInterests(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT t.id, t.name
       FROM user_interests ui
       JOIN tags t ON t.id = ui.tag_id
       WHERE ui.user_id = $1
       ORDER BY t.name`,
      [req.user.id],
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
}

// PUT /api/users/me/interests — zamjena svih interesa
async function setMyInterests(req, res, next) {
  const client = await pool.connect();
  try {
    const { tag_ids } = req.body;

    await client.query("BEGIN");
    await client.query("DELETE FROM user_interests WHERE user_id = $1", [
      req.user.id,
    ]);

    if (tag_ids && tag_ids.length > 0) {
      const values = tag_ids.map((_, i) => `($1, $${i + 2})`).join(", ");
      await client.query(
        `INSERT INTO user_interests (user_id, tag_id) VALUES ${values}`,
        [req.user.id, ...tag_ids],
      );
    }

    await client.query("COMMIT");

    const { rows } = await client.query(
      `SELECT t.id, t.name FROM user_interests ui JOIN tags t ON t.id = ui.tag_id WHERE ui.user_id = $1 ORDER BY t.name`,
      [req.user.id],
    );
    res.json(rows);
  } catch (err) {
    await client.query("ROLLBACK");
    next(err);
  } finally {
    client.release();
  }
}

module.exports = {
  listTags,
  createTag,
  listEventTags,
  setEventTags,
  listMyInterests,
  setMyInterests,
};
