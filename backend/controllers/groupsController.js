const pool = require("../db/pool");
const crypto = require("crypto");

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Vraća ulogu korisnika u grupi ili null ako nije član. */
async function getMemberRole(groupId, userId) {
  const { rows } = await pool.query(
    "SELECT role FROM group_members WHERE group_id = $1 AND user_id = $2",
    [groupId, userId],
  );
  return rows[0]?.role ?? null;
}

/** Baca 403 ako korisnik nema dovoljno visoku ulogu. */
function requireRole(role, userRole) {
  const levels = { owner: 3, admin: 2, member: 1 };
  if (!userRole || levels[userRole] < levels[role]) {
    const err = new Error("Nemaš ovlasti za ovu radnju.");
    err.status = 403;
    throw err;
  }
}

// ── CRUD ─────────────────────────────────────────────────────────────────────

// GET /api/groups — grupe kojima je korisnik član
async function listMyGroups(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT g.id, g.name, g.description, g.created_by, g.created_at, g.updated_at,
              gm.role AS my_role
       FROM groups g
       JOIN group_members gm ON gm.group_id = g.id AND gm.user_id = $1
       WHERE g.deleted_at IS NULL
       ORDER BY g.name`,
      [req.user.id],
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
}

// POST /api/groups
async function createGroup(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const { name, description } = req.body;

    const { rows } = await client.query(
      `INSERT INTO groups (name, description, created_by)
       VALUES ($1, $2, $3)
       RETURNING id, name, description, created_by, created_at, updated_at`,
      [name, description || null, req.user.id],
    );
    const group = rows[0];

    // Kreator automatski postaje owner
    await client.query(
      `INSERT INTO group_members (group_id, user_id, role) VALUES ($1, $2, 'owner')`,
      [group.id, req.user.id],
    );

    await client.query("COMMIT");
    res.status(201).json({ ...group, my_role: "owner" });
  } catch (err) {
    await client.query("ROLLBACK");
    next(err);
  } finally {
    client.release();
  }
}

// GET /api/groups/:id
async function getGroup(req, res, next) {
  try {
    const { id } = req.params;

    const { rows } = await pool.query(
      `SELECT g.id, g.name, g.description, g.created_by, g.created_at, g.updated_at
       FROM groups g WHERE g.id = $1 AND g.deleted_at IS NULL`,
      [id],
    );
    if (!rows[0])
      return res.status(404).json({ error: "Grupa nije pronađena." });

    const role = await getMemberRole(id, req.user.id);
    if (!role) return res.status(403).json({ error: "Nisi član ove grupe." });

    res.json({ ...rows[0], my_role: role });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/groups/:id
async function updateGroup(req, res, next) {
  try {
    const { id } = req.params;
    const role = await getMemberRole(id, req.user.id);
    requireRole("admin", role);

    const { name, description } = req.body;

    const { rows } = await pool.query(
      `UPDATE groups
       SET name        = COALESCE($1, name),
           description = COALESCE($2, description)
       WHERE id = $3 AND deleted_at IS NULL
       RETURNING id, name, description, created_by, created_at, updated_at`,
      [name ?? null, description ?? null, id],
    );
    if (!rows[0])
      return res.status(404).json({ error: "Grupa nije pronađena." });

    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
}

// DELETE /api/groups/:id — soft delete
async function deleteGroup(req, res, next) {
  try {
    const { id } = req.params;
    const role = await getMemberRole(id, req.user.id);
    requireRole("owner", role);

    const { rowCount } = await pool.query(
      `UPDATE groups SET deleted_at = now()
       WHERE id = $1 AND deleted_at IS NULL`,
      [id],
    );
    if (rowCount === 0)
      return res.status(404).json({ error: "Grupa nije pronađena." });

    res.json({ message: "Grupa obrisana." });
  } catch (err) {
    next(err);
  }
}

// ── Članovi ───────────────────────────────────────────────────────────────────

// GET /api/groups/:id/members
async function listMembers(req, res, next) {
  try {
    const { id } = req.params;
    const role = await getMemberRole(id, req.user.id);
    if (!role) return res.status(403).json({ error: "Nisi član ove grupe." });

    const { rows } = await pool.query(
      `SELECT u.id, u.display_name, u.bio, gm.role, gm.joined_at
       FROM group_members gm
       JOIN users u ON u.id = gm.user_id
       WHERE gm.group_id = $1
       ORDER BY gm.joined_at`,
      [id],
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
}

// PATCH /api/groups/:id/members/:userId — promjena uloge
async function updateMemberRole(req, res, next) {
  try {
    const { id, userId } = req.params;
    const { role: newRole } = req.body;

    // Uloge dodjeljuje samo vlasnik. Svoju ulogu ne mijenja (grupa bi ostala bez vlasnika).
    const myRole = await getMemberRole(id, req.user.id);
    if (!myRole) return res.status(403).json({ error: "Nisi član ove grupe." });
    if (myRole !== "owner") {
      return res
        .status(403)
        .json({ error: "Samo vlasnik može postavljati admine." });
    }
    if (req.user.id === userId) {
      return res
        .status(400)
        .json({ error: "Vlasnik ne može mijenjati vlastitu ulogu." });
    }

    const { rowCount } = await pool.query(
      `UPDATE group_members SET role = $1
       WHERE group_id = $2 AND user_id = $3 AND role <> 'owner'`,
      [newRole, id, userId],
    );
    if (rowCount === 0)
      return res.status(404).json({ error: "Korisnik nije član grupe." });

    res.json({
      message:
        newRole === "admin"
          ? "Korisnik je sada admin."
          : "Korisnik više nije admin.",
      role: newRole,
    });
  } catch (err) {
    next(err);
  }
}

// DELETE /api/groups/:id/members/:userId
// - sebe: izlazak iz grupe (smije svatko, i vlasnik)
// - drugoga: izbacivanje (samo vlasnik)
// Ako vlasnik izađe, vlasništvo prelazi na najstarijeg admina, a ako ga nema, na najstarijeg člana.
// Ako nema nikoga drugoga, grupa se briše (soft delete).
async function removeMember(req, res, next) {
  const client = await pool.connect();
  try {
    const { id, userId } = req.params;
    const isSelf = req.user.id === userId;

    await client.query("BEGIN");

    // Zaključaj grupu da dva istovremena izlaska ne ostave grupu bez vlasnika
    const grp = await client.query(
      "SELECT id FROM groups WHERE id = $1 AND deleted_at IS NULL FOR UPDATE",
      [id],
    );
    if (!grp.rows[0]) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Grupa nije pronađena." });
    }

    const roles = await client.query(
      "SELECT user_id, role FROM group_members WHERE group_id = $1 AND user_id = ANY($2::uuid[])",
      [id, [req.user.id, userId]],
    );
    const roleOf = (uid) => roles.rows.find((r) => r.user_id === uid)?.role;
    const myRole = roleOf(req.user.id);
    const targetRole = roleOf(userId);

    if (!myRole) {
      await client.query("ROLLBACK");
      return res.status(403).json({ error: "Nisi član ove grupe." });
    }
    if (!isSelf && myRole !== "owner") {
      await client.query("ROLLBACK");
      return res
        .status(403)
        .json({ error: "Samo vlasnik može izbaciti člana." });
    }
    if (!targetRole) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Korisnik nije član grupe." });
    }

    await client.query(
      "DELETE FROM group_members WHERE group_id = $1 AND user_id = $2",
      [id, userId],
    );

    let result = {
      message: isSelf ? "Više nisi član grupe." : "Korisnik uklonjen iz grupe.",
    };

    if (targetRole === "owner") {
      const next = await client.query(
        `SELECT user_id FROM group_members
         WHERE group_id = $1
         ORDER BY (role = 'admin') DESC, joined_at
         LIMIT 1`,
        [id],
      );
      if (next.rows[0]) {
        await client.query(
          "UPDATE group_members SET role = 'owner' WHERE group_id = $1 AND user_id = $2",
          [id, next.rows[0].user_id],
        );
        result.new_owner_id = next.rows[0].user_id;
      } else {
        await client.query(
          "UPDATE groups SET deleted_at = now() WHERE id = $1",
          [id],
        );
        result.group_deleted = true;
      }
    }

    await client.query("COMMIT");
    res.json(result);
  } catch (err) {
    await client.query("ROLLBACK");
    next(err);
  } finally {
    client.release();
  }
}

// ── Pozivnice ─────────────────────────────────────────────────────────────────

// GET /api/groups/invitations/inbox — pozivnice za prijavljenog korisnika
async function listInbox(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT gi.id, gi.group_id, g.name AS group_name,
              gi.invited_by, u.display_name AS invited_by_name,
              gi.status, gi.created_at
       FROM group_invitations gi
       JOIN groups g ON g.id = gi.group_id
       LEFT JOIN users u ON u.id = gi.invited_by
       WHERE gi.invited_user_id = $1 AND gi.status = 'pending'
       ORDER BY gi.created_at DESC`,
      [req.user.id],
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
}

