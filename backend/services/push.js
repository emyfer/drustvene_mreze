const webpush = require("web-push");
const pool = require("../db/pool");

const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
const enabled = !!(VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY);

if (enabled) {
  webpush.setVapidDetails(
    VAPID_SUBJECT || "mailto:admin@example.com",
    VAPID_PUBLIC_KEY,
    VAPID_PRIVATE_KEY,
  );
}

const POLL_MS = 15000;
const BATCH = 50;
const MAX_AGE = "1 day"; // starije obavijesti se ne šalju kao push

function formatWhen(iso) {
  if (!iso) return "";
  return new Date(iso)
    .toLocaleString("hr-HR", {
      timeZone: "Europe/Zagreb",
      day: "numeric",
      month: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    })
    .replace(/(\d)\.\s+(?=\d+\.)/g, "$1."); // "20. 12." -> "20.12."
}

function buildMessage(n) {
  const title = n.payload?.title || "Druženje";
  const when = formatWhen(n.payload?.starts_at);
  switch (n.type) {
    case "event_confirmed":
      return {
        title: "Druženje potvrđeno",
        body: `${title}${when ? ` (${when})` : ""}`,
      };
    case "event_reminder":
      return {
        title: "Podsjetnik",
        body: `${title}${when ? ` počinje ${when}` : ""}`,
      };
    case "event_cancelled":
      return { title: "Druženje otkazano", body: title };
    case "event_comment":
      return { title: "Novi komentar", body: title };
    case "event_new_public": {
      const who = n.payload?.actor_name;
      return {
        title: "Novi javni događaj",
        body: `${who ? `${who}: ` : ""}${title}${when ? ` (${when})` : ""}`,
      };
    }
    case "event_new_group": {
      const group = n.payload?.group_name || "grupi";
      if (n.payload?.auto) {
        return {
          title: `Prijedlog druženja u grupi ${group}`,
          body: `${title}${when ? ` (${when})` : ""}. Glasaj dolaziš li.`,
        };
      }
      return {
        title: `Novi događaj u grupi ${group}`,
        body: `${title}${when ? ` (${when})` : ""}`,
      };
    }
    case "event_auto_updated": {
      const group = n.payload?.group_name || "grupi";
      const who = n.payload?.actor_name || "Netko";
      return {
        title: `Prijedlog u grupi ${group} je promijenjen`,
        body: `${who} je uredio ${title}${when ? ` (${when})` : ""}. Glasovi su poništeni, glasaj ponovno.`,
      };
    }
    case "group_invitation": {
      const group = n.payload?.group_name || "grupu";
      const who = n.payload?.actor_name;
      return {
        title: "Poziv u grupu",
        body: who
          ? `${who} te poziva u grupu ${group}`
          : `Pozvan/a si u grupu ${group}`,
      };
    }
    case "group_member_joined": {
      const group = n.payload?.group_name || "grupu";
      const who = n.payload?.actor_name || "Netko";
      return {
        title: "Novi član grupe",
        body: `${who} se pridružio/la grupi ${group}`,
      };
    }
    default:
      return { title: "Druško", body: "Imaš novu obavijest." };
  }
}

function targetUrl(n) {
  return n.type === "group_invitation" ||
    n.type === "group_member_joined" ||
    (n.group_id && !n.event_id)
    ? "/groups"
    : "/events";
}

async function sendToSubscription(sub, message) {
  try {
    await webpush.sendNotification(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      JSON.stringify(message),
    );
  } catch (err) {
    // 404/410: pretplata više ne vrijedi
    if (err.statusCode === 404 || err.statusCode === 410) {
      await pool.query("DELETE FROM push_subscriptions WHERE id = $1", [
        sub.id,
      ]);
    } else {
      console.error(
        "Push nije poslan:",
        err.statusCode || "",
        err.body || err.message,
      );
    }
  }
}

async function processBatch() {
  // Rezervira retke i odmah ih označava poslanima, pa se isti redak ne šalje dvaput.
  const { rows } = await pool.query(
    `UPDATE notifications SET push_sent_at = now()
     WHERE id IN (
       SELECT id FROM notifications
       WHERE push_sent_at IS NULL AND created_at > now() - $1::interval
       ORDER BY created_at
       LIMIT $2
       FOR UPDATE SKIP LOCKED
     )
     RETURNING id, user_id, type, event_id, group_id, payload`,
    [MAX_AGE, BATCH],
  );

  for (const n of rows) {
    const { rows: pref } = await pool.query(
      "SELECT push FROM notification_preferences WHERE user_id = $1 AND type = $2",
      [n.user_id, n.type],
    );
    if (pref[0] && pref[0].push === false) continue;

    const { rows: subs } = await pool.query(
      "SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = $1",
      [n.user_id],
    );
    if (!subs.length) continue;

    const message = { ...buildMessage(n), url: targetUrl(n), tag: n.id };
    await Promise.all(subs.map((s) => sendToSubscription(s, message)));
  }
}

function startPushWorker() {
  if (!enabled) {
    console.warn(
      "VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY nisu postavljeni: push obavijesti su isključene.",
    );
    return;
  }
  let running = false;
  setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await processBatch();
    } catch (err) {
      console.error("Push worker:", err.message);
    } finally {
      running = false;
    }
  }, POLL_MS);
}

module.exports = {
  startPushWorker,
  pushEnabled: enabled,
  publicKey: VAPID_PUBLIC_KEY,
};
