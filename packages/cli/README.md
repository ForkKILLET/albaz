# @albaz/cli

Albaz 的命令行工具与可编程 Commander 入口，负责配置加载、数据接入、Vite 编排、预览和静态 frontend 导出。

[返回项目首页](../../README.md)

## 安装

使用 prebuilt frontend 时同时安装 CLI 的 peer dependencies：

```sh
pnpm add -D @albaz/cli @albaz/frontend vite
```

## 命令

| 命令 | 当前行为 |
| --- | --- |
| `albaz dev` | 启动 Vite middleware 与数据服务；默认 `localhost:1800`、static 数据模式 |
| `albaz build` | 构建当前 frontend 布局的应用与 `src-lib` 辅助库 |
| `albaz preview` | 预览 vite、local 或 prebuilt 产物；默认 `localhost:1801`、direct 数据模式 |
| `albaz export` | 将 prebuilt frontend 复制到当前目录的 `./dist` |

数据模式为 `static | proxy | direct`；preview 的产物模式为 `vite | local | prebuilt | auto`。

最小配置示例：

```yaml
blog:
  blogTitle: My Albaz Blog
  dataEndpoint: /data

dev:
  dataDir: ./data
```

static 模式需要有效的 `--data-dir` 或 `dev.dataDir`。direct 模式由浏览器访问配置端点，远程数据源需要自行满足 CORS 等条件。

## 可编程入口

```ts
import { createCli } from '@albaz/cli'

const cli = createCli()
```

默认 package export 没有执行副作用；只有 `albaz` bin 入口会解析 `process.argv`。

## 当前边界

- `build` 使用 `src-lib/index.ts`、`tsconfig.lib.json` 和 `lib/` 等 frontend 特定布局，不是通用站点构建器；
- `export` 会替换 `dist` 中的普通内容并注入配置，但不会复制博客数据，顶层隐藏文件也不在当前清理范围内；
- prebuilt 模式需要可用的 `@albaz/frontend` 安装。

## 仓库开发

```sh
pnpm --filter @albaz/cli typecheck
pnpm --filter @albaz/cli test
pnpm --filter @albaz/cli build
```

`dev` 脚本是 CLI 包自身的 Vite watch build；要启动博客开发服务请运行构建后的 `albaz dev`。
