import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import {
  getDailyHobbyQuery,
  getHobbyCheckinDate,
  getPeriodRange,
  isValidDate,
  isValidSleepHours,
} from "../lib/validation.ts";
import { getConfirmationContent } from "../lib/delete-confirmation.ts";
import {
  getJournalDeleteQuery,
  getJournalReadQuery,
  getJournalUpsertQuery,
} from "../lib/journal-queries.ts";
import { getSleepDeleteQuery } from "../lib/sleep-queries.ts";
import {
  createSessionToken,
  createPasswordResetToken,
  getSessionToken,
  hashPassword,
  hashPasswordResetToken,
  hashSessionToken,
  getRequestIp,
  isSameOriginRequest,
  isValidPassword,
  normalizeEmail,
  normalizeUsername,
  PASSWORD_RESET_COOLDOWN_SECONDS,
  PASSWORD_RESET_MIN_RESPONSE_MS,
  PASSWORD_RESET_RATE_LIMIT_WINDOW_MS,
  PASSWORD_RESET_TOKEN_TTL_SECONDS,
  verifyPassword,
} from "../lib/auth-credentials.ts";
import {
  exceedsProfileRequestLimit,
  getProfileImageMimeType,
  MAX_PROFILE_IMAGE_BYTES,
  MAX_PROFILE_REQUEST_BYTES,
} from "../lib/profile.ts";
import { getMailConfiguration } from "../lib/email.ts";
import {
  getSleepChartPoint,
  getSleepLineSegments,
} from "../lib/sleep-chart.ts";
import { getHobbyChartColors } from "../lib/hobby-chart.ts";
import {
  getMonthlyJournalSummary,
  getSleepSummary,
} from "../lib/monthly-summary.ts";

test("validates real calendar dates", () => {
  assert.equal(isValidDate("2024-02-29"), true);
  assert.equal(isValidDate("2025-02-29"), false);
  assert.equal(isValidDate("2026-13-01"), false);
  assert.equal(isValidDate("2026-1-01"), false);
});

test("builds item-specific delete confirmation prompts", () => {
  assert.deepEqual(getConfirmationContent({ kind: "hobby", name: "Reading" }), {
    message: 'This action will delete "Reading" and all its check-ins. This cannot be undone.',
    cancelLabel: "Keep Hobby",
    confirmLabel: "Delete Hobby",
  });
  assert.deepEqual(
    getConfirmationContent({ kind: "journal", date: "Wednesday, August 26, 2026" }),
    {
      message: "This action will delete your journal entry for Wednesday, August 26, 2026. This cannot be undone.",
      cancelLabel: "Keep Entry",
      confirmLabel: "Delete Entry",
    },
  );
  assert.deepEqual(
    getConfirmationContent({
      kind: "sleep",
      date: "Wednesday, August 26, 2026",
      hours: 7.5,
    }),
    {
      message: "This action will delete 7.5 hours of sleep for Wednesday, August 26, 2026. This cannot be undone.",
      cancelLabel: "Keep Record",
      confirmLabel: "Delete Record",
    },
  );
});

test("builds a sign-out confirmation prompt", () => {
  assert.deepEqual(getConfirmationContent({ kind: "sign-out" }), {
    message: "This action will sign you out of your account. You can sign back in at any time.",
    cancelLabel: "Stay Signed In",
    confirmLabel: "Sign Out",
  });
});

test("returns the selected day range", () => {
  assert.deepEqual(getPeriodRange("day", "2024-02-29"), {
    start: "2024-02-29",
    end: "2024-03-01",
  });
});

test("uses the chart-selected date for hobby check-ins, falling back to the summary date", () => {
  assert.equal(getHobbyCheckinDate("2026-10-12", "2026-11-05"), "2026-10-12");
  assert.equal(getHobbyCheckinDate("", "2026-11-05"), "2026-11-05");
});

test("builds a day-only hobby query for the daily summary's selected date", () => {
  const query = getDailyHobbyQuery("2026-11-05");
  assert.deepEqual([...query.entries()], [
    ["date", "2026-11-05"],
    ["period", "day"],
    ["referenceDate", "2026-11-05"],
  ]);
});

