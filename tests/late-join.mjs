import { makeCodes } from "./invites.mjs";
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import fs from "node:fs";
import assert from "node:assert/strict";
const url = "http://127.0.0.1:18985";
fs.mkdirSync(".sdk", { recursive: true });
const dir = fs.mkdtempSync(".sdk/match-"),
  password = randomUUID(),
  invite = randomUUID();
const out = ".sdk/screenshots/rooms/";
fs.mkdirSync(out, { recursive: true });
const old = new DatabaseSync(dir + "/lobby.db");
old.exec(fs.readFileSync("schema.sql", "utf8") + ";PRAGMA user_version=1");
old.close();
const proc = spawn(process.execPath, ["server.mjs"], {
  env: {
    ...process.env,
    PORT: "18985",
    HOST: "127.0.0.1",
    DATA: dir,
    INVITE: invite,
    ADMIN_PASSWORD: password,
    ORIGIN: "",
  },
  stdio: ["ignore", "pipe", "inherit"],
});
await once(proc.stdout, "data");
const browser = await chromium.launch({ channel: "chrome" });
const errors = [];
const codes = await makeCodes(url, password);
async function createPage(name, nick, width, platform) {
  const p = await browser.newPage({
    baseURL: url,
    userAgent: "AlexB/2.0 " + platform,
    viewport: { width, height: width > 900 ? 960 : 844 },
    reducedMotion: "reduce",
  });
  p.setDefaultTimeout(6500);
  p.on("pageerror", (e) => errors.push(e.message));
  const res = await p.request.post("/api/register", {
    data: { name, nick, password, invite: codes.pop() },
  });
  assert.equal(res.status(), 200);
  await p.goto("/");
  await p.locator(".channel").waitFor();
  return p;
}
const button = (p, name) => p.getByRole("button", { name, exact: true });
async function shot(p, filename, fullPage = true) {
  await p.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(Array.from(document.images, (im) => im.decode()));
  });
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await p.screenshot({ path: out + filename + ".png", fullPage });
}
try {
  const host = await createPage("host", "小林", 1440, "Windows");
  const guest = await createPage("guest", "米卡", 390, "Android");
  const friend = await createPage("friend", "清风", 375, "Android");
  for (let i = 0; i < 8; i++) {
    await button(host, "下一个场景").click();
    const next = host.locator(
      '.world>img[src="/images/world-' + ((i + 1) % 8) + '.png"]',
    );
    await next.waitFor();
    await next.evaluate((im) => im.decode());
  }
  await button(host, "在此开房").click();
  assert.equal(
    await host
      .getByRole("switch", { name: "在大厅展示" })
      .getAttribute("aria-checked"),
    "true",
  );
  assert.equal(await button(host, "游戏链接").count(), 0);
  assert.equal(await button(host, "游戏口令").count(), 0);
  await button(host, "服务器模式").click();
  await host.getByLabel("服务器密码（选填）").fill("play123");
  await button(host, "金穗风车").click();
  await shot(host, "windmill");
  await button(host, "花见神社").click();
  await shot(host, "sakura");
  await button(host, "星环天文台").click();
  await shot(host, "create");
  await button(host, "创建并进入").click();
  await host.getByText("版本 未定义", { exact: false }).waitFor();
  const state = await (
    await host.request.post("/api/state", { data: {} })
  ).json();
  assert.equal(state.room.info, "127.0.0.1");
  assert.equal(state.room.expires, null);
  assert.equal(state.room.locked, 1);
  assert.equal(await host.getByText("续至 12 小时").count(), 0);
  await host.getByText(/长期保留/).waitFor();
  assert.equal(state.room.scene, 4);
  await button(host, "确认开局").click();
  await host.getByText("已开局 · 房主确认").waitFor();
  await guest.getByLabel("仅可加入").check();
  await button(guest, "中途加入").waitFor();
  await guest.getByText("我的世界 · 基岩版 · 未定义").waitFor();
  const search = guest.getByLabel("搜索好友频道");
  await search.fill("不匹配");
  await guest.getByText("没有符合条件的房间").waitFor();
  await search.fill("小林");
  await button(guest, "中途加入").waitFor();
  await search.fill("");
  await button(host, "改为仅凭码").click();
  await button(host, "发布到好友频道").waitFor();
  await button(guest, "刷新").click();
  await guest.getByText("没有符合条件的房间").waitFor();
  await button(host, "发布到好友频道").click();
  await button(guest, "中途加入").waitFor();
  await shot(guest, "channel", false);
  await guest.locator("article [aria-label=服务器模式]").waitFor();
  async function unlock(page, wrong = false) {
    const dialog = page.getByRole("dialog");
    const input = dialog.getByLabel("服务器密码");
    if (wrong) {
      await input.fill("wrong");
      await dialog.getByRole("button", {name:"确认加入"}).click();
      await dialog.getByText(/密码错误/).waitFor();
    }
    await input.fill("play123");
    await dialog.getByRole("button", {name:"确认加入"}).click();
  }
  await button(guest, "中途加入").click();
  await unlock(guest, true);
  await guest.locator('.room-banner img[src="/images/world-4.png"]').waitFor();
  await button(guest, "加入对局").waitFor();
  await shot(guest, "room");
  await button(guest, "加入对局").click();
  await guest.getByRole("dialog", { name: "加入成功" }).waitFor();
  await shot(guest, "success", false);
  await button(guest, "知道了").click();
  assert(await button(guest, "已加入对局").isDisabled());
  await host.locator(".roster").getByText("已加入对局").waitFor();
  await friend.getByLabel("房间码").fill(state.room.code);
  await button(friend, "凭码加入").click();
  await friend.getByText("版本 未定义").waitFor();
  await button(friend, "确认加入").click();
  await unlock(friend);
  await button(friend, "加入对局").click();
  await friend.getByRole("dialog", { name: "加入成功" }).waitFor();
  await host.getByText("3 / 4").waitFor();
  await shot(host, "started");
  await button(guest, "退出房间").click();
  await button(guest, "确认").click();
  await guest.locator(".channel").waitFor();
  await guest.goto("/join/" + state.room.id + "/" + state.room.code);
  await button(guest, "确认加入").click();
  await unlock(guest);
  await button(guest, "加入对局").waitFor();
  await button(host, "解散房间").click();
  await button(host, "确认").click();
  await guest.locator(".channel").waitFor();
  assert.equal(await guest.locator("dialog").count(), 0);
  await button(guest, "创建房间").click();
  const visibility = guest.getByRole("switch", { name: "在大厅展示" });
  assert.equal(await visibility.getAttribute("aria-checked"), "true");
  await visibility.click();
  await button(guest, "初雪小镇").click();
  await guest.locator(".toast").waitFor({ state: "hidden" });
  await shot(guest, "mobile-create");
  await button(guest, "创建并进入").click();
  await guest.getByText("版本 未定义", { exact: false }).waitFor();
  await button(guest, "发布到好友频道").waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "v1 upgrade, all eight scenes, empty fields, post-start channel, code, share link, confirmation, rejoin and mobile creation passed",
  );
} finally {
  await browser.close();
  proc.kill();
  await once(proc, "exit");
  fs.rmSync(dir, { recursive: true, force: true });
}
