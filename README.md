# Albaz

Albaz 是一套以**分离**为设计核心的博客渲染和管理工具。它把博客数据、展示站点和管理工具拆成独立部分：静态 renderer 在浏览器运行时读取数据，更新文章不需要重新构建站点，也可以用不同 renderer 消费同一个数据源。

这种取舍也很明确：当前展示端是客户端渲染的 hash SPA，正文需要额外请求，因此首屏速度和 SEO 并不是它的优势。

> [!WARNING]
> Albaz 仍处于早期开发阶段。manifest v1、展示 CLI/frontend、脚手架以及本地 admin CLI、Git 管理、HTTP API 和第一版 Web 文章编辑界面已形成基础能力。

## 快速开始

运行环境：Node.js `^20.19.0 || >=22.12.0`。

创建一个使用预构建 frontend 的博客项目：

```sh
pnpm create albaz my-blog
cd my-blog
```

脚手架会询问博客名称，以及是否创建示例数据、安装依赖和立即预览。如果跳过了安装：

```sh
pnpm install
```

使用本地示例数据预览：

```sh
pnpm preview:static
```

默认地址是 <http://localhost:1801>。当前脚手架只有 `prebuilt` 模板。

## 工作方式

```text
albaz.config.*
       │
       ▼
@albaz/cli ── runtime.json ──> 静态 frontend
       │                         │
       ├─ static：挂载本地数据   ├─ GET /@albaz/index.json
       ├─ proxy：代理远程数据    └─ GET /{post.content.path}
       └─ direct：浏览器直连
```

frontend 启动时读取同源的 `./@albaz/runtime.json`，随后从其中的 `dataEndpoint` 获取 manifest 和正文。CLI 可以动态提供或在构建/导出时写入这份版本化配置，并可挂载本地目录、代理远程端点或让浏览器直接访问数据源。

## 配置

脚手架生成 `albaz.config.yaml`：

```yaml
data:
  endpoint: /data
  localDir: ./data
```

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `data.endpoint` | `./data` | 浏览器读取博客数据的基地址 |
| `data.localDir` | 无 | static 模式挂载的本地目录 |
| `typst.render` | `build` | Typst 正文的渲染方式：`build` 或 `browser` |
| `typst.fonts` | 无 | 浏览器模式额外加载的字体路径，相对于数据端点 |

项目配置只服务于 CLI，由 CLI 自己的 schema 校验；博客标题属于 manifest。static 和 proxy 模式会把 runtime config 中的数据地址设为同源 `/data/`，不会改写项目配置文件。

`albaz` 默认只在当前工作目录查找 `albaz.config.{ts,mts,cts,js,mjs,cjs,json,yaml,yml}`，不会沿父目录继续查找。可以使用 `-c, --config <file>` 手动指定配置文件；相对路径以及配置中的相对路径均以当前工作目录为基准。管理命令未显式传入 `--data-dir` 时使用 `data.localDir`，仍未配置时才回退到当前目录。

项目配置使用严格 schema，接受 `data` 和可选的 `deployment`、`git`、`typst`。已经移除的 `blog`、`dev` 字段不会被检测、转换或兼容，出现时会直接判为无效配置。博客标题始终来自 manifest v1 的 `blog.title`。

配置加载详情默认不输出。排查配置时可设置 `ALBAZ_DEBUG=1`；debug 日志写入 stderr，其中配置文件来源使用相对于当前项目根目录的路径。

编辑器和 pager 是本机用户偏好，与博客数据和项目部署方式无关，因此使用另一份配置 `$XDG_CONFIG_HOME/albaz/config.yaml`（未设置时为 `~/.config/albaz/config.yaml`）：

```yaml
editor: nvim
pager: less -FRX # 也可以设为 false
```

可用 `ALBAZ_USER_CONFIG` 指向其他用户配置。项目配置、用户偏好配置和 manifest 分开维护：`albaz.config.*` 描述当前项目如何接入数据，用户配置描述本机命令行工具，manifest 的 `blog` 才是随博客发布的 metadata。

## 数据格式

数据端点下必须存在 `@albaz/index.json`。manifest v1 示例：

```json
{
  "version": 1,
  "blog": {
    "title": "My Albaz Blog",
    "footer": {
      "html": "<p>© 2026 Example · <a href=\"https://beian.miit.gov.cn/\">备案信息</a></p>"
    }
  },
  "posts": [
    {
      "id": "hello-world",
      "route": {
        "path": "hello-world"
      },
      "title": "Hello World",
      "summary": "My first post in Albaz",
      "createdAt": "2026-07-22T00:00:00.000Z",
      "updatedAt": "2026-07-22T00:00:00.000Z",
      "tags": ["albaz"],
      "content": {
        "path": "hello-world.md",
        "mediaType": "text/markdown"
      }
    }
  ]
}
```

