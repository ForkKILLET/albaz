# @albaz/schema

Albaz 的共享运行时契约。本包定义 CLI/frontend 之间的 runtime config、数据源/frontend 之间的版本化 manifest，以及 admin API 请求 schema。它不只是 TypeScript 类型包。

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
| `ManifestRelativePath` | `route.path` 与 `content.path` 共用的安全相对 POSIX 路径 schema |
| `BlogInfo` / `BlogFooter` | 博客 metadata 与可选的可信 HTML 页脚 |
| `BlogManifest` | frontend 使用的 normalized manifest，日期为 `Date` |
| `PostMeta` | normalized 文章元数据、路由与正文引用 |
| `PostRoute` | 相对于 frontend `/post` 路由的文章路径 |
| `ContentRevision` | 可持久化的 SHA-256 正文 revision |
| `PostContentReference` | 正文相对路径、MIME 类型和可选 revision |
| `parseManifest` | 校验 manifest v1 并转换为 normalized model |
| `resolveContentLink` | 相对 `content.path` 解析正文内的标准链接，并查找目标文章 |
| `ResolvedContentLink` / `ContentLinkPost` | 正文链接解析结果与所需的最小文章结构 |
| `AdminUpdateBlog` / `AdminCreatePost` / `AdminUpdatePost` 等 | [管理 API](../admin-server) 的写入请求 schema 与类型 |
| `AdminCapabilities` / `AdminApiError` | 管理服务能力与错误响应类型 |

每个 schema 都有同名 TypeScript 类型：

```ts
import { RuntimeConfigV1, parseManifest, type PostMeta } from '@albaz/schema'

const runtimeConfig = RuntimeConfigV1.parse(runtimeInput)
const { sourceVersion, manifest } = parseManifest(manifestInput)
const firstPost: PostMeta | undefined = manifest.posts[0]
```

`ManifestV1` 的 `createdAt` 和 `updatedAt` 必须是包含时区的 ISO 日期时间。`parseManifest` 会将它们转换成 `Date`，并返回来源版本。

每篇文章具有独立的稳定 `id`、`route.path` 与 `content.path`。`route.path` 是相对于 frontend `/post` 路由的路径，`content.path` 是相对于 runtime config `dataEndpoint` 的正文路径。`content.revision` 是可选的 `sha256:<64 hex>`，记录管理端最后确认的正文原始字节；缺失表示尚未初始化。`id`、`route.path` 和 `content.path` 在整个 manifest 内必须各自唯一；两个 path 都必须是安全的相对 POSIX 分段路径，不能包含空段、`.`、`..`、反斜杠、首尾斜杠、query、hash 或控制字符。正文类型目前为 `text/markdown` 或 `text/html`。

`blog.favicon` 是可选的网站图标地址，支持数据目录相对路径（`images/favicon.svg`）、站点根路径（`/favicon.ico`）或完整的 HTTP(S) URL。文件路径使用原始文件名，不需要 URL 编码。

`blog.footer` 可选；存在时必须包含字符串 `html`，用于全站声明、备案信息等可信 HTML。schema 只验证结构，不清理 HTML。

正文链接使用普通相对 URL，并以来源文章所在的 `content.path` 目录为基准。`resolveContentLink()` 会规范化 `.`、`..` 与 percent-encoding，并通过调用者传入的 `content.path` 索引识别目标文章；它只返回协议无关的解析结果，frontend 决定生成 route URL 还是静态资源 URL，管理端则可用同一结果做校验。外部 URL、根相对 URL 和同页 fragment 会被单独分类。

manifest v1 的根对象、`blog`、`blog.footer`、文章、`route` 与 `content` 都允许扩展字段；`ManifestV1.parse()` 和 `parseManifest()` 会保留这些未知字段，同时继续校验所有已知字段。normalized manifest 仍会移除协议字段 `version`。

`parseManifest()` 只接受显式 `version: 1`；缺少版本或使用未知版本都会抛出 `UnsupportedManifestVersionError`。旧 `{ posts: [{ file, ... }] }` 结构不再提供运行时适配。

## 仓库开发

```sh
pnpm --filter @albaz/schema typecheck
pnpm --filter @albaz/schema test
pnpm --filter @albaz/schema build
```

`dev` 脚本是 Vite library watch build，不会启动 HTTP 服务。
