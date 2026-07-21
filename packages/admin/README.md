# @albaz/admin

未来的 Albaz 博客管理端包。目前只有 Vite library 构建骨架，尚不能用于管理博客。

[返回项目首页](../../README.md)

## 当前状态

唯一导出是用于验证包骨架的占位函数：

```ts
import { squared } from '@albaz/admin'

squared(3) // 9
```

`squared()` 不是计划中的正式管理 API。当前包没有 UI、文章写入、存储适配、认证或与 frontend/CLI 的集成。

## 仓库开发

```sh
pnpm --filter @albaz/admin typecheck
pnpm --filter @albaz/admin test
pnpm --filter @albaz/admin build
```

`test` 当前允许 0 项用例通过；`dev` 是 Vite library watch build，而不是管理端开发服务器。
