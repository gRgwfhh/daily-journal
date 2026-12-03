import mysql from "mysql2/promise";
import { sendPasswordResetEmail } from "../lib/email.ts";

const {
  MYSQL_HOST,
  MYSQL_PORT,
  MYSQL_USER,
  MYSQL_PASSWORD,
  MYSQL_DATABASE,
} = process.env;

if (!MYSQL_HOST || !MYSQL_USER || !MYSQL_DATABASE) {
  throw new Error(
    "Database configuration is incomplete. Set MYSQL_HOST, MYSQL_USER, and MYSQL_DATABASE.",
  );
}

const pool = mysql.createPool({
  host: MYSQL_HOST,
  port: Number(MYSQL_PORT || 3306),
  user: MYSQL_USER,
  password: MYSQL_PASSWORD ?? "",
  database: MYSQL_DATABASE,
  timezone: "Z",
  dateStrings: true,
});

const [rows] = await pool.execute(
  `SELECT id, token_hash, email, token, attempts
   FROM password_reset_email_outbox
   WHERE sent_at IS NULL AND next_attempt_at <= UTC_TIMESTAMP()
   ORDER BY created_at
   LIMIT 20`,
);

let sent = 0;
let failed = 0;

for (const row of rows) {
  const [claimed] = await pool.execute(
    `UPDATE password_reset_email_outbox
     SET next_attempt_at = DATE_ADD(UTC_TIMESTAMP(), INTERVAL 5 MINUTE)
     WHERE id = ? AND sent_at IS NULL AND next_attempt_at <= UTC_TIMESTAMP()`,
    [row.id],
  );
  if (claimed.affectedRows !== 1) {
    continue;
  }

  try {
    await sendPasswordResetEmail(row.email, row.token);
    await pool.execute(
      `UPDATE password_reset_email_outbox
       SET sent_at = UTC_TIMESTAMP(), token = '', last_error = NULL
       WHERE id = ?`,
      [row.id],
    );
    sent++;
  } catch (error) {
    const attempts = Number(row.attempts) + 1;
    const message =
      error instanceof Error ? error.message.slice(0, 255) : "Email delivery failed";
    if (attempts >= 10) {
      await pool.execute(
        "DELETE FROM password_reset_tokens WHERE token_hash = ?",
        [row.token_hash],
      );
      await pool.execute(
        "DELETE FROM password_reset_email_outbox WHERE id = ?",
        [row.id],
      );
    } else {
      await pool.execute(
        `UPDATE password_reset_email_outbox
         SET attempts = ?, next_attempt_at = DATE_ADD(UTC_TIMESTAMP(), INTERVAL 5 MINUTE),
             last_error = ?
         WHERE id = ?`,
        [attempts, message, row.id],
      );
    }
    failed++;
  }
}

console.log(JSON.stringify({ sent, failed }));
await pool.end();