// POST /api/groups/:id/invitations — pošalji pozivnicu po usernameu
async function sendInvitation(req, res, next) {
  try {
    const { id } = req.params;
    const { username } = req.body;

    const myRole = await getMemberRole(id, req.user.id);
    requireRole("admin", myRole);

    // Pronađi korisnika po usernameu
    const { rows: userRows } = await pool.query(
      "SELECT id FROM users WHERE username = $1",
      [username.replace(/^@/, "")],
    );
    if (!userRows[0]) {
      return res.status(404).json({
        error: `Korisnik "@${username.replace(/^@/, "")}" nije pronađen.`,
      });
    }
    const user_id = userRows[0].id;

    // Provjeri da korisnik već nije član
    const existing = await getMemberRole(id, user_id);
    if (existing) {
      return res.status(409).json({ error: "Korisnik je već član grupe." });
    }

    const { rows } = await pool.query(
      `INSERT INTO group_invitations (group_id, invited_user_id, invited_by)
       VALUES ($1, $2, $3)
       RETURNING id, group_id, invited_user_id, invited_by, status, created_at`,
      [id, user_id, req.user.id],
    );

    // Obavijest pozvanom korisniku (greška ovdje ne smije poništiti poziv)
    try {
      await pool.query(
        `INSERT INTO notifications (user_id, type, actor_id, group_id, payload, dedupe_key)
         SELECT $1::uuid, 'group_invitation', $2::uuid, g.id,
                jsonb_build_object('group_name', g.name, 'actor_name', u.display_name, 'invitation_id', $4::text),
                'invite:' || $4::text
         FROM groups g, users u
         WHERE g.id = $3::uuid AND u.id = $2::uuid
         ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`,
        [user_id, req.user.id, id, rows[0].id],
      );
    } catch (notifErr) {
      console.error("Obavijest o pozivu nije stvorena:", notifErr.message);
    }

    res.status(201).json(rows[0]);
  } catch (err) {
    next(err);
  }
}

