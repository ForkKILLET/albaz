# @albaz/admin-git

Albaz 的 Git adapter。实现本地 Git 工作区状态、选择性提交、历史读取和固定版本 `BlogReader`，不依赖 CLI 或 UI。

```ts
import { GitAdapter } from '@albaz/admin-git'
const git = await GitAdapter.open('./data')
const status = await git.status()
const reader = await git.reader('HEAD')
```

错误使用 `GitAdapterError`，包含稳定的 `code`。Git 凭证、用户身份和 hooks 沿用本机 Git 配置。