test("assigns distinct pie-chart colors to every hobby", () => {
  const colors = getHobbyChartColors(20);

  assert.equal(colors.length, 20);
  assert.equal(new Set(colors).size, colors.length);
  assert.deepEqual(getHobbyChartColors(0), []);
});

test("summarizes average, lowest, and highest sleep for a month", () => {
  assert.deepEqual(
    getSleepSummary([
      { hoursSlept: 4 },
      { hoursSlept: 6 },
      { hoursSlept: 8 },
    ]),
    { average: 6, lowest: 4, highest: 8 },
  );
  assert.equal(getSleepSummary([]), null);
});

test("counts entries and missed dates for a past month, including leap days", () => {
  assert.deepEqual(
    getMonthlyJournalSummary(
      [
        { date: "2024-01-31" },
        { date: "2024-02-01" },
        { date: "2024-02-29" },
        { date: "2024-03-01" },
      ],
      "2024-02",
      "2024-03-01",
    ),
    { entryCount: 2, missedDateCount: 27 },
  );
});

test("counts missed dates only through today in the current month", () => {
  assert.deepEqual(
    getMonthlyJournalSummary(
      [
        { date: "2026-11-01" },
        { date: "2026-11-16" },
        { date: "2026-11-20" },
      ],
      "2026-11",
      "2026-11-16",
    ),
    { entryCount: 3, missedDateCount: 14 },
  );
});

test("does not mark future month dates as missed", () => {
  assert.deepEqual(
    getMonthlyJournalSummary(
      [{ date: "2026-12-01" }],
      "2026-12",
      "2026-11-16",
    ),
    { entryCount: 1, missedDateCount: 0 },
  );
});

test("validates sleep hours from 0 through 12 to two decimal places", () => {
  assert.equal(isValidSleepHours(0), true);
  assert.equal(isValidSleepHours(7.5), true);
  assert.equal(isValidSleepHours(7.15), true);
  assert.equal(isValidSleepHours(12), true);
  assert.equal(isValidSleepHours(-0.01), false);
  assert.equal(isValidSleepHours(12.01), false);
  assert.equal(isValidSleepHours(7.123), false);
  assert.equal(isValidSleepHours("7.5"), false);
  assert.equal(isValidSleepHours(Number.NaN), false);
});

test("colors sleep line segments red at or below 4 hours and blue above", () => {
  const records = [
    { date: "2026-11-01", hoursSlept: 3 },
    { date: "2026-11-02", hoursSlept: 4 },
    { date: "2026-11-03", hoursSlept: 6 },
  ];

  assert.deepEqual(getSleepLineSegments(records, 30), [
    { color: "red", d: "M 40 158 L 71.72413793103448 144" },
    { color: "blue", d: "M 71.72413793103448 144 L 103.44827586206897 116" },
  ]);
});

test("splits a crossing segment at four hours and leaves gaps between dates", () => {
  const records = [
    { date: "2026-11-01", hoursSlept: 2 },
    { date: "2026-11-02", hoursSlept: 6 },
    { date: "2026-11-04", hoursSlept: 8 },
    { date: "2026-11-05", hoursSlept: 3 },
  ];

  const segments = getSleepLineSegments(records, 30);
  assert.equal(segments.length, 4);
  assert.equal(segments[0].color, "red");
  assert.equal(segments[1].color, "blue");
  assert.equal(segments[0].d.endsWith("L 55.86206896551724 144"), true);
  assert.equal(segments[1].d.startsWith("M 55.86206896551724 144"), true);
  assert.equal(segments[2].color, "blue");
  assert.equal(segments[2].d.includes(" 144"), true);
  assert.equal(segments[3].color, "red");
  assert.equal(segments[3].d.includes(" 144"), true);
  assert.deepEqual(getSleepChartPoint(records[0], 30), { x: 40, y: 172 });
});

test("returns Monday-based week boundaries", () => {
  assert.deepEqual(getPeriodRange("week", "2026-03-04"), {
    start: "2026-03-02",
    end: "2026-03-09",
  });
});

test("handles month and year boundaries", () => {
  assert.deepEqual(getPeriodRange("month", "2026-12-15"), {
    start: "2026-12-01",
    end: "2027-01-01",
  });
  assert.deepEqual(getPeriodRange("year", "2024-02-29"), {
    start: "2024-01-01",
    end: "2025-01-01",
  });
});

