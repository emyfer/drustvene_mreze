// Ispis ključa za /api/metrics: node scripts/metrics-key.js
require("dotenv").config();
const { deriveMetricsKey } = require("../services/metrics");

const key = deriveMetricsKey();
if (!key) {
  console.error(
    "VAPID_PRIVATE_KEY nije postavljen u .env, metrike su isključene.",
  );
  process.exit(1);
}
console.log(key);
process.exit(0);
