# @albaz/schema

Albaz 的共享运行时契约。CLI 和 frontend 都通过本包的 Zod schema 校验配置、文章索引和正文数据；它不只是 TypeScript 类型包。

[返回项目首页](../../README.md)

## 安装

```sh
pnpm add @albaz/schema
```

## API

| 导出 | 用途 |
| --- | --- |
| `DevConfig` | 开发期本地数据目录 |
| `BlogConfig` | 博客标题与数据端点 |
| `Config` | 完整 Albaz 配置 |
| `RuntimeConfigV1` | 浏览器读取的版本化 runtime config |
| `RUNTIME_CONFIG_PATH` | 固定资源路径 `@albaz/runtime.json` |
| `PostMeta` | 文章文件、标题、摘要、日期与标签 |
| `PostIndex` | manifest 中的文章元数据数组 |
| `PostContent` | frontend 拉取纯文本后使用的正文对象 |

每个 schema 都有同名 TypeScript 类型：

```ts
import { Config, PostIndex, type PostMeta } from '@albaz/schema'

const config = Config.parse({})
const index = PostIndex.parse(input)
const firstPost: PostMeta | undefined = index.posts[0]
```

`Config.parse({})` 会补齐当前默认配置；`createdAt` 和 `updatedAt` 会转换成 `Date`。`PostMeta` 的字段目前全部必填，manifest 尚无协议版本字段。

## 仓库开发

```sh
pnpm --filter @albaz/schema typecheck
pnpm --filter @albaz/schema test
pnpm --filter @albaz/schema build
```

`dev` 脚本是 Vite library watch build，不会启动 HTTP 服务。
