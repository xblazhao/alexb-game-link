<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  Clock3,
  ImagePlus,
  LockKeyhole,
  MessageCircle,
  MoreHorizontal,
  Plus,
  Search,
  Send,
  ShieldBan,
  UserMinus,
  UserPlus,
  UsersRound,
  X,
} from "lucide-vue-next";
import { api, busy, code, go, lookup, me, notify, room, socialUnread, task } from "./session";
import Avatar from "./Avatar.vue";
import Dialog from "./Dialog.vue";

type Person = { id: number; name: string; nick: string; online?: boolean; status?: string; conversation?: string; note?: string; created?: number; game?: string; seen?: number };
type ChatMessage = { id: number; conversation: string; kind: "text" | "room_invite"; user: number | null; nick: string; text: string; image: boolean; created: number; roomId?: string | null; roomCode?: string; roomActive?: boolean; locked?: boolean };
type ChatItem = { id: string; type: "direct" | "group"; title: string; peer?: number; online?: boolean; friend?: boolean; updated: number; latest: null | { text: string; sender: string; image: boolean; kind: string }; unread: number; members?: number };
type Group = { id: string; conversation: string; name: string; owner: number; members: number; created: number; updated: number; unread: number };
type SocialState = { friends: Person[]; incoming: Person[]; outgoing: Person[]; blocked: Person[]; recent: Person[]; groups: Group[]; conversations: ChatItem[]; preferences: { requestPolicy: "anyone" | "teammates" | "closed"; presenceVisibility: "anyone" | "friends" | "hidden" }; totals: { friends: number; requests: number; unread: number } };
type Selection = { id: string; type: "direct" | "group"; title: string; peer?: number; friend?: boolean; owner?: number };
type Draft = { nonce: string; text: string; image?: string; mime?: string };

const view = ref<"messages" | "friends" | "groups" | "recent">("messages");
const state = ref<SocialState>();
const selected = ref<Selection>();
const messages = ref<ChatMessage[]>([]);
const text = ref("");
const photo = ref("");
const imageName = ref("");
const imageError = ref("");
const sending = ref(false);
const loadingMessages = ref(false);
const loadingState = ref(false);
const canSend = ref(true);
const hasMore = ref(false);
const newCount = ref(0);
const loadingOlder = ref(false);
const searchText = ref("");
const results = ref<Person[]>([]);
const searchBusy = ref(false);
const selectedMembers = ref<number[]>([]);
const groupName = ref("");
const createOpen = ref(false);
const actionOpen = ref(false);
const groupOpen = ref(false);
const renameOpen = ref(false);
const renameValue = ref("");
const closeGroupOpen = ref(false);
const previewImage = ref("");
const sendError = ref("");
const privacyDraft = ref({ requestPolicy: "anyone" as "anyone" | "teammates" | "closed", presenceVisibility: "friends" as "anyone" | "friends" | "hidden" });
const privacyDirty = ref(false);
const failedDraft = ref<Draft>();
const list = ref<HTMLDivElement>();
const picker = ref<HTMLInputElement>();
const pictureRequest = ref(0);
let stateTimer = 0;
let messageTimer = 0;
let searchTimer = 0;
let active = true;
let fetching = false;
let receivedThrough = 0;
let firstLoad = true;
let follow = true;

const currentFriend = computed(() => selected.value?.type === "direct" ? state.value?.friends.find((item) => item.id === selected.value?.peer) : undefined);
const currentGroup = computed(() => selected.value?.type === "group" ? state.value?.groups.find((item) => `g:${item.id}` === selected.value?.id) : undefined);
const selectedUnread = computed(() => selected.value ? state.value?.conversations.find((item) => item.id === selected.value?.id)?.unread || 0 : 0);

