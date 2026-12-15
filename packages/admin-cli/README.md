# @albaz/admin-cli

Albaz 本地管理命令注册包。它通过 `@albaz/admin-core` 读取和修改 manifest v1 数据，提供交互工作流及可选的 Git 管理，不包含 HTTP 服务或浏览器 UI。

推荐安装 `@albaz/cli` 并使用统一的 `albaz` binary；管理命令直接平铺，不增加 `admin` 命名空间：

统一 binary 会读取当前目录的 Albaz 项目配置，也可通过 `--config <file>` 指定配置，并在没有 `--data-dir` 时使用 `data.localDir`。独立的 `albaz-admin` 不读取项目配置，未指定数据目录时仍使用当前目录。

命令默认输出便于在终端阅读的文本：

```sh
albaz --data-dir ./data validate
albaz --data-dir ./data status
albaz --data-dir ./data sync
albaz --data-dir ./data blog
albaz --data-dir ./data post
albaz --data-dir ./data post --fields title,summary,tags
albaz --data-dir ./data post get <route-path>
albaz --data-dir ./data post get <route-path> --fields title,summary
albaz --data-dir ./data post sync <route-path>
albaz --data-dir ./data post edit <route-path>
albaz --data-dir ./data post get --id <stable-id>
```

不带子命令的 `blog` 输出博客 metadata、文章数量、最近更新时间和 manifest revision；不带子命令的 `post` 列出文章 metadata，文本默认显示 title、summary、route、content、updatedAt 和 tags。`post get` 默认显示除 ID 外的全部 metadata，包括 summary。两者的 `-f, --fields <fields>` 都接受逗号分隔的 `id`、`title`、`summary`、`route`、`content`、`createdAt`、`updatedAt`、`tags`。例如 `albaz post -f title,summary,tags` 或 `albaz post get hello --fields title,summary`。显式选择会同时裁剪 `--json` 中相应的文章 metadata；列表 `count` 与 `manifestRevision` 始终保留，get 的 manifest/content revision 和正文也始终保留。未指定 fields 时 JSON 继续返回完整文章对象。未知或空字段会返回 `post_fields_invalid`。

shell completion 会补全 `--fields` 当前逗号分段，并跳过已经选过的字段。

直接使用编辑器修改正文文件是受支持的工作流：

```sh
$EDITOR data/content/hello.md
albaz status
albaz sync
```

`status` 比较 manifest 中持久化的 `content.revision` 与文件实际 SHA-256，只读且 dirty 时仍正常退出；人类输出只列出待处理文章，`--json` 返回全部文章及两个 revision。`sync` 确认全部当前正文，`post sync <route-path>` 或 `post sync --id <stable-id>` 只确认一篇。首次为旧数据初始化 revision 不改变 `updatedAt`；确认外部修改时才更新时间。重复同步不会写 manifest。

`--json` 下 blog 概览返回完整的 `blog` 对象、`posts.count`、`posts.lastUpdatedAt` 和 `manifestRevision`。

终端支持颜色时，标题、状态、路径和变更类型会自动高亮；交互创建的标题与字段提示沿用同一套强调层级，校验错误以红色显示。metadata 输入完成后还会在 stderr 显示一份 `post get` 风格的预览，其中最终采用的标题、route 和 tags 使用相同的值高亮；stdout 即使在 `--json` 下仍保持纯净。日期按当前 locale 与时区显示。可通过 `NO_COLOR` 或 `FORCE_COLOR` 环境变量覆盖颜色检测。

自动化脚本可增加根级 `--json`，获得与早期版本相同的结构化 JSON：

```sh
albaz --data-dir ./data --json blog
albaz --data-dir ./data --json post get <route-path>
```

JSON 始终不含 ANSI 颜色，日期继续使用 manifest 中的 ISO 字符串。

写入命令由 CLI workflow 自动读取当前 manifest 与正文 revision，用户不需要复制 hash：