// PATCH /api/groups/invitations/:invId — prihvati ili odbij
async function respondToInvitation(req, res, next) {
  const client = await pool.connect();
  try {
    const { invId } = req.params;
    const { action } = req.body; // 'accepted' | 'declined'

    await client.query("BEGIN");

    const { rows } = await client.query(
      `SELECT * FROM group_invitations WHERE id = $1 FOR UPDATE`,
      [invId],
    );
    const inv = rows[0];

    if (!inv) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Pozivnica nije pronađena." });
    }
    if (inv.invited_user_id !== req.user.id) {
      await client.query("ROLLBACK");
      return res.status(403).json({ error: "Nije tvoja pozivnica." });
    }
    if (inv.status !== "pending") {
      await client.query("ROLLBACK");
      return res.status(409).json({ error: "Pozivnica više nije aktivna." });
    }

    await client.query(
      `UPDATE group_invitations
       SET status = $1, responded_at = now()
       WHERE id = $2`,
      [action, invId],
    );

    let joined = false;
    if (action === "accepted") {
      const ins = await client.query(
        `INSERT INTO group_members (group_id, user_id, role)
         VALUES ($1, $2, 'member')
         ON CONFLICT DO NOTHING`,
        [inv.group_id, req.user.id],
      );
      joined = ins.rowCount > 0;
    }

    await client.query("COMMIT");

    // Obavijest postojećim članovima da se netko pridružio
    if (joined) {
      try {
        await pool.query(
          `INSERT INTO notifications (user_id, type, actor_id, group_id, payload, dedupe_key)
           SELECT gm.user_id, 'group_member_joined', $1::uuid, g.id,
                  jsonb_build_object('group_name', g.name, 'actor_name', u.display_name),
                  'joined:' || $3::text
           FROM group_members gm, groups g, users u
           WHERE gm.group_id = $2::uuid AND gm.user_id <> $1::uuid
             AND g.id = $2::uuid AND u.id = $1::uuid
           ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`,
          [req.user.id, inv.group_id, invId],
        );
      } catch (notifErr) {
        console.error(
          "Obavijest o pridruživanju nije stvorena:",
          notifErr.message,
        );
      }
    }

    res.json({
      message:
        action === "accepted" ? "Pozivnica prihvaćena." : "Pozivnica odbijena.",
    });
  } catch (err) {
    await client.query("ROLLBACK");
    next(err);
  } finally {
    client.release();
  }
}

