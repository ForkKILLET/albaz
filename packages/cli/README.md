# @albaz/cli

Albaz 的统一命令行与可编程 Commander 入口，负责配置加载、数据接入、Vite 编排、预览、静态 frontend 导出和本地博客管理。

[返回项目首页](../../README.md)

## 安装

使用 prebuilt frontend 时，把 CLI、renderer 和 Vite 都声明为项目的直接依赖：

```sh
pnpm add -D @albaz/cli @albaz/frontend vite
```

## 命令

| 命令 | 当前行为 |
| --- | --- |
| `albaz dev` | 启动 Vite middleware 与数据服务；默认 `localhost:1800`、static 数据模式 |
| `albaz build` | 构建当前 Vite renderer，并生成 `@albaz/runtime.json` |
| `albaz preview` | 预览 vite、local 或 prebuilt 产物；默认 `localhost:1801`、direct 数据模式 |
| `albaz export` | 将 prebuilt frontend 复制到 `./dist`，并用项目配置写入 `@albaz/runtime.json` |
| `albaz admin` | 启动本地管理界面与 API；默认 `localhost:1802`，用 `--port` 修改端口 |
| `albaz completion bash\|zsh` | 生成当前 shell 的命令补全注册脚本 |
| `albaz status` / `sync` | 检查或确认直接编辑产生的正文 revision 变化 |
| `albaz validate` | 校验本地 manifest 与所有引用正文 |
| `albaz blog` | 显示博客 metadata、文章统计与 manifest revision |
| `albaz blog set title` | 修改博客标题；CLI 自动处理 manifest revision |
| `albaz post` / `post get` / `post edit` | 列出、读取或通过编辑器安全修改文章正文 |
| `albaz post create` / `update` / `remove` | 修改本地文章并自动处理 revision；remove 保留正文 |

数据模式为 `static | proxy | direct`；preview 的产物模式为 `vite | local | prebuilt | auto`。如果 Vite renderer 不在博客项目目录，从博客目录运行 `albaz dev --vite-root <renderer-dir>` 即可。该目录用于查找 `vite.config.*` 并启动 Vite；`albaz.config.*`、`--config` 和数据路径仍以命令的当前目录为基准。未传 `--vite-root` 时沿用当前目录中的 Vite 项目。

## Shell 补全

将对应命令加入 shell profile：

```sh
# ~/.zshrc
eval "$(albaz completion zsh)"

# ~/.bashrc
eval "$(albaz completion bash)"
```

`completion` 只向 stdout 生成脚本，不会修改 profile。注册后的函数在按 Tab 时调用 Albaz 的隐藏候选接口，直接读取当前 Commander 命令树，因此子命令、选项和声明了 choices 的参数不需要在 shell 模板中重复维护。`post get/edit/update/remove` 的 post 参数还会从当前项目的 manifest 中读取 `route.path`，并以文章标题作为描述。命令和选项描述同样来自 Commander；Zsh 以对齐的 `候选 -- 描述` 逐行显示，命令和参数值在前、选项在后，同一选项的短长形式合并成 `-p, --port` 一行。Bash 的 `COMPREPLY` 没有独立的 display description 字段，因此只插入干净的候选值。没有 Albaz 候选时会回退到 shell 的文件补全。

升级 Albaz 后，已经运行的 shell 仍保留旧函数；重新执行上述 `eval` 或重启 shell 才会启用新版展示。隐藏候选协议采用版本化命令，旧函数在这段过渡期只会退化为无描述候选，不会把协议字段误当成补全文本。

本地开发和预览、线上独立发布数据的配置示例：

```yaml
data:
  endpoint: /data
  localDir: ./data
  dev: static
  preview: static
  build: remote
typst:
  render: browser
```

- `data.dev` 默认 `static`，`data.preview` 默认 `direct`。两者都可选 `static`（提供本地目录）、`direct`（浏览器直连端点）或 `proxy`（由本机服务代理端点）。`--data-mode` 可临时覆盖，修改模式后需重启服务。
- `data.build` 同时控制 `build` 和 `export`。`local` 需要 `localDir`，检查正文同步并按需编译 Typst；`remote` 不读取本地数据，也不生成 Typst 产物，有 Typst 文章时请使用浏览器渲染。省略时，有 `localDir` 用 `local`，否则用 `remote`。
- 两种构建方式都把 `data.endpoint` 和 Typst 设置写入站点，不复制数据目录。