```sh
albaz -D ./data blog set title 'New title'
albaz -D ./data blog set favicon images/favicon.svg
albaz -D ./data blog unset favicon
albaz -D ./data blog set footer '<p>© Example · ICP 123</p>'
albaz -D ./data blog unset footer

albaz -D ./data post create \
  --title 'Hello' \
  --route-path notes/hello \
  --content-path content/hello.md \
  --content-file ./draft.md \
  --media-type text/markdown \
  --tag albaz notes

# 不带 create 选项时默认交互创建
albaz -D ./data post create

# 也可显式进入交互模式并预先提供部分字段
albaz -D ./data post create -i --title Draft --route-path notes/draft

# 交互编辑
albaz -D ./data post edit <route-path>

# 不带 update 选项时，用上下键选择要编辑的 metadata
albaz -D ./data post update <route-path>

# 非交互式完整替换
albaz -D ./data post update <route-path> \
  --content-file ./revised.md

albaz -D ./data post remove <route-path>
```

`post get/edit/update/remove/sync` 的位置参数只表示当前 `route.path`。需要按稳定身份调用时使用显式的 `--id <id>`，例如 `albaz post edit --id 857d62aa-…`；位置参数与 `--id` 不能同时提供，也不会把未命中的 route 当成裸 ID 再尝试。route 改名后位置参数应使用新 route，稳定 ID 不受影响。

文章 ID 由 `post create` 自动生成 UUID，属于不可变的内部身份。默认的人类可读列表、详情和创建结果不显示 ID；`--json` 结果保留完整 ID，供脚本、缓存和高级排障使用。CLI 不提供自定义或修改 ID 的入口。

`blog set footer <html>` 设置全站可信 HTML 页脚，`blog unset footer` 移除该可选字段；HTML 参数通常应使用 shell 引号包裹。bare `blog` 的人类可读概览只显示页脚是否已配置，`--json` 返回完整 HTML。CLI 不清理该值，安全边界与 frontend 的 HTML 正文相同。

`post get` 的人类可读详情和正文在 TTY 中默认交给 pager；重定向时直接写 stdout。`--pager <command>` 可以显式指定并强制使用 pager，`--no-pager` 禁用分页。pager 退出失败时会回退为直接输出；`--json` 始终直接输出 JSON，不启动 pager。

不带任何 create 选项的 `post create` 默认进入交互模式。显式增加 `--interactive` 后也只询问命令行中缺少的字段；如果仍未提供 `--content-file`，CLI 会打开一份空白临时正文。已有的命令行选项会直接作为答案，因此可以组合使用，例如 `post create -i --title Draft --route-path notes/draft`。

一旦提供任一 create 选项但没有 `--interactive`，命令就按非交互模式处理，并要求显式提供 title、route path、content path、content file 和 media type。这能避免自动化脚本因为漏写参数而挂起等待输入。

交互模式会即时校验 route/content path，非法路径会说明原因并重新询问。两者必须是不带开头 `/` 的安全相对 POSIX 路径，例如 route 使用 `dev/5dcol`，content 使用 `dev/5dcol.md`。合法 content 的父目录会在保存时自动创建。如果保存阶段仍出现 manifest 校验错误，错误输出会列出具体 issue，并保留已经编辑的临时正文。

`post edit` 在打开编辑器前记录 manifest/content revision，并将正文写入权限为 `0600` 的系统临时副本。编辑器正常退出后，无变化则不写入；有变化则通过 admin-core 原子提交、自动更新 `updatedAt`，并显示 unified diff。TTY 默认使用 pager；输出被重定向时直接打印。`--pager <command>` 指定并强制使用 pager，`--no-pager` 禁用 pager。`--json` 不启动 pager，diff 位于结果的 `diff` 字段。`--media-type` 可以同时显式修改 MIME 类型，默认保持原值。

不带任何 update 选项的 `post update <route-path>` 默认进入 metadata 菜单：上下键移动、回车选择 Title、Summary、Tags、Route path 或 Media type，字段编辑完成后返回菜单，可以继续修改并最终选择 Save changes 或 Cancel。字段 key 统一带冒号，未聚焦时弱化显示；菜单中的当前草稿值则让标题、route 与 tags 沿用 `post get` 的值高亮。`--interactive` 可与预填的 update 选项组合；`--content-file` 仍是非交互式正文输入，不进入 metadata 菜单。默认菜单需要 TTY，供测试或其他宿主使用的 `selectRunner` 可以替换它。

