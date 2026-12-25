import { chromium } from "playwright";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtempSync, copyFileSync, cpSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { once } from "node:events";
import { createServer } from "node:net";
import assert from "node:assert/strict";
import { makeCodes } from "./invites.mjs";

const temp = mkdtempSync(join(tmpdir(), "alexb-chat-ui-"));
const password = randomUUID();
const socket = createServer().listen(0, "127.0.0.1");
await once(socket, "listening");
const port = socket.address().port;
await new Promise((done) => socket.close(done));
const url = "http://127.0.0.1:" + port;
let browser, proc;
const issues = [];
async function call(page, action, data = {}) {
  const response = await page.request.post("/api/" + action, { data });
  assert(response.ok(), await response.text());
  return response.json();
}
try {
  copyFileSync("schema.sql", join(temp, "schema.sql"));
  cpSync(resolve("dist"), join(temp, "dist"), { recursive: true });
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
      throw Error("Chat test server exited");
    }),
  ]);
  browser = await chromium.launch({ channel: "chrome" });
  const actors = [];
  for (const [platform, width] of [
    ["Windows", 1366],
    ["Android", 390],
  ]) {
    const page = await browser.newPage({
      baseURL: url,
      viewport: { width, height: 850 },
      userAgent: `Mozilla/5.0 AlexB/1.2 ${platform} AlexBCap/11`,
    });
    page.setDefaultTimeout(12000);
    page.on("pageerror", (e) => issues.push(e.message));
    actors.push(page);
  }
  const [windows, android] = actors;
  const codes = await makeCodes(url, password);
  for (const [index, page] of actors.entries()) {
    await call(page, "register", {
      name: "chat_user_" + index,
      nick: index ? "手机玩家" : "电脑玩家",
      password,
      invite: codes.pop(),
    });
  }
  await call(windows, "create", {
    game: "自定义游戏",
    version: "",
    title: "聊天回归",
    mode: "地址",
    info: "127.0.0.1",
    port: 7777,
    protocol: "TCP",
    cap: 8,
    listed: true,
  });
  const { id, code } = (await call(windows, "state")).room;
  await call(android, "join", { id, code });
  for (const page of actors) {
    await page.goto("/");
    await page
      .getByRole("button", { name: "回到房间", exact: true })
      .first()
      .click();
    await page.getByRole("heading", { name: "房间聊天" }).waitFor();
    await page.getByRole("button", { name: "房间聊天", exact: true }).click();
    assert(await page.getByLabel("发送消息", { exact: true }).evaluate(el => document.activeElement === el));
  }
  await windows
    .getByLabel("发送消息", { exact: true })
    .fill("电脑发出的消息 <script>alert(1)</script>");
  await windows.getByRole("button", { name: "发送", exact: true }).click();
  await android
    .locator(".chat-text")
    .filter({ hasText: "电脑发出的消息 <script>alert(1)</script>" })
    .waitFor();
  assert.equal(
    await windows.getByLabel("发送消息", { exact: true }).inputValue(),
    "",
  );
  await android
    .getByLabel("发送消息", { exact: true })
    .fill("手机回复\n保留换行");
  await android.getByRole("button", { name: "发送", exact: true }).click();
  await windows.getByText("手机回复\n保留换行", { exact: true }).waitFor();
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jG1EAAAAASUVORK5CYII=",
    "base64",
  );
  await windows
    .locator("input[type=file]")
    .setInputFiles({ name: "test.png", mimeType: "image/png", buffer: png });
  await windows.locator(".chat-preview img").waitFor();
  await windows.getByRole("button", { name: "发送", exact: true }).click();
  const image = android.locator(".chat-image img");
  await image.waitFor();
  await image.evaluate((img) => img.decode());
  await android.getByRole("button", { name: "查看聊天图片" }).click();
  await android.locator(".chat-expanded").waitFor();
  await android.getByRole("button", { name: "关闭", exact: true }).click();
  await android.reload();
  await android
    .getByRole("button", { name: "回到房间", exact: true })
    .first()
    .click();
  await android.getByText("手机回复\n保留换行", { exact: true }).waitFor();
  assert.equal(await android.locator(".chat-image").count(), 1);
  // A lost response must keep the draft and reuse its nonce on retry.
  let attempts = 0;
  await windows.route("**/api/chatSend", async (route) => {
    attempts++;
    if (attempts === 1) {
      await route.fetch();
      await route.abort("failed");
    } else await route.continue();
  });
  await windows.getByLabel("发送消息", { exact: true }).fill("丢失回包后重试");
  await windows.getByRole("button", { name: "发送", exact: true }).click();
  await windows
    .getByRole("button", { name: "重试发送", exact: true })
    .waitFor();
  assert.equal(
    await windows.getByLabel("发送消息", { exact: true }).inputValue(),
    "丢失回包后重试",
  );
  await windows.getByRole("button", { name: "重试发送", exact: true }).click();
  await windows.getByRole("button", { name: "发送", exact: true }).waitFor();
  const chat = await call(windows, "chat", { id });
  assert.equal(
    chat.messages.filter((m) => m.text === "丢失回包后重试").length,
    1,
  );
  let releasePoll;
  const pollGate = new Promise((resolve) => {
    releasePoll = resolve;
  });
  let blocked = false;
  await windows.route("**/api/chat", async (route) => {
    if (!blocked) {
      blocked = true;
      await pollGate;
    }
    await route.continue();
  });
  await windows.waitForRequest((request) =>
    request.url().endsWith("/api/chat"),
  );
  await call(android, "chatSend", {
    id,
    nonce: randomUUID(),
    text: "并发队友消息",
  });
  await windows.getByLabel("发送消息", { exact: true }).fill("并发本人消息");
  await windows.getByRole("button", { name: "发送", exact: true }).click();
  await windows.getByText("并发本人消息", { exact: true }).waitFor();
  releasePoll();
  await windows.getByText("并发队友消息", { exact: true }).waitFor();
  await windows.unroute("**/api/chat");
  for (const page of actors) {
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  }
  assert.deepEqual(issues, []);
  console.log(
    "Windows/Android shared chat UI: text, escaped markup, multiline, compressed image, preview, reload history, idempotent retry and responsive layout OK",
  );
} finally {
  await browser?.close();
  if (proc && proc.exitCode === null) {
    proc.kill();
    await once(proc, "exit");
  }
  rmSync(temp, { recursive: true, force: true });
}
