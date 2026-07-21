# @albaz/frontend

Albaz 的预构建 Vue 博客 SPA，以及供 CLI 定位静态产物的辅助模块。它不是对外提供 Vue 组件的组件库。

[返回项目首页](../../README.md)

## 发布内容

- `dist/`：可部署、可由 `albaz preview` 使用或由 `albaz export` 复制的静态站点；
- `lib/`：包的 JavaScript API；
- `src-lib/index.ts`：workspace 的 `@albaz/source` 条件入口。

唯一公开模块 API 是：

```ts
import { getDistDir } from '@albaz/frontend'

const distDir = getDistDir()
```

它返回包内 `dist/` 的绝对路径。

## 运行时

frontend 会：

1. 从 `window.__ALBAZ_BLOG_CONFIG__` 读取配置；
2. 请求 `{dataEndpoint}/@albaz/index.json`；
3. 根据 `post.file` 请求 Markdown 或 HTML 正文；
4. 在 hash 路由下显示文章，例如 `#/post/hello-world.md`。

Markdown 使用 Unified、Remark 和 Rehype 转换。HTML 与转换结果当前直接进入 `v-html`，因此本包假设数据源可信，不适合直接渲染不可信投稿。

## 与 CLI 配合

通常由脚手架或 CLI 安装本包：

```sh
pnpm add -D @albaz/cli @albaz/frontend vite
albaz preview --data-mode static
```

## 仓库开发

frontend 的仓库脚本直接调用已构建的 CLI，因此单独运行前先构建 CLI：

```sh
pnpm --filter @albaz/cli build
pnpm --filter @albaz/frontend typecheck
pnpm --filter @albaz/frontend test
pnpm --filter @albaz/frontend build
```

根级 `pnpm build` 已处理正确顺序。`pnpm --filter @albaz/frontend dev` 还需要可用的本地 Albaz 配置和数据目录；该仓库桥接脚本不属于发布包的公共 API。