如果编辑期间数据发生变化、编辑器失败或保存失败，真实正文不会被静默覆盖，CLI 会保留临时副本并在错误的 `editedFile` 字段中给出恢复路径。成功或无变化时会自动清理临时目录。

## 共享草稿

Admin 网页会自动把草稿保存在本机，CLI 可接着编辑：

```sh
albaz post edit notes/hello --resume-draft
albaz post edit notes/hello --draft-only
albaz post create --resume-draft
```

`--draft-only` 不写文章正文或索引，也不会提交到 Git。终端发现已有草稿时会询问：继续草稿、跳过并保留草稿，或取消。可加 `--resume-draft` 或 `--ignore-draft` 跳过询问；非交互或 `--json` 模式遇到草稿时需显式指定其一。`--draft-only` 不可跳过已有草稿。

默认存放在 `${XDG_STATE_HOME:-~/.local/state}/albaz/drafts/<workspace-id>/`。如需与项目一起备份，可在 `albaz.config.yaml` 中设置 `drafts.directory: ./.albaz/drafts`（相对运行目录）。每个项目应使用独立目录；它必须位于博客数据目录外，且不应被 Git 跟踪或被部署任务复制。已有项目可在 `.gitignore` 加上 `/.albaz/`。

## 用户偏好配置

编辑器和 pager 是当前用户的工具偏好，不是博客的可发布 metadata，也不影响 renderer。因此它们不写入项目的 `albaz.config.*`，更不会写入数据目录中的 manifest，而是使用独立的用户级 YAML：

```yaml
# $XDG_CONFIG_HOME/albaz/config.yaml
# 未设置 XDG_CONFIG_HOME 时为 ~/.config/albaz/config.yaml
editor: nvim
pager: less -FRX
```

`pager: false` 可全局禁用 pager。测试或特殊环境可以用 `ALBAZ_USER_CONFIG` 指向另一份文件。

编辑器优先级为 `--editor`、`ALBAZ_EDITOR`、用户配置、`VISUAL`、`EDITOR`、平台默认值。pager 优先级为 `--pager` / `--no-pager`、`ALBAZ_PAGER`、用户配置、`PAGER`、平台默认值（Windows 为 `more`，其他平台为 `less -FRX`）。

workflow 只封装 revision 获取，admin-core 仍在写入前检查 revision。博客 metadata 通过 `blog set` 和 `blog unset` 管理；可用的 post metadata update 选项包括 `--title`、`--summary`、`--route-path`、`--tag <tag...>` 和 `--clear-tags`。普通 update 不移动 `content.path`；CLI 不支持修改稳定 `id` 或永久删除正文；`post remove` 的输出会给出保留的正文路径。

`post move <route-path> --to <content-path>` 移动正文并自动维护 Markdown 引用，保留公开路由与 ID。`--dry-run` 预览 change set 和 diff，不写文件；支持 `--id`、`--pager`、`--no-pager`。目标不能存在，受影响正文须先同步。HTML 只允许同目录改名。

### 部署比较

```sh
albaz post -d
albaz post --deployed --changed --fields title,route,deployment
albaz status -d --verify
albaz post diff notes/hello
```

`-d` 是 `--deployed` 的短选项；数据目录使用 `-D, --data-dir`。统一 CLI 从项目配置解析线上 endpoint；独立 `albaz-admin` 使用 `--endpoint <url>`，统一 CLI 也支持该覆盖项。比较按稳定 ID 配对，包括 `published`、`changed`、`unpublished`、`remote-only` 与 `unknown`。列表默认使用线上 manifest 声明的正文 revision（缺失时下载正文）；`--verify` 下载并验证全部相关正文。`post diff` 下载实际正文并展示从线上到本地的 metadata 和正文 diff。所有比较均只读；不查询 Git 或部署任务，不会发布数据。

