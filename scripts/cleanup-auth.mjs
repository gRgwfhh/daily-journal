import mysql from "mysql2/promise";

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

const [sessions] = await pool.execute(
  "DELETE FROM auth_sessions WHERE expires_at <= UTC_TIMESTAMP()",
);
const [resetTokens] = await pool.execute(
  "DELETE FROM password_reset_tokens WHERE expires_at <= UTC_TIMESTAMP()",
);
const [rateLimits] = await pool.execute(
  "DELETE FROM rate_limits WHERE expires_at <= UTC_TIMESTAMP()",
);
const [sentResetEmails] = await pool.execute(
  "DELETE FROM password_reset_email_outbox WHERE sent_at IS NOT NULL AND sent_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 24 HOUR)",
);

console.log(
  JSON.stringify({
    expiredSessions: sessions.affectedRows,
    expiredResetTokens: resetTokens.affectedRows,
    expiredRateLimits: rateLimits.affectedRows,
    sentResetEmails: sentResetEmails.affectedRows,
  }),
);
await pool.end();
