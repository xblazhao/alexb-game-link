import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import { makeCodes } from "./invites.mjs";
import { chromium } from "playwright";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
fs.mkdirSync(".sdk", { recursive: true });
const dir = fs.mkdtempSync(".sdk/long-check-"),
  invite = randomUUID(),
  root = "http://127.0.0.1:18984";
const child = spawn(process.execPath, ["server.mjs"], {
  env: {
    ...process.env,
    DATA: dir,
    PORT: "18984",
    ADMIN_PASSWORD: invite,
    INVITE: invite,
    ORIGIN: "",
  },
});
await once(child.stdout, "data");
const browser = await chromium.launch({ channel: "chrome" });
try {
  const p = await browser.newPage({
    baseURL: root,
    userAgent: "Mozilla/5.0 AlexB/1.3 Windows AlexBCap/11",
    viewport: { width: 320, height: 680 },
    reducedMotion: "reduce",
  });
  p.setDefaultTimeout(4000);
  const call = async (op, data) => {
    const r = await p.request.post("/api/" + op, { data });
    if (!r.ok()) throw Error(await r.text());
  };
  await call("register", {
    name: "username".repeat(3),
    nick: "玩家".repeat(12),
    password: randomUUID(),
    invite: (await makeCodes(root, invite)).pop(),
  });
  await call("create", {
    title: "长房间名".repeat(8),
    game: "Custom".repeat(6),
    version: "1".repeat(30),
    mode: "地址",
    info: ("a".repeat(61) + ".").repeat(4) + "com",
    port: 65535,
    protocol: "TCP+UDP",
    roomPassword: "abc",
    listed: true,
    cap: 8,
  });
  for (const width of [320, 390, 600, 820, 1080, 1440]) {
    await p.setViewportSize({ width, height: 750 });
    await p.goto("/");
    await p.locator("article").waitFor();
    const over = () =>
      p.evaluate(() =>
        [...document.querySelectorAll("body *")]
          .filter(
            (e) =>
              e.getBoundingClientRect().right > innerWidth + 1 &&
              !e.closest(".world,.avatar,svg,.topbar .person"),
          )
          .map((e) => e.tagName + "." + e.className)
          .slice(0, 15),
      );
    assert.deepEqual(await over(), [], width + " lobby");
    await p.getByRole("button", { name: "回到房间" }).first().click();
    await p.locator(".roster").waitFor();
    assert.deepEqual(await over(), [], width + " room");
    console.log(width + " long OK");
  }
} finally {
  await browser.close();
  child.kill();
  await once(child, "exit");
  fs.rmSync(dir, { recursive: true });
}
