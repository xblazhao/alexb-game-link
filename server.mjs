import { isIP } from "node:net";
import { createServer } from "node:http";
import { DatabaseSync, backup } from "node:sqlite";
import {
  randomBytes,
  randomInt,
  createHash,
  argon2,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import {
  mkdirSync,
  writeFileSync,
  readFileSync,
  readdirSync,
  unlinkSync,
} from "node:fs";
import { extname } from "node:path";
import { createRelay } from "./relay.mjs";
import { createChat } from "./chat.mjs";
import { createSocial } from "./social.mjs";
const env = process.env,
  dir = env.DATA || "data",
  origin = env.ORIGIN ? siteOrigin(env.ORIGIN) : undefined,
  version = "1.3",
  hour = 3600000,
  roomLifetimeMs = duration("ALEXB_ROOM_LIFETIME_MS", 12 * hour),
  roomHostIdleMs = duration("ALEXB_ROOM_HOST_IDLE_MS", 10 * 60000),
  roomIdleMs = duration(
    "ALEXB_ROOM_IDLE_MS",
    duration("ALEXB_ROOM_NO_DATA_MS", 30 * 60000),
  ),
  roomPresenceLeaseMs = duration("ALEXB_ROOM_PRESENCE_LEASE_MS", 45000),
  roomCleanupMs = duration("ALEXB_ROOM_CLEANUP_MS", 10000);
function siteOrigin(input) {
  const url = new URL(input);
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.href !== url.origin + "/")
    throw Error("ORIGIN 请填写 HTTP 或 HTTPS 大厅地址，不含路径、账号或参数");
  return url.origin;
}
// Browsers refuse to replace a Secure cookie via HTTP. Never reuse the old
// shared "alex" name, including when switching back to HTTPS or changing ports.
const publicSite = origin && new URL(origin);
const secureSession = publicSite?.protocol === "https:";
const sitePort = publicSite
  ? publicSite.port || (secureSession ? 443 : 80)
  : env.PORT || 8787;
const sessionName = (secureSession ? "__Host-alexb_" : "alexb_http_") + sitePort;
const cookieAttrs = "; Path=/; HttpOnly; SameSite=Lax" + (secureSession ? "; Secure" : "");
function sessionKey(header = "") {
  const prefix = sessionName + "=";
  const cookie = header.split(";").map(part => part.trim()).find(part => part.startsWith(prefix));
  const raw = cookie?.slice(prefix.length);
  return raw && /^[a-f0-9]{48}$/.test(raw) ? digest(raw) : "";
}
function setSession(res, raw) {
  res.setHeader("Set-Cookie", sessionName + "=" + raw + cookieAttrs +
    "; Max-Age=" + (raw ? 2592000 : 0));
}
function validateRoomPassword(value) {
  if (typeof value !== "string" || !value.trim() || value.length > 64)
    fail("房间密码请填写 1 至 64 个字符，或留空");
}
function duration(name, fallback) {
  const value = Number(env[name]);
  return Number.isSafeInteger(value) && value > 0 && value < 8e15
    ? value
    : fallback;
}
mkdirSync(dir, { recursive: true });
const db = new DatabaseSync(dir + "/lobby.db");
const one = (q, ...p) => db.prepare(q).get(...p),
  all = (q, ...p) => db.prepare(q).all(...p),
  run = (q, ...p) => db.prepare(q).run(...p);
db.exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON");
if (!one("pragma user_version").user_version)
  db.exec(
    "BEGIN;" +
      readFileSync("schema.sql", "utf8") +
      ";pragma user_version=1;COMMIT",
  );
