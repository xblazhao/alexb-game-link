import { ref } from "vue";
import { worlds } from "./model";
export function preferredScene() {
  const id = Number(localStorage.getItem("alexb-world"));
  return worlds[id] ? id : 0;
}
// A page contains one active World. A room can override the ambient palette
// without changing the player's stored lobby preference.
export const ambience = ref(preferredScene());
