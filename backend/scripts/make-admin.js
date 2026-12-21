// Postavljanje administratora aplikacije:
//   npm run make-admin -- korisnik@example.com           (dodaj)
//   npm run make-admin -- korisnik@example.com --remove  (ukloni)
require("dotenv").config();
const pool = require("../db/pool");

(async () => {
  const email = process.argv[2];
  const remove = process.argv.includes("--remove");
  if (!email || email.startsWith("--")) {
    console.error("Upotreba: npm run make-admin -- <email> [--remove]");
    process.exit(1);
  }

  const { rows } = await pool.query(
    "UPDATE users SET is_app_admin = $1 WHERE email = $2 RETURNING id, display_name",
    [!remove, email],
  );
  if (!rows[0]) {
    console.error(`Korisnik s e-mailom ${email} ne postoji.`);
    process.exitCode = 1;
  } else {
    await pool.query(
      `INSERT INTO admin_audit_log (admin_id, action, target_type, target_id, details)
       VALUES (NULL, $1, 'user', $2, $3)`,
      [
        remove ? "admin_revoke" : "admin_grant",
        rows[0].id,
        { email, via: "script" },
      ],
    );
    console.log(
      `${rows[0].display_name} (${email}) ${remove ? "više nije" : "je sada"} admin aplikacije.`,
    );
  }
  await pool.end();
})().catch((err) => {
  console.error("Greška:", err.message);
  process.exit(1);
});
