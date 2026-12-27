# AlexB Link

自托管的跨设备游戏联机平台，包含 Windows 玩家客户端、Android 玩家客户端、Windows 部署端和 Linux 部署端。四端统一为 **V1.3**。玩家可在游戏之外维护好友、聊天、分享图片和邀请队友开房。

## V1.3 · 好友与消息

V1.3 在 V1.2 房间聊天和联机能力上增加持久化好友关系、最近队友、私聊、群组聊天、图片消息、房间邀请与未读提示，并深度整理了玩家端导航、消息列表、聊天视图和移动端布局。原有房间、搜房、组网、后台管理和宣传页功能继续保留。

下载 [V1.3 四端发行包](https://github.com/xblazhao/alexb-game-link/releases/tag/v1.3) · [中文更新记录](release.md) · [玩家手册](docs/AlexB-Link.txt)

## 社交功能

- 玩家按账号或昵称搜索并发送好友申请。对方接受后成为好友，双方均可随时移除好友。
- 玩家可屏蔽或解除屏蔽账号。屏蔽后隐藏双方的申请与私聊入口，并阻止继续发送私聊。
- 隐私设置允许接收所有玩家的好友申请、仅接收最近 30 天的队友申请或暂时关闭申请，也可将在线状态设为所有玩家可见、仅好友可见或隐藏。
- 最近队友会在玩家加入同一房间后记录，方便赛后回找和添加好友。
- 好友之间可持续私聊文字和图片。移除好友后既有聊天记录仍可查看，重新添加后才能继续发消息。
- 可从好友中选择成员建立最多 32 人的长期群组。群成员可邀请自己的好友，群主可改名或解散。群主离开、被停用或注销时自动移交给现有成员，没有成员时自动解散。
- 当前房间的所有成员都可以把房间邀请发送给私聊或群组。对方可从消息卡片查看并加入。房间结束后，旧邀请会标为已结束。
- 消息记录显示未读数量，玩家在线状态根据近期客户端活动判断。桌面客户端和 Android 使用同一套社交页面。

社交消息存入站点自己的 SQLite 数据库。文字最长 2000 字，原图最多 10 MB，客户端压缩为 JPEG 后再发送，单张压缩图片不超过 512 KiB。图片读取需要已登录账号且该账号属于对应私聊或群组。服务端数据库备份会同时保留好友、群组和消息记录。注销账号会删除与该账号相关的私聊，群组会移交给仍然有效的成员。

## 页面与交互设计

玩家端继续使用现有的像素暮色场景、深色底色和荧绿重点色。V1.3 将导航变为有明确当前状态的紧凑栏，增加未读角标；社交页使用好友列表与聊天区双栏布局，手机端切换为单栏聊天；消息气泡、房间邀请、图片预览、群组选择和空状态采用同一套组件细节。动画遵循系统的减少动态效果设置。

部署端浏览器首页保持项目宣传页。普通网页提供「进入管理后台」与客户端入口，联机大厅只在玩家客户端内显示。管理员可管理玩家、角色、邀请码、游戏预设和频道房间，并强制关闭房间。

## 联机功能

- 2–8 人房间，支持 6 位房间码、邀请链接、可选房间密码和大厅展示开关。
- 异地联机房间开始后最长 12 小时，全员连续离线 30 分钟自动解散。等待开始时房主连续离线 10 分钟会关闭房间。
- 服务器模式不会因玩家客户端关闭而自动解散，由管理员或房主手动关闭。
- 玩家自行填写游戏端口和 TCP、UDP 或 TCP+UDP。房间内每个玩家都能在游戏中当房主，连接入口按玩家分别分配。
- 支持局域网广播/组播发现转发。内置预设为我的世界基岩版、我的世界 Java 版、铁锈战争、泰拉瑞亚和像素工厂。
- 预设外游戏和管理员新增预设都可配置发现端口、查询/公告方式及组播地址。搜房依赖游戏实际使用的发现协议，无法替代游戏版本、平台、模组兼容性要求。
- Windows 客户端使用 WebView2 与本机网络组件，Android 客户端使用系统 VPN。部署端负责账号、房间、聊天和转发服务，不直接控制玩家设备的 VPN。

### 内置搜房预设

| 游戏 | 游戏端口 | 发现方式 |
| --- | ---: | --- |
| 我的世界基岩版 | 19132 | UDP 广播 |
| 我的世界 Java 版 | 25565 | UDP 4445，组播 `224.0.2.60` |
| 铁锈战争 | 5123 | UDP 5005 查询与应答 |
| 泰拉瑞亚 | 7777 | UDP 8888 世界公告 |
| 像素工厂 | 6567 | UDP 20151，组播 `227.2.7.7` |

## 部署网页和账号管理

Windows、Linux 服务端的普通浏览器首页是宣传页。`/admin` 是管理员后台，`/download` 提供 Windows 与 Android 客户端。玩家大厅由 Windows/Android 客户端访问。

管理员可在用户管理中新增账号，账号默认是普通玩家。角色管理可调整管理员权限，管理员也可注销账号。注销前需输入该账号名确认。现有邀请制继续生效，普通玩家注册需要一次性邀请码。

默认站点地址仍是 `http://43.143.74.162:8989`。自托管者也可以自行配置站点。HTTP 会明文传输密码和 Cookie，只适用于可信网络；公网部署建议使用正确配置的 HTTPS。

## 发行文件

发行包保留各平台独立目录。打包后文件名如下。

| 目录 | V1.3 发行文件 |
| --- | --- |
| `release/windows-client/` | `AlexB-Windows-V1.3.exe` |
| `release/android-client/` | `AlexB-Android-V1.3.apk` |
| `release/windows-server/` | `AlexB-Server-V1.3-Windows-x64.zip` |
| `release/linux-server/` | `AlexB-Server-V1.3-Linux-x64.zip` |
| `release/docs/` | `AlexB-Link-docs-V1.3.zip` |
| `release/` | `SHA256SUMS.txt` |

两个服务端包均带有 V1.3 Windows/Android 玩家客户端、网页资源、Node.js 服务和组网中转程序。服务端数据库在首次升级时从第 10 版迁移到第 11 版，迁移事务会保留已有账号、房间及房间聊天记录。升级前仍应备份整个 `data` 目录。

### Windows 或 MCSManager

1. 解压 `AlexB-Server-V1.3-Windows-x64.zip` 到单独目录，例如 `D:\AlexB-Server`。
2. 运行 `01-配置站点.cmd`，填写玩家实际访问的完整地址。
3. 可运行 `02-启动服务.cmd`，或在 MCSManager 中将工作目录设为 `AlexB-Server`，启动命令设为 `.\runtime\node.exe .\launcher.mjs start`。
4. 默认需要 TCP `8989` 和 UDP `51820`。防火墙、安全组和 NAT 映射都要允许这两个端口。
5. 首次管理员密码在 `data\首次登录.txt`。首次登录后修改密码并删除此文件。

`server.json` 的 `site` 必须和玩家输入地址一致。`wgHost` 填纯 IP 或域名，`wgPort` 默认 `51820`。管理页面端口不是游戏玩家互连端口。

### Linux

```sh
chmod +x start.sh alexb-hub
ORIGIN=http://你的服务器:8989 WG_HOST=你的服务器 ./start.sh
```

包内提供 systemd 与 Caddy 示例。反向代理需支持 WebSocket Upgrade。公网 HTTP 会明文传输登录凭据。

## 源码结构

```text
apps/windows-client/   Windows 客户端和原生网络组件构建脚本
apps/android-client/   Android 客户端、VPN 适配和资源
apps/windows-server/   Windows 服务端启动器和打包脚本
apps/linux-server/     Linux 服务端启动示例和打包脚本
src/                   共享玩家网页、社交界面和管理后台
server.mjs             账号、房间、权限和 SQLite API
chat.mjs               房间聊天
social.mjs             好友、私聊、群组、图片和邀请
relay.mjs              房间组网中转
network/               Go 中转程序和搜房发现转发
tests/                 API、页面、双端交互和网络回归测试
release/               本地发行包和文档
```

仓库采用单仓库维护四端。`main` 保存稳定版本，`develop` 汇总开发，功能分支使用 `feature/*` 或 `fix/*`。版本标记按 `v1.0`、`v1.1`、`v1.2`、`v1.3` 递增。

## 开发和验证

需要 Node.js 26。Windows 构建还需要 WebView2 SDK 与 .NET Framework 编译器，Android 构建需要 JDK、Android SDK 35 和 Build Tools，组网组件构建需要 Go 1.27.5。

```sh
npm ci
npm run build
npm test
```

PowerShell 构建入口：

```powershell
./apps/windows-client/build.ps1
./apps/android-client/build.ps1
./scripts/build-clients.ps1
./apps/windows-client/build.ps1 -SmokeTest
./apps/android-client/test.ps1
./scripts/package.ps1
```

测试脚本覆盖账号、邀请制、房间生命周期、HTTP/HTTPS、宣传页、房间聊天、好友关系、私聊与群聊、图片权限、房间邀请、Windows/Android 同一页面响应、Android APK 和 Windows WebView2、组网与搜房规则。真实公网 NAT、Linux 发行机和不同游戏版本组合仍需在对应设备上验收。

第三方许可文件位于 `licenses/`。数据库、签名密钥、密码和服务器配置不应提交到仓库。
