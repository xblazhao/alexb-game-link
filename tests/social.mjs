import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

const dir = mkdtempSync(join(tmpdir(), "alexb-social-"));
const probe = createServer().listen(0, "127.0.0.1");
await once(probe, "listening");
const port = probe.address().port;
await new Promise((resolve) => probe.close(resolve));
const base = `http://127.0.0.1:${port}`;
const password = randomUUID();
const proc = spawn(process.execPath, ["server.mjs"], {
  windowsHide: true,
  env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), ORIGIN: base,
    DATA: dir, ADMIN_PASSWORD: password, ALEXB_HUB: "" },
  stdio: ["ignore", "pipe", "inherit"],
});
let db;
try {
  await once(proc.stdout, "data");
  const client = () => {
    let cookie = "";
    return async (action, body = {}, status = 200) => {
      const response = await fetch(base + "/api/" + action, {
        method: "POST", headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify(body),
      });
      if (response.headers.has("set-cookie")) cookie = response.headers.get("set-cookie").split(";")[0];
      const result = await response.json();
      assert.equal(response.status, status, `${action} ${JSON.stringify(result)}`);
      return { data: result, cookie };
    };
  };
  const [admin, a, b, c, outsider] = Array.from({ length: 5 }, client);
  await admin("login", { name: "admin", password });
  const { data: { codes } } = await admin("admin", { op: "generate", count: 4 });
  const accounts = [[a,"social_a"],[b,"social_b"],[c,"social_c"],[outsider,"social_d"]];
  for (const [[api,name],invite] of accounts.map((item,i)=>[item,codes[i]]))
    await api("register", { name, password, invite });

  db = new DatabaseSync(join(dir, "lobby.db"));
  const database = db;
  const userId = (name) => database.prepare("select id from users where name=?").get(name).id;
  const aid = userId("social_a"), bid = userId("social_b"), cid = userId("social_c"), did = userId("social_d");
  assert.equal(database.prepare("pragma user_version").get().user_version, 11);
  await a("social", { op: "search", query: "social_b" });
  await a("social", { op: "request", user: bid, note: "周末一起玩" });
  assert.equal((await b("social", { op: "state" })).data.incoming.length, 1);
  await b("social", { op: "respond", user: aid, accept: true });
  assert.equal((await a("social", { op: "state" })).data.friends[0].id, bid);
  await b("social", { op: "preferences", requestPolicy: "closed", presenceVisibility: "hidden" });
  assert.equal((await a("social", { op: "search", query: "social_b" })).data[0].online, false);
  await c("social", { op: "request", user: bid }, 403);
  await b("social", { op: "preferences", requestPolicy: "anyone", presenceVisibility: "friends" });
  await b("social", { op: "send", conversation: `d:${aid}:${bid}`, nonce: randomUUID(), text: "电脑不在线时也能收到" });
  const inbox = (await a("social", { op: "state" })).data;
  assert.equal(inbox.totals.unread, 1);
  const dm = await a("social", { op: "messages", conversation: `d:${aid}:${bid}` });
  assert.equal(dm.data.messages[0].text, "电脑不在线时也能收到");
  assert.equal(dm.data.canSend, true);
  await b("social", { op: "send", conversation: `d:${aid}:${bid}`, nonce: randomUUID(), text: "暂不自动标记" });
  const unreadBeforeRead = (await a("social", { op: "state" })).data.totals.unread;
  await a("social", { op: "messages", conversation: `d:${aid}:${bid}`, after: dm.data.messages.at(-1).id, markRead: false });
  assert.equal((await a("social", { op: "state" })).data.totals.unread, unreadBeforeRead);
  await a("social", { op: "messages", conversation: `d:${aid}:${bid}` });
  assert.equal((await a("social", { op: "state" })).data.totals.unread, 0);
  const image64 = Buffer.from([0xff,0xd8,0x00,0x01,0xff,0xd9]).toString("base64");
  const imageMsg = await b("social", { op: "send", conversation: `d:${aid}:${bid}`, nonce: randomUUID(), text: "图片", image: image64, mime: "image/jpeg" });
  assert.equal(imageMsg.data.image, true);
  const imageResponse = await fetch(base + "/social-images/" + imageMsg.data.id, { headers: { cookie: (await a("config")).cookie } });
  assert.equal(imageResponse.status, 200);
  assert.equal(imageResponse.headers.get("content-type"), "image/jpeg");
  assert.equal((await fetch(base + "/social-images/" + imageMsg.data.id, { headers: { cookie: (await c("config")).cookie } })).status, 403);

  await a("social", { op: "request", user: cid });
  await c("social", { op: "respond", user: aid, accept: true });
  const group = await a("social", { op: "groupCreate", name: "周末开黑", users: [bid,cid] });
  assert.equal(group.data.groups.length, 1);
  const gid = group.data.groups[0].id;
  await a("social", { op: "groupRename", group: gid, name: "周末计划" });
  assert.equal((await b("social", { op: "state" })).data.groups[0].name, "周末计划");
  await c("social", { op: "groupClose", group: gid }, 403);
  await b("social", { op: "send", conversation: `g:${gid}`, nonce: randomUUID(), text: "群聊可以长期保留" });
  assert.equal((await c("social", { op: "messages", conversation: `g:${gid}` })).data.messages.at(-1).text, "群聊可以长期保留");
  await outsider("social", { op: "messages", conversation: `g:${gid}` }, 403);
  await a("social", { op: "groupLeave", group: gid });
  assert.equal((await b("social", { op: "state" })).data.groups[0].owner, bid);
  const closingGroup = await a("social", { op: "groupCreate", name: "待解散群", users: [cid] });
  const closingId = closingGroup.data.groups[0].id;
  await a("social", { op: "send", conversation: `g:${closingId}`, nonce: randomUUID(), text: "群组删除时记录也清理" });
  await a("social", { op: "groupClose", group: closingId });
  assert.equal(database.prepare("select count(*) as n from social_messages where conversation=?").get(`g:${closingId}`).n, 0);
  await c("social", { op: "messages", conversation: `g:${closingId}` }, 403);

  await a("create", { game: "跨端邀请测试", mode: "地址", port: 7777, protocol: "TCP", listed: true, cap: 4 });
  const { room } = (await a("state")).data;
  const invite = await a("social", { op: "invite", conversation: `d:${aid}:${bid}`, roomId: room.id, nonce: randomUUID() });
  assert.equal(invite.data.roomActive, true);
  assert.equal(invite.data.roomCode, room.code);
  await b("join", { code: invite.data.roomCode });
  assert.equal((await b("state")).data.room.id, room.id);
  assert.equal((await a("social", { op: "state" })).data.recent[0].id, bid);
  const expiringInvite = await a("social", { op: "invite", conversation: `d:${aid}:${bid}`, roomId: room.id, nonce: randomUUID() });
  await a("leave", { id: room.id });
  const expiredMessages = (await b("social", { op: "messages", conversation: `d:${aid}:${bid}` })).data.messages;
  assert.equal(expiredMessages.find((message) => message.id === expiringInvite.data.id).roomActive, false);

  await a("social", { op: "remove", user: bid });
  await a("social", { op: "send", conversation: `d:${aid}:${bid}`, nonce: randomUUID(), text: "不能再发" }, 403);
  await a("social", { op: "block", user: bid });
  assert.equal((await b("social", { op: "send", conversation: `d:${aid}:${bid}`, nonce: randomUUID(), text: "被屏蔽" }, 403)).data.error.includes("不可用"), true);
  await a("social", { op: "unblock", user: bid });
  await a("social", { op: "request", user: bid });
  await b("social", { op: "request", user: aid });
  assert.equal((await a("social", { op: "state" })).data.friends.some((f) => f.id === bid), true);
  const protectedGroup = await a("social", { op: "groupCreate", name: "停用账号移交测试", users: [bid,cid] });
  const protectedGroupId = protectedGroup.data.groups[0].id;
  await a("social", { op: "send", conversation: `g:${protectedGroupId}`, nonce: randomUUID(), text: "群主停用后群组继续" });
  await c("social", { op: "send", conversation: `d:${Math.min(aid,cid)}:${Math.max(aid,cid)}`, nonce: randomUUID(), text: "注销账号后清理私聊" });
  await admin("admin", { op: "disable", id: aid });
  const afterDisable = (await b("social", { op: "state" })).data.groups.find((item) => item.id === protectedGroupId);
  assert.equal(afterDisable.owner, bid);
  assert.equal(afterDisable.members, 2);
  await admin("admin", { op: "deleteUser", id: cid, confirmName: "social_c" });
  const afterDelete = (await b("social", { op: "state" })).data.groups.find((item) => item.id === protectedGroupId);
  assert.equal(afterDelete.owner, bid);
  assert.equal(afterDelete.members, 1);
  assert.equal(database.prepare("select count(*) as n from social_messages where conversation=?").get(`d:${Math.min(aid,cid)}:${Math.max(aid,cid)}`).n, 0);

  console.log("PASS V1.3 friend requests, direct and group chat, image privacy, room invite, recent teammates, block controls and SQLite migration");
} finally {
  if (db?.close) db.close();
  proc.kill();
  await once(proc, "exit").catch(() => {});
  rmSync(dir, { recursive: true, force: true });
}