`blog.footer` 是可选的全站页脚配置，`html` 会显示在每个页面的内容下方，适合放置版权声明、备案链接等。它与 HTML 文章一样按可信内容直接渲染，不会进行 sanitization，不应写入不可信输入。

`id` 是由管理端生成的不可变 UUID，用作文章的稳定内部身份；`route.path` 是相对于 frontend `/post` 路由的路径，例如 `hello-world` 对应 `#/post/hello-world`；`content.path` 是相对于 `dataEndpoint` 的正文路径。`id`、`route.path` 和 `content.path` 必须各自唯一；日期必须是带时区的 ISO 8601 字符串。正文类型支持 `text/markdown`、`text/html` 和 `text/typst`。

manifest v1 各层对象允许扩展字段；schema 在校验已知字段的同时会保留这些未知字段，避免管理工具读写 manifest 时静默丢失扩展数据。

`content.dependencies` 可选，记录正文以外的本地文件，例如 `[{ "path": "images/cover.png", "source": "manual" }]`。路径相对于数据目录；`source` 是 `auto` 或 `manual`。依赖清单不影响正文 revision，也不限制预览时可读取的文件。

frontend 只接受显式 `version: 1` 的 manifest；缺少版本或使用未知版本都会报错。当前还没有从 frontmatter 自动生成索引或迁移旧 manifest 的命令。

### Markdown 链接

文章之间直接使用标准 Markdown 相对链接，不引入 Albaz 专有语法。相对路径以当前文章的 `content.path` 所在目录为基准；若规范化后的目标与另一篇文章的 `content.path` 完全匹配，frontend 会跳转到该文章的 `route.path`：

```md
[下一篇](../notes/next.md)
[安装说明](../guides/albaz.md#安装)
```

因此这些链接在 VS Code 等文件编辑器中也能按正文目录工作，同时不要求公开 route 与文件路径一致。同页 `#fragment` 会兼容 hash router，Markdown 标题会自动生成 fragment id。未匹配文章的相对链接以及所有图片链接按 `dataEndpoint` 下的静态资源处理；外部 URL 和根相对 URL 保持原样。

`albaz validate` 使用同一解析规则。无效或越出数据根的相对链接，以及指向不存在文章的 `.md`、`.markdown`、`.htm`、`.html`、`.typ` 链接会产生 warning；普通附件和图片目前不检查文件是否存在。

### Typst 文章

在 Admin 新建文章时选择 Typst，或运行 `albaz post create --interactive --media-type text/typst`。正文使用 `.typ`；Admin 的草稿预览可独立选择本机 HTML 或浏览器 SVG，不会先保存草稿。

- **`build`（默认）**：安装 Typst 0.15 或更新版本，并配置 `data.localDir`。`albaz dev` 按需编译；`albaz build` 和 `albaz export` 把 HTML 产物写入 `dist/@albaz/typst/`，随站点部署。正文或导入文件变更后要重新构建或导出；仅更新线上数据并不会重新编译。Typst 的 HTML 导出仍是实验特性。
- **`browser`**：设置 `typst.render: browser`。读者打开 Typst 文章时才加载 WASM 和内置字体（含简体中文），生成分页 SVG。部署不需要本机 Typst，但源文件、相对导入和图片都必须能从 `data.endpoint` 访问。可通过 `typst.fonts: [fonts/MyFont.otf]` 加载额外字体。系统字体和 `@local` 包不可用；使用这类本机依赖时，优先用构建模式。

## CLI

| 命令 | 当前行为 |
| --- | --- |
| `albaz dev` | 启动 Vite middleware 和数据服务；默认 `localhost:1800`、static 数据模式 |
| `albaz build` | 构建当前 Vite renderer，并生成 `@albaz/runtime.json` |
| `albaz preview` | 预览 vite、`./dist` 或 prebuilt frontend；默认 `localhost:1801`、direct 数据模式 |
| `albaz export` | 将 prebuilt frontend 复制到 `./dist` 并写入 runtime config |
| `albaz admin` | 启动本地管理界面与 HTTP API，默认 `localhost:1802` |
| `albaz completion bash\|zsh` | 生成 shell 补全脚本 |

`dev` 和 `preview` 支持三种数据模式：

