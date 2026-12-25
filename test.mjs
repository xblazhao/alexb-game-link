import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { chromium } from "playwright";
const DATA = mkdtempSync(join(tmpdir(), "alexb-"));
const proc = spawn(process.execPath, ["server.mjs"], {
  env: {
    ...process.env,
    PORT: "18982",
    HOST: "127.0.0.1",
    DATA,
    INVITE: "test123",
    ADMIN_PASSWORD: "test12345",
  },
  stdio: ["ignore", "pipe", "inherit"],
});
const url = "http://127.0.0.1:18982";
let browser;
try {
  await once(proc.stdout, "data");
  function client() {
    let cookie = "";
    return async (op, b = {}) => {
      const res = await fetch(url + "/api/" + op, {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify(b),
      });
      if (res.headers.has("set-cookie"))
        cookie = res.headers.get("set-cookie").split(";")[0];
      const out = await res.json();
      if (!res.ok) throw Error(out.error);
      return out;
    };
  }
  const [a, b, c, d] = Array.from({ length: 4 }, client);
  const creds = (name) => ({ name, password: "test12345", invite: "test123" });
  await d("login", creds("admin"));
  const admin = (body) => d("admin", body);
  const { codes } = await admin({ op: "generate", count: 5 });
  for (const [i, x] of [a, b, c].entries())
    await x("register", { ...creds("user" + i), invite: codes[i] });
  await assert.rejects(
    client()("register", { name: "nobody", password: "test12345" }),
    /邀请/,
  );
  await assert.rejects(
    client()("register", { ...creds("user4"), invite: codes[0] }),
    /邀请/,
  );
  await assert.rejects(
    admin({ op: "role", id: (await d("state")).me.id, admin: false }),
    /自己/,
  );
  const config = await d("config");
  assert.equal(config.publicOrigin, process.env.ORIGIN || null);
  assert.match(config.version, /^\d+\.\d+$/);
  await assert.rejects(client()("admin"), /请重新登录/);
  await assert.rejects(b("admin"), /仅管理员/);
  await assert.rejects(admin({ op: "invite" }), /邀请制/);
  await assert.rejects(admin({ op: "invite", enabled: false }), /邀请制/);
  const form = {
    title: "周末",
    game: "测试",
    mode: "地址",
    version: "1",
    info: "example.com",
    port: 1234,
    protocol: "UDP",
    cap: 2,
  };
  const state = () => b("state", { channel: true });
  await assert.rejects(
    a("create", { ...form, mode: "链接", info: "https://example.com" }),
    /联机方式/,
  );
  await assert.rejects(
    a("create", { ...form, mode: "口令", info: "game-token" }),
    /联机方式/,
  );
  await assert.rejects(a("create", { ...form, scene: 8 }), /背景/);
  await a("create", {
    game: "自定义",
    cap: 2,
    mode: "地址",
    port: 19132,
    protocol: "UDP",
    scene: 7,
    listed: true,
  });
  const empty = (await a("state")).room;
  assert.equal(empty.version, "未定义");
  assert.equal(empty.info, "127.0.0.1");
  assert.equal(empty.title, "user0的房间");
  assert.equal(empty.scene, 7);
  assert.equal((await state()).rooms[0].version, "未定义");
  const late = { id: empty.id };
  await assert.rejects(b("joinMatch", late), /先加入/);
  await b("join", late);
  await assert.rejects(b("joinMatch", late), /等待房主/);
  await b("leave", late);
  await a("start", late);
  const race = await Promise.allSettled([
    b("join", late),
    c("join", { code: empty.code }),
  ]);
  assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
  await (race[0].status === "fulfilled" ? b : c)("leave", late);
  for (const path of [late, { code: empty.code }]) {
    await b("join", { ...path, version: "2.4" });
    assert.equal((await state()).room.members[1].joined, 0);
    await assert.rejects(b("joinMatch", { id: "wrong" }), /先加入/);
    for (let i = 0; i < 2; i++)
      assert.equal((await b("joinMatch", late)).members[1].joined, 1);
    assert.equal((await a("state")).room.members[1].joined, 1);
    await b("leave", late);
    await assert.rejects(b("joinMatch", late), /先加入/);
  }
  await a("leave", late);
  await a("create", { ...form, version: "  ", info: "  " });
  const blank = (await a("state")).room;
  assert.equal(blank.version, "未定义");
  assert.equal(blank.info, "127.0.0.1");
  await a("start", { id: blank.id });
  await b("join", { code: blank.code });
  await b("joinMatch", { id: blank.id });
  await a("leave", { id: blank.id });
  assert.equal((await state()).room, null);
  await a("create", form);
  const { id, code } = (await a("state")).room;
  assert.equal((await state()).rooms.length, 0);
  await assert.rejects(b("join", { id }));
  await assert.rejects(
    b("join", { code: code === "000000" ? "000001" : "000000" }),
  );
  assert.equal((await b("preview", { code })).info, undefined);
  await assert.rejects(b("join", { code, version: "2" }), /版本不匹配/);
  await b("join", { code, id });
  assert.equal((await state()).room.protocol, "UDP");
  const privateView = await admin();
  await assert.rejects(b("visibility", { id, listed: true }), /房主/);
  await a("visibility", { id, listed: true });
  assert.equal((await state()).rooms[0].id, id);
  await a("visibility", { id, listed: false });
  assert.equal((await state()).rooms.length, 0);
  assert.equal((await state()).room.total, 2);
  assert.equal(privateView.service.version, config.version);
  assert.ok(privateView.service.uptime >= 0);
  assert.ok(Math.abs(privateView.service.now - Date.now()) < 60000);
  assert.deepEqual(privateView.rooms, []);
  assert.deepEqual(privateView.games, []);
  assert.equal(privateView.users.length, 3);
  for (const x of privateView.users) {
    assert.equal(x.room, null);
    assert.equal(x.devices, 1);
    assert.deepEqual(Object.keys(x).sort(), [
      "devices",
      "disabled",
      "id",
      "name",
      "networkOnline",
      "nick",
      "online",
      "room",
    ]);
    assert.equal(typeof x.online, "boolean");
    assert.equal(typeof x.networkOnline, "boolean");
  }
  await a("leave", { id });
  await assert.rejects(b("join", { code, id }));
  await a("create", { ...form, listed: true });
  const room = (await a("state")).room;
  assert.equal((await state()).rooms[0].code, undefined);
  const card = { id: room.id },
    byCode = { code: room.code };
  const results = await Promise.allSettled([
    b("join", card),
    c("join", byCode),
  ]);
  assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
  const winner = results[0].status === "fulfilled" ? b : c;
  await winner("join", byCode);
  assert.equal((await state()).rooms[0].total, 2);
  await winner("leave", card);
  await b("join", card);
  const other = client();
  await other("login", creds("user1"));
  assert.equal((await other("state")).room.id, room.id);
  await a("start", card);
  const publicView = await admin();
  assert.deepEqual(publicView.rooms, (await state()).rooms);
  assert.equal(publicView.rooms[0].info, undefined);
  assert.deepEqual(publicView.games, [
    { game: form.game, rooms: 1, players: 2 },
  ]);
  const user = publicView.users.find((x) => x.name === "user1");
  const unrelated = publicView.users.find((x) => x.name === "user2");
  assert.equal(user.room, room.id);
  assert.equal(user.devices, 2);
  assert.equal(unrelated.room, null);
  const devices = await admin({ op: "devices", id: user.id });
  assert.equal(devices.length, 2);
  assert.deepEqual(Object.keys(devices[0]).sort(), ["device", "expires", "id"]);
  const deviceId = (await other("devices")).find((x) => x.mine).id;
  const remove = { op: "remove", id: user.id, deviceId };
  await assert.rejects(a("admin", remove), /仅管理员/);
  await assert.rejects(admin({ ...remove, id: unrelated.id }), /没有此设备/);
  assert.deepEqual(
    await admin(remove),
    devices.filter((x) => x.id !== deviceId),
  );
  await assert.rejects(other("state"), /请重新登录/);
  await other("login", creds("user1"));
  await b("join", card);
  for (const path of [card, byCode])
    await assert.rejects(c("join", path), /已满/);
  await a("leave", card);
  const reset = await d("admin", { op: "issue", id: (await state()).me.id });
  await b("reset", { ...creds("user1"), ...reset });
  await assert.rejects(other("state"));
  await assert.rejects(b("reset", { ...creds("user1"), ...reset }));
  const adminId = (await d("state")).me.id;
  await assert.rejects(admin({ op: "disable", id: adminId }), /普通账号/);
  const onUser = (op) => admin({ op, id: unrelated.id });
  await onUser("revoke");
  await assert.rejects(c("state"), /请重新登录/);
  await c("login", creds("user2"));
  await c("create", { ...form, listed: true });
  await b("join", { id: (await c("state")).room.id });
  const disabled = await onUser("disable");
  assert.equal(disabled.users.find((x) => x.id === unrelated.id).disabled, 1);
  assert.deepEqual(disabled.rooms, []);
  assert.equal((await state()).room, null);
  await assert.rejects(c("login", creds("user2")), /停用/);
  await onUser("enable");
  await c("login", creds("user2"));
  const issued = (await admin({ op: "generate", count: 2 })).codes;
  const pending = await admin({ op: "invitations", filter: 1 });
  await admin({ op: "cancelInvite", id: pending.items[0].id });
  await assert.rejects(
    client()("register", { ...creds("rejected"), invite: issued[1] }),
    /邀请/,
  );
  await assert.rejects(
    client()("register", { ...creds("user1"), invite: issued[0] }),
    /已存在/,
  );
  const both = await Promise.allSettled(
    ["race1", "race2"].map((n) =>
      client()("register", {
        ...creds(n),
        invite: issued[0].toLowerCase(),
        admin: true,
      }),
    ),
  );
  assert.equal(both.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(
    (await admin()).roles.filter((u) => u.name.startsWith("race") && !u.admin)
      .length,
    1,
  );
  console.log("API passed");
  if (process.argv.includes("--ui")) {
    browser = await chromium.launch({ channel: "chrome" });
    const page = await browser.newPage({userAgent:"Mozilla/5.0 AlexB/1.0 Windows AlexBCap/11"});
    page.setDefaultTimeout(4500);
    page.on("pageerror", console.error);
    await page.goto(url);
    const click = (p, s) =>
      p.getByRole("button", { name: s, exact: true }).click();
    async function login(p, name) {
      await p.locator("input").first().fill(name);
      await p.locator("[type=password]").fill("test12345");
      await click(p, "进入大厅");
    }
    await login(page, "user0");
    await click(page, "在此开房");
    await page.getByLabel("房间名", { exact: false }).fill("测试局");
    await page.getByLabel("游戏版本", { exact: false }).fill("1.0");
    await page.getByLabel("主机地址", { exact: false }).fill("example.com");
    await click(page, "创建并进入");
    await page.getByText("房间成员", { exact: false }).waitFor();
    const x = (await a("state")).room;
    const mobile = await browser.newPage({
      userAgent:"Mozilla/5.0 AlexB/1.0 Android AlexBCap/11",
      viewport: { width: 375, height: 812 },
    });
    await mobile.goto(url + "/join/" + x.id + "/" + x.code);
    await login(mobile, "user1");
    await click(mobile, "确认加入");
    await mobile.getByText("房间成员", { exact: false }).waitFor();
    assert(
      await mobile.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await click(page, "确认开局");
    await mobile.getByText("已开局 · 房主确认").waitFor();
    console.log("Desktop + mobile browser passed");
  }
} finally {
  await browser?.close();
  proc.kill();
}
