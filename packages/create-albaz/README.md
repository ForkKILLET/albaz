# create-albaz

交互式 Albaz 项目脚手架。当前只提供 `prebuilt` 模板，用于创建直接消费 `@albaz/cli` 和 `@albaz/frontend` 的博客项目。

[返回项目首页](../../README.md)

## 使用

```sh
pnpm dlx create-albaz my-blog
```

也可以显式选择模板：

```sh
pnpm dlx create-albaz my-blog --template prebuilt
```

脚手架会询问博客名称，并可选：

- 创建使用 manifest v1 的 `data/@albaz/index.json` 与示例文章；
- 安装依赖；
- 立即运行本地数据预览。

生成的数据配置使用新的规范形状：

```yaml
data:
  endpoint: /data
  localDir: ./data
```

博客标题写入 manifest 的 `blog.title`；示例文章使用稳定的 `id`、相对于 `/post` 的 `route.path`，以及相对于数据端点的 Markdown `content.path`。

生成项目提供以下脚本：

| 脚本 | 行为 |
| --- | --- |
| `pnpm export` | 将 prebuilt frontend 导出到 `./dist` |
| `pnpm preview` | 使用默认 direct 数据模式预览 |
| `pnpm preview:static` | 挂载项目内的 `./data` 预览 |

对于已有目录，脚手架不会先清空内容；选择继续后，同名模板文件可能被覆盖，其他文件会保留。

## API 状态

本包没有可导入的库 API。入口会直接启动交互式命令解析，请通过包管理器执行。

## 仓库开发

```sh
pnpm --filter create-albaz typecheck
pnpm --filter create-albaz test
pnpm --filter create-albaz build
```

测试会校验 manifest 模板结构与占位替换；`dev` 是 Vite library watch build。
