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
2. 请求 `{dataEndpoint}/@albaz/index.json`；
3. 根据 `post.file` 请求 Markdown 或 HTML 正文；
4. 在 hash 路由下显示文章，例如 `#/post/hello-world.md`。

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