// 独立附表保留旧版本的房间和成员字段，退房或解散时由 SQLite 同步清理。
if (one("pragma user_version").user_version === 1) {
  db.exec(`BEGIN IMMEDIATE;
    CREATE TABLE room_covers(room TEXT PRIMARY KEY REFERENCES rooms(id) ON DELETE CASCADE, scene INTEGER NOT NULL);
    CREATE TABLE match_entries(user INTEGER PRIMARY KEY REFERENCES members(user) ON DELETE CASCADE);
    PRAGMA user_version=2;
    COMMIT;`);
}
if (one("pragma user_version").user_version === 2) {
  db.exec(`BEGIN IMMEDIATE;
  CREATE TABLE game_presets(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT UNIQUE COLLATE NOCASE NOT NULL,port INTEGER NOT NULL CHECK(port BETWEEN 1 AND 65535),protocol TEXT NOT NULL CHECK(protocol IN ('TCP','UDP','TCP+UDP')));
  INSERT INTO game_presets(name,port,protocol) VALUES ('我的世界 · 基岩版',19132,'TCP+UDP'),('我的世界 · Java 版',25565,'TCP'),('铁锈战争',5123,'TCP+UDP'),('泰拉瑞亚',7777,'TCP'),('Mindustry · 像素工厂',6567,'TCP+UDP');
  PRAGMA user_version=3; COMMIT;`);
}
if (one("pragma user_version").user_version === 3) {
  db.exec(`BEGIN IMMEDIATE;
 CREATE TABLE invitations(id INTEGER PRIMARY KEY AUTOINCREMENT,hash TEXT UNIQUE NOT NULL,
 suffix TEXT NOT NULL,creator INTEGER NOT NULL REFERENCES users,created INTEGER NOT NULL,
 redeemed INTEGER UNIQUE REFERENCES users,used INTEGER,revoked INTEGER);
 DELETE FROM settings;
 PRAGMA user_version=4;COMMIT;`);
}
if (one("pragma user_version").user_version === 4) {
  const now = Date.now();
  db.exec(`BEGIN IMMEDIATE;
 ALTER TABLE rooms ADD COLUMN last_presence INTEGER NOT NULL DEFAULT 0;
 ALTER TABLE rooms ADD COLUMN host_presence INTEGER NOT NULL DEFAULT 0;
 ALTER TABLE rooms ADD COLUMN no_data_since INTEGER NOT NULL DEFAULT 0;
 UPDATE rooms SET last_presence=${now},host_presence=${now},no_data_since=${now}
   WHERE last_presence=0 OR host_presence=0 OR no_data_since=0;
 PRAGMA user_version=5;COMMIT;`);
}
if (one("pragma user_version").user_version === 5) {
  const now = Date.now();
  db.exec(`BEGIN IMMEDIATE;
    ALTER TABLE rooms ADD COLUMN password_hash TEXT;
    DELETE FROM rooms WHERE expires<=${now};
    UPDATE rooms SET expires=NULL WHERE mode='地址';
    UPDATE rooms SET last_presence=${now} WHERE mode='组网' AND started=1;
    PRAGMA user_version=6;
    COMMIT;`);
}
if (one("pragma user_version").user_version === 6) {
  db.exec(`BEGIN IMMEDIATE;
    ALTER TABLE rooms ADD COLUMN lan TEXT;
    ALTER TABLE game_presets ADD COLUMN lan TEXT;
    PRAGMA user_version=7;
    COMMIT;`);
}
const isTerraria = (name) => /泰拉瑞[亚亞]|\bTerraria\b/i.test(name);
const isRusted = (name) => /铁锈战争|鐵鏽戰爭|\brusted\s*warfare\b/i.test(name);
// 2.9 stored the resolved default, so upgrade only the original same-port
// query in existing Terraria rooms. Keep custom groups and disabled rules.
if (one("pragma user_version").user_version === 7) {
  db.exec("BEGIN IMMEDIATE");
  for (const r of all("select id,game,port,protocol,lan from rooms where lan is not null and info='127.0.0.1'")) {
    const rule = JSON.parse(r.lan);
    if (isTerraria(r.game) && r.protocol.includes("TCP") && rule.mode === "query" &&
        rule.port === r.port && !rule.group)
      run("update rooms set lan=? where id=?", JSON.stringify({mode:"terraria",group:"",port:8888}), r.id);
  }
  db.exec("PRAGMA user_version=8; COMMIT");
}
if (one("pragma user_version").user_version === 8) {
  db.exec("BEGIN IMMEDIATE");
  for (const r of all("select id,game,port,lan from rooms where lan is not null and info='127.0.0.1'")) {
    const rule = JSON.parse(r.lan);
    if (rule.group || rule.port !== r.port) continue;
    if (rule.mode === "query" && isRusted(r.game))
      run("update rooms set lan=? where id=?", JSON.stringify({mode:"rusted",group:"",port:5005}), r.id);
    if (rule.mode === "bedrock" && r.port !== 19132)
      run("update rooms set lan=? where id=?", JSON.stringify({...rule,port:19132}), r.id);
  }
  db.exec("PRAGMA user_version=9; COMMIT");
}
// Keep the default relative to the game port. Resolve once when creating a
// room so later edits to a preset cannot change an active VPN's permissions.
function lanRule(raw, name, port, protocol, preset = false) {
  if (raw != null && (typeof raw !== "object" || Array.isArray(raw)))
    fail("搜房设置无效");
  let mode = raw?.mode ?? "auto";
  let group = raw?.group ?? "";
  let discovery = raw?.port || 0;
  if (!["auto","query","announce","arc","bedrock","java","terraria","rusted","off"].includes(mode))
    fail("搜房方式无效");
  if (mode === "auto" && !preset) {
    mode = isTerraria(name) && protocol.includes("TCP") ? "terraria"
      : isRusted(name) ? "rusted"
      : /mindustry|像素工厂/i.test(name) && protocol.includes("UDP") ? "arc"
      : /基岩版|bedrock/i.test(name) && protocol.includes("UDP") ? "bedrock"
      : /(?:我的世界|minecraft).*java/i.test(name) && protocol.includes("TCP") ? "java"
      : "query";
    if ((mode === "query" || mode === "bedrock") && !validLanPort(port))
      return {mode:"off",group:"",port:0};
  }
  if (mode === "off" || mode === "auto") return {mode,group:"",port:0};
  if (mode === "rusted") return {mode,group:"",port:5005};
  if (mode === "terraria") {
    if (!protocol.includes("TCP")) fail("泰拉瑞亚需要游戏启用 TCP");
    return {mode,group:"",port:8888};
  }
  if (mode === "arc" || mode === "bedrock") {
    if (!protocol.includes("UDP")) fail("此搜房方式需要游戏启用 UDP");
    if (mode === "arc") return {mode,group:"227.2.7.7",port:20151};
    if (!validLanPort(port)) fail("请使用非系统端口作为基岩版游戏端口");
    return {mode,group:"",port:19132};
  }
  if (mode === "java") {
    if (!protocol.includes("TCP")) fail("Java 版需要游戏启用 TCP");
    return {mode,group:"224.0.2.60",port:4445};
  }
  if (typeof group !== "string" || (group && (isIP(group) !== 4 ||
      +group.split(".")[0] < 224 || +group.split(".")[0] > 239 || group.startsWith("224.0.0."))))
    fail("请填写有效的 IPv4 组播地址，或留空使用广播");
  if (!validLanPort(discovery || port))
    fail("搜房请使用 1024–65535 的非系统发现端口");
  return {mode,group,port: preset ? discovery : discovery || port};
}
function validLanPort(port) {
  return Number.isInteger(port) && port >= 1024 && port <= 65535 &&
    ![1900,3702,5353,5355,17500].includes(port);
}
const presets = () => all("select * from game_presets order by id").map(p => ({
  ...p, lan: p.lan ? JSON.parse(p.lan) : {mode:"auto",group:"",port:0},
}));
const token = () => randomBytes(24).toString("hex"),
  digest = (s) => createHash("sha256").update(s).digest("hex");
