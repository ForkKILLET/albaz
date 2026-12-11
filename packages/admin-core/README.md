# @albaz/admin-core

Albaz 管理端的 Node.js 核心库。它负责 manifest 与正文的校验、revision、领域命令和安全文件写入，也定义外部能力契约并提供基础数据访问实现；不依赖 CLI、Vue、Git 或 HTTP 服务。

## Adapter 能力契约

Adapter 是外部系统交互实现的架构角色，不是统一的插件类型。`repository.ts` 定义 `BlogReader` 与 `BlogRepository`；`adapters.ts` 定义 `VersionControlAdapter` 与 `PublishAdapter`。前者管理版本，后者规划并发布固定快照。适配实现可同时提供多个能力，不需要共同父接口、注册中心或动态加载。Filesystem 与 HTTP 数据读取实现在 `src/adapters/`，Git 实现在独立的 `@albaz/admin-git`。业务流程组合这些能力，用户配置按数据访问、Git 和部署场景组织。

第一版接口可以打开本地数据目录、读取 snapshot/文章正文、执行完整性检查，以及修改博客标题和文章。它面向可信的本地数据源；目前没有远程 repository、认证、Git 命令或 UI。

浏览器端可以通过 type-only 入口 `@albaz/admin-core/models` 使用 snapshot、mutation 等响应类型，无需导入 Node 运行时模块。

[返回项目首页](../../README.md)

## 当前接口

```ts
import { openFileSystemAdmin } from '@albaz/admin-core'

const admin = await openFileSystemAdmin({ dataDir: '/path/to/blog-data' })
const snapshot = await admin.getSnapshot()
const post = await admin.getPost('stable-post-id')
const report = await admin.validate()
const status = await admin.getContentStatus()
```

写入必须携带最近一次读取到的 revision：

```ts
const created = await admin.createPost({
  expectedManifestRevision: snapshot.revision,
  title: 'Hello',
  summary: '',
  tags: ['albaz'],
  routePath: 'notes/hello',
  content: {
    path: 'content/hello.md',
    mediaType: 'text/markdown',
    text: '# Hello\n',
  },
})

const current = await admin.getPost(created.id)
await admin.updatePost({
  id: created.id,
  expected: {
    manifestRevision: current.manifestRevision,
    contentRevision: current.content.revision,
  },
  patch: {
    routePath: 'writing/hello',
    content: { text: '# Updated\n' },
  },
})

const beforeSync = await admin.getSnapshot()
await admin.syncContent({
  expectedManifestRevision: beforeSync.revision,
})
```

- revision 是 manifest 或正文原始字节的 SHA-256；
- `content.revision` 持久化管理端最后确认的正文 hash；新建和正文更新会自动写入；
- `getContentStatus()` 比较持久化 revision 与文件实际 revision，区分 clean、未初始化、外部修改和读取失败；
- `syncContent()` 可同步全部文章或指定 `ids`。首次初始化 revision 不改变 `updatedAt`，确认外部修改时才更新时间；无变化时不写 manifest；
- `getPost()` 按完整稳定 `id` 查询，不从路由或正文路径推导；
- validation 会检查 manifest v1、正文存在性、普通文件类型、可读性、空正文、符号链接越界，以及缺失或不匹配的正文 revision；revision 问题当前作为 warning 报告；
- Markdown 的 inline link 和 reference link 使用 `@albaz/schema` 的共享规则相对 `content.path` 解析。指向已有文章 `content.path` 的链接有效；无法解析或越出数据根的相对链接，以及指向不存在的 `.md`、`.markdown`、`.htm`、`.html` 目标，会作为 warning 报告。图片和其他扩展名按静态资源处理，不要求出现在 manifest；
- 数据根目录会先 canonicalize，因此可以通过指向真实数据目录的符号链接打开。
- `updateBlog()` 可独立修改标题、设置可信 HTML 页脚或用 `footer: null` 移除页脚；它与 `createPost()`、`updatePost()`、`removePost()` 都使用乐观并发，revision 过期时抛出结构化的 `RevisionConflictError`；
- ID 和时间由 core 生成，也可在测试中注入；更新会保持 manifest 根、blog、post、route 和 content 的未知扩展字段；
- `route.path` 可独立更新，正文移动使用独立命令；移除文章只移除 manifest 项并返回 `retainedContentPath`，不会删除正文；
- mutation 返回 `changes`，只列出实际创建、修改或删除的相对路径。admin-git 可包装 repository 并返回额外的 `gitCommit`，admin-core 自身不读取 Git 状态、不暂存也不提交；
- 写入在 `@albaz/.admin.lock` 下串行化，以 manifest 最后替换作为 commit marker。`@albaz/.transactions` 保存短暂事务记录，进程中断后会在下次打开时保守恢复；遇到无法判定的外部修改会拒绝覆盖并抛出 `TransactionRecoveryError`；
- 普通只读打开不会创建锁或事务文件。所有写入/恢复测试只使用临时目录，真实数据回归严格只读。

`updatePost()` 的 `content` patch 不接受新路径。正文移动使用 `planPostContentMove(id, destinationPath)` 和 `movePostContent(plan)`，以 manifest 和所有扫描过的 Markdown 正文 revision 作为并发条件。移动与链接重写通过多文件事务执行，保留 ID、route 和时间戳，并返回包含删除路径的 change set。目标必须不存在；HTML 暂只支持同目录改名。Markdown 只替换链接目标 token，不重新序列化正文；附件文件本身不会移动。

`BlogReader` 定义只读 manifest 和正文接口；`HttpBlogReader` 读取线上 HTTP 数据，`discoverDataEndpoint` 从线上 runtime config 解析实际端点。`compareBlogs(local, remote, { verify })` 按 ID 比较 metadata 和本地实际正文 hash，`comparePost(local, remote, id)` 读取两端实际正文供 diff 使用。快速比较与实际正文验证的区别由 `remoteRevisionSource` 标明；网络失败不能解释为未发布。

`preparePublication(admin, adapter)` 检查本地数据与待发布快照的一致性，`createPublicationCheck(reader, resolveEndpoint)` 和 `waitForPublication()` 用于查询固定快照是否已在线生效。CLI 与 admin-server 共用这些流程，由所选 adapter 执行真正发布。

## 仓库开发

```sh
pnpm --filter @albaz/admin-core typecheck
pnpm --filter @albaz/admin-core test
pnpm --filter @albaz/admin-core build
```
