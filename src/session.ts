import { ref, shallowRef, computed, reactive } from "vue";
import type { Page, User, Room, State, Summary, Config } from "./model";
import { native } from "./model";
export const page = ref<Page>("loading"),
  me = shallowRef<User>(),
  room = shallowRef<Room | null>(),
  rooms = shallowRef<Summary[]>([]),
  code = ref(""),
  preview = shallowRef<Summary>(),
  busy = ref(false),
  offline = ref(false),
  err = ref(""),
  notice = ref("");
export const config = reactive<Config>({
  invite: true,
  logged: false,
  publicOrigin: null,
  version: "1.3",
});
export const socialUnread = ref(0);
export const origin = computed(() => config.publicOrigin || location.origin);
export const site = computed(() => new URL(origin.value).host);
export const local = computed(() =>
  ["localhost", "127.0.0.1"].includes(new URL(origin.value).hostname),
);
export const adminMode = ref(location.pathname === "/admin");
let invitation = location.pathname.match(/^\/join\/([a-z0-9_-]+)\/(\d{6})$/i);
code.value = invitation?.[2] || "";
export const inviteCode = ref(code.value);
let flash: number,
  seq = 0,
  polling = false;
export function go(next: Page) {
  if (!native && !["loading", "auth", "admin", "download"].includes(next)) {
    location.assign("/");
    return;
  }
  if (next === "admin" || (!native && next === "auth")) adminMode.value = true;
  if (next === "download") adminMode.value = false;
  page.value = next;
  err.value = "";
  window.scrollTo(0, 0);
  const route =
    next === "admin" || (next === "auth" && adminMode.value)
      ? "/admin"
      : next === "download"
        ? "/download"
        : "/";
  if (!invitation && location.pathname !== route)
    history.replaceState(null, "", route);
}
export function notify(text: string) {
  notice.value = text;
  clearTimeout(flash);
  flash = window.setTimeout(() => (notice.value = ""), 2550);
}
export async function copy(value: string | number) {
  try {
    await navigator.clipboard.writeText(String(value));
    notify("已复制到剪贴板");
  } catch {
    window.prompt("复制以下内容", String(value));
  }
}
class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
export async function api<T = void>(
  action: string,
  data: object = {},
): Promise<T> {
  const abort = new AbortController();
  const t = window.setTimeout(() => abort.abort(), 12000);
  try {
    const res = await fetch("/api/" + action, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
      credentials: "same-origin",
      signal: abort.signal,
    });
    if (res.status === 401 && action !== "config") {
      clearUser();
      go("auth");
      Object.assign(config, await api<Config>("config"));
    }
    if (!res.headers.get("content-type")?.includes("application/json"))
      throw Error("站点没有响应，请检查服务器连接");
    const value = await res.json();
    if (!res.ok)
      throw new ApiError(value.error || "暂时无法完成操作", res.status);
    return value;
  } catch (e) {
    if (e instanceof TypeError || abort.signal.aborted)
      throw Error("连接失败，请检查网络和站点地址");
    throw e;
  } finally {
    clearTimeout(t);
  }
}
function clearUser() {
  seq++;
  me.value = undefined;
  room.value = null;
  rooms.value = [];
  socialUnread.value = 0;
  preview.value = undefined;
  code.value = inviteCode.value;
  notice.value = "";
  offline.value = false;
}
export async function task(work: () => Promise<unknown>) {
  if (busy.value) return;
  busy.value = true;
  err.value = "";
  seq++;
  try {
    await work();
  } catch (e) {
    err.value = e instanceof Error ? e.message : "操作失败，请重试";
  } finally {
    busy.value = false;
  }
}
export async function refresh(channel = page.value === "home") {
  const n = ++seq;
  const s = await api<State>("state", {
    channel,
    ...(page.value === "admin" || adminMode.value
      ? { monitorOnly: true }
      : {}),
  });
  if (n !== seq) return;
  offline.value = false;
  me.value = s.me;
  room.value = s.room;
  socialUnread.value = s.socialUnread || 0;
  if (channel) rooms.value = s.rooms;
  if (page.value === "room" && !s.room) {
    go("home");
    notify("房间已结束");
    await refresh(native);
  }
}
async function refreshPreview() {
  const active = preview.value;
  if (!active) return;
  const n = ++seq;
  try {
    // Both fields identify this invitation, even if a finished room's code is reused.
    const updated = await api<Summary>("preview", {
      id: active.id,
      code: code.value,
    });
    if (n === seq && page.value === "preview") {
      preview.value = updated;
      offline.value = false;
    }
  } catch (e) {
    if (n !== seq || page.value !== "preview") return;
    if (!(e instanceof ApiError) || e.status !== 400) throw e;
    preview.value = undefined;
    code.value = "";
    go("home");
    notify("房间已结束");
    await refresh(native);
  }
}
export async function poll() {
  if (
    polling ||
    busy.value ||
    document.hidden ||
    (!room.value && !["room", "home", "preview"].includes(page.value))
  )
    return;
  polling = true;
  try {
    if (page.value === "preview") {
      if (room.value) await refresh(false);
      await refreshPreview();
    } else await refresh();
  } catch {
    offline.value = !!me.value;
  } finally {
    polling = false;
  }
}
export async function home() {
  if (!native) { location.assign("/"); return; }
  adminMode.value = false;
  await refresh(true);
  go("home");
}
export async function init() {
  const cfg = await api<Config>("config");
  Object.assign(config, cfg);
  const download = location.pathname === "/download";
  if (cfg.logged) {
    await refresh(native);
    if (invitation) {
      page.value = "home";
      await lookup();
      return;
    }
    if (adminMode.value && me.value?.admin) {
      go("admin");
      return;
    }
    if (adminMode.value && !native) {
      await api("logout");
      clearUser();
      go("auth");
      throw Error("当前账号没有管理权限，请使用管理员账号登录");
    }
    if (adminMode.value) notify("当前账号没有管理权限");
    adminMode.value = false;
    if (!native && !download) { location.assign("/"); return; }
    go(download ? "download" : "home");
  } else {
    clearUser();
    go(download ? "download" : "auth");
  }
}
export async function logout() {
  const admin = adminMode.value || page.value === "admin";
  await api("logout");
  adminMode.value = admin;
  clearUser();
  go("auth");
  await init();
}
export async function lookup() {
  const id = invitation?.[1];
  invitation = null;
  inviteCode.value = "";
  history.replaceState(null, "", "/");
  preview.value = undefined;
  try {
    preview.value = await api<Summary>("preview", { code: code.value, id });
    go("preview");
  } catch (e) {
    if (id) code.value = "";
    throw e;
  }
}
export async function enter(r: Summary, byCode = false, roomPassword = "") {
  try {
    await api("join", {
      id: r.id,
      version: r.version,
      ...(roomPassword ? { roomPassword } : {}),
      ...(byCode ? { code: code.value } : {}),
    });
    code.value = "";
    await refresh(false);
    if (!room.value || room.value.id !== r.id) {
      await home();
      notify("房间已结束或已切换");
      return;
    }
    go("room");
  } catch (e) {
    if (page.value === "home") await refresh(true);
    throw e;
  }
}
export function back() {
  if (page.value === "download" && !me.value) {
    go("auth");
    return true;
  }
  if (["home", "auth", "loading"].includes(page.value)) return false;
  task(home);
  return true;
}
