// A non-localhost origin is essential: browsers treat loopback as trustworthy.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createServer } from "node:net";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";

const host = "alexb-migration.test";
const listener = createServer().listen(0, "127.0.0.1");
await once(listener, "listening");
const port = listener.address().port;
await new Promise((resolve) => listener.close(resolve));
const origin = "http://" + host + ":" + port;
const tmp = resolve(tmpdir());
const data = mkdtempSync(join(tmp, "alexb-migration-"));
const password = randomUUID();
const server = spawn(process.execPath, ["server.mjs"], {
  cwd: process.env.ALEXB_TEST_ROOT || process.cwd(),
  env: {
    ...process.env,
    HOST: "127.0.0.1",
    PORT: String(port),
    DATA: data,
    ADMIN_PASSWORD: password,
    ORIGIN: origin,
    ALEXB_HUB: "",
  },
  stdio: ["ignore", "pipe", "inherit"],
});
const exited = once(server, "exit");
let browser;
try {
  await Promise.race([
    once(server.stdout, "data", { signal: AbortSignal.timeout(10000) }),
    exited.then(() => {
      throw Error("Test server exited early");
    }),
  ]);
  if (process.argv[2] === "--webview") {
    const smoke = spawn(
      resolve(".sdk/windows/smoke/Test.exe"),
      ["--login-migration"],
      {
        env: {
          ...process.env,
          ALEXB_FIXTURE_PORT: String(port),
          ALEXB_FIXTURE_PASSWORD: password,
          WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
            '--host-resolver-rules="MAP ' +
            host +
            ' 127.0.0.1" --no-proxy-server',
        },
        stdio: "inherit",
        windowsHide: true,
        timeout: 35000,
      },
    );
    assert.equal((await once(smoke, "exit"))[0], 0, "WebView2 migration");
  } else {
    browser = await chromium.launch({
      channel: "chrome",
      args: [
        "--host-resolver-rules=MAP " + host + " 127.0.0.1",
        "--no-proxy-server",
      ],
    });
    for (const [name, path, legacy] of [
      ["Clean", "/admin", false],
      ["Web", "/admin", true],
      ["Admin", "/admin", true],
      ["Windows", "/", true],
      ["Android", "/", true],
    ]) {
      const native = name === "Windows" || name === "Android";
      const ctx = await browser.newContext(
        native
          ? {
              userAgent: "Mozilla/5.0 AlexB/2.7.5 " + name,
              viewport:
                name === "Android"
                  ? { width: 390, height: 840 }
                  : { width: 1400, height: 900 },
            }
          : {},
      );
      // Synthetic expired-on-server cookie left by a previous HTTPS deployment.
      if (legacy)
        await ctx.addCookies([
          {
            name: "alex",
            value: "retired",
            url: "https://" + host + "/",
            secure: true,
            httpOnly: true,
            sameSite: "Lax",
          },
        ]);
      const page = await ctx.newPage();
      page.setDefaultTimeout(6000);
      await page.goto(origin + path);
      assert.equal(await page.evaluate(() => window.isSecureContext), false);
      const admin = path === "/admin";
      const success = admin
        ? page.locator(".console .overview-title")
        : page.getByText("在此开房", { exact: true });
      const alert = page.getByRole("alert");
      await page.locator("[autocomplete=username]").fill("admin");
      await page.locator("[autocomplete=current-password]").fill(password);
      const response = page.waitForResponse(
        (r) => r.url() === origin + "/api/login",
      );
      await page
        .getByRole("button", {
          name: admin ? "进入后台" : "进入大厅",
          exact: true,
        })
        .click();
      assert.equal((await response).status(), 200);
      await success.or(alert).first().waitFor();
      console.log(
        name,
        "login 200",
        (await alert.count()) ? await alert.innerText() : "authenticated",
      );
      assert.equal(await alert.count(), 0, name + " failed after login");
      assert.ok(
        (await ctx.cookies()).some(
          (c) => c.name === "alexb_http_" + port && c.httpOnly && !c.secure,
        ),
      );
      await page.reload();
      await success.waitFor();
      if (admin) await page.getByRole("button", { name: "退出登录" }).click();
      else {
        await page
          .getByRole("button", { name: "我的", exact: true })
          .or(page.locator(".topbar button.person"))
          .filter({ visible: true })
          .first()
          .click();
        await page
          .getByRole("button", { name: "退出登录", exact: true })
          .click();
      }
      await page.locator("[autocomplete=username]").waitFor();
      await page.reload();
      await page.locator("[autocomplete=username]").waitFor();
      assert.ok(
        !(await ctx.cookies()).some((c) => c.name === "alexb_http_" + port),
      );
      if (legacy)
        assert.ok(
          (await ctx.cookies()).some((c) => c.name === "alex" && c.secure),
        );
      console.log(name, "reload + logout OK");
      await ctx.close();
    }
  }
} finally {
  await browser?.close();
  server.kill();
  await exited;
  if (dirname(data) === tmp && basename(data).startsWith("alexb-migration-"))
    rmSync(data, { recursive: true, force: true, maxRetries: 3 });
}
