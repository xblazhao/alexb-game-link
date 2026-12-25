<script setup lang="ts">
import { ref, computed, reactive } from "vue";
import { Search, UserPlus } from "lucide-vue-next";
import { api, task, busy, notify, me, err } from "./session";
import type { Dashboard, Role } from "./model";
import Dialog from "./Dialog.vue";
const props = defineProps<{ items: Role[] }>();
const emit = defineEmits<{ updated: [value: Dashboard] }>();
const search = ref(""), creating = ref(false), deleting = ref<Role>();
const form = reactive({ name: "", nick: "", password: "", confirm: "" });
const confirmName = ref("");
const visible = computed(() => props.items.filter(p =>
  (p.name + " " + p.nick).toLowerCase().includes(search.value.trim().toLowerCase())));
function close() {
  if (busy.value) return;
  creating.value = false;
  deleting.value = undefined;
  form.name = form.nick = form.password = form.confirm = confirmName.value = err.value = "";
}
async function save() {
  if (form.password !== form.confirm) throw Error("两次输入的密码不一致");
  const result = await api<Dashboard>("admin", {
    op: "createUser", name: form.name, nick: form.nick, password: form.password,
  });
  emit("updated", result);
  creating.value = false;
  search.value = "";
  form.name = form.nick = form.password = form.confirm = "";
  notify("用户已新增，可在客户端登录");
}
async function remove() {
  if (!deleting.value) return;
  const result = await api<Dashboard>("admin", {
    op: "deleteUser", id: deleting.value.id, confirmName: confirmName.value,
  });
  emit("updated", result);
  deleting.value = undefined;
  confirmName.value = "";
  notify("账号已注销");
}
</script>
<template>
  <div class="line subhead">
    <h1>用户管理<em>.</em></h1>
    <button class="primary" @click="creating = true; err = ''"><UserPlus />新增用户</button>
  </div>
  <p>新增账号默认是普通用户，可在角色管理中调整权限。</p>
  <div class="filters"><div class="field"><Search /><input v-model="search" type="search" placeholder="搜索平台用户" /></div></div>
  <div class="panel">
    <div class="line user-row" v-for="p in visible" :key="p.id">
      <div class="grow"><strong>{{ p.nick }}</strong><small>@{{ p.name }}</small></div>
      <span>{{ p.admin ? '管理员' : '普通用户' }} · {{ p.disabled ? '已停用' : '正常' }}</span>
      <button class="soft danger" :disabled="busy || p.id === me?.id" @click="deleting = p; confirmName = ''; err = ''">{{ p.id === me?.id ? '当前账号' : '注销账号' }}</button>
    </div>
    <p v-if="!visible.length">没有匹配用户</p>
  </div>
  <Dialog v-if="creating" @close="close">
    <template #title>新增用户</template>
    <form class="fields" @submit.prevent="task(save)">
      <label>用户名<input v-model.trim="form.name" required minlength="3" maxlength="24" pattern="[A-Za-z0-9_]+" autocomplete="off" /></label>
      <label>昵称<input v-model.trim="form.nick" maxlength="24" placeholder="留空使用用户名" /></label>
      <label>登录密码<input v-model="form.password" type="password" required minlength="8" maxlength="128" autocomplete="new-password" /></label>
      <label>确认密码<input v-model="form.confirm" type="password" required minlength="8" maxlength="128" autocomplete="new-password" /></label>
      <p v-if="err" class="alert" role="alert">{{ err }}</p>
      <button class="primary" :disabled="busy">确认新增</button>
    </form>
  </Dialog>
  <Dialog v-else-if="deleting" @close="close">
    <template #title>注销账号</template>
    <p>将永久删除 @{{ deleting.name }} 的账号，撤销全部登录设备并退出或解散其房间。由该用户生成的邀请码会一并删除。</p>
    <form class="fields" @submit.prevent="task(remove)">
      <label>输入用户名确认<input v-model="confirmName" required autocomplete="off" /></label>
      <p v-if="err" class="alert" role="alert">{{ err }}</p>
      <button class="destructive" :disabled="busy || confirmName !== deleting.name">确认注销</button>
    </form>
  </Dialog>
</template>
<style scoped>
small { display: block; }
.user-row { padding: 16px 0; flex-wrap: wrap; }
.user-row + .user-row { border-top: 1px solid var(--line); }
</style>