### Git 管理

```sh
albaz status -g
albaz log -n 10
albaz post log notes/hello
albaz post diff notes/hello --ref HEAD~1
albaz post edit notes/hello --commit
albaz post sync notes/hello --message 'Update hello'
```

`-g, --git` 在本地同步报告之外展示数据仓库的分支、HEAD、upstream、ahead/behind 和工作区变化；ahead/behind 取最后一次 fetch 的本地 tracking ref，不主动访问远端。历史查询基于当前分支 first-parent，`post log` 从 manifest v1 开始按稳定 ID 比较 metadata 和正文 Git blob，因此正文移动或 route 改名不丢失历史。`post diff --ref` 使用该版本的 manifest 和正文对比本地；不带 `--ref` 则仍比较线上部署版本。移除的文章可用 `post log --id` 查询。

写命令默认不提交。统一 CLI 的项目配置可设置 `git.autoCommit: true`；`--commit` 显式启用，`--no-commit` 显式关闭，`--message <message>` 自定义消息并启用提交（除非显式关闭）。所有成功的实际数据写入都可提交；取消、dry-run 或无变化不产生 commit。Git adapter 从 canonical data root 发现 repository，只暂存并提交本次 change set 中的文件。已有未提交修改的受影响文件会阻止操作；其他文件（包括已经暂存的文件）保留原状。`sync --commit` 还会提交本次确认的未暂存正文修改。若 Git 提交失败，数据不会回滚，错误 `git_commit_failed` 附带保存结果及文件路径，用户可手动处理 Git。Git hook、用户身份及签名配置沿用本机 Git。任何命令都不会自动 push、pull 或 fetch。

`post update` 的默认提交说明使用文章路由，即使通过 `--id` 选择文章也是如此。修改路由时会同时记录旧、新路径，例如 `albaz: update notes/hello → guides/hello`。

### 发布

```sh
albaz publish --dry-run
albaz publish --wait --timeout 120
albaz-admin publish --using git --remote origin --branch main --endpoint https://example.com/data/
```

统一 CLI 使用项目中的 `deployment.using: git` 选择发布方式；也可显式传 `--using git`。`--remote` 与 `--branch` 覆盖发布配置，默认当前分支 upstream。其他配置项的选择方式与部署查询一致。仅配置 `deployment.site` 不会启用主动发布。

发布检查 manifest、正文完整性及同步状态、工作区和远端分支；拒绝未提交数据、非 fast-forward 及过期计划。Git push 涉及整个分支，预览会列出所有待推送 commits，包括数据目录之外的已提交修改。`--dry-run` 会查询远端并 fetch 目标分支供比较，但不 push、不改工作区或本地分支。无变化时跳过 push。发布成功后比较固定的提交快照与实际线上 manifest/正文，不受之后本地编辑影响。`--wait` 默认等待 120 秒，每 3 秒检查一次；超时退出码为 2，JSON 结果仍包含成功的 push 与超时状态。未配置线上端点时允许普通发布，但拒绝等待。

登记在 `content.dependencies` 中的文件必须存在并纳入该次 Git 快照。发布确认会独立按字节校验依赖，即使线上 manifest 和正文尚未匹配，也会报告缺失、不同或无法读取的路径；可用 `--json` 读取 `deployment.dependencies`。自动提交不会顺手提交外部改动的依赖，请在 Web 管理端「版本 → 待提交」审阅，或自行用 Git 提交。

`validate` 发现数据错误时退出码为 2。普通 core/CLI 错误写到 stderr，默认使用可读文本，`--json` 下使用结构化 JSON；Commander 参数错误沿用 Commander 自己的错误输出。

本包导出 `registerAdminCommands()`，由 `@albaz/cli` 注册同一组命令；`createAdminCli()` 和 `albaz-admin` binary 是只安装本包时的独立薄入口，行为与上述命令一致。

## 仓库开发

```sh
pnpm --filter @albaz/admin-cli typecheck
pnpm --filter @albaz/admin-cli test
pnpm --filter @albaz/admin-cli build
```

[返回项目首页](../../README.md)
