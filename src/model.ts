export type Page =
  | "loading"
  | "auth"
  | "home"
  | "social"
  | "create"
  | "preview"
  | "room"
  | "profile"
  | "download"
  | "admin";
export type Member = { id: number; nick: string };
export type LanRule = {
  mode: "auto" | "query" | "announce" | "arc" | "bedrock" | "java" | "terraria" | "rusted" | "off";
  group: string;
  port: number;
};
export const defaultRule = (): LanRule => ({
  mode: "auto",
  group: "",
  port: 0,
});
export type User = Member & { name: string; admin: number };
export type Summary = {
  id: string;
  scene?: number | null;
  host: number;
  owner: string;
  title: string;
  game: string;
  version: string;
  listed: number;
  cap: number;
  total: number;
  expires: number | null;
  mode: string;
  locked: number;
  started: number;
};
export type Room = Summary & {
  roomLifetimeMs: number;
  roomIdleMs: number;
  network: {
    host: boolean;
    ready: boolean;
    address: string;
    connected: number[];
    targets?: {
      id: number;
      slot: number;
      address: string;
      listening?: string | null;
      lan?: boolean;
    }[];
  };
  members: (Member & { joined: number })[];
  lan?: LanRule;
  code: string;
  info: string;
  port: number;
  protocol: string;
};
export type State = { me: User; room: Room | null; rooms: Summary[]; socialUnread?: number };
export type Device = {
  id: number;
  device: string;
  expires: number;
  mine?: number;
};
export type Player = Member & {
  name: string;
  disabled: number;
  devices: number;
  room: string | null;
  online: boolean;
  networkOnline: boolean;
};
export type Preset = {
  id?: number;
  lan?: LanRule;
  name: string;
  port: number;
  protocol: string;
};
export type Role = User & { disabled: number };
export type Dashboard = {
  roles: Role[];
  privateRooms: Summary[];
  presets: Preset[];
  invite: boolean;
  users: Player[];
  rooms: Summary[];
  games: { game: string; rooms: number; players: number }[];
  service: { version: string; uptime: number; now: number };
};
export type Config = {
  relay?: boolean;
  invite: boolean;
  logged: boolean;
  version: string;
  publicOrigin: string | null;
};
export const games: Record<string, [number, string, string]> = {
  "我的世界 · 基岩版": [
    19132,
    "TCP+UDP",
    "游戏 → 服务器 → 添加服务器，分别填写地址和端口。请使用兼容的基岩版客户端。",
  ],
  "我的世界 · Java 版": [
    25565,
    "TCP",
    "多人游戏 → 直接连接，输入地址和端口。仅限兼容的 Java 版，注意模组一致。",
  ],
  铁锈战争: [
    5123,
    "TCP+UDP",
    "多人游戏 → 直接加入，输入地址和端口。双方需确认版本和模组一致。",
  ],
  泰拉瑞亚: [
    7777,
    "TCP",
    "多人模式 → 通过 IP 加入 → 选择角色，再输入地址和端口。请先确认平台与版本互通。",
  ],
  "Mindustry · 像素工厂": [
    6567,
    "TCP+UDP",
    "像素工厂 → 开始游戏 → 加入游戏 → 添加服务器，填写下方地址和端口。请确认游戏版本及模组相同。",
  ],
  自定义游戏: [
    12345,
    "UDP",
    "在游戏多人模式中选择直接连接，按房主提供的地址和端口加入。",
  ],
};
export const formatTime = (t: number) =>
  new Date(t).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
export const hasSpace = (r: Summary) => r.total < r.cap;
export const roomStatus = (r: Summary) =>
  !hasSpace(r) ? "已满" : r.started ? "已开局" : "等人中";
export const worlds = [
  "暮光城堡",
  "绯色山巅",
  "极光海岸",
  "金穗风车",
  "星环天文台",
  "花见神社",
  "浮空瀑布",
  "初雪小镇",
];
export function gameScene(game: string) {
  if (game.includes("我的世界")) return game.includes("Java") ? 3 : 0;
  if (game.includes("泰拉")) return 6;
  if (game.includes("铁锈")) return 4;
  return 2;
}
export const cover = (r: Summary) => r.scene ?? gameScene(r.game);
export function deviceName(d: string) {
  const os =
    ["Android", "iPhone", "iPad", "Windows", "Mac", "Linux"].find((s) =>
      d.includes(s),
    ) || "其他设备";
  const client = /AlexB/.test(d)
    ? "AlexB"
    : /Edg/.test(d)
      ? "Edge"
      : /Chrome/.test(d)
        ? "Chrome"
        : /Firefox/.test(d)
          ? "Firefox"
          : /Safari/.test(d)
            ? "Safari"
            : "浏览器";
  return os + " · " + client;
}
// The native shells append this marker after the embedded browser's user agent.
// Release numbering is independent of the native bridge capability version.
const client = navigator.userAgent.match(
  /(?:^|\s)AlexB\/(\d+)\.(\d+)(?:\.\d+)*\s+(Windows|Android)\b/,
);
export const clientPlatform = client?.[3];
const capability = navigator.userAgent.match(/(?:^|\s)AlexBCap\/(\d+)\b/);
export const supportsClient = (minor: number) =>
  !!client && (capability ? +capability[1] >= minor :
    +client[1] > 2 || (+client[1] === 2 && +client[2] >= minor));
export const native = supportsClient(0);
