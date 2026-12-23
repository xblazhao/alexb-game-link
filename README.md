# AlexB Link

> **自托管游戏联机大厅｜Windows + Android｜2–8 人好友组队**
>
> **重要说明：AlexB Link 是一个需要玩家自行部署服务器的软件项目，不是开箱即用的公共联机服务。**
> 你需要准备自己的服务器、域名或公网地址、网络端口，并按本文完成大厅和中转服务部署。项目不会替你提供长期可用的公共服务器，也不会替你承担服务器流量与维护成本。

客户端和服务端支持 HTTP/HTTPS。自用部署可直接使用 HTTP，不需要申请证书。HTTP/WS 会明文传输登录凭据，推荐只通过可信网络访问。服务端负责账号、房间状态和大厅会话监测。实际进房操作以及 Windows/Android VPN 授权和连接均由玩家设备上的 AlexB 客户端执行，服务端不能远程控制玩家的 VPN。

[在线宣传页](https://xblazhao.github.io/alexb-game-link/) · [本地宣传页](public/promo.html) · [组网说明](network/README.md) · [纯文本使用手册](docs/AlexB-Link.txt)

本地 2.7.6 发布文件位于 [release](release/)，包含 Windows、Android、Linux x64 服务端及中文文档包。本地发布不会自动上传 GitHub。

![AlexB Link 联机大厅实际界面](docs/images/lobby.png)

## 项目介绍

AlexB Link 面向希望自己掌控联机基础设施的玩家小组。它把好友邀请、房间管理、游戏端口配置和异地组网放进同一个大厅，配套提供 Windows 与 Android 客户端。

平台只负责约局和转发经过授权的游戏端口。游戏本体、游戏账号、存档、版本、模组以及跨平台兼容性仍由玩家自己负责。项目采用邀请制，管理员可以生成一次性邀请码，并决定账号是普通玩家还是管理员。

## 软件界面

下面的图片来自 AlexB Link 软件实际界面，不是概念稿或宣传插画。

### 联机大厅

![AlexB Link 联机大厅实际界面，包含好友频道、房间搜索和加入入口](docs/images/lobby.png)

### 房间页面

![AlexB Link 房间实际界面，包含房间码、成员列表和游戏连接信息](docs/images/room.png)

### 登录与站点切换

2.7.6 将 HTTP 和 HTTPS 的登录 Cookie 分开命名，并按大厅端口区分。由旧版升级后每台设备需重新登录一次。切换协议后无需清理浏览器数据，旧版客户端重新加载站点即可。账号、密码和房间数据保留。HTTP 站点会明文传输凭据，请只在可信网络中使用。

## 管理后台

![AlexB Link 管理后台实际界面，包含玩家管理、频道房间和服务状态](docs/images/admin.png)

### 核心能力

- **自建大厅**　部署者可以把大厅和数据库放在自己的 Linux 服务器上，账号和房间数据由自己管理。
- **跨网络组队**　Windows 与 Android 客户端使用 WireGuard 组网，适合不在同一局域网的好友。
- **自定义端口和协议**　玩家可填写游戏端口，选择 TCP、UDP 或 TCP+UDP，也可以使用管理员维护的游戏预设。
- **同房多人开服**　同一房间中的成员可以各自开游戏服务器。客户端会为加入方分配虚拟端口，减少相同端口冲突。
- **好友频道与纯邀请房**　房主可以把房间展示在好友频道，也可以关闭展示，只分享六位房间码。
- **双端体验一致**　网页大厅负责账号和房间，Windows 与 Android 负责原生组网和游戏端口转发。
- **自动清理**　房主大厅心跳停止 10 分钟后房间自动关闭。所有成员连续 30 分钟没有大厅心跳或有效游戏数据时，房间也会关闭。

## 适合谁使用

AlexB Link 适合以下场景：

- 几位朋友希望长期使用自己的联机入口，不依赖第三方公共大厅。
- 服主或社群管理员希望管理邀请码、账号角色、游戏预设和房间列表。
- 玩家需要在 Windows 电脑和 Android 手机之间约局，并希望统一使用一个客户端。
- 游戏支持手动填写 IP 和端口，或者拥有可以通过单端口转发的局域网发现机制。

如果你只想点击链接就加入公共房间，不想维护服务器、证书和端口，AlexB Link 不适合这个使用方式。

## 工作方式

```mermaid
flowchart LR
  A[房主的游戏] <--> B[房主 AlexB 客户端]
  B <-- 加密组网 --> C[你自己部署的大厅与中转服务器]
  C <-- 加密组网 --> D[好友 AlexB 客户端]
  D <--> E[好友的游戏]
  B <-- HTTPS --> F[自托管大厅与账号服务]
  D <-- HTTPS --> F
  F --- G[(SQLite 数据库)]
```

服务器只转发房间成员明确授权的游戏端口和协议。专网数据经过服务器中转，因此部署者应当把服务器视为可信环境，并保护服务器账号、数据库和签名材料。

## 已有游戏预设

| 游戏 | 默认端口 | 协议 |
| --- | ---: | --- |
| 我的世界 · 基岩版 | 19132 | TCP + UDP |
| 我的世界 · Java 版 | 25565 | TCP |
| 铁锈战争 | 5123 | TCP + UDP |
| 泰拉瑞亚 | 7777 | TCP |
| Mindustry · 像素工厂 | 6567 | TCP + UDP |

预设只是方便填写。实际游戏使用的端口、协议、版本和模组优先由玩家确认。每个房间当前配置一个游戏端口。

## 玩家使用流程

1. 向部署者获取大厅地址和一次性邀请码。
2. 所有玩家使用同一个大厅地址注册并登录。
3. 从大厅下载对应的 Windows 或 Android 客户端。
4. 房主在游戏中启动主机，再在 AlexB 创建房间，选择游戏端口和协议。
5. 房主确认开局，好友从好友频道或房间码进入并点击“加入对局”。
6. 客户端连接专网后，回到游戏刷新房间，或者按照 AlexB 房间页显示的地址和端口加入。
7. 游戏结束后退出房间。长时间关闭客户端或无人联机时，房间会自动清理。

### 连接地址说明

- Windows 加入方通常使用本机回环地址和客户端显示的映射端口。
- Android 加入方通常使用房间分配的虚拟地址和游戏端口。
- 浏览器可以管理大厅和房间，不能单独建立原生专网。
- 能否自动搜到游戏取决于游戏自己的广播、组播和版本规则。按地址加入通常更稳定。

## 自己部署服务器

### 必备条件

- 一台你有管理权限的 Linux x64 服务器。
- Node.js 26 和 npm。
- Go 1.27.5，用于编译中转程序。
- 两端均支持 HTTP 和 HTTPS。HTTP 会明文传输登录密码和会话，仅限可信网络，公网建议使用 HTTPS。
- 直接使用 HTTP 时，例如设置 HOST=0.0.0.0、PORT=8787、ORIGIN=http://192.168.1.10:8787。将示例 IP 换成玩家能访问的地址，客户端填写相同地址。
- 使用 HTTPS 时准备系统信任的证书和反向代理，能够转发普通 HTTP、HTTPS 以及 `/room-wire` WebSocket。
- 一个可被客户端访问的 UDP 中转端口，默认示例为 `51820`。
- 足够的磁盘空间、备份策略和服务器防火墙规则。

**不要直接复制项目中的默认公网地址作为你的部署地址。** 以下示例统一使用脱敏占位符，请替换成你自己的服务器域名或 IP：

```text
大厅地址：http://YOUR_SERVER_HOST:HTTP_PORT 或 https://YOUR_SERVER_HOST:HTTPS_PORT
中转地址：YOUR_SERVER_HOST:WG_PORT
```

### 本地先启动大厅

本地启动适合开发和功能验收。它只运行大厅，不自动提供公网专网中转。

```sh
npm ci
npm run build
npm start
```

默认入口：

- 大厅：`http://127.0.0.1:8787`
- 管理后台：`http://127.0.0.1:8787/admin`
- 客户端下载页：`http://127.0.0.1:8787/download`

第一次启动会创建 `data/lobby.db` 和 `data/首次登录.txt`。使用初始化管理员登录，修改密码后妥善删除初始凭据文件，并通过后台生成邀请码。

### 生产环境配置

服务端通过环境变量读取配置，生产环境建议使用 systemd、Nginx 或 Caddy 管理。下面是脱敏后的示例：

```ini
HOST=127.0.0.1
PORT=8787
DATA=/var/lib/alexb-lobby
ORIGIN=http://YOUR_SERVER_HOST:HTTP_PORT
# 使用 HTTPS 时改为 ORIGIN=https://YOUR_SERVER_HOST:HTTPS_PORT
ALEXB_HUB=/opt/alexb-lobby/alexb-hub
WG_HOST=YOUR_SERVER_HOST
WG_PORT=51820
```

`WG_HOST` 是客户端使用的公网组网地址，未设置时取 `ORIGIN` 的主机名。`WG_PORT` 同时用于中转进程监听及客户端连接。建议 NAT 将该 UDP 端口映射到服务器相同端口。

生产部署至少要完成以下工作：

1. 解压 `release/AlexB-Server-2.7.6-Linux-x64.zip` 到服务器工作目录。
2. 自用 HTTP 部署时，让 Nginx/Caddy 将大厅 TCP 端口反代到 Node。公网应考虑 TLS 保护登录信息。
3. 把 `/room-wire` 配置成支持 WebSocket Upgrade 的反向代理。
4. 在服务器防火墙和 NAT 面板放行你选择的大厅 TCP 端口以及 `WG_PORT` UDP 端口。
5. 安装发布包中的 systemd/Caddy 示例，替换域名、用户、目录及端口并启动服务。
6. 先用测试账号验证注册、建房、组网、TCP/UDP 转发和退出清理，再向朋友发放邀请码。

### 编译中转程序

```sh
cd network
CGO_ENABLED=0 GOOS=linux GOARCH=amd64 \
  go build -trimpath -ldflags="-s -w" -o ../alexb-hub ./hub
go test ./...
cd ..
```

参考 [systemd 服务示例](alexb.service) 和 [Caddy 配置](Caddyfile)。把示例中的域名、端口和证书替换成你自己的值。

### 构建双端客户端

Release 客户端首次启动时填写服主提供的 HTTP 或 HTTPS 地址，服务器配置会下发 WireGuard 主机和 UDP 端口，因此一般部署无需重新构建客户端。只有需要改客户端代码或网络策略时才需构建。构建时请保持大厅与原生端点校验同源，并让用户操作前明确授权游戏端口。

然后执行：

```powershell
npm run build
./client/build.ps1
./client/windows-build.ps1 -SmokeTest
./client/android-test.ps1
```

产物为 `downloads/AlexB.exe` 和 `downloads/AlexB.apk`。两端首次打开都要求玩家输入服主提供的 HTTP 或 HTTPS 站点。异地组网从该站点配置获取 WireGuard 主机和 UDP 端口，因此玩家只需安装 AlexB，不必另外配置第三方 VPN 软件。

客户端要求站点使用设备信任的 TLS 证书。自签证书需由服主通过操作系统可信证书存储分发并安装。Release 中的 Android APK 由项目发布密钥签名，自行构建的 APK 需要自己的签名密钥，不能覆盖安装官方 Release 包。Windows 安装包目前没有 Authenticode 发布者签名。

## 管理后台

管理后台每 10 秒刷新账号、房间和服务状态，并根据最近的大厅请求显示玩家在线状态。这里是监测视图，不负责替玩家加入房间，也不能改变玩家设备上的 VPN 权限或连接状态。

管理员可以：

- 生成和撤销一次性邀请码。
- 把账号设为普通玩家或管理员。
- 撤销设备会话、停用账号和生成限时重置码。
- 新增、编辑、删除游戏预设。
- 查看好友频道房间和玩家分布。

账号、邀请码、房间和备份默认保存在 SQLite 数据库。请定期备份 `DATA` 目录，不要把数据库、初始登录文件、私钥或签名口令提交到公开仓库。

## 限制与兼容性

- 组网只针对 IPv4 单播和指定端口，不能替代游戏官方匹配服务。
- 依赖多个动态端口、特殊广播协议、IPv6 或官方账号匹配的游戏可能无法使用。
- 游戏版本、模组、平台互通性和存档由游戏本身决定。
- Android 通常只能同时启用一个 VPN。
- 网络恢复后，游戏已经判定掉线时，仍可能需要在游戏内重新加入。
- 本项目的自动化测试不能替代两台真实设备、真实游戏和蜂窝网络实测。

## 测试

```sh
npm test
node test.mjs --ui
node tests/admin-ui.mjs
node tests/late-join.mjs
node tests/relay-recovery.mjs
```

网络组件测试位于 `network/`，Windows 和 Android 检查脚本位于 `client/`。测试过程中产生的临时文件不属于发布包，可以在验收后清理。

## 项目导航

| 路径 | 内容 |
| --- | --- |
| [`src/`](src/) · [`App.vue`](App.vue) | Vue 3、TypeScript、Vite，共享大厅和后台 |
| [`server.mjs`](server.mjs) · [`relay.mjs`](relay.mjs) | 账号、邀请、房间、SQLite 和中转授权 |
| [`network/`](network/) | Go 中转程序与 Windows 用户态网络组件 |
| [`client/`](client/) | Windows、Android 原生客户端、构建和验证脚本 |
| [`public/`](public/) · [`art/`](art/) | 网站静态资源和像素场景 |
| [`tests/`](tests/) · [`licenses/`](licenses/) | 自动化测试和第三方许可说明 |
| [`public/promo.html`](public/promo.html) · [`docs/index.html`](docs/index.html) | 软件站点与 GitHub Pages 宣传页 |

## 许可证与责任

请保留 `licenses/` 中的第三方许可声明。部署者需要自行负责服务器安全、账号管理、证书续期、带宽费用、备份和当地法律合规。请不要把真实密码、私钥、数据库或包含敏感地址的截图发到公开渠道。
