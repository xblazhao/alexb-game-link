import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import net from "node:net";
const root = path.resolve(".sdk/browser-entry");
fs.mkdirSync(root, { recursive: true });
const data = fs.mkdtempSync(root + "/web-"),
  password = randomUUID();
const listener = net.createServer().listen(0, "127.0.0.1");
await once(listener, "listening");
const port = listener.address().port;
await new Promise((done) => listener.close(done));
const origin = "http://127.0.0.1:" + port;
const p = spawn(process.execPath, ["server.mjs"], {
  windowsHide: true,
  stdio: ["ignore", "pipe", "inherit"],
  env: {
    ...process.env,
    HOST: "127.0.0.1",
    PORT: String(port),
    ORIGIN: origin,
    DATA: data,
    ADMIN_PASSWORD: password,
    ALEXB_HUB: "",
  },
});
let browser;
try {
  await once(p.stdout, "data");
  for (const route of ["/", "/index.html", "/join/example/123456"]) {
    const res = await fetch(origin + route);
    const html = await res.text();
    assert(html.includes("<small>V1.0</small>"));
    assert(res.headers.get("content-security-policy").includes("sha256-"));
    assert.equal(res.headers.get("vary"), "User-Agent");
  }
  for (const route of ["/", "/join/example/123456"]) {
    const res = await fetch(origin + route, {
      headers: { "User-Agent": "AlexB/1.0 Windows AlexBCap/11" },
    });
    assert((await res.text()).includes('type="module"'));
  }
  browser = await chromium.launch({ channel: "chrome" });
  const web = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  const errors = [];
  web.on("pageerror", (e) => errors.push(e.message));
  web.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await web.goto(origin);
  await web.getByRole("link", { name: "管理后台", exact: true }).waitFor();
  assert.equal(
    await web.getByRole("button", { name: "创建房间", exact: true }).count(),
    0,
  );
  assert.equal(
    await web.getByRole("button", { name: "联机大厅", exact: true }).count(),
    0,
  );
  await web.screenshot({ path: root + "/宣传页.png", fullPage: true });
  await web.getByRole("link", { name: "管理后台", exact: true }).click();
  await web.locator("[autocomplete=username]").fill("admin");
  await web.locator("[autocomplete=current-password]").fill(password);
  await web.getByRole("button", { name: "进入后台", exact: true }).click();
  await web.locator(".console").waitFor();
  await web.getByRole("button", { name: "游戏预设", exact: true }).click();
  const edit = web.locator(".preset-row").filter({ hasText: "铁锈战争" });
  await edit.getByRole("button", { name: "编辑", exact: true }).click();
  await web.locator("dialog summary").click();
  const options = await web
    .locator("dialog .lan-settings option")
    .allTextContents();
  assert(options.some((x) => x.includes("铁锈战争")));
  await web.getByRole("button", { name: "关闭", exact: true }).click();
  assert.equal(
    await web
      .getByRole("button", { name: "返回项目介绍", exact: true })
      .count(),
    1,
  );
  await web.getByRole("button", { name: "退出登录", exact: true }).click();
  await web.locator("[autocomplete=username]").waitFor();
  assert(new URL(web.url()).pathname === "/admin");
  await web.goto(origin + "/download");
  assert((await web.innerText("body")).includes("V1.0"));
  const app = await browser.newPage({
    userAgent: "AlexB/1.0 Windows AlexBCap/11",
  });
  await app.goto(origin);
  await app.locator("[autocomplete=username]").fill("admin");
  await app.locator("[autocomplete=current-password]").fill(password);
  await app.getByRole("button", { name: "进入大厅", exact: true }).click();
  await app.getByRole("button", { name: "在此开房", exact: true }).click();
  await app.locator(".lan-settings summary").click();
  assert.deepEqual(
    await app
      .locator(".lan-settings option")
      .allTextContents()
      .then((a) => a.map((s) => s.trim())),
    ["自动适配", "通用查询与应答", "主机定期公告", "仅按地址加入"],
  );
  await app
    .getByText("非系统预设游戏搜房端口需自行配置", { exact: true })
    .waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "PASS browser promotion, hashed CSP, native root/invitation, admin preset rules, admin logout, V1.0 downloads",
  );
} finally {
  await browser?.close();
  p.kill();
  await once(p, "exit");
}
