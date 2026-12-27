<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from "vue";
import {
  LayoutGrid,
  Gamepad2,
  RefreshCw,
  UsersRound,
  Radio,
  KeyRound,
  ArrowUpRight,
  Search,
  Server,
  MonitorSmartphone,
  Copy,
  ArrowLeft,
  LogOut,
  ChevronRight,
  Globe,
  ShieldCheck,
  Check,
} from "lucide-vue-next";
import {
  api,
  home,
  me,
  task,
  busy,
  logout,
  copy,
  err,
  notify,
  site,
} from "./session";
import {
  native,
  type Dashboard,
  type Summary,
  type Player,
  type Device,
  formatTime,
  deviceName,
  roomStatus,
} from "./model";
import Brand from "./Brand.vue";
import Avatar from "./Avatar.vue";
import Dialog from "./Dialog.vue";
import Roles from "./Roles.vue";
import Invites from "./Invites.vue";
import Presets from "./Presets.vue";
import Users from "./Users.vue";
const tabs = [
  ["概览", LayoutGrid],
  ["玩家管理", UsersRound],
  ["频道房间", Radio],
  ["邀请码管理", KeyRound],
  ["游戏预设", Gamepad2],
  ["角色管理", ShieldCheck],
  ["用户管理", UsersRound],
] as const;
const index = ref(0),
  data = ref<Dashboard>(),
  filter = ref(""),
  search = ref(""),
  devices = ref<Device[]>([]),
  target = ref<Player>(),
  reset = ref("");
const closing = ref<Summary>();
const managedRooms = computed(() => [
  ...(data.value?.rooms ?? []),
  ...(data.value?.privateRooms ?? []),
]);
async function forceClose() {
  const selected = closing.value;
  if (!selected) return;
  stamp++;
  data.value = await api<Dashboard>("admin", {
    op: "closeRoom",
    id: selected.id,
  });
  stale.value = false;
  closing.value = undefined;
  notify("已关闭「" + selected.title + "」");
}
const dialogOp = ref(""),
  deviceId = ref<number>();
const confirmText: Record<string, string> = {
  disable: "将停用账号，注销全部设备，并退出或解散该玩家所在的房间。",
  enable: "恢复此玩家的登录权限。",
  revoke: "该玩家所有设备都需要重新登录。",
  remove: "这台设备将退出登录。",
};
const results = computed(
  () =>
    data.value?.users.filter(
      (u) =>
        (!filter.value || +filter.value === u.disabled) &&
        (u.nick + " " + u.name)
          .toLowerCase()
          .includes(search.value.trim().toLowerCase()),
    ) || [],
);
const count = computed(
  () => data.value?.users.reduce((n, u) => n + u.devices, 0) || 0,
);
const seats = computed(
  () => data.value?.rooms.reduce((n, r) => n + r.total, 0) || 0,
);
const uptime = computed(() => {
  const t = data.value?.service.uptime || 0;
  return t >= 86400
    ? Math.floor(t / 86400) + " 天 " + Math.floor((t / 3600) % 24) + " 小时"
    : t >= 3600
      ? Math.floor(t / 3600) + " 小时 " + Math.floor((t / 60) % 60) + " 分钟"
      : t >= 60
        ? Math.floor(t / 60) + " 分钟"
        : t + " 秒";
});
const overview = computed(
  () =>
    [
      [UsersRound, "玩家账号", data.value?.users.length, 1],
      [MonitorSmartphone, "有效设备", count.value, 1],
      [Radio, "频道房间", data.value?.rooms.length, 2],
      [Globe, "频道成员", seats.value, 2],
    ] as const,
);
function switchTab(i: number) {
  index.value = i;
  search.value = filter.value = err.value = "";
  window.scrollTo(0, 0);
}
let timer: number,
  stamp = 0;