test("builds journal read queries for the selected date, week, month, and year", () => {
  const cases = [
    ["day", "2026-03-04", "2026-03-04", "2026-03-05"],
    ["week", "2026-03-04", "2026-03-02", "2026-03-09"],
    ["month", "2026-03-04", "2026-03-01", "2026-04-01"],
    ["year", "2026-03-04", "2026-01-01", "2027-01-01"],
  ];

  for (const [period, date, start, end] of cases) {
    const query = getJournalReadQuery(42, getPeriodRange(period, date));
    assert.match(query.sql, /WHERE user_id = \? AND moment_date >= \? AND moment_date < \?/);
    assert.match(query.sql, /ORDER BY moment_date DESC/);
    assert.deepEqual(query.values, [42, start, end]);
  }
});

test("builds user-scoped journal queries for all entries, saves, and deletes", () => {
  assert.deepEqual(getJournalReadQuery(42), {
    sql: "SELECT moment_date, moment, updated_at FROM memorable_moments WHERE user_id = ? ORDER BY moment_date DESC",
    values: [42],
  });

  const save = getJournalUpsertQuery(42, "2026-03-04", "A memorable day");
  assert.match(save.sql, /INSERT INTO memorable_moments .* ON DUPLICATE KEY UPDATE moment = VALUES\(moment\)/s);
  assert.deepEqual(save.values, [42, "2026-03-04", "A memorable day"]);

  const remove = getJournalDeleteQuery(42, "2026-03-04");
  assert.match(remove.sql, /DELETE FROM memorable_moments WHERE moment_date = \? AND user_id = \?/);
  assert.deepEqual(remove.values, ["2026-03-04", 42]);
});

test("builds a user-scoped sleep record deletion query", () => {
  assert.deepEqual(getSleepDeleteQuery(42, "2026-03-04"), {
    sql: "DELETE FROM sleep_records WHERE user_id = ? AND sleep_date = ?",
    values: [42, "2026-03-04"],
  });
});

test("normalizes usernames and email addresses and rejects invalid values", () => {
  assert.equal(normalizeUsername("  Journal_User-1 "), "journal_user-1");
  assert.equal(normalizeUsername("ab"), null);
  assert.equal(normalizeUsername("has space"), null);
  assert.equal(normalizeEmail("  Person@Example.com "), "person@example.com");
  assert.equal(normalizeEmail("not-an-email"), null);
  assert.equal(normalizeEmail("a".repeat(250) + "@example.com"), null);
});

test("requires a bounded password length", () => {
  assert.equal(isValidPassword("long-enough-password"), true);
  assert.equal(isValidPassword("short"), false);
  assert.equal(isValidPassword("p".repeat(129)), false);
  assert.equal(isValidPassword(null), false);
});

test("hashes passwords with a unique salt and verifies only the matching password", async () => {
  const firstHash = await hashPassword("correct horse battery staple");
  const secondHash = await hashPassword("correct horse battery staple");
  assert.notEqual(firstHash, secondHash);
  assert.equal(await verifyPassword("correct horse battery staple", firstHash), true);
  assert.equal(await verifyPassword("different password", firstHash), false);
  assert.equal(await verifyPassword("password", "invalid-hash"), false);
});

test("creates opaque session tokens and accepts only valid session cookies", () => {
  const token = createSessionToken();
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(getSessionToken(`other=value; daily_journal_session=${token}`), token);
  assert.equal(getSessionToken("daily_journal_session=bad-token"), null);
  assert.equal(getSessionToken(null), null);
  assert.match(hashSessionToken(token), /^[a-f0-9]{64}$/);
  assert.notEqual(hashSessionToken(token), token);
});

test("creates opaque, hash-only password reset tokens that expire after one hour", () => {
  const token = createPasswordResetToken();
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(PASSWORD_RESET_TOKEN_TTL_SECONDS, 3600);
  assert.equal(PASSWORD_RESET_COOLDOWN_SECONDS, 60);
  assert.match(hashPasswordResetToken(token), /^[a-f0-9]{64}$/);
  assert.notEqual(hashPasswordResetToken(token), token);
  assert.equal(hashPasswordResetToken(token), hashPasswordResetToken(token));
});

