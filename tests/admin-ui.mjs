// From the project root: npm run build, then node tests/admin-ui.mjs.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { makeCodes } from "./invites.mjs";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../", import.meta.url));
assert.ok(existsSync(join(root, "dist/index.html")), "请先执行 npm run build");
const host = "127.0.0.1";
const portProbe = createServer().listen(0, host);
await once(portProbe, "listening");
const port = portProbe.address().port;
await new Promise((done) => portProbe.close(done));
const url = "http://" + host + ":" + port;
const tempRoot = resolve(tmpdir());
const data = mkdtempSync(join(tempRoot, "alexb-admin-ui-"));
const adminPassword = randomUUID();
const invite = randomUUID().slice(0, 12);
const proc = spawn(process.execPath, ["server.mjs"], {
  cwd: root,
  env: {
    ...process.env,
    HOST: host,
    PORT: String(port),
    DATA: data,
    ORIGIN: "",
    INVITE: invite,
    ADMIN_PASSWORD: adminPassword,
  },
  stdio: ["ignore", "pipe", "inherit"],
});
const exited = once(proc, "exit");
let browser;
try {
  await Promise.race([
    once(proc.stdout, "data", { signal: AbortSignal.timeout(15000) }),
    exited.then(() => {
      throw Error("测试服务启动失败");
    }),
  ]);
  browser = await chromium.launch({ channel: "chrome" });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 960 },
  });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));

  // Each player context owns its session. None uses the administrator cookie.
  async function device() {
    const { request } = await browser.newContext({ baseURL: url });
    return async (action, data = {}, expected = 200) => {
      const response = await request.post("/api/" + action, { data });
      assert.equal(response.status(), expected, "API " + action);
      return response.json();
    };
  }
  const [phone, pc, other] = await Promise.all([device(), device(), device()]);
  const player = { name: "match_host", nick: "小林", password: randomUUID() };
  const codes = await makeCodes(url, adminPassword);
  await phone("register", { ...player, invite: codes.pop() });
  await pc("login", player);
  await other("register", {
    name: "guest",
    nick: "小周",
    password: randomUUID(),
    invite: codes.pop(),
  });
  const room = {
    title: "周末冒险测试",
    game: "泰拉瑞亚",
    version: "1.4",
    mode: "地址",
    info: "private.example.com",
    port: 7777,
    protocol: "TCP",
    roomPassword: "private-room",
    cap: 4,
    listed: true,
  };
  await phone("create", room);
  await other("create", { ...room, title: "好友私房测试", listed: false });

  const button = (name) => page.getByRole("button", { name, exact: true });
  const click = (name) => button(name).click();
  const close = page.locator('button[aria-label="关闭"]:visible').first();
  const search = page.getByPlaceholder("搜索用户名或昵称");
  async function openPlayer() {
    if (await close.isVisible()) await close.click();
    await search.fill(player.name);
    await click("管理");
    await close.waitFor();
  }
  // Wait for the specific mutation, ignoring periodic dashboard refreshes.
  async function action(label, op, confirm = false) {
    const [response] = await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url() === url + "/api/admin" &&
          res.request().postDataJSON()?.op === op,
      ),
      (async () => {
        if (op === "remove") await button(label).first().click();
        else await click(label);
        if (confirm) await click("确认");
      })(),
    ]);
    assert.equal(response.status(), 200, label);
    return response.json();
  }

  await page.goto(url + "/admin");
  await page.locator("[autocomplete=username]").fill("admin");
  await page.locator("[type=password]").fill(adminPassword);
  await click("进入后台");
  await click("频道房间");
  await page.getByText(room.title).first().waitFor();
  await page.getByText("好友私房测试", { exact: false }).waitFor();
  assert.equal(await page.getByText(room.roomPassword).count(), 0);
  assert.equal(await page.getByText(room.info).count(), 0);
  const privateSwitch = page.getByRole("switch", { name: /强制关闭「好友私房测试」/ });
  await privateSwitch.click();
  await click("取消");
  assert.ok((await other("state")).room);
  await privateSwitch.click();
  await click("确认关闭");
  await privateSwitch.waitFor({ state: "detached" });
  assert.equal((await other("state")).room, null);
  assert.equal((await phone("state")).room.title, room.title);

  await click("玩家管理");
  await page.getByRole("columnheader", { name: "大厅在线" }).waitFor();
  await page.getByRole("columnheader", { name: "专网在线" }).waitFor();
  await search.fill(player.nick);
  await button("管理").waitFor();
  await openPlayer();
  const remaining = await action("移除", "remove", true);
  assert.equal(remaining.length, 1);
  const devices = await Promise.all([phone("config"), pc("config")]);
  assert.equal(devices.filter((x) => x.logged).length, 1);
  await openPlayer();
  await action("撤销全部设备", "revoke", true);
  await phone("state", {}, 401);
  await pc("state", {}, 401);
  await other("state");

  await openPlayer();
  const { reset } = await action("生成重置码", "issue");
  await page.locator("code").filter({ hasText: reset }).waitFor();
  player.password = randomUUID();
  await phone("reset", { ...player, reset });
  await pc("reset", { ...player, reset }, 400);
  await openPlayer();
  await action("停用账号", "disable", true);
  await phone("state", {}, 401);
  await pc("login", player, 400);
  await openPlayer();
  await action("启用账号", "enable", true);
  await pc("login", player);
  assert.equal((await pc("state")).room, null);

  if (await close.isVisible()) await close.click();
  await click("邀请码管理");
  const nextInvite = (await action("生成邀请码", "generate")).codes[0];
  await page.getByText(nextInvite).waitFor();
  const guest = await device();
  const signup = { name: "newguest", password: randomUUID() };
  await guest("register", { ...signup, invite }, 400);
  await guest("register", { ...signup, invite: nextInvite });
  await other("state");
  await click("角色管理");
  await search.fill("newguest");
  await click("设为管理员");
  await action("确认更改", "role");
  await guest("state", {}, 401);
  await guest("login", signup);
  await guest("admin");
  await click("改为用户");
  await action("确认更改", "role");
  await guest("state", {}, 401);
  await guest("login", signup);
  await guest("admin", {}, 403);
  await click("游戏预设");
  await click("新增预设");
  await page.getByLabel("游戏名称").fill("星际联机");
  await page.getByLabel("默认端口").fill("45896");
  await page.getByLabel("协议").selectOption("UDP");
  await page.locator("dialog summary").click();
  await page.getByLabel("搜房方式").selectOption("query");
  await page.getByLabel("组播地址").fill("239.18.27.9");
  await page.getByLabel("UDP 发现端口").fill("20014");
  await action("保存预设", "presetSave");
  const preset = page.locator(".preset-row").filter({ hasText: "星际联机" });
  await preset.getByText(/45896/).waitFor();
  const item = (await guest("presets")).find((p) => p.name === "星际联机");
  assert.equal(item.protocol, "UDP");
  assert.deepEqual(item.lan,{mode:"query",group:"239.18.27.9",port:20014});
  await guest("admin", { op: "presetDelete", id: item.id }, 403);
  await preset.getByText("编辑").click();
  await page.getByLabel("默认端口").fill("34777");
  await action("保存预设", "presetSave");
  await preset.getByText(/34777/).waitFor();
  await click("删除星际联机");
  await action("确认删除", "presetDelete");
  assert.equal(
    (await guest("presets")).some((p) => p.id === item.id),
    false,
  );
  await click("概览");
  assert.deepEqual(errors, []);
  console.log("Admin UI passed");
} finally {
  await browser?.close();
  if (proc.exitCode === null) proc.kill();
  await exited;
  if (
    dirname(data) === tempRoot &&
    basename(data).startsWith("alexb-admin-ui-")
  )
    rmSync(data, { recursive: true, force: true, maxRetries: 3 });
}