`--data-dir` 和 `-c, --config <file>` 是根级共享选项，仍可写在已有子命令之后，例如 `albaz dev --config ./config/custom.yaml`。CLI 默认只在当前工作目录发现 `albaz.config.{ts,mts,cts,js,mjs,cjs,json,yaml,yml}`，不向父目录查找；显式配置文件路径及配置中的相对路径同样以当前工作目录为基准。dev static 模式和管理命令未显式指定数据目录时会使用 `data.localDir`，管理命令仍未取得该字段时回退到当前目录。direct 模式由浏览器访问 `data.endpoint`，远程数据源需要自行满足 CORS 等条件。博客标题属于 manifest 的 `blog.title`，不再属于 CLI 项目配置。

CLI 诊断写入 stderr，命令结果保留在 stdout，因此 `--json` 可以直接交给其他程序解析。配置加载详情默认不输出；排查配置时可设置 `ALBAZ_DEBUG=1`，debug 日志中的配置文件来源相对于当前项目根目录显示。

管理命令来自独立的 `@albaz/admin-cli` 包，但直接平铺到 `albaz`：使用 `albaz post …`，而不是 `albaz admin post …`。详细写入参数与边界见 [`@albaz/admin-cli`](../admin-cli)。

`albaz admin` 启动 [管理界面](../admin-frontend) 与 [HTTP 服务](../admin-server)，使用同一项目配置和数据目录解析规则。直接打开输出的启动 URL；`--json` 输出 `{ url, token, launchUrl }`，Ctrl-C 停止。API 仅限本机访问。`--dev` 启用 Vite middleware；开发 admin 源码并需要后端自动重启时，用仓库中的 `pnpm dev:admin`。

管理命令默认输出适合终端阅读的文本：支持时自动使用 ANSI 颜色，日期按当前 locale 与时区显示。自动化调用时使用根级 `--json`，例如 `albaz --json post`；成功结果和 admin 错误都会切换为无颜色、保留 ISO 日期的结构化 JSON。

网站图标使用 `albaz blog set favicon images/favicon.svg` 设置，使用 `albaz blog unset favicon` 清除。相对路径从数据目录读取，也可填站点根路径（如 `/favicon.ico`）或 HTTP(S) 地址。命令只修改索引，请自行发布图片文件。

博客标题使用 `blog set title` 管理；可信 HTML 页脚使用 `blog set footer '<p>…</p>'` 设置，并可通过 `blog unset footer` 移除。bare `blog` 的文本概览只报告页脚是否配置，`--json` 返回完整 metadata。

bare `post` 的文本列表默认包含 title、summary、route、content、updatedAt 和 tags；`post get` 默认显示除 ID 外的全部 metadata，包括 summary。两者都可通过 `-f, --fields title,summary,tags` 选择字段；显式选择同样会裁剪 JSON 中的文章 metadata，列表 count/revision 以及 get 的 revision/正文不受影响，未指定时 JSON 保持完整。字段值支持按逗号分段补全。

正文可以直接用任意编辑器修改。之后运行 `albaz status` 查看未确认变化，使用 `albaz sync` 确认全部文章，或用 `albaz post sync <route-path>` / `--id` 只确认一篇。首次初始化 `content.revision` 不修改文章时间；真实正文变化会在同步时更新 `updatedAt`。命令幂等，完整 hash 可通过 `--json` 查看。

本地构建会在产生或替换构建产物之前要求所有正文处于 clean 状态，并提示先运行 `albaz sync`。`dev` 对同一问题只输出 warning，不阻止开发服务器启动。

`post get/edit/update/remove/sync` 的位置参数只接受当前 `route.path`；稳定 ID 必须显式写成 `--id <id>`。两种形式不能混用，位置参数也不会回退为裸 ID。route 修改后应使用新 route，稳定 ID 不受影响。文章 ID 由 create 自动生成，默认的人类可读输出会隐藏它，`--json` 仍保留完整值。

