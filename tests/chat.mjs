import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { chromium } from "playwright";
const dir = mkdtempSync(join(tmpdir(), "alexb-chat-"));
const probe = createServer().listen(0, "127.0.0.1");
await once(probe, "listening");
const port = probe.address().port;
await new Promise((r) => probe.close(r));
const base = "http://127.0.0.1:" + port,
  password = randomUUID();
const proc = spawn(process.execPath, ["server.mjs"], {
  windowsHide: true,
  env: {
    ...process.env,
    HOST: "127.0.0.1",
    PORT: String(port),
    ORIGIN: base,
    DATA: dir,
    ADMIN_PASSWORD: password,
    ALEXB_HUB: "",
  },
  stdio: ["ignore", "pipe", "inherit"],
});
const exited = once(proc, "exit");
let browser;
try {
  await once(proc.stdout, "data");
  function client() {
    let cookie = "";
    return async (action, body = {}, status = 200) => {
      const r = await fetch(base + "/api/" + action, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify(body),
      });
      if (r.headers.has("set-cookie"))
        cookie = r.headers.get("set-cookie").split(";")[0];
      const result = await r.json();
      assert.equal(r.status, status, action + " " + JSON.stringify(result));
      return { data: result, cookie };
    };
  }
  const [admin, a, b, outsider] = Array.from({ length: 4 }, client);
  await admin("login", { name: "admin", password });
  const {
    data: { codes },
  } = await admin("admin", { op: "generate", count: 3 });
  for (const [i, c] of [a, b, outsider].entries())
    await c("register", {
      name: ["chat_a", "chat_b", "chat_c"][i],
      password,
      invite: codes[i],
    });
  await a("create", {
    game: "聊天测试",
    mode: "地址",
    port: 7777,
    protocol: "TCP",
    listed: true,
    cap: 4,
  });
  const {
    data: { room },
  } = await a("state");
  await b("join", { code: room.code });
  const payload = {
    id: room.id,
    nonce: randomUUID(),
    text: "你好 <img src=x onerror=alert(1)>",
  };
  const first = (await a("chatSend", payload)).data;
  const duplicate = (await a("chatSend", payload)).data;
  assert.equal(first.id, duplicate.id);
  await outsider("chat", { id: room.id }, 403);
  await outsider("chatSend", { ...payload, nonce: randomUUID() }, 403);
  await b("chatSend", { id: room.id, nonce: randomUUID(), text: "  " }, 400);
  await b(
    "chatSend",
    { id: room.id, nonce: randomUUID(), text: "x".repeat(2001) },
    400,
  );
  await b(
    "chatSend",
    {
      id: room.id,
      nonce: randomUUID(),
      image: "PHN2Zz4=",
      mime: "image/svg+xml",
    },
    400,
  );
  const db = new DatabaseSync(join(dir, "lobby.db"));
  assert.equal(db.prepare("pragma user_version").get().user_version, 10);
  const old = Date.now();
  const insert = db.prepare(
    "insert into room_messages(room,user,nick,nonce,text,created)values(?,?,?,?,?,?)",
  );
  for (let i = 0; i < 60; i++)
    insert.run(room.id, first.user, "甲", randomUUID(), "历史 " + i, old + i);
  const history = (await b("chat", { id: room.id })).data;
  assert.equal(history.messages.length, 50);
  assert(history.hasMore);
  const previous = (
    await b("chat", { id: room.id, before: history.messages[0].id })
  ).data;
  assert.equal(previous.messages.length, 11);
  assert(!previous.hasMore);
  const max = history.messages.at(-1).id;
  assert.equal(
    (await b("chat", { id: room.id, after: max })).data.messages.length,
    0,
  );
  await b("chat", { id: room.id, after: -1 }, 400);
  await b("chat", { id: room.id, after: 1, before: 9 }, 400);
  browser = await chromium.launch({ channel: "chrome" });
  const pages = [];
  for (const [platform, name, width] of [
    ["Windows", "chat_a", 1366],
    ["Android", "chat_b", 390],
  ]) {
    const page = await browser.newPage({
      userAgent: "AlexB/1.2 " + platform + " AlexBCap/11",
      viewport: { width, height: 900 },
    });
    page.setDefaultTimeout(12000);
    await page.goto(base);
    await page.locator("[autocomplete=username]").fill(name);
    await page.locator("[autocomplete=current-password]").fill(password);
    await page.getByRole("button", { name: "进入大厅", exact: true }).click();
    await page
      .getByRole("button", { name: "回到房间", exact: true })
      .first()
      .click();
    await page
      .getByRole("heading", { name: "房间聊天", exact: true })
      .waitFor();
    pages.push(page);
  }
  const [win, android] = pages;
  await win.getByRole("button", { name: "查看更早消息", exact: true }).click();
  await win.locator(".chat-text").filter({ hasText: payload.text }).waitFor();
  assert.equal(await win.locator(".chat-text img").count(), 0);
  await win.getByLabel("发送消息", { exact: true }).fill("电脑发给手机");
  await win
    .locator(".chat-compose")
    .getByRole("button", { name: "发送", exact: true })
    .click();
  await android.getByText("电脑发给手机", { exact: true }).waitFor();
  const image = await win.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 64;
    c.height = 48;
    const x = c.getContext("2d");
    x.fillStyle = "#c1fa61";
    x.fillRect(0, 0, 64, 48);
    return c.toDataURL("image/png").split(",")[1];
  });
  await android
    .getByLabel("选择聊天图片", { exact: true })
    .setInputFiles({
      name: "测试.png",
      mimeType: "image/png",
      buffer: Buffer.from(image, "base64"),
    });
  await android.getByAltText("待发送图片").waitFor();
  await android.getByLabel("发送消息", { exact: true }).fill("手机图片");
  await android
    .locator(".chat-compose")
    .getByRole("button", { name: "发送", exact: true })
    .click();
  const received = win.locator(".chat-message").filter({ hasText: "手机图片" });
  await received.waitFor();
  await received.locator("img").waitFor();
  await win.waitForFunction(() =>
    [...document.querySelectorAll(".chat-message img")].some(
      (i) => i.complete && i.naturalWidth === 64,
    ),
  );
  const last = (await a("chat", { id: room.id })).data.messages.at(-1);
  assert(last.image);
  const ownerCookie = (await a("config")).cookie;
  let r = await fetch(base + "/chat-images/" + last.id, {
    headers: { cookie: ownerCookie },
  });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-type"), "image/jpeg");
  assert.equal((await fetch(base + "/chat-images/" + last.id)).status, 401);
  const otherCookie = (await outsider("config")).cookie;
  assert.equal(
    (
      await fetch(base + "/chat-images/" + last.id, {
        headers: { cookie: otherCookie },
      })
    ).status,
    403,
  );
  await received
    .getByRole("button", { name: "查看聊天图片", exact: true })
    .click();
  await win.getByRole("heading", { name: "聊天图片", exact: true }).waitFor();
  await win.getByRole("button", { name: "关闭", exact: true }).click();
  await win.reload();
  await win
    .getByRole("button", { name: "回到房间", exact: true })
    .first()
    .click();
  await win.getByText("手机图片", { exact: true }).waitFor();
  let failed = false;
  await android.route("**/api/chatSend", async (route) => {
    if (!failed) {
      failed = true;
      const response = await route.fetch();
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: "模拟响应丢失" }),
      });
    } else await route.continue();
  });
  await android.getByLabel("发送消息", { exact: true }).fill("幂等重试消息");
  await android
    .locator(".chat-compose")
    .getByRole("button", { name: "发送", exact: true })
    .click();
  await android
    .getByRole("button", { name: "重试发送", exact: true })
    .waitFor();
  await android.getByRole("button", { name: "重试发送", exact: true }).click();
  await android
    .locator(".chat-compose")
    .getByRole("button", { name: "发送", exact: true })
    .waitFor();
  assert.equal(
    db
      .prepare("select count(*) n from room_messages where text=?")
      .get("幂等重试消息").n,
    1,
  );
  await b("leave", { id: room.id });
  await b("chat", { id: room.id }, 403);
  const guestCookie = (await b("config")).cookie;
  assert.equal(
    (
      await fetch(base + "/chat-images/" + last.id, {
        headers: { cookie: guestCookie },
      })
    ).status,
    403,
  );
  await a("leave", { id: room.id });
  assert.equal(db.prepare("select count(*) n from room_messages").get().n, 0);
  assert.equal(
    (
      await fetch(base + "/chat-images/" + last.id, {
        headers: { cookie: ownerCookie },
      })
    ).status,
    404,
  );
  assert.equal(db.prepare("pragma foreign_key_check").all().length, 0);
  db.close();
  console.log(
    "PASS room chat membership, text, paging, images, retry deduplication, Windows/Android rendered exchange, restart history and room cleanup",
  );
} finally {
  await browser?.close();
  if (proc.exitCode === null) proc.kill();
  await exited;
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
}
