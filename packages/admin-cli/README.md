# @albaz/admin-cli

Albaz 本地管理命令行。它通过 `@albaz/admin-core` 读取和修改 manifest v1 数据，不包含 HTTP 服务、浏览器 UI 或 Git 策略。

当前命令统一输出 JSON：

```sh
albaz-admin --data-dir ./data snapshot
albaz-admin --data-dir ./data validate
albaz-admin --data-dir ./data post list
albaz-admin --data-dir ./data post get <id>
```

写入命令要求调用方显式提供最近一次读取到的 revision：

```sh
albaz-admin -d ./data blog set-title 'New title' \
  --manifest-revision sha256:...

albaz-admin -d ./data post create \
  --manifest-revision sha256:... \
  --title 'Hello' \
  --route-path notes/hello \
  --content-path content/hello.md \
  --content-file ./draft.md \
  --media-type text/markdown \
  --tag albaz notes

albaz-admin -d ./data post update <id> \
  --manifest-revision sha256:... \
  --content-revision sha256:... \
  --content-file ./revised.md

albaz-admin -d ./data post remove <id> \
  --manifest-revision sha256:...
```

可用的 metadata update 选项包括 `--title`、`--summary`、`--route-path`、`--tag <tag...>` 和 `--clear-tags`。`--content-file` 与 `--media-type` 会修改正文引用，必须同时提供 content revision。CLI 不支持修改稳定 `id`、移动 `content.path` 或永久删除正文；`post remove` 的 JSON 结果会给出 `retainedContentPath`。

`validate` 发现数据错误时退出码为 2。普通 core/CLI 错误写到 stderr，并使用结构化 JSON；Commander 参数错误沿用 Commander 自己的错误输出。

## 仓库开发

```sh
pnpm --filter @albaz/admin-cli typecheck
pnpm --filter @albaz/admin-cli test
pnpm --filter @albaz/admin-cli build
```

[返回项目首页](../../README.md)
