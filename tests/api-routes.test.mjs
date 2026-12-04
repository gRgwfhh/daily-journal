import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import test from "node:test";
import nextConfig from "../next.config.ts";

const port = 3107;
const baseUrl = `http://127.0.0.1:${port}`;

test("CSP allows eval in development but not production", async () => {
  const originalNodeEnv = process.env.NODE_ENV;

  try {
    process.env.NODE_ENV = "development";
    const developmentRoutes = await nextConfig.headers();
    const developmentCsp = developmentRoutes
      .flatMap((route) => route.headers)
      .find((header) => header.key === "Content-Security-Policy")?.value;
    assert.match(developmentCsp, /script-src[^;]*'unsafe-eval'/);

    process.env.NODE_ENV = "production";
    const productionRoutes = await nextConfig.headers();
    const productionCsp = productionRoutes
      .flatMap((route) => route.headers)
      .find((header) => header.key === "Content-Security-Policy")?.value;
    assert.doesNotMatch(productionCsp, /script-src[^;]*'unsafe-eval'/);
  } finally {
    if (originalNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = originalNodeEnv;
    }
  }
});

async function waitForServer(process, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (process.exitCode !== null) {
      throw new Error(`Next.js server exited with code ${process.exitCode}`);
    }
    try {
      const response = await fetch(`${baseUrl}/login`);
      if (response.ok) {
        return;
      }
    } catch {
      // Server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("Timed out waiting for the Next.js test server");
}

test("API routes validate requests and require authentication", { timeout: 90_000 }, async () => {
  const server = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", "dev", "-p", String(port)],
    { cwd: process.cwd(), env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" } },
  );

  try {
    await waitForServer(server);

    const login = await fetch(`${baseUrl}/login`);
    assert.match(
      login.headers.get("content-security-policy"),
      /script-src[^;]*'unsafe-eval'/,
    );

    const invalidDate = await fetch(
      `${baseUrl}/api/journal?period=day&date=not-a-date`,
    );
    assert.equal(invalidDate.status, 400);

    const unauthenticated = await fetch(`${baseUrl}/api/journal?period=all`);
    assert.equal(unauthenticated.status, 401);

    const unauthenticatedProfile = await fetch(`${baseUrl}/api/profile`, {
      method: "PATCH",
      headers: { "content-type": "multipart/form-data" },
    });
    assert.equal(unauthenticatedProfile.status, 401);

    const health = await fetch(`${baseUrl}/api/health`);
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { status: "ok" });
  } finally {
    server.kill("SIGTERM");
  }
});
