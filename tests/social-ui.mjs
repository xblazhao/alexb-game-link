import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";

const dir = mkdtempSync(join(tmpdir(), "alexb-social-ui-"));
const evidence = process.env.ALEXB_SOCIAL_EVIDENCE || dir;
mkdirSync(evidence, { recursive: true });
const probe = createServer().listen(0, "127.0.0.1");
await once(probe, "listening");
const port = probe.address().port;
await new Promise((resolve) => probe.close(resolve));
const base = `http://127.0.0.1:${port}`;
const password = randomUUID();
const proc = spawn(process.execPath, ["server.mjs"], {
  windowsHide: true,
  env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), ORIGIN: base,
    DATA: dir, ADMIN_PASSWORD: password, ALEXB_HUB: "" },
  stdio: ["ignore", "pipe", "inherit"],
});
let browser;
try {
  await once(proc.stdout, "data");
  const client = () => {
    let cookie = "";
    return async (action, body = {}) => {
      const response = await fetch(base + "/api/" + action, {
        method: "POST", headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify(body),
      });
      if (response.headers.has("set-cookie")) cookie = response.headers.get("set-cookie").split(";")[0];
      const value = await response.json();
      assert.equal(response.status, 200, `${action} ${JSON.stringify(value)}`);
      return value;
    };
  };
  const admin = client(), a = client(), b = client();
  await admin("login", { name: "admin", password });
  const { codes } = await admin("admin", { op: "generate", count: 2 });
  await a("register", { name: "ui_alpha", password, invite: codes[0] });
  await b("register", { name: "ui_beta", password, invite: codes[1] });
  const aid = (await a("state")).me.id;
  const bid = (await b("state")).me.id;
  await a("social", { op: "request", user: bid });
  await b("social", { op: "respond", user: aid, accept: true });

  browser = await chromium.launch({ channel: "chrome" });
  const desktop = await browser.newPage({
    userAgent: "Mozilla/5.0 AlexB/1.3 Windows AlexBCap/11",
    viewport: { width: 1440, height: 940 },
  });
  const mobile = await browser.newPage({
    userAgent: "Mozilla/5.0 AlexB/1.3 Android AlexBCap/11",
    viewport: { width: 390, height: 844 },
    isMobile: true,
    deviceScaleFactor: 1,
  });
  desktop.setDefaultTimeout(12000);
  mobile.setDefaultTimeout(12000);
  for (const [page, name] of [[desktop,"ui_alpha"],[mobile,"ui_beta"]]) {
    await page.goto(base);
    await page.locator("[autocomplete=username]").fill(name);
    await page.locator("[autocomplete=current-password]").fill(password);
    await page.getByRole("button", { name: "进入大厅", exact: true }).click();
    await page.getByRole("button", { name: /好友/ }).first().waitFor();
    await page.getByRole("button", { name: /好友/ }).first().click();
    await page.getByRole("heading", { name: /好友与消息/ }).waitFor();
  }
  await desktop.getByRole("tab", { name: /好友/ }).click();
  await desktop.locator(".privacy-settings summary").click();
  await desktop.locator(".privacy-settings select").nth(0).selectOption("closed");
  await desktop.locator(".privacy-settings select").nth(1).selectOption("hidden");
  await desktop.getByRole("button", { name: "保存隐私设置", exact: true }).click();
  await desktop.getByText("隐私设置已保存", { exact: true }).waitFor();
  const privacy = await desktop.evaluate(async () => (await (await fetch("/api/social", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "state" }),
  })).json()).preferences);
  assert.deepEqual(privacy, { requestPolicy: "closed", presenceVisibility: "hidden" });
  await desktop.getByRole("tab", { name: /好友/ }).click();
  await desktop.getByRole("button", { name: /ui_beta/ }).click();
  await desktop.getByLabel("发送消息", { exact: true }).fill("桌面消息到手机");
  await desktop.getByRole("button", { name: "发送", exact: true }).click();
  await mobile.getByRole("tab", { name: /消息/ }).click();
  await mobile.locator(".social-row").filter({ hasText: "ui_alpha" }).click();
  await mobile.getByText("桌面消息到手机", { exact: true }).waitFor();

  const picture = await desktop.evaluate(() => {
    const canvas = document.createElement("canvas"); canvas.width = 32; canvas.height = 24;
    const context = canvas.getContext("2d"); context.fillStyle = "#c1fa61"; context.fillRect(0,0,32,24);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await desktop.locator(".compose-tools input[type=file]").setInputFiles({ name: "party.png", mimeType: "image/png", buffer: Buffer.from(picture,"base64") });
  await desktop.getByAltText("待发送图片").waitFor();
  await desktop.getByLabel("发送消息", { exact: true }).fill("今晚开一局");
  await desktop.getByRole("button", { name: "发送", exact: true }).click();
  await mobile.getByText("今晚开一局", { exact: true }).waitFor();
  await mobile.locator(".social-image img").waitFor();

  await desktop.getByRole("tab", { name: "群组", exact: true }).click();
  await desktop.getByRole("button", { name: "新建群组", exact: true }).first().click();
  await desktop.getByPlaceholder("例如：周五晚上一起玩").fill("双端联机群");
  await desktop.locator(".member-choice").filter({ hasText: "ui_beta" }).click();
  await desktop.getByRole("button", { name: "创建群组", exact: true }).last().click();
  await desktop.getByRole("heading", { name: "双端联机群", exact: true }).waitFor();
  await desktop.getByLabel("群组设置", { exact: true }).click();
  await desktop.getByRole("button", { name: "修改群名称", exact: true }).click();
  await desktop.locator(".social-form-label input").fill("双端联机计划");
  await desktop.getByRole("button", { name: "保存名称", exact: true }).click();
  await desktop.getByRole("heading", { name: "双端联机计划", exact: true }).waitFor();
  await desktop.getByLabel("发送消息", { exact: true }).fill("群消息在手机上也能收到");
  await desktop.getByRole("button", { name: "发送", exact: true }).click();
  await mobile.getByLabel("返回消息列表").click();
  await mobile.getByRole("tab", { name: "群组", exact: true }).click();
  await mobile.locator(".social-row").filter({ hasText: "双端联机计划" }).click();
  await mobile.getByText("群消息在手机上也能收到", { exact: true }).waitFor();

  await a("create", { title: "从聊天邀请测试", game: "社交测试", mode: "地址", port: 27777, protocol: "TCP", listed: false, cap: 4 });
  await desktop.getByRole("button", { name: "联机大厅", exact: true }).click();
  await desktop.getByRole("button", { name: "回到房间", exact: true }).waitFor();
  await desktop.getByRole("button", { name: "回到房间", exact: true }).click();
  await desktop.getByRole("button", { name: "好友与消息", exact: true }).click();
  await desktop.getByRole("button", { name: "邀请进当前房间", exact: true }).waitFor();
  await desktop.getByRole("button", { name: "邀请进当前房间", exact: true }).click();
  await mobile.getByRole("button", { name: "查看并加入", exact: true }).waitFor();
  await mobile.getByRole("button", { name: "查看并加入", exact: true }).click();
  await mobile.getByRole("button", { name: "确认加入", exact: true }).waitFor();
  await desktop.getByLabel("群组设置", { exact: true }).click();
  await desktop.getByRole("button", { name: "解散群组", exact: true }).first().click();
  await desktop.getByRole("heading", { name: "解散群组？", exact: true }).waitFor();
  await desktop.getByRole("button", { name: "解散群组", exact: true }).last().click();
  await desktop.getByRole("tab", { name: "群组", exact: true }).click();
  await desktop.getByText("创建一个群组", { exact: true }).waitFor();

  assert(await desktop.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await desktop.screenshot({ path: join(evidence, "desktop-social.png"), fullPage: true });
  await mobile.screenshot({ path: join(evidence, "android-social.png"), fullPage: true });
  console.log(`PASS Windows/Android V1.3 social screens: text, compressed images, group messages, responsive width; screenshots ${evidence}`);
} finally {
  if (browser) await browser.close();
  proc.kill();
  await once(proc, "exit").catch(() => {});
  rmSync(dir, { recursive: true, force: true });
}
