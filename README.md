# Albaz

Albaz 是一套以**分离**为设计核心的博客渲染和管理工具。它把博客数据、展示站点和管理工具拆成独立部分：静态前端在浏览器运行时读取数据，更新文章不需要重新构建站点，也可以用不同前端消费同一个数据源。

这种取舍也很明确：当前展示端是客户端渲染的 hash SPA，正文需要额外请求，因此首屏速度和 SEO 并不是它的优势。

> [!WARNING]
> Albaz 仍处于早期开发阶段。展示端、CLI 和脚手架已经可以形成基本闭环；manifest 尚未版本化，测试仍是最小基线，`@albaz/admin` 还没有实际管理功能。

## 快速开始

运行环境：Node.js `^20.19.0 || >=22.12.0`。

使用交互式脚手架创建一个使用预构建 frontend 的博客项目：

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
       ├─ static：挂载本地数据   │
       ├─ proxy：代理远程数据    ├─ GET /@albaz/index.json
       └─ direct：浏览器直连     └─ GET /{post.file}
```

frontend 启动时读取同源的 `./@albaz/runtime.json`，随后从其中的 `dataEndpoint` 获取文章索引和正文。CLI 可以动态提供或在构建/导出时写入这份版本化配置，并可挂载本地目录、代理远程端点或让浏览器直接访问数据源。

## 配置

脚手架生成 `albaz.config.yaml`：

```yaml
blog:
  blogTitle: My Albaz Blog
  dataEndpoint: /data

dev:
  dataDir: ./data
```

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `blog.blogTitle` | `My Albaz Blog` | 页面显示的博客标题 |
| `blog.dataEndpoint` | `./data` | 浏览器读取数据的基地址 |
| `dev.dataDir` | 无 | static 模式挂载的本地目录 |

CLI 会读取工作目录中的 `albaz.config.*`，并使用自身的项目配置 schema 校验。该配置只服务于 CLI，不属于 `@albaz/schema` 中浏览器和数据源之间的共享协议。static 和 proxy 模式会把 runtime config 中的数据地址设为 `/data/`，不会改写项目配置文件。

## 数据格式

数据端点下必须存在 `@albaz/index.json`：

```json
{
  "posts": [
    {
      "file": "hello-world.md",
      "title": "Hello World",
      "summary": "My first post in Albaz",
      "createdAt": "2026-07-22T00:00:00.000Z",
      "updatedAt": "2026-07-22T00:00:00.000Z",
      "tags": ["albaz"]
    }
  ]
}
```

正文路径由 `file` 指定，相对于 `dataEndpoint`。当前支持 Markdown（`.md`）和 HTML（`.html`）；日期建议使用 ISO 8601 格式。所有文章元数据字段目前都是必填项。

当前 manifest 还没有协议版本字段，也没有自动从 frontmatter 生成索引的工具。

## CLI

| 命令 | 当前行为 |
| --- | --- |
| `albaz dev` | 启动 Vite middleware 和数据服务；默认 `localhost:1800`、static 数据模式 |
| `albaz build` | 构建当前 Vite renderer，并生成 `@albaz/runtime.json` |
| `albaz preview` | 预览 vite、`./dist` 或 prebuilt frontend；默认 `localhost:1801`、direct 数据模式 |
| `albaz export` | 将 prebuilt frontend 复制到 `./dist` 并写入 runtime config |

`dev` 和 `preview` 支持三种数据模式：

- `static`：把 `--data-dir` 或 `dev.dataDir` 挂载到 `/data`；
- `proxy`：把 `/data` 代理到 `blog.dataEndpoint`；
- `direct`：保留配置端点，由浏览器直接请求，远程服务需要满足 CORS 等访问条件。

`preview --dist-mode` 支持 `vite`、`local`、`prebuilt` 和 `auto`；`auto` 按该顺序查找可用产物。

> [!CAUTION]
> `albaz export` 会替换 `dist` 中已有的普通文件和目录，但不会复制博客数据。部署时仍需确保 `dataEndpoint` 可访问；`dist` 中已有的顶层隐藏文件不会被当前清理逻辑匹配。

## Workspace 包

| 包 | 职责 | 状态 |
| --- | --- | --- |
| [`@albaz/schema`](packages/schema) | runtime config、manifest 与文章数据的共享 Zod 契约 | 可用 |
| [`@albaz/cli`](packages/cli) | 开发、构建、预览、导出与数据服务 | 可用，部分命令仍针对当前 frontend 布局 |
| [`@albaz/frontend`](packages/frontend) | Vue 博客 SPA 与预构建 renderer 静态产物 | 可用 |
| [`create-albaz`](packages/create-albaz) | 生成 prebuilt 消费项目的交互式脚手架 | 可用，目前只有一个模板 |
| [`@albaz/admin`](packages/admin) | 未来的博客管理端 | 尚未实现 |

主要依赖关系是 frontend → schema、CLI → schema。prebuilt 模式从消费项目解析 frontend 的 `./prebuilt` 静态资源入口，因此 renderer 必须是项目的直接依赖；create-albaz 生成的项目已经同时声明 CLI 和默认 frontend。admin 目前与这条链路无关。

## 本地开发

仓库使用 pnpm 10.17.1、TypeScript 6、Vite 7 和 Vitest 4。

```sh
corepack enable
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm build
```

根构建会按 schema → CLI → frontend → create-albaz → admin 的顺序执行。单包命令可以使用：

```sh
pnpm --filter @albaz/schema test
pnpm --filter @albaz/cli typecheck
```

frontend 的发布构建是独立的标准 Vite build；CLI 只用于本地 dev/preview。根构建仍按 workspace 脚本规定的顺序执行。

## 安全边界

当前实现假设博客数据源可信。HTML 正文以及由 Markdown 转换出的 HTML 会直接进入页面，没有内容清洗或隔离；不要把不可信投稿源直接接入现有 frontend。远程数据源的认证、签名、访问控制和 CSP 也尚未定义。

## 当前限制与路线图

- frontend 是客户端渲染的 hash SPA；
- manifest 没有版本与兼容策略，`file` 同时承担路径、路由标识和内容类型；
- store 缓存没有刷新、失效、取消或重试机制；
- 测试目前覆盖 schema、CLI runtime config/build/export/preview 和 frontend 数据请求等行为，尚无组件或完整端到端测试；
- admin 仍是占位包；
- 仓库尚无 CI、lint 和正式发布流程。

近期工作顺序是：版本化 manifest，扩展测试体系，然后在稳定的数据协议上开始实现 admin。

## License

根 package manifest 当前声明为 ISC。仓库尚未补充独立的 `LICENSE` 文件。

## 名字来源

Albaz 的名字来源于游戏王卡片「阿尔白斯之落胤」和「分离烙印」。
