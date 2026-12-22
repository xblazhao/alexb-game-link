<script setup lang="ts">
import { ref, computed, watch } from "vue";
import { ArrowLeft, ArrowRight } from "lucide-vue-next";
const props = defineProps<{ compact?: boolean; fixed?: number }>();
import { worlds } from "./model";
import { ambience, preferredScene } from "./ambience";
const scene = ref(preferredScene());
const current = computed(() => props.fixed ?? scene.value);
watch(current, (id) => (ambience.value = id), { immediate: true });
function change(d: number) {
  scene.value = (scene.value + d + worlds.length) % worlds.length;
  localStorage.setItem("alexb-world", String(scene.value));
}
let swipe = 0;
function onMove(e: PointerEvent) {
  if (
    e.pointerType !== "mouse" ||
    matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    return;
  const el = e.currentTarget as HTMLElement,
    box = el.getBoundingClientRect();
  const x = (e.clientX - box.left) / box.width - 0.5,
    y = (e.clientY - box.top) / box.height - 0.5;
  el.style.setProperty("--dx", x * 42 + "px");
  el.style.setProperty("--dy", y * 40 + "px");
  el.style.setProperty("--slide", x * 4 + "%");
}
function onSwipe(e: TouchEvent) {
  const dx = e.changedTouches[0].clientX - swipe;
  if (props.fixed === undefined && Math.abs(dx) > 75) change(dx < 0 ? 1 : -1);
}
const particles = Array.from({ length: 32 }, (_, i) => ({
  left: ((i * 23) % 97) + "%",
  top: 48 + ((i * 17) % 51) + "%",
  animationDelay: (i % 13) * 0.73 - 8 + "s",
  animationDuration: 3 + (i % 5) + "s",
}));
</script>
<template>
  <div
    class="world"
    @pointermove="onMove"
    @touchstart.passive="swipe = $event.touches[0].clientX"
    @touchend.passive="onSwipe"
    :class="{ compact }"
  >
    <Transition name="vista"
      ><img
        :key="current"
        :src="'/images/world-' + current + '.png'"
        :alt="worlds[current] + '像素风景'"
        draggable="false"
        fetchpriority="high"
    /></Transition>
    <div aria-hidden="true" class="sparks">
      <i v-for="(s, n) in particles" :key="n" :style="s" />
    </div>
    <div class="world-content"><slot /></div>
    <div v-if="fixed === undefined" class="switcher">
      <span class="scene-name" aria-live="polite">{{ worlds[current] }}</span>
      <span class="strips" aria-hidden="true"
        ><i v-for="(_, n) in worlds" :class="{ on: current === n }"></i
      ></span>
      <button type="button" aria-label="上一个场景" @click="change(-1)">
        <ArrowLeft />
      </button>
      <button type="button" aria-label="下一个场景" @click="change(1)">
        <ArrowRight />
      </button>
    </div>
  </div>
</template>
