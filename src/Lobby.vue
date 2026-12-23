<script setup lang="ts">
import { computed, ref } from "vue";
import {
  Plus,
  Hash,
  UsersRound,
  ArrowUpRight,
  RefreshCw,
  SlidersHorizontal,
  DoorOpen,
  Flag,
  Radio,
  Gamepad2,
  Search,
  Server,
  LockKeyhole,
} from "lucide-vue-next";
import {
  go,
  rooms,
  room,
  code,
  task,
  busy,
  lookup,
  refresh,
} from "./session";
import { roomStatus, hasSpace, cover } from "./model";
import World from "./World.vue";
import JoinButton from "./JoinButton.vue";
import Avatar from "./Avatar.vue";
const query = ref(""),
  filter = ref(""),
  openOnly = ref(false);
const titles = computed(() =>
  Array.from(new Set(rooms.value.map((r) => r.game))),
);
const visible = computed(() =>
  rooms.value.filter(
    (r) =>
      [r.title, r.owner, r.game].some((s) =>
        s.toLowerCase().includes(query.value.trim().toLowerCase()),
      ) &&
      (!filter.value || filter.value === r.game) &&
      (!openOnly.value || hasSpace(r)),
  ),
);
const emit = defineEmits<{ create: [listed: boolean] }>();
const spinning = ref(false);
function manual() {
  spinning.value = true;
  task(async () => refresh(true));
  setTimeout(() => (spinning.value = false), 550);
}
</script>
<template>
  <World compact>
    <h1>联机大厅<em>.</em></h1>
    <template v-if="room"
      ><p>{{ room.title }}<Server v-if="room.mode === '地址'" class="server-mark" aria-label="服务器模式" role="img" /> · {{ room.total }} / {{ room.cap }} 人</p>
      <button class="primary" @click="go('room')">
        <DoorOpen />回到房间<ArrowUpRight /></button
    ></template>
    <template v-else>
      <p>和好友一起，开启下一局。</p>
      <div class="actions">
        <button class="primary" @click="emit('create', true)">
          <Plus />创建房间
        </button>
        <form class="join" @submit.prevent="task(lookup)">
          <Hash /><input
            aria-label="房间码"
            v-model.trim="code"
            maxlength="6"
            inputmode="numeric"
            placeholder="输入 6 位房间码"
            pattern="[0-9]{6}"
            required
          /><button :disabled="busy">凭码加入<ArrowUpRight /></button>
        </form>
      </div>
    </template>
  </World>
  <section class="channel">
    <div class="line">
      <h2>
        <Radio />好友频道 <small>{{ rooms.length }}</small>
      </h2>
      <div class="actions">
        <button class="icon" aria-label="刷新" @click="manual">
          <RefreshCw :class="{ spin: spinning }" /></button
        ><button v-if="!room" @click="emit('create', true)">
          <Plus />在此开房
        </button>
      </div>
    </div>
    <div
      v-if="rooms.length || filter || openOnly || query"
      class="filters channel-filters"
    >
      <div class="field">
        <Search /><input
          type="search"
          aria-label="搜索好友频道"
          v-model="query"
          placeholder="搜索房间名、房主或游戏"
          maxlength="64"
        />
      </div>
      <div>
        <SlidersHorizontal /><select v-model="filter" aria-label="筛选游戏">
          <option value="">全部游戏</option>
          <option v-for="t in titles" :key="t">{{ t }}</option>
        </select>
      </div>
      <label class="toggle"
        ><input type="checkbox" v-model="openOnly" />仅可加入</label
      >
    </div>
    <div v-if="!visible.length" class="empty">
      <template v-if="filter || openOnly || query"
        ><Gamepad2 />
        <h3>没有符合条件的房间</h3>
        <button
          class="link"
          @click="
            filter = '';
            query = '';
            openOnly = false;
          "
        >
          清除筛选
        </button></template
      >
      <template v-else
        ><img src="/camp.svg" alt="" />
        <h3>还没人开房</h3>
        <p>
          {{
            room
              ? "你可以回到当前房间，邀请朋友加入。"
              : "在频道开房，让朋友直接加入。"
          }}
        </p></template
      >
    </div>
    <div class="room-list">
      <article v-for="r in visible" :key="r.id">
        <div class="game-cover">
          <img :src="'/images/thumb-' + cover(r) + '.png'" alt="" />
        </div>
        <div class="grow">
          <h3 class="listing-title">
            <span>{{ r.title }}</span>
            <Server v-if="r.mode === '地址'" class="server-mark" role="img" aria-label="服务器模式" />
            <LockKeyhole v-if="r.locked" role="img" aria-label="需要密码" />
          </h3>
          <p>{{ r.game }} · {{ r.version || "未定义" }}</p>
        </div>
        <div class="person">
          <Avatar :id="r.host" /><span>{{ r.owner }}</span>
        </div>
        <span class="capacity"><UsersRound />{{ r.total }} / {{ r.cap }}</span>
        <span :class="{ accent: hasSpace(r) }" class="room-state"
          ><i class="dot" />{{ roomStatus(r) }}</span
        >
        <JoinButton
          :item="r"
          :disabled="busy || (room?.id !== r.id && (!!room || !hasSpace(r)))"
        >
          {{
            room?.id === r.id
              ? "回到房间"
              : !hasSpace(r)
                ? "已满"
                : r.started
                  ? "中途加入"
                  : "加入"
          }}<ArrowUpRight
            v-if="!r.started && room?.id !== r.id && hasSpace(r)"
          />
        </JoinButton>
      </article>
    </div>
    <p v-if="rooms.length" class="note">
      <Flag />{{
        room
          ? "退出当前房间后，才可加入其他房间。"
          : "加入前请核对游戏版本及平台兼容性。"
      }}
    </p>
  </section>
</template>
<style scoped>
.server-mark {
  color: var(--acid);
  margin-inline-start: 0.35em;
  vertical-align: -0.14em;
  width: 1em;
  height: 1em;
}
.room-list .grow > .listing-title {
  display: flex;
  align-items: center;
}
.listing-title span {
  min-width: 0;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
}
.listing-title svg {
  flex-shrink: 0;
  margin: 0 0 0 0.35em;
}
.listing-title .lucide-lock-keyhole {
  width: 0.85em;
  color: var(--muted);
}
</style>
