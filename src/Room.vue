<script setup lang="ts">
import { computed, ref } from "vue";
import {
  Link,
  Copy,
  Play,
  Check,
  DoorOpen,
  Clock,
  ArrowRight,
  Crown,
  UserRound,
  Cable,
  Unplug,
  LoaderCircle,
  Radio,
  LockKeyhole,
  MessageCircle,
} from "lucide-vue-next";
import {
  room,
  preview,
  code,
  page,
  busy,
  go,
  api,
  me,
  task,
  refresh,
  notify,
  copy,
  origin,
} from "./session";
import {
  games,
  roomStatus,
  hasSpace,
  cover,
  formatTime,
  type Room,
} from "./model";
import World from "./World.vue";
import Avatar from "./Avatar.vue";
import JoinButton from "./JoinButton.vue";
import Dialog from "./Dialog.vue";
import RoomChat from "./RoomChat.vue";
import {
  available,
  lanClient,
  mesh,
  roomLan,
  terrariaLan,
  presetLan,
  needsPresetUpgrade,
  endpoints,
  ownEndpoint,
  recovering,
  canNetwork,
  online,
  linking,
  connect,
  disconnect,
  destination,
  joinPort,
  wireError,
  supported,
} from "./wire";
function durationLabel(ms: number) {
  if (ms % 3600000 === 0) return ms / 3600000 + " 小时";
  if (ms % 60000 === 0) return ms / 60000 + " 分钟";
  return ms / 1000 + " 秒";
}
const host = computed(() => room.value?.host === me.value?.id);
const networked = computed(() => room.value?.mode === "组网");
const address = computed(() =>
  networked.value || online.value ? destination.value : room.value?.info || "",
);
const peerView = computed(
  () => mesh && online.value && canNetwork(room.value!),
);
const roster = computed(() =>
  room.value?.members.map((m) => ({
    ...m,
    target: peerView.value
      ? endpoints.value.find((p) => p.id === m.id)
      : undefined,
  })),
);
const ruleLabel = computed(() => {
  const rule = room.value?.lan;
  if (!rule || rule.mode === "off") return "";
  return (rule.group || "广播") + " · UDP " + rule.port;
});
const netReady = computed(
  () => !!(online.value && (mesh || room.value?.network?.host)),
);
const connecting = computed(() =>
  linking.value ? "连接中…" : online.value ? "已连接到游戏房间" : "连接游戏房间",
);
const confirm = ref(false);
function openChat() {
  const input = document.getElementById("room-chat-input");
  input?.scrollIntoView({ behavior: "smooth", block: "center" });
  input?.focus({ preventScroll: true });
}
async function changeVisibility() {
  const r = room.value;
  if (!r) return;
  const updated = await api<Room>("visibility", {
    id: r.id,
    listed: !r.listed,
  });
  room.value = updated;
  notify(
    updated.listed ? "已发布到好友频道" : "已从频道隐藏，现有成员仍可留在房间",
  );
}
const joined = computed(
  () => !!room.value?.members.find((m) => m.id === me.value?.id)?.joined,
);
const success = ref("");
const loopback = computed(
  () => room.value?.mode === "地址" && room.value.info === "127.0.0.1",
);
async function joinMatch() {
  if (!room.value) return;
  if (networked.value && !netReady.value) await connect();
  if (!room.value || joined.value) return;
  const id = room.value.id;
  const updated = await api<Room>("joinMatch", { id });
  if (room.value?.id !== id || updated.id !== id) return;
  room.value = updated;
  if (joined.value) success.value = id;
}
async function act(op: string) {
  if (!room.value) return;
  if (op === "start" && networked.value && !online.value) await connect();
  if (!room.value) return;
  await api(op, { id: room.value.id });
  if (op === "leave") {
    confirm.value = false;
    room.value = null;
    go("home");
    await refresh(true);
  } else {
    await refresh();
    notify("已确认开局，有空位时好友可中途加入");
  }
}
const shareUrl = computed(
  () => origin.value + "/join/" + room.value?.id + "/" + room.value?.code,
);
const instruction = computed(() => {
  const r = room.value;
  if (!r) return "";
  if (networked.value || online.value) {
    if (mesh && online.value) {
      const arc = r.lan
        ? r.lan.mode === "arc"
        : r.protocol.includes("UDP") &&
          (/mindustry|像素工厂/i.test(r.game) || r.port === 6567);
      return (
        "任何成员都可以在游戏里开服。" +
        (arc
          ? "像素工厂请选择加入游戏 → 本地服务器 → 刷新。未搜到时，复制开服成员的连接地址。"
          : "在成员列表找到开服玩家，使用你这台设备显示的地址和端口加入。" +
            (Object.hasOwn(games, r.game) ? games[r.game][2] : ""))
      );
    }
    if (host.value)
      return "请在这台设备上保持游戏主机运行，使用游戏实际监听的端口。离开大厅页面后请保留 AlexB 进程。";
    if (!supported.value)
      return "请在新版 Windows 或 Android 客户端中登录云端大厅，再连接专网。";
    if (!mesh && !r.network?.host) return "等待房主连接专网后再加入。";
    if (!online.value)
      return "点击加入对局时会自动连接专网。Android 首次使用需授权 VPN。";
    if (
      lanClient &&
      r.protocol.includes("UDP") &&
      (/mindustry|像素工厂/i.test(r.game) || r.port === 6567)
    )
      return "打开游戏的局域网列表，刷新后点选房间。若游戏没有显示房间，可用下方地址和端口手动加入。";
    return (
      (Object.hasOwn(games, r.game) ? games[r.game] : games["自定义游戏"])[2] +
      (address.value === "127.0.0.1"
        ? " 加入时请使用此处显示的本机地址和端口。"
        : "")
    );
  }
  if (loopback.value)
    return "127.0.0.1 指向你自己的设备。异地联机请向房主索取可访问的游戏服地址。";
  if (r.mode === "地址")
    return (
      Object.hasOwn(games, r.game) ? games[r.game] : games["自定义游戏"]
    )[2];
  return r.mode === "口令"
    ? "打开游戏，在加入界面输入以下游戏口令。"
    : "请联系房主获取连接方式。";
});
</script>
<template>
  <section v-if="page === 'preview' && preview" class="preview">
    <World compact :fixed="cover(preview)"
      ><small>房间邀请 · {{ code }}</small>
      <h1>{{ preview.title }}</h1></World
    >
    <div class="panel fields">
      <h2>{{ preview.game }}</h2>
      <div class="line">
        <p>版本 {{ preview.version || "未定义" }}</p>
        <span>{{ roomStatus(preview) }}</span>
      </div>
      <div class="line">
        <span class="person"
          ><Avatar :id="preview.host" />{{ preview.owner }}</span
        ><b>{{ preview.total }} / {{ preview.cap }} 人</b>
      </div>
      <p>请核对双方的游戏版本及平台是否兼容。</p>
      <JoinButton
        :key="preview.id"
        :item="preview"
        by-code
        class="primary submit"
        :disabled="busy || (room?.id !== preview.id && !hasSpace(preview))"
      >
        {{
          room?.id === preview.id
            ? "回到房间"
            : hasSpace(preview)
              ? "确认加入"
              : roomStatus(preview)
        }}<ArrowRight />
      </JoinButton>
    </div>
  </section>
  <template v-else-if="room">
    <World compact :fixed="cover(room)" class="room-banner">
      <span class="status"
        ><i class="dot" />{{
          room.started ? "已开局 · 房主确认" : roomStatus(room)
        }}　/　{{ room.listed ? "好友频道" : "仅凭码" }}</span
      >
      <h1>{{ room.title }}</h1>
      <div class="actions">
        <button class="code" @click="copy(room.code)">
          <small>房间码</small><b>{{ room.code }}</b
          ><Copy /></button
        ><button class="primary" @click="copy(shareUrl)">
          <Link />复制邀请链接
        </button>
        <button class="code" @click="openChat"><MessageCircle />房间聊天</button>
        <button
          v-if="host"
          class="code visibility"
          :disabled="busy"
          @click="task(changeVisibility)"
        >
          <component :is="room.listed ? LockKeyhole : Radio" />{{
            room.listed ? "改为仅凭码" : "发布到好友频道"
          }}
        </button>
      </div>
    </World>
    <div class="split">
      <section class="panel">
        <div class="line">
          <h2>房间成员</h2>
          <b>{{ room.total }} / {{ room.cap }}</b>
        </div>
        <div class="roster">
          <div v-for="m in roster" :key="m.id" class="person">
            <Avatar :id="m.id" /><strong>{{ m.nick }}</strong
            ><small v-if="m.id === me?.id">我</small>
            <div v-if="peerView" class="roster-address">
              <button v-if="m.id === me?.id && ownEndpoint"
                aria-label="复制我的虚拟地址" @click="copy(ownEndpoint)">{{ ownEndpoint }}<Copy /></button>
              <small v-else-if="m.id === me?.id">正在获取游戏地址…</small>
              <template v-else-if="m.target?.value">
                <button
                  :title="m.target.status"
                  :aria-label="'复制' + m.nick + '的连接地址'"
                  @click="copy(m.target.value)"
                >
                  {{ m.target.value }}<Copy />
                </button>
                <small v-if="!m.target.checked" class="pending-server">{{
                  m.target.status
                }}</small>
              </template>
              <small v-else>{{ m.target?.status ?? "尚未连接房间" }}</small>
            </div>
            <span v-if="room.host === m.id" class="accent"><Crown />房主</span>
            <span v-else-if="m.joined" class="accent"><Check />已加入对局</span>
          </div>
          <div class="person muted" v-if="room.cap > room.total">
            <span class="blank"><UserRound /></span>等待好友加入
          </div>
        </div>
        <div class="actions">
          <button
            v-if="host && !room.started"
            class="primary"
            :disabled="busy || (networked && !available)"
            @click="task(() => act('start'))"
          >
            <Play />{{ linking ? "连接中…" : "确认开局" }}</button
          ><button
            v-if="!host && room.started"
            class="primary"
            :disabled="
              busy ||
              (joined && (!networked || netReady)) ||
              (networked && (!available || (!mesh && !room.network?.host)))
            "
            @click="task(joinMatch)"
          >
            <component :is="joined ? Check : Play" />{{
              linking
                ? "连接中…"
                : joined
                  ? networked && !netReady
                    ? "重新连接"
                    : "已加入对局"
                  : "加入对局"
            }}</button
          ><button class="danger soft" @click="confirm = true">
            <DoorOpen />{{ host ? "解散" : "退出" }}房间
          </button>
        </div>
      </section>
      <section class="panel">
        <h2>{{ room.game }}</h2>
        <p>版本 {{ room.version || "未定义" }} · 请核对跨端兼容性</p>
        <div
          v-if="canNetwork(room) && (networked || available)"
          class="wire-panel"
        >
          <div class="line">
            <strong><Cable /> 游戏专网</strong
            ><span :class="{ accent: online }">{{
              recovering
                ? "正在恢复"
                : online
                  ? "已连接到游戏房间"
                  : linking
                    ? "正在连接"
                    : "未连接"
            }}</span>
          </div>
          <p v-if="!supported">请升级 AlexB 客户端后使用异地联机。</p>
          <p v-else-if="!room.network?.ready">暂时连接不到游戏房间，请稍后重试。</p>
          <template v-else>
            <p v-if="recovering">
              网络中断，正在自动重连。请保留 AlexB
              运行，恢复后如游戏已掉线，请在游戏内重新加入。
            </p>
            <p v-else-if="linking">
              正在连接游戏房间，请稍候…
            </p>
            <p v-else-if="mesh">
              {{ online ? "你已连接成功，可以切换到游戏。" : "连接后即可与房间里的好友联机。" }}请保持 AlexB 运行。
            </p>
            <p v-else-if="host">
              只共享这台设备的 {{ room.protocol }}
              {{ room.port }} 端口。请确认是游戏端口，并保持 AlexB 运行。
            </p>
            <p v-else>
              {{
                room.network.host
                  ? "房主专网在线。游戏需支持按地址加入。"
                  : "等待房主连接专网…"
              }}
            </p>
            <div class="actions">
              <button
                class="soft"
                v-if="online || recovering"
                :disabled="busy"
                @click="task(disconnect)"
              >
                <Unplug />断开连接
              </button>
              <button
                v-else
                class="soft"
                :disabled="
                  busy ||
                  (!host && !room.network.host && !(mesh && room.started))
                "
                @click="task(connect)"
              >
                <LoaderCircle v-if="linking" class="spin" />{{ connecting }}
              </button>
              <small v-if="online"
                >{{ room.network.connected.length }} 人已连接</small
              >
            </div></template
          >
          <p v-if="online && !host && joinPort !== room.port" class="port-note">
            已自动分配本机端口 {{ joinPort }}，转发至房主的
            {{ room.port }}。游戏本地监听端口无需修改。
          </p>
          <template v-if="online && ruleLabel">
            <p v-if="needsPresetUpgrade && !presetLan">
              请双方更新客户端后重新连接，以便在游戏里搜索房间。
            </p>
            <p v-else-if="room.lan?.mode === 'terraria' && !terrariaLan">
              请双方更新客户端后重新连接，以便搜索泰拉瑞亚房间。
            </p>
            <p v-else-if="!roomLan && room.lan?.mode !== 'arc'">
              更新客户端后即可在游戏里搜索好友的房间。
            </p>
            <template v-else>
              <p v-if="room.lan?.mode === 'terraria'">在游戏里开启局域网广播，好友打开局域网列表等待几秒即可查看。</p>
              <p v-else-if="room.lan?.mode === 'rusted'">进入游戏的多人列表并刷新，搜索不到时可使用队友地址加入。</p>
              <p v-else-if="room.lan?.mode === 'java'">对局域网开放时请指定 {{ room.port }} 端口。若游戏随机分配了端口，请用实际端口建房。独立服务器可能不发布局域网公告。</p>
              <p v-else-if="room.lan?.mode === 'bedrock'">在游戏中开启局域网可见，好友可在游戏的好友列表查看。</p>
              <p v-else>进入游戏后刷新局域网列表，查看好友创建的游戏。</p>
            </template>
          </template>
          <p>房间里的任何玩家都可以在游戏中当房主，大家都能创建和加入游戏。</p>
          <small class="danger" v-if="wireError">{{ wireError }}</small>
        </div>
        <div v-if="peerView" class="connect">
          <small>队友连接地址 · 本设备填写</small>
          <p v-if="!endpoints.length">等待好友连接游戏房间。</p>
          <div class="peer-row" v-for="p in endpoints" :key="p.id">
            <div class="line">
              <strong>{{ p.nick }}</strong
              ><small :class="{ accent: p.checked }">{{ p.status }}</small>
            </div>
              <small v-if="((terrariaLan && room.lan?.mode === 'terraria') || (presetLan && needsPresetUpgrade)) && room.network.targets?.some(t => t.id === p.id && t.lan === false)">队友未启用此搜房规则，请双方更新客户端并重连。</small>
            <template v-if="p.value">
              <button class="info" @click="copy(p.value)">
                {{ p.value }}<Copy />
              </button>
              <div class="address-parts">
                <button @click="copy(p.ip)">IP {{ p.ip }}<Copy /></button>
                <button @click="copy(p.port)">端口 {{ p.port }}<Copy /></button>
              </div>
            </template>
          </div>
          <small v-if="endpoints.length"
            >选择已开服的队友，使用本设备显示的 IP
            和端口。请确认双方游戏版本兼容。</small
          >
        </div>
        <div
          v-else-if="['地址', '口令', '组网'].includes(room.mode)"
          class="connect"
        >
          <small>{{
            networked || online
              ? host
                ? "房主虚拟地址"
                : "在游戏中填写"
              : "游戏" + room.mode
          }}</small>
          <button
            v-if="!networked || netReady"
            class="info"
            @click="copy(address)"
          >
            {{ address }}<Copy />
          </button>
          <p v-else>连接后显示地址</p>
          <div v-if="joinPort && (!networked || netReady)" class="line">
            <span>{{ room.protocol }}</span><button @click="copy(joinPort!)">
              端口 {{ joinPort }} <Copy />
            </button>
          </div>
        </div>
        <p>{{ instruction }}</p>
        <small>对局名单由玩家手动确认，实际连接请在游戏内查看。</small>
      </section>
    </div>
    <RoomChat :key="room.id" :room-id="room.id" />
    <div class="actions note">
      <Clock />
      <span v-if="room.expires === null">服务器模式 · 长期保留</span>
      <span v-else>
        <template
          v-if="room.mode === '组网' && !room.started && room.roomLifetimeMs"
        >
          开局后有效 {{ durationLabel(room.roomLifetimeMs) }}
        </template>
        <template v-else>{{ formatTime(room.expires) }} 到期</template>
        <template v-if="room.mode === '组网' && room.roomIdleMs">
          · 全员离线 {{ durationLabel(room.roomIdleMs) }} 自动解散
        </template>
      </span>
    </div>
    <Dialog v-if="success === room.id && joined" @close="success = ''">
      <template #title><Check />加入成功</template>
      <h3>{{ room.title }}</h3>
      <p>你已加入本局的大厅名单。{{ instruction }}</p>
      <button
        v-if="!peerView && (!networked || netReady) && address"
        class="info match-copy"
        @click="copy(address)"
      >
        {{ address }}<Copy />
      </button>
      <div v-if="peerView">
        <div class="peer-row" v-for="p in endpoints" :key="p.id">
          <strong>{{ p.nick }}</strong><button
            v-if="p.value"
            class="info"
            @click="copy(p.value)"
          >
            {{ p.value }}<Copy />
          </button>
          <small>{{ p.status }}</small>
        </div>
      </div>
      <div v-else-if="joinPort && (!networked || netReady)" class="line">
        <small>{{ room.protocol }}</small><button @click="copy(joinPort!)">
          端口 {{ joinPort }} <Copy />
        </button>
      </div>
      <button class="primary submit" @click="success = ''">知道了</button>
    </Dialog>
    <Dialog v-else-if="confirm" @close="confirm = false"
      ><template #title>{{ host ? "解散房间？" : "退出房间？" }}</template>
      <p>
        {{
          host
            ? "所有成员都将离开，房间码和邀请链接将失效。"
            : "退出将释放你的名额。只要房间有效且还有空位，你可以重新加入。"
        }}
      </p>
      <div class="actions">
        <button @click="confirm = false">取消</button
        ><button
          class="destructive"
          @click="
            confirm = false;
            task(() => act('leave'));
          "
        >
          确认
        </button>
      </div></Dialog
    >
  </template>
</template>
