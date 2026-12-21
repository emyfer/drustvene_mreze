const express = require("express");
const pool = require("../db/pool");
const auth = require("../middleware/auth");
const { requireAppAdmin } = auth;
const validate = require("../middleware/validate");
const m = require("../services/metrics");

/**
 * Administratorsko sučelje aplikacije (/api/admin). Samo za korisnike s users.is_app_admin.
 * Ostali dobivaju 404 (requireAppAdmin izlazi iz routera).
 * Svaka izmjena upisuje se u admin_audit_log u istoj transakciji.
 */
const router = express.Router();
router.use(auth, requireAppAdmin);
validate.uuidParams(router);

const LIST_QUERY = validate(
  {
    q: { type: "string", maxLength: 100 },
    status: { type: "string", oneOf: ["all", "active", "blocked", "deleted"] },
    limit: { isInt: true, min: 1, max: 100 },
    offset: { isInt: true, min: 0, max: 1000000 },
  },
  "query",
);

// Pretraga: ILIKE s escapanim % i _ ; null = bez filtra
function likeParam(q) {
  const s = String(q || "").trim();
  return s ? `%${s.replace(/[\\%_]/g, "\\$&")}%` : null;
}
function page(req) {
  return {
    limit: parseInt(req.query.limit, 10) || 50,
    offset: parseInt(req.query.offset, 10) || 0,
  };
}
function listResult(rows) {
  const total = rows[0]?.total ?? 0;
  return { total, items: rows.map(({ total: _t, ...r }) => r) };
}

async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

function audit(client, req, action, targetType, targetId, details = {}) {
  return client.query(
    `INSERT INTO admin_audit_log (admin_id, action, target_type, target_id, details)
     VALUES ($1, $2, $3, $4, $5)`,
    [req.user.id, action, targetType, targetId, details],
  );
}

// Status druženja kako ga vidi korisnik: "finished" se izvodi iz vremena završetka
const EVENT_STATUS = `CASE WHEN e.status <> 'cancelled'
       AND COALESCE(e.ends_at, e.starts_at + interval '3 hours') < now()
     THEN 'finished' ELSE e.status::text END`;

// ── Metrike ──────────────────────────────────────────────────────────────────

// GET /api/admin/overview?days=30
router.get(
  "/overview",
  validate({ days: { isInt: true, min: 1, max: 365 } }, "query"),
  async (req, res, next) => {
    try {
      const days = parseInt(req.query.days, 10) || 30;
      const [totals, dau, cancelled, perUser] = await Promise.all([
        pool.query(
          `SELECT
             (SELECT count(*) FROM users)::int                                AS users,
             (SELECT count(*) FROM users WHERE disabled_at IS NOT NULL)::int  AS blocked_users,
             (SELECT count(*) FROM users WHERE created_at > now() - interval '7 days')::int
                                                                              AS new_users_7d,
             (SELECT count(DISTINCT user_id) FROM user_activity
               WHERE day > (now() AT TIME ZONE 'Europe/Zagreb')::date - 7)::int  AS active_users_7d,
             (SELECT count(DISTINCT user_id) FROM user_activity
               WHERE day > (now() AT TIME ZONE 'Europe/Zagreb')::date - 30)::int AS active_users_30d,
             (SELECT count(*) FROM groups WHERE deleted_at IS NULL)::int      AS groups,
             (SELECT count(*) FROM events WHERE deleted_at IS NULL)::int      AS events`,
        ),
        m.dailyActiveUsers(days),
        m.cancelledConfirmedSummary(),
        m.cancelledConfirmedPerUser({ onlyNonZero: true, withNames: true }),
      ]);
      const { rows: byStatus } = await pool.query(
        `SELECT ${EVENT_STATUS} AS status, count(*)::int AS n
         FROM events e WHERE e.deleted_at IS NULL GROUP BY 1`,
      );
      res.json({
        totals: totals.rows[0],
        events_by_status: Object.fromEntries(
          byStatus.map((r) => [r.status, r.n]),
        ),
        timezone: "Europe/Zagreb",
        daily_active_users: dau,
        cancelled_confirmed: cancelled,
        cancelled_confirmed_users: perUser,
      });
    } catch (err) {
      next(err);
    }
  },
);

