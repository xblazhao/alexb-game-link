import assert from "node:assert/strict";
import { chromium } from "playwright";
import { join } from "node:path";

const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({userAgent:"Mozilla/5.0 AlexB/1.0 Windows AlexBCap/11"});
  page.setDefaultTimeout(5000);
  let loginCount = 0;
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/login") {
      loginCount++;
      await route.fulfill(
        loginCount === 1
          ? {
              status: 200,
              contentType: "application/json",
              body: "{}",
            }
          : {
              status: 200,
              contentType: "application/json",
              headers: {
                "set-cookie":
                  "alexb_http_24741=" +
                  "a".repeat(48) +
                  "; Path=/; HttpOnly; SameSite=Lax",
              },
              body: "{}",
            },
      );
      return;
    }
    if (url.pathname === "/api/config") {
      const logged = /(?:^|;\s*)alexb_http_24741=a{48}(?:;|$)/.test(
        route.request().headers().cookie || "",
      );
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          logged,
          relay: true,
          invite: true,
          publicOrigin: url.origin,
          version: "2.7.6",
        }),
      });
      return;
    }
    if (url.pathname === "/api/state") {
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          me: { id: 1, name: "test_user", nick: "测试玩家", admin: 0 },
          room: null,
          rooms: [],
        }),
      });
      return;
    }
    if (url.pathname.startsWith("/api/")) {
      await route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({ error: "请重新登录" }),
      });
      return;
    }
    const path = url.pathname === "/" ? "/index.html" : url.pathname;
    await route.fulfill({ path: join(process.cwd(), "dist", path) });
  });
  await page.goto("http://127.0.0.1:24741/");
  await page.locator("[autocomplete=username]").fill("test_user");
  const password = page.locator("[autocomplete=current-password]");
  await password.fill("incorrect-password");
  await page.getByRole("button", { name: "进入大厅" }).click();
  await page.getByRole("alert").getByText("登录会话未建立").waitFor();
  assert.equal(await password.inputValue(), "incorrect-password");
  assert.equal(
    await page.getByRole("heading", { name: /欢迎回来/ }).count(),
    1,
  );
  await password.fill("correct-password");
  assert.equal(await page.getByRole("alert").count(), 0);
  await page.getByRole("button", { name: "进入大厅" }).click();
  await page.getByText("在此开房", { exact: true }).waitFor();
  assert.equal(await page.getByRole("alert").count(), 0);
  console.log("Login session guard passed");
} finally {
  await browser.close();
}
