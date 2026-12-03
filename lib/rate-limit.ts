import type { RowDataPacket } from "mysql2";
import { getDbPool } from "@/lib/db";

type RateLimitRow = RowDataPacket & { hit_count: number };

export async function isRequestRateLimited(
  ipAddress: string,
  scope: string,
  limit: number,
  windowSeconds: number,
) {
  await getDbPool().execute(
    `INSERT INTO rate_limits (scope, ip_address, hit_count, expires_at)
     VALUES (?, ?, 1, DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? SECOND))
     ON DUPLICATE KEY UPDATE
       hit_count = IF(expires_at <= UTC_TIMESTAMP(),
         1,
         hit_count + 1),
       expires_at = IF(expires_at <= UTC_TIMESTAMP(),
         DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? SECOND),
         expires_at)`,
    [scope, ipAddress, windowSeconds, windowSeconds],
  );

  const [rows] = await getDbPool().execute<RateLimitRow[]>(
    `SELECT hit_count FROM rate_limits
     WHERE scope = ? AND ip_address = ? AND expires_at > UTC_TIMESTAMP()`,
    [scope, ipAddress],
  );
  return (rows[0]?.hit_count ?? 0) > limit;
}

export async function pruneExpiredRateLimits() {
  await getDbPool().execute(
    "DELETE FROM rate_limits WHERE expires_at <= UTC_TIMESTAMP()",
  );
}
