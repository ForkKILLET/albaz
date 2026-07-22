# @albaz/admin-cli

Albaz 本地管理命令行。它通过 `@albaz/admin-core` 读取和修改 manifest v1 数据，不包含 HTTP 服务、浏览器 UI 或 Git 策略。

当前命令统一输出 JSON：

```sh
albaz-admin --data-dir ./data snapshot
albaz-admin --data-dir ./data validate
albaz-admin --data-dir ./data post list
albaz-admin --data-dir ./data post get <id>
```

`validate` 发现数据错误时退出码为 2。普通 core/CLI 错误写到 stderr，并使用结构化 JSON；Commander 参数错误沿用 Commander 自己的错误输出。

## 仓库开发

```sh
pnpm --filter @albaz/admin-cli typecheck
pnpm --filter @albaz/admin-cli test
pnpm --filter @albaz/admin-cli build
```

[返回项目首页](../../README.md)
