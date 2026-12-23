import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { once } from "node:events";

for (const origin of [
  "http://lobby.test:8989",
  "https://lobby.test",
  "https://lobby.test:8443",
]) {
  const data = mkdtempSync(join(resolve(tmpdir()), "alexb-http-origin-"));
  const port = 19120 + Math.floor(Math.random() * 200);
  const proc = spawn(process.execPath, ["server.mjs"], {
    env: {
      ...process.env,
      DATA: data,
      PORT: String(port),
      HOST: "127.0.0.1",
      ORIGIN: origin,
      ADMIN_PASSWORD: "test12345",
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  const exited = once(proc, "exit");
  try {
    await once(proc.stdout, "data", { signal: AbortSignal.timeout(10000) });
    const base = `http://127.0.0.1:${port}`;
    const config = await fetch(base + "/api/config", {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: "{}",
    });
    assert.equal(config.status, 200);
    const login = await fetch(base + "/api/login", {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify({ name: "admin", password: "test12345" }),
    });
    assert.equal(login.status, 200);
    const cookie = login.headers.get("set-cookie");
    const secure = origin.startsWith("https:");
    const name =
      (secure ? "__Host-alexb_" : "alexb_http_") +
      (new URL(origin).port || "443");
    assert.equal(cookie.split("=")[0], name);
    assert.ok(
      cookie.includes("HttpOnly") &&
        cookie.includes("SameSite=Lax") &&
        cookie.includes("Path=/"),
    );
    assert.equal(cookie.includes("; Secure"), secure);
    const state = await fetch(base + "/api/state", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin,
        cookie: "unrelated=one; other=two;" + cookie.split(";", 1)[0],
      },
      body: "{}",
    });
    assert.equal(state.status, 200);
    assert.equal((await state.json()).me.name, "admin");
    const logout = await fetch(base + "/api/logout", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin,
        cookie: cookie.split(";")[0],
      },
      body: "{}",
    });
    assert.equal(logout.status, 200);
    const expired = logout.headers.get("set-cookie");
    assert.ok(expired.startsWith(name + "=;") && expired.includes("Max-Age=0"));
    assert.equal(expired.includes("; Secure"), secure);
    console.log(origin, "cookie policy + state + logout passed");
  } finally {
    proc.kill();
    await exited;
    if (
      dirname(data) === resolve(tmpdir()) &&
      basename(data).startsWith("alexb-http-origin-")
    )
      rmSync(data, { recursive: true, force: true, maxRetries: 3 });
  }
}
