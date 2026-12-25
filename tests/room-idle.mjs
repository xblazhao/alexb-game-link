import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { setTimeout as wait } from "node:timers/promises";

const minute = 60000;
const root = resolve(tmpdir());
const dir = mkdtempSync(join(root, "alexb-room-idle-"));
const portProbe = createServer().listen(0, "127.0.0.1");
await once(portProbe, "listening");
const port = portProbe.address().port;
await new Promise((done) => portProbe.close(done));
const base = "http://127.0.0.1:" + port;
const password = randomUUID();
const fakeHub = join(dir, "hub.cjs");
const clock = join(dir, "clock.cjs");
const tickFile = join(dir, "time.txt");
let time = Date.now();
function advance(ms) {
  time += ms;
  writeFileSync(tickFile, String(time));
}
advance(0);
writeFileSync(
  clock,
  `
const fs = require('node:fs');
let last = 0;
Date.now = () => {
  last = Number(fs.readFileSync(process.env.CLOCK_PATH, "utf8")) || last;
  return last;
};
`,
);
writeFileSync(
  fakeHub,
  `
const report = () => console.log(JSON.stringify({public:"a".repeat(64)}));
report();
const timer = setInterval(report, 25);
process.stdin.on("end",()=>clearInterval(timer));
require("node:readline").createInterface({input:process.stdin}).on("line",line=>{
  const peers = JSON.parse(line);
  const seen = Object.fromEntries(peers.map(p=>[p.key,123]));
  console.log(JSON.stringify({seen,traffic:seen}));
});
`,
);
let proc, db;
async function start(policy = {}) {
  proc = spawn(process.execPath, ["--require", clock, "server.mjs"], {
    env: {
      ...process.env,
      HOST: "127.0.0.1",
      PORT: String(port),
      ORIGIN: base,
      DATA: dir,
      ADMIN_PASSWORD: password,
      ALEXB_HUB: process.execPath,
      WG_PORT: fakeHub,
      CLOCK_PATH: tickFile,
      ALEXB_ROOM_CLEANUP_MS: "100",
      ALEXB_ROOM_LIFETIME_MS: "",
      ALEXB_ROOM_IDLE_MS: "",
      ALEXB_ROOM_NO_DATA_MS: "",
      ...policy,
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  await once(proc.stdout, "data", { signal: AbortSignal.timeout(10000) });
  await waitForHub();
}
async function waitForHub() {
  for (let i = 0; i < 100; i++) {
    if ((await admin("config")).relay) return;
    await wait(30);
  }
  throw Error("Test relay did not start");
}
async function stop() {
  if (!proc || proc.exitCode !== null) return;
  const done = once(proc, "exit");
  proc.kill();
  await done;
}
function client() {
  let cookie = "";
  return async (op, body = {}, status = 200) => {
    const res = await fetch(base + "/api/" + op, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.headers.has("set-cookie"))
      cookie = res.headers.get("set-cookie").split(";")[0];
    const data = await res.json();
    assert.equal(
      res.status,
      status,
      op + ": " + (data.error ?? "unexpected response"),
    );
    return data;
  };
}
const [admin, host, guest, other] = Array.from({ length: 4 }, client);
const form = {
  mode: "组网",
  cap: 2,
  listed: true,
  game: "测试",
  port: 6567,
  protocol: "TCP+UDP",
};
const roomPassword = randomUUID();
async function createMesh() {
  await waitForHub();
  await host("create", { ...form, roomPassword });
  advance(minute);
  await waitForHub();
  const { room } = await host("state");
  const ticket = await host("network", {
    id: room.id,
    key: "b".repeat(64),
    mesh: true,
    lan: true,
  });
  for (let i = 0; i < 80; i++) {
    if ((await host("networkCheck", { ticket: ticket.ticket })).online) break;
    await wait(30);
  }
  await host("start", { id: room.id });
  return { ...room, ticket: ticket.ticket };
}
try {
  await start();
  db = new DatabaseSync(join(dir, "lobby.db"), { readOnly: true });
  await admin("login", { name: "admin", password });
  const { codes } = await admin("admin", { op: "generate", count: 3 });
  for (const [i, c] of [host, guest, other].entries())
    await c("register", { name: "player" + i, password, invite: codes[i] });
  for (const lan of [
    {mode:"query",port:1900}, {mode:"query",group:"224.0.0.251"},
    {mode:"announce",group:"10.0.1.2"}, {mode:"query",port:65536},
    {mode:"query",port:{port:1}}, {mode:"query",group:"::1"},
  ]) await host("create", {...form,lan},400);
  const customRule={mode:"announce",group:"239.99.99.99",port:21234};
  const future={name:"未来游戏",port:41900,protocol:"TCP"};
  await admin("admin",{op:"presetSave",...future,lan:customRule});
  for(const [game,protocol,port,mode] of [
    ["未来游戏","TCP",41900,"announce"],["测试自定义","UDP",6567,"query"],
    ["铁锈战争","TCP+UDP",5123,"rusted"],["泰拉瑞亚","TCP",7777,"terraria"],
    ["Rusted Warfare","TCP",5128,"rusted"],["我的世界 · 基岩版","TCP+UDP",23000,"bedrock"],
    ["Terraria","TCP+UDP",32145,"terraria"],["其他游戏","TCP",7777,"query"],
    ["我的世界 · Java 版","TCP",55555,"java"],["我的世界 · 基岩版","UDP",19132,"bedrock"],
    ["像素工厂","TCP+UDP",45678,"arc"],
  ]){
    await host("create",{...form,game,port,protocol});
    const {room}=await host("state");
    assert.equal(room.lan.mode,mode);
    if(mode==="terraria")assert.deepEqual(room.lan,{mode,port:8888,group:""});
    if(mode==="rusted")assert.deepEqual(room.lan,{mode,port:5005,group:""});
    if(mode==="bedrock")assert.deepEqual(room.lan,{mode,port:19132,group:""});
    if(mode==="java")assert.deepEqual(room.lan,{mode,port:4445,group:"224.0.2.60"});
    if(mode==="arc")assert.deepEqual(room.lan,{mode,port:20151,group:"227.2.7.7"});
    assert.equal(room.port,port);
    if(mode==="announce")assert.deepEqual(room.lan,customRule);
    if(mode==="query")assert.equal(room.lan.port,port);
    await host("leave",{id:room.id});
  }
  await host("create", form);
  advance(10 * minute);
  assert.equal((await host("state")).room, null);
  const { id, code, ticket } = await createMesh();
  const started = time;
  assert.equal((await host("state")).room.expires, started + 720 * minute);
  assert.equal((await host("state")).room.roomIdleMs, 30 * minute);
  const stored = db
    .prepare("select password_hash from rooms where id=?")
    .get(id).password_hash;
  assert.ok(stored && stored !== roomPassword);
  for (const result of [
    await guest("preview", { code }),
    await guest("state", { channel: true }),
    await admin("admin"),
    await host("state"),
  ]) {
    assert.ok(!JSON.stringify(result).includes(stored));
    assert.ok(!JSON.stringify(result).includes(roomPassword));
  }
  await guest("join", { code }, 400);
  await guest("join", { id, roomPassword: "wrong" }, 403);
  assert.equal((await guest("state")).room, null);
  await guest("admin", { op: "closeRoom", id }, 403);
  await host("extend", { id }, 404);
  await guest("join", { id, roomPassword });
  const member = await guest("network", {id,key:"d".repeat(64),mesh:true,lan:true});
  for(let i=0;i<60;i++){
    if((await guest("networkCheck",{ticket:member.ticket})).online)break;
    await wait(40);
  }
  assert.equal((await guest("networkCheck",{ticket:member.ticket,listening:"UDP"})).peerHosting,false);
  assert.equal((await host("networkCheck",{ticket,listening:"TCP+UDP"})).peerHosting,true);
  assert.equal((await guest("networkCheck",{ticket:member.ticket})).peerHosting,true);
  assert.equal((await host("state")).room.network.targets.find(p=>p.slot===3).listening,"UDP");
  await guest("networkCheck",{ticket:member.ticket,listening:""});
  assert.equal((await host("networkCheck",{ticket})).peerHosting,false);
  console.log("Preset inheritance, discovery defaults, validation and dual-host reports passed");
  advance(12 * minute);
  assert.equal((await guest("state")).room.id, id);
  advance(29 * minute);
  assert.equal((await guest("state")).room.id, id);
  advance(29 * minute);
  await host("networkCheck", { ticket, clientOpen: false });
  await host("state", { monitorOnly: true });
  assert.equal((await admin("admin")).rooms.length, 1);
  advance(minute);
  await wait(250);
  assert.equal(db.prepare("select count(*) n from rooms").get().n, 0);
  assert.equal((await host("networkCheck", { ticket })).active, false);
  await guest("preview", { code }, 400);
  const second = await createMesh();
  const deadline = time + 720 * minute;
  for (let i = 0; i < 24; i++) {
    advance(29 * minute);
    // Exercise room presence through the lobby. The simulated 29-minute gap
    // legitimately expires an idle relay ticket when its cleanup timer runs.
    if (i === 0) await wait(1600);
    assert.equal((await host("state")).room?.id, second.id);
  }
  await host("start", { id: second.id });
  assert.equal((await host("state")).room.expires, deadline);
  advance(24 * minute);
  assert.equal((await host("state")).room, null);
  const server = {
    ...form,
    mode: "地址",
    info: "test.example",
    listed: false,
    roomPassword,
  };
  await host("create", server);
  const persistent = (await host("state")).room;
  await host("start", { id: persistent.id });
  await stop();
  advance(48 * 60 * minute);
  await start();
  const restored = (await host("state")).room;
  assert.equal(restored.id, persistent.id);
  assert.equal(restored.expires, null);
  assert.equal(restored.started, 1);
  assert.equal((await guest("state", { channel: true })).rooms.length, 0);
  await guest("join", { id: restored.id, roomPassword }, 400);
  const joinRequest = { code: restored.code, roomPassword };
  const race = await Promise.allSettled([
    guest("join", joinRequest),
    other("join", joinRequest),
  ]);
  assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
  assert.match(
    race.find((r) => r.status === "rejected").reason.message,
    /房间已满/,
  );
  const winner = race[0].status === "fulfilled" ? guest : other;
  await winner("joinMatch", { id: restored.id });
  await admin("admin", { op: "closeRoom", id: restored.id });
  assert.equal((await winner("state")).room, null);
  await winner("preview", { code: restored.code }, 400);
  assert.equal(db.prepare("select count(*) n from match_entries").get().n, 0);
  await host("create", form);
  const fresh = (await host("state")).room;
  await admin("admin", { op: "closeRoom", id: restored.id }, 400);
  assert.equal((await host("state")).room.id, fresh.id);
  await admin("admin", { op: "closeRoom", id: fresh.id });
  await host("create", { ...server, roomPassword: "", listed: true });
  const open = (await host("state")).room;
  assert.equal(open.locked, 0);
  await guest("join", { id: open.id });
  await host("network", { id: open.id, key: "c".repeat(64), mesh: true }, 400);
  await admin("admin", { op: "closeRoom", id: open.id });
  assert.equal((await guest("state")).room, null);
  await stop();
  await start({
    ALEXB_ROOM_LIFETIME_MS: String(90 * minute),
    ALEXB_ROOM_IDLE_MS: String(7 * minute),
  });
  const custom = await createMesh();
  const view = (await host("state")).room;
  assert.equal(view.roomLifetimeMs, 90 * minute);
  assert.equal(view.roomIdleMs, 7 * minute);
  assert.equal(view.expires, time + 90 * minute);
  advance(7 * minute);
  assert.equal((await host("state")).room, null);
  assert.equal(
    (await host("networkCheck", { ticket: custom.ticket })).active,
    false,
  );
  console.log("Deployment timing overrides passed");
  console.log(
    "Waiting timeout, member presence, 30 min idle, 12 h limit, 48 h restart, protected joins and forced closure passed",
  );
} finally {
  db?.close();
  await stop();
  if (dirname(dir) === root)
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
}