async function hash(message, nonce = randomBytes(16).toString("hex")) {
  const out = await promisify(argon2)("argon2id", {
    message,
    nonce,
    parallelism: 1,
    memory: 32768,
    passes: 3,
    tagLength: 32,
  });
  return nonce + "." + out.toString("hex");
}
const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};
const chat = createChat({ db, one, all, run, fail, limit });
if (!one("select id from users limit 1")) {
  const password = env.ADMIN_PASSWORD || token().slice(0, 18);
  if (password.length < 8) throw Error("初始密码太短");
  writeFileSync(
    dir + "/首次登录.txt",
    "管理员 admin\n初始密码 " +
      password +
      "\n请在管理后台生成一次性邀请码。修改密码后删除本文件。",
    { mode: 0o600 },
  );
  run(
    "insert into users(name,nick,pw,admin) values('admin','服主',?,1)",
    await hash(password),
  );
}
const limits = new Map();
// Recent authenticated lobby activity for the admin monitor. The server never
// starts, authorizes, or stops a device VPN. Native clients own that lifecycle.
const sessionPresence = new Map();
const social = createSocial({
  db,
  one,
  all,
  run,
  fail,
  limit,
  isOnline: (user) => [...sessionPresence.values()].some(
    (seen) => seen.user === user && seen.at > Date.now() - roomPresenceLeaseMs,
  ),
});
function limit(key, n) {
  const time = Date.now();
  let v = limits.get(key);
  if (!v || v.end < time)
    limits.set(key, (v = { end: time + 60000, count: 0 }));
  if (++v.count > n) fail("操作频繁，请稍后再试", 429);
}
function cleanup() {
  const t = Date.now();
  run("delete from sessions where expires<=?", t);
  // Waiting rooms retain their original host timeout. After start every member counts.
  const closed = run(
    `delete from rooms where mode<>'地址' and (expires<=? or (mode='组网' and
      ((started=0 and host_presence<=?) or (started=1 and last_presence<=?))))`,
    t,
    t - roomHostIdleMs,
    t - roomIdleMs,
  );
  if (closed.changes) relay.sync();
  run(
    "delete from codes where until<=? and code not in(select code from rooms)",
    t,
  );
  for (const [k, v] of limits) if (v.end < t) limits.delete(k);
  for (const [key, seen] of sessionPresence) {
    if (
      seen.at <= t - roomHostIdleMs ||
      !one("select 1 from sessions where key=? and expires>?", key, t)
    )
      sessionPresence.delete(key);
  }
}
setInterval(cleanup, roomCleanupMs).unref();
async function snapshot() {
  const file = dir + "/backup-" + new Date().toISOString().slice(0, 10) + ".db";
  await backup(db, file);
  for (const f of readdirSync(dir)
    .filter((x) => /^backup-\d{4}-\d\d-\d\d\.db$/.test(x))
    .sort()
    .slice(0, -7))
    unlinkSync(dir + "/" + f);
}
if (process.argv.includes("--backup")) {
  await snapshot();
  process.exit();
}
setInterval(() => snapshot().catch(console.error), 24 * hour);
const relay = createRelay({ one, fail, limit, token, env, origin, touchRoomActivity });
const summary = `SELECT r.id,title,game,COALESCE(NULLIF(TRIM(version),''),'未定义') AS version,
    cap,listed,started,host,u.nick AS owner,r.expires,r.mode,
    r.password_hash IS NOT NULL AS locked,
    (SELECT scene FROM room_covers WHERE room=r.id) AS scene,
    (SELECT count(*) FROM members WHERE room=r.id) AS total
    FROM rooms r JOIN users u ON u.id=r.host `;
const channelRooms = () =>
  all(summary + "where listed=1 order by (total<cap) desc,r.rowid desc");
const current = (id) => one("select room from members where user=?", id)?.room;
function touchRoomActivity(room, user, now = Date.now()) {
  if (!room) return;
  run(
    `update rooms set last_presence=?,
       host_presence=case when host=? then ? else host_presence end
     where id=? and mode='组网' and expires>?
       and ((started=0 and host_presence>?) or (started=1 and last_presence>?))`,
    now, user, now, room, now, now - roomHostIdleMs, now - roomIdleMs,
  );
}
function details(id) {
  if (!id) return null;
  const settings = one("select code,info,port,protocol,lan,game from rooms where id=?", id);
  if (!settings) return null;
  return {
    network: relay.status(id),
    roomLifetimeMs,
    roomIdleMs,
    ...one(summary + "where r.id=?", id),
    ...settings,
    lan: settings.lan ? JSON.parse(settings.lan) : lanRule(null,settings.game,settings.port,settings.protocol),
    members: all(
      `SELECT u.id,u.nick, e.user IS NOT NULL AS joined
       FROM members m JOIN users u ON m.user=u.id
       LEFT JOIN match_entries e ON e.user=m.user
       WHERE m.room=? ORDER BY m.rowid`,
      id,
    ),
  };
}
function newInvitation(creator) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const raw = Array.from(randomBytes(16), (v) => chars[v % 32]).join("");
  const { lastInsertRowid: id } = run(
    "insert into invitations(hash,suffix,creator,created) values(?,?,?,?)",
    digest(raw),
    raw.slice(-4),
    creator,
    Date.now(),
  );
  return { id, code: raw.match(/.{4}/g).join("-") };
}

