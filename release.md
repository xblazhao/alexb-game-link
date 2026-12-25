# AlexB Link 发布记录

## V1.0 · 四端统一发行

发布时间：2026-12-25

V1.0 同步提供 Windows 客户端、Android 客户端、Windows 服务端和 Linux 服务端。后续版本使用 V1.1、V1.2 的顺序递增，Git 标签使用 `v1.1`、`v1.2`。

### 工程结构

- Windows 客户端移至 `apps/windows-client/`。
- Android 客户端移至 `apps/android-client/`。
- Windows 服务端移至 `apps/windows-server/`。
- Linux 服务端移至 `apps/linux-server/`。
- 共享网页、账号 API、SQLite 数据结构和 Go 组网程序继续放在仓库根目录的共享目录中。
- `release/` 按客户端、服务端和文档分别存储发行文件。
- 增加 `scripts/build-clients.ps1` 和 `scripts/package.ps1` 作为统一构建、打包入口。
- 增加 GitHub Actions 工作流，检查网页/API 和 Linux、Windows 组网代码。

### 功能更新

- 默认连接地址统一为 `http://43.143.74.162:8989`，已有自定义站点优先。
- 创建房间页的自动搜房说明改为“非系统预设游戏搜房端口需自行配置”。
- 删除重复的专用搜房选项，保留自动适配、通用查询与应答、主机定期公告和仅按地址加入。
- 管理员仍可在游戏预设中保存完整搜房规则、发现端口和组播地址。
- 支持异地联机和服务器模式。异地联机默认最长 12 小时，全员离线 30 分钟自动解散，服务器模式长期保留。
- 连接成功后房间成员显示虚拟 IP 和游戏端口，连接文案改为玩家易懂的表达。
- 明确提示同房成员都可以在游戏内开服。
- 普通浏览器根路径展示宣传页，`/admin` 保留管理后台，`/download` 保留客户端下载页。
- 保留房间密码、邀请码、角色管理、管理员强制关闭房间和同端口多主机支持。

### 局域网搜房

内置规则包括：

- 我的世界基岩版，UDP 19132 广播。
- 我的世界 Java 版，UDP 4445 与组播 `224.0.2.60`。
- 铁锈战争，UDP 5005 查询与应答。
- 泰拉瑞亚，UDP 8888 世界公告。
- 像素工厂，UDP 20151 与组播 `227.2.7.7`。

预设外游戏需要玩家或管理员配置实际发现端口、查询/公告方式及组播地址。搜房依赖游戏自身协议，不能替代游戏版本、模组和平台兼容性检查。

### 平台差异

- Windows 使用 WebView2 和用户态网络组件。加入方游戏连接通常使用自己屏幕显示的本机映射地址。
- Android 使用系统 VPN。首次连接需授权，部分设备会限制同时运行多个 VPN。
- Windows、Android 的连接地址显示方式不同，属于平台网络实现差异。

### 版本标识

- 网页和 API：`1.0`。
- npm：`1.0.0`。
- Windows 文件版本：`1.0.0.0`，内部构建号继续高于历史 2.x 版本。
- Android：`versionName=1.0`，`versionCode=22`。
- 客户端能力标识：`AlexBCap/11`。
- 数据库结构：第 9 版，支持已有数据迁移。

### 验证结果

已完成：

- `npm run build`。
- 服务端 API、登录会话、HTTP/HTTPS 来源、房间生命周期和浏览器宣传页回归。
- Windows WebView2 冒烟、HTTP 登录迁移和房间流程测试。
- Android 构建、签名、四种 ABI、搜房端口和多主机模拟测试。
- Go 组网测试，包括同端口多主机、局域网发现和断线恢复。
- Windows/Linux 服务端包内文件、网页版本、客户端下载和 SQLite 数据迁移检查。
- GitHub Actions 的网页/API、Ubuntu 组网和 Windows 组网检查。

未包含在自动化测试中的内容：Linux 服务器原生启动、真实公网 NAT、所有真实游戏版本的完整跨设备组合。上述场景需要在实际服务器、设备和游戏版本中继续验证。

### V1.0 文件

| 文件 | 用途 |
| --- | --- |
| `AlexB-Windows-V1.0.exe` | Windows 玩家客户端 |
| `AlexB-Android-V1.0.apk` | Android 玩家客户端 |
| `AlexB-Server-V1.0-Windows-x64.zip` | Windows 服务端部署包 |
| `AlexB-Server-V1.0-Linux-x64.zip` | Linux 服务端部署包 |
| `AlexB-Link-docs-V1.0.zip` | 中文文档包 |
| `SHA256SUMS.txt` | SHA-256 校验摘要 |

本地文件分别位于 `release/windows-client/`、`release/android-client/`、`release/windows-server/`、`release/linux-server/` 和 `release/docs/`。

[GitHub V1.0 发行页](https://github.com/xblazhao/alexb-game-link/releases/tag/v1.0)
