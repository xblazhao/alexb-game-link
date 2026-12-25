<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import {
  ImagePlus,
  LoaderCircle,
  MessageCircle,
  Send,
  X,
} from "lucide-vue-next";
import { api, me } from "./session";
import Dialog from "./Dialog.vue";

const props = defineProps<{ roomId: string }>();
type Message = {
  id: number;
  user: number | null;
  nick: string;
  text: string;
  image: boolean;
  created: number;
};
type History = { messages: Message[]; hasMore: boolean };
type Draft = { nonce: string; text: string; image?: string; mime?: string };
const messages = ref<Message[]>([]);
const text = ref("");
const picture = ref("");
const pictureName = ref("");
const preparing = ref(false);
const sending = ref(false);
const loading = ref(true);
const olderLoading = ref(false);
const hasMore = ref(false);
const loadError = ref("");
const sendError = ref("");
const imageError = ref("");
const expanded = ref(0);
const unread = ref(0);
const list = ref<HTMLDivElement>();
const picker = ref<HTMLInputElement>();
const failedDraft = ref<Draft>();
const canSend = computed(() => !!(text.value.trim() || picture.value));
let active = true;
let timer = 0;
let fetching = false;
let initialized = false;
let receivedThrough = 0;
let pictureRequest = 0;
let following = true;