// ── Korisnici ────────────────────────────────────────────────────────────────

// GET /api/admin/users?q=&status=all|active|blocked&limit=&offset=
router.get("/users", LIST_QUERY, async (req, res, next) => {
  try {
    const { limit, offset } = page(req);
    const status = req.query.status || "all";
    const { rows } = await pool.query(
      `SELECT u.id, u.email, u.display_name, u.username, u.created_at,
              u.disabled_at, u.is_app_admin,
              (SELECT count(*) FROM group_members gm
                 JOIN groups g ON g.id = gm.group_id AND g.deleted_at IS NULL
               WHERE gm.user_id = u.id)::int AS group_count,
              (SELECT to_char(max(a.day), 'YYYY-MM-DD') FROM user_activity a
               WHERE a.user_id = u.id) AS last_active,
              count(*) OVER ()::int AS total
       FROM users u
       WHERE ($1::text IS NULL OR u.email::text ILIKE $1
              OR u.username::text ILIKE $1 OR u.display_name ILIKE $1)
         AND ($2 = 'all'
              OR ($2 = 'blocked' AND u.disabled_at IS NOT NULL)
              OR ($2 = 'active'  AND u.disabled_at IS NULL))
       ORDER BY u.created_at DESC
       LIMIT $3 OFFSET $4`,
      [likeParam(req.query.q), status, limit, offset],
    );
    res.json(listResult(rows));
  } catch (err) {
    next(err);
  }
});

