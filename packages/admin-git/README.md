# @albaz/admin-git

Albaz 的 Git adapter。实现 `VersionControlAdapter`：本地 Git 工作区状态、选择性提交、按稳定 ID 读取文章历史和固定版本 `BlogReader`，不依赖 CLI 或 UI。

```ts
import { GitAdapter } from '@albaz/admin-git'
const git = await GitAdapter.open('./data')
const status = await git.status()
const reader = await git.reader('HEAD')
```

错误使用 `GitAdapterError`，包含稳定的 `code`。Git 凭证、用户身份和 hooks 沿用本机 Git 配置。

`GitPublishAdapter` 实现独立的 `PublishAdapter<GitPublishPlan>` 能力：

```ts
import { GitPublishAdapter } from '@albaz/admin-git'

const publisher = new GitPublishAdapter(git, { remote: 'origin', branch: 'main' })
const plan = await publisher.plan()
// 上层 workflow 校验本地数据与 plan.reader 指向的固定快照，再执行：
const result = await publisher.publish(plan)
```

省略目标配置时使用当前分支的 upstream。计划会读取真实远端分支并获取所需对象，拒绝落后或分叉。执行时重新检查目标、HEAD 和远端版本，只 push 指定 commit 到一个分支；不强推、不触发额外 tag 或子模块推送。第一版要求远端只有一个相同的 fetch/push URL。数据检查、HTTP 部署确认和 CLI 格式化均在包外执行。

仓库开发：`pnpm --filter @albaz/admin-git typecheck`、`test`、`build`。