function messageText(error: unknown) { return error instanceof Error ? error.message : "操作失败，请重试"; }
function timeLabel(time: number) {
  const date = new Date(time);
  const today = new Date();
  const sameDay = date.toDateString() === today.toDateString();
  return (sameDay ? "" : `${date.getMonth() + 1}月${date.getDate()}日 `) + date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
function latestLabel(item?: ChatItem) {
  if (!item?.latest) return item?.type === "group" ? `${item.members || 1} 位成员` : "开始一段聊天";
  if (item.latest.kind === "room_invite") return `${item.latest.sender} 邀请加入联机`;
  return item.latest.image && !item.latest.text ? "发送了一张图片" : `${item.latest.sender}：${item.latest.text}`;
}
function nonce() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function loadState() {
  if (loadingState.value) return;
  loadingState.value = true;
  try {
    state.value = await api<SocialState>("social", { op: "state" });
    socialUnread.value = state.value.totals.unread;
    if (!privacyDirty.value) privacyDraft.value = { ...state.value.preferences };
    if (selected.value?.type === "direct") {
      const friend = state.value.friends.find((item) => item.id === selected.value?.peer);
      if (friend) selected.value = { ...selected.value, title: friend.nick, friend: true };
      else if (selected.value.friend) selected.value = { ...selected.value, friend: false };
    }
    if (selected.value?.type === "group") {
      const group = state.value.groups.find((item) => `g:${item.id}` === selected.value?.id);
      if (!group) closeConversation();
      else selected.value = { ...selected.value, title: group.name, owner: group.owner };
    }
  } catch (error) {
    if (active) sendError.value = messageText(error);
  } finally { loadingState.value = false; }
}
function closeConversation() {
  selected.value = undefined;
  messages.value = [];
  clearTimeout(messageTimer);
}
async function selectConversation(item: Selection) {
  selected.value = item;
  sessionStorage.setItem("alexb-social-conversation", JSON.stringify(item));
  messages.value = [];
  receivedThrough = 0;
  hasMore.value = false;
  firstLoad = true;
  follow = true;
  sendError.value = "";
  await fetchMessages(true);
  list.value?.scrollTo({ top: list.value.scrollHeight });
}
async function chooseFriend(person: Person) {
  await selectConversation({ id: person.conversation || `d:${Math.min(me.value!.id, person.id)}:${Math.max(me.value!.id, person.id)}`, type: "direct", peer: person.id, title: person.nick, friend: state.value?.friends.some((item) => item.id === person.id) });
  view.value = "messages";
}
async function chooseGroup(group: Group) {
  await selectConversation({ id: group.conversation, type: "group", title: group.name, owner: group.owner });
  view.value = "messages";
}
function scrollToBottom() {
  follow = true;
  newCount.value = 0;
  nextTick(() => { if (list.value) list.value.scrollTop = list.value.scrollHeight; });
}
function closeToBottom() { return !list.value || list.value.scrollHeight - list.value.scrollTop - list.value.clientHeight < 72; }
async function fetchMessages(initial = false) {
  if (!active || !selected.value || fetching) return;
  const conversation = selected.value.id;
  const wasFirstLoad = firstLoad;
  const markRead = initial || follow || closeToBottom();
  fetching = true;
  if (initial) loadingMessages.value = true;
  try {
    const data = await api<{ messages: ChatMessage[]; hasMore: boolean; canSend: boolean }>("social", {
      op: "messages", conversation,
      ...(!wasFirstLoad ? { after: receivedThrough } : {}),
      markRead,
    });
    if (!active || selected.value?.id !== conversation) return;
    canSend.value = data.canSend;
    if (wasFirstLoad) hasMore.value = data.hasMore;
    const shouldFollow = initial || closeToBottom();
    const known = new Set(messages.value.map((message) => message.id));
    const added = data.messages.filter((message) => !known.has(message.id));
    messages.value = [...messages.value, ...added].sort((a, b) => a.id - b.id);
    receivedThrough = Math.max(receivedThrough, ...data.messages.map((message) => message.id), 0);
    firstLoad = false;
    if (added.length && shouldFollow) scrollToBottom();
    else if (added.length) newCount.value += added.length;
    if (state.value) {
      const item = state.value.conversations.find((entry) => entry.id === conversation);
      const readCount = item?.unread || 0;
      if (item) item.unread = 0;
      state.value.totals.unread = Math.max(0, state.value.totals.unread - readCount);
      socialUnread.value = Math.max(0, socialUnread.value - readCount);
    }
    sendError.value = "";
  } catch (error) { if (active) sendError.value = messageText(error); }
  finally {
    fetching = false;
    loadingMessages.value = false;
    clearTimeout(messageTimer);
    if (active && selected.value) messageTimer = window.setTimeout(() => fetchMessages(), 2300);
  }
}
async function olderMessages() {
  if (!selected.value || !messages.value.length || loadingOlder.value) return;
  loadingOlder.value = true;
  try {
    const element = list.value;
    const height = element?.scrollHeight || 0;
    const top = element?.scrollTop || 0;
    const data = await api<{ messages: ChatMessage[]; hasMore: boolean }>("social", {
      op: "messages", conversation: selected.value.id, before: messages.value[0].id, markRead: false,
    });
    messages.value = [...data.messages, ...messages.value];
    hasMore.value = data.hasMore;
    await nextTick();
    if (element) element.scrollTop = top + element.scrollHeight - height;
  } catch (error) { sendError.value = messageText(error); }
  finally { loadingOlder.value = false; }
}
async function findPeople() {
  clearTimeout(searchTimer);
  if (view.value !== "friends" || searchText.value.trim().length < 2) { results.value = []; return; }
  searchBusy.value = true;
  searchTimer = window.setTimeout(async () => {
    try { results.value = await api<Person[]>("social", { op: "search", query: searchText.value.trim() }); }
    catch (error) { sendError.value = messageText(error); }
    finally { searchBusy.value = false; }
  }, 220);
}
async function requestFriend(person: Person) {
  await task(async () => {
    const result = await api<{ accepted: boolean }>("social", { op: "request", user: person.id });
    await loadState();
    if (result.accepted) notify(`${person.nick} 已成为好友`);
    else notify("好友申请已发送");
    results.value = results.value.map((item) => item.id === person.id ? { ...item, status: result.accepted ? "friend" : "outgoing" } : item);
  });
}
async function respond(person: Person, accept: boolean) {
  await task(async () => {
    await api("social", { op: "respond", user: person.id, accept });
    await loadState();
    notify(accept ? `已添加 ${person.nick}` : "已忽略申请");
  });
}
async function addBackFriend() {
  if (!selected.value?.peer) return;
  await task(async () => {
    const result = await api<{ accepted: boolean }>("social", { op: "request", user: selected.value!.peer });
    await loadState();
    notify(result.accepted ? "已重新添加好友" : "好友申请已重新发送");
  });
}
async function unblock(person: Person) {
  await task(async () => {
    await api("social", { op: "unblock", user: person.id });
    await loadState();
    notify(`已解除对 ${person.nick} 的屏蔽`);
  });
}
async function savePrivacy() {
  await task(async () => {
    state.value = await api<SocialState>("social", { op: "preferences", ...privacyDraft.value });
    privacyDirty.value = false;
    notify("隐私设置已保存");
  });
}
function toggleMember(id: number) {
  selectedMembers.value = selectedMembers.value.includes(id)
    ? selectedMembers.value.filter((current) => current !== id)
    : [...selectedMembers.value, id];
}
async function makeGroup() {
  await task(async () => {
    const latest = await api<SocialState>("social", { op: "groupCreate", name: groupName.value, users: selectedMembers.value });
    state.value = latest;
    const group = latest.groups[0];
    groupName.value = "";
    selectedMembers.value = [];
    createOpen.value = false;
    view.value = "messages";
    await chooseGroup(group);
    notify("群组已创建");
  });
}
async function inviteMember(person: Person) {
  if (!selected.value || selected.value.type !== "group") return;
  await task(async () => {
    state.value = await api<SocialState>("social", { op: "groupAdd", group: selected.value!.id.slice(2), user: person.id });
    await loadState();
    await fetchMessages(true);
    notify(`已邀请 ${person.nick} 加入群组`);
  });
}
async function removeFriend(block: boolean) {
  if (!selected.value?.peer) return;
  const peer = selected.value.peer;
  await task(async () => {
    await api("social", { op: block ? "block" : "remove", user: peer });
    actionOpen.value = false;
    selected.value = { ...selected.value!, friend: false };
    await loadState();
    if (block) closeConversation();
    notify(block ? "已屏蔽该玩家" : "已从好友中移除");
  });
}
async function leaveGroup() {
  if (!selected.value || selected.value.type !== "group") return;
  await task(async () => {
    await api("social", { op: "groupLeave", group: selected.value!.id.slice(2) });
    actionOpen.value = false;
    closeConversation();
    await loadState();
    notify("已离开群组");
  });
}
async function renameGroup() {
  if (!selected.value || selected.value.type !== "group") return;
  await task(async () => {
    state.value = await api<SocialState>("social", { op: "groupRename", group: selected.value!.id.slice(2), name: renameValue.value.trim() });
    selected.value = { ...selected.value!, title: renameValue.value.trim() };
    renameOpen.value = false;
    actionOpen.value = false;
    notify("群组名称已修改");
  });
}
async function closeGroup() {
  if (!selected.value || selected.value.type !== "group") return;
  await task(async () => {
    await api("social", { op: "groupClose", group: selected.value!.id.slice(2) });
    closeGroupOpen.value = false;
    actionOpen.value = false;
    closeConversation();
    await loadState();
    notify("群组已解散");
  });
}
async function sendMessage(retry = false) {
  if (!selected.value || !canSend.value || sending.value) return;
  const draft = retry ? failedDraft.value : {
    nonce: nonce(), text: text.value.trim(),
    ...(photo.value ? { image: photo.value, mime: "image/jpeg" } : {}),
  };
  if (!draft || (!draft.text && !draft.image)) return;
  sending.value = true;
  sendError.value = "";
  failedDraft.value = draft;
  try {
    const result = await api<ChatMessage>("social", { op: "send", conversation: selected.value.id, ...draft });
    text.value = "";
    clearPhoto();
    failedDraft.value = undefined;
    messages.value = [...messages.value, result];
    receivedThrough = Math.max(receivedThrough, result.id);
    scrollToBottom();
    loadState();
  } catch (error) { sendError.value = messageText(error); }
  finally { sending.value = false; }
}
function keydown(event: KeyboardEvent) {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
    event.preventDefault();
    void sendMessage(!!failedDraft.value);
  }
}
function clearPhoto() {
  pictureRequest.value++;
  photo.value = imageName.value = imageError.value = "";
  if (picker.value) picker.value.value = "";
}
function loadImage(file: File) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const reader = new FileReader();
    const image = new Image();
    reader.onerror = () => reject(new Error("图片无法读取"));
    reader.onload = () => {
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("图片无法读取"));
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
async function chooseImage(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  imageError.value = "";
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) { imageError.value = "请选择 PNG、JPEG 或 WebP 图片"; return; }
  if (file.size > 10 * 1024 * 1024) { imageError.value = "图片不能超过 10 MB"; return; }
  const request = ++pictureRequest.value;
  try {
    const image = await loadImage(file);
    if (request !== pictureRequest.value) return;
    const scale = Math.min(1, 1800 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
    let quality = 0.86;
    let data = canvas.toDataURL("image/jpeg", quality);
    while (data.length > 690000 && quality > 0.48) { quality -= 0.08; data = canvas.toDataURL("image/jpeg", quality); }
    if (data.length > 690000) throw new Error("图片压缩后仍然太大，请选择较小图片");
    if (request === pictureRequest.value) { photo.value = data.split(",")[1]; imageName.value = file.name; }
  } catch (error) { imageError.value = messageText(error); }
}
async function inviteCurrentRoom() {
  if (!selected.value || !room.value) return;
  await task(async () => {
    const invite = await api<ChatMessage & { game: string; roomTitle: string }>("social", {
      op: "invite", conversation: selected.value!.id, roomId: room.value!.id, nonce: nonce(),
    });
    messages.value = [...messages.value, invite];
    receivedThrough = Math.max(receivedThrough, invite.id);
    scrollToBottom();
    await loadState();
    notify(`已向 ${selected.value?.title} 分享房间`);
  });
}
async function joinInvite(message: ChatMessage) {
  if (!message.roomActive || !message.roomCode) return;
  code.value = message.roomCode;
  await task(lookup);
}
function createRoomFromChat() { go("create"); }
function showConversation(item: ChatItem) {
  if (item.type === "group") {
    const group = state.value?.groups.find((entry) => `g:${entry.id}` === item.id);
    if (group) void chooseGroup(group);
  } else {
    const person = state.value?.friends.find((entry) => entry.id === item.peer);
    void selectConversation({ id: item.id, type: "direct", peer: item.peer, title: item.title, friend: item.friend });
  }
}
function backToList() { closeConversation(); }
onMounted(async () => {
  try {
    const stored = sessionStorage.getItem("alexb-social-conversation");
    if (stored) {
      const item = JSON.parse(stored) as Selection;
      if (item?.id && ["direct", "group"].includes(item.type)) selected.value = item;
    }
  } catch { sessionStorage.removeItem("alexb-social-conversation"); }
  await loadState();
  if (selected.value) await fetchMessages(true);
  stateTimer = window.setInterval(() => { void loadState(); }, 4500);
});
onBeforeUnmount(() => {
  active = false;
  clearInterval(stateTimer);
  clearTimeout(messageTimer);
  clearTimeout(searchTimer);
});
watch(view, () => { if (view.value !== "friends") { searchText.value = ""; results.value = []; } });
watch(searchText, findPeople);
</script>

