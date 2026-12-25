// Real HTTP, isolated SQLite and independent Chrome profiles. Never start the production relay.
import { chromium } from "playwright";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtempSync, copyFileSync, cpSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { once } from "node:events";
import { createServer } from "node:net";
import assert from "node:assert/strict";
import { makeCodes } from "./invites.mjs";

const temp = mkdtempSync(join(tmpdir(), "alexb-ui-lifecycle-"));
const password = randomUUID();
const socket = createServer().listen(0, "127.0.0.1");
await once(socket, "listening");
const port = socket.address().port;
await new Promise((done) => socket.close(done));
const url = "http://127.0.0.1:" + port;
const issues = [];
let browser, proc;
async function actor(width) {
  const page = await browser.newPage({
    userAgent: "Mozilla/5.0 AlexB/1.0 Windows AlexBCap/11",
    baseURL: url,
    viewport: { width, height: width > 800 ? 900 : 800 },
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(7500);
  page.on("pageerror", (err) => issues.push(err.message));
  page.on("console", (msg) => {
    if (
      ["warning", "error"].includes(msg.type()) &&
      !/^Failed to load resource/.test(msg.text())
    )
      issues.push(msg.text());
  });
  return page;
}
const button = (p, name) => p.getByRole("button", { name, exact: true });
const click = (p, name) => button(p, name).click();
async function call(p, action, data = {}) {
  const r = await p.request.post("/api/" + action, { data });
  assert(r.ok(), await r.text());
  return r.json();
}
async function capture(p, name) {
  assert.equal(await p.title(), "AlexB 对战平台");
  assert.equal(await p.locator("vite-error-overlay").count(), 0);
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  assert((await p.locator("body").innerText()).includes("AlexB"));
  if (process.env.ALEXB_UI_EVIDENCE) {
    mkdirSync(process.env.ALEXB_UI_EVIDENCE, { recursive: true });
    await p.screenshot({
      path: join(process.env.ALEXB_UI_EVIDENCE, name + ".png"),
      fullPage: false,
    });
  }
}
try {
  copyFileSync("schema.sql", join(temp, "schema.sql"));
  cpSync(resolve(process.env.ALEXB_UI_DIST || "dist"), join(temp, "dist"), {
    recursive: true,
  });
  proc = spawn(process.execPath, [resolve("server.mjs")], {
    cwd: temp,
    env: {
      ...process.env,
      ALEXB_HUB: "",
      ORIGIN: "",
      HOST: "127.0.0.1",
      PORT: String(port),
      DATA: join(temp, "data"),
      ADMIN_PASSWORD: password,
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  await Promise.race([
    once(proc.stdout, "data", { signal: AbortSignal.timeout(10000) }),
    once(proc, "exit").then(() => {
      throw Error("Test server exited during startup");
    }),
  ]);
  browser = await chromium.launch({ channel: "chrome" });
  const codes = await makeCodes(url, password);
  const host = await actor(1366),
    competitor = await actor(375),
    player = await actor(320);
  await call(host, "register", {
    name: "party_host",
    nick: "小林",
    password,
    invite: codes.pop(),
  });
  await call(competitor, "register", {
    name: "competitor",
    password,
    invite: codes.pop(),
  });
  const form = {
    game: "自定义游戏",
    version: "",
    title: "私房邀请",
    mode: "地址",
    info: "private.example.com",
    port: 19132,
    protocol: "UDP",
    cap: 2,
    listed: false,
  };
  await call(host, "create", form);
  const { id, code } = (await call(host, "state")).room;
  await call(competitor, "join", { id, code });
  await player.goto("/join/" + id + "/" + code);
  await click(player, "注册");
  await player.locator("[autocomplete='username']").fill("alice");
  await player.getByPlaceholder("默认使用用户名").fill("青山");
  await player.locator("#pw").fill(password);
  await player.getByPlaceholder("再次输入密码").fill(password);
  await player.getByPlaceholder("向管理员获取，限注册一次").fill(codes.pop());
  await click(player, "注册并进入大厅");
  await button(player, "已满").waitFor();
  assert(await button(player, "已满").isDisabled());
  assert(!(await player.locator("body").innerText()).includes(form.info));
  await call(competitor, "leave", { id });
  await button(player, "确认加入").waitFor();
  await capture(player, "invite-reopened");
  await click(player, "确认加入");
  await player.locator(".roster").waitFor();
  assert.equal((await call(host, "state")).room.total, 2);
  console.log("Invitation → registration → full → seat released → joined OK");
  await click(player, "退出房间");
  await click(player, "确认");
  await player.locator(".channel").waitFor();
  assert.equal(await player.getByText("房间已结束").count(), 0);
  assert.equal((await call(host, "state")).room.total, 1);
  await player.goto("/join/" + id + "/" + code);
  await button(player, "确认加入").waitFor();
  await call(host, "leave", { id });
  await player.locator(".channel").waitFor();
  assert.equal((await call(player, "state")).room, null);
  console.log("Leave as member, invitation invalidation OK");
  await host.goto("/");
  await host.locator(".channel").waitFor();
  await click(host, "创建房间");
  await host.getByLabel("房间名").fill("生存局");
  await host
    .locator(".sheet select")
    .first()
    .selectOption({ label: "自定义游戏" });
  await host.getByPlaceholder("输入游戏名称").fill("测试游戏");
  await host.getByRole("spinbutton").fill("20999");
  await host.getByLabel("协议").selectOption("UDP");
  await click(host, "创建并进入");
  await host.locator(".roster").waitFor();
  await capture(host, "custom-host");
  const second = (await call(host, "state")).room;
  assert.equal(second.port, 20999);
  assert.equal(second.protocol, "UDP");
  assert.equal(second.info, "127.0.0.1");
  assert.equal(second.game, "测试游戏");
  await click(host, "解散房间");
  await host.getByRole("dialog").waitFor();
  await call(host, "leave", { id: second.id });
  await call(host, "create", { ...form, title: "新房间" });
  await host.getByRole("heading", { name: "新房间" }).waitFor();
  assert.equal(
    await host.getByRole("dialog").count(),
    0,
    "Old confirmation applied to a different room",
  );
  console.log("Custom game inputs, concurrent room replacement OK");
  await click(player, "青山");
  await player.locator(".device").waitFor();
  await player.getByLabel("昵称").fill("新昵称");
  await click(player, "保存昵称");
  await player.getByRole("heading", { name: "新昵称" }).waitFor();
  await player.getByLabel("原密码").fill(password);
  await player.getByLabel("新密码").fill(password + "a");
  await click(player, "修改密码");
  await player.getByText("密码已修改，其他设备已退出").waitFor();
  await click(player, "退出登录");
  await player.locator("#pw").waitFor();
  await player.locator("[autocomplete='username']").fill("alice");
  await player.locator("#pw").fill(password + "a");
  await click(player, "进入大厅");
  await button(player, "新昵称").waitFor();
  await capture(player, "account");
  console.log("Account edited in narrow viewport and re-login OK");
  const admin = await actor(320);
  await admin.goto("/admin");
  await admin.locator("[autocomplete='username']").fill("admin");
  await admin.locator("#pw").fill(password);
  await click(admin, "进入后台");
  await click(admin, "邀请码管理");
  await admin.getByLabel("生成数量").fill("21");
  await click(admin, "生成邀请码");
  await admin.locator(".codes code").nth(20).waitFor();
  await button(admin, "下一页").waitFor();
  await capture(admin, "batch");
  const lastCode = await admin.locator(".codes code").last().innerText();
  await button(admin, "撤销").first().click();
  await click(admin, "确认撤销");
  await admin.locator(".row").first().getByText("已撤销").waitFor();
  assert.equal(await admin.locator(".codes code").count(), 20);
  assert.equal(await admin.getByText(lastCode).count(), 0);
  await admin.getByLabel("邀请状态").selectOption({ label: "未使用" });
  await click(admin, "下一页");
  await admin.locator(".row").nth(6).waitFor();
  await button(admin, "上一页").click();
  await admin.locator(".row").nth(19).waitFor();
  await admin.getByLabel("邀请状态").selectOption({ label: "已撤销" });
  await admin.locator(".row").first().getByText("已撤销").waitFor();
  assert.equal(await admin.locator(".row").count(), 1);
  await click(admin, "角色管理");
  await admin.getByPlaceholder("搜索用户名或昵称").fill("alice");
  await admin.locator(".role").getByText("新昵称").waitFor();
  await capture(admin, "roles");
  console.log(
    "Invite creation, revocation, filters, pagination, role search OK",
  );
  assert.deepEqual(issues, []);
} finally {
  await browser?.close();
  if (proc && proc.exitCode === null) {
    const exited = once(proc, "exit");
    proc.kill();
    await exited;
  }
  rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
}