// POST /api/admin/users/:id/block  i  DELETE /api/admin/users/:id/block (odblokiraj)
async function setBlocked(req, res, next, block) {
  try {
    const { id } = req.params;
    if (block && id === req.user.id) {
      return res.status(400).json({ error: "Ne možeš blokirati sam sebe." });
    }
    const result = await tx(async (client) => {
      const { rows } = await client.query(
        "SELECT id, email, display_name, is_app_admin, disabled_at FROM users WHERE id = $1 FOR UPDATE",
        [id],
      );
      const u = rows[0];
      if (!u)
        return { status: 404, body: { error: "Korisnik nije pronađen." } };
      if (block && u.is_app_admin) {
        return {
          status: 400,
          body: { error: "Admina aplikacije nije moguće blokirati." },
        };
      }
      if (block === !!u.disabled_at) {
        return {
          status: 409,
          body: {
            error: block
              ? "Korisnik je već blokiran."
              : "Korisnik nije blokiran.",
          },
        };
      }
      const upd = await client.query(
        `UPDATE users SET disabled_at = ${block ? "now()" : "NULL"} WHERE id = $1
         RETURNING disabled_at`,
        [id],
      );
      await audit(
        client,
        req,
        block ? "user_block" : "user_unblock",
        "user",
        id,
        {
          email: u.email,
          display_name: u.display_name,
        },
      );
      return {
        status: 200,
        body: { id, disabled_at: upd.rows[0].disabled_at },
      };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
}
router.post("/users/:id/block", (req, res, next) =>
  setBlocked(req, res, next, true),
);
router.delete("/users/:id/block", (req, res, next) =>
  setBlocked(req, res, next, false),
);

// ── Grupe ────────────────────────────────────────────────────────────────────

// GET /api/admin/groups?q=&status=all|active|deleted
router.get("/groups", LIST_QUERY, async (req, res, next) => {
  try {
    const { limit, offset } = page(req);
    const { rows } = await pool.query(
      `SELECT g.id, g.name, g.created_at, g.deleted_at,
              (SELECT count(*) FROM group_members gm WHERE gm.group_id = g.id)::int AS member_count,
              (SELECT count(*) FROM events e
               WHERE e.group_id = g.id AND e.deleted_at IS NULL)::int AS event_count,
              (SELECT u.display_name FROM group_members gm JOIN users u ON u.id = gm.user_id
               WHERE gm.group_id = g.id AND gm.role = 'owner' LIMIT 1) AS owner_name,
              count(*) OVER ()::int AS total
       FROM groups g
       WHERE ($1::text IS NULL OR g.name ILIKE $1)
         AND ($2 = 'all'
              OR ($2 = 'deleted' AND g.deleted_at IS NOT NULL)
              OR ($2 <> 'deleted' AND g.deleted_at IS NULL))
       ORDER BY g.created_at DESC
       LIMIT $3 OFFSET $4`,
      [likeParam(req.query.q), req.query.status || "all", limit, offset],
    );
    res.json(listResult(rows));
  } catch (err) {
    next(err);
  }
});

// Brisanje je meko (deleted_at), kao kad grupu ili druženje obriše vlasnik, pa se može vratiti.
function softDelete(table, targetType, label) {
  const notFound = {
    group: "Grupa nije pronađena.",
    event: "Događaj nije pronađen.",
  }[targetType];
  return (restore) => async (req, res, next) => {
    try {
      const result = await tx(async (client) => {
        const { rows } = await client.query(
          `UPDATE ${table} SET deleted_at = ${restore ? "NULL" : "now()"}
           WHERE id = $1 AND deleted_at IS ${restore ? "NOT NULL" : "NULL"}
           RETURNING id, ${label} AS label, deleted_at`,
          [req.params.id],
        );
        if (!rows[0]) {
          const exists = await client.query(
            `SELECT 1 FROM ${table} WHERE id = $1`,
            [req.params.id],
          );
          return exists.rowCount
            ? {
                status: 409,
                body: {
                  error: restore ? "Nije obrisano." : "Već je obrisano.",
                },
              }
            : { status: 404, body: { error: notFound } };
        }
        await audit(
          client,
          req,
          `${targetType}_${restore ? "restore" : "delete"}`,
          targetType,
          req.params.id,
          { name: rows[0].label },
        );
        return {
          status: 200,
          body: { id: rows[0].id, deleted_at: rows[0].deleted_at },
        };
      });
      res.status(result.status).json(result.body);
    } catch (err) {
      next(err);
    }
  };
}
const groupAction = softDelete("groups", "group", "name");
const eventAction = softDelete("events", "event", "title");

router.delete("/groups/:id", groupAction(false));
router.post("/groups/:id/restore", groupAction(true));

// ── Druženja ─────────────────────────────────────────────────────────────────

// GET /api/admin/events?q=&status=all|active|deleted
router.get("/events", LIST_QUERY, async (req, res, next) => {
  try {
    const { limit, offset } = page(req);
    const { rows } = await pool.query(
      `SELECT e.id, e.title, e.starts_at, e.deleted_at, e.is_auto,
              ${EVENT_STATUS} AS status,
              g.name AS group_name, (g.deleted_at IS NOT NULL) AS group_deleted,
              (SELECT count(*) FROM event_votes v
               WHERE v.event_id = e.id AND v.vote = 'yes')::int AS yes_count,
              count(*) OVER ()::int AS total
       FROM events e
       LEFT JOIN groups g ON g.id = e.group_id
       WHERE ($1::text IS NULL OR e.title ILIKE $1 OR g.name ILIKE $1)
         AND ($2 = 'all'
              OR ($2 = 'deleted' AND e.deleted_at IS NOT NULL)
              OR ($2 <> 'deleted' AND e.deleted_at IS NULL))
       ORDER BY e.starts_at DESC
       LIMIT $3 OFFSET $4`,
      [likeParam(req.query.q), req.query.status || "all", limit, offset],
    );
    res.json(listResult(rows));
  } catch (err) {
    next(err);
  }
});

router.delete("/events/:id", eventAction(false));
router.post("/events/:id/restore", eventAction(true));

// ── Zapis radnji ─────────────────────────────────────────────────────────────

// GET /api/admin/audit?limit=&offset=
router.get("/audit", LIST_QUERY, async (req, res, next) => {
  try {
    const { limit, offset } = page(req);
    const { rows } = await pool.query(
      `SELECT l.id, l.action, l.target_type, l.target_id, l.details, l.created_at,
              u.display_name AS admin_name,
              count(*) OVER ()::int AS total
       FROM admin_audit_log l
       LEFT JOIN users u ON u.id = l.admin_id
       ORDER BY l.created_at DESC, l.id DESC
       LIMIT $1 OFFSET $2`,
      [limit, offset],
    );
    res.json(listResult(rows));
  } catch (err) {
    next(err);
  }
});

module.exports = router;
