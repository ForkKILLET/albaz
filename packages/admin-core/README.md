# @albaz/admin-core

Albaz 管理端的 Node.js 核心库。它负责 manifest 与正文的校验、revision、领域命令和安全文件写入，不包含 HTTP、CLI、Vue 或 Git 操作。

当前只读接口可以打开本地数据目录、读取 snapshot/文章正文并执行完整性检查；写入接口仍在实现中，尚不应直接用于修改生产数据。

[返回项目首页](../../README.md)

## 当前接口

```ts
import { openFileSystemAdmin } from '@albaz/admin-core'

const admin = await openFileSystemAdmin({ dataDir: '/path/to/blog-data' })
const snapshot = await admin.getSnapshot()
const post = await admin.getPost('stable-post-id')
const report = await admin.validate()
```

- revision 是 manifest 或正文原始字节的 SHA-256；
- `getPost()` 按完整稳定 `id` 查询，不从路由或正文路径推导；
- validation 会检查 manifest v1、正文存在性、普通文件类型、可读性、空正文和符号链接越界；
- 数据根目录会先 canonicalize，因此可以通过指向真实数据目录的符号链接打开。

## 仓库开发

```sh
pnpm --filter @albaz/admin-core typecheck
pnpm --filter @albaz/admin-core test
pnpm --filter @albaz/admin-core build
```
