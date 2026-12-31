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

## 一键部署到 Vercel

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fzhehenmiao%2Fsheerid-diagnostics)

或者手动导入：
1. 登录 [Vercel](https://vercel.com/) -> **Add New Project** -> 导入 `zhehenmiao/sheerid-diagnostics` 仓库。
2. 框架预设自动识别为 **Next.js**，无需额外环境变量，直接点击 **Deploy** 即可上线。
