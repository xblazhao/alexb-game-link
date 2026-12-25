# AlexB Link

自托管的跨设备游戏联机平台，包含 Windows 客户端、Android 客户端、Windows 服务端和 Linux 服务端。四端版本统一为 **V1.2**。

## V1.2 · 首次封测通过

AlexB Link 已通过首次封闭测试。V1.2 提供 Windows 和 Android 客户端，以及 Windows 和 Linux 服务端部署包。房间内现可发送文字和图片。安装包与中文更新说明见 [GitHub Release](https://github.com/xblazhao/alexb-game-link/releases/tag/v1.2)。

## 部署网页与用户管理

Windows、Linux 服务端的浏览器入口统一提供项目宣传页、管理后台和客户端下载。普通浏览器访问房间路径、邀请路径或历史网页入口时展示宣传页。下载页返回项目介绍，管理登录页提供管理员登录入口。

宣传页首屏的「进入管理后台」按钮沿用页面现有样式，在电脑、平板和手机上均可使用。普通账号误登后台时停留在管理登录页显示权限提示，可重新输入管理员凭据。后台支持窄屏退出登录，编辑弹窗期间暂停自动刷新，关闭弹窗后清理错误提示。

管理员在后台「用户管理」新增账号，填写用户名、昵称和两次登录密码。新账号默认是普通用户，由「角色管理」调整权限。管理员直接新增账号时免填注册邀请码，玩家自行注册仍须邀请码。

注销账号前需输入该账号的用户名确认。注销会删除账号、撤销登录会话、退出或解散其房间，并清理该用户生成的邀请码。当前管理员账号受到保护。需要暂时限制登录时，可使用原有玩家管理中的停用功能。

本地部署包位于 `release/windows-server/AlexB-Server-V1.2-Windows-x64.zip` 和 `release/linux-server/AlexB-Server-V1.2-Linux-x64.zip`。包内提供 V1.2 Windows、Android 客户端，玩家更新客户端并连接新版服务端。

默认站点：`http://43.143.74.162:8989`

[本地 V1.2 发行目录](release/) · [更新记录](release.md) · [玩家手册](docs/AlexB-Link.txt) · [组网说明](network/README.md) · [宣传页](https://xblazhao.github.io/alexb-game-link/)

![AlexB Link](docs/images/lobby.png)

## 功能概览

- 房间建立后支持成员文字聊天和图片发送，可查看历史、放大图片及失败重试。聊天无需先连接游戏专网。
- 2–8 人房间，支持房间码、邀请链接、可选房间密码和大厅展示开关。
- 管理员可生成注册邀请码、管理账号角色、维护游戏预设、查看频道房间并强制关闭房间。
- 支持异地联机和服务器模式。异地联机默认有效 12 小时，全员连续离线 30 分钟自动解散。服务器模式长期保留。
- 玩家可填写 TCP、UDP 或 TCP+UDP 端口。房间内任意成员都可以在游戏中开服，同一游戏端口会分配不同连接入口。
- 支持局域网搜房转发。预设包含我的世界基岩版、我的世界 Java 版、铁锈战争、泰拉瑞亚和像素工厂。
- 预设外的游戏需要自行填写发现端口、查询或公告方式，以及组播地址（如果游戏使用组播）。
- Windows 使用 WebView2 和本机端口映射。Android 使用系统 VPN，首次进入专网时需要授权。

## 房间模式

| 模式 | 适用场景 | 规则 |
| --- | --- | --- |
| 异地联机 | 好友在不同网络中临时开一局 | 确认开局后最长 12 小时，全员离线 30 分钟解散 |
| 服务器模式 | 长期运行的独立游戏服务器 | 客户端退出后房间仍保留，由房主或管理员关闭 |

等待开局期间，房主连续离线 10 分钟会解散异地联机房间。版本不填写时显示“未定义”，主机地址不填写时使用 `127.0.0.1`。

## 支持的搜房预设

| 游戏 | 游戏端口 | 发现方式 |
| --- | ---: | --- |
| 我的世界基岩版 | 19132 | UDP 广播 |
| 我的世界 Java 版 | 25565 | UDP 4445，组播 `224.0.2.60` |
| 铁锈战争 | 5123 | UDP 5005 查询与应答 |
| 泰拉瑞亚 | 7777 | UDP 8888 世界公告 |
| 像素工厂 | 6567 | UDP 20151，组播 `227.2.7.7` |

游戏本身必须开启多人或局域网可见选项。游戏版本、模组、平台和官方匹配限制仍由游戏决定。

## 玩家使用流程

房间内的「房间聊天」支持发送文字和图片。图片可预览、移除和点击放大，发送失败可重试。每条文字最多 2000 字，原图最多 10 MB，客户端会转换为 JPEG 并压缩至 512 KiB 以内。每房保留最多 10000 条消息及 50 MiB 图片，记录随房间解散清理。文字和图片保存在服务端 SQLite 中，备份数据目录即可一并保留。

1. 安装客户端，填写服主提供的完整站点地址。
2. 使用管理员邀请码注册并登录。
3. 创建房间或输入房间码加入，填写游戏端口、协议和可选密码。
4. 房主点击“确认开局”，其他成员点击“加入对局”。
5. 任意成员在游戏内开服，其他成员刷新局域网列表，或复制房间页显示的连接地址。

Windows 加入方使用自己客户端显示的 `127.0.0.x:映射端口`。Android 加入方使用队友显示的虚拟 IP 和游戏端口。Windows 和 Android 的地址显示方式存在平台差异，这是底层网络实现不同造成的。

## 部署发行包

本地发行包保存在 `release/` 的四个独立目录中。历史发行文件可从 GitHub Releases 获取。

| 目录 | 文件 |
| --- | --- |
| `release/windows-client/` | `AlexB-Windows-V1.2.exe` |
| `release/android-client/` | `AlexB-Android-V1.2.apk` |
| `release/windows-server/` | `AlexB-Server-V1.2-Windows-x64.zip` |
| `release/linux-server/` | `AlexB-Server-V1.2-Linux-x64.zip` |
| `release/docs/` | `AlexB-Link-docs-V1.2.zip` |
| `release/` | `SHA256SUMS.txt` |

服务端压缩包内已经包含网页、管理后台、SQLite 支持、组网中转程序以及两个玩家客户端。无需另外安装 Go 或 VPN 客户端。

### Windows 服务端或 MCSManager

1. 解压 `AlexB-Server-V1.2-Windows-x64.zip` 到独立目录，例如 `D:\AlexB-Server`。
2. 运行 `01-配置站点.cmd`，填写玩家实际访问的完整地址。
3. 直接运行 `02-启动服务.cmd`，或在 MCSManager 中将工作目录设为 `AlexB-Server`，启动命令设为：

```text
.\runtime\node.exe .\launcher.mjs start
```

4. 默认放行 TCP `8989` 和 UDP `51820`。NAT 或安全组需要把这两个端口映射到服务器。
5. `/` 是宣传页，`/admin` 是管理员后台，`/download` 是客户端下载页。
6. 首次管理员密码在 `data\首次登录.txt`。首次登录后修改密码并删除该文件。

`server.json` 中的 `site` 必须和玩家输入的地址完全一致。`wgHost` 填纯 IP 或域名，`wgPort` 默认 `51820`。升级前请停止旧服务并备份整个 `data` 目录。

### Linux 服务端

```sh
chmod +x start.sh alexb-hub
ORIGIN=http://你的服务器:8989 WG_HOST=你的服务器 ./start.sh
```

包内提供 `alexb.service.example` 和 `Caddyfile.example`。使用 HTTPS 时需要受信任证书和支持 WebSocket Upgrade 的反向代理。直接使用 HTTP 时，登录凭据和会话会明文传输。

## 源码结构

```text
apps/windows-client/   Windows 客户端和构建脚本
apps/android-client/   Android 客户端、资源和测试脚本
apps/windows-server/   Windows 启动器、部署说明和打包脚本
apps/linux-server/     Linux 启动脚本、服务示例和打包脚本
src/                   共享网页和管理后台
server.mjs             账号、房间、权限和 SQLite 服务
relay.mjs              组网授权与 WebSocket 回退
network/               Go 组网中转和搜房转发
scripts/               双端构建和发行打包入口
tests/                 服务端、网页、客户端协议和组网测试
release/               四端发行文件和文档包
```

仓库采用单仓库管理四端。`main` 保存已验证版本，`develop` 汇总后续开发，功能分支使用 `feature/*` 或 `fix/*`。版本标签按 `v1.0`、`v1.1`、`v1.2` 递增。

## 本地开发与测试

需要 Node.js 26。Windows 构建还需要 WebView2 和 .NET Framework 编译器，Android 构建需要 JDK、Android SDK 35 和 Build Tools，组网构建需要 Go 1.27.5。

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

已验证内容包括网页/API、账号会话、HTTP/HTTPS 来源、房间生命周期、宣传页、Windows WebView2、Android APK 签名和搜房模拟、Go 组网、八人同端口模拟、Windows/Linux 服务端包完整性。Linux 原生启动和全部真实游戏设备组合仍需要在对应设备上实测。

第三方许可文件位于 `licenses/`。数据库、签名密钥、密码和服务器配置不应提交到仓库。
