# @albaz/frontend

Albaz 的默认 Vue renderer。这个包发布可直接部署的静态站点，不是 Vue 组件库，也不提供 Node.js API。

[返回项目首页](../../README.md)

## 静态资源契约

发布包只包含 Vite 生成的 `dist/`，并通过资源子路径暴露入口：

```text
@albaz/frontend/prebuilt → dist/index.html
```

CLI 从消费项目的依赖树解析该入口，再使用其所在目录进行 preview 或 export。使用 prebuilt 模式的项目必须直接声明本包：

```sh
pnpm add -D @albaz/cli @albaz/frontend vite
```

## 运行时

frontend 会：

1. 请求并校验 `./@albaz/runtime.json`；
2. 请求并解析 `{dataEndpoint}/@albaz/index.json`；
3. 把 `post.route.path` 接在 `/post` 后生成文章路由，再按相对于 `dataEndpoint` 的 `post.content.path` 请求正文；
4. 按 manifest 声明的 `post.content.mediaType` 渲染 Markdown 或 HTML。

manifest v1 包含博客标题，以及稳定的文章 `id`、路由描述和正文描述。例如 `route.path: "notes/hello"` 对应 `#/post/notes/hello`，它可以与 `content.path` 完全不同。frontend 也会把旧版 `{ posts: [{ file, ... }] }` manifest 适配成相同的内部模型：`file` 同时成为 `id`、`route.path` 和 `content.path`；兼容期间，旧版博客标题来自 runtime config 的 `legacyBlogTitle`。

Markdown 使用 Unified、Remark 和 Rehype 转换。HTML 与转换结果当前直接进入 `v-html`，因此本包假设数据源可信，不适合直接渲染不可信投稿。

runtime config 必须符合 `RuntimeConfigV1`。配置加载完成后 frontend 才创建 Fetcher、PostStore 和 Vue 应用；加载失败会在挂载节点中显示启动错误。

## 仓库开发

frontend 使用标准 Vite build；CLI 只用于带本地数据的 dev/preview：

```sh
pnpm --filter @albaz/frontend dev
pnpm --filter @albaz/frontend typecheck
pnpm --filter @albaz/frontend test
pnpm --filter @albaz/frontend build
```

`dev` 默认读取 `fixtures/blog-data` 中的 manifest v1 与 Markdown 示例，因此克隆仓库并安装依赖后即可启动，不需要额外准备博客配置。fixture 只用于仓库开发；发布包的 `files` 白名单仅包含 `dist`，不会将其发布。

需要使用自己的数据时，可直接调用包内 CLI 并覆盖数据目录：

```sh
pnpm --filter @albaz/frontend albaz dev --data-dir /path/to/blog-data
```
