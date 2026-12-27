# AlexB Link

**让不同网络里的朋友一起玩局域网游戏。** 在电脑或手机上约好队友，创建房间，再回到游戏里搜房或按地址加入。一个人部署站点，其他人只装客户端。

**首次封测通过。** [查看封测发布说明](release.md#v12--首次封测通过)

[V1.3 好友与消息](https://github.com/xblazhao/alexb-game-link/releases/tag/v1.3) · [更新记录](release.md) · [玩家手册](docs/AlexB-Link.txt) · [系统功能图](docs/系统功能思维导图.md)

![AlexB Link 联机大厅和房间列表](docs/images/lobby.png)

## 下载 V1.3

| 你要做什么 | 下载 | 运行要求 |
| --- | --- | --- |
| 在电脑上玩 | [Windows 客户端 · EXE](https://github.com/xblazhao/alexb-game-link/releases/download/v1.3/AlexB-Windows-V1.3.exe) | Windows 10 / 11 x64，Edge WebView2 |
| 在手机上玩 | [Android 客户端 · APK](https://github.com/xblazhao/alexb-game-link/releases/download/v1.3/AlexB-Android-V1.3.apk) | Android 8.0 及以上，首次组网需授权 VPN |
| 用 Windows 或 MCSManager 开站 | [Windows 服务端 · ZIP](https://github.com/xblazhao/alexb-game-link/releases/download/v1.3/AlexB-Server-V1.3-Windows-x64.zip) | Windows x64，已带 Node.js |
| 用 Linux 开站 | [Linux 服务端 · ZIP](https://github.com/xblazhao/alexb-game-link/releases/download/v1.3/AlexB-Server-V1.3-Linux-x64.zip) | Linux x64，需安装 Node.js 26 |

两个服务端包均包含两款客户端。已有站点的玩家也可向服主索取站点地址，访问该站的 `/download` 下载。[核对文件 SHA-256](https://github.com/xblazhao/alexb-game-link/releases/download/v1.3/SHA256SUMS.txt)

## 和朋友开第一局

1. **登录同一站点。** 每人使用自己的账号。首次注册需要管理员发放的一次性邀请码。自建站点请在「切换站点」中填写服主提供的完整地址，包括协议和端口。
2. **创建房间。** 临时和朋友玩选「异地联机」，已有长期运行的游戏服选「服务器模式」。选择游戏，核对游戏实际监听的端口和协议。每间房可容纳 2–8 人。
3. **邀请队友。** 在好友频道公开房间，或关闭「在大厅展示」，私发六位房间码。已有好友还可以直接从私聊或群聊发送房间邀请。需要限制入房时，请另设房间密码。
4. **进入游戏。** 平台房主点「确认开局」，队友点「加入对局」。异地联机请保持客户端运行。任意成员都可以在游戏内开服，其他人刷新局域网列表，或使用自己房间页里对应队友的 IP 和端口。

> **注册邀请码、房间码和游戏地址各有用途。** 注册邀请码用来创建账号，房间码用来进入 AlexB 房间，游戏地址才是填进游戏的 IP 和端口。平台显示已连接后，游戏主机还需要实际开服。

| 房间模式 | 适用情形 | 房间何时关闭 |
| --- | --- | --- |
| 异地联机 | 玩家各自在家，临时开一局 | 默认等待期间房主离线 10 分钟关闭。开局后最长 12 小时，全员连续离线 30 分钟提前关闭 |
| 服务器模式 | 已有可访问的独立游戏服 | 客户端退出后仍保留，房主或管理员可手动关闭 |

服务器模式仅保存房间与连接信息。游戏服需单独运行。默认地址 `127.0.0.1` 指向当前设备，远程玩家直连独立服时请填写他们能访问的地址。

## 好友与消息

Windows 点击顶部「好友与消息」，Android 点击底部「好友」。好友关系、群组和聊天记录归当前站点管理，切换服务器不会自动迁移。

| 你想做什么 | 在客户端里操作 |
| --- | --- |
| 找到老队友 | 按账号或昵称搜索，也可从「最近队友」发起申请 |
| 和固定队伍聊天 | 互加好友后私聊，或从好友中选择成员建群，最多 32 人 |
| 邀请整个群开局 | 先进入房间，再打开群聊，点「邀请进当前房间」 |
| 控制谁能联系你 | 在「好友」下展开「隐私设置」，调整申请范围、在线状态，或管理屏蔽名单 |

**房间聊天**随房间解散而清理。**私聊和群聊**独立保存，重新登录后可查看未读消息。应用关闭时没有系统推送。每条文字最多 2000 字，原图支持 PNG、JPEG、WebP，最大 10 MB，客户端会压缩成不超过 512 KiB 的 JPEG。每段会话上限为 10000 条消息和 50 MiB 图片。

## 游戏搜房与直连

| 内置预设 | 默认游戏端口和协议 | 局域网发现 |
| --- | --- | --- |
| 我的世界 · 基岩版 | 19132 · TCP+UDP | UDP 19132 广播 |
| 我的世界 · Java 版 | 25565 · TCP | UDP 4445，组播 `224.0.2.60` |
| 铁锈战争 | 5123 · TCP+UDP | UDP 5005 查询与应答 |
| 泰拉瑞亚 | 7777 · TCP | UDP 8888 世界公告 |
| Mindustry · 像素工厂 | 6567 · TCP+UDP | UDP 20151，组播 `227.2.7.7` |

**能直连，列表却是空的？** 先确认游戏开启了局域网可见，再检查搜房端口。以泰拉瑞亚为例，连接世界用 TCP 7777，发现世界用 UDP 8888。自定义游戏可手动设置查询或公告、发现端口和组播地址，管理员可以保存为站点预设。

**电脑和手机显示的 IP 不一样？** Windows 通常使用本机映射地址，Android 通常使用虚拟 IP。请在自己的设备上复制对应开服队友的地址。游戏版本、模组和跨平台兼容性仍由游戏决定。[查看组网说明](network/README.md)

## 自建站点

浏览器访问 `/` 查看项目介绍，`/admin` 管理账号、角色、注册邀请码、房间和游戏预设，`/download` 下载客户端。玩家通过客户端进入大厅。

### Windows 和 MCSManager

解压后运行 `01-配置站点.cmd`，填写玩家实际访问的完整网址。双击 `02-启动服务.cmd`，或将 MCSManager 工作目录设为解压后的 `AlexB-Server`，使用以下启动命令。

```text
.\runtime\node.exe .\launcher.mjs start
```

`server.json` 中的 `site` 要与玩家访问的协议、主机和外部端口一致。遇到「请求来源无效」时，优先核对这三项，保存后重启。[Windows 部署说明](apps/windows-server/README.md)

### Linux

安装 Node.js 26，进入解压后的 `AlexB-Server`。将下面两处示例 IP 换成自己的服务器地址。

```sh
chmod +x start.sh alexb-hub
ORIGIN=http://192.0.2.10:8989 WG_HOST=192.0.2.10 ./start.sh
```

`ORIGIN` 填完整站点地址，`WG_HOST` 仅填 IP 或主机名。包内提供 systemd 和 Caddy 示例。[Linux 部署说明](apps/linux-server/README.md)

### 开放端口和首次登录

- 直接 HTTP 部署默认映射 **TCP 8989 → TCP 8989**，用于大厅、后台、下载及 WebSocket。组网中转默认映射 **UDP 51820 → UDP 51820**。平台中转无需逐个映射游戏搜房端口。
- 首次管理员账号为 `admin`，初始密码保存在数据目录的 `首次登录.txt`。改密后删除该文件，再生成邀请码分给朋友。
- 公网建议使用 HTTPS，反向代理需支持 WebSocket Upgrade。HTTP 会明文传输密码、会话和消息。站点数据库包含聊天文字与图片，请限制数据目录和备份的访问权限。
- 升级前先停服，备份完整数据目录和站点配置，再切换程序。[查看 V1.3 升级步骤](release.md)

## 从源码开发

共享界面位于 [src](src/)，服务端由 [账号与房间](server.mjs)、[房间聊天](chat.mjs)、[好友与消息](social.mjs) 和 [中转协调](relay.mjs) 组成。四端源码与构建入口位于 [apps](apps/)，Go 网络组件位于 [network](network/)。

使用 Node.js 26 和本机 Chrome，在仓库根目录运行以下命令。默认本地站点为 `http://127.0.0.1:8787`，使用异地联机还需配置中转。

```sh
npm ci
npm run build
npm test
npm start
```

构建四端需要额外准备 Go 1.27.5、Windows .NET Framework 编译器、JDK 和 Android SDK 35。先运行 [客户端构建脚本](scripts/build-clients.ps1)，再运行 [打包脚本](scripts/package.ps1)。发行文件按平台写入 `release/`。请勿提交数据库、站点配置或签名密钥。

[第三方许可](licenses/) · [提交问题](https://github.com/xblazhao/alexb-game-link/issues)
