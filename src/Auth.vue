<script setup lang="ts">
import { computed, reactive, ref } from "vue";
import {
  Download,
  ArrowUpRight,
  ArrowRight,
  Eye,
  EyeOff,
  Shield,
  LockKeyhole,
  UserRound,
  Copy,
  Radio,
  ChevronLeft,
  Settings2,
} from "lucide-vue-next";
import World from "./World.vue";
import Brand from "./Brand.vue";
import {
  api,
  adminMode,
  me,
  go,
  init,
  copy,
  inviteCode,
  site,
  local,
  config,
  task,
  busy,
  err,
} from "./session";
import { native } from "./model";
const mode = ref<"登录" | "注册" | "重置">("登录");
const shown = ref(false);
const form = reactive({
  name: "",
  password: "",
  confirm: "",
  nick: "",
  invite: "",
  reset: "",
});
function switchMode(next: typeof mode.value) {
  mode.value = next;
  shown.value = false;
  err.value = "";
  form.confirm = form.password = form.reset = form.invite = "";
}
function toggleAdmin() {
  adminMode.value = !adminMode.value;
  switchMode("登录");
  go("auth");
}
defineExpose({
  back: () => {
    if (mode.value !== "登录") {
      switchMode("登录");
      return true;
    }
    if (native && adminMode.value) {
      toggleAdmin();
      return true;
    }
    return false;
  },
});
const title = computed(() =>
  mode.value === "重置"
    ? "重置密码"
    : mode.value === "注册"
      ? "创建账号"
      : adminMode.value
        ? "管理后台"
        : "欢迎回来",
);
async function submit() {
  if (mode.value !== "登录" && form.password !== form.confirm)
    throw Error("两次输入的密码不一致");
  const { name, password, nick, invite, reset } = form;
  if (mode.value === "登录") await api("login", { name, password });
  else if (mode.value === "注册")
    await api("register", { name, password, nick, invite });
  else await api("reset", { name, password, reset });
  shown.value = false;
  await init();
  if (!me.value)
    throw Error(
      "密码验证通过，但登录会话未建立。请检查当前站点是否允许保存 Cookie。",
    );
  form.confirm = form.password = form.reset = form.invite = "";
}
</script>
<template>
  <div class="gate">
    <World>
      <Brand />
      <div class="motto">
        <h1>{{ adminMode ? "掌控全局" : "一起开局" }}<em>。</em></h1>
        <p>
          {{
            adminMode
              ? "管理玩家、设备与好友频道。"
              : "和朋友分享房间码，或在好友频道碰面。"
          }}
        </p>
      </div>
    </World>
    <div class="entry">
      <div class="gate-actions">
        <a v-if="!native" href="/" class="text"><ChevronLeft />项目介绍</a>
        <button v-if="native && !inviteCode" class="text" @click="toggleAdmin">
          <component :is="adminMode ? ChevronLeft : Shield" />{{
            adminMode ? "玩家登录" : "管理后台"
          }}
        </button>
        <a v-if="native" href="alexb://settings" class="text"
          ><Settings2 />切换站点</a
        >
        <button v-else class="text" @click="go('download')">
          <Download />下载客户端
        </button>
      </div>
      <div class="gate-center">
        <form @submit.prevent="task(submit)">
          <button
            type="button"
            v-if="inviteCode"
            class="invite"
            @click="copy(inviteCode)"
          >
            房间邀请 <b>{{ inviteCode }}</b><Copy />
          </button>
          <h2>{{ title }}<span class="accent">.</span></h2>
          <p v-if="mode === '登录'">
            {{
              adminMode
                ? "使用管理员账号查看频道与玩家状态"
                : "登录你的 AlexB 账号，进入联机大厅"
            }}
          </p>
          <p v-else-if="mode === '重置'">
            请向服主索取 15 分钟内有效的重置码。
          </p>
          <p v-else>创建一个可在电脑和手机上使用的账号。</p>
          <div class="fields">
            <label
              >用户名
              <div class="field">
                <UserRound /><input
                  v-model.trim="form.name"
                  :placeholder="
                    mode === '注册'
                      ? '3–24 位字母、数字或下划线'
                      : '请输入用户名'
                  "
                  required
                  pattern="[a-zA-Z0-9_]{3,24}"
                  autocomplete="username"
                  autocapitalize="none"
                  spellcheck="false"
                  @input="err = ''"
                /></div
            ></label>
            <label v-if="mode === '注册'"
              >昵称（选填）<input
                v-model.trim="form.nick"
                maxlength="24"
                placeholder="默认使用用户名"
            /></label>
            <label v-if="mode === '重置'"
              >一次性重置码<input
                v-model.trim="form.reset"
                required
                placeholder="填写重置码"
            /></label>
            <div>
              <div class="line">
                <label for="pw">{{
                  mode === "重置" ? "新密码" : "密码"
                }}</label><button
                  v-if="mode === '登录' && !adminMode"
                  class="link"
                  type="button"
                  @click="switchMode('重置')"
                >
                  忘记密码？
                </button>
              </div>
              <div class="field">
                <LockKeyhole /><input
                  id="pw"
                  required
                  :type="shown ? 'text' : 'password'"
                  minlength="8"
                  maxlength="128"
                  v-model="form.password"
                  @input="err = ''"
                  :autocomplete="
                    mode === '登录' ? 'current-password' : 'new-password'
                  "
                  :placeholder="mode === '登录' ? '请输入密码' : '至少 8 位'"
                /><button
                  type="button"
                  :aria-label="shown ? '隐藏密码' : '显示密码'"
                  class="text"
                  @click="shown = !shown"
                >
                  <component :is="shown ? EyeOff : Eye" />
                </button>
              </div>
            </div>
            <label v-if="mode !== '登录'"
              >确认密码<input
                v-model="form.confirm"
                type="password"
                autocomplete="new-password"
                required
                placeholder="再次输入密码"
            /></label>
            <label v-if="mode === '注册'"
              >一次性邀请码<input
                v-model.trim="form.invite"
                required
                placeholder="向管理员获取，限注册一次"
            /></label>
          </div>
          <div role="alert" v-if="err" class="alert">
            {{ err
            }}<small v-if="local"
              >当前连接本机大厅，云端账号请切换到云端站点。</small
            >
          </div>
          <button class="primary submit" :disabled="busy">
            {{
              busy
                ? "连接中…"
                : mode === "登录"
                  ? adminMode
                    ? "进入后台"
                    : "进入大厅"
                  : mode === "注册"
                    ? "注册并进入大厅"
                    : "重置并登录"
            }}<ArrowRight />
          </button>
          <div class="other" v-if="!adminMode">
            {{ mode === "登录" ? "还没有账号？" : "已有账号？"
            }}<button
              type="button"
              class="link"
              @click="switchMode(mode === '登录' ? '注册' : '登录')"
            >
              {{ mode === "登录" ? "注册" : "返回登录" }}<ArrowUpRight />
            </button>
          </div>
        </form>
      </div>
      <div class="gate-foot">
        <span
          ><i class="dot" />{{ local ? "本机大厅" : "当前站点" }} ·
          {{ site }}</span
        ><small>V{{ config.version }}</small>
      </div>
    </div>
  </div>
</template>