// 频道统计与成员关联均从公开房间读取，凭码房不参与任何计数。
function dashboard() {
  const rooms = channelRooms();
  const networkByRoom = new Map(
    rooms.map((room) => [room.id, relay.status(room.id)]),
  );
  const distribution = new Map();
  for (const { game, total } of rooms) {
    const item = distribution.get(game) || { game, rooms: 0, players: 0 };
    item.rooms++;
    item.players += total;
    distribution.set(game, item);
  }
  const users = all(`
    SELECT u.id, u.name, u.nick, u.disabled,
           COALESCE(s.devices, 0) AS devices, r.id AS room
    FROM users u
    LEFT JOIN (SELECT user, COUNT(*) AS devices FROM sessions GROUP BY user) s
      ON s.user = u.id
    LEFT JOIN members m ON m.user = u.id
    LEFT JOIN rooms r ON r.id = m.room AND r.listed = 1
    WHERE u.admin = 0 ORDER BY u.id DESC
  `).map((user) => ({
    ...user,
    networkOnline: !!networkByRoom.get(user.room)?.connected.includes(user.id),
    online: [...sessionPresence].some(
      ([key, seen]) =>
        seen.user === user.id &&
        seen.at > Date.now() - roomPresenceLeaseMs &&
        !!one("select 1 from sessions where key=? and expires>?", key, Date.now()),
    ),
  }));
  return {
    invite: true,
    roles: all(
      "select id,name,nick,admin,disabled from users order by admin desc,id",
    ),
    presets: presets(),
    users,
    rooms,
    privateRooms: all(summary + "where listed=0 order by r.rowid desc"),
    games: [...distribution.values()].sort(
      (a, b) => b.rooms - a.rooms || b.players - a.players,
    ),
    service: { version, uptime: Math.floor(process.uptime()), now: Date.now() },
  };
}

function manage(b, str, actor, createdPassword) {
  const { op, id } = b;
  if (op === undefined || op === "") return dashboard();
  if (op === "createUser") {
    const name = str("name", 24, 3).toLowerCase();
    if (!/^[a-z0-9_]+$/.test(name)) fail("用户名仅支持英文字母、数字和下划线");
    if (one("select id from users where name=?", name)) fail("用户名已存在");
    if (!createdPassword) fail("请填写有效密码");
    const nick = b.nick === undefined || b.nick === "" ? name : str("nick", 24);
    run("insert into users(name,nick,pw) values(?,?,?)", name, nick, createdPassword);
    return dashboard();
  }
  if (op === "deleteUser") {
    if (!Number.isSafeInteger(id)) fail("请选择用户");
    if (id === actor) fail("不能注销当前管理员");
    const target = one("select name,admin from users where id=?", id);
    if (!target) fail("账号已注销，请刷新");
    if (b.confirmName !== target.name) fail("请输入要注销的用户名");
    if (target.admin && one("select count(*) as n from users where admin=1 and disabled=0").n <= 1)
      fail("至少保留一个管理员");
    social.removeUser(id, true);
    run("delete from rooms where host=?", id);
    run("delete from members where user=?", id);
    run("delete from sessions where user=?", id);
    run("delete from invitations where creator=?", id);
    run("update invitations set redeemed=null where redeemed=?", id);
    run("delete from users where id=?", id);
    for (const [key, presence] of sessionPresence) {
      if (presence.user === id) sessionPresence.delete(key);
    }
    return dashboard();
  }
  if (op === "closeRoom") {
    const roomId = str("id");
    if (!run("delete from rooms where id=?", roomId).changes)
      fail("房间已关闭，请刷新列表");
    return dashboard();
  }
  if (op === "presetSave" || op === "presetDelete") {
    if (
      id !== undefined &&
      (!Number.isSafeInteger(id) ||
        !one("select id from game_presets where id=?", id))
    )
      fail("预设已变更，请刷新");
    if (op === "presetDelete") {
      if (!id) fail("请选择预设");
      run("delete from game_presets where id=?", id);
    } else {
      const name = str("name", 40),
        protocol = str("protocol", 7);
      if (
        name === "自定义游戏" ||
        one("select id from game_presets where name=? and id<>?", name, id ?? 0)
      )
        fail("游戏名称已存在或被保留");
      if (
        !Number.isInteger(b.port) ||
        b.port < 1 ||
        b.port > 65535 ||
        !["TCP", "UDP", "TCP+UDP"].includes(protocol)
      )
        fail("请检查端口与协议");
      const lan = JSON.stringify(lanRule(b.lan, name, b.port, protocol, true));
      if (id)
        run(
          "update game_presets set name=?,port=?,protocol=?,lan=? where id=?",
          name,
          b.port,
          protocol,
          lan,
          id,
        );
      else
        run(
          "insert into game_presets(name,port,protocol,lan) values(?,?,?,?)",
          name,
          b.port,
          protocol,
          lan,
        );
    }
    return dashboard();
  }
  if (op === "invite") fail("系统已强制启用邀请制");
  if (op === "generate") {
    if (!Number.isSafeInteger(b.count) || b.count < 1 || b.count > 100)
      fail("每次可生成 1 至 100 个邀请码");
    const batch = Array.from({ length: b.count }, () => newInvitation(actor));
    return { codes: batch.map(i => i.code), ids: batch.map(i => i.id) };
  }
  if (op === "cancelInvite") {
    if (
      !Number.isSafeInteger(id) ||
      !run(
        "update invitations set revoked=? where id=? and used is null and revoked is null",
        Date.now(),
        id,
      ).changes
    )
      fail("邀请码已失效");
    return {};
  }
  if (op === "invitations") {
    const page = Number.isSafeInteger(b.page) && b.page > 0 ? b.page : 1;
    const where =
      [
        "",
        "where i.used is null and i.revoked is null",
        "where i.used is not null",
        "where i.revoked is not null",
      ][b.filter] || "";
    if (!Number.isInteger(b.filter) || b.filter < 0 || b.filter > 3)
      fail("无效筛选");
    return {
      total: one("select count(*) as n from invitations i " + where).n,
      items: all(
        `select i.id,i.suffix,i.created,i.used,i.revoked,u.name as creator,v.name as account from invitations i join users u on u.id=i.creator left join users v on v.id=i.redeemed ${where} order by i.id desc limit 20 offset ?`,
        (page - 1) * 20,
      ),
    };
  }
  if (op === "role") {
    if (actor === id) fail("不能修改自己的角色");
    if (!Number.isSafeInteger(id) || typeof b.admin !== "boolean")
      fail("角色参数无效");
    const user = one("select admin,disabled from users where id=?", id);
    if (!user || user.disabled) fail("请先启用该账号");
    if (user.admin === Number(b.admin)) fail("角色已变更，请刷新");
    if (
      user.admin &&
      one("select count(*) as n from users where admin=1 and disabled=0").n <= 1
    )
      fail("至少保留一个管理员");
    run(
      "update users set admin=?,reset=null,until=null where id=?",
      Number(b.admin),
      id,
    );
    run("delete from sessions where user=?", id);
    return dashboard();
  }
  const target =
    Number.isSafeInteger(id) &&
    one("select disabled from users where id=? and admin=0", id);
  if (!target) fail("请选择普通账号");
  switch (op) {
    case "devices":
    case "remove":
      if (op === "remove") {
        if (
          !Number.isSafeInteger(b.deviceId) ||
          !run("delete from sessions where user=? and id=?", id, b.deviceId)
            .changes
        )
          fail("该账号下没有此设备，请刷新后重试");
      }
      return all(
        "select id,device,expires from sessions where user=? order by expires desc, id desc",
        id,
      );
    case "issue": {
      if (target.disabled) fail("请先启用该账号");
      const reset = token().slice(0, 14);
      run(
        "update users set reset=?,until=? where id=?",
        digest(reset),
        Date.now() + 900000,
        id,
      );
      return { reset };
    }
    case "enable":
      run("update users set disabled=0 where id=?", id);
      break;
    case "disable":
      social.removeUser(id);
      run("update users set disabled=1, reset=null, until=null where id=?", id);
      run("delete from rooms where host=?", id);
      run("delete from members where user=?", id);
      run("delete from sessions where user=?", id);
      break;
    case "revoke":
      run("delete from sessions where user=?", id);
      break;
    default:
      fail("管理操作不存在", 404);
  }
  return dashboard();
}