function errorText(e: unknown) {
  return e instanceof Error ? e.message : "操作失败，请重试";
}
function nearBottom() {
  const el = list.value;
  return !el || el.scrollHeight - el.scrollTop - el.clientHeight < 80;
}
async function toBottom() {
  await nextTick();
  if (!active || !list.value) return;
  list.value.scrollTop = list.value.scrollHeight;
  following = true;
  unread.value = 0;
}
function scrolled() {
  following = nearBottom();
  if (following) unread.value = 0;
}
async function append(batch: Message[], force = false) {
  const follow = force || nearBottom();
  const ids = new Set(messages.value.map((m) => m.id));
  const added = batch.filter((m) => !ids.has(m.id));
  if (!added.length) return;
  messages.value = [...messages.value, ...added].sort((a, b) => a.id - b.id);
  if (follow) await toBottom();
  else unread.value += added.length;
}
async function poll() {
  if (!active || fetching) return;
  fetching = true;
  try {
    const data = await api<History>("chat", {
      id: props.roomId,
      ...(initialized ? { after: receivedThrough } : {}),
    });
    if (!active) return;
    if (!initialized) hasMore.value = data.hasMore;
    receivedThrough = data.messages.at(-1)?.id ?? receivedThrough;
    await append(data.messages, !initialized);
    initialized = true;
    loadError.value = "";
  } catch (e) {
    if (active) loadError.value = errorText(e);
  } finally {
    fetching = false;
    if (active) {
      loading.value = false;
      timer = window.setTimeout(poll, 2000);
    }
  }
}
async function older() {
  if (olderLoading.value || !messages.value.length) return;
  olderLoading.value = true;
  try {
    const data = await api<History>("chat", {
      id: props.roomId,
      before: messages.value[0].id,
    });
    if (!active) return;
    following = false;
    const el = list.value;
    const height = el?.scrollHeight || 0;
    const top = el?.scrollTop || 0;
    const ids = new Set(messages.value.map((m) => m.id));
    messages.value = [
      ...data.messages.filter((m) => !ids.has(m.id)),
      ...messages.value,
    ];
    hasMore.value = data.hasMore;
    loadError.value = "";
    await nextTick();
    if (active && el) el.scrollTop = top + el.scrollHeight - height;
  } catch (e) {
    if (active) loadError.value = errorText(e);
  } finally {
    if (active) olderLoading.value = false;
  }
}
function nonce() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
async function send(retry = false) {
  if (sending.value || preparing.value || (!retry && !canSend.value)) return;
  sending.value = true;
  sendError.value = "";
  try {
    const draft = retry
      ? failedDraft.value
      : {
          nonce: nonce(),
          text: text.value.trim(),
          ...(picture.value
            ? { image: picture.value, mime: "image/jpeg" }
            : {}),
        };
    if (!draft) return;
    failedDraft.value = draft;
    const result = await api<Message>("chatSend", {
      id: props.roomId,
      ...draft,
    });
    if (!active) return;
    text.value = "";
    clearPicture();
    failedDraft.value = undefined;
    await append([result], true);
  } catch (e) {
    if (active) sendError.value = errorText(e);
  } finally {
    if (active) sending.value = false;
  }
}
function changed() {
  failedDraft.value = undefined;
  sendError.value = "";
}
function keydown(event: KeyboardEvent) {
  if (
    event.key === "Enter" &&
    !event.shiftKey &&
    !event.isComposing &&
    event.keyCode !== 229
  ) {
    event.preventDefault();
    send(!!failedDraft.value);
  }
}
function clearPicture() {
  pictureRequest++;
  preparing.value = false;
  picture.value = pictureName.value = "";
  if (picker.value) picker.value.value = "";
}
async function chooseImage(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file || sending.value) return;
  changed();
  imageError.value = "";
  const request = ++pictureRequest;
  preparing.value = true;
  try {
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type))
      throw Error("请选择 PNG、JPEG 或 WebP 图片");
    if (file.size > 10 * 1024 * 1024) throw Error("原图不能超过 10 MB");
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(Error("无法读取图片，请换一张图片"));
      reader.readAsDataURL(file);
    });
    if (!active || request !== pictureRequest) return;
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(Error("无法读取图片，请换一张图片"));
      img.src = dataUrl;
    });
    if (!active || request !== pictureRequest) return;
    if (
      !img.naturalWidth ||
      !img.naturalHeight ||
      img.naturalWidth * img.naturalHeight > 20000000
    )
      throw Error("图片像素不能超过 2000 万");
    const canvas = document.createElement("canvas");
    const scale = Math.min(
      1,
      1600 / Math.max(img.naturalWidth, img.naturalHeight),
    );
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw Error("当前设备暂时无法处理图片");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(img, 0, 0, canvas.width, canvas.height);
    let encoded = "";
    for (const quality of [0.86, 0.72, 0.58, 0.44, 0.3]) {
      encoded = canvas.toDataURL("image/jpeg", quality).split(",")[1] || "";
      if (encoded && Math.ceil((encoded.length * 3) / 4) <= 512 * 1024) break;
    }
    if (!encoded || Math.ceil((encoded.length * 3) / 4) > 512 * 1024)
      throw Error("图片压缩后仍然过大，请裁剪后重试");
    if (active && request === pictureRequest) {
      picture.value = encoded;
      pictureName.value = file.name;
    }
  } catch (e) {
    if (active && request === pictureRequest) imageError.value = errorText(e);
  } finally {
    if (active && request === pictureRequest) preparing.value = false;
  }
}
function imageLoaded() {
  if (following) toBottom();
}
function time(value: number) {
  return new Date(value).toLocaleString("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
onMounted(poll);
onBeforeUnmount(() => {
  active = false;
  pictureRequest++;
  clearTimeout(timer);
});
</script>

<template>
  <section class="panel room-chat" aria-labelledby="room-chat-title">
    <div class="line chat-heading">
      <h2 id="room-chat-title"><MessageCircle />房间聊天</h2>
      <small>房间成员可见</small>
    </div>
    <div
      ref="list"
      class="chat-messages"
      role="log"
      aria-label="房间消息"
      aria-live="polite"
      @scroll="scrolled"
    >
      <button
        v-if="hasMore"
        class="chat-history"
        :disabled="olderLoading"
        @click="older"
      >
        {{ olderLoading ? "正在加载…" : "查看更早消息" }}
      </button>
      <p v-if="loading" class="chat-empty">正在加载消息…</p>
      <p v-else-if="!messages.length && !loadError" class="chat-empty">
        和房间里的朋友打个招呼吧
      </p>
      <article
        v-for="message in messages"
        :key="message.id"
        class="chat-message"
        :class="{ mine: message.user === me?.id }"
      >
        <div class="chat-meta">
          <strong
            >{{ message.nick
            }}<span v-if="message.user === me?.id"> · 我</span></strong
          ><time :datetime="new Date(message.created).toISOString()">{{
            time(message.created)
          }}</time>
        </div>
        <div class="chat-bubble">
          <button
            v-if="message.image"
            class="chat-image"
            aria-label="查看聊天图片"
            @click="expanded = message.id"
          >
            <img
              :src="'/chat-images/' + message.id"
              alt="聊天图片"
              loading="lazy"
              @load="imageLoaded"
            />
          </button>
          <p v-if="message.text" class="chat-text">{{ message.text }}</p>
        </div>
      </article>
    </div>
    <button v-if="unread" class="chat-unread" @click="toBottom">
      {{ unread }} 条新消息，点击查看
    </button>
    <p v-if="loadError" class="chat-error" role="status">
      {{ loadError }}，正在尝试重新连接
    </p>
    <form class="chat-compose" @submit.prevent="send(!!failedDraft)">
      <div v-if="picture" class="chat-preview">
        <img :src="'data:image/jpeg;base64,' + picture" alt="待发送图片" />
        <small>{{ pictureName }}</small>
        <button
          type="button"
          class="icon"
          aria-label="移除图片"
          :disabled="sending"
          @click="
            clearPicture();
            changed();
          "
        >
          <X />
        </button>
      </div>
      <label class="chat-input-label" for="room-chat-input">发送消息</label>
      <textarea
        id="room-chat-input"
        v-model="text"
        rows="3"
        maxlength="2000"
        placeholder="输入消息，和队友聊聊…"
        :disabled="sending"
        @keydown="keydown"
        @input="changed"
      />
      <input
        ref="picker"
        type="file"
        accept="image/png,image/jpeg,image/webp"
        class="chat-file"
        aria-label="选择聊天图片"
        @change="chooseImage"
      />
      <div class="line chat-tools">
        <button
          type="button"
          :disabled="sending || preparing"
          @click="picker?.click()"
        >
          <LoaderCircle v-if="preparing" class="spin" /><ImagePlus v-else />{{
            preparing ? "处理图片…" : "图片"
          }}
        </button>
        <div class="actions">
          <small>{{ text.length }}/2000</small
          ><button
            class="primary"
            type="submit"
            :disabled="sending || preparing || !canSend"
          >
            <LoaderCircle v-if="sending" class="spin" /><Send v-else />{{
              sending ? "发送中…" : failedDraft ? "重试发送" : "发送"
            }}
          </button>
        </div>
      </div>
      <p v-if="sendError || imageError" class="chat-error" role="alert">
        {{ sendError || imageError
        }}<template v-if="sendError">，消息已保留，请重试</template>
      </p>
    </form>
    <Dialog v-if="expanded" @close="expanded = 0">
      <template #title>聊天图片</template>
      <img
        class="chat-expanded"
        :src="'/chat-images/' + expanded"
        alt="聊天图片原图"
      />
    </Dialog>
  </section>
</template>

<style scoped>
.room-chat {
  margin-top: 24px;
  min-width: 0;
}
.chat-heading {
  gap: 12px;
  flex-wrap: wrap;
}
.chat-messages {
  max-height: 440px;
  min-height: 120px;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 18px 4px 12px;
  margin-top: 12px;
  border-top: 1px solid var(--line);
  scrollbar-gutter: stable;
}
.chat-history {
  display: block;
  margin: 0 auto 18px;
  font-size: 13px;
}
.chat-empty {
  padding: 25px 10px;
  text-align: center;
}
.chat-message {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  margin: 0 0 18px;
}
.chat-message.mine {
  align-items: flex-end;
}
.chat-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  color: var(--muted);
  font-size: 12px;
  max-width: 92%;
}
.chat-meta strong {
  color: var(--txt);
  font-weight: 500;
  overflow-wrap: anywhere;
}
.chat-meta span {
  color: var(--acid);
}
.chat-bubble {
  background: var(--soft);
  border: 1px solid var(--line);
  border-radius: 3px 14px 14px;
  padding: 11px 14px;
  max-width: min(88%, 640px);
  min-width: 0;
}
.mine .chat-bubble {
  border-radius: 14px 3px 14px 14px;
  background: color-mix(in srgb, var(--acid) 9%, var(--card));
}
.chat-text {
  white-space: pre-wrap;
  color: var(--txt);
  overflow-wrap: anywhere;
}
.chat-image {
  display: block;
  padding: 0;
  border: 0;
  background: transparent;
  max-width: 100%;
}
.chat-image img {
  display: block;
  max-width: 100%;
  width: auto;
  max-height: 240px;
  min-height: 50px;
  border-radius: 7px;
  object-fit: contain;
}
.chat-image + .chat-text {
  margin-top: 9px;
}
.chat-unread {
  display: block;
  margin: 0 auto 12px;
  color: var(--acid);
  font-size: 13px;
}
.chat-compose {
  border-top: 1px solid var(--line);
  padding-top: 16px;
}
.chat-input-label {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}
textarea {
  display: block;
  width: 100%;
  resize: vertical;
  min-height: 84px;
  max-height: 220px;
  font: inherit;
  line-height: 1.6;
  color: var(--txt);
  background: var(--bg);
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 12px 14px;
}
textarea:focus-visible {
  outline: 2px solid var(--acid);
  outline-offset: 2px;
}
.chat-file {
  display: none;
}
.chat-tools {
  margin-top: 12px;
  gap: 10px;
}
.chat-tools .actions {
  gap: 10px;
}
.chat-error {
  color: var(--bad);
  font-size: 13px;
  margin-top: 10px;
}
.chat-preview {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
}
.chat-preview img {
  width: 64px;
  height: 64px;
  object-fit: contain;
  border-radius: 8px;
  background: var(--bg);
}
.chat-preview small {
  overflow-wrap: anywhere;
  flex: 1;
  min-width: 0;
}
.chat-expanded {
  display: block;
  max-width: 100%;
  max-height: 75dvh;
  margin: 18px auto 0;
  object-fit: contain;
}
@media (max-width: 480px) {
  .chat-messages {
    max-height: 380px;
  }
  .chat-bubble {
    max-width: 94%;
  }
  .chat-tools .actions small {
    display: none;
  }
  .chat-tools button {
    padding: 10px 14px;
  }
}
</style>