- `static`：把 `--data-dir` 或 `data.localDir` 挂载到 `/data`；
- `proxy`：把 `/data` 代理到 `data.endpoint`；
- `direct`：保留配置端点，由浏览器直接请求，远程服务需要满足 CORS 等访问条件。

`preview --dist-mode` 支持 `vite`、`local`、`prebuilt` 和 `auto`；`auto` 按该顺序查找可用产物。

可以在 shell profile 中加载补全：

```sh
# zsh
eval "$(albaz completion zsh)"

# bash
eval "$(albaz completion bash)"
```

该命令只生成脚本，不会修改 profile。补全候选和描述来自当前 Commander 命令树，可覆盖嵌套子命令、选项和枚举值；post 参数会从当前项目读取文章 `route.path`，并显示文章标题。Zsh 按“命令、参数值、选项”分组，以对齐的 `候选 -- 描述` 逐行展示，并将短长选项合并为一行。Bash 因 `COMPREPLY` 限制只显示并插入候选值。

> [!CAUTION]
> `albaz export` 会替换 `dist` 中已有的普通文件和目录，但不会复制博客数据。部署时仍需确保 `data.endpoint` 可访问；`dist` 中已有的顶层隐藏文件不会被当前清理逻辑匹配。

## Workspace 包

| 包 | 职责 | 状态 |
| --- | --- | --- |
| [`@albaz/schema`](packages/schema) | runtime config、manifest v1 wire schema 与 normalized model | 可用 |
| [`@albaz/cli`](packages/cli) | 统一的展示工具链与本地管理命令 | 可用 |
| [`@albaz/frontend`](packages/frontend) | Vue 博客 SPA 与预构建 renderer 静态产物 | 可用 |
| [`@albaz/frontend-shared`](packages/frontend-shared) | 两端共享 Markdown 渲染与基础主题 | 可用 |
| [`create-albaz`](packages/create-albaz) | 生成 prebuilt 消费项目的交互式脚手架 | 可用，目前只有一个模板 |
| [`@albaz/admin-core`](packages/admin-core) | 管理端领域逻辑与本地事务存储 | 第一版本地读写 API 可用 |
| [`@albaz/admin-git`](packages/admin-git) | Git 版本管理、历史数据读取与发布 | 可用 |
| [`@albaz/admin-cli`](packages/admin-cli) | admin-core 的本地命令行与共享命令注册 | 第一版读写命令可用 |
| [`@albaz/admin-server`](packages/admin-server) | 面向管理界面的本地 HTTP API | v1 可用 |
| [`@albaz/admin-frontend`](packages/admin-frontend) | Vue 本地管理工作台 | 文章浏览及编辑可用 |

管理端依赖链是 `@albaz/cli → admin-cli / admin-server → admin-git / admin-core → schema`；CLI 和 frontend 也直接使用 schema。CLI 和 HTTP 服务共用领域命令、Git 提交及发布流程，但各自处理交互与协议。用户安装 `@albaz/cli` 后只需使用一个 `albaz` binary。prebuilt 模式从消费项目解析 frontend 的 `./prebuilt` 静态资源入口，因此 renderer 必须是项目的直接依赖；frontend 不再提供源码库入口。

admin-core 内部支持 snapshot、按稳定 `id` 读取正文、完整性校验、修改博客标题，以及文章创建、更新、移动和移除。snapshot 用于 revision 与并发控制，不作为公开 CLI 命令。写入使用 manifest/content SHA-256 revision 做乐观并发控制，并用数据目录锁、原子替换和事务日志处理中断恢复。移除文章只删 manifest 引用、保留正文；移动正文则同时维护 Markdown 引用。每次 mutation 返回精确的相对文件 `changes`，供上层选择性执行 Git 操作，core 自身不会调用 Git。

### 正文移动与部署比较

```sh
albaz post move notes/hello --to articles/hello.md --dry-run
albaz post move notes/hello --to articles/hello.md
albaz post --deployed --changed
albaz post diff notes/hello
albaz status --deployed --verify
```

部署查询可简写为 `albaz post -d` 与 `albaz status -d`；指定本地数据目录使用 `-D, --data-dir`。

移动保持 ID、公开路由和时间戳，重写受影响的 Markdown 链接并更新 revision。目标文件必须不存在；附件不随正文移动，HTML 和 Typst 仅支持同目录改名。