async function api(action, b, req, res) {
  const str = (k, max = 64, min = 1) => {
    const x = b[k];
    if (typeof x !== "string" || x.length > max || x.trim().length < min)
      fail("请检查 " + k + " 字段");
    return x.trim();
  };
  const ip = origin
    ? req.headers["x-real-ip"] || req.socket.remoteAddress
    : req.socket.remoteAddress;
  const sid = sessionKey(req.headers.cookie);
  const auth = () =>
    one(
      "select u.* from users u join sessions s on s.user=u.id where s.key=? and s.expires>? and disabled=0",
      sid,
      Date.now(),
    );
  const pw = () => {
    str("password", 128, 8);
    return b.password;
  };
  const check = async (u, p) => {
    if (
      !u ||
      u.disabled ||
      !timingSafeEqual(
        Buffer.from(u.pw),
        Buffer.from(await hash(p, u.pw.split(".")[0])),
      )
    )
      fail("用户名或密码错误，或账号已停用");
  };
  function login(id) {
    const raw = token();
    run(
      "insert into sessions(key,user,device,expires) values(?,?,?,?)",
      digest(raw),
      id,
      (req.headers["user-agent"] || "设备").slice(0, 150),
      Date.now() + 720 * hour,
    );
    sessionPresence.set(digest(raw), { user: id, at: Date.now() });
    setSession(res, raw);
    return {};
  }
  if (action === "config")
    return {
      relay: relay.ready(),
      invite: true,
      logged: !!auth(),
      publicOrigin: origin || null,
      version,
    };
  if (["register", "login", "reset"].includes(action)) {
    limit("auth" + ip, 20);
    const name = str("name", 24, 3).toLowerCase();
    if (!/^[a-z0-9_]+$/.test(name)) fail("用户名仅支持英文字母、数字和下划线");
    const find = () => one("select * from users where name=?", name);
    if (action === "login") {
      const u = find();
      await check(u, pw());
      if (find()?.pw !== u.pw || find().disabled) fail("账号状态已改变");
      return login(u.id);
    }
    if (action === "register") {
      const code =
        typeof b.invite === "string"
          ? b.invite.toUpperCase().replace(/[-\s]/g, "")
          : "";
      if (!/^[A-HJ-NP-Z2-9]{16}$/.test(code)) fail("请填写有效的一次性邀请码");
      const key = digest(code);
      if (
        !one(
          "select id from invitations where hash=? and used is null and revoked is null",
          key,
        )
      )
        fail("邀请码无效、已使用或已撤销");
      const password = await hash(pw());
      db.exec("begin immediate");
      try {
        if (find()) fail("用户名已存在");
        const uid = run(
          "insert into users(name,nick,pw) values(?,?,?)",
          name,
          b.nick ? str("nick", 24) : name,
          password,
        ).lastInsertRowid;
        if (
          !run(
            "update invitations set redeemed=?,used=? where hash=? and used is null and revoked is null",
            uid,
            Date.now(),
            key,
          ).changes
        )
          fail("邀请码无效、已使用或已撤销");
        const result = login(uid);
        db.exec("commit");
        return result;
      } catch (e) {
        db.exec("rollback");
        throw e;
      }
    }
    const password = await hash(pw()),
      u = find();
    if (
      !u ||
      u.disabled ||
      u.reset !== digest(str("reset")) ||
      u.until < Date.now()
    )
      fail("重置码无效或已过期");
    run("update users set pw=?,reset=null where id=?", password, u.id);
    run("delete from sessions where user=?", u.id);
    return login(u.id);
  }
  if (action === "networkCheck") {
    const ticket = str("ticket", 48, 48);
    return relay.check(ticket, b.clientOpen !== false, b.listening);
  }
  const u = auth();
  if (!u) fail("请重新登录", 401);
  const id = u.id;
  sessionPresence.set(sid, { user: id, at: Date.now() });
  if (action === "password") {
    limit("pass" + id, 8);
    await check(u, strRaw(b.old));
    const password = await hash(pw());
    if (auth()?.pw !== u.pw) fail("请重新登录", 401);
    run("update users set pw=?,reset=null where id=?", password, id);
    run("delete from sessions where user=?", id);
    return login(id);
  }
  function strRaw(x) {
    if (typeof x !== "string" || x.length > 128) fail("请输入原密码");
    return x;
  }
  function lookupRoom() {
    const r = b.code !== undefined
      ? one(summary + "where r.code=?", str("code", 6, 6))
      : one(summary + "where listed=1 and r.id=?", str("id"));
    if (!r || (b.id !== undefined && b.id !== r.id))
      fail("房间码错误或房间已结束");
    return r;
  }
  cleanup();
  // Hash outside the SQLite write transaction. Recheck session, room and seats
  // after awaiting, since another request may have joined or closed the room.
  let passwordHash = null;
  let verifiedRoom;
  if (action === "create" && b.roomPassword !== undefined && b.roomPassword !== "") {
    limit("roomPassword" + id, 12);
    validateRoomPassword(b.roomPassword);
    passwordHash = await hash(b.roomPassword);
  }
  if (action === "join" || action === "preview") {
    limit(action + id, 30);
    const r = lookupRoom();
    if (action === "preview") return r;
    if (r.locked && current(id) !== r.id) {
      const label = r.mode === "地址" ? "服务器密码" : "房间密码";
      if (!b.roomPassword) fail("请输入" + label);
      validateRoomPassword(b.roomPassword);
      const { password_hash: stored } = one(
        "select password_hash from rooms where id=?",
        r.id,
      );
      const candidate = await hash(b.roomPassword, stored.split(".")[0]);
      if (!timingSafeEqual(Buffer.from(stored), Buffer.from(candidate)))
        fail(label + "错误，请重试", 403);
      verifiedRoom = r.id;
    }
  }
  if (passwordHash || verifiedRoom) {
    if (auth()?.id !== id) fail("请重新登录", 401);
    cleanup();
  }
  let createdPassword;
  if (action === "admin" && b.op === "createUser") {
    if (!u.admin) fail("仅管理员可操作", 403);
    limit("createUser" + id, 12);
    createdPassword = await hash(pw());
    if (!auth()?.admin) fail("管理权限已改变，请重新登录", 403);
  }
  const tx = [
    "join", "joinMatch", "visibility", "create", "start", "leave", "admin", "chatSend",
  ].includes(action) || (action === "social" && social.mutates(b.op));
  if (!tx) return handleAction();
  db.exec("begin immediate");
  try {
    const result = handleAction();
    db.exec("commit");
    return result;
  } catch (error) {
    db.exec("rollback");
    throw error;
  }

  function handleAction() {
    const room = current(id);
    if (action === "state" && !b.monitorOnly) touchRoomActivity(room, id);
    switch (action) {
      case "chat":
        return chat.list(b, id);
      case "chatSend":
        return chat.send(b, u);
      case "social":
        return social.handle(b, id);
      case "presets":
        return presets();
      case "network":
        if (!room || room !== b.id) fail("请先进入房间");
        return relay.connect(room, id, sid, str("key", 64, 64), b.mesh === true, b.lan === true);
      case "disconnect":
        relay.disconnect(sid, b.id, b.key);
        return {};
      case "state":
        return {
          me: { id, name: u.name, nick: u.nick, admin: u.admin },
          room: details(room),
          rooms: b.channel ? channelRooms() : [],
          socialUnread: social.unreadCount(id),
        };
      case "logout":
        run("delete from sessions where key=?", sid);
        sessionPresence.delete(sid);
        setSession(res, "");
        break;
      case "nick":
        run("update users set nick=? where id=?", str("nick", 24), id);
        break;
      case "devices":
        return all(
          "select id,device,expires,key=? as mine from sessions where user=?",
          sid,
          id,
        );
      case "remove":
        run("delete from sessions where user=? and id=?", id, b.id);
        break;
      case "admin":
        if (!u.admin) fail("仅管理员可操作", 403);
        return manage(b, str, id, createdPassword);
      case "create": {
        if (room) fail("请先退出当前房间");
        const mode = str("mode"),
          rid = token().slice(0, 16),
          now = Date.now(),
          expires = mode === "地址" ? null : now + roomLifetimeMs;
        let code;
        do {
          code = String(randomInt(1000000)).padStart(6, "0");
        } while (one("select code from codes where code=?", code));
        const optional = (key, max, fallback) =>
          b[key] === undefined ? fallback : str(key, max, 0) || fallback;
        const info = mode === "组网" ? "127.0.0.1" : optional("info", 512, "127.0.0.1"),
          port = Number(b.port);
        if (
          !["地址", "组网"].includes(mode) ||
          !Number.isInteger(b.cap) ||
          b.cap < 2 ||
          b.cap > 8
        )
          fail("请检查联机方式或人数");
        if (!Number.isInteger(port) || port < 1 || port > 65535)
          fail("端口无效");
        if (
          mode === "地址" &&
          !isIP(info) &&
          (!/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(
            info,
          ) ||
            /^[0-9.]+$/.test(info))
        )
          fail("请单独填写 IP 或域名，端口填在下方");
        if (
          b.scene !== undefined &&
          (!Number.isInteger(b.scene) || b.scene < 0 || b.scene >= 8)
        )
          fail("请选择有效的房间背景");
        const protocol = str("protocol");
        if (mode === "组网" && !relay.ready()) fail("组网服务暂不可用");
        if (!["UDP", "TCP", "TCP+UDP"].includes(protocol))
          fail("协议无效");
        const game = str("game",40);
        const inherited = b.lan === undefined && one("select lan from game_presets where name=?",game)?.lan;
        const lan = lanRule(info !== "127.0.0.1" ? {mode:"off"} :
          inherited ? JSON.parse(inherited) : b.lan, game, port, protocol);
        run("insert into codes values(?,?)", code, (expires ?? now) + hour);
        run(
          `insert into rooms(
            id,code,host,title,game,version,cap,listed,mode,info,port,started,
            expires,protocol,last_presence,host_presence,password_hash,lan
          ) values(?,?,?,?,?,?,?,?,?,?,?,0,?,?,?,?,?,?)`,
          rid,
          code,
          id,
          optional("title", 32, u.nick + "的房间"),
          game,
          optional("version", 30, "未定义"),
          b.cap,
          Number(b.listed === true),
          mode,
          info,
          port,
          expires,
          protocol,
          now,
          now,
          passwordHash,
          JSON.stringify(lan),
        );
        run("insert into members values(?,?)", id, rid);
        if (b.scene !== undefined)
          run("insert into room_covers values(?,?)", rid, b.scene);
        break;
      }
      case "join": {
        const r = lookupRoom();
        if (room === r.id) break;
        if (r.locked && r.id !== verifiedRoom) fail("请重新输入房间密码", 403);
        if (room) fail("请先退出当前房间");
        if (r.total >= r.cap) fail("房间已满");
        if (
          r.version !== "未定义" &&
          b.version &&
          b.version !== "未定义" &&
          b.version !== r.version
        )
          fail("游戏版本不匹配");
        run("insert into members values(?,?)", id, r.id);
        social.recordPeers(r.id, id, r.game);
        touchRoomActivity(r.id, id);
        break;
      }
      case "joinMatch": {
        if (!room || b.id !== room) fail("请先加入该房间");
        const r = one("select started,host,mode from rooms where id=?", room);
        if (!r.started) fail("请等待房主确认开局");
        if (r.host === id) fail("房主已确认开局");
        if (r.mode === "组网") relay.requireOnline(room, id, sid);
        run(
          "insert into match_entries(user) values(?) on conflict(user) do nothing",
          id,
        );
        return details(room);
      }
      case "visibility": {
        if (!room || room !== b.id) fail("房间已结束或已切换");
        if (typeof b.listed !== "boolean") fail("请选择展示范围");
        if (
          !run(
            "update rooms set listed=? where id=? and host=?",
            Number(b.listed),
            room,
            id,
          ).changes
        )
          fail("仅房主可修改展示范围", 403);
        return details(room);
      }
      case "start":
      case "leave": {
        if (!room || b.id !== room) fail("房间已结束或已切换");
        const r = one("select mode,started,host from rooms where id=?", room);
        const host = r.host === id;
        if (action === "leave") {
          if (host) run("delete from rooms where id=?", room);
          else run("delete from members where user=?", id);
          break;
        }
        if (!host) fail("仅房主可操作", 403);
        if (r.started) break;
        if (r.mode === "组网") {
          relay.requireOnline(room, id, sid);
          const now = Date.now();
          run("update rooms set started=1,expires=?,last_presence=? where id=?",
            now + roomLifetimeMs, now, room);
          run("update codes set until=? where code=(select code from rooms where id=?)",
            now + roomLifetimeMs + hour, room);
        } else {
          run("update rooms set started=1 where id=?", room);
        }
        break;
      }
      default:
        fail("操作不存在", 404);
    }
    return {};
  }
}
const staticTypes = {
  ".html": "text/html;charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".webmanifest": "application/manifest+json",
};

