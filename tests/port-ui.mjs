import { chromium } from "playwright";
import fs from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome" });
const origin = process.env.TEST_ORIGIN || "https://selfhost.example.invalid:8989";
const shots = process.env.ALEXB_UI_EVIDENCE;
if (shots) fs.mkdirSync(shots, { recursive: true });
try {
  for (const [platform, version] of [
    ["Windows", "1.2"],
    ["Android", "1.2"],
    ["Windows", "2.2"],
    ["Android", "2.3"],
    ["Windows", "2.4"],
    ["Android", "2.5"],
    ["Windows", "2.6"],
    ["Windows", "2.7"],
    ["Android", "2.7"],
    ["Windows", "2.8.0"],
    ["Android", "2.8.0"],
    ["Windows", "2.9.0"],
    ["Android", "2.9.0"],
    ["Windows", "2.10.0"],
    ["Android", "2.10.0"],
    ["Windows", "2.11.0"],
    ["Android", "2.11.0"],
    ["Windows", "2.12.3"],
    ["Android", "3.0"],
  ]) {
    const mesh = !["2.2", "2.3", "2.4", "2.5", "2.6"].includes(version);
    const legacyPort = version === "2.6";
    const page = await browser.newPage({
      userAgent: "AlexB/" + version + " " + platform + (version === "1.2" ? " AlexBCap/11" : ""),
      viewport:
        platform === "Windows"
          ? { width: 1366, height: 920 }
          : { width: 390, height: 844 },
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(5500);
    const r = {
      id: "fixture",
      title: "同端口开房测试",
      game: "Mindustry · 像素工厂",
      lan: {mode:"query",group:"239.27.55.66",port:31999},
      port: 6567,
      started: 1,
      mode: "组网",
      info: "127.0.0.1",
      protocol: "TCP+UDP",
      host: 1,
      version: "160",
      members: [
        { id: 1, nick: "小林" },
        { id: 2, nick: "米卡" },
        { id: 3, nick: "青云" },
      ],
      total: 3,
      cap: 4,
      expires: Date.now() + 60000,
      roomIdleMs: 7 * 60000,
      roomLifetimeMs: 90 * 60000,
      code: "999999",
      network: {
        ready: true,
        host: true,
        address: "10.77.1.2",
        connected: [1, 3],
        targets: [
          { id: 1, slot: 2, address: "10.77.1.2", listening:"TCP+UDP" },
          { id: 3, slot: 4, address: "10.77.1.4", listening:"" },
        ],
      },
    };
    if(version==="2.10.0"||version==="2.8.0"){
      r.lan={mode:"terraria",group:"",port:8888};
      r.game="泰拉瑞亚";
      r.protocol="TCP";
    }
    if(version==="2.11.0"||version==="2.7"){
      r.lan={mode:"rusted",group:"",port:5005};
      r.game="铁锈战争";
    }
    if(version==="2.12.3"||version==="3.0"){
      r.lan={mode:"bedrock",group:"",port:19132};
      r.game="我的世界 · 基岩版";
    }
    await page.addInitScript(() => {
      window.testEndpoint = { running: false, startCount: 0, calls: [] };
      const answer = (s) => {
        const { id, cmd } = JSON.parse(s);
        const fixture = window.testEndpoint;
        fixture.calls.push(cmd);
        if (cmd === "start") {
          fixture.setup=JSON.parse(s);
          fixture.running = true;
          fixture.startCount++;
        }
        if (cmd === "stop") fixture.running = false;
        return {
          id,
          result: {
            prepare: "a".repeat(64),
            status: fixture.running ? "a".repeat(64) : "",
            localPort: fixture.startCount === 1 ? "26568" : "27111",
            ports: JSON.stringify({
              2: "127.0.0.1:" + (fixture.startCount === 1 ? 26568 : 27111),
              4: "127.0.0.4:26569",
            }),
            start: "ready",
            health: "ready",
            discovery: "已监听",
          }[cmd],
        };
      };
      window.prompt = (_, s) => {
        const msg = answer(s);
        queueMicrotask(() => window.alexbWireReply(msg));
        return "ok";
      };
      let fn;
      window.chrome = window.chrome || {};
      window.chrome.webview = {
        addEventListener: (_, cb) => (fn = cb),
        postMessage: (s) => {
          const data = answer(s);
          queueMicrotask(() => fn({ data }));
        },
      };
    });
    let advertisedMesh;
    // This is a fully intercepted origin. Neither the site nor the tunnel is contacted.
    await page.route("**/*", (route) => {
      const path = new URL(route.request().url()).pathname;
      if (!path.startsWith("/api/"))
        return route.fulfill({
          path:
            (process.env.ALEXB_UI_DIST || "dist") +
            (path === "/" ? "/index.html" : path),
        });
      const act = path.slice(5);
      if (act === "network")
        advertisedMesh = route.request().postDataJSON().mesh;
      if (act === "networkCheck") r.network.connected = [1, 2, 3];
      if (act === "joinMatch") r.members[1].joined = 1;
      return route.fulfill({
        json:
          {
            config: { logged: true, relay: true, publicOrigin: origin },
            state: { me: { id: 2, nick: "米卡" }, room: r, rooms: [] },
            network: {
              site: origin, wgHost: new URL(origin).hostname, wgPort: 51820,
              mesh,
              slot: 3,
              room: 1,
              port: 6567,
              protocol: r.protocol,
            },
            networkCheck: { active: true, online: true },
            joinMatch: r,
          }[act] || {},
      });
    });
    await page.goto(origin);
    for (const name of ["回到房间", "加入对局"])
      await page.getByRole("button", { name, exact: true }).click();
    await page.getByText(/全员离线 7 分钟 自动解散/).waitFor();
    assert.equal(await page.locator(".server-mark").count(), 0);
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    assert.equal(advertisedMesh, mesh);
    const calls = await page.evaluate(() => window.testEndpoint.calls);
    assert.equal(calls.includes("ports"), mesh && platform === "Windows");
    assert.equal(calls.includes("localPort"), legacyPort);
    for (const box of [dialog, page.locator(".connect")]) {
      const current = await box.innerText();
      assert.equal(
        current.includes(
          platform === "Windows" ? "127.0.0.4:26569" : "10.77.1.4:6567",
        ),
        mesh,
      );
      assert(
        current.includes(
          platform === "Windows" && (mesh || legacyPort) ? "26568" : "6567",
        ),
      );
      assert(
        (await box.innerText()).includes(
          platform === "Windows" ? "127.0.0.1" : "10.77.1.2",
        ),
      );
    }
    if (shots)
      await page.screenshot({
        path: join(shots, platform + "-" + version + ".png"),
      });
    await page.getByRole("button", { name: "知道了" }).click();
    if(["rusted","bedrock"].includes(r.lan.mode)){
      const setup=await page.evaluate(()=>window.testEndpoint.setup);
      assert.equal(setup.lanMode,version==="2.7"?undefined:r.lan.mode);
      assert.equal(setup.mindustry,false);
      if(version!=="2.7"){
        assert.equal(setup.lanPort,r.lan.port);
        assert.equal(setup.port,r.port);
        assert(!(await page.locator(".connect").innerText()).includes(String(r.lan.port)));
      }
    }
    if(version==="2.10.0"||version==="2.8.0"){
      const setup=await page.evaluate(()=>window.testEndpoint.setup);
      assert.equal(setup.lanMode,version==="2.10.0"?"terraria":undefined);
      assert.equal(setup.mindustry,false);
      if(version==="2.10.0"){
        assert.equal(setup.lanPort,8888);
        assert.equal(setup.lanGroup,"");
        assert.equal(setup.protocol,"TCP");
        assert(!(await page.locator(".connect").innerText()).includes("8888"));
      }
    }
    if (version === "2.9.0") {
      const setup=await page.evaluate(()=>window.testEndpoint.setup);
      assert.equal(setup.lanPort,31999);
      assert.equal(setup.lanMode,"query");
      assert.equal(setup.mindustry,false);
      const roster=page.locator(".roster-address button:not([aria-label='复制我的虚拟地址'])");
      assert.deepEqual(await roster.allTextContents(), await page.locator(".connect .peer-row .info").allTextContents());
      assert.equal(await roster.count(),2);
      assert.equal(await page.locator(".roster-address .pending-server").count(),1);
      assert.equal(await page.locator(".address-parts button").count(),4);
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      if(shots)await page.screenshot({path:join(shots,platform+"-roster.png"),fullPage:true});
      r.network.connected=[1,2];
      await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
      await page.locator(".roster-address").getByText("尚未连接房间").waitFor();
      assert.equal(await roster.count(),1);
      r.network.connected=[1,2,3];
    }
    if(version==="1.2"){
      const content=await page.locator(".wire-panel").innerText();
      assert(content.includes("已连接到游戏房间"));
      assert(!/WireGuard|已握手|UDP|TCP/.test(content),content);
      assert(content.includes("任何玩家都可以在游戏中当房主"));
      const me={id:2,slot:3,address:"10.77.1.3",listening:""};
      r.network.targets=[me];
      r.network.connected=[2];
      r.members=[{id:2,nick:"米卡"}];r.host=2;r.total=1;
      await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
      await page.getByRole("button",{name:"复制我的虚拟地址"}).waitFor();
      assert.equal((await page.getByRole("button",{name:"复制我的虚拟地址"}).innerText()).trim(),"10.77.1.3:6567");
      assert.equal(await page.locator(".roster-address").getByText(/本机 6567/).count(),0);
      if(shots)await page.screenshot({path:join(shots,platform+"-V1.2.png"),fullPage:true});
      await page.close();
      continue;
    }
    if (platform === "Windows" && (mesh || legacyPort)) {
      await page.evaluate(() => {
        window.testEndpoint.running = false;
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await page.getByRole("button", { name: "重新连接" }).click();
      await page
        .getByRole("button", { name: "已加入对局", exact: true })
        .waitFor();
      assert.match(
        await page.locator(".connect").innerText(),
        legacyPort ? /27111/ : /127\.0\.0\.1:27111/,
      );
    }
    console.log(platform, version, "room + success destination OK");
    await page.close();
  }
} finally {
  await browser.close();
}
