import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { createSocket } from "node:dgram";
import { WebSocketServer } from "ws";

// Network identities are ephemeral and bound to a current room, member and login session.
// Private keys never cross the lobby API. No database or server file holds a client key.
export function createRelay({
  one, fail, limit, token, env, touchRoomActivity,
  origin = env.ORIGIN || "http://127.0.0.1:" + (env.PORT || 8787),
}) {
  const peers = new Map();
  let hub,
    server = "",
    seen = {},
    previous = "",
    lastReport = 0;
  const ready = () => !!server && Date.now() - lastReport < 6000;
  const alive = (p) =>
    !!(p && ready() && seen[p.key] && Date.now() - p.activity < 45000);
  const listeningNow = (p) => Date.now() - p.reported < 18000 ? p.listening : null;
  const status = (room) => {
    const list = [...peers.values()].filter((p) => p.id === room);
    const host = list.find((p) => p.slot === 2);
    return {
      ready: ready(),
      host: alive(host),
      address: host ? "10.77." + host.room + ".2" : "",
      connected: list.filter(alive).map((p) => p.user),
      targets: list
        .filter((p) => alive(p) && (p.mesh || p.slot === 2))
        .map((p) => ({
          id: p.user,
          slot: p.slot,
          address: "10.77." + p.room + "." + p.slot,
          listening: listeningNow(p),
          lan: p.lan,
        })),
    };
  };
  function start() {
    const child = spawn(env.ALEXB_HUB, [env.WG_PORT || "51820"], {
      stdio: ["pipe", "pipe", "inherit"],
      windowsHide: true,
    });
    hub = child;
    child.stdin.on("error", () => child.kill());
    child.on("error", (e) => console.error("组网服务无法启动", e.code));
    child.once("close", () => {
      server = "";
      seen = {};
      peers.clear();
      previous = "";
      setTimeout(start, 5000).unref();
    });
    createInterface({ input: child.stdout }).on("line", (line) => {
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        return;
      }
      if (!msg || typeof msg !== "object") return;
      if (
        !/^[a-f0-9]{64}$/.test(msg.public ?? "") &&
        !(
          msg.seen &&
          typeof msg.seen === "object" &&
          msg.traffic &&
          typeof msg.traffic === "object"
        )
      )
        return;
      if (msg.public && !/^[a-f0-9]{64}$/.test(msg.public)) return;
      lastReport = Date.now();
      if (msg.public) server = msg.public;
      if (msg.seen) {
        seen = msg.seen;
        for (const p of peers.values()) {
          const bytes = msg.traffic?.[p.key];
          if (seen[p.key] && bytes !== p.rx) {
            p.activity = lastReport;
            p.rx = bytes;
          }
        }
      }
    });
  }
  if (env.ALEXB_HUB && !process.argv.includes("--backup")) start();
  const valid = (p) =>
    one(
      `select 1 from members m join rooms r on r.id=m.room join sessions s on m.user=s.user
 where m.user=? and m.room=? and s.key=? and s.expires>? and (r.expires is null or r.expires>?)`,
      p.user,
      p.id,
      p.sid,
      Date.now(),
      Date.now(),
    );
  function sync() {
    if (!hub || !server) return;
    for (const [id, p] of peers) {
      // Keep the address during a network handover, never after membership or login expires.
      if (!valid(p) || Date.now() - p.activity > 390000) peers.delete(id);
    }
    const config = JSON.stringify(
      [...peers.values()].map(({ room, slot, port, protocol, key, mesh, lan }) => ({
        mesh,
        lan,
        room,
        slot,
        port,
        protocol,
        key,
      })),
    );
    if (previous !== config && hub.stdin.writable) {
      hub.stdin.write(config + "\n");
      previous = config;
    }
  }
  if (env.ALEXB_HUB) setInterval(sync, 1500).unref();
  function connect(id, user, sid, key, mesh = false, discover = false) {
    if (!ready()) fail("组网中转暂不可用，请重试");
    limit("wg" + user, 12);
    if (!/^[a-f0-9]{64}$/.test(key) || /^0+$/.test(key) || server === key)
      fail("无效的设备公钥");
    const r = one(
      "select host,port,protocol,mode,info,started,lan from rooms where id=?",
      id,
    );
    if (
      !r ||
      !(r.mode === "组网" || (r.mode === "地址" && r.info === "127.0.0.1"))
    )
      fail("本房间没有启用组网");
    const owner = r.host === user;
    sync();
    const list = [...peers.values()];
    if (list.some((p) => p.user !== user && p.key === key))
      fail("此公钥已被使用");
    let room = list.find((p) => p.id === id)?.room;
    if (!room) {
      room = 1;
      while (list.some((p) => p.room === room)) room++;
      if (room > 254) fail("专网容量已满");
    }
    let slot = owner ? 2 : 3;
    if (!owner) {
      if (!(mesh && r.started) && !status(id).host) fail("房主尚未连接专网");
      while (
        list.some((p) => p.id === id && p.slot === slot && p.user !== user)
      )
        slot++;
      if (slot > 9) fail("专网名额已满");
    }
    const ticket = token();
    const lan = mesh && discover && (!r.lan || !["off","arc"].includes(JSON.parse(r.lan).mode));
    peers.set(user, {
      mesh,
      lan,
      user,
      id,
      sid,
      ticket,
      key,
      room,
      slot,
      port: r.port,
      protocol: r.protocol,
      activity: Date.now(),
    });
    sync();
    return {
      site: origin,
      wgHost: env.WG_HOST || new URL(origin).hostname.replace(/^\[|\]$/g, ""),
      wgPort: Number(env.WG_PORT || 51820),
      mesh,
      room,
      slot,
      port: r.port,
      protocol: r.protocol,
      server,
      ticket,
    };
  }
  function check(ticket, clientOpen = false, listening) {
    const p = [...peers.values()].find((x) => x.ticket === ticket);
    const active = !!(p && valid(p));
    // Only a client poll counts. The WebSocket's own timer cannot keep a room alive.
    if (active && clientOpen) touchRoomActivity?.(p.id, p.user);
    if (active && ["", "TCP", "UDP", "TCP+UDP"].includes(listening) &&
        p.protocol.includes(listening)) {
      p.reported = Date.now();
      p.listening = listening;
    }
    return {
      active,
      online: active && alive(p),
      // No distinction between the lobby owner and other players.
      peerHosting: active && p.lan && alive(p) && [...peers.values()].some(
        other => other.id === p.id && other !== p && other.lan &&
          alive(other) && !!listeningNow(other)?.includes("UDP")),
      idleMs: active ? Math.max(0, Date.now() - p.activity) : 0,
    };
  }
  function disconnect(sid, id, key) {
    for (const [uid, p] of peers)
      if (p.sid === sid && p.id === id && p.key === key) peers.delete(uid);
    sync();
  }
  function requireOnline(id, uid, sid) {
    const p = peers.get(uid);
    if (
      !p ||
      p.id !== id ||
      p.sid !== sid ||
      !alive(p) ||
      (!p.mesh && !status(id).host)
    )
      fail("请先连接房间专网，并确认房主在线");
  }
  function attach(http) {
    if (!env.ALEXB_HUB) return;
    const ws = new WebSocketServer({
      noServer: true,
      maxPayload: 2048,
      perMessageDeflate: false,
    });
    const links = new Map();
    http.on("upgrade", (req, socket, head) => {
      const ticket = req.headers["x-alexb-network"];
      if (
        req.url !== "/room-wire" ||
        typeof ticket !== "string" ||
        !ready() ||
        !check(ticket).active
      )
        return socket.destroy();
      ws.handleUpgrade(req, socket, head, (stream) => {
        links.get(ticket)?.terminate();
        links.set(ticket, stream);
        const udp = createSocket("udp4");
        udp.on("error", () => stream.terminate());
        udp.on("message", (bytes) => {
          if (stream.readyState === 1 && stream.bufferedAmount < 1048576)
            stream.send(bytes);
        });
        let connected = false;
        udp.connect(Number(env.WG_PORT || 51820), "127.0.0.1", () => {
          connected = true;
        });
        stream.on("message", (bytes, binary) => {
          if (binary && connected && bytes.length >= 32 && bytes.length <= 1600)
            udp.send(bytes);
        });
        const poll = setInterval(() => {
          if (!check(ticket).active) stream.terminate();
        }, 3000);
        stream.on("error", () => stream.terminate());
        stream.on("close", () => {
          connected = false;
          clearInterval(poll);
          try {
            udp.close();
          } catch (e) {
            if (e.code !== "ERR_SOCKET_DGRAM_NOT_RUNNING")
              console.error(e.code);
          }
          if (links.get(ticket) === stream) links.delete(ticket);
        });
      });
    });
  }
  return {
    ready,
    status,
    sync,
    connect,
    disconnect,
    check,
    requireOnline,
    attach,
  };
}
