const pool = require("../db/pool");

// GET /api/notifications — lista obavijesti za prijavljenog korisnika
async function listNotifications(req, res, next) {
  try {
    const { unread_only, limit = 30, offset = 0 } = req.query;

    let query = `
      SELECT n.id, n.type, n.payload, n.created_at, n.read_at,
             n.event_id, n.group_id,
             a.id AS actor_id, a.display_name AS actor_name
      FROM notifications n
      LEFT JOIN users a ON a.id = n.actor_id
      WHERE n.user_id = $1
    `;
    const params = [req.user.id];

    if (unread_only === "true") {
      query += " AND n.read_at IS NULL";
    }

    params.push(Number(limit), Number(offset));
    query += ` ORDER BY n.created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`;

    const { rows } = await pool.query(query, params);
    res.json(rows);
  } catch (err) {
    next(err);
  }
}

// GET /api/notifications/unread-count
async function unreadCount(req, res, next) {
  try {
    const { rows } = await pool.query(
      "SELECT count(*)::int AS count FROM notifications WHERE user_id = $1 AND read_at IS NULL",
      [req.user.id],
    );
    res.json({ count: rows[0].count });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/notifications/:id/read — označi jednu kao pročitanu
async function markRead(req, res, next) {
  try {
    const { rowCount } = await pool.query(
      `UPDATE notifications
       SET read_at = now()
       WHERE id = $1 AND user_id = $2 AND read_at IS NULL`,
      [req.params.id, req.user.id],
    );
    if (rowCount === 0)
      return res.status(404).json({ error: "Obavijest nije pronađena." });
    res.json({ message: "Obavijest označena kao pročitana." });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/notifications/read-all — označi sve kao pročitane
async function markAllRead(req, res, next) {
  try {
    const { rowCount } = await pool.query(
      `UPDATE notifications SET read_at = now()
       WHERE user_id = $1 AND read_at IS NULL`,
      [req.user.id],
    );
    res.json({ updated: rowCount });
  } catch (err) {
    next(err);
  }
}

// DELETE /api/notifications/:id
async function deleteNotification(req, res, next) {
  try {
    const { rowCount } = await pool.query(
      "DELETE FROM notifications WHERE id = $1 AND user_id = $2",
      [req.params.id, req.user.id],
    );
    if (rowCount === 0)
      return res.status(404).json({ error: "Obavijest nije pronađena." });
    res.json({ message: "Obavijest obrisana." });
  } catch (err) {
    next(err);
  }
}

// ── Postavke ──────────────────────────────────────────────────────────────────

// GET /api/notifications/preferences
async function getPreferences(req, res, next) {
  try {
    const { rows } = await pool.query(
      "SELECT type, in_app, email, push FROM notification_preferences WHERE user_id = $1",
      [req.user.id],
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
}

// PUT /api/notifications/preferences/:type — upsert jedne vrste postavke
async function upsertPreference(req, res, next) {
  try {
    const { type } = req.params;
    const { in_app, email, push } = req.body;

    const { rows } = await pool.query(
      `INSERT INTO notification_preferences (user_id, type, in_app, email, push)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (user_id, type)
       DO UPDATE SET
         in_app = EXCLUDED.in_app,
         email  = EXCLUDED.email,
         push   = EXCLUDED.push
       RETURNING *`,
      [req.user.id, type, in_app ?? true, email ?? true, push ?? false],
    );
    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
}

// ── Web push pretplate ────────────────────────────────────────────────────────

// GET /api/notifications/push-public-key
function getPushPublicKey(req, res) {
  const { pushEnabled, publicKey } = require("../services/push");
  if (!pushEnabled)
    return res
      .status(503)
      .json({ error: "Push obavijesti nisu konfigurirane." });
  res.json({ key: publicKey });
}

// GET /api/notifications/push-subscriptions
async function listPushSubscriptions(req, res, next) {
  try {
    const { rows } = await pool.query(
      "SELECT id, endpoint, created_at FROM push_subscriptions WHERE user_id = $1",
      [req.user.id],
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
}

// POST /api/notifications/push-subscriptions
async function addPushSubscription(req, res, next) {
  try {
    const { endpoint, p256dh, auth } = req.body;

    const { rows } = await pool.query(
      `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (endpoint) DO UPDATE SET p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth
       RETURNING id, endpoint, created_at`,
      [req.user.id, endpoint, p256dh, auth],
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    next(err);
  }
}

// DELETE /api/notifications/push-subscriptions/:subId
async function deletePushSubscription(req, res, next) {
  try {
    const { rowCount } = await pool.query(
      "DELETE FROM push_subscriptions WHERE id = $1 AND user_id = $2",
      [req.params.subId, req.user.id],
    );
    if (rowCount === 0)
      return res.status(404).json({ error: "Pretplata nije pronađena." });
    res.json({ message: "Push pretplata uklonjena." });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listNotifications,
  unreadCount,
  markRead,
  markAllRead,
  deleteNotification,
  getPreferences,
  upsertPreference,
  getPushPublicKey,
  listPushSubscriptions,
  addPushSubscription,
  deletePushSubscription,
};