function sendFile(path, res, userAgent = "") {
  let file = "dist/index.html";
  let type = "text/html;charset=utf-8";
  const client = /(?:^|\s)AlexB\/\d+\.\d+(?:\.\d+)*\s+(Windows|Android)\b/.test(userAgent);
  const promotion = !client && !["/admin", "/download"].includes(path) &&
    !/^\/(?:assets|images|fonts)\//.test(path) &&
    !/^\/downloads\/AlexB\.(apk|exe)$/.test(path) &&
    (!extname(path) || /\.html$/i.test(path));
  if (promotion) file = "dist/promo.html";
  if (/^\/downloads\/AlexB\.(apk|exe)$/.test(path)) {
    file = "." + path;
    type = path.endsWith(".apk")
      ? "application/vnd.android.package-archive"
      : "application/octet-stream";
  } else if (
    !promotion && path !== "/index.html" &&
    /^\/(?:(?:assets|images|fonts)\/)?[\w.-]+\.\w+$/.test(path)
  ) {
    const mime = staticTypes[extname(path).toLowerCase()];
    if (!mime) fail("文件不存在", 404);
    file = "dist" + path;
    type = mime;
  }
  if (!client && !promotion && file === "dist/index.html" && !["/admin", "/download"].includes(path))
    fail("文件不存在", 404);
  const bytes = readFileSync(file);
  if (file === "dist/promo.html") {
    const script = bytes.toString("utf8").match(/<script>([\s\S]*?)<\/script>/)?.[1];
    const policy = res.getHeader("Content-Security-Policy");
    if (script) res.setHeader("Content-Security-Policy", policy +
      "; script-src 'self' 'sha256-" + createHash("sha256").update(script.replace(/\r\n?/g, "\n")).digest("base64") + "'");
  }
  res.setHeader("Vary", "User-Agent");
  // 仅 Vite 生成且文件名带内容哈希的资源可永久复用。
  if (/^\/assets\/[\w.-]+-[\w-]{8}\.\w+$/.test(path))
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  res.setHeader("Content-Type", type);
  res.setHeader("Content-Length", bytes.length);
  res.end(bytes);
}

