import { computed, ref, watch } from "vue";
import { api, room, me, origin, config } from "./session";
import { clientPlatform, supportsClient, type Room } from "./model";

type Reply = { id: string; result: string; error: string };
type Setup = {
  room: number;
  slot: number;
  port: number;
  protocol: string;
  server: string;
  ticket: string;
  wgHost: string;
  wgPort: number;
  site: string;
};
const bridge = window as Window & {
  chrome?: {
    webview?: {
      postMessage: (s: string) => void;
      addEventListener: (
        event: string,
        callback: (event: MessageEvent<Reply>) => void,
      ) => void;
    };
  };
  alexbWireReply?: (r: Reply) => void;
};
const isWindows = supportsClient(2) && clientPlatform === "Windows";
const isAndroid = supportsClient(2) && clientPlatform === "Android";
export const lanClient = supportsClient(3);
export const discovery = ref("");
const diagnostic = supportsClient(4);
export const recovering = ref(false);
const resilient = supportsClient(5);
export const supported = computed(
  () =>
    ["http:", "https:"].includes(location.protocol) &&
    origin.value === location.origin &&
    (isAndroid || isWindows),
);
export const available = computed(() => supported.value && config.relay);
let number = 0;
const pending = new Map<string, (r: Reply) => void>();
function answer(r: Reply) {
  if (r?.id) pending.get(r.id)?.(r);
}
if (isWindows)
  bridge.chrome?.webview?.addEventListener("message", (e) => answer(e.data));
if (isAndroid) bridge.alexbWireReply = answer;
function send(cmd: string, id: string, data: object = {}) {
  const s = JSON.stringify({ ...data, cmd, id });
  if (isWindows && bridge.chrome?.webview) bridge.chrome.webview.postMessage(s);
  else if (isAndroid) window.prompt("alexb-wire", s);
  else throw Error("请安装新版 AlexB 客户端");
}
function call(cmd: string, data: object = {}) {
  return new Promise<string>((resolve, reject) => {
    const id = String(++number);
    const timeout = window.setTimeout(
      () => {
        pending.delete(id);
        reject(Error("请确认系统授权后重新连接"));
      },
      ["status", "discovery", "health", "ports", "localPort"].includes(cmd)
        ? 4000
        : 75000,
    );
    pending.set(id, (r) => {
      clearTimeout(timeout);
      pending.delete(id);
      if (r.error) reject(Error(r.error));
      else resolve(r.result);
    });
    try {
      send(cmd, id, data);
    } catch (e) {
      clearTimeout(timeout);
      pending.delete(id);
      reject(e);
    }
  });
}
const activeRoom = ref(""),
  publicKey = ref(""),
  connected = ref(false);
export const linking = ref(false),
  wireError = ref("");
export const online = computed(
  () =>
    connected.value &&
    room.value?.id === activeRoom.value &&
    !!room.value?.network?.connected.includes(me.value?.id ?? -1),
);
export const mesh = supportsClient(7);
const ports = ref<Record<number, string>>({});
export const endpoints = computed(() => {
  const r = room.value;
  if (!mesh || !online.value || !r) return [];
  return (r.network.targets ?? [])
    .filter((p) => p.id !== me.value?.id)
    .map((p) => {
      const value = isWindows ? ports.value[p.slot] : p.address + ":" + r.port;
      return {
        id: p.id,
        nick: r.members.find((m) => m.id === p.id)?.nick ?? "队友",
        value,
      };
    })
    .filter((p) => !!p.value);
});
const mapped = ref(0);
const autoPort = isWindows && supportsClient(6) && !mesh;
export const joinPort = computed(() =>
  online.value && autoPort && room.value?.host !== me.value?.id
    ? mapped.value
    : room.value?.port,
);
async function readPort(r: Room, gen: number) {
  if (mesh && isWindows) {
    if (!Object.keys(ports.value).length) {
      const result = JSON.parse(await call("ports"));
      if (gen === generation) ports.value = result;
    }
    return;
  }
  if (!autoPort || r.host === me.value?.id) return;
  const port = Number(await call("localPort"));
  if (gen !== generation) return;
  if (
    !Number.isInteger(port) ||
    port < 20000 ||
    port >= 32000 ||
    port === r.port
  )
    throw Error("无法确认转发端口，请重新连接专网");
  mapped.value = port;
}
export const destination = computed(() =>
  isWindows && room.value?.host !== me.value?.id
    ? "127.0.0.1"
    : room.value?.network?.address || "",
);
export const canNetwork = (r: Room) =>
  r.mode === "组网" || (r.mode === "地址" && r.info === "127.0.0.1");
