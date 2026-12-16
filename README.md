# Albaz

Albaz 是一套用本地文件写作、用静态网站发布的博客工具。文章和索引独立于网站托管，站点在读者浏览时加载内容。更新 Markdown 或 HTML 文章时，只需同步并发布数据，无须重新构建网站。

- 写作：支持 Markdown、HTML 和 Typst，可在本地 Web 管理界面写作、预览、保存草稿，也能导入已有文件。
- 阅读：公开博客支持搜索和多标签筛选。Markdown 文章之间可以用普通相对链接互相引用。
- 发布：可以手动上传数据，也可以通过 Git 发布。管理界面能查看提交前后的差异，并区分已推送和已在线上生效。

## 界面截图

以下截图来自 ForkKILLET 的博客数据。

**写作：Markdown 分屏编辑与实时预览**

![管理界面左侧编辑 Markdown，右侧预览文章](docs/screenshots/admin-editor.png)

**阅读：在浏览器中渲染 Typst 正文和公式**

![公开博客中的 Typst 文章，包含中文正文与数学公式](docs/screenshots/blog-typst.png)

**版本：同时查看元数据和正文差异**

![文章历史界面显示标签和更新日期的改动，以及用红绿标记的正文增删](docs/screenshots/admin-diff.png)

**发布：审阅待推送提交，分别检查 Git 推送、线上部署和正文依赖**

![发布审阅界面显示待推送提交以及线上部署和正文依赖的状态](docs/screenshots/admin-release.png)

## 快速体验

需要 pnpm 及 Node.js 20.19+（20.x）或 22.12+。

```sh
git clone https://github.com/ForkKILLET/albaz.git
cd albaz
pnpm install --frozen-lockfile
pnpm dev:frontend
```

打开 <http://localhost:1800> 浏览示例博客。在另一个终端、同一目录运行 `pnpm dev:admin`，再打开命令输出的地址即可试用管理界面。默认会编辑仓库里的示例数据；使用自己的数据时，给两个命令都加上 `--data-dir <目录>`。数据目录应包含 `@albaz/index.json`（v1 索引）和索引引用的正文文件。

也可以用 `pnpm create albaz my-blog` 创建独立博客，按提示生成示例数据。使用 `create-albaz@0.2.0` 或更新版本生成的项目，可在安装依赖后运行 `pnpm admin` 打开管理界面。

## 部署

1. 在博客项目的 `albaz.config.yaml` 中，将 `data.endpoint` 指向读者可以访问的地址（例如同站的 `/data/`），将 `data.localDir` 指向本地数据目录（如有）。
2. 对使用预构建前端的项目，运行 `pnpm export`，将生成的 `dist/` 上传到静态托管服务。导出会替换已有产物，不会打包博客数据。
3. 单独发布数据目录，确保 `data.endpoint` 下能访问 `@albaz/index.json`、正文和相关资源。如果数据与站点不在同一个源，数据服务需要允许站点通过 CORS 读取。

本地预览、线上读取远程数据可以共用一份配置：设置 `data.preview: static` 和 `data.build: remote`。这样预览读取本地目录，CI 无需下载博客数据。若有 Typst 文章，请同时设置 `typst.render: browser`。

直接用编辑器改完正文后可运行 `albaz sync` 更新索引。如果数据已用 Git 管理，可以在「设置 → 部署」选择 Git，再到「版本 → 发布和部署」审阅并推送已提交的改动；站点如何从 Git 更新由托管服务决定。

### Typst 文章

默认在构建或导出时用本机 Typst（0.15 或更新版本）编译，正文或依赖变化后需要重新生成站点产物。也可以设置 `typst.render: browser`，让浏览器按需渲染；此时正文、导入文件和图片都需要随数据发布。

浏览器渲染和 Admin SVG 预览默认从 Typst 官方源下载外部包。可在「设置 → Typst」或 `typst.packages.endpoint` 指定镜像，例如 `https://cdn.example.org/typst/`。镜像须提供 `preview/包名-版本.tar.gz` 并允许跨域读取。相对路径按当前站点解析，需自行部署镜像；此设置不影响本机 Typst CLI。

在 Admin 的文章「元数据」中点击「扫描依赖」并保存，浏览器即可提前并行下载本次扫描发现的外部包，包括间接依赖。未扫描的文章仍可按需加载。

## 文档与限制

- [管理界面](packages/admin-frontend/README.md)：编辑、导入、版本和发布。
- [CLI 与项目配置](packages/cli/README.md)：预览、导出、配置和 shell 补全。[文章与发布命令](packages/admin-cli/README.md)有完整参数。
- [数据格式](packages/schema/README.md)：文章索引和正文路径的约定。

项目仍在早期开发。管理界面仅限本机。公开站点在浏览器端渲染，不清洗 HTML，请只接入可信的数据源。

`package.json` 声明的许可证为 ISC。Albaz 得名于游戏王卡片「阿尔白斯之落胤」和「分离烙印」。
