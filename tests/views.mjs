import { makeCodes } from "./invites.mjs";
import { chromium } from "playwright";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
import fs from "node:fs";
fs.mkdirSync(".sdk", { recursive: true });
const dir = fs.mkdtempSync(".sdk/views-");
const port = 18983;
const root = "http://127.0.0.1:" + port;
const password = randomUUID(),
  invite = randomUUID();
const proc = spawn(process.execPath, ["server.mjs"], {
  env: {
    ...process.env,
    ORIGIN: "",
    PORT: String(port),
    ADMIN_PASSWORD: password,
    INVITE: invite,
    DATA: dir,
  },
  stdio: ["ignore", "pipe", "inherit"],
});
const url = ".sdk/screenshots/views/";
fs.mkdirSync(url, { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
const errors = [];
const page = await browser.newPage({
  userAgent: "Mozilla/5.0 AlexB/1.3 Windows AlexBCap/11",
  viewport: { width: 1440, height: 900 },
  reducedMotion: "reduce",
});
page.setDefaultTimeout(4000);
page.on("pageerror", (e) => errors.push(e.message));
const shot = async (name, selector = "h1") => {
  await page.locator(selector).first().waitFor();
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(Array.from(document.images, (im) => im.decode()));
  });
  const { width, height } = page.viewportSize();
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    name + " overflow " + width,
  );
  if ([1440, 390].includes(width))
    await page.screenshot({
      path: url + name + "-" + width + ".png",
      fullPage:
        width === 1440 ||
        !["room", "account", "lobby", "create"].includes(name),
    });
};
const click = (name) =>
  page.getByRole("button", { name, exact: true }).first().click();
const codes = await makeCodes(root, password);
async function player(name, nick) {
  const ctx = await browser.newContext({ baseURL: root });
  const call = async (op, data = {}) => {
    const r = await ctx.request.post("/api/" + op, { data });
    assert(r.ok(), op);
    return r.json();
  };
  await call("register", { name, nick, password, invite: codes.pop() });
  return call;
}
try {
  const games = [
    ["周末生存局", "我的世界 · 基岩版", "1.21.114", "星野"],
    ["地下探险队", "泰拉瑞亚", "1.4.4", "小林"],
    ["双人遭遇战", "铁锈战争", "1.15", "风间"],
    ["森林小屋", "我的世界 · Java 版", "1.21.1", "阿堇"],
  ];
  for (let n = 0; n < games.length; n++) {
    const [title, game, version, nick] = games[n];
    const a = await player(["cyan", "lin", "wind", "violet"][n], nick);
    await a("create", {
      title,
      game,
      version,
      cap: [4, 6, 2, 8][n],
      mode: "地址",
      info: "play.example.com",
      protocol: "UDP",
      port: 19132,
      listed: true,
    });
    const { room } = await a("state");
    if (n === 1) await a("start", { id: room.id });
    if (n === 0 || n === 2) {
      const friend = await player("orbit" + n, n === 0 ? "阿杰" : "山海");
      await friend("join", { id: room.id });
    }
  }
  const user = await player("mika", "米卡");
  const sessions = new Map();
  for (const width of [1440, 390, 320, 768, 820, 1024, 1280]) {
    await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
    await page.context().clearCookies();
    await page.goto(root);
    await shot("login", ".submit");
    await click("下一个场景");
    await click("注册");
    await shot("register", ".gate");
    await click("返回登录");
    await page.evaluate(() => localStorage.clear());
    const login = async (name) => {
      if (sessions.has(name))
        return page.context().addCookies(sessions.get(name));
      const res = await page.request.post(root + "/api/login", {
        data: { name, password },
      });
      assert(res.ok(), await res.text());
      sessions.set(name, await page.context().cookies());
    };
    await login("mika");
    await page.reload();
    await shot("lobby", ".room-list article");
    await click("在此开房");
    await shot("create", ".counter");
    await click("返回大厅");
    await click("加入");
    await shot("room", ".roster");
    await click("退出房间");
    await click("确认");
    await page.locator(".channel").waitFor();
    await click("米卡");
    await shot("account", ".device");
    await page.context().clearCookies();
    await login("admin");
    await page.goto(root + "/admin");
    await shot("admin", ".metrics");
    await click("玩家管理");
    await shot("players", "table");
    await click("管理");
    await shot("manage", "dialog");
    await click("关闭");
    await click("邀请码管理");
    await shot("invite", ".invite-form");
    await click("角色管理");
    await shot("roles", ".role");
    console.log(width + " OK");
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  proc.kill();
  await once(proc, "exit");
  fs.rmSync(dir, { force: true, recursive: true });
}
