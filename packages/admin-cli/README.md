# @albaz/admin-cli

Albaz 本地管理命令注册包。它通过 `@albaz/admin-core` 读取和修改 manifest v1 数据，不包含 HTTP 服务、浏览器 UI 或 Git 策略。

推荐安装 `@albaz/cli` 并使用统一的 `albaz` binary；管理命令直接平铺，不增加 `admin` 命名空间：

统一 binary 会读取当前目录的 Albaz 项目配置，也可通过 `--config <file>` 指定配置，并在没有 `--data-dir` 时使用 `data.localDir`。独立的 `albaz-admin` 不读取项目配置，未指定数据目录时仍使用当前目录。

命令默认输出便于在终端阅读的文本：

```sh
albaz --data-dir ./data snapshot
albaz --data-dir ./data validate
albaz --data-dir ./data blog
albaz --data-dir ./data post
albaz --data-dir ./data post get <id>
albaz --data-dir ./data post edit <id>
```

不带子命令的 `blog` 输出博客 metadata、文章数量、最近更新时间和 manifest revision；不带子命令的 `post` 列出文章 metadata。`--json` 下 blog 概览返回完整的 `blog` 对象、`posts.count`、`posts.lastUpdatedAt` 和 `manifestRevision`。

终端支持颜色时，标题、状态、路径和变更类型会自动高亮；日期按当前 locale 与时区显示。可通过 `NO_COLOR` 或 `FORCE_COLOR` 环境变量覆盖颜色检测。

自动化脚本可增加根级 `--json`，获得与早期版本相同的结构化 JSON：

```sh
albaz --data-dir ./data --json snapshot
albaz --data-dir ./data --json post get <id>
```

JSON 始终不含 ANSI 颜色，日期继续使用 manifest 中的 ISO 字符串。

写入命令由 CLI workflow 自动读取当前 manifest 与正文 revision，用户不需要复制 hash：

```sh
albaz -d ./data blog set title 'New title'

albaz -d ./data post create \
  --title 'Hello' \
  --route-path notes/hello \
  --content-path content/hello.md \
  --content-file ./draft.md \
  --media-type text/markdown \
  --tag albaz notes

# 交互编辑；可用 --editor 覆盖 $VISUAL / $EDITOR
albaz -d ./data post edit <id>

# 非交互式完整替换
albaz -d ./data post update <id> \
  --content-file ./revised.md

albaz -d ./data post remove <id>
```

`post edit` 在打开编辑器前记录 manifest/content revision，并将正文写入权限为 `0600` 的系统临时副本。编辑器选择顺序是 `--editor`、`$VISUAL`、`$EDITOR`，最后在 Windows 使用 `notepad`、其他平台使用 `vi`。编辑器正常退出后，无变化则不写入；有变化则通过 admin-core 原子提交并自动更新 `updatedAt`。`--media-type` 可以同时显式修改 MIME 类型，默认保持原值。

如果编辑期间数据发生变化、编辑器失败或保存失败，真实正文不会被静默覆盖，CLI 会保留临时副本并在错误的 `editedFile` 字段中给出恢复路径。成功或无变化时会自动清理临时目录。

workflow 只封装 revision 获取，admin-core 仍在写入前检查 revision。可用的 metadata update 选项包括 `--title`、`--summary`、`--route-path`、`--tag <tag...>` 和 `--clear-tags`。CLI 不支持修改稳定 `id`、移动 `content.path` 或永久删除正文；`post remove` 的输出会给出保留的正文路径。

`validate` 发现数据错误时退出码为 2。普通 core/CLI 错误写到 stderr，默认使用可读文本，`--json` 下使用结构化 JSON；Commander 参数错误沿用 Commander 自己的错误输出。

本包导出 `registerAdminCommands()`，由 `@albaz/cli` 注册同一组命令；`createAdminCli()` 和 `albaz-admin` binary 是只安装本包时的独立薄入口，行为与上述命令一致。

## 仓库开发

```sh
pnpm --filter @albaz/admin-cli typecheck
pnpm --filter @albaz/admin-cli test
pnpm --filter @albaz/admin-cli build
```

[返回项目首页](../../README.md)
