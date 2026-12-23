<script setup lang="ts">
import { ref } from "vue";
import { LockKeyhole } from "lucide-vue-next";
import Dialog from "./Dialog.vue";
import { hasSpace, type Summary } from "./model";
import { busy, enter, room, task } from "./session";

defineOptions({ inheritAttrs: false });
const props = defineProps<{ item: Summary; byCode?: boolean }>();
const open = ref(false);
const password = ref("");
const error = ref("");

function close() {
  if (busy.value) return;
  open.value = false;
  password.value = error.value = "";
}
function requestEntry() {
  if (props.item.locked && room.value?.id !== props.item.id) {
    open.value = true;
    return;
  }
  task(() => enter(props.item, props.byCode));
}
function submit() {
  task(async () => {
    error.value = "";
    try {
      await enter(props.item, props.byCode, password.value);
      open.value = false;
      password.value = "";
    } catch (e) {
      error.value = e instanceof Error ? e.message : "加入失败，请重试";
    }
  });
}
</script>
<template>
  <button v-bind="$attrs" @click="requestEntry"><slot /></button>
  <Teleport to=".platform" v-if="open">
    <Dialog @close="close">
      <template #title><LockKeyhole />{{ item.title }}</template>
      <form class="fields room-access" @submit.prevent="submit">
        <label>
          {{ item.mode === "地址" ? "服务器密码" : "房间密码" }}
          <input
            v-model="password"
            type="password"
            placeholder="请输入密码"
            maxlength="64"
            required
            autofocus
            autocomplete="off"
            @input="error = ''"
          />
        </label>
        <p v-if="error || !hasSpace(item)" role="alert" class="alert">
          {{ !hasSpace(item) ? "房间已满" : error }}
        </p>
        <button class="primary submit" :disabled="busy || !hasSpace(item)">
          确认加入
        </button>
      </form>
    </Dialog>
  </Teleport>
</template>
<style scoped>
.room-access .primary.submit:hover {
  transform: none;
}
</style>
