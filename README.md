# SheerID 学生认证查校与进度诊断平台

基于 **Next.js App Router + TypeScript + Tailwind CSS + Lucide Icons** 构建的全栈工具应用。所有查询均通过 Next.js 服务端 API Route 实时反向代理至 SheerID 官方公开接口，解决浏览器 CORS 跨域问题，不含任何假数据（Mock Data）。

## 核心特性

1. **严格域名白名单代理**：后端仅允许转发 HTTPS 请求至 `services.sheerid.com` 与 `orgsearch.sheerid.net`，拦截非法主机、端口、凭据与跨域重定向。
2. **模块一：认证链接进度查询与失败诊断**
   - 自动从完整 SheerID 链接、Google One / 商家嵌套跳转链接或纯文本中提取 24 位 `verificationId` 与 `programId`。
   - 支持「单条深度诊断」与「多条批量查询（4 并发限速保护）」。
   - 中文进度条（`Step Timeline`）、审核耗时与本地追踪时长统计（支持 30 秒自动轮询）。
   - 内置 `rejectionReasons` / `errorIds` 中文诊断与排查建议字典、原始 JSON 折叠/复制及 `localStorage` 本地追踪历史（含自定义备注）。
3. **模块二：SheerID 学校库实时查询**
   - **模式 A（全局学校库）**：置顶常用国家搜索下拉框、学校类型多选、300ms 防抖自动搜索。
   - **模式 B（活动专属白名单池）**：粘贴活动链接（自动解析 `programId` 主题配置中的 `orgSearchUrl`）或直接粘贴抓包 `orgSearchUrl`，确保查到的学校 100% 属于该活动当前白名单池。
   - 支持学校标准全称一键复制及导出 CSV / JSON。

## 本地运行

```bash
npm install
npm run dev
```

浏览器访问 `http://localhost:3000`。

## 自建服务器部署（配合 Cloudflare 域名）

本项目已配置 `output: "standalone"` 及多阶段 `Dockerfile`、`docker-compose.yml`，支持在任意 Linux 服务器一键启动：

### 1. Docker Compose 一键启动（推荐）

```bash
git clone https://github.com/zhehenmiao/sheerid-diagnostics.git
cd sheerid-diagnostics
docker compose up -d --build
```

默认监听本机 `127.0.0.1:3000`（如需直接暴露外网端口可改 `docker-compose.yml` 为 `"3000:3000"`）。

### 2. Node.js + PM2 直接运行（无 Docker）

```bash
git clone https://github.com/zhehenmiao/sheerid-diagnostics.git
cd sheerid-diagnostics
npm ci
npm run build
pm2 start npm --name sheerid-diagnostics -- start -- -H 127.0.0.1 -p 3000
```

### 3. 绑定 Cloudflare 域名（二选一）

- **方案 A（推荐）：Cloudflare Tunnel (`cloudflared`)**
  无需开放服务器端口、无需配置 Nginx 与 SSL 证书，直接在 Cloudflare Zero Trust -> Networks -> Tunnels 中将你的子域名（如 `sheerid.example.com`）转发至 `http://127.0.0.1:3000`。
- **方案 B：Nginx / Caddy 反向代理 + Cloudflare DNS（开启代理小黄云）**
  将域名 A 记录指向服务器 IP，Nginx 反代到 `http://127.0.0.1:3000`，Cloudflare SSL/TLS 建议使用 `Full (strict)`（配合 CF Origin Certificate）。

> **注意**：若在 Cloudflare 配置了全站缓存规则（Cache Everything），请为 `/api/*` 添加 **Bypass Cache** 规则，避免缓存实时查询接口响应。

## 一键部署到 Vercel（可选）

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fzhehenmiao%2Fsheerid-diagnostics)

或者手动导入：
1. 登录 [Vercel](https://vercel.com/) -> **Add New Project** -> 导入 `zhehenmiao/sheerid-diagnostics` 仓库。
2. 框架预设自动识别为 **Next.js**，无需额外环境变量，直接点击 **Deploy** 即可上线。
