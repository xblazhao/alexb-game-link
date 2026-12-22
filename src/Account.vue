<script setup lang="ts">
import { ref, onMounted } from "vue";
import {
  MonitorSmartphone,
  LogOut,
  Check,
  Shield,
  Settings2,
} from "lucide-vue-next";
import { deviceName, formatTime, native, type Device } from "./model";
import {
  me,
  notify,
  logout,
  api,
  task,
  refresh,
  go,
  site,
  busy,
} from "./session";
import Avatar from "./Avatar.vue";
import Dialog from "./Dialog.vue";
const devices = ref<Device[]>([]),
  nick = ref(me.value?.nick),
  old = ref(""),
  password = ref(""),
  target = ref<Device>();
async function list() {
  devices.value = await api<Device[]>("devices");
}
async function change() {
  await api("password", { old: old.value, password: password.value });
  old.value = password.value = "";
  await list();
  notify("密码已修改，其他设备已退出");
}
async function save() {
  await api("nick", { nick: nick.value });
  await refresh();
  notify("昵称已保存");
}
onMounted(() => task(list));
</script>
<template>
  <div class="line account" v-if="me">
    <Avatar :id="me.id" />
    <div class="grow">
      <h2>{{ me.nick }}</h2>
      <p>@{{ me.name }}</p>
    </div>
    <button v-if="me.admin" @click="go('admin')"><Shield />管理后台</button
    ><button class="danger soft" @click="task(logout)">
      <LogOut />退出登录
    </button>
  </div>
  <div class="split">
    <div class="fields">
      <form class="panel fields" @submit.prevent="task(save)">
        <h2>个人资料</h2>
        <label>昵称<input v-model.trim="nick" required maxlength="24" /></label
        ><button :disabled="busy || nick === me?.nick">保存昵称</button>
      </form>
      <form class="panel fields" @submit.prevent="task(change)">
        <h2>修改密码</h2>
        <label
          >原密码<input
            type="password"
            required
            v-model="old"
            autocomplete="current-password" /></label
        ><label
          >新密码<input
            type="password"
            required
            v-model="password"
            placeholder="至少 8 位"
            minlength="8"
            maxlength="128"
            autocomplete="new-password" /></label
        ><small>修改后，其他设备需要重新登录。</small
        ><button :disabled="busy">修改密码</button>
      </form>
    </div>
    <div class="panel">
      <h2>登录设备</h2>
      <div class="device" v-for="d in devices" :key="d.id">
        <MonitorSmartphone />
        <div class="grow">
          <strong>{{ deviceName(d.device) }}</strong><small
            >{{ formatTime(d.expires) }} 到期</small
          >
        </div>
        <span v-if="d.mine" class="accent"><Check />本机</span
        ><button v-else @click="target = d">移除</button>
      </div>
      <div class="connect">
        <small>当前站点</small>
        <p>{{ site }}</p>
        <a v-if="native" href="alexb://settings"><Settings2 />切换站点</a>
      </div>
    </div>
  </div>
  <Dialog v-if="target" @close="target = undefined"
    ><template #title>移除设备？</template>
    <p>{{ deviceName(target.device) }} 将退出登录。</p>
    <button
      class="destructive"
      @click="
        task(async () => {
          const id = target?.id;
          target = undefined;
          await api('remove', { id });
          await list();
        })
      "
    >
      确认
    </button></Dialog
  >
</template>
