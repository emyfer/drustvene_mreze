const { Pool } = require("pg");

const url = process.env.DATABASE_URL || "";
const isLocalDb = /@(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(url);

const pool = new Pool({
  connectionString: url,
  // SSL u produkciji ili kad baza nije lokalna (npr. Render)
  ssl:
    process.env.NODE_ENV === "production" || !isLocalDb
      ? { rejectUnauthorized: false }
      : false,
});

// Greška na neaktivnoj vezi (npr. restart baze) ne smije ugasiti server:
// pool takvu vezu sam odbacuje i otvara novu pri sljedećem upitu.
pool.on("error", (err) => {
  console.error("[db] Greška na neaktivnoj vezi:", err.code || "", err.message);
});

module.exports = pool;
