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
2. 请求并解析 `{dataEndpoint}/@albaz/index.json`，若设置了 `blog.favicon`，用它替换默认的 Albaz 图标；
3. 把 `post.route.path` 接在 `/post` 后生成文章路由；
4. 按 manifest 声明的 `post.content.mediaType` 加载并渲染 Markdown、HTML 或 Typst 正文；
5. 在每个页面内容下方渲染可选的 `blog.footer.html`。

manifest v1 包含博客标题、可选的 HTML 页脚，以及稳定的文章 `id`、路由描述和正文描述。例如 `route.path: "notes/hello"` 对应 `#/post/notes/hello`，它可以与 `content.path` 完全不同。frontend 只接受显式 `version: 1`，不再适配无版本 `{ posts: [{ file, ... }] }` 数据。

文章列表的「筛选」默认折叠。展开后可以搜索标题、摘要、路径或标签，也可以选取多个已有标签；文章须同时包含所有选中的标签。收起不会清除筛选，目录页仅筛选当前目录内的文章。

Markdown 使用 Unified、Remark 和 Rehype 转换。HTML 正文、Markdown 转换结果和 `blog.footer.html` 当前都直接进入 `v-html`，因此本包假设数据源可信，不适合直接渲染不可信投稿或页脚配置。

Markdown 中的相对链接以当前文章的 `content.path` 所在目录为基准。链接规范化后若与另一篇文章的 `content.path` 完全匹配，frontend 会将其转换为目标文章的 hash-router URL；其余相对链接和所有图片 URL 则指向 `dataEndpoint` 下的静态资源。这样 `[下一篇](../notes/next.md)` 在编辑器中仍可直接跳转，而文章可独立修改 `route.path`。外部 URL 和根相对 URL 保持原样。

标题会生成稳定的 fragment id；`[本节](#heading)` 会被改写为当前文章的 router URL，并在异步正文渲染完成后滚动到目标标题。文章间链接也可携带 fragment，例如 `[安装](../guides/albaz.md#安装)`。

runtime config 必须符合 `RuntimeConfigV1`。配置加载完成后 frontend 才创建 Fetcher、PostStore 和 Vue 应用；加载失败会在挂载节点中显示启动错误。

Typst 默认从站点同源的 `@albaz/typst/<content.path>.json` 读取预编译 HTML；若索引声明了正文 revision，产物必须与其一致。浏览器模式改为按需启动 Worker，从 `dataEndpoint` 读取源码、导入文件和额外字体，编译成分页 SVG。不需要跨源隔离响应头；远程数据仍须允许 CORS。两种模式不会自动互相回退，参见[项目配置](../../README.md#typst-文章)。

打开浏览器渲染的 Typst 文章时，编译器、渲染器、字体、正文、`content.dependencies` 声明的文件和 `content.typst.packages` 中的外部包会并行加载。进度条分别显示各项进度，不估算总耗时。未声明或预加载失败的文件和包在编译时按需读取。

文章上方的 A− / A+ 可调节正文字号，点击百分比恢复默认，浏览器会记住字号。Typst SVG 按默认 11pt 对应站点 1em 显示，窄屏可横向滚动或选择「适宽」。

## 仓库开发

frontend 使用标准 Vite build；CLI 只用于带本地数据的 dev/preview：

```sh
pnpm dev:frontend
pnpm --filter @albaz/frontend typecheck
pnpm --filter @albaz/frontend test
pnpm --filter @albaz/frontend build
```

从仓库根运行 `pnpm dev:frontend`，或使用包级 `pnpm --filter @albaz/frontend dev`。两者都直接运行 CLI 源码，以 `packages/frontend` 为 Vite root，从仓库根配置读取 `fixtures/blog-data`。fixture 只用于仓库开发，不随发布包分发。

需要使用自己的数据时，从仓库根运行：

```sh
pnpm dev:frontend --data-dir /path/to/blog-data
```