const stale = ref(false);
async function load() {
  const n = ++stamp;
  const d = await api<Dashboard>("admin");
  if (n === stamp) {
    data.value = d;
    stale.value = false;
  }
}
async function update() {
  if (busy.value || document.hidden || target.value || dialogOp.value || closing.value ||
      document.querySelector("dialog[open]"))
    return;
  try {
    await load();
  } catch {
    stale.value = true;
  }
}
onMounted(() => {
  load().catch((e) => {
    err.value = e.message;
  });
  timer = window.setInterval(update, 10000);
});
onUnmounted(() => clearInterval(timer));
async function manage(u: Player) {
  reset.value = "";
  dialogOp.value = "";
  devices.value = await api<Device[]>("admin", { op: "devices", id: u.id });
  target.value = u;
}
function close() {
  if (!busy.value) {
    target.value = undefined;
    closing.value = undefined;
    dialogOp.value = "";
    err.value = reset.value = "";
  }
}
async function issue() {
  reset.value = (
    await api<{ reset: string }>("admin", { op: "issue", id: target.value?.id })
  ).reset;
}
async function run() {
  const op = dialogOp.value;

  if (!target.value) return;
  stamp++;
  const id = target.value.id;
  if (op === "remove") {
    devices.value = await api<Device[]>("admin", {
      op,
      id,
      deviceId: deviceId.value,
    });
    await load();
  } else {
    data.value = await api<Dashboard>("admin", { op, id });
    target.value = undefined;
  }
  dialogOp.value = "";
  notify("操作已完成");
}
</script>
<template>
  <div class="console">
    <aside>
      <button class="text" @click="task(home)"><Brand /></button>
      <nav class="admin-tabs">
        <button
          v-for="([label, icon], n) in tabs"
          :disabled="busy"
          :class="{ active: index === n }"
          @click="switchTab(n)"
        >
          <component :is="icon" />{{ label }}
        </button>
      </nav>
      <div class="rail-bottom">
        <button class="text" @click="task(home)"><ArrowLeft />返回{{native ? "大厅" : "项目介绍"}}</button>
        <div class="person" v-if="me">
          <Avatar :id="me.id" />
          <div class="grow">
            <strong>{{ me.nick }}</strong><small>管理员</small>
          </div>
          <button class="text" aria-label="退出登录" @click="task(logout)">
            <LogOut />
          </button>
        </div>
      </div>
    </aside>
    <main>
      <div class="line dash-head">
        <span><ShieldCheck />管理后台 <i>/</i> {{ tabs[index][0] }}</span>
        <div class="actions">
          <small v-if="data">{{
            stale
              ? "更新失败"
              : "更新于 " +
                new Date(data.service.now).toLocaleTimeString("zh-CN", {
                  hour12: false,
                })
          }}</small><button
            class="icon"
            aria-label="刷新"
            :disabled="busy"
            @click="task(load)"
          >
            <RefreshCw /></button
          ><button class="mobile text" @click="task(home)">{{native ? "回大厅" : "项目介绍"}}</button>
          <button class="icon admin-mobile-logout" aria-label="退出登录" :disabled="busy" @click="task(logout)"><LogOut /></button>
        </div>
      </div>
      <p class="alert admin-error" v-if="err && !target && !dialogOp && !closing" role="alert">
        {{ err }}
      </p>
      <template v-if="data">
        <div :key="index" class="slide-in">
          <template v-if="index === 0">
            <div class="overview-title">
              <div>
                <h1>大厅概览<em>.</em></h1>
                <span class="muted"><i class="dot" />{{ site }}</span>
                <p class="note">可在频道房间中关闭房间。VPN 权限由玩家在客户端授权。</p>
              </div>
              <img src="/images/world-0.png" alt="" />
            </div>
            <div class="metrics">
              <button
                v-for="[icon, label, value, i] in overview"
                @click="switchTab(i)"
              >
                <span><component :is="icon" />{{ label }}</span
                ><b>{{ value }}</b
                ><ArrowUpRight />
              </button>
            </div>
            <div class="stats">
              <section class="panel">
                <div class="line">
                  <h3>游戏分布</h3>
                  <button class="link" @click="switchTab(2)">
                    查看频道<ChevronRight />
                  </button>
                </div>
                <div
                  v-if="data.games.length"
                  v-for="(g, i) in data.games"
                  class="bar"
                  :key="g.game"
                >
                  <div class="line">
                    <strong>{{ g.game }}</strong><small
                      >{{ g.rooms }} 间 · {{ g.players }} 人</small
                    >
                  </div>
                  <div>
                    <i
                      :style="{
                        width: (g.rooms / data.rooms.length) * 100 + '%',
                        background: [
                          'var(--acid)',
                          '#6cdace',
                          '#d3bbff',
                          '#ffb879',
                        ][i % 4],
                      }"
                    ></i>
                  </div>
                </div>
                <div v-else class="zero"><Radio />暂无频道房间</div>
              </section>
              <section class="panel">
                <h3><Server />服务状态</h3>
                <dl>
                  <dt>大厅服务</dt>
                  <dd :class="{ accent: !stale }">
                    {{ stale ? "连接中断" : "正常运行" }}
                  </dd>
                  <dt>本次运行</dt>
                  <dd>{{ uptime }}</dd>
                  <dt>服务版本</dt>
                  <dd>V{{ data.service.version }}</dd>
                  <dt>注册方式</dt>
                  <dd>
                    <button class="link" @click="switchTab(3)">
                      仅限邀请<ChevronRight />
                    </button>
                  </dd>
                </dl>
              </section>
            </div>
          </template>
          <template v-if="index < 2">
            <div class="line subhead">
              <component :is="index === 1 ? 'h1' : 'h2'"
                >{{ index === 1 ? "玩家管理" : "最近注册"
                }}<em v-if="index === 1">.</em></component
              >
              <button v-if="index === 0" class="link" @click="switchTab(1)">
                全部玩家<ArrowUpRight />
              </button>
            </div>
            <div v-if="index === 1" class="filters">
              <div class="field">
                <Search /><input
                  placeholder="搜索用户名或昵称"
                  v-model="search"
                />
              </div>
              <select v-model="filter" aria-label="账号状态">
                <option value="">全部状态</option>
                <option value="0">正常</option>
                <option value="1">已停用</option>
              </select>
            </div>
            <div class="table-wrap people-table">
              <table>
                <thead>
                  <tr>
                    <th>玩家</th>
                    <th>账号状态</th>
                    <th>大厅在线</th>
                    <th>专网在线</th>
                    <th>有效设备</th>
                    <th>所在频道房间</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="p in results.slice(0, index ? undefined : 5)"
                    :key="p.id"
                  >
                    <td>
                      <div class="person">
                        <Avatar :id="p.id" />
                        <div>
                          <strong>{{ p.nick }}</strong><small
                            >@{{ p.name }}</small
                          >
                        </div>
                      </div>
                    </td>
                    <td>
                      <span :class="p.disabled ? 'danger' : 'accent'"
                        ><i class="dot" />{{
                          p.disabled ? "已停用" : "正常"
                        }}</span
                      >
                    </td>
                    <td>
                      <span :class="p.online ? 'accent' : 'muted'">
                        <i class="dot" :class="{ off: !p.online }" />
                        {{ p.online ? "在线" : "离线" }}
                      </span>
                    </td>
                    <td>
                      <span :class="p.networkOnline ? 'accent' : 'muted'">
                        <i class="dot" :class="{ off: !p.networkOnline }" />
                        {{ p.networkOnline ? "已连接" : "未连接" }}
                      </span>
                    </td>
                    <td>{{ p.devices }}</td>
                    <td>
                      {{
                        managedRooms.find((r) => r.id === p.room)?.title || "—"
                      }}
                    </td>
                    <td>
                      <button class="soft" @click="task(() => manage(p))">
                        管理
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
              <div class="zero" v-if="!results.length">
                {{ search || filter ? "没有找到匹配的玩家" : "还没有玩家注册" }}
              </div>
            </div>
            <p class="note">
              大厅在线表示最近 45 秒内访问过大厅。连接在线表示服务端近期确认该成员的连接状态。
            </p>
          </template>
          <template v-if="index === 2">
            <h1>频道房间<em>.</em></h1>
            <p>仅凭码房间只在此处列出，不计入频道统计。关闭房间将移出所有成员。</p>
            <div class="table-wrap rooms-table">
              <table>
                <thead>
                  <tr>
                    <th>房间名</th>
                    <th>游戏 / 版本</th>
                    <th>房主</th>
                    <th>成员</th>
                    <th>状态</th>
                    <th>到期时间</th>
                    <th>房间开放</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="r in managedRooms" :key="r.id">
                    <td>{{ r.title }}<small v-if="!r.listed">仅凭码</small></td>
                    <td>
                      {{ r.game }}<small>{{ r.version || "未定义" }}</small>
                    </td>
                    <td>{{ r.owner }}</td>
                    <td>{{ r.total }} / {{ r.cap }}</td>
                    <td>{{ roomStatus(r) }}</td>
                    <td>{{ r.expires === null ? "长期保留" : formatTime(r.expires) }}</td>
                    <td>
                      <button
                        class="room-switch"
                        role="switch"
                        aria-checked="true"
                        :aria-label="'强制关闭「' + r.title + '」'"
                        title="强制关闭房间"
                        :disabled="busy"
                        @click="closing = r; err = ''"
                      ><span /></button>
                    </td>
                  </tr>
                </tbody>
              </table>
              <div v-if="!managedRooms.length" class="zero">暂无房间</div>
            </div>
          </template>
          <Presets
            v-if="index === 4"
            :items="data.presets"
            @updated="
              (value) => {
                stamp++;
                data = value;
              }
            "
          />
          <Users v-if="index === 6" :items="data.roles" @updated="(value) => { stamp++; data = value; }" />
          <Invites v-if="index === 3" /><Roles
            v-if="index === 5"
            :items="data.roles"
            @updated="
              (v) => {
                stamp++;
                data = v;
              }
            "
          /></div
      ></template>
    </main>
    <Dialog v-if="closing" @close="close">
      <template #title>强制关闭房间？</template>
      <p>将关闭 {{ closing.owner }} 的「{{ closing.title }}」，移出全部成员并使邀请链接和房间码失效。</p>
      <div v-if="err" role="alert" class="alert">{{ err }}</div>
      <div class="actions">
        <button :disabled="busy" @click="close">取消</button>
        <button :disabled="busy" class="destructive" @click="task(forceClose)">确认关闭</button>
      </div>
    </Dialog>
    <Dialog v-else-if="target || dialogOp" @close="close">
      <template #title>{{ dialogOp ? "确认操作" : "管理玩家" }}</template>
      <div v-if="dialogOp">
        <p>{{ confirmText[dialogOp] }}</p>
        <div class="actions">
          <button :disabled="busy" @click="dialogOp = ''; err = ''">取消</button
          ><button :disabled="busy" class="destructive" @click="task(run)">
            确认
          </button>
        </div>
      </div>
      <template v-else-if="target">
        <div class="person">
          <Avatar :id="target.id" />
          <div>
            <strong>{{ target.nick }}</strong><small>@{{ target.name }}</small>
          </div>
        </div>
        <div class="line">
          <h3>登录设备</h3>
          <button
            v-if="devices.length"
            class="link"
            @click="dialogOp = 'revoke'"
          >
            撤销全部设备
          </button>
        </div>
        <p v-if="!devices.length">暂无有效登录设备。</p>
        <div class="device" v-for="d in devices" :key="d.id">
          <MonitorSmartphone />
          <div class="grow">
            {{ deviceName(d.device)
            }}<small>{{ formatTime(d.expires) }} 到期</small>
          </div>
          <button
            @click="
              deviceId = d.id;
              dialogOp = 'remove';
            "
          >
            移除
          </button>
        </div>
        <div v-if="reset" class="connect">
          <button @click="copy(reset)">
            <code>{{ reset }}</code><Copy />
          </button>
          <p>重置码 15 分钟内仅可用一次，请私发给玩家。</p>
        </div>
        <div class="actions">
          <button v-if="!target.disabled" :disabled="busy" @click="task(issue)">
            生成重置码
          </button>
          <button
            class="soft danger"
            @click="dialogOp = target.disabled ? 'enable' : 'disable'"
          >
            {{ target.disabled ? "启用账号" : "停用账号" }}
          </button>
        </div>
      </template>
      <div v-if="err" role="alert" class="alert">{{ err }}</div>
    </Dialog>
  </div>
</template>
<style scoped>
.admin-mobile-logout {
  display: none;
}
.console:has(dialog[open]) .admin-error {
  display: none;
}
@media (max-width: 1020px) {
  .admin-mobile-logout {
    display: inline-flex;
  }
}
.room-switch {
  background: transparent;
  border: 0;
  padding: 0;
  min-height: 42px;
  width: 48px;
}
.room-switch span {
  display: flex;
  justify-content: flex-end;
  background: var(--acid);
  border-radius: 20px;
  padding: 3px;
  width: 42px;
}
.room-switch span::after {
  content: "";
  background: #101c1a;
  border-radius: 50%;
  width: 18px;
  height: 18px;
}
@media (max-width: 800px) {
  .rooms-table tr td:nth-child(6) {
    grid-column: 1;
    align-self: center;
  }
  .rooms-table tr td:nth-child(7) {
    grid-column: 2;
  }
}
</style>
