<script setup lang="ts">
import { computed } from "vue";
const props = defineProps<{ id: number }>();
const hues = ["#bbf374", "#ffad7c", "#8bd3fe", "#d6affa", "#ffd269", "#79e0cd"];
const eyes = computed(() => props.id % 4);
</script>
<template>
  <svg
    class="avatar"
    aria-hidden="true"
    viewBox="0 0 24 24"
    :style="{ background: hues[id % hues.length] }"
  >
    <g fill="#12201d">
      <path d="M5 10h2V8h10v2h2v7H5z" />
      <path v-if="eyes === 1" d="M7 5h2v4H7zM15 5h2v4h-2z" />
      <path
        v-else-if="eyes === 2"
        d="M4 6h2v2h2v2H6V8H4zm16 0h-2v2h-2v2h2V8h2z"
      />
      <path v-else d="M11 5h2v4h-2zM10 4h4v2h-4z" />
    </g>
    <path fill="white" d="M8 11h2v3H8zm6 0h2v3h-2z" />
    <path v-if="eyes === 3" fill="#12201d" d="M8 11h2v2H8z" />
  </svg>
</template>
