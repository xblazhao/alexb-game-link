import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function scenario(env, check) {
  const data = mkdtempSync(join(tmpdir(), "alexb-room-idle-"));
  const port = 19000 + Math.floor(Math.random() * 500);
  const proc = spawn(process.execPath, ["server.mjs"], {
    env: {
      ...process.env,
      PORT: String(port),
      HOST: "127.0.0.1",
      DATA: data,
      ADMIN_PASSWORD: "test12345",
      ...env,
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  const url = `http://127.0.0.1:${port}`;
  try {
    await once(proc.stdout, "data");
    let cookie = "";
    const api = async (op, body = {}) => {
      const response = await fetch(url + "/api/" + op, {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (response.headers.has("set-cookie"))
        cookie = response.headers.get("set-cookie").split(";")[0];
      const value = await response.json();
      if (!response.ok) throw Error(value.error);
      return value;
    };
    await api("login", { name: "admin", password: "test12345" });
    await api("create", {
      title: "自动关闭测试",
      game: "测试",
      mode: "地址",
      info: "127.0.0.1",
      port: 1234,
      protocol: "TCP",
      cap: 2,
    });
    const created = (await api("state")).room;
    assert.ok(created?.id, "room should be created");
    await check(api, created);
  } finally {
    proc.kill();
  }
}

await scenario(
  {
    ALEXB_ROOM_HOST_IDLE_MS: "180",
    ALEXB_ROOM_NO_DATA_MS: "2000",
    ALEXB_ROOM_PRESENCE_LEASE_MS: "40",
    ALEXB_ROOM_CLEANUP_MS: "20",
  },
  async (api) => {
    await wait(300);
    assert.equal((await api("state")).room, null);
  },
);

await scenario(
  {
    ALEXB_ROOM_HOST_IDLE_MS: "2000",
    ALEXB_ROOM_NO_DATA_MS: "220",
    ALEXB_ROOM_PRESENCE_LEASE_MS: "40",
    ALEXB_ROOM_CLEANUP_MS: "20",
  },
  async (api) => {
    await wait(400);
    assert.equal((await api("state")).room, null);
  },
);

await scenario(
  {
    ALEXB_ROOM_HOST_IDLE_MS: "2000",
    ALEXB_ROOM_NO_DATA_MS: "800",
    ALEXB_ROOM_PRESENCE_LEASE_MS: "40",
    ALEXB_ROOM_CLEANUP_MS: "20",
  },
  async (api) => {
    for (let i = 0; i < 4; i++) {
      await wait(55);
      assert.ok((await api("state")).room, "lobby client heartbeat keeps host present");
    }
    await wait(900);
    assert.equal((await api("state")).room, null);
  },
);

console.log("Room idle cleanup passed");
