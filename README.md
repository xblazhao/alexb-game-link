# AlexB Link

自托管跨设备游戏联机平台，支持 Windows、Android 玩家客户端，以及 Windows、Linux 服务端。当前版本 **V1.0**。

管理员部署站点、发放注册邀请码，朋友安装客户端后加入同一房间。默认连接 `http://43.143.74.162:8989`，支持切换到自己的 HTTP 或 HTTPS 站点。

[下载发行版](https://github.com/xblazhao/alexb-game-link/releases/latest) · [更新记录](release.md) · [玩家手册](docs/AlexB-Link.txt) · [组网与兼容性](network/README.md) · [在线宣传页](https://xblazhao.github.io/alexb-game-link/)

![AlexB Link 联机大厅](docs/images/lobby.png)

## 系统功能

- 2–8 人房间，支持六位房间码、邀请链接、可选密码和大厅展示开关。
- 纯邀请注册，管理员可以生成一次性邀请码，管理角色、账号、会话及游戏预设，并强制关闭房间。
- 游戏端口和 TCP、UDP、TCP+UDP 协议可自行填写。房间中任何成员都可以在游戏内开服，多人使用同一游戏端口时自动分配连接入口。
- 支持局域网搜房转发，内置五款游戏规则，预设外其他游戏需要自行配置发现端口和组播地址。
- Windows 与 Android 内置组网能力，支持断线恢复及 WebSocket 回退。Android 首次连接需要授权系统 VPN。
- 部署端浏览器首页展示宣传页，`/admin` 为管理后台，`/download` 为客户端下载页。客户端内提供玩家大厅。

| 房间模式 | 使用场景 | 生命周期 |
| --- | --- | --- |
| 异地联机 | 好友在电脑或手机上开游戏主机 | 首次确认开局后默认 12 小时，全员离线满 30 分钟提前解散 |
| 服务器模式 | 为长期运行的独立游戏服提供入口 | 长期保留，房主或管理员手动关闭 |

异地联机等待开局时，房主连续离线 10 分钟会解散房间。房间名留空使用昵称，版本留空显示「未定义」，主机地址留空使用 `127.0.0.1`。服务器模式供异地直连时，应填写玩家能访问的游戏服地址。

### 游戏预设与加入方式

| 游戏 | 默认游戏端口 | 局域网发现规则 |
| --- | --- | --- |
| 我的世界 · 基岩版 | TCP+UDP 19132 | UDP 19132 广播 |
| 我的世界 · Java 版 | TCP 25565 | UDP 4445，组播 224.0.2.60 |
| 铁锈战争 | TCP+UDP 5123 | UDP 5005 查询与应答 |
| 泰拉瑞亚 | TCP 7777 | UDP 8888 世界公告 |
| 像素工厂 | TCP+UDP 6567 | UDP 20151，组播 227.2.7.7 |

**非系统预设游戏搜房端口需自行配置。** 建房时选择自动适配、通用查询与应答、主机定期公告或仅按地址加入。管理员可在「游戏预设」保存发现端口、组播组和专用规则。未知游戏的自动模式只尝试游戏端口上的 UDP 广播查询。

1. 安装客户端，输入服主提供的完整站点地址，使用邀请码注册并登录。
2. 创建房间或输入房间码加入，确认游戏端口、协议及可选密码。
3. 房主确认开局，其余玩家点击「加入对局」，按提示连接游戏房间。
4. 任意成员在游戏里开服，其他玩家刷新局域网列表，或复制自己客户端显示的该成员连接地址。

Windows 加入方使用本机显示的 `127.0.0.x:映射端口`。Android 加入方使用对方的房间虚拟 IP 和游戏端口。本人一栏显示虚拟地址，Windows 游戏加入时仍应使用自己屏幕上的队友映射入口。Android 通常只允许一个 VPN 同时运行。

游戏需要开启对应的多人或局域网可见选项，版本、模组和平台互通能力需符合游戏要求。特殊广播、多动态端口、IPv6 或官方匹配游戏需要另外适配。

## 下载与部署

发行包通过 GitHub Releases 分发，本地按四端目录保存。Windows 玩家端要求 Windows 10/11 x64 和 WebView2，Android 要求 Android 8.0 及以上。

| 本地目录 | V1.0 文件 |
| --- | --- |
| `release/windows-client/` | `AlexB-Windows-V1.0.exe` |
| `release/android-client/` | `AlexB-Android-V1.0.apk` |
| `release/windows-server/` | `AlexB-Server-V1.0-Windows-x64.zip` |
| `release/linux-server/` | `AlexB-Server-V1.0-Linux-x64.zip` |
| `release/docs/` | `AlexB-Link-docs-V1.0.zip` |

`release/SHA256SUMS.txt` 用于核对下载文件。服务端包内自带两端客户端，部署后可通过 `/download` 分发。

### Windows 服务端

完整解压服务端包，运行「01-配置站点.cmd」填写实际公网地址，再运行「02-启动服务.cmd」。包内含 Node.js 26.15.1、网页、SQLite 支持和中转程序。MCSManager 启动命令如下，工作目录设为解压后的 `AlexB-Server`。

```text
.\runtime\node.exe .\launcher.mjs start
```

设置保存在 `server.json`，其中 `site` 必须与玩家输入的完整站点地址一致。公网映射到本机时可使用 `127.0.0.1` 监听，直接对外服务需按配置调整。[Windows 部署、备份与迁移说明](apps/windows-server/README.md)

### Linux 服务端

安装 Node.js 26，完整解压服务端包，在 `AlexB-Server` 中执行以下命令。

```sh
chmod +x start.sh alexb-hub
ORIGIN=http://你的服务器:8989 WG_HOST=你的服务器 ./start.sh
```

包内提供 systemd 和 Caddy 示例，可按实际运行用户、地址和目录调整，原始示例存放于 `apps/linux-server/`。[Linux 部署与打包说明](apps/linux-server/README.md)

### 通用配置与升级

| 用途 | 默认入口 |
| --- | --- |
| 宣传页、后台、下载与 WebSocket | TCP 8989 |
| 游戏组网中转 | UDP 51820 |

防火墙、云安全组与 NAT 应映射实际监听端口。游戏和发现端口由专网转发。`ORIGIN` 或 Windows 的 `server.json.site` 填完整公网地址，`WG_HOST` 或 `wgHost` 填纯 IP 或域名。HTTPS 需受信任证书及支持 WebSocket Upgrade 的反向代理。HTTP 会明文传输登录及会话信息。

首次管理员账号为 `admin`，随机密码保存在数据目录的 `首次登录.txt`。登录后修改密码，再生成注册邀请码。已有数据库沿用原账号。

| 服务端环境变量 | 默认值 | 含义 |
| --- | --- | --- |
| `DATA` | `data` | SQLite 与运行数据目录 |
| `ALEXB_ROOM_LIFETIME_MS` | `43200000` | 异地联机开局后最长 12 小时 |
| `ALEXB_ROOM_IDLE_MS` | `1800000` | 开局后全员连续离线 30 分钟解散 |
| `ALEXB_ROOM_HOST_IDLE_MS` | `600000` | 等待开局时房主离线 10 分钟解散 |

Windows 启动器也可通过 `lifetimeHours`、`idleMinutes` 设置前两项。更改后重启服务。升级前停止旧服务，备份整个数据目录及配置，保留数据路径后替换程序。V1.0 沿用第 9 版数据库，支持旧版迁移。

## 仓库结构

采用单仓库管理四端，共享网页、API 与组网组件。

```text
apps/
  windows-client/       Windows 玩家端与构建脚本
  android-client/       Android 玩家端、资源与测试入口
  windows-server/       Windows 启动器与部署打包脚本
  linux-server/         Linux 启动脚本、服务示例与打包脚本
src/                    四端共享网页与管理界面
network/                Go 中转与 Windows 网络组件
server.mjs              共享账号、房间与 SQLite 服务
relay.mjs               共享中转管理与授权
scripts/                双端构建与发行整理入口
tests/                  跨端与服务端回归测试
public/                 网页资源与部署宣传页
docs/                   玩家手册、功能图和 GitHub Pages
licenses/               第三方许可
release/                四端独立发行目录与文档包
```

`downloads/` 是开发时供服务端下载的工作目录，`dist/` 是共享网页构建结果。SDK、依赖缓存、数据库及签名材料保存在本地受控目录。

### 分支与版本

- `main` 保存验证通过的版本，GitHub Pages 从该分支的 `docs/` 发布。
- `develop` 汇总后续四端开发，按需求创建 `feature/功能名` 或 `fix/问题名` 分支，验证后合并。
- 四端同步发布，版本标签使用 `v1.0`、`v1.1`、`v1.2`，GitHub Release 附带四端文件、文档和 SHA256 摘要。
- 二进制、数据库、私钥和本机配置由 `.gitignore` 排除，源码和发布说明提交 Git。

目录划分参考共享代码集中的多端项目，平台目录及自动化配置可查看相关仓库。[LocalSend](https://github.com/localsend/localsend) · [RustDesk](https://github.com/rustdesk/rustdesk)

## 开发、构建与验证

共享网页和服务端使用 Node.js 26，组网使用 `network/go.mod` 指定的 Go 版本。Windows 构建需 .NET Framework 编译器和 WebView2，Android 构建需 JDK、Android SDK 35 及 Build Tools。现有脚本从 `.sdk/` 读取本地工具与校验过的依赖。

```sh
npm ci
npm run build
npm test
npm start
```

源码启动默认监听 `http://127.0.0.1:8787`。启用游戏专网需设置 `ALEXB_HUB` 指向已编译中转程序。在仓库根目录运行四端构建与测试入口。

```powershell
# 分别构建两端，输出到 downloads/
./apps/windows-client/build.ps1
./apps/android-client/build.ps1
# 双端构建的统一入口，依次构建两端
./scripts/build-clients.ps1

# 分别验证 Windows 与 Android
./apps/windows-client/build.ps1 -SmokeTest
./apps/android-client/test.ps1

# 完整整理四端发行包，复用已构建的 downloads/
./scripts/package.ps1
```

`scripts/package.ps1` 重建网页，将客户端写入对应发行目录，打包两个服务端并生成文档包和摘要。两份服务端包内包含相同版本的双端客户端。Android 覆盖升级沿用 `data/android.jks`，Windows 安装包当前未签署 Authenticode。

```sh
node tests/admin-ui.mjs
node tests/room-lifecycle-ui.mjs
node tests/port-ui.mjs
cd network
go test -count=1 ./...
```

Windows 与 Android 原生测试分别验证。Windows 使用 WebView2 和用户态端口映射，Android 使用系统 VPN，真实游戏的全部跨设备组合仍需实机验证。GitHub Actions 执行共享构建、服务端与浏览器回归，以及 Windows/Linux 组网测试。
