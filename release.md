# AlexB Link 发布记录

## V1.3 · 好友与消息

**现在可以先约好队友，再进游戏。** 在 Windows 打开「好友与消息」，或在 Android 点底部「好友」。双方连接同一站点后，就能搜索玩家、互加好友，在房间外收发文字和图片。

### 这一版怎么玩

1. **找到上次的队友。** 打开「最近队友」，按游戏和时间找到同房玩家，发送好友申请。双方都发了申请时会自动成为好友。
2. **建一个固定群。** 在「群组」里选好友建群，最多 32 人。私聊和群聊保存在站点上，游戏房间解散后仍能继续聊。
3. **把房间发到聊天里。** 进入房间后，打开私聊或群聊，点「邀请进当前房间」。任何成员都能发邀请。收到邀请的人点「查看并加入」，核对房间后确认加入。设有密码的房间仍需输入密码。

### 消息和隐私

- 电脑端可以并排查看会话列表和聊天记录，手机端点进会话后可返回列表。离线消息在重新连接后同步，应用关闭时没有系统推送。
- 好友申请可设为所有玩家、仅最近 30 天的队友或暂不接收。在线状态默认仅好友可见，也可公开或隐藏。
- 移除好友会保留私聊历史，重新互加后才能继续发送。屏蔽会隐藏双方私聊，不影响共同群组里的交流。
- 群主可以改名或解散群组。群主离开、停用或注销后，有其他有效成员时会移交群主。解散群组会删除群聊和图片，注销账号会清除关联私聊。

### 下载与升级

**玩家**　下载 [Windows 客户端](https://github.com/xblazhao/alexb-game-link/releases/download/v1.3/AlexB-Windows-V1.3.exe) 或 [Android 客户端](https://github.com/xblazhao/alexb-game-link/releases/download/v1.3/AlexB-Android-V1.3.apk)。好友与消息需要站点升级到 V1.3，单独更新客户端无法开启。

**服主**　选择 [Windows 部署包](https://github.com/xblazhao/alexb-game-link/releases/download/v1.3/AlexB-Server-V1.3-Windows-x64.zip) 或 [Linux 部署包](https://github.com/xblazhao/alexb-game-link/releases/download/v1.3/AlexB-Server-V1.3-Linux-x64.zip)。两包均附带新版客户端，Linux 需另装 Node.js 26。

1. 停止旧服务，备份整个数据目录和站点配置。将新包解压到独立目录。
2. 沿用原数据路径和对外地址。首次启动会将 V1.2 的 SQLite 结构从第 10 版升级到第 11 版，保留原账号、有效房间和房间聊天。无需新增公网端口。
3. 打开 `/admin` 核对版本。用两个账号互加好友、互发消息，再测试一次房间邀请。如需回退，同时恢复旧程序和升级前备份。

[中文文档包](https://github.com/xblazhao/alexb-game-link/releases/download/v1.3/AlexB-Link-docs-V1.3.zip) · [SHA-256 校验文件](https://github.com/xblazhao/alexb-game-link/releases/download/v1.3/SHA256SUMS.txt) · [部署指南](https://github.com/xblazhao/alexb-game-link#自建站点)

---

## V1.2 · 房间聊天与图片

创建房间后，成员可以直接聊天，无需等待开局或连接专网。房间顶部增加「房间聊天」入口，支持翻阅历史、图片预览与放大，以及发送失败后重试。重复提交同一条消息时，服务端会去重。

Windows 使用 WebView2 文件选择器，Android 使用系统图片选择器。图片和文字保存在 SQLite 第 10 版数据库中，退出房间后无法继续读取，解散时一并清理。

[查看 V1.2 发行页](https://github.com/xblazhao/alexb-game-link/releases/tag/v1.2)

## V1.1 · 网页入口与用户管理

- Windows 和 Linux 服务端的浏览器入口统一为项目介绍、管理后台和客户端下载。联机大厅由玩家客户端打开。
- 管理员可搜索、新增和注销账号。直接新增的账号默认为普通玩家，自助注册仍需一次性邀请码。注销前需确认用户名，当前管理员和最后一位有效管理员受到保护。
- 修复普通账号误登后台时提示消失、窄屏退出按钮被遮挡、弹窗编辑被刷新打断，以及 Windows 换行导致宣传页轮播无法运行的问题。

本次仅更新部署端，配套客户端为 V1.0，数据库结构保持第 9 版。

## V1.0 · 四端统一发行

Windows 和 Android 客户端、Windows 和 Linux 服务端开始统一编号，并按平台分别打包。

- 新增异地联机与服务器两种房间模式，支持房间密码、频道展示开关、凭码加入和管理员强制关闭。
- 同房任意成员都可以在游戏中开服。客户端分别显示各队友的连接地址，支持同一游戏端口的多台主机。
- 提供五款内置游戏的局域网发现规则，自定义游戏可调整广播、组播与发现端口。

[查看 V1.0 发行页](https://github.com/xblazhao/alexb-game-link/releases/tag/v1.0)
