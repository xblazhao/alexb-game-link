<script setup lang="ts">
import {
  computed,
  onMounted,
  onUnmounted,
  ref,
  defineAsyncComponent,
} from "vue";
import {
  Download,
  ArrowLeft,
  ArrowUpRight,
  Check,
  Radio,
  Shield,
  ArrowDownToLine,
  Monitor,
  Smartphone,
  Copy,
  Settings2,
  RefreshCw,
  House,
  UserRound,
  X,
  MessagesSquare,
} from "lucide-vue-next";
import {
  page,
  room,
  task,
  init,
  me,
  go,
  home,
  offline,
  poll,
  config,
  notice,
  site,
  copy,
  err,
  back,
  origin,
  local,
  socialUnread,
} from "./src/session";
import { native } from "./src/model";
import { ambience } from "./src/ambience";
import Auth from "./src/Auth.vue";
import Brand from "./src/Brand.vue";
import Avatar from "./src/Avatar.vue";
import Lobby from "./src/Lobby.vue";
import Create from "./src/Create.vue";
import Room from "./src/Room.vue";
import Account from "./src/Account.vue";
import Social from "./src/Social.vue";
import World from "./src/World.vue";
const activeScene = computed(() =>
  page.value === "admin" ? 0 : ambience.value,
);
const Admin = defineAsyncComponent(() => import("./src/Admin.vue"));
const listed = ref(false),
  auth = ref<InstanceType<typeof Auth>>();
let timer: number;
function create(inChannel: boolean) {
  listed.value = inChannel;
  go("create");
}
function onBack() {
  const box = document.querySelector("dialog[open]");
  if (box) {
    box.dispatchEvent(new Event("cancel", { cancelable: true }));
    return true;
  }
  return auth.value?.back() || back();
}
const bridge = window as Window & { alexbBack?: () => boolean };
onMounted(() => {
  task(init);
  timer = window.setInterval(poll, 3000);
  document.addEventListener("visibilitychange", poll);
  bridge.alexbBack = onBack;
});
onUnmounted(() => {
  delete bridge.alexbBack;
  clearInterval(timer);
  document.removeEventListener("visibilitychange", poll);
});
</script>
<template>
  <div class="platform" :data-scene="activeScene">
    <Transition name="dusk">
      <div
        aria-hidden="true"
        class="horizon"
        :key="activeScene"
        :data-scene="activeScene"
      ></div>
    </Transition>
    <div v-if="page === 'loading'" class="loading">
      <Brand />
      <p v-if="err">{{ err }}</p>
      <p v-else>正在连接大厅…</p>
      <div class="actions">
        <button v-if="err" @click="task(init)"><RefreshCw />重新连接</button
        ><a v-if="native" href="alexb://settings"><Settings2 />切换站点</a>
      </div>
    </div>
    <Auth ref="auth" v-else-if="page === 'auth'" />
    <Admin v-else-if="page === 'admin' && me?.admin" />
    <template v-else>
      <header class="topbar">
        <div class="shell line">
          <button class="text" @click="native ? (me ? task(home) : back()) : task(home)">
            <Brand />
          </button>
          <nav
            v-if="me || !native"
            :class="{
              subpage: !['home', 'download', 'profile', 'social'].includes(page),
            }"
          >
            <button
              v-if="native"
              :class="{ active: ['home', 'create', 'preview', 'room'].includes(page) }"
              @click="task(home)"
            >
              <House />联机大厅
            </button>
            <button
              v-if="native && me"
              :class="{ active: page === 'social' }"
              @click="go('social')"
            >
              <MessagesSquare /><span class="social-nav-wide">好友与消息</span><span class="social-nav-compact">好友</span>
              <small v-if="socialUnread" class="nav-unread">{{ socialUnread > 99 ? '99+' : socialUnread }}</small>
            </button>
            <a v-else href="/">项目介绍</a>
            <button v-if="native && me?.admin" @click="go('admin')">
              <Shield />管理后台
            </button>
            <a v-if="!native" href="/admin"><Shield />管理后台</a>
            <button
              v-if="!native"
              :class="{ active: page === 'download' }"
              @click="go('download')"
            >
              <Download />下载客户端
            </button>
            <button
              v-if="native" class="mobile"
              :class="{ active: page === 'profile' }"
              @click="go('profile')"
            >
              <UserRound />我的
            </button>
          </nav>
          <button v-if="me && native" class="person text" @click="go('profile')">
            <Avatar :id="me.id" /><span>{{ me.nick }}</span>
          </button>
          <button v-else-if="native" class="text" @click="back()">
            返回登录<ArrowUpRight />
          </button>
        </div>
      </header>
      <main class="shell content" :class="{ signed: me || !native }">
        <button
          v-if="me && page !== 'home'"
          class="text back"
          @click="task(home)"
        >
          <ArrowLeft />返回{{native ? "大厅" : "项目介绍"}}
        </button>
        <p role="alert" v-if="err" class="alert sticky">
          {{ err }}
          <button class="text" @click="err = ''" aria-label="关闭错误">
            <X />
          </button>
        </p>
        <button v-if="offline" @click="poll">
          <RefreshCw />刷新失败，点此重试
        </button>
        <div :key="page" class="slide-in">
          <Lobby v-if="native && page === 'home'" @create="create" />
          <Create v-if="native && page === 'create'" :listed="listed" />
          <Room v-if="native && (page === 'room' || page === 'preview')" :key="room?.id" />
          <Account v-if="native && page === 'profile'" />
          <Social v-if="native && page === 'social'" />
          <template v-if="page === 'download'">
            <World compact :fixed="2"
              ><h1>下载客户端<em>.</em></h1>
              <p>
                服务端 V{{ config.version }} · 电脑与手机共用同一个账号
              </p></World
            >
            <div class="split">
              <section
                class="panel fields"
                v-for="os in ['Windows', 'Android']"
              >
                <h2>
                  <component :is="os === 'Windows' ? Monitor : Smartphone" />{{
                    os
                  }}
                </h2>
                <p>
                  {{
                    os === "Windows"
                      ? "Windows 10 / 11 x64 · 需要 Edge WebView2"
                      : "Android 8.0 及以上 · 建议更新系统 WebView"
                  }}
                </p>
                <a
                  :href="
                    '/downloads/AlexB.' + (os === 'Windows' ? 'exe' : 'apk')
                  "
                  class="primary"
                  download
                  ><ArrowDownToLine />下载
                  {{ os === "Windows" ? "EXE" : "APK" }}</a
                >
              </section>
            </div>
            <div class="connect">
              <small>当前站点</small
              ><button class="info" @click="copy(origin)">
                {{ origin }}<Copy />
              </button>
              <p>
                {{
                  local
                    ? "这是本机大厅。其他设备需要使用可访问的 HTTP 或 HTTPS 站点。"
                    : "两台设备请选择同一站点。已有账号可以直接登录。"
                }}
              </p>
            </div>
          </template>
        </div>
        <footer>
          <span
            ><i class="dot" :class="{ off: offline }" />{{
              local ? "本机大厅" : "当前站点"
            }}
            · {{ site }}</span
          ><a v-if="native" href="alexb://settings" class="text"
            ><Settings2 />切换站点</a
          ><small v-else>AlexB　/　V{{ config.version }}</small>
        </footer>
      </main>
    </template>
    <div v-if="notice" class="toast" role="status"><Check />{{ notice }}</div>
  </div>
</template>