部署比较默认使用绝对 HTTP `data.endpoint`。如果 endpoint 是相对路径，可以配置 `deployment: { site: 'https://example.com/blog/' }` 以读取线上 runtime config，也可以使用 `--endpoint <url>` 直接指定数据端点。普通 `post` 不联网；`--deployed` 按稳定 ID 比较本地 metadata、实际正文 hash 与线上 manifest，`--verify` 下载正文检查实际 hash，`post diff` 展示线上到本地的具体差异。网络失败显示未知状态。部署比较不依赖 Git，也不会触发部署。

`albaz` 在顶层平铺这些管理能力：`status`、`sync`、`validate`、`blog`、`post`，没有额外的 `admin` 命名空间。直接编辑正文后，`status` 比较持久化 `content.revision` 与文件 hash，`sync` 确认全部变化，`post sync <route-path>` 只确认一篇；首次初始化不改 `updatedAt`，真实变化才更新时间。配置了本地数据目录时，build/export 会拒绝未同步内容，dev 只给出 warning。bare `blog` 显示博客 metadata 与文章统计；bare `post` 默认列出 title、summary、route、content、updatedAt 和 tags，可用 `-f, --fields title,summary,tags` 选择字段。`post get` 默认显示除 ID 外的全部文章 metadata，也接受同一选项；其 revision 与正文始终保留。显式 fields 会裁剪 JSON 中的文章 metadata，但列表的 count、revision 以及 get 的正文不受影响；未指定时 JSON 返回完整对象。博客标题通过 `blog set title` 修改；可信 HTML 页脚通过 `blog set footer '<p>…</p>'` 设置并可用 `blog unset footer` 移除。`post get/edit/update/remove/sync` 的位置参数只接受当前 `route.path`，按稳定 ID 选择必须使用 `--id <id>`；两种形式不能混用，也没有裸 ID fallback。ID 由 create 自动生成，默认人类可读输出隐藏它，`--json` 保留完整值。不带 create 选项的 `post create` 默认询问字段并打开编辑器创建正文，`--interactive` 可用于混合命令行字段和交互输入；不带 update 选项的 `post update <route-path>` 默认打开上下键 metadata 菜单，可连续编辑多个字段并统一保存或取消。`post get` 的详情与正文、`post edit` 成功后的 unified diff 在 TTY 中默认通过可配置 pager 展示；重定向和 `--no-pager` 直接打印，显式 `--pager` 可以强制分页，JSON 输出不启动 pager。`post edit` 在临时副本中打开编辑器，用打开前捕获的 revision 安全提交正文；JSON 结果包含 `diff` 字段。默认输出供人阅读，在支持颜色的终端中高亮关键信息，并按当前 locale 与时区显示日期；脚本和其他程序可使用根级 `--json` 获得无颜色、保留 ISO 日期的稳定结构化输出。CLI workflow 会自动读取并传递 revision，用户不需要复制 hash；admin-core 仍在写入前执行冲突检查。非交互式正文替换继续使用 UTF-8 `--content-file`，CLI 可选地自动提交 Git。单独安装 `@albaz/admin-cli` 时也可使用功能相同的 `albaz-admin` binary。完整参数见 [`@albaz/admin-cli`](packages/admin-cli)。

### Git 管理

```sh
albaz status -g
albaz log -n 10
albaz post log notes/hello
albaz post diff notes/hello --ref HEAD~1
albaz post edit notes/hello --commit
albaz sync --message 'Update articles'
```

Git adapter 自动从本地数据目录定位仓库，可选地提交每次管理操作涉及的文件。默认关闭自动提交；在项目配置中设置 `git: { autoCommit: true }` 启用，`--no-commit` 可临时关闭。已暂存的其他文件不会被一并提交，受影响文件已有修改时会阻止自动提交操作；`sync` 可同时记录外部编辑的正文。文章历史按稳定 ID 追踪，支持 route 改名和文件移动。Git 状态、线上部署状态和本地正文同步状态保持独立，所有 Git 功能均不自动访问远端。

### 发布博客数据

在 `albaz.config.yaml` 中选择发布方式：

```yaml
data:
  localDir: ./data
  endpoint: https://example.com/data/
git:
  autoCommit: true
deployment:
  using: git
```

```sh
albaz publish --dry-run
albaz publish
albaz publish --wait --timeout 120
```

Git 发布默认使用数据仓库当前分支的 upstream，也可以在 `deployment` 下指定 `remote` 和 `branch`。发布前检查数据完整性、revision、工作区与实际远端分支；只推送已提交的固定版本，不执行隐式 sync、commit、merge 或 force push。Git push 成功后查询线上数据，`--wait` 等待同一快照的 manifest 与正文生效。等待超时不会撤销已成功的 push。详见 [admin CLI](packages/admin-cli/README.md)。

