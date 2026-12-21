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
          JSON.stringify({ level: "warn", msg: "metrics: upis aktivnosti nije uspio", code: err.code }),
        );
      });
  } catch {
    // metrika je sporedna
  }
}

module.exports = { trackActivity, deriveMetricsKey };