// DELETE /api/groups/:id/invitations/:invId — opoziv pozivnice (admin/owner)
async function revokeInvitation(req, res, next) {
  try {
    const { id, invId } = req.params;
    const myRole = await getMemberRole(id, req.user.id);
    requireRole("admin", myRole);

    const { rowCount } = await pool.query(
      `UPDATE group_invitations
       SET status = 'revoked', responded_at = now()
       WHERE id = $1 AND group_id = $2 AND status = 'pending'`,
      [invId, id],
    );
    if (rowCount === 0)
      return res
        .status(404)
        .json({ error: "Aktivna pozivnica nije pronađena." });

    res.json({ message: "Pozivnica opozvana." });
  } catch (err) {
    next(err);
  }
}

// ── Pozivni linkovi ──────────────────────────────────────────────────────────

const LINK_DAYS = 7;

async function activeLink(groupId) {
  const { rows } = await pool.query(
    `SELECT token, created_at, expires_at FROM group_invite_links
     WHERE group_id = $1 AND revoked_at IS NULL AND expires_at > now()`,
    [groupId],
  );
  return rows[0] ?? null;
}

// GET /api/groups/:id/invite-link — trenutni aktivni link (admin/owner) ili null
async function getInviteLink(req, res, next) {
  try {
    requireRole("admin", await getMemberRole(req.params.id, req.user.id));
    res.json(await activeLink(req.params.id));
  } catch (err) {
    next(err);
  }
}

