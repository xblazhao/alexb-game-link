<script setup lang="ts">
import { ref, onMounted } from "vue";
import { Copy, KeyRound, RefreshCw } from "lucide-vue-next";
import { api, task, busy, copy, notify, err } from "./session";
import { formatTime } from "./model";
import Dialog from "./Dialog.vue";
type Item = {
  id: number;
  suffix: string;
  created: number;
  creator: string;
  used: number | null;
  account: string | null;
  revoked: number | null;
};
const count = ref(1),
  filter = ref(0),
  page = ref(1),
  total = ref(0),
  items = ref<Item[]>([]),
  codes = ref<{ id?: number; code: string }[]>([]),
  cancel = ref<Item>();
function close() {
  if (busy.value) return;
  cancel.value = undefined;
  err.value = "";
}
// Never identify codes solely by their four-character suffix. Two codes can share it.
function dropInactive(records: Item[]) {
  const unavailable = new Set(
    records.filter((i) => i.used || i.revoked).map((i) => i.id),
  );
  codes.value = codes.value.filter(
    (i) => i.id === undefined || !unavailable.has(i.id),
  );
}
let request = 0;
async function load(n = 1): Promise<void> {
  const current = ++request;
  const d = await api<{ items: Item[]; total: number }>("admin", {
    op: "invitations",
    page: n,
    filter: filter.value,
  });
  if (current !== request) return;
  dropInactive(d.items);
  if (!d.items.length && n > 1) return load(n - 1) as Promise<void>;
  items.value = d.items;
  total.value = d.total;
  page.value = n;
}
onMounted(() => load().catch((e) => (err.value = e.message)));
async function create() {
  const d = await api<{ codes: string[]; ids?: number[] }>("admin", {
    op: "generate",
    count: count.value,
  });
  codes.value = d.codes.map((code, index) => ({ code, id: d.ids?.[index] }));
  filter.value = 0;
  await load();
}
async function revoke() {
  const item = cancel.value;
  if (!item) return;
  await api("admin", { op: "cancelInvite", id: item.id });
  codes.value = codes.value.filter((i) => i.id !== item.id);
  cancel.value = undefined;
  notify("邀请码已撤销");
  await load(page.value);
}
</script>
<template>
  <h1>邀请码管理<em>.</em></h1>
  <p>仅限受邀注册。每个码可注册一个普通用户，用过或撤销后立即失效。</p>
  <form class="panel invite-form" @submit.prevent="task(create)">
    <label
      >生成数量<input
        type="number"
        min="1"
        max="100"
        v-model.number="count"
        required
    /></label>
    <button class="primary" :disabled="busy"><KeyRound />生成邀请码</button>
    <small
      >每批 1–100
      个，可重复生成。未使用的码长期有效，完整码仅在生成时显示。</small
    >
  </form>
  <div class="panel fields batch" v-if="codes.length">
    <div class="line">
      <h3>本批剩余 {{ codes.length }} 个</h3>
      <button @click="copy(codes.map((i) => i.code).join('\n'))">
        <Copy />全部复制
      </button>
    </div>
    <small>请逐个私发。离开本页或生成下一批后只显示尾号。</small>
    <div class="codes">
      <button v-for="{ code } in codes" :key="code" @click="copy(code)">
        <code>{{ code }}</code><Copy />
      </button>
    </div>
  </div>
  <div class="line subhead">
    <h2>邀请记录 · {{ total }}</h2>
    <div class="actions">
      <select
        aria-label="邀请状态"
        v-model="filter"
        @change="task(() => load())"
        :disabled="busy"
      >
        <option
          v-for="(s, i) in ['全部', '未使用', '已使用', '已撤销']"
          :value="i"
        >
          {{ s }}
        </option></select
      ><button
        class="icon"
        aria-label="刷新邀请记录"
        @click="task(() => load(page))"
      >
        <RefreshCw />
      </button>
    </div>
  </div>
  <div class="panel">
    <div class="line row" v-for="i in items" :key="i.id">
      <div class="grow">
        <b>#{{ i.id }} · ****-{{ i.suffix }}</b
        ><small>{{ i.creator }} · {{ formatTime(i.created) }} 生成</small>
      </div>
      <div class="grow">
        <span :class="{ accent: !i.used && !i.revoked }">{{
          i.used ? "已使用" : i.revoked ? "已撤销" : "未使用"
        }}</span><small v-if="i.used || i.revoked"
          >{{ i.account }} {{ formatTime(i.used || i.revoked!) }}</small
        >
      </div>
      <button
        v-if="!i.used && !i.revoked"
        class="soft danger"
        @click="cancel = i; err = ''"
      >
        撤销
      </button>
    </div>
    <p v-if="!items.length">暂无邀请记录</p>
    <div class="line" v-if="total > 20">
      <button
        :disabled="busy || page === 1"
        @click="task(() => load(page - 1))"
      >
        上一页</button
      >{{ page }} / {{ Math.ceil(total / 20)
      }}<button
        :disabled="busy || page * 20 >= total"
        @click="task(() => load(page + 1))"
      >
        下一页
      </button>
    </div>
  </div>
  <Dialog v-if="cancel" @close="close"
    ><template #title>撤销邀请码？</template>
    <p>尾号 {{ cancel.suffix }} 的邀请码将不能再用于注册。</p>
    <p v-if="err">{{ err }}</p>
    <button class="destructive" :disabled="busy" @click="task(revoke)">
      确认撤销
    </button></Dialog
  >
</template>
<style scoped>
.invite-form {
  display: grid;
  grid-template-columns: 1fr auto;
  align-items: end;
  gap: 14px;
  max-width: none;
}
.invite-form small {
  grid-column: 1/-1;
}
.batch {
  margin-top: 16px;
}
.codes {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 242px), 1fr));
  gap: 8px;
  max-height: 245px;
  overflow: auto;
}
.codes button {
  justify-content: space-between;
  font-size: 14px;
}
.row {
  padding: 12px 0;
  margin: 0;
}
.row + .row {
  border-top: 1px solid var(--line);
}
.row small {
  display: block;
}
.actions select {
  width: auto;
  min-height: 41px;
}
.subhead {
  flex-wrap: wrap;
}
@media (max-width: 520px) {
  .invite-form {
    grid-template-columns: 1fr;
  }
  .row {
    flex-wrap: wrap;
    font-size: 13px;
  }
  .row .grow:first-child {
    min-width: 110px;
  }
  .row button {
    padding: 9px;
  }
}
</style>