不带 create 选项的 `post create` 默认进入交互模式；`post create --interactive` 还可以在预先提供部分字段时只询问其余 metadata，并在没有 `--content-file` 时打开编辑器。不带 update 选项的 `post update <post>` 默认打开上下键 metadata 菜单，回车选择字段，完成多项编辑后统一保存或取消；`--interactive` 可与预填选项组合。`post get` 的详情与正文、`post edit` 成功后的 unified diff 在 TTY 中默认使用 pager，也可用 `--pager <command>` 或 `--no-pager` 控制；重定向与 JSON 输出不自动分页。editor/pager 属于用户工具偏好，存放在 `$XDG_CONFIG_HOME/albaz/config.yaml`（默认 `~/.config/albaz/config.yaml`），不放进项目配置或博客 manifest；完整格式和优先级见 [`@albaz/admin-cli`](../admin-cli)。

CLI 与管理端共用 `@albaz/schema` 的 `ProjectConfig` 校验项目配置。每条命令使用独立的配置 loader；dev/preview 会在每次 runtime config 请求时刷新文件。已经挂载的 static 目录和 proxy 目标仍在服务启动时确定，修改它们需要重启服务。

项目配置使用严格 schema，接受 `data`、`git.autoCommit` 和 `deployment`。仅查询线上状态时可只配置 `deployment.site`；主动发布需配置 `deployment.using: git`，可选 `remote`、`branch`。不同发布方式使用独立配置形状。已经移除的 `blog`、`dev` 字段不会被检测、转换或兼容，出现时会直接判为无效配置。博客标题只来自 manifest v1。

`post --deployed`、`status --deployed` 和 `post diff` 的数据端点优先级为 `--endpoint`、`deployment.site` 的线上 runtime config、绝对 HTTP `data.endpoint`。相对 `data.endpoint` 需要配置部署站点或显式指定线上数据端点。

`git.autoCommit: true` 为项目开启本地数据修改后的自动 Git 提交，默认关闭。可通过 `--commit`、`--no-commit`、`--message` 覆盖。Git 状态和历史查询见 [admin CLI](../admin-cli)。

## 可编程入口

```ts
import { createCli } from '@albaz/cli'

const cli = createCli()
```

默认 package export 没有执行副作用；只有 `albaz` bin 入口会解析 `process.argv`。`createCli()` 启用了 Commander 的 `exitOverride()`，参数错误与命令失败会抛给调用方，不会在库内部终止宿主进程。

dev/preview 服务返回显式、幂等的异步关闭操作。可执行命令在边界处监听 `SIGINT` 与 `SIGTERM`，等待 HTTP/Vite 资源关闭后自然结束；底层 serve 工具本身不安装进程信号监听。

dev 的 Connect 请求、Vite HMR 和 WebSocket proxy 复用同一个 HTTP server，因此不会额外占用 Vite middleware 的固定 HMR 端口。项目显式设置 `server.hmr: false` 时仍会保持关闭。

## 当前边界

- `export` 会替换 `dist` 中的普通内容并写入 runtime config，但不会复制博客数据，顶层隐藏文件也不在当前清理范围内；
- prebuilt 模式从项目根解析 `@albaz/frontend/prebuilt`，因此 renderer 必须是消费项目的直接依赖；
- 当前默认 renderer 包名仍是 `@albaz/frontend`，尚未开放配置项。

浏览器配置固定位于 `./@albaz/runtime.json`。dev/preview 动态返回该文件，build/export 则写入静态产物；static 与 proxy 模式使用同源的 `/data/`，不会把监听地址写入浏览器配置。

## 仓库开发

```sh
pnpm --filter @albaz/cli typecheck
pnpm --filter @albaz/cli test
pnpm --filter @albaz/cli build
```

包级 `dev` 是 CLI 自身的 Vite watch build。在仓库根运行 `pnpm albaz <命令>` 可直接调试 CLI 源码，`pnpm dev:frontend` 和 `pnpm dev:admin` 分别启动带自动重启的展示端和管理端。
