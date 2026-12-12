# @albaz/admin-frontend

Albaz 的本地管理 SPA，基于 Vue 3、Vue Router 与 Vite。与公开 frontend 共用 `@albaz/frontend-shared` 的 Markdown 渲染和基础样式，但独立管理可编辑状态。

## 使用

```sh
albaz admin
```

打开命令输出的本地 URL。会话 token 从 URL fragment 读取，保存在标签页的 sessionStorage 中，随后从地址栏清除。管理页面和 API 由同一 loopback 服务提供。

管理界面支持中文和英文，默认按浏览器的语言偏好选择，未匹配时使用英文。可在顶部手动切换，当前草稿不会受影响，语言选择会保存在浏览器中。文章内容与服务端诊断细节保留原文。

支持文章列表、搜索、标签/同步状态筛选、排序、新建、正文和元数据编辑、源码/预览/分屏模式及移除文章引用。保存使用读取时 revision；发生冲突时保留草稿并允许查看最新版本。HTML 与 Markdown 预览使用隔离 iframe；不加载本地附件和外部资源。

「概览」展示文章数量、配置的线上地址和本地数据校验结果。外部修改过或未初始化 revision 的可读正文可勾选后同步；确认只更新本地清单，不会提交或推送。缺失、不可读的正文等问题保留在校验列表中。

编辑链接与展示端使用相同的 `#/post/<route.path>` 路径，HTTP API 仍通过稳定 ID 操作。保存路由变更后，编辑器会切换到新的地址。编辑已有文章默认打开「正文」，新建默认打开「元数据」。切换标签页保留同一份草稿；字段校验失败时会切回「元数据」。已有正文路径以只读文本显示。分屏模式下，源码和预览按各自的滚动进度双向联动。

有 Git 仓库时，顶栏的「保存选项」可将主按钮切换为「保存并提交」，并可选择是否在提交前输入自定义说明。偏好按博客保存在当前浏览器中，默认保存行为取自项目的 `git.autoCommit`。`Ctrl/Cmd+S`、菜单里的「仅保存」和移除文章引用都只写本地数据。文章「历史」可将某次提交与磁盘上的已保存版本比较，不读编辑器草稿。

侧栏「版本」提供博客的待提交文件、差异预览及提交历史。提交范围是当前清单及上次提交的清单涉及的内容文件，还有清单本身；其他文件不纳入提交。若博客文件已暂存，请先在 Git 中处理。提交前会重新检查差异；提交不会推送、发布或自动同步正文的 revision。

待提交、历史/线上对比、编辑冲突和移动正文预览共用逐行 diff。绿色 `+` 为新增，红色 `−` 为删除，两列行号分别对应改动前后。默认显示改动前后各三行上下文，其余未变内容可以按段展开或收起。

文章列表中的「本地正文」检查磁盘正文是否与本地清单记录的 revision 一致。配置线上数据地址后，「线上部署」列独立对比线上清单。Git 历史显示远端发布分支的 HEAD；未配置 Git 发布目标时查询当前分支的 upstream。HEAD 只说明远端 Git 的位置，不能确认网站已经部署。如果该提交不在当前列表里，历史仍会在顶部显示远端分支和哈希。部署对比、Git 历史、远端 HEAD 和文章版本对比在当前浏览器会话中复用；切换页面或标签不会重新查询。点对应视图的「刷新」会重新查询，刷新文章历史也会清空该文章已缓存的版本对比。待提交计划和编辑时读取的本地数据不使用此缓存。

## 开发

安装 workspace 依赖后就能直接从源码启动，不需要先构建：

```sh
pnpm dev:admin
pnpm dev:admin --data-dir /path/to/blog-data
pnpm dev:admin --config /path/to/albaz.config.yaml
```

Vue 和 CSS 改动走 Vite HMR；后端源码或项目配置改动会自动重启服务。启动时打开输出的 URL 一次，之后原标签页会自动重新加载，并沿用同一次开发会话的 token 和端口，无须再粘贴 token。退出 `pnpm dev:admin` 后再启动会生成新 token。后端重启会刷新页面，改后端前请先保存草稿。

`pnpm dev:admin` 和包级 `pnpm --filter @albaz/admin-frontend dev` 与展示端共用仓库根配置，默认使用同一份 fixture（编辑会实际写入该目录，请使用临时副本进行写入测试）。要直接读取博客项目目录自己的配置，可在那里运行 `albaz admin`，或用 `node /path/to/albaz/scripts/dev.mjs admin` 从 Albaz 源码启动并启用自动重启。`albaz admin --dev` 本身只启用 Vite middleware/HMR。

```sh
pnpm --filter @albaz/admin-frontend typecheck
pnpm --filter @albaz/admin-frontend test
pnpm --filter @albaz/admin-frontend exec playwright install chromium
pnpm test:e2e
```

运行 E2E 前先执行 `pnpm build`。E2E 覆盖构建后的 CLI 和管理页面，也会验证开发服务重启后的浏览器重连。每个测试复制 fixture 到临时目录；可以设置 `ALBAZ_CHROMIUM_PATH` 使用已安装的 Chromium/Chrome。

概览中的「博客设置」可修改标题和页脚 HTML，支持隔离预览。保存只更新本地清单，留空会移除页脚。

文章列表的「与线上不同」可打开正文与元数据的线上对比。配置 `deployment.using: git` 后，「版本 → 发布」可审阅目标分支和提交，再确认推送。Git 推送结果与线上部署确认分别显示，也可选择等待网站生效。

已有文章的「元数据 → 移动正文文件」可审阅新路径和受影响的 Markdown 链接，确认后移动。公开地址和文章 ID 不变；移动只写本地数据。
