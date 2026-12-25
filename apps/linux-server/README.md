# Linux 服务端

Linux x64 部署入口，提供宣传页、管理后台、账号与房间服务和组网中转。共享服务代码位于仓库根目录，网页在 `src/`，中转在 `network/hub/`。

## 使用发行包

1. 安装 Node.js 26，完整解压 Linux 服务端包，进入 `AlexB-Server`。
2. 执行 `chmod +x start.sh alexb-hub`。
3. 按实际公网地址启动，默认 TCP 8989、UDP 51820。首次管理员凭据保存在 `data/首次登录.txt`。

```sh
ORIGIN=http://你的服务器:8989 WG_HOST=你的服务器 ./start.sh
```

浏览器首页展示宣传页，`/admin` 为管理后台，`/download` 为客户端下载。公网入口、反向代理和 NAT 映射中的协议与端口应一致。`ORIGIN` 填完整站点地址，`WG_HOST` 填纯主机名或 IP。

## systemd 与反向代理

包内提供 `alexb.service.example` 和 `Caddyfile.example`。按实际路径和账号安装，默认工作目录 `/opt/alexb`，数据目录 `/var/lib/alexb`。使用 HTTPS 时配置证书、反向代理和 WebSocket Upgrade。

停服后备份整个数据目录再升级，保留原数据路径及站点配置。房间生命周期配置与迁移说明见根目录 README。

## 从源码打包

准备 Node.js、PowerShell 7、Go 1.27.5 以及已生成的两端发行文件，在仓库根目录执行。

```powershell
npm ci
npm run build
./apps/linux-server/build.ps1
```

产物位于 `release/linux-server/`。构建脚本可以交叉编译 Linux 中转，原生启动需在 Linux x64 上验证。