### 本地 Web 管理

```sh
albaz admin
albaz admin --port 1803
```

`albaz admin` 是启动管理界面的独立入口，不是其它管理命令的命名空间。它沿用当前项目的数据目录、Git 与部署配置，支持 `--data-dir`、`--config` 和自动提交选项。打开命令输出的启动 URL 即可进入文章列表，`--json` 可取得 `{ url, token, launchUrl }`；Ctrl-C 停止服务。

可搜索、筛选、创建和编辑文章，支持正文源码与隔离预览、未保存修改提醒、revision 冲突处理和移除引用。「概览」可编辑博客标题和页脚、校验本地数据并同步正文。文章元数据可审阅并移动正文文件；文章列表可查看线上状态和版本差异，Git 历史足以确认时还会标出哪一侧更新。「版本」提供待提交差异、独立提交和 Git 历史；配置 `deployment.using: git` 后，可从文章列表进入发布，审阅并推送已提交的数据。Git 推送和线上生效分别显示，并可单独复查线上。

服务仅监听 loopback，同源提供静态管理页面和 `/api/v1` JSON API；API 需要 Bearer token 并检查 Host/Origin，不支持远程访问或多用户管理。详见 [管理界面](packages/admin-frontend/README.md) 和 [HTTP API](packages/admin-server/README.md)。

## 本地开发

仓库使用 pnpm 10.17.1、TypeScript 6、Vite 7 和 Vitest 4。

```sh
corepack enable
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm build
```

单包命令可以使用：

```sh
pnpm --filter @albaz/schema test
pnpm --filter @albaz/cli typecheck
```

在仓库根目录运行以下命令，无须先构建。两个开发服务默认读取根 `albaz.config.yaml` 中的同一份 fixture，可用 `--config <file>` 或 `--data-dir <path>` 切换博客（admin 编辑会实际写入数据）。

```sh
pnpm dev:frontend                      # 展示端：localhost:1800
pnpm dev:admin                         # 管理端：localhost:1802
pnpm albaz post --data-dir ~/Logs       # 直接调试 CLI 源码（脚本输出可用 pnpm --silent）
```

两个开发服务均支持 Vite HMR 和后端自动重启；admin 原标签页会复用本次开发会话。`pnpm test` 跑单元/集成测试；先执行 `pnpm build` 再运行 `pnpm test:e2e` 跑浏览器测试。浏览器安装见 [admin-frontend](packages/admin-frontend/README.md)。GitHub Actions 在主分支推送和 PR 上运行构建、类型检查、Vitest 和浏览器测试。

frontend 的发布构建是独立的标准 Vite build；CLI 只在 dev/preview 时组合 renderer 与数据服务。每个独立改动应单独提交，并至少运行相关包的类型检查与测试。

可以用一份不进入仓库的真实数据目录执行只读契约检查：

```sh
ln -s /path/to/blog-data .work/real-data
pnpm test:real-data
```

也可以通过 `ALBAZ_REAL_DATA_DIR` 指定其他目录。frontend、admin-core、admin CLI 与 admin-server 会分别读取同一数据：检查 manifest v1、所有 `content.path` 与正文，并确认普通只读操作没有改动 manifest 或产生锁/事务文件。常规 `pnpm test` 在未配置真实数据时会跳过这些检查。

## 安全边界

当前实现假设博客数据源可信。HTML 正文以及由 Markdown 转换出的 HTML 会直接进入页面，没有内容清洗或隔离；不要把不可信投稿源直接接入现有 frontend。远程数据源的认证、签名、访问控制和 CSP 也尚未定义。

## 当前限制与路线图

- frontend 是客户端渲染的 hash SPA；
- 只支持 manifest v1，旧数据必须在接入前完成迁移；
- PostStore 没有显式刷新、失效或取消接口；
- 测试已覆盖协议、CLI 配置/runtime/build/export/preview、frontend 数据流、脚手架模板和 admin frontend 的浏览器 CRUD/冲突流程；
- admin frontend 是本地单用户工作台，尚不支持远程管理；
- 仓库尚无 lint 和正式软件包发布流程。

后续按需要设计批量修改、历史恢复和部署平台适配；远程访问与多用户信任模型暂不在当前范围内。

## License

根 package manifest 当前声明为 ISC。仓库尚未补充独立的 `LICENSE` 文件。

## 名字来源

Albaz 的名字来源于游戏王卡片「阿尔白斯之落胤」和「分离烙印」。