test("uses forwarded reset-request IPs only behind a trusted proxy", () => {
  const ip = `test-${randomUUID()}`;
  const previousTrustedProxy = process.env.TRUSTED_PROXY;
  process.env.TRUSTED_PROXY = "true";
  assert.equal(
    getRequestIp(
      new Request("http://localhost/api/auth/forgot-password", {
        headers: { "x-forwarded-for": "203.0.113.10, 10.0.0.1" },
      }),
    ),
    "203.0.113.10",
  );
  process.env.TRUSTED_PROXY = "false";
  assert.equal(
    getRequestIp(
      new Request("http://localhost/api/auth/forgot-password", {
        headers: { "x-forwarded-for": "203.0.113.10" },
      }),
    ),
    "unknown",
  );
  if (previousTrustedProxy === undefined) {
    delete process.env.TRUSTED_PROXY;
  } else {
    process.env.TRUSTED_PROXY = previousTrustedProxy;
  }
  assert.match(ip, /^test-/);
  assert.equal(PASSWORD_RESET_MIN_RESPONSE_MS, 400);
  assert.equal(PASSWORD_RESET_RATE_LIMIT_WINDOW_MS, 10 * 60 * 1000);
});

test("accepts only PNG, JPEG, and WebP profile image signatures", () => {
  assert.equal(
    getProfileImageMimeType(
      new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    ),
    "image/png",
  );
  assert.equal(
    getProfileImageMimeType(new Uint8Array([0xff, 0xd8, 0xff])),
    "image/jpeg",
  );
  assert.equal(
    getProfileImageMimeType(
      new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]),
    ),
    "image/webp",
  );
  assert.equal(getProfileImageMimeType(new Uint8Array([0x47, 0x49, 0x46, 0x38])), null);
  assert.equal(MAX_PROFILE_IMAGE_BYTES, 2 * 1024 * 1024);
  assert.equal(MAX_PROFILE_REQUEST_BYTES, 3 * 1024 * 1024);
});

test("rejects profile requests only when their declared size exceeds the total limit", () => {
  assert.equal(exceedsProfileRequestLimit(String(3 * 1024 * 1024)), false);
  assert.equal(exceedsProfileRequestLimit(String(3 * 1024 * 1024 + 1)), true);
  assert.equal(exceedsProfileRequestLimit(null), false);
  assert.equal(exceedsProfileRequestLimit("not-a-size"), false);
});

test("validates SMTP settings and requires HTTPS for production reset links", () => {
  const keys = [
    "APP_URL",
    "SMTP_HOST",
    "SMTP_PORT",
    "SMTP_USER",
    "SMTP_PASSWORD",
    "SMTP_FROM",
    "NODE_ENV",
  ];
  const original = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  try {
    Object.assign(process.env, {
      APP_URL: "https://journal.example/",
      SMTP_HOST: "smtp.example",
      SMTP_PORT: "465",
      SMTP_USER: "journal-user",
      SMTP_PASSWORD: "test-password",
      SMTP_FROM: "journal@example",
      NODE_ENV: "production",
    });
    assert.deepEqual(getMailConfiguration(), {
      host: "smtp.example",
      port: 465,
      secure: true,
      auth: { user: "journal-user", pass: "test-password" },
      from: "journal@example",
      baseUrl: "https://journal.example",
    });

    process.env.APP_URL = "http://journal.example";
    assert.throws(() => getMailConfiguration(), /HTTPS in production/);
    process.env.APP_URL = "https://journal.example";
    process.env.SMTP_PORT = "not-a-port";
    assert.throws(() => getMailConfiguration(), /valid TCP port/);
  } finally {
    for (const key of keys) {
      if (original[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = original[key];
      }
    }
  }
});

test("rejects cross-origin requests that could mutate an account", () => {
  assert.equal(isSameOriginRequest(new Request("http://localhost:3000/api/hobbies", {
    method: "POST",
    headers: { origin: "http://localhost:3000" },
  })), true);
  assert.equal(isSameOriginRequest(new Request("http://localhost:3000/api/hobbies", {
    method: "POST",
    headers: { origin: "https://attacker.example" },
  })), false);
  assert.equal(isSameOriginRequest(new Request("http://localhost:3000/api/hobbies", {
    method: "POST",
  })), true);
});