const http = createServer(async (req, res) => {
  try {
    const path = req.url.split("?")[0];
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; frame-ancestors 'none'; base-uri 'none'",
    );
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Cache-Control", "no-store");
    if (
      !origin &&
      !["127.0.0.1", "localhost"].includes(req.headers.host?.split(":")[0])
    )
      fail("请配置 ORIGIN 后再对外提供服务", 403);
    if (path.startsWith("/chat-images/")) {
      if (req.method !== "GET" || !/^\/chat-images\/[1-9]\d{0,14}$/.test(path)) fail("图片不存在", 404);
      cleanup();
      const user = one("select s.user from sessions s join users u on u.id=s.user where s.key=? and s.expires>? and u.disabled=0", sessionKey(req.headers.cookie), Date.now());
      if (!user) fail("请重新登录", 401);
      const image = chat.image(Number(path.slice(13)), user.user);
      res.setHeader("Content-Type", image.mime);
      res.setHeader("Content-Length", image.image.length);
      res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
      res.end(Buffer.from(image.image));
      return;
    }
    if (path.startsWith("/social-images/")) {
      if (req.method !== "GET" || !/^\/social-images\/[1-9]\d{0,14}$/.test(path)) fail("图片不存在", 404);
      cleanup();
      const user = one("select s.user from sessions s join users u on u.id=s.user where s.key=? and s.expires>? and u.disabled=0", sessionKey(req.headers.cookie), Date.now());
      if (!user) fail("请重新登录", 401);
      const image = social.image(Number(path.slice(15)), user.user);
      res.setHeader("Content-Type", image.mime);
      res.setHeader("Content-Length", image.image.length);
      res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
      res.end(Buffer.from(image.image));
      return;
    }
    if (path.startsWith("/api/")) {
      res.setHeader("Content-Type", "application/json");
      if (
        req.method !== "POST" ||
        req.headers["content-type"] !== "application/json" ||
        (req.headers.origin &&
          req.headers.origin !== (origin || "http://" + req.headers.host))
      )
        fail("请求来源无效", 403);
      let s = "";
      const bodyLimit = path === "/api/chatSend" || path === "/api/social" ? 720000 : 8192;
      req.setEncoding("utf8");
      for await (const part of req) {
        s += part;
        if (s.length > bodyLimit) fail("内容太长", 413);
      }
      let b;
      try {
        b = JSON.parse(s);
      } catch {
        fail("格式错误");
      }
      const action = path.slice(5);
      if (!b || typeof b !== "object" || Array.isArray(b) ||
          Object.entries(b).some(([key,x]) => {
            if (typeof x !== "object") return false;
            if (action === "social" && key === "users" && b.op === "groupCreate")
              return !Array.isArray(x) || x.length > 31 || !x.every(Number.isSafeInteger);
            return key !== "lan" || !(action === "create" || action === "admin") ||
              !x || Array.isArray(x) || Object.entries(x).some(([k,v]) =>
                !["group","port","mode"].includes(k) || typeof v === "object");
          })) fail("参数无效");
      const data = await api(action, b, req, res);
      if (!["state", "config", "networkCheck", "preview", "presets", "chat", "chatSend", "social"].includes(action))
        relay.sync();
      res.end(JSON.stringify(data));
      return;
    }
    sendFile(path, res, req.headers["user-agent"] || "");
  } catch (e) {
    if (!e.status && e.code !== "ENOENT") console.error(e);
    res.statusCode = e.status || (e.code === "ENOENT" ? 404 : 500);
    res.end(JSON.stringify({ error: e.status ? e.message : "服务暂不可用" }));
  }
});
relay.attach(http);
http.listen(Number(env.PORT || 8787), env.HOST || "127.0.0.1", () =>
  console.log("AlexB ready", env.PORT || 8787),
);