let generation = 0;
function resetMappings() {
  mapped.value = 0;
  ports.value = {};
  discovery.value = "";
  connected.value = false;
  recovering.value = false;
}
export async function disconnect() {
  const id = activeRoom.value,
    key = publicKey.value;
  generation++;
  resetMappings();
  activeRoom.value = publicKey.value = wireError.value = "";
  linking.value = false;
  if (!supported.value) return;
  send("stop", String(++number));
  if (key && id && me.value) await api("disconnect", { id, key });
}
export async function connect() {
  const r = room.value;
  if (!r || !canNetwork(r) || linking.value || online.value) return;
  if (!available.value) throw Error("需要新版客户端和可用的专网服务");
  const gen = ++generation;
  const ensure = () => {
    if (gen !== generation || room.value?.id !== r.id)
      throw Error("房间已切换");
  };
  linking.value = true;
  wireError.value = "";
  activeRoom.value = r.id;
  // Every new native helper may choose a new set of ports even in the same room.
  resetMappings();
  try {
    const key = await call("prepare");
    ensure();
    if (!/^[0-9a-f]{64}$/i.test(key)) throw Error("设备公钥无效");
    publicKey.value = key;
    const setup = await api<Setup>("network", {
      id: r.id,
      key: key.toLowerCase(),
      mesh,
    });
    ensure();
    if (
      (setup.slot === 2) !== (me.value?.id === r.host) ||
      setup.port !== r.port ||
      setup.protocol !== r.protocol ||
      setup.site !== origin.value ||
      !setup.wgHost ||
      !Number.isInteger(setup.wgPort) ||
      setup.wgPort < 1 ||
      setup.wgPort > 65535
    )
      throw Error("房间配置已变化");
    await call("start", {
      ...setup,
      key,
      mindustry: /mindustry|像素工厂/i.test(r.game) || r.port === 6567,
    });
    ensure();
    const deadline = Date.now() + 27000;
    while (Date.now() < deadline) {
      await new Promise((done) => setTimeout(done, 1000));
      ensure();
      const state = await api<{ active: boolean; online: boolean }>(
        "networkCheck",
        { ticket: setup.ticket },
      );
      ensure();
      if (!state.active) throw Error("专网配置已过期或已在另一台设备上连接");
      const local = await call("status");
      ensure();
      if (local === key && state.online) {
        const s = await api<{ room: Room }>("state");
        ensure();
        if (s.room?.id !== r.id) throw Error("房间已结束");
        await readPort(s.room, gen);
        ensure();
        room.value = s.room;
        connected.value = true;
        if (online.value) return;
      }
    }
    throw Error("未收到 WireGuard 握手，请检查网络后重试");
  } catch (e) {
    if (gen === generation) {
      await disconnect().catch(() => {});
      wireError.value = e instanceof Error ? e.message : "专网连接失败";
    }
    throw e;
  } finally {
    if (gen === generation) linking.value = false;
  }
}
watch(room, (r) => {
  if (activeRoom.value && r?.id !== activeRoom.value) {
    disconnect().catch(() => {});
    return;
  }
  if (!r || !canNetwork(r) || !supported.value || linking.value || !me.value)
    return;
  if (!r.network?.connected.includes(me.value.id) && !resilient) {
    connected.value = false;
    return;
  }
  const gen = generation;
  call("status")
    .then(async (key) => {
      if (gen !== generation || room.value?.id !== r.id) return;
      if (!key) {
        resetMappings();
        publicKey.value = "";
        return;
      }
      if (publicKey.value && publicKey.value !== key) return;
      activeRoom.value = r.id;
      publicKey.value = key;
      if (resilient) {
        const health = await call("health");
        if (gen !== generation || room.value?.id !== r.id) return;
        recovering.value =
          health === "recovering" ||
          !r.network.connected.includes(me.value!.id);
      }
      if (!mapped.value) await readPort(r, gen);
      if (gen !== generation) return;
      connected.value = !recovering.value;
      if (
        diagnostic &&
        (mesh || r.host !== me.value?.id) &&
        r.protocol.includes("UDP")
      ) {
        const text = await call("discovery").catch(() => "");
        if (gen === generation && room.value?.id === r.id)
          discovery.value = text;
      }
    })
    .catch((e) => {
      if (gen === generation) {
        connected.value = false;
        recovering.value = false;
        if (activeRoom.value && e instanceof Error) wireError.value = e.message;
      }
    });
});
