<script setup lang="ts">
import { computed } from "vue";
import { Radio } from "lucide-vue-next";
import type { LanRule } from "./model";
const rule = defineModel<LanRule>({ required: true });
const props = defineProps<{ port: number; advanced?: boolean }>();
const modes = {
  auto: "自动适配",
  query: "通用查询与应答",
  announce: "主机定期公告",
  arc: "像素工厂 · UDP 20151",
  bedrock: "基岩版 · UDP 19132",
  java: "我的世界 Java 版 · UDP 4445",
  rusted: "铁锈战争 · UDP 5005",
  terraria: "泰拉瑞亚 · UDP 8888 公告",
  off: "仅按地址加入",
};
const custom = computed(() => ["query", "announce"].includes(rule.value.mode));
const selected = computed({
  get: () => !props.advanced && ["arc","bedrock","java","rusted","terraria"].includes(rule.value.mode) ? "auto" : rule.value.mode,
  set: (mode: LanRule["mode"]) => { rule.value = {...rule.value,mode}; },
});
const visibleModes = computed(() => props.advanced ? modes :
  {auto:modes.auto,query:modes.query,announce:modes.announce,off:modes.off});
const label = computed(() =>
  custom.value
    ? (rule.value.group || "广播") + " · UDP " + (rule.value.port || props.port)
    : modes[selected.value],
);
</script>
<template>
  <details class="lan-settings">
    <summary>
      <Radio />局域网搜房 <small>{{ label }}</small>
    </summary>
    <label
      >搜房方式
      <select v-model="selected">
        <option v-for="(name, key) in visibleModes" :key="key" :value="key">
          {{ name }}
        </option>
      </select>
    </label>
    <div v-if="custom" class="pair">
      <label
        >组播地址（选填）
        <input
          v-model.trim="rule.group"
          maxlength="15"
          inputmode="decimal"
          placeholder="留空使用广播"
        />
      </label>
      <label
        >UDP 发现端口
        <input
          type="number"
          min="1024"
          max="65535"
          :placeholder="'跟随游戏端口 ' + port"
          :value="rule.port || ''"
          @input="rule.port = Number(($event.target as HTMLInputElement).value)"
        />
      </label>
    </div>
    <small v-if="selected === 'auto'"
      >非系统预设游戏搜房端口需自行配置</small
    >
    <small v-else-if="custom"
      >请按游戏实际使用的 IPv4
      组播地址和发现端口填写。只转发本机与同房设备之间的搜房数据，游戏连接仍使用原协议。</small
    >
  </details>
</template>
<style scoped>
.lan-settings {
  border: 1px solid var(--line);
  padding: 12px 14px;
  border-radius: 12px;
}
summary {
  display: flex;
  gap: 9px;
  align-items: center;
  font-weight: 600;
  cursor: pointer;
  font-size: 14px;
}
summary svg {
  color: var(--acid);
  width: 18px;
}
summary small {
  margin-left: auto;
  text-align: right;
  overflow-wrap: anywhere;
}
summary:after {
  content: "＋";
  color: var(--acid);
}
[open] summary:after {
  content: "−";
}
details > :not(summary) {
  display: block;
  margin-top: 14px;
}
details > .pair {
  display: grid;
}
details small {
  line-height: 1.6;
}
</style>