// POST /api/groups/:id/invite-link — novi link; stari prestaje vrijediti
async function createInviteLink(req, res, next) {
  const client = await pool.connect();
  try {
    requireRole("admin", await getMemberRole(req.params.id, req.user.id));
    const token = crypto.randomBytes(18).toString("base64url");

    await client.query("BEGIN");
    await client.query(
      `UPDATE group_invite_links SET revoked_at = now()
       WHERE group_id = $1 AND revoked_at IS NULL`,
      [req.params.id],
    );
    const { rows } = await client.query(
      `INSERT INTO group_invite_links (group_id, token, created_by, expires_at)
       VALUES ($1, $2, $3, now() + make_interval(days => $4))
       RETURNING token, created_at, expires_at`,
      [req.params.id, token, req.user.id, LINK_DAYS],
    );
    await client.query("COMMIT");
    res.status(201).json(rows[0]);
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}

// DELETE /api/groups/:id/invite-link — poništi link
async function revokeInviteLink(req, res, next) {
  try {
    requireRole("admin", await getMemberRole(req.params.id, req.user.id));
    await pool.query(
      `UPDATE group_invite_links SET revoked_at = now()
       WHERE group_id = $1 AND revoked_at IS NULL`,
      [req.params.id],
    );
    res.json({ message: "Link za pozivanje je poništen." });
  } catch (err) {
    next(err);
  }
}

const LINK_INVALID =
  "Link za pozivanje nije valjan. Možda je istekao ili je poništen. Zatraži novi od admina grupe.";

// Grupa za valjani token (link aktivan, grupa nije obrisana) ili null
async function groupForToken(db, token) {
  const { rows } = await db.query(
    `SELECT g.id, g.name, g.description, l.expires_at,
            (SELECT count(*)::int FROM group_members m WHERE m.group_id = g.id) AS member_count
     FROM group_invite_links l
     JOIN groups g ON g.id = l.group_id
     WHERE l.token = $1 AND l.revoked_at IS NULL AND l.expires_at > now()
       AND g.deleted_at IS NULL`,
    [token],
  );
  return rows[0] ?? null;
}

// GET /api/groups/join/:token — pregled grupe prije pridruživanja
async function previewJoin(req, res, next) {
  try {
    const group = await groupForToken(pool, req.params.token);
    if (!group) return res.status(404).json({ error: LINK_INVALID });
    const role = await getMemberRole(group.id, req.user.id);
    res.json({ ...group, already_member: Boolean(role) });
  } catch (err) {
    next(err);
  }
}

// POST /api/groups/join/:token — pridruživanje preko linka
async function joinByLink(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const group = await groupForToken(client, req.params.token);
    if (!group) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: LINK_INVALID });
    }

    const ins = await client.query(
      `INSERT INTO group_members (group_id, user_id, role)
       VALUES ($1, $2, 'member')
       ON CONFLICT DO NOTHING`,
      [group.id, req.user.id],
    );
    const joined = ins.rowCount > 0;

    // Otvorena osobna pozivnica u istu grupu više nije potrebna
    if (joined) {
      await client.query(
        `UPDATE group_invitations SET status = 'accepted', responded_at = now()
         WHERE group_id = $1 AND invited_user_id = $2 AND status = 'pending'`,
        [group.id, req.user.id],
      );
    }
    await client.query("COMMIT");

    if (joined) {
      try {
        await pool.query(
          `INSERT INTO notifications (user_id, type, actor_id, group_id, payload, dedupe_key)
           SELECT gm.user_id, 'group_member_joined', $1::uuid, g.id,
                  jsonb_build_object('group_name', g.name, 'actor_name', u.display_name),
                  'joined:' || g.id::text || ':' || $1::text
           FROM group_members gm, groups g, users u
           WHERE gm.group_id = $2::uuid AND gm.user_id <> $1::uuid
             AND g.id = $2::uuid AND u.id = $1::uuid
           ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`,
          [req.user.id, group.id],
        );
      } catch (notifErr) {
        console.error(
          "Obavijest o pridruživanju nije stvorena:",
          notifErr.message,
        );
      }
    }

    res.status(joined ? 201 : 200).json({
      group_id: group.id,
      already_member: !joined,
      message: joined
        ? `Pridružio/la si se grupi „${group.name}”.`
        : "Već si član ove grupe.",
    });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}

module.exports = {
  listMyGroups,
  createGroup,
  getGroup,
  updateGroup,
  deleteGroup,
  listMembers,
  updateMemberRole,
  removeMember,
  listInbox,
  sendInvitation,
  respondToInvitation,
  revokeInvitation,
  getInviteLink,
  createInviteLink,
  revokeInviteLink,
  previewJoin,
  joinByLink,
};
