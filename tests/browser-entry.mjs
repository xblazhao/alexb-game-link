import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import net from "node:net";
import { tmpdir } from "node:os";
const root = path.resolve(".sdk/browser-entry");
fs.mkdirSync(root, { recursive: true });
const screenshots = fs.mkdtempSync(path.join(tmpdir(), "alexb-page-review-"));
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
  for (const file of ["public/promo.html", "docs/index.html"].filter(file => fs.existsSync(file))) {
    const content = fs.readFileSync(file, "utf8");
    if (file === "public/promo.html") assert(!content.includes("43.143.74.162"));
    const download = file === "docs/index.html" ? "http://43.143.74.162:8989/download" : "/download";
    assert.equal((content.match(new RegExp('href="' + download.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"', 'g')) || []).length, 3);
    const admin = file === "docs/index.html" ? "http://43.143.74.162:8989/admin" : "/admin";
    assert(content.includes('<a class="button button-secondary" href="' + admin + '">进入管理后台</a>'));
  }
  await once(p.stdout, "data");
  for (const route of ["/", "/index.html", "/join/example/123456", "/lobby", "/room", "/admin/", "/unknown.html", "/promo.html"]) {
    const res = await fetch(origin + route);
    const html = await res.text();
    assert(html.includes("<small>V1.2</small>"));
    assert(res.headers.get("content-security-policy").includes("sha256-"));
    assert.equal(res.headers.get("vary"), "User-Agent");
  }
  for (const route of ["/", "/join/example/123456"]) {
    const res = await fetch(origin + route, {
      headers: { "User-Agent": "AlexB/1.2 Windows AlexBCap/11" },
    });
    assert((await res.text()).includes('type="module"'));
  }
  browser = await chromium.launch({ channel: "chrome" });
  const web = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  await web.clock.install();
  const errors = [];
  web.on("pageerror", (e) => errors.push(e.message));
  web.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await web.goto(origin);
  await web.getByRole("link", { name: "进入管理后台", exact: true }).waitFor();
  assert.equal((await web.innerText("body")).split(origin + "/").length, 2);
  assert.equal(await web.locator(".site code").innerText(), origin + "/");
  await web.getByRole("button", { name: "暂停场景动画" }).click();
  await web.getByRole("button", { name: "初雪小镇" }).click();
  assert.equal(await web.locator(".scene-name").innerText(), "初雪小镇");
  await web.getByRole("button", { name: "播放场景动画" }).click();
  await web.emulateMedia({ reducedMotion: "reduce" });
  await web.getByRole("button", { name: "播放场景动画" }).waitFor();
  await web.emulateMedia({ reducedMotion: "no-preference" });
  for (const viewport of [
    { width: 1366, height: 900 },
    { width: 820, height: 900 },
    { width: 390, height: 844 },
    { width: 320, height: 740 },
  ]) {
    await web.setViewportSize(viewport);
    await web.goto(origin);
    const entry = web.getByRole("link", { name: "进入管理后台", exact: true });
    assert(await entry.isVisible());
    const bounds = await entry.boundingBox();
    assert(bounds.x >= 0 && bounds.x + bounds.width <= viewport.width);
    await web.screenshot({ path: path.join(screenshots, "宣传页-" + viewport.width + ".png") });
    await entry.click();
    await web.locator("[autocomplete=username]").waitFor();
    assert.equal(new URL(web.url()).pathname, "/admin");
    await web.getByRole("link", { name: "项目介绍", exact: true }).click();
    await entry.waitFor();
  }
  await web.setViewportSize({ width: 1366, height: 900 });
  assert.equal(
    await web.getByRole("button", { name: "创建房间", exact: true }).count(),
    0,
  );
  assert.equal(
    await web.getByRole("button", { name: "联机大厅", exact: true }).count(),
    0,
  );
  await web.getByRole("link", { name: "进入管理后台", exact: true }).click();
  await web.locator("[autocomplete=username]").fill("admin");
  await web.locator("[autocomplete=current-password]").fill(password);
  await web.getByRole("button", { name: "进入后台", exact: true }).click();
  await web.locator(".console").waitFor();
  await web.reload();
  await web.locator(".console").waitFor();
  await web.getByRole("button", { name: "返回项目介绍", exact: true }).click();
  await web.getByRole("link", { name: "进入管理后台", exact: true }).click();
  await web.locator(".console").waitFor();
  await web.getByRole("button", { name: "用户管理", exact: true }).click();
  await web.getByRole("button", { name: "新增用户", exact: true }).click();
  await web.getByLabel("用户名", { exact: true }).fill("cancelled_user");
  await web.getByLabel("登录密码", { exact: true }).fill(password);
  await web.getByLabel("确认密码", { exact: true }).fill(password + "x");
  await web.getByRole("button", { name: "确认新增", exact: true }).click();
  await web.getByRole("alert").filter({ hasText: "两次输入的密码不一致" }).waitFor();
  assert.equal(await web.getByRole("alert").filter({ visible: true }).count(), 1);
  await web.getByRole("button", { name: "关闭", exact: true }).click();
  assert.equal(await web.getByRole("alert").count(), 0);
  await web.getByRole("button", { name: "新增用户", exact: true }).click();
  assert.equal(await web.getByLabel("用户名", { exact: true }).inputValue(), "");
  await web.getByLabel("用户名", { exact: true }).fill("managed_user");
  await web.getByLabel("昵称", { exact: true }).fill("后台新增用户");
  await web.getByLabel("登录密码", { exact: true }).fill(password);
  await web.getByLabel("确认密码", { exact: true }).fill(password);
  await web.getByRole("button", { name: "确认新增", exact: true }).click();
  const row = web.locator(".user-row").filter({ hasText: "@managed_user" });
  await row.waitFor();
  const ordinary = await browser.newPage();
  await ordinary.goto(origin + "/admin");
  await ordinary.locator("[autocomplete=username]").fill("managed_user");
  await ordinary.locator("[autocomplete=current-password]").fill(password);
  await ordinary.getByRole("button", { name: "进入后台", exact: true }).click();
  await ordinary.getByRole("alert").filter({ hasText: "当前账号没有管理权限，请使用管理员账号登录" }).waitFor();
  assert.equal(new URL(ordinary.url()).pathname, "/admin");
  const loggedOut = await ordinary.request.post(origin + "/api/config", { data: {} });
  assert.equal((await loggedOut.json()).logged, false);
  await ordinary.locator("[autocomplete=username]").fill("admin");
  await ordinary.locator("[autocomplete=current-password]").fill(password);
  await ordinary.getByRole("button", { name: "进入后台", exact: true }).click();
  await ordinary.locator(".console").waitFor();
  await ordinary.close();
  const self = web.locator(".user-row").filter({ hasText: "@admin" });
  assert(await self.getByRole("button", { name: "当前账号", exact: true }).isDisabled());
  const userLogin = await fetch(origin + "/api/login", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "managed_user", password }),
  });
  assert.equal(userLogin.status, 200);
  let userCookie = userLogin.headers.get("set-cookie").split(";")[0];
  const post = async (action, body, cookie = userCookie) => fetch(origin + "/api/" + action, {
    method: "POST", headers: { "Content-Type": "application/json", cookie },
    body: JSON.stringify(body),
  });
  assert.equal((await post("admin", { op: "createUser", name: "intruder", password })).status, 403);
  assert.equal((await post("admin", { op: "deleteUser", id: 1, confirmName: "admin" })).status, 403);
  const userId = (await (await post("state", {})).json()).me.id;
  const adminCookie = (await web.context().cookies()).map(c => c.name + "=" + c.value).join("; ");
  assert.equal((await post("admin", { op: "createUser", name: "MANAGED_USER", password }, adminCookie)).status, 400);
  assert.equal((await post("admin", { op: "createUser", name: "bad name", password }, adminCookie)).status, 400);
  assert.equal((await post("admin", { op: "createUser", name: "shortpass", password: "123" }, adminCookie)).status, 400);
  assert.equal((await post("admin", { op: "deleteUser", id: 1, confirmName: "admin" }, adminCookie)).status, 400);
  assert.equal((await post("admin", { op: "deleteUser", id: userId, confirmName: "wrong" }, adminCookie)).status, 400);
  await post("create", { game: "测试", mode: "地址", cap: 2, port: 7777, protocol: "TCP", listed: true });
  const createdRoom = (await (await post("state", {})).json()).room;
  await post("admin", { op: "role", id: userId, admin: true }, adminCookie);
  const renewed = await post("login", { name: "managed_user", password });
  userCookie = renewed.headers.get("set-cookie").split(";")[0];
  const invites = await (await post("admin", { op: "generate", count: 2 })).json();
  const registered = await post("register", { name: "invited_friend", password, invite: invites.codes[0] });
  assert.equal(registered.status, 200);
  const friendCookie = registered.headers.get("set-cookie").split(";")[0];
  await row.getByRole("button", { name: "注销账号", exact: true }).click();
  await web.getByLabel("输入用户名确认", { exact: true }).fill("managed_user");
  await web.getByRole("button", { name: "确认注销", exact: true }).click();
  await row.waitFor({ state: "detached" });
  assert.equal((await post("state", {})).status, 401);
  assert.equal((await post("login", { name: "managed_user", password })).status, 400);
  assert.equal((await post("preview", { code: createdRoom.code }, adminCookie)).status, 400);
  assert.equal((await post("state", {}, friendCookie)).status, 200);
  const records = await (await post("admin", { op: "invitations", filter: 0 }, adminCookie)).json();
  assert.equal(records.items.some(i => invites.ids.includes(i.id)), false);
  const friendId = (await (await post("state", {}, friendCookie)).json()).me.id;
  await post("admin", { op: "deleteUser", id: friendId, confirmName: "invited_friend" }, adminCookie);
  let releaseSave;
  const saveReleased = new Promise(resolve => { releaseSave = resolve; });
  await web.route("**/api/admin", async route => {
    if (route.request().postDataJSON()?.op === "presetSave") {
      await saveReleased;
    }
    await route.continue();
  });
  await web.getByRole("button", { name: "游戏预设", exact: true }).click();
  await web.getByRole("button", { name: "新增预设", exact: true }).click();
  await web.getByLabel("游戏名称", { exact: true }).fill("页面回归预设");
  const polls = [];
  const record = request => {
    if (request.url() === origin + "/api/admin" && !request.postDataJSON()?.op) polls.push(request);
  };
  web.on("request", record);
  await web.clock.runFor(10050);
  assert.equal(polls.length, 0, "暂停弹窗编辑期间的后台轮询");
  await Promise.all([
    web.waitForRequest(request => request.url() === origin + "/api/admin" && request.postDataJSON()?.op === "presetSave"),
    web.getByRole("button", { name: "保存预设", exact: true }).click(),
  ]);
  await web.getByRole("button", { name: "关闭", exact: true }).click();
  await web.getByRole("heading", { name: "新增游戏预设", exact: true }).waitFor();
  releaseSave();
  await web.locator("dialog").waitFor({ state: "detached" });
  await web.locator(".preset-row").filter({ hasText: "页面回归预设" }).waitFor();
  await Promise.all([
    web.waitForRequest(request => request.url() === origin + "/api/admin" && !request.postDataJSON()?.op),
    web.clock.runFor(10050),
  ]);
  assert(polls.length > 0, "关闭弹窗后恢复后台刷新");
  web.off("request", record);
  await web.unroute("**/api/admin");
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
  await web.goto(origin + "/download");
  await web.getByRole("heading", { name: "下载客户端", exact: false }).waitFor();
  await web.getByRole("link", { name: "管理后台", exact: true }).click();
  await web.locator(".console").waitFor();
  for (const viewport of [{ width: 820, height: 900 }, { width: 390, height: 844 }, { width: 320, height: 740 }]) {
    await web.setViewportSize(viewport);
    const exit = web.getByRole("button", { name: "退出登录", exact: true });
    assert(await exit.isVisible());
    const bounds = await exit.boundingBox();
    assert(bounds.x >= 0 && bounds.x + bounds.width <= viewport.width, "窄屏退出按钮可点击");
    for (const label of ["概览", "玩家管理", "频道房间", "邀请码管理", "游戏预设", "角色管理", "用户管理"]) {
      await web.getByRole("button", { name: label, exact: true }).click();
      await web.locator(".dash-head").getByText(label, { exact: false }).waitFor();
      assert.equal(await web.locator("dialog[open]").count(), 0);
    }
    await web.evaluate(() => {
      for (const animation of document.getAnimations()) {
        if (Number.isFinite(animation.effect?.getComputedTiming().endTime)) animation.finish();
      }
    });
    assert(await web.getByRole("heading", { name: "用户管理", exact: false }).isVisible());
    assert.equal(await web.getByRole("button", { name: "当前账号", exact: true }).count(), 1);
    await web.screenshot({ path: path.join(screenshots, "用户管理-" + viewport.width + ".png"), fullPage: true });
  }
  await web.getByRole("button", { name: "退出登录", exact: true }).click();
  await web.locator("[autocomplete=username]").waitFor();
  assert(new URL(web.url()).pathname === "/admin");
  assert.equal(await web.getByRole("button", { name: "玩家登录", exact: true }).count(), 0);
  await web.getByRole("button", { name: "下载客户端", exact: true }).click();
  await web.reload();
  await web.getByRole("heading", { name: "下载客户端", exact: false }).waitFor();
  await web.evaluate(() => {
    for (const animation of document.getAnimations()) {
      if (Number.isFinite(animation.effect?.getComputedTiming().endTime)) animation.finish();
    }
  });
  await web.screenshot({ path: path.join(screenshots, "下载页-320.png"), fullPage: true });
  assert.equal(new URL(web.url()).pathname, "/download");
  assert.equal(await web.getByRole("button", { name: /返回登录|联机大厅|我的/ }).count(), 0);
  assert((await web.innerText("body")).includes("V1.2"));
  await web.getByRole("link", { name: "项目介绍", exact: true }).click();
  await web.getByRole("link", { name: "进入管理后台", exact: true }).waitFor();
  const app = await browser.newPage({
    userAgent: "AlexB/1.2 Windows AlexBCap/11",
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
    "PASS browser promotion, hashed CSP, native root/invitation, admin preset rules, admin logout, V1.2 downloads",
  );
  console.log("页面截图 " + screenshots);
} finally {
  await browser?.close();
  p.kill();
  await once(p, "exit");
}
