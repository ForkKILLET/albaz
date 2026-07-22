# @albaz/admin-core

Albaz 管理端的 Node.js 核心库。它将负责 manifest 与正文的校验、revision、领域命令和安全文件写入，不包含 HTTP、CLI、Vue 或 Git 操作。

当前包正在实现第一版管理接口；尚不应直接用于写入生产数据。

[返回项目首页](../../README.md)

## 仓库开发

```sh
pnpm --filter @albaz/admin-core typecheck
pnpm --filter @albaz/admin-core test
pnpm --filter @albaz/admin-core build
```
