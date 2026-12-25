<script setup lang="ts">
import { ref } from "vue";
import { Plus, Pencil, Trash2, Gamepad2, Check } from "lucide-vue-next";
import { api, task, busy, notify, err } from "./session";
import { defaultRule, type Preset, type Dashboard } from "./model";
import DiscoverySettings from "./DiscoverySettings.vue";
import Dialog from "./Dialog.vue";
defineProps<{ items: Preset[] }>();
const emit = defineEmits<{ updated: [value: Dashboard] }>();
const edit = ref<Preset>(),
  deleting = ref(false);
function open(
  p: Preset = { name: "", port: 6567, protocol: "TCP+UDP" },
  remove = false,
) {
  edit.value = { ...p, lan: { ...(p.lan ?? defaultRule()) } };
  deleting.value = remove;
  err.value = "";
}
function close() {
  if (busy.value) return;
  edit.value = undefined;
  err.value = "";
}
async function save() {
  const d = await api<Dashboard>("admin", {
    ...edit.value,
    op: deleting.value ? "presetDelete" : "presetSave",
  });
  emit("updated", d);
  edit.value = undefined;
  err.value = "";
  notify(deleting.value ? "预设已删除" : "预设已保存，建房时可继续修改");
}
</script>
<template>
  <div class="line">
    <h1>游戏预设<em>.</em></h1>
    <button class="primary" @click="open()"><Plus />新增预设</button>
  </div>
  <p>
    玩家选择游戏后自动填入端口、协议和搜房规则，可自行修改。已建房间不受影响。
  </p>
  <div class="presets panel">
    <div class="preset-row" v-for="p in items" :key="p.id">
      <Gamepad2 />
      <div class="grow">
        <strong>{{ p.name }}</strong><small
          >{{ p.protocol }}　/　端口 {{ p.port }}</small
        >
      </div>
      <button class="soft" @click="open(p)"><Pencil />编辑</button
      ><button
        class="icon danger"
        :aria-label="'删除' + p.name"
        @click="open(p, true)"
      >
        <Trash2 />
      </button>
    </div>
    <div v-if="!items.length" class="zero">
      暂无预设，仍可手动填写游戏与端口。
    </div>
  </div>
  <Dialog v-if="edit" @close="close">
    <template #title>{{
      deleting ? "删除游戏预设" : edit.id ? "编辑游戏预设" : "新增游戏预设"
    }}</template>
    <form class="fields" @submit.prevent="task(save)">
      <p v-if="deleting">确定删除「{{ edit.name }}」？已建房间不受影响。</p>
      <template v-else>
        <label
          >游戏名称<input
            required
            maxlength="40"
            v-model.trim="edit.name"
            placeholder="例如：像素工厂"
        /></label>
        <div class="pair">
          <label
            >默认端口<input
              type="number"
              required
              min="1"
              max="65535"
              v-model.number="edit.port"
          /></label>
          <label
            >协议<select v-model="edit.protocol">
              <option>TCP+UDP</option>
              <option>UDP</option>
              <option>TCP</option>
            </select></label
          >
        </div>
        <DiscoverySettings
          advanced
          v-if="edit.lan"
          v-model="edit.lan"
          :port="edit.port"
        />
      </template>
      <div v-if="err" class="alert" role="alert">{{ err }}</div>
      <button :class="deleting ? 'destructive' : 'primary'" :disabled="busy">
        <Check />{{ deleting ? "确认删除" : "保存预设" }}
      </button>
    </form>
  </Dialog>
</template>
<style scoped>
.presets {
  margin-top: 24px;
  padding-block: 4px;
}
.preset-row {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 20px 0;
}
.preset-row + .preset-row {
  border-top: 1px solid var(--line);
}
.preset-row > svg {
  color: var(--acid);
  width: 24px;
  height: 24px;
}
.preset-row small {
  display: block;
  margin-top: 4px;
}
@media (max-width: 600px) {
  .preset-row > svg,
  .preset-row .soft svg {
    display: none;
  }
  .preset-row {
    gap: 7px;
  }
  .preset-row .soft {
    padding: 9px;
  }
  .line h1 {
    font-size: 25px;
  }
  .line .primary {
    padding: 10px;
    min-height: 40px;
  }
}
</style>
