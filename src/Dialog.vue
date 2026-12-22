<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount } from "vue";
import { X } from "lucide-vue-next";
const emit = defineEmits(["close"]);
const box = ref<HTMLDialogElement>();
onMounted(() => {
  box.value?.showModal();
});
onBeforeUnmount(() => box.value?.close());
</script>
<template>
  <dialog
    ref="box"
    aria-labelledby="dialogtitle"
    @cancel.prevent="emit('close')"
    @click.self="emit('close')"
  >
    <div class="modal">
      <div class="line">
        <h2 id="dialogtitle"><slot name="title" /></h2>
        <button class="icon" aria-label="关闭" @click="emit('close')">
          <X />
        </button>
      </div>
      <slot />
    </div>
  </dialog>
</template>