<template>
  <section class="social-page">
    <header class="social-top">
      <div>
        <p class="social-kicker">ALEXB · 玩家空间</p>
        <h1>好友与消息<span>.</span></h1>
        <p class="social-subtitle">离开游戏也能保持联系，约好下一场再一起上线。</p>
      </div>
      <div class="social-top-actions">
        <span class="social-count"><UsersRound />{{ state?.totals.friends || 0 }} 位好友</span>
        <button v-if="!room" class="primary" @click="createRoomFromChat"><Plus />创建房间</button>
        <button v-else class="soft" @click="go('room')"><ArrowUpRight />回到当前房间</button>
      </div>
    </header>

    <div class="social-workspace" :class="{ 'conversation-open': !!selected }">
      <aside class="social-rail">
        <div class="social-tabs" role="tablist" aria-label="社交内容">
          <button role="tab" :aria-selected="view === 'messages'" :class="{ active: view === 'messages' }" @click="view = 'messages'">
            <MessageCircle />消息 <span v-if="state?.totals.unread" class="tab-count">{{ state.totals.unread > 99 ? '99+' : state.totals.unread }}</span>
          </button>
          <button role="tab" :aria-selected="view === 'friends'" :class="{ active: view === 'friends' }" @click="view = 'friends'">
            <UserPlus />好友 <span v-if="state?.totals.requests" class="tab-count">{{ state.totals.requests }}</span>
          </button>
          <button role="tab" :aria-selected="view === 'groups'" :class="{ active: view === 'groups' }" @click="view = 'groups'"><UsersRound />群组</button>
          <button role="tab" :aria-selected="view === 'recent'" :class="{ active: view === 'recent' }" @click="view = 'recent'"><Clock3 />最近队友</button>
        </div>

        <div v-if="view === 'friends'" class="social-search">
          <label for="friend-search">搜索玩家</label>
          <div class="field"><Search /><input id="friend-search" v-model.trim="searchText" maxlength="32" placeholder="账号或昵称，至少 2 个字" /></div>
        </div>

        <div class="social-rail-list" :aria-busy="loadingState">
          <template v-if="view === 'messages'">
            <p class="rail-heading">最近消息</p>
            <button v-for="item in state?.conversations || []" :key="item.id" class="social-row" :class="{ selected: selected?.id === item.id }" @click="showConversation(item)">
              <span class="row-avatar" :class="{ group: item.type === 'group' }"><Avatar v-if="item.type === 'direct' && item.peer" :id="item.peer" /><UsersRound v-else /></span>
              <span class="row-copy"><strong>{{ item.title }}</strong><small>{{ latestLabel(item) }}</small></span>
              <span class="row-meta"><small>{{ item.updated ? timeLabel(item.updated) : '' }}</small><i v-if="item.unread" class="unread-dot">{{ item.unread > 99 ? '99+' : item.unread }}</i></span>
            </button>
            <div v-if="!state?.conversations.length" class="rail-empty"><MessageCircle /><strong>还没有聊天</strong><small>添加好友后，就可以在这里联系。</small><button class="link" @click="view = 'friends'">查找好友<ArrowUpRight /></button></div>
          </template>

          <template v-else-if="view === 'friends'">
            <template v-if="searchText.length >= 2">
              <p class="rail-heading">搜索结果 <span>{{ searchBusy ? '搜索中…' : results.length }}</span></p>
              <div v-for="person in results" :key="person.id" class="social-row search-result">
                <span class="row-avatar"><Avatar :id="person.id" /></span>
                <span class="row-copy"><strong>{{ person.nick }}</strong><small>@{{ person.name }}<span v-if="person.online" class="online-label"> · 在线</span></small></span>
                <button v-if="person.status === 'none'" class="icon mini" :aria-label="'添加 ' + person.nick" @click="requestFriend(person)"><UserPlus /></button>
                <button v-else-if="person.status === 'incoming'" class="primary mini" @click="respond(person, true)"><Check />接受</button>
                <span v-else class="relation-label">{{ person.status === 'friend' ? '已添加' : person.status === 'outgoing' ? '已发送' : '不可用' }}</span>
              </div>
              <p v-if="!results.length && !searchBusy" class="rail-empty">没有找到匹配的玩家。</p>
            </template>
            <template v-else>
              <section v-if="state?.incoming.length" class="social-sublist">
                <p class="rail-heading">好友申请 <span>{{ state.incoming.length }}</span></p>
                <article v-for="person in state.incoming" :key="person.id" class="request-row">
                  <span class="row-avatar"><Avatar :id="person.id" /></span>
                  <div class="row-copy"><strong>{{ person.nick }}</strong><small>@{{ person.name }}<template v-if="person.note"> · {{ person.note }}</template></small></div>
                  <button class="icon mini accept" :aria-label="'接受 ' + person.nick" @click="respond(person, true)"><Check /></button>
                  <button class="icon mini dismiss" :aria-label="'忽略 ' + person.nick" @click="respond(person, false)"><X /></button>
                </article>
              </section>
              <p class="rail-heading">我的好友 <span>{{ state?.friends.length || 0 }}</span></p>
              <div v-for="person in state?.friends || []" :key="person.id" class="social-row" :class="{ selected: selected?.peer === person.id }" role="button" tabindex="0" @click="chooseFriend(person)" @keydown.enter="chooseFriend(person)">
                <span class="row-avatar"><Avatar :id="person.id" /><i class="presence-dot" :class="{ online: person.online }"></i></span>
                <span class="row-copy"><strong>{{ person.nick }}</strong><small>@{{ person.name }}<span v-if="person.online" class="online-label"> · 在线</span></small></span>
              </div>
              <template v-if="state?.blocked.length">
                <p class="rail-heading blocked-heading">已屏蔽 <span>{{ state.blocked.length }}</span></p>
                <div v-for="person in state.blocked" :key="person.id" class="social-row blocked-row">
                  <span class="row-avatar"><Avatar :id="person.id" /></span>
                  <span class="row-copy"><strong>{{ person.nick }}</strong><small>@{{ person.name }}</small></span>
                  <button class="link" @click="unblock(person)">解除</button>
                </div>
              </template>
              <div v-if="!state?.friends.length && !state?.incoming.length" class="rail-empty"><UserPlus /><strong>从朋友开始</strong><small>搜索账号或昵称，发送好友申请。</small></div>
            </template>
              <details class="privacy-settings">
                <summary><ShieldBan />隐私设置<span>谁能加你，以及谁能看到你的在线状态</span></summary>
                <label>好友申请<select v-model="privacyDraft.requestPolicy" @change="privacyDirty = true"><option value="anyone">所有玩家</option><option value="teammates">最近 30 天的队友</option><option value="closed">暂不接收</option></select></label>
                <label>在线状态<select v-model="privacyDraft.presenceVisibility" @change="privacyDirty = true"><option value="anyone">所有玩家</option><option value="friends">仅好友</option><option value="hidden">隐藏</option></select></label>
                <small>关闭或隐藏后不会改变已有的好友与聊天记录。</small>
                <button class="soft save-privacy" :disabled="!privacyDirty || busy" @click="savePrivacy"><Check />保存隐私设置</button>
              </details>
          </template>

          <template v-else-if="view === 'groups'">
            <div class="rail-section-title"><p class="rail-heading">我的群组 <span>{{ state?.groups.length || 0 }}</span></p><button class="icon mini" aria-label="新建群组" @click="createOpen = true"><Plus /></button></div>
            <button v-for="group in state?.groups || []" :key="group.id" class="social-row" :class="{ selected: selected?.id === group.conversation }" @click="chooseGroup(group)">
              <span class="row-avatar group"><UsersRound /></span>
              <span class="row-copy"><strong>{{ group.name }}</strong><small>{{ group.members }} 位成员<span v-if="group.owner === me?.id"> · 群主</span></small></span>
              <i v-if="group.unread" class="unread-dot">{{ group.unread }}</i>
            </button>
            <div v-if="!state?.groups.length" class="rail-empty"><UsersRound /><strong>创建一个群组</strong><small>把常一起玩的好友聚在一起，约局和聊天更方便。</small><button class="link" @click="createOpen = true">新建群组<Plus /></button></div>
          </template>

          <template v-else>
            <p class="rail-heading">一起玩过的人</p>
            <div v-for="person in state?.recent || []" :key="person.id" class="social-row" role="button" tabindex="0" @click="person.status === 'friend' ? chooseFriend(person) : view = 'friends'" @keydown.enter="person.status === 'friend' ? chooseFriend(person) : view = 'friends'">
              <span class="row-avatar"><Avatar :id="person.id" /></span>
              <span class="row-copy"><strong>{{ person.nick }}</strong><small>{{ person.game }} · {{ person.seen ? timeLabel(person.seen) : '' }}</small></span>
              <button v-if="person.status === 'none'" class="icon mini" :aria-label="'添加 ' + person.nick" @click.stop="requestFriend(person)"><UserPlus /></button>
              <span v-else-if="person.status === 'friend'" class="relation-label">已添加</span>
              <span v-else class="relation-label">申请中</span>
            </div>
            <div v-if="!state?.recent.length" class="rail-empty"><Clock3 /><strong>最近队友会出现在这里</strong><small>结束一场联机后，可以很快找到刚一起玩的玩家。</small></div>
          </template>
        </div>
        <div class="social-rail-foot"><span><i class="status-light"></i>消息仅对会话成员开放</span></div>
      </aside>

      <main class="social-chat" :class="{ empty: !selected }">
        <template v-if="selected">
          <header class="chat-topline">
            <button class="icon back-chat" aria-label="返回消息列表" @click="backToList"><ArrowLeft /></button>
            <span class="chat-person-avatar"><Avatar v-if="selected.type === 'direct' && selected.peer" :id="selected.peer" /><UsersRound v-else /></span>
            <div class="chat-person-name"><h2>{{ selected.title }}</h2><small v-if="selected.type === 'group'">{{ currentGroup?.members || 1 }} 位成员<span v-if="selected.owner === me?.id"> · 你是群主</span></small><small v-else>{{ currentFriend?.online ? '在线' : selected.friend ? '好友' : '历史会话' }}</small></div>
            <button v-if="selected.type === 'group'" class="soft invite-room" @click="groupOpen = true"><UserPlus />邀请好友</button>
            <button v-if="selected.type === 'direct' && !selected.friend" class="soft invite-room" @click="addBackFriend"><UserPlus />添加好友</button>
            <button v-if="room" class="primary invite-room" @click="inviteCurrentRoom"><ArrowUpRight />邀请进当前房间</button>
            <button v-else class="soft invite-room" @click="createRoomFromChat"><Plus />创建房间</button>
            <button v-if="selected.type === 'direct' && selected.friend" class="icon chat-actions" aria-label="好友选项" @click="actionOpen = true"><MoreHorizontal /></button>
            <button v-else-if="selected.type === 'group'" class="icon chat-actions" aria-label="群组设置" @click="actionOpen = true"><MoreHorizontal /></button>
          </header>
          <div class="chat-context"><span><i></i>消息会保留在当前站点</span><span v-if="selected.type === 'group'">仅群成员可查看</span><span v-else>好友之间可发送文字和图片</span></div>
          <div ref="list" class="social-messages" @scroll="follow = closeToBottom()" aria-live="polite" aria-label="消息记录">
            <button v-if="hasMore" class="older-button" :disabled="loadingOlder" @click="olderMessages">{{ loadingOlder ? '正在加载…' : '查看更早消息' }}</button>
            <div v-if="loadingMessages && !messages.length" class="message-loading"><i></i><i></i><i></i></div>
            <div v-else-if="!messages.length" class="conversation-empty"><span><MessageCircle /></span><h3>从这里开始聊</h3><p>你可以分享消息、图片，也可以把当前游戏房间发给对方。</p><button v-if="room" class="soft" @click="inviteCurrentRoom"><ArrowUpRight />邀请加入 {{ room.title }}</button><button v-else class="soft" @click="createRoomFromChat"><Plus />创建一间房，开始联机</button></div>
            <article v-for="message in messages" :key="message.id" class="chat-message" :class="{ mine: message.user === me?.id, system: message.kind === 'room_invite' }">
              <Avatar v-if="message.user !== me?.id && selected.type === 'group'" :id="message.user || 0" />
              <div class="message-body">
                <div class="message-meta"><strong v-if="message.user !== me?.id">{{ message.nick }}</strong><time>{{ timeLabel(message.created) }}</time></div>
                <div v-if="message.kind === 'room_invite'" class="room-invite-card">
                  <div class="invite-card-icon"><ArrowUpRight /></div><div class="invite-card-copy"><strong>{{ message.roomActive ? '游戏房间邀请' : '这场联机已结束' }}</strong><small>{{ message.nick }} 邀请你一起联机</small></div>
                  <button v-if="message.roomActive" class="primary mini" @click="joinInvite(message)">查看并加入<ArrowUpRight /></button>
                  <span v-else class="closed-label">已结束</span>
                  <LockKeyhole v-if="message.locked" class="invite-lock" aria-label="需要房间密码" />
                </div>
                <div v-else class="message-bubble">
                  <button v-if="message.image" class="social-image" aria-label="查看聊天图片" @click="previewImage = String(message.id)"><img :src="'/social-images/' + message.id" alt="聊天图片" loading="lazy" /></button>
                  <p v-if="message.text">{{ message.text }}</p>
                </div>
              </div>
            </article>
          </div>
          <div v-if="selectedUnread || newCount" class="chat-new-messages"><button @click="scrollToBottom">{{ Math.max(selectedUnread, newCount) }} 条新消息</button></div>
          <p v-if="!canSend && selected.type === 'direct'" class="chat-readonly">这段历史聊天仍可查看。重新添加好友后可以继续发送消息。</p>
          <form v-else class="chat-compose" @submit.prevent="sendMessage(!!failedDraft)">
            <div v-if="photo" class="image-preview"><img :src="'data:image/jpeg;base64,' + photo" alt="待发送图片" /><span>{{ imageName }}</span><button type="button" class="icon mini" aria-label="移除图片" @click="clearPhoto"><X /></button></div>
            <textarea v-model="text" rows="2" maxlength="2000" aria-label="发送消息" placeholder="写一条消息…" @keydown="keydown" @input="sendError = ''; failedDraft = undefined"></textarea>
            <div class="compose-foot"><div class="compose-tools"><label class="icon mini" aria-label="选择聊天图片" title="发送图片"><ImagePlus /><input ref="picker" type="file" accept="image/png,image/jpeg,image/webp" @change="chooseImage" /></label><span>Enter 发送 · Shift + Enter 换行</span><small v-if="text.length">{{ text.length }}/2000</small></div><button class="primary send-button" :disabled="sending || (!text.trim() && !photo)" :aria-label="failedDraft ? '重试发送' : '发送'"><Send />{{ sending ? '发送中…' : failedDraft ? '重试发送' : '发送' }}</button></div>
            <p v-if="sendError || imageError" class="chat-error" role="alert">{{ sendError || imageError }}<button v-if="failedDraft" type="button" class="link" @click="sendMessage(true)">重试</button></p>
          </form>
        </template>
        <div v-else class="social-placeholder">
          <div class="placeholder-art"><span class="art-orbit orbit-a"></span><span class="art-orbit orbit-b"></span><span class="art-center"><MessageCircle /></span><i v-for="i in 9" :key="i" :style="{ '--i': i }"></i></div>
          <p class="social-kicker">好玩的事，从一句话开始</p>
          <h2>继续和队友保持联系</h2>
          <p>选择一位好友或群组，发消息、分享图片，约好下次联机。</p>
          <div class="placeholder-actions"><button class="primary" @click="view = 'friends'"><UserPlus />添加好友</button><button class="soft" @click="createOpen = true"><UsersRound />创建群组</button></div>
          <div class="placeholder-note"><i class="status-light"></i>你的好友和聊天记录保存在当前 AlexB 站点</div>
        </div>
      </main>
    </div>

    <Dialog v-if="createOpen" @close="createOpen = false">
      <template #title><UsersRound />创建群组</template>
      <p>为常一起玩的朋友建立一个长期聊天空间。只有好友可以加入。</p>
      <label class="social-form-label">群组名称<input v-model.trim="groupName" maxlength="32" placeholder="例如：周五晚上一起玩" /></label>
      <div class="member-picker"><p>选择好友 <small>已选 {{ selectedMembers.length }}</small></p><button v-for="person in state?.friends || []" :key="person.id" class="member-choice" :aria-pressed="selectedMembers.includes(person.id)" @click="toggleMember(person.id)"><Avatar :id="person.id" /><span>{{ person.nick }}</span><Check v-if="selectedMembers.includes(person.id)" /></button><small v-if="!state?.friends.length">先添加好友，再创建群组。</small></div>
      <button class="primary dialog-submit" :disabled="busy || !groupName.trim() || !selectedMembers.length" @click="makeGroup"><Plus />创建群组</button>
    </Dialog>
    <Dialog v-if="actionOpen" @close="actionOpen = false">
      <template #title>{{ selected?.type === 'group' ? '群组设置' : '好友选项' }}</template>
      <template v-if="selected?.type === 'direct'"><p>{{ selected.title }} 的好友关系与消息权限。</p><button class="soft dialog-option" @click="removeFriend(false)"><UserMinus />移除好友</button><button class="danger soft dialog-option" @click="removeFriend(true)"><ShieldBan />屏蔽玩家</button></template>
      <template v-else><p>{{ selected?.title }} · {{ currentGroup?.members || 0 }} 位成员</p><button v-if="selected?.owner === me?.id" class="soft dialog-option" @click="renameValue = selected?.title || ''; actionOpen = false; renameOpen = true"><MessageCircle />修改群名称</button><button v-if="selected?.owner === me?.id" class="danger soft dialog-option" @click="actionOpen = false; closeGroupOpen = true"><X />解散群组</button><button v-if="selected?.owner === me?.id" class="soft dialog-option" @click="leaveGroup"><UserMinus />退出群组并移交群主</button><button v-else class="danger soft dialog-option" @click="leaveGroup"><UserMinus />离开群组</button></template>
    </Dialog>
    <Dialog v-if="renameOpen" @close="renameOpen = false">
      <template #title>修改群名称</template>
      <label class="social-form-label">群组名称<input v-model.trim="renameValue" maxlength="32" required /></label>
      <button class="primary dialog-submit" :disabled="busy || !renameValue.trim()" @click="renameGroup"><Check />保存名称</button>
    </Dialog>
    <Dialog v-if="closeGroupOpen" @close="closeGroupOpen = false">
      <template #title>解散群组？</template>
      <p>群组“{{ selected?.title }}”及其群聊记录会一并删除，成员将无法再访问。</p>
      <button class="destructive dialog-submit" :disabled="busy" @click="closeGroup"><X />解散群组</button>
    </Dialog>
    <Dialog v-if="groupOpen" @close="groupOpen = false">
      <template #title><UserPlus />邀请好友进群</template>
      <p>选择好友加入 {{ selected?.title }}。</p>
      <div class="member-picker"><button v-for="person in state?.friends || []" :key="person.id" class="member-choice" @click="inviteMember(person)"><Avatar :id="person.id" /><span>{{ person.nick }}</span><Plus /></button><small v-if="!state?.friends.length">目前没有可邀请的好友。</small></div>
    </Dialog>
    <Dialog v-if="previewImage" @close="previewImage = ''">
      <template #title>聊天图片</template>
      <img class="expanded-social-image" :src="'/social-images/' + previewImage" alt="聊天图片" />
    </Dialog>
  </section>
