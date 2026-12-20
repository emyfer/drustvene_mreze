const { Pool } = require('pg');

const url = process.env.DATABASE_URL || '';
const isLocalDb = /@(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(url);

const pool = new Pool({
  connectionString: url,
  // SSL u produkciji ili kad baza nije lokalna (npr. Render)
  ssl: process.env.NODE_ENV === 'production' || !isLocalDb ? { rejectUnauthorized: false } : false,
});

pool.on('error', (err) => {
  console.error('Unexpected error on idle PostgreSQL client', err);
  process.exit(-1);
});

module.exports = pool;
