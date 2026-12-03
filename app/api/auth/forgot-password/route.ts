import type { RowDataPacket } from "mysql2";
import type { PoolConnection } from "mysql2/promise";
import { getMailConfiguration } from "@/lib/email";
import { databaseErrorResponse, getDbPool } from "@/lib/db";
import { isRequestRateLimited, pruneExpiredRateLimits } from "@/lib/rate-limit";
import {
  createPasswordResetToken,
  hashPasswordResetToken,
  isSameOriginRequest,
  normalizeEmail,
  PASSWORD_RESET_COOLDOWN_SECONDS,
  PASSWORD_RESET_RATE_LIMIT_REQUESTS,
  PASSWORD_RESET_TOKEN_TTL_SECONDS,
  getRequestIp,
  waitForPasswordResetResponse,
} from "@/lib/auth-credentials";
import { isRecord } from "@/lib/validation";

type UserRow = RowDataPacket & { id: number; email: string };
type ResetTokenRow = RowDataPacket & { token_hash: string };
const GENERIC_RESPONSE = {
  message:
    "If an account exists for that email, check your inbox for reset instructions. If no email arrives, try again later.",
};

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Cross-origin requests are not allowed." }, { status: 403 });
  }

  await pruneExpiredRateLimits();
  if (
    await isRequestRateLimited(
      getRequestIp(request),
      "password-reset",
      PASSWORD_RESET_RATE_LIMIT_REQUESTS,
      600,
    )
  ) {
    return Response.json(
      { error: "Too many password reset requests. Try again later." },
      { status: 429 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const email = isRecord(body) ? normalizeEmail(body.email) : null;
  if (!email) {
    return Response.json({ error: "Enter a valid email address." }, { status: 400 });
  }

  try {
    getMailConfiguration();
  } catch (error) {
    console.error("Password reset email configuration failed:", error);
    return Response.json(
      { error: "Password recovery is not available right now." },
      { status: 503 },
    );
  }

  let connection: PoolConnection | undefined;
  let resetRequest: { tokenHash: string } | null = null;
  try {
    connection = await getDbPool().getConnection();
    await connection.beginTransaction();
    const [rows] = await connection.execute<UserRow[]>(
      "SELECT id, email FROM users WHERE email = ? FOR UPDATE",
      [email],
    );
    const user = rows[0];
    if (!user) {
      await connection.commit();
      await waitForPasswordResetResponse();
      return Response.json(GENERIC_RESPONSE);
    }

    const [recentTokens] = await connection.execute<ResetTokenRow[]>(
      `SELECT token_hash FROM password_reset_tokens
       WHERE user_id = ? AND expires_at > DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? SECOND)
       LIMIT 1`,
      [user.id, PASSWORD_RESET_TOKEN_TTL_SECONDS - PASSWORD_RESET_COOLDOWN_SECONDS],
    );
    if (recentTokens.length > 0) {
      await connection.commit();
      await waitForPasswordResetResponse();
      return Response.json(GENERIC_RESPONSE);
    }

    const token = createPasswordResetToken();
    const tokenHash = hashPasswordResetToken(token);
    await connection.execute("DELETE FROM password_reset_tokens WHERE user_id = ?", [
      user.id,
    ]);
    await connection.execute(
      `INSERT INTO password_reset_tokens (token_hash, user_id, expires_at)
       VALUES (?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? SECOND))`,
      [tokenHash, user.id, PASSWORD_RESET_TOKEN_TTL_SECONDS],
    );
    await connection.execute(
      `INSERT INTO password_reset_email_outbox
       (token_hash, email, token, next_attempt_at)
       VALUES (?, ?, ?, UTC_TIMESTAMP())`,
      [tokenHash, user.email, token],
    );
    await connection.commit();
    resetRequest = { tokenHash };
  } catch (error) {
    if (connection) {
      await connection.rollback();
    }
    return databaseErrorResponse(error);
  } finally {
    connection?.release();
  }

  if (!resetRequest) {
    await waitForPasswordResetResponse();
    return Response.json(GENERIC_RESPONSE);
  }

  await waitForPasswordResetResponse();
  return Response.json(GENERIC_RESPONSE);
}
