# AlexB Link 更新记录

## V1.0

四端统一为 V1.0，后续按 V1.1、V1.2 递增。默认站点为 `http://43.143.74.162:8989`，已有自定义站点与部署配置优先。

### 四端工程与发布

- Windows 玩家端独立存放于 `apps/windows-client/`。
- Android 玩家端独立存放于 `apps/android-client/`。
- Windows 服务端启动器与打包入口移至 `apps/windows-server/`。
- Linux 服务端启动、服务配置和打包入口集中于 `apps/linux-server/`。
- 共享网页、API、数据库结构与 Go 组网代码由单仓库维护，构建路径和文档链接同步调整。
- 本地发行文件按四端存放于 `release/` 子目录，附带中文文档包与 `SHA256SUMS.txt`。
- 清理本地旧版本安装包、旧代理预览脚本、失效启动入口和临时验收产物。
- 使用 `main`、`develop`、功能分支及版本标签管理，GitHub Releases 分发二进制，GitHub Actions 执行共享构建与回归。

### 建房与局域网搜房

- 自动适配说明改为「非系统预设游戏搜房端口需自行配置」。
- 去掉建房页与自动适配重复的五款专用条目，保留自动适配、通用查询与应答、主机定期公告和仅按地址加入。
- 选择已有后台专用规则的预设时保留实际规则，管理员可保存发现端口、组播组及完整规则。
- 内置基岩版、Java 版、铁锈战争、泰拉瑞亚和像素工厂的发现规则，支持双向开服及对应的端口改写。
- 异地联机默认开局 12 小时，全员离线 30 分钟提前解散。服务器模式长期保留，支持可选密码及管理员强制关房。

### 房间与浏览器入口

- 连接成功后，本人一栏显示房间虚拟 IP 和游戏端口，单人房间也显示。
- 「已握手」改为「已连接到游戏房间」，连接板块采用玩家用语，隐藏底层协议名称及流量计数。
- 提示同房任何成员均可在游戏中当房主。
- 普通浏览器首页、`index.html` 和邀请路径展示宣传页，`/admin` 进入后台，`/download` 下载客户端。
- Windows、Android 客户端保留玩家大厅及客户端邀请流程。
- 宣传页轮播通过 CSP 哈希授权，首页响应使用 `Vary: User-Agent`，后台退出后返回后台登录页。

### 平台差异

- Windows 游戏加入方使用自己屏幕显示的 `127.0.0.x:映射端口`。本人一栏的虚拟 IP 需由加入方客户端映射后连接。
- Android 游戏加入方可使用队友的房间虚拟 IP 和游戏端口，首次连接需要系统 VPN 授权。
- 局域网搜房依赖游戏的发现方式，预设外游戏需配置实际规则。游戏版本、模组及跨平台互通条件由游戏决定。

### 升级与版本标识

- API 与对外界面显示 `1.0` 或 `V1.0`，npm 版本为 `1.0.0`。
- Windows 文件版本 `1.0.0.0`，内部程序集版本 `2.12.0.0`，用于覆盖历史 2.11 客户端。
- Android `versionName=1.0`、`versionCode=22`，沿用原签名。
- 使用 `AlexBCap/11` 声明能力，服务端兼容旧 2.x 能力识别。
- SQLite 结构为第 9 版。升级前停服备份整个数据目录和配置，保留原数据路径后更换程序，玩家更新客户端并重连。

### 验证范围

- 共享网页编译、API、账号与会话、HTTP/HTTPS 来源与 Cookie、房间生命周期、宣传页和后台入口回归。
- Windows 原生构建、WebView2 冒烟及登录迁移测试。
- Android 原生构建、站点与搜房模拟测试、APK 签名、版本及四种 ABI 校验。
- Go 组网测试、双服务端打包，以及包内网页与客户端下载文件核对。
- 八人同端口开服模拟测试等待中转连接就绪后验证转发，覆盖 CI 冷启动时的连接等待。
- Linux 中转完成交叉编译，原生 Linux 启动及五款真实游戏的全部设备组合仍待实机验证。

### 发行文件

| 目录 | 文件 |
| --- | --- |
| `release/windows-client/` | `AlexB-Windows-V1.0.exe` |
| `release/android-client/` | `AlexB-Android-V1.0.apk` |
| `release/windows-server/` | `AlexB-Server-V1.0-Windows-x64.zip` |
| `release/linux-server/` | `AlexB-Server-V1.0-Linux-x64.zip` |
| `release/docs/` | `AlexB-Link-docs-V1.0.zip` |
| `release/` | `SHA256SUMS.txt` |

[GitHub 发行版与历史更新](https://github.com/xblazhao/alexb-game-link/releases)
