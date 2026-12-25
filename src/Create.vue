<script setup lang="ts">
import { computed, reactive, ref, onMounted } from "vue";
import {
  Radio,
  LockKeyhole,
  ArrowRight,
  Minus,
  Plus,
  ChevronDown,
  Info,
  Check,
} from "lucide-vue-next";
import World from "./World.vue";
import { games, gameScene, worlds, defaultRule, type Preset } from "./model";
import DiscoverySettings from "./DiscoverySettings.vue";
import { task, api, busy, go, refresh, me, err } from "./session";
import { available } from "./wire";
const props = defineProps<{ listed: boolean }>();
const selected = ref(Object.keys(games)[0]);
const items = ref<Preset[]>([]);
const loading = ref(true);
onMounted(async () => {
  try {
    items.value = await api<Preset[]>("presets");
    selected.value = items.value[0]?.name || "自定义游戏";
    preset();
  } catch {
    err.value = "无法读取预设，可自行填写游戏、端口和协议";
    selected.value = "自定义游戏";
    preset();
  } finally {
    loading.value = false;
  }
});
const chosen = ref<number>();
const scene = computed(() => chosen.value ?? gameScene(selected.value));
const defaultTitle = computed(() => me.value?.nick + "的房间");
const f = reactive({
  title: "",
  game: "",
  version: "",
  listed: props.listed,
  cap: 4,
  mode: available.value ? "组网" : "地址",
  info: "",
  roomPassword: "",
  port: 19132,
  protocol: "TCP+UDP",
  lan: defaultRule(),
});
function preset() {
  const item = items.value.find((p) => p.name === selected.value);
  f.port = item?.port ?? 12345;
  f.protocol = item?.protocol ?? "TCP+UDP";
  f.lan = { ...(item?.lan ?? defaultRule()) };
  f.info = "";
  f.version = "";
}
async function create() {
  await api("create", {
    ...f,
    scene: scene.value,
    game: selected.value === "自定义游戏" ? f.game : selected.value,
  });
  await refresh(false);
  go("room");
}
</script>
<template>
  <div class="sheet">
    <div class="sheet-title">
      <h1>创建房间<em>.</em></h1>
      <p>设置游戏信息，邀请好友加入。</p>
      <div class="mock-room">
        <World :fixed="scene" />
        <div>
          <small
            >{{ f.listed ? "好友频道" : "仅凭码" }}　/　1 /
            {{ f.cap }} 人</small
          >
          <h2>{{ f.title || defaultTitle }}</h2>
          <p>
            {{ selected === "自定义游戏" ? f.game || selected : selected }} ·
            {{ f.version || "未定义" }}
          </p>
        </div>
      </div>
    </div>
    <form class="panel fields" @submit.prevent="task(create)">
      <button
        type="button"
        role="switch"
        aria-label="在大厅展示"
        :aria-checked="f.listed"
        class="display-switch"
        @click="f.listed = !f.listed"
      >
        <component :is="f.listed ? Radio : LockKeyhole" />
        <span class="grow"
          >在大厅展示<small>{{
            f.listed
              ? "好友频道中的所有玩家都能看到这间房。"
              : "不在频道展示，好友需凭码或邀请链接加入。"
          }}</small></span
        >
        <i aria-hidden="true"></i>
      </button>
      <div class="pair capacity-pair">
        <label
          >房间名（选填）<input
            v-model.trim="f.title"
            :placeholder="defaultTitle"
            maxlength="32"
        /></label>
        <div>
          <label>人数上限</label>
          <div class="counter">
            <button
              aria-label="减少人数"
              type="button"
              :disabled="f.cap <= 2"
              @click="f.cap--"
            >
              <Minus /></button
            ><b>{{ f.cap }}</b
            ><button
              aria-label="增加人数"
              type="button"
              :disabled="f.cap >= 8"
              @click="f.cap++"
            >
              <Plus />
            </button>
          </div>
        </div>
      </div>
      <div class="pair">
        <label
          >游戏
          <div class="select">
            <select v-model="selected" :disabled="loading" @change="preset">
              <option v-for="g in items" :key="g.id">{{ g.name }}</option>
              <option>自定义游戏</option></select
            ><ChevronDown /></div
        ></label>
        <label
          >游戏版本（选填）<input
            v-model.trim="f.version"
            placeholder="留空显示未定义"
            maxlength="30"
        /></label>
      </div>
      <label v-if="selected === '自定义游戏'"
        >自定义游戏名称<input
          v-model.trim="f.game"
          maxlength="40"
          required
          placeholder="输入游戏名称"
      /></label>
      <div>
        <label>联机方式</label>
        <div class="segments">
          <button
            type="button"
            v-for="x in ['组网', '地址']"
            :key="x"
            :disabled="x === '组网' && !available"
            :title="
              x === '组网' && !available
                ? '请使用已启用专网的客户端'
                : undefined
            "
            :aria-pressed="f.mode === x"
            @click="
              () => {
                if (x !== f.mode) {
                  f.mode = x;
                  f.info = '';
                }
              }
            "
          >
            {{ x === "组网" ? "异地联机" : "服务器模式" }}
          </button>
        </div>
      </div>
      <label v-if="f.mode === '地址'"
        >主机地址（选填）<input
          v-model.trim="f.info"
          maxlength="512"
          placeholder="127.0.0.1"
          autocapitalize="none"
          spellcheck="false"
      /></label>
      <div class="pair">
        <label
          >端口<input
            v-model.number="f.port"
            type="number"
            required
            min="1"
            max="65535"
        /></label>
        <label
          >协议
          <div class="select">
            <select v-model="f.protocol">
              <option>TCP+UDP</option>
              <option>UDP</option>
              <option>TCP</option></select
            ><ChevronDown /></div
        ></label>
      </div>
      <DiscoverySettings
        v-if="f.mode === '组网' || !f.info || f.info === '127.0.0.1'"
        v-model="f.lan"
        :port="f.port"
      />
      <small class="note"
        ><Info />{{
          f.mode === "组网"
            ? "所有成员都可开服。请确认共享的游戏端口和搜房端口仅用于游戏。"
            : !f.info || f.info === "127.0.0.1"
              ? "服务器模式长期保留。默认地址 127.0.0.1 仅指向本机，请填写好友能访问的游戏服地址。"
              : "服务器模式长期保留。请确认好友能访问该游戏服。"
        }}</small
      >
      <label>
        {{ f.mode === "组网" ? "房间密码" : "服务器密码" }}（选填）
        <input
          v-model="f.roomPassword"
          type="password"
          autocomplete="new-password"
          maxlength="64"
          placeholder="留空免密，设置后加入时需输入"
        />
      </label>
      <div>
        <div class="line">
          <span>房间背景</span><small class="accent">{{ worlds[scene] }}</small>
        </div>
        <div class="scene-picker">
          <button
            type="button"
            v-for="(name, i) in worlds"
            :key="name"
            :title="name"
            :aria-label="name"
            :aria-pressed="i === scene"
            @click="chosen = i"
          >
            <img :src="'/images/thumb-' + i + '.png'" alt="" /><Check
              v-if="i === scene"
            />
          </button>
        </div>
      </div>
      <button class="primary submit" :disabled="busy || loading">
        创建并进入<ArrowRight />
      </button>
    </form>
  </div>
</template>
