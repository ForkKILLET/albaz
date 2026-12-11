# @albaz/admin-frontend

Albaz 的本地管理 SPA，基于 Vue 3、Vue Router 与 Vite。与公开 frontend 共用 `@albaz/frontend-shared` 的 Markdown 渲染和基础样式，但独立管理可编辑状态。

## 使用

```sh
albaz admin
```

打开命令输出的本地 URL。会话 token 从 URL fragment 读取，保存在标签页的 sessionStorage 中，随后从地址栏清除。管理页面和 API 由同一 loopback 服务提供。

首版支持文章列表、搜索、标签/同步状态筛选、排序、新建、metadata/正文编辑、源码/预览/分屏模式、移除文章引用及可选 Git 自动提交。保存使用读取时 revision；发生冲突时保留草稿并允许查看最新版本。HTML 与 Markdown 预览使用隔离 iframe；不加载本地附件和外部资源。

## 开发

从仓库根目录执行 `pnpm build` 后：

```sh
pnpm --filter @albaz/admin-frontend dev
albaz admin --dev --data-dir /path/to/blog-data
```

dev 使用 Vite middleware 与本地 HTTP API，默认包级脚本使用展示端 fixture（编辑会实际写入这个目录，请使用临时副本进行写入测试）。在真实项目目录可直接执行 `albaz admin`。

```sh
pnpm --filter @albaz/admin-frontend typecheck
pnpm --filter @albaz/admin-frontend test
pnpm --filter @albaz/admin-frontend exec playwright install chromium
pnpm --filter @albaz/admin-frontend test:e2e
```

E2E 使用构建后的 CLI 和管理页面，每个测试复制 fixture 到临时目录；可以设置 `ALBAZ_CHROMIUM_PATH` 使用已安装的 Chromium/Chrome。

后续阶段：博客 metadata 设置、正文移动、校验和同步操作、Git 历史与部署比较、发布工作流。
