# @albaz/schema

Albaz 的共享运行时契约。本包定义 CLI/frontend 之间的 runtime config，以及数据源/frontend 之间的版本化 manifest；CLI 生成并校验前者，frontend 校验两者。它不只是 TypeScript 类型包。

项目文件 `albaz.config.*` 只由 CLI 使用，其 schema 归属于 `@albaz/cli`，不属于跨包协议。

[返回项目首页](../../README.md)

## 安装

```sh
pnpm add @albaz/schema
```

## API

| 导出 | 用途 |
| --- | --- |
| `RuntimeConfigV1` | 浏览器读取的版本化 runtime config |
| `RUNTIME_CONFIG_PATH` | 固定资源路径 `@albaz/runtime.json` |
| `ManifestV1` | manifest v1 的 wire schema，日期字段保持 ISO 字符串 |
| `MANIFEST_VERSION` | 当前 manifest 版本 `1` |
| `MANIFEST_PATH` | 固定 manifest 路径 `@albaz/index.json` |
| `ManifestPostV1` | 管理工具读写的 v1 wire 文章 schema，日期为字符串 |
| `BlogManifest` | frontend 使用的 normalized manifest，日期为 `Date` |
| `PostMeta` | normalized 文章元数据、路由与正文引用 |
| `PostRoute` | 相对于 frontend `/post` 路由的文章路径 |
| `PostContentReference` | 正文相对路径和 MIME 类型 |
| `parseManifest` | 解析 v1，或将无版本旧 manifest 迁移到 normalized model |

每个 schema 都有同名 TypeScript 类型：

```ts
import { RuntimeConfigV1, parseManifest, type PostMeta } from '@albaz/schema'

const runtimeConfig = RuntimeConfigV1.parse(runtimeInput)
const { sourceVersion, manifest } = parseManifest(manifestInput, {
  legacyBlogTitle: runtimeConfig.legacyBlogTitle,
})
const firstPost: PostMeta | undefined = manifest.posts[0]
```

`ManifestV1` 的 `createdAt` 和 `updatedAt` 必须是包含时区的 ISO 日期时间。`parseManifest` 会将它们转换成 `Date`，并返回来源版本。

每篇文章具有独立的稳定 `id`、`route.path` 与 `content.path`。`route.path` 是相对于 frontend `/post` 路由的路径，`content.path` 是相对于 runtime config `dataEndpoint` 的正文路径。`id`、`route.path` 和 `content.path` 在整个 manifest 内必须各自唯一；两个 path 都必须是安全的相对 POSIX 分段路径，不能包含空段、`.`、`..`、反斜杠、首尾斜杠、query、hash 或控制字符。正文类型目前为 `text/markdown` 或 `text/html`。

manifest v1 的根对象、`blog`、文章、`route` 与 `content` 都允许扩展字段；`ManifestV1.parse()` 和 `parseManifest()` 会保留这些未知字段，同时继续校验所有已知字段。normalized manifest 仍会移除协议字段 `version`。

无 `version` 的旧 `{ posts: [{ file, ... }] }` 数据仍可解析：`file` 会同时映射到 `id`、`route.path` 和 `content.path`，扩展名推导正文类型。因此 legacy URL 仍包含文件扩展名，例如 `file: "hello.md"` 对应 `#/post/hello.md`。旧格式只接受 `.md` 与 `.html`；显式出现未知 `version` 时会直接抛出 `UnsupportedManifestVersionError`，不会回退为旧格式。

## 仓库开发

```sh
pnpm --filter @albaz/schema typecheck
pnpm --filter @albaz/schema test
pnpm --filter @albaz/schema build
```

`dev` 脚本是 Vite library watch build，不会启动 HTTP 服务。
