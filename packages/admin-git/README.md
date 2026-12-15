# @albaz/admin-git

Albaz 的 Git adapter。实现 `VersionControlAdapter`：本地 Git 工作区状态、选择性提交、按稳定 ID 读取文章历史和固定版本 `BlogReader`，不依赖 CLI 或 UI。

```ts
import { GitAdapter } from '@albaz/admin-git'
const git = await GitAdapter.open('./data')
const status = await git.status()
const reader = await git.reader('HEAD')
```

错误使用 `GitAdapterError`，包含稳定的 `code`。Git 凭证、用户身份和 hooks 沿用本机 Git 配置。

工作区提交计划还包含数据目录各层的 `.gitignore`。可用 `commitRepositoryFile` 单独提交已审阅的规则文件。单篇文章和博客设置的提交不会附带这些更改。

`withGitCommit(repository, git, message, sync?)` 包装 repository 的写入事务，在实际写入前检查受影响的 Git 路径，写入后核对 revision 并只提交相应文件。CLI 与 HTTP 管理服务共用此实现；Git 提交失败由 `GitCommitError` 报告已完成的数据修改，不回滚事务。

`prepareBlogCommit` 和 `preparePostCommit` 从 HEAD 和暂存区各生成一份清单，仅替换 `blog` 或指定 ID 的文章。审阅时可明确选择该部分的暂存版或磁盘版；未选择版本、单独提交后会产生重复路径等情况会拒绝提交。其他文章和设置的已暂存、未暂存修改互不影响。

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
