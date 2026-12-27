import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { createSocket } from "node:dgram";
import { createServer } from "node:net";
import { once } from "node:events";
import { resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { DatabaseSync, backup } from "node:sqlite";

process.chdir(import.meta.dirname);
const file = "server.json";
const action = process.argv[2] || "start";
const read = () => JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
const defaults = {
  site: "http://43.143.74.162:8989",
  listen: "127.0.0.1",
  port: 8989,
  wgHost: "",
  wgPort: 51820,
  data: "data",
  lifetimeHours: 12,
  idleMinutes: 30,
};
function validate(c) {
  const url = new URL(c.site);
  if (!["http:", "https:"].includes(url.protocol) || url.href !== url.origin + "/" ||
      url.username || url.password || url.hostname === "0.0.0.0")
    throw Error("站点应为玩家访问的完整地址，不含路径和账号。");
  if (!["127.0.0.1", "0.0.0.0"].includes(c.listen)) throw Error("listen 只能为 127.0.0.1 或 0.0.0.0");
  for (const p of [c.port, c.wgPort])
    if (!Number.isInteger(p) || p < 1 || p > 65535) throw Error("端口应为 1–65535 的整数。");
  if (typeof c.wgHost !== "string" || (c.wgHost && !/^[a-z0-9.-]+$/i.test(c.wgHost)))
    throw Error("wgHost 请单独填写 IPv4 或域名。");
  if (typeof c.data !== "string" || !c.data.trim()) throw Error("请设置数据目录。");
  for (const n of [c.lifetimeHours,c.idleMinutes])
    if (!Number.isSafeInteger(n) || n < 1 || n > 525600) throw Error("时长应为正整数，最大 525600。");
  return url;
}
async function configure() {
  const current = existsSync(file) ? read() : defaults;
  const rl = createInterface({input:process.stdin,output:process.stdout});
  try {
    console.log("AlexB 对战平台 · Windows 服务端设置");
    console.log("填写玩家能访问的地址，例如 http://192.168.1.10:8989。直接回车保留当前值。");
    console.log("HTTP 会明文传输登录凭据，公网建议使用 HTTPS 反向代理。");
    const site = (await rl.question("大厅地址 [" + current.site + "]：")).trim() || current.site;
    const url = new URL(site);
    const proxy = url.protocol === "https:";
    const local = ["localhost","127.0.0.1","[::1]"].includes(url.hostname);
    const c = {...current,site,listen:local||proxy?"127.0.0.1":"0.0.0.0",
      port:proxy?8787:Number(url.port||80)};
    c.wgPort=Number((await rl.question("中转 UDP 端口 ["+current.wgPort+"]：")).trim()||current.wgPort);
    validate(c);
    c.site=url.origin;
    writeFileSync(file,JSON.stringify(c,null,2)+"\n");
    console.log("已保存 server.json。内部 HTTP 监听 %s:%d，游戏中转 UDP %d。",c.listen,c.port,c.wgPort);
    if(proxy)console.log("请将 HTTPS 和 /room-wire 的 WebSocket 反代至 http://127.0.0.1:8787。");
  } finally {rl.close();}
}
async function probe(c) {
  const tcp=createServer();
  const udp=createSocket("udp4");
  try {
    tcp.listen(c.port,c.listen);
    await once(tcp,"listening");
    udp.bind(c.wgPort,"0.0.0.0");
    await once(udp,"listening");
  } catch(e) {
    throw Error("无法绑定 "+e.address+":"+e.port+"，请检查是否重复启动或端口被占用。"+e.code);
  } finally {
    if(tcp.listening)tcp.close();
    try{udp.close();}catch{}
  }
}
async function health(c,tries) {
  for(let i=0;i<tries;i++){
    try {
      const r=await fetch("http://127.0.0.1:"+c.port+"/api/config",{
        method:"POST",headers:{"Content-Type":"application/json"},body:"{}",signal:AbortSignal.timeout(1500)
      });
      const state=await r.json();
      if(r.ok&&state.relay&&state.publicOrigin===new URL(c.site).origin){
        console.log("大厅和中转已就绪 · "+state.version+" · "+state.publicOrigin);
        return;
      }
    } catch {}
    await wait(350);
  }
  throw Error("未确认大厅和中转同时就绪。请检查启动窗口、端口及防火墙。");
}
async function main(){
  if(action==="setup")return configure();
  if(!existsSync(file)){
    if(action!=="start")throw Error("请先运行 01-配置站点.cmd。");
    if(process.stdin.isTTY)await configure();
    else{
      writeFileSync(file,JSON.stringify(defaults,null,2)+"\n");
      console.log("已保存默认站点配置，可编辑 server.json 后重启。");
    }
  }
  const c=read(),url=validate(c);
  const data=resolve(c.data),dbFile=resolve(data,"lobby.db");
  if(action==="status")return health(c,2);
  if(action==="backup"){
    if(!existsSync(dbFile))throw Error("没有找到现有数据库，未创建空备份。");
    const db=new DatabaseSync(dbFile,{readOnly:true});
    const dest=resolve(data,"manual-"+new Date().toISOString().replace(/[:.]/g,"-")+".db");
    try {await backup(db,dest);} finally{db.close();}
    console.log("一致性备份已保存至 "+dest);
    return;
  }
  if(action!=="start")throw Error("未知操作。");
  for(const f of ["alexb-hub.exe","server.mjs","relay.mjs","chat.mjs","social.mjs","schema.sql","dist/index.html","dist/promo.html","node_modules/ws/package.json","downloads/AlexB.exe","downloads/AlexB.apk"])
    if(!existsSync(f))throw Error("缺少 "+f+"，请完整解压部署包。");
  await probe(c);
  mkdirSync(data,{recursive:true});
  Object.assign(process.env,{HOST:c.listen,PORT:String(c.port),ORIGIN:url.origin,DATA:data,
    ALEXB_HUB:resolve("alexb-hub.exe"),WG_HOST:c.wgHost,WG_PORT:String(c.wgPort),
    ALEXB_ROOM_LIFETIME_MS:String(c.lifetimeHours*3600000),
    ALEXB_ROOM_IDLE_MS:String(c.idleMinutes*60000)});
  delete process.env.ADMIN_PASSWORD;
  console.log("数据目录："+data+"\n管理后台："+url.origin+"/admin\n客户端下载："+url.origin+"/download");
  if(!existsSync(dbFile))console.log("新建站点。管理员初始密码请查看 "+resolve(data,"首次登录.txt"));
  await import("./server.mjs");
  console.log("请保持窗口运行。按 Ctrl+C 停止大厅和中转。");
  await health(c,30);
}
main().catch(e=>{console.error("AlexB："+e.message);process.exit(1);});
