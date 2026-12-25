<script setup lang="ts">
import { ref, computed } from "vue";
import { Search, ShieldCheck, UserRound } from "lucide-vue-next";
import { api, task, busy, notify, me, err } from "./session";
import type { Dashboard, Role } from "./model";
import Avatar from "./Avatar.vue";
import Dialog from "./Dialog.vue";
const props = defineProps<{ items: Role[] }>();
const emit = defineEmits<{ updated: [value: Dashboard] }>();
const search = ref(""),
  filter = ref(-1),
  target = ref<Role>();
const visible = computed(() =>
  props.items.filter(
    (p) =>
      (filter.value === -1 || p.admin === filter.value) &&
      (p.name + " " + p.nick)
        .toLowerCase()
        .includes(search.value.trim().toLowerCase()),
  ),
);
function close() {
  if (busy.value) return;
  target.value = undefined;
  err.value = "";
}
async function save() {
  if (!target.value) return;
  const d = await api<Dashboard>("admin", {
    op: "role",
    id: target.value.id,
    admin: !target.value.admin,
  });
  emit("updated", d);
  target.value = undefined;
  notify("角色已更新，对方需重新登录");
}
</script>
<template>
  <h1>角色管理<em>.</em></h1>
  <p>管理员可以管理账号、角色、邀请码和游戏预设，也保留所有玩家功能。</p>
  <div class="filters">
    <div class="field">
      <Search /><input
        v-model="search"
        type="search"
        placeholder="搜索用户名或昵称"
      />
    </div>
    <select v-model="filter" aria-label="筛选角色">
      <option :value="-1">全部角色</option>
      <option :value="1">管理员</option>
      <option :value="0">普通用户</option>
    </select>
  </div>
  <div class="panel">
    <div class="line role" v-for="p in visible" :key="p.id">
      <Avatar :id="p.id" />
      <div class="grow">
        <strong>{{ p.nick }}</strong
        ><small>@{{ p.name }}</small>
      </div>
      <span :class="{ accent: p.admin }"
        ><component :is="p.admin ? ShieldCheck : UserRound" />
        {{ p.admin ? "管理员" : "普通用户" }}</span
      >
      <button
        :disabled="busy || p.id === me?.id || !!p.disabled"
        @click="target = p; err = ''"
      >
        {{
          p.id === me?.id
            ? "当前账号"
            : p.disabled
              ? "已停用"
              : p.admin
                ? "改为用户"
                : "设为管理员"
        }}
      </button>
    </div>
    <p v-if="!visible.length">没有匹配账号</p>
  </div>
  <Dialog v-if="target" @close="close"
    ><template #title>{{
      target.admin ? "取消管理权限？" : "授予管理权限？"
    }}</template>
    <p>
      将 @{{ target.name }} 调整为{{
        target.admin ? "普通用户" : "管理员"
      }}，其所有设备将退出登录，旧重置码立即失效。
    </p>
    <p class="alert" v-if="err">{{ err }}</p>
    <div class="actions">
      <button :disabled="busy" @click="close">取消</button
      ><button class="primary" :disabled="busy" @click="task(save)">
        确认更改
      </button>
    </div></Dialog
  >
</template>
<style scoped>
.role {
  margin: 0;
  padding: 16px 0;
}
.role + .role {
  border-top: 1px solid var(--line);
}
small {
  display: block;
}
.role button {
  min-width: 130px;
}
.role span {
  flex: 0 0 25%;
}
@media (max-width: 580px) {
  .role {
    display: grid;
    grid-template-columns: auto 1fr auto;
  }
  .role span {
    grid-column: 2;
    font-size: 12px;
  }
  .role button {
    grid-column: 3;
    grid-row: 1/3;
    padding: 9px;
    min-width: 0;
    font-size: 13px;
  }
}
</style>