</template>

<style scoped>
.social-page { padding-bottom: 28px; animation: social-arrive .42s cubic-bezier(.16,1,.3,1) both; }
.social-top { display:flex; align-items:flex-end; justify-content:space-between; gap:24px; padding:12px 0 27px; }
.social-top h1 { font-size:clamp(34px,4.2vw,58px); line-height:1.08; }
.social-top h1 span { color:var(--acid); }
.social-kicker { color:var(--acid); font-size:11px; font-weight:700; letter-spacing:.17em; text-transform:uppercase; margin:0 0 8px; }
.social-subtitle { margin-top:9px; }
.social-top-actions { display:flex; align-items:center; gap:10px; }
.social-count { color:var(--muted); display:flex; gap:8px; align-items:center; white-space:nowrap; margin-right:10px; }
.social-workspace { display:grid; grid-template-columns:minmax(280px,.82fr) minmax(400px,1.5fr); min-height:min(690px,calc(100vh - 245px)); gap:16px; }
.social-rail,.social-chat { min-width:0; border:1px solid rgba(var(--tint),.2); border-radius:20px; background:linear-gradient(145deg,rgba(var(--tint),.055),transparent 42%),rgba(var(--paper),.87); box-shadow:0 18px 64px #02051726; overflow:hidden; }
.social-rail { display:flex; flex-direction:column; }
.social-tabs { display:grid; grid-template-columns:repeat(4,1fr); gap:3px; padding:12px; border-bottom:1px solid rgba(var(--tint),.12); background:rgba(var(--night),.27); }
.social-tabs button { min-width:0; min-height:58px; padding:8px 4px; border:1px solid transparent; background:transparent; color:var(--muted); flex-direction:column; gap:4px; font-size:11px; position:relative; }
.social-tabs button svg { width:18px; height:18px; }
.social-tabs button.active { color:var(--txt); border-color:rgba(193,250,97,.19); background:rgba(193,250,97,.095); }
.social-tabs button.active svg { color:var(--acid); }
.tab-count { position:absolute; top:3px; right:calc(50% - 26px); min-width:16px; height:16px; padding:0 4px; display:grid; place-items:center; border-radius:999px; background:var(--acid); color:#102012; font-size:10px; font-weight:800; }
.social-search { padding:16px 16px 4px; }
.social-search label { display:block; color:var(--muted); margin-bottom:7px; font-size:12px; }
.social-search .field { display:flex; align-items:center; gap:9px; padding:0 10px; min-height:42px; }
.social-search .field input { min-width:0; width:100%; padding:9px 0; border:0; background:transparent; outline:none; }
.social-rail-list { flex:1; min-height:0; overflow:auto; padding:12px 10px; }
.rail-heading { padding:9px 9px 8px; color:rgba(var(--tint),.8); font-size:11px; font-weight:700; letter-spacing:.09em; text-transform:uppercase; display:flex; justify-content:space-between; align-items:center; }
.rail-heading span { color:var(--acid); font-variant-numeric:tabular-nums; }
.social-row { display:flex; width:100%; align-items:center; justify-content:flex-start; text-align:left; gap:10px; min-height:62px; padding:9px 10px; margin:1px 0; border:1px solid transparent; background:transparent; }
.social-row.selected { background:rgba(var(--tint),.09); border-color:rgba(var(--tint),.13); }
.row-avatar,.chat-person-avatar { position:relative; flex:none; width:39px; height:39px; display:grid; place-items:center; border-radius:13px; color:var(--acid); background:rgba(var(--tint),.075); border:1px solid rgba(var(--tint),.15); overflow:hidden; }
.row-avatar.group { color:var(--acid); background:rgba(193,250,97,.105); }
.row-avatar :deep(.avatar) { width:100%; height:100%; }
.presence-dot { position:absolute; right:0; bottom:0; width:10px; height:10px; border-radius:50%; background:#65736c; border:2px solid var(--card); }
.presence-dot.online { background:#a8e96b; box-shadow:0 0 0 3px rgba(193,250,97,.12); }
.row-copy { min-width:0; flex:1; display:grid; gap:2px; }
.row-copy strong { overflow:hidden; white-space:nowrap; text-overflow:ellipsis; font-size:14px; }
.row-copy small { overflow:hidden; white-space:nowrap; text-overflow:ellipsis; color:var(--muted); font-size:11px; }
.online-label { color:var(--acid); }
.row-meta { display:grid; justify-items:end; align-self:stretch; align-content:space-between; color:var(--muted); font-size:10px; }
.unread-dot { min-width:18px; height:18px; padding:0 5px; display:grid; place-items:center; border-radius:99px; background:var(--acid); color:#102012; font-size:10px; font-style:normal; font-weight:800; }
.relation-label { flex:none; color:var(--muted); font-size:11px; }
.icon.mini { width:34px; height:34px; min-width:34px; min-height:34px; padding:0; border-radius:9px; }
.search-result { border-bottom:1px solid rgba(var(--tint),.08); border-radius:0; }
.request-row { display:flex; align-items:center; gap:8px; padding:9px; margin:0 0 4px; background:rgba(var(--acid),.065); border-radius:12px; }
.request-row .row-copy { flex:1; min-width:0; display:grid; }
.request-row .row-copy strong,.request-row .row-copy small { overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
.accept { color:var(--acid); }
.dismiss { color:var(--muted); }
.rail-section-title { display:flex; align-items:center; justify-content:space-between; }
.rail-section-title .rail-heading { flex:1; }
.rail-empty { min-height:185px; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:9px; padding:20px; text-align:center; color:var(--muted); }
.rail-empty > svg { width:23px; height:23px; color:var(--acid); margin-bottom:3px; }
.rail-empty strong { color:var(--txt); font-size:14px; }
.rail-empty small { max-width:220px; line-height:1.6; }
.rail-empty .link { margin-top:6px; }
.social-rail-foot { padding:12px 16px; border-top:1px solid rgba(var(--tint),.1); color:var(--muted); font-size:11px; }
.social-rail-foot span { display:flex; gap:8px; align-items:center; }
.status-light { width:7px; height:7px; border-radius:50%; background:var(--acid); box-shadow:0 0 0 3px rgba(193,250,97,.1); }
.privacy-settings { margin:20px 4px 4px; padding:12px; border:1px solid rgba(var(--tint),.13); border-radius:13px; background:rgba(var(--night),.22); }
.privacy-settings summary { display:grid; grid-template-columns:18px 1fr; align-items:center; gap:2px 8px; list-style:none; cursor:pointer; font-size:12px; font-weight:650; }
.privacy-settings summary::-webkit-details-marker { display:none; }
.privacy-settings summary > svg { color:var(--acid); width:16px; height:16px; grid-row:span 2; }
.privacy-settings summary span { grid-column:2; color:var(--muted); font-size:10px; font-weight:400; }
.privacy-settings > label { display:grid; gap:5px; margin-top:12px; color:var(--muted); font-size:11px; }
.privacy-settings select { width:100%; min-height:37px; padding:7px 8px; border:1px solid var(--line); border-radius:9px; background:rgba(var(--night),.62); font-size:12px; }
.privacy-settings > small { display:block; margin-top:9px; font-size:10px; line-height:1.5; }
.save-privacy { width:100%; min-height:34px; margin-top:10px; padding:6px; font-size:11px; }
.social-chat { display:flex; flex-direction:column; min-height:0; position:relative; }
.chat-topline { display:flex; align-items:center; gap:12px; min-height:74px; padding:12px 17px; border-bottom:1px solid rgba(var(--tint),.12); background:rgba(var(--night),.2); }
.chat-person-avatar { width:44px; height:44px; border-radius:15px; }
.chat-person-avatar :deep(.avatar) { width:100%; height:100%; }
.chat-person-name { min-width:0; flex:1; }
.chat-person-name h2 { font-size:18px; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
.chat-person-name small { display:block; color:var(--muted); font-size:11px; margin-top:3px; }
.chat-actions { width:38px; height:38px; padding:0; }
.invite-room { min-height:39px; padding:8px 11px; font-size:12px; white-space:nowrap; }
.invite-room svg { width:16px; height:16px; }
.chat-context { display:flex; justify-content:space-between; gap:10px; padding:10px 18px; font-size:11px; color:var(--muted); border-bottom:1px solid rgba(var(--tint),.065); }
.chat-context span:first-child { display:flex; align-items:center; gap:7px; }
.chat-context i { width:6px; height:6px; border-radius:50%; background:var(--acid); }
.social-messages { flex:1; min-height:250px; overflow:auto; padding:14px clamp(14px,3vw,34px); scroll-behavior:smooth; }
.older-button { display:flex; margin:4px auto 18px; padding:7px 12px; color:var(--muted); background:rgba(var(--night),.5); border-color:rgba(var(--tint),.12); font-size:11px; }
.chat-message { display:flex; align-items:flex-end; gap:8px; margin:10px 0; animation:message-in .25s cubic-bezier(.16,1,.3,1) both; }
.chat-message > :deep(.avatar) { width:28px; height:28px; flex:none; }
.chat-message.mine { justify-content:flex-end; }
.message-body { max-width:min(76%,580px); display:grid; gap:4px; }
.mine .message-body { justify-items:end; }
.message-meta { display:flex; align-items:center; gap:8px; color:var(--muted); font-size:10px; padding:0 4px; }
.message-meta strong { color:var(--txt); font-size:11px; }
.message-bubble { padding:10px 13px; border:1px solid rgba(var(--tint),.14); border-radius:5px 15px 15px 15px; background:rgba(var(--night),.63); color:var(--txt); min-width:44px; }
.mine .message-bubble { border-radius:15px 5px 15px 15px; border-color:rgba(193,250,97,.16); background:rgba(193,250,97,.11); }
.message-bubble p { white-space:pre-wrap; overflow-wrap:anywhere; line-height:1.65; }
.social-image { display:block; padding:0; overflow:hidden; max-width:min(300px,62vw); max-height:290px; background:transparent; border:0; }
.social-image img { display:block; width:auto; max-width:100%; max-height:290px; object-fit:contain; border-radius:8px; }
.social-image + p { margin-top:8px; }
.room-invite-card { position:relative; display:flex; align-items:center; gap:10px; min-height:68px; padding:11px; border:1px solid rgba(193,250,97,.24); border-radius:13px; background:linear-gradient(120deg,rgba(193,250,97,.12),rgba(var(--night),.7) 62%); }
.invite-card-icon { width:35px; height:35px; flex:none; display:grid; place-items:center; border-radius:11px; color:var(--acid); background:rgba(193,250,97,.13); }
.invite-card-copy { min-width:0; flex:1; display:grid; gap:3px; }
.invite-card-copy strong { font-size:13px; }
.invite-card-copy small { color:var(--muted); font-size:10px; }
.room-invite-card .mini { min-height:34px; padding:6px 9px; font-size:11px; white-space:nowrap; }
.closed-label { color:var(--muted); font-size:11px; }
.invite-lock { color:var(--muted); width:14px; height:14px; }
.conversation-empty { min-height:240px; height:100%; display:flex; align-items:center; justify-content:center; flex-direction:column; gap:9px; text-align:center; padding:25px; }
.conversation-empty > span { width:48px; height:48px; display:grid; place-items:center; border:1px solid rgba(193,250,97,.21); border-radius:16px; color:var(--acid); background:rgba(193,250,97,.09); }
.conversation-empty h3 { margin-top:3px; }
.conversation-empty p { max-width:360px; font-size:13px; }
.conversation-empty button { margin-top:5px; }
.chat-compose { margin:0 14px 14px; border:1px solid rgba(var(--tint),.18); border-radius:15px; overflow:hidden; background:rgba(var(--night),.45); }
.chat-compose textarea { display:block; width:100%; min-height:66px; max-height:170px; resize:vertical; padding:13px 15px 7px; outline:none; border:0; color:var(--txt); background:transparent; line-height:1.55; }
.chat-compose textarea::placeholder { color:rgba(var(--tint),.63); }
.compose-foot { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:8px 9px 9px 12px; }
.compose-tools { display:flex; align-items:center; gap:8px; min-width:0; color:var(--muted); }
.compose-tools label { position:relative; cursor:pointer; }
.compose-tools label input { position:absolute; width:1px; height:1px; opacity:0; pointer-events:none; }
.compose-tools > span { font-size:10px; white-space:nowrap; }
.compose-tools small { font-size:10px; }
.send-button { min-height:38px; padding:7px 13px; font-size:12px; }
.send-button svg { width:16px; height:16px; }
.image-preview { display:flex; align-items:center; gap:9px; padding:9px 12px; border-bottom:1px solid rgba(var(--tint),.1); color:var(--muted); font-size:11px; }
.image-preview img { max-width:75px; max-height:54px; object-fit:contain; border-radius:7px; }
.image-preview span { flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.chat-error { padding:0 14px 8px; color:var(--bad); font-size:11px; }
.chat-error button { margin-left:10px; }
.chat-readonly { margin:0 14px 14px; padding:14px; text-align:center; border:1px solid rgba(var(--tint),.12); border-radius:13px; background:rgba(var(--night),.42); font-size:12px; }
.chat-new-messages { position:absolute; right:23px; bottom:107px; }
.chat-new-messages button { padding:7px 11px; background:var(--acid); color:#102012; font-size:11px; box-shadow:0 5px 16px #0005; }
.message-loading { display:grid; gap:11px; padding:10px 20px; }
.message-loading i { width:52%; height:18px; border-radius:7px; background:linear-gradient(90deg,rgba(var(--tint),.06),rgba(var(--tint),.14),rgba(var(--tint),.06)); background-size:180% 100%; animation:message-shimmer 1.25s ease-in-out infinite; }
.message-loading i:nth-child(2) { width:37%; margin-left:auto; animation-delay:.16s; }
.message-loading i:nth-child(3) { width:42%; animation-delay:.31s; }
.social-chat.empty { align-items:center; justify-content:center; }
.social-placeholder { width:min(100%,510px); padding:42px 28px; display:flex; align-items:center; flex-direction:column; text-align:center; }
.placeholder-art { position:relative; width:180px; height:150px; margin-bottom:20px; display:grid; place-items:center; }
.art-center { position:relative; z-index:2; width:70px; height:70px; display:grid; place-items:center; border-radius:24px; color:var(--acid); border:1px solid rgba(193,250,97,.3); background:linear-gradient(145deg,rgba(193,250,97,.18),rgba(var(--paper),.6)); box-shadow:0 8px 40px rgba(193,250,97,.08); transform:rotate(-7deg); }
.art-center svg { width:31px; height:31px; }
.art-orbit { position:absolute; width:135px; height:78px; border:1px solid rgba(var(--tint),.16); border-radius:50%; transform:rotate(-28deg); }
.orbit-b { width:155px; height:95px; border-color:rgba(193,250,97,.13); transform:rotate(35deg); }
.placeholder-art i { position:absolute; left:calc(50% + (var(--i) - 5) * 15px); top:calc(50% + ((var(--i) * 7) % 46px) - 23px); width:4px; height:4px; border-radius:50%; background:var(--acid); opacity:.55; animation:star-twinkle 2.6s ease-in-out infinite alternate; animation-delay:calc(var(--i) * -170ms); }
.social-placeholder h2 { margin:0 0 7px; font-size:clamp(23px,2.5vw,32px); }
.social-placeholder > p:not(.social-kicker) { max-width:390px; font-size:13px; }
.placeholder-actions { display:flex; justify-content:center; flex-wrap:wrap; gap:9px; margin-top:20px; }
.placeholder-note { display:flex; align-items:center; gap:7px; margin-top:28px; color:var(--muted); font-size:11px; }
.member-picker { display:grid; max-height:250px; overflow:auto; margin:14px 0; }
.member-picker > p { display:flex; justify-content:space-between; color:var(--muted); font-size:12px; padding:5px 0; }
.member-picker > p small { color:var(--acid); }
.member-choice { display:flex; align-items:center; justify-content:flex-start; gap:10px; padding:8px 9px; min-height:47px; border:0; border-bottom:1px solid var(--line); border-radius:0; background:transparent; }
.member-choice[aria-pressed="true"] { background:rgba(193,250,97,.08); }
.member-choice :deep(.avatar) { width:28px; height:28px; }
.member-choice span { flex:1; text-align:left; }
.member-choice > svg { color:var(--acid); width:16px; height:16px; }
.social-form-label { display:grid; gap:6px; margin:18px 0 9px; color:var(--muted); font-size:12px; }
.social-form-label input { padding:11px 12px; border:1px solid var(--line); border-radius:10px; background:rgba(var(--night),.65); }
.dialog-submit { width:100%; margin-top:6px; }
.dialog-option { width:100%; justify-content:flex-start; margin-top:8px; }
.expanded-social-image { display:block; max-width:min(78vw,900px); max-height:75vh; margin:auto; object-fit:contain; border-radius:12px; }
.back-chat { display:none; }
@keyframes social-arrive { from { opacity:0; transform:translateY(8px) } to { opacity:1; transform:translateY(0) } }
@keyframes message-in { from { opacity:0; transform:translateY(5px) } to { opacity:1; transform:translateY(0) } }
@keyframes message-shimmer { to { background-position:-180% 0 } }
@keyframes star-twinkle { from { opacity:.24; transform:scale(.7) } to { opacity:.8; transform:scale(1.25) } }
@media (max-width:900px) {
  .social-workspace { grid-template-columns:minmax(250px,.78fr) minmax(350px,1.3fr); gap:11px; }
  .social-top { align-items:flex-start; flex-direction:column; }
  .social-top-actions { width:100%; justify-content:flex-end; }
  .invite-room { padding-inline:9px; }
  .chat-context { font-size:10px; }
}
@media (max-width:680px) {
  .social-top { padding:3px 0 18px; gap:13px; }
  .social-top-actions { justify-content:space-between; }
  .social-count { margin:0; font-size:12px; }
  .social-workspace { display:block; min-height:calc(100dvh - 180px); }
  .social-rail,.social-chat { min-height:calc(100dvh - 180px); border-radius:16px; }
  .social-chat { display:none; }
  .social-workspace.conversation-open .social-rail { display:none; }
  .social-workspace.conversation-open .social-chat { display:flex; min-height:calc(100dvh - 180px); }
  .back-chat { display:inline-flex; width:34px; height:34px; padding:0; }
  .chat-topline { gap:8px; min-height:64px; padding:10px; }
  .chat-person-avatar { width:37px; height:37px; border-radius:12px; }
  .chat-person-name h2 { font-size:16px; }
  .chat-person-name small { font-size:10px; }
  .invite-room { min-height:34px; padding:6px 8px; font-size:10px; gap:5px; }
  .chat-actions { display:none; }
  .chat-context { padding:8px 12px; }
  .social-messages { padding:12px 10px; }
  .message-body { max-width:84%; }
  .message-bubble { padding:9px 11px; }
  .chat-compose { margin:0 8px 8px; }
  .compose-tools > span { display:none; }
  .social-placeholder { padding:28px 20px; }
}
@media (max-width:420px) {
  .social-tabs { padding:8px 6px; }
  .social-tabs button { min-height:53px; font-size:10px; }
  .social-top h1 { font-size:34px; }
  .social-subtitle { font-size:12px; }
  .chat-topline { gap:5px; }
  .chat-person-name { flex-basis:65px; }
  .invite-room { padding-inline:6px; }
  .invite-room svg { display:none; }
  .room-invite-card { flex-wrap:wrap; }
  .invite-card-copy { min-width:130px; }
}
@media (prefers-reduced-motion:reduce) {
  .social-page,.chat-message,.message-loading i,.placeholder-art i { animation:none !important; }
  .social-messages { scroll-behavior:auto; }
}
</style>
