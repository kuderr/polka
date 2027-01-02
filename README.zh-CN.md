<p align="center">
  <img src="assets/polka.png" width="82" height="82" alt="Polka">
</p>
<h1 align="center">Polka</h1>
<p align="center"><b>免费的本地资料库，集中保存链接、笔记和文件。</b><br>收集参考资料，在白板上建立关联，制定学习计划。无需注册。</p>
<p align="center">
  <a href="https://kuderr.github.io/polka/zh-cn.html">官网</a> ·
  <a href="https://github.com/kuderr/polka/releases/latest">下载</a> ·
  <a href="docs/GUIDE.md">使用指南</a> ·
  <a href="docs/MCP.md">连接智能体</a> ·
  <a href="https://github.com/kuderr/polka/releases/latest/download/Polka-Source.zip">源码 ZIP</a>
</p>
<p align="center">
  <a href="README.md">English</a> ·
  <a href="README.ru.md">Русский</a> ·
  <a href="README.es.md">Español</a> ·
  <a href="README.pt-BR.md">Português (Brasil)</a> ·
  <a href="README.de.md">Deutsch</a> ·
  <a href="README.fr.md">Français</a> ·
  <a href="README.ja.md">日本語</a> ·
  <b>简体中文</b>
</p>
<p align="center">
  <a href="https://github.com/kuderr/polka/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/kuderr/polka/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/kuderr/polka/releases"><img alt="最新版本" src="https://img.shields.io/github/v/release/kuderr/polka?label=Polka&color=36735c"></a>
</p>

<img src="site/media/zh-cn/board.png" alt="Unreal Engine 光照学习白板，展示了参考资料、笔记和练习之间的联系。">

<p align="center">
  <a href="https://kuderr.github.io/polka/features-zh-cn.html"><b>功能</b></a> · 简体中文界面演示视频<br>
  <a href="https://kuderr.github.io/polka/server-zh-cn.html"><b>在服务器上运行</b></a> · Linux、systemd 和 SSH 隧道
</p>

应用、浏览器扩展和[官网](https://kuderr.github.io/polka/zh-cn.html)均支持八种语言。你可以在**设置 → 常规 → 语言**中更改应用的显示语言。网站默认使用浏览器的语言，也会记住你手动选择的语言。选择**跟随系统**即可恢复自动选择。

## 从示例开始

1. 在空资料库中选择**试用 Unreal Engine 示例**。资料库会新增六张卡片，**今日计划**中会出现一份包含三个步骤的学习计划。
2. 一次粘贴多条链接。Polka 会检查重复项，并在后台获取可用的标题和预览图。
3. 选中卡片，点击**添加到白板**。按 `N` 放置便签，按 `C` 连接两个图块，按 `Shift+1` 查看整块白板。
4. 返回书架，将卡片拖到项目面板中的**今日计划**。下次打开清单时，你可以从第一个未完成的步骤继续学习。

选择[**添加 → 文件夹**](docs/FOLDER_IMPORT.md)来复制课程文件夹。在目录树中勾选文件，打开**地图**核对所选内容。**已跳过的文件**会列出重复文件及其他跳过原因。

右键点击文件夹、选中的卡片、学习步骤或白板元素，即可查看可用操作。也可以将焦点移到目标上，再按 `Shift+F10`。右键点击书架空白处可以粘贴链接，右键点击白板空白处可以在该位置放置便签。

[设置文件夹同步](https://kuderr.github.io/polka/zh-cn.html#sync) · [连接智能体](https://kuderr.github.io/polka/zh-cn.html#connect) · [比较 1 万到 10 万张卡片的响应时间](https://kuderr.github.io/polka/zh-cn.html#speed)

## 安装

如果只在一台电脑上使用，安装桌面应用就够了。应用内置资料库、网页界面和 MCP 服务器。

桌面应用默认每天检查更改，保留一天的[备份](docs/BACKUPS.md)。你可以通过 [`.polka` 文件](docs/EXCHANGE.md)分享卡片或看板。

| 平台 | 下载 |
| --- | --- |
| Windows x64 · WebView2 | [便携版 EXE](https://github.com/kuderr/polka/releases/latest/download/Polka.exe) · [安装程序](https://github.com/kuderr/polka/releases/latest/download/Polka-Setup.exe) |
| macOS · Apple 芯片和 Intel | [通用版 DMG](https://github.com/kuderr/polka/releases/latest/download/Polka-macOS-universal.dmg) |
| Linux · Debian 12 x64 | [DEB 软件包](https://github.com/kuderr/polka/releases/latest/download/Polka-linux-amd64.deb) |
| Chrome 和 Edge | [扩展程序 ZIP](https://github.com/kuderr/polka/releases/latest/download/Polka-Extension.zip) |
| 自行部署 | [适用于上述三个平台的可选服务器](https://github.com/kuderr/polka/releases/latest/download/Polka-Server.zip) |
| 源代码 | [发行版 ZIP](https://github.com/kuderr/polka/releases/latest/download/Polka-Source.zip) · [当前 main 分支](https://github.com/kuderr/polka/archive/refs/heads/main.zip) |

Windows 版没有发布者签名，macOS 版未经 Apple 公证。操作系统可能会阻止应用启动。请用 [SHA-256 校验值](https://github.com/kuderr/polka/releases/latest/download/SHA256SUMS.txt)核对下载的文件。在 Debian 上，进入下载目录并运行 `sudo apt install ./Polka-linux-amd64.deb`。

在桌面应用中选择**设置 → 资料库 → 打开网页版**，就能在浏览器中使用同一个资料库。通过扩展程序或 MCP 添加的资料会自动出现在已打开的窗口中。GitHub Pages 只托管公开的产品介绍网站。

## 整理资料与安排学习

| 书架 | 学习清单 |
| --- | --- |
| ![一个包含文件夹和六张参考资料卡片的项目](site/media/zh-cn/cards.png) | ![光照课程和今天的三个学习步骤](site/media/zh-cn/study.png) |
| 将卡片拖进文件夹，手动调整顺序或按日期排序。 | 调整步骤顺序，每完成一步就勾选一项。 |

你可以为每个文件夹选择是否显示子文件夹中的资料。**画廊**会完整显示图片。在卡片中可以预览含任务和链接的 Markdown 笔记。在白板上选中一张卡片，点击**聚焦 → 所有相连的元素**，即可查看完整的关联链。进度可记录在当前白板或指定的学习清单中。

- 点击侧边栏[**智能合集**](docs/GUIDE.md#smart-collections)旁的 **+**，按文件夹、标签、类型或日期设置条件。符合条件的新资料会自动加入合集。
- 点击卡片中的[文档预览](docs/PREVIEW.md#document-thumbnails)即可打开阅读器。按 `Z` 切换全屏显示，在卡片中按 `I` 显示或隐藏信息面板。
- 在卡片菜单中打开**使用位置**，即可跳转到卡片所在的文件夹、对应的学习步骤或白板上的具体位置。
- 在文件夹或清单菜单中选择**复制为 Markdown**，即可复制标题和链接。复制学习清单时会一并保留勾选状态。笔记和文件只复制标题。按 `Shift+M` 可以只复制选中的卡片。
- Polka 运行时，在任何应用中按 `Ctrl+Shift+Space` 都能打开**快速输入**。要一次收集多条链接，可以打开“从剪贴板收集”，在五分钟内复制多条链接，检查内容后再保存。
- 在桌面应用菜单中选择[**参考窗口**](docs/REFERENCE.md)，让白板保持置顶。快捷键可用时，在 Mac 上按 `⌥⇧R`，在 Windows 或 Linux 上按 `Alt+Shift+R` 即可显示或隐藏窗口。选择**解锁看板**后，可以移动卡片或拖入图片。
- 按 `Ctrl+K` 打开**搜索**，按 `Ctrl+B` 显示或隐藏侧边栏。在桌面应用中，按 `Ctrl+1` 到 `Ctrl+8` 可按位置切换标签页，按 `Ctrl+9` 切换到最后一个标签页。按 `Alt+1` 打开书架，按 `Alt+2` 打开画廊，按 `Alt+3` 打开列表，按 `Alt+4` 打开白板。macOS 上请用 `⌘` 代替 `Ctrl`，用 `⌥` 代替 `Alt`。你可以在**设置 → 快捷键**中更改切换视图的快捷键。
- 在**设置 → 常规 → 主题**中选择**浅色**或**深色**。选择**跟随系统**后，Polka 会随设备的外观设置自动切换主题。

### Chrome 和 Edge

[连接已解压的扩展程序](https://kuderr.github.io/polka/zh-cn.html#clipper)。在此电脑上打开 Polka，点击扩展程序中的“连接”。确认两边的六位数字一致后，在 Polka 中批准连接。

**默认快捷键** · `Alt+Shift+H` 保存网页或选中的标签页 · `Alt+Shift+J` 添加标签并保存 · `Alt+Shift+K` 保存网页和截图 · `Alt+Shift+L` 保存视频当前播放位置。

在 Mac 上用 `Option` 代替 `Alt`。

## 连接智能体

在桌面应用中打开**设置 → 智能体 · MCP**，从列表中选择你的智能体。页面会显示两个文本框，每个都有复制图标。

- 若要手动设置，请复制**连接命令**并在终端运行。如果显示的是配置片段，请将其添加到客户端设置中。
- 若要让智能体自行设置连接，请复制**智能体提示词**并发送到对话中。

连接成功后，可以试着请智能体制定学习计划。

> 从我保存的资料中找出三份与 Unreal Engine 光照相关的内容，为每份资料设计一道实践练习。保存前先让我看看学习计划。

默认情况下，智能体可以读取和添加资料。只有授予**完全访问**权限后，智能体才能将卡片移入回收站。MCP 无法清空回收站。兼容的客户端支持 `today`、`sources`、`study` 和 `board` 四个提示词。可查看[连接界面](site/media/zh-cn/preferences.png)或 [Codex、Claude Code、Cursor 等客户端的配置示例](docs/MCP.md)。

### 单独安装 MCP 服务器（可选）

在存放资料库的电脑上运行以下命令之一。脚本会核对 ZIP 文件的 SHA-256 校验值，仅安装服务器，并保留客户端的现有设置。

**Windows x64 · PowerShell 5.1+**

```powershell
& { $p = "$env:TEMP\polka-$([guid]::NewGuid()).ps1"; try { Invoke-WebRequest -UseBasicParsing https://kuderr.github.io/polka/install.ps1 -OutFile $p -ErrorAction Stop; & $p } finally { [IO.File]::Delete($p) } }
```

**macOS · Linux x86_64**

```sh
curl -qfsSL --proto '=https' --proto-redir '=https' https://kuderr.github.io/polka/install.sh | sh
```

将终端显示的路径设为命令，将 `--mcp` 设为参数。如需在 Codex 中注册，请使用 `-Client codex` 或 `--client codex`。参阅[首次启动和配置示例](docs/MCP.md#standalone-installation)。

## 数据存储与同步

Polka 将资料库保存在本机。启用链接预览后，Polka 会访问相应的公开网站。智能体可能会将读取的文本发送给模型提供商。

- **要在不自建服务器的情况下同步资料**，请在两台电脑上打开**设置 → 资料库 → 选择文件夹**。先在第一台电脑上选择 iCloud Drive、OneDrive、Dropbox 等服务的本地文件夹。等上传完成后，再在第二台电脑上选择同一个文件夹。Polka 会将文件和资料库目录保存在其中，由网盘客户端负责传输。每台电脑各自保留一份本地 SQLite 数据库。请一次只在一台电脑上编辑。如果更改发生冲突，Polka 会保留两个版本，让你选用其中一个。同步文件夹未经加密。[文件夹设置与恢复方法](docs/FOLDERS.md)
- **只需迁移一次时**，选择**设置 → 备份 → 保存 ZIP**，然后将压缩包导入空资料库，例如新 Mac 上的资料库。ZIP 中的资料未经加密，请妥善保管。
- **要让多台设备共用一个数据库**，可以[在 Linux 服务器上运行 Polka](docs/SERVER.md)，通过 SSH 隧道或专用网络内的 HTTPS 连接。在桌面应用中打开**设置 → 资料库 → 连接到其他资料库**。

## 开发

安装 Node.js 24.13 或更高版本、Rust 和 [Tauri 2 所需的依赖项](https://v2.tauri.app/start/prerequisites/)。仅构建服务器时无需安装桌面环境相关的库。

```sh
git clone https://github.com/kuderr/polka.git
cd polka
npm ci
npm start
```

在项目目录中构建独立服务器并运行测试。

```sh
npm run server
npm test
npm run test:browser
npm run test:load
```

要运行浏览器测试，可以安装 Chrome，或运行 `npm exec -- playwright-core install chromium --no-shell` 并设置 `CHROME_CHANNEL=chromium`。桌面应用基于 Tauri 2，界面使用 React 和 shadcn/ui 构建。Rust 负责处理 SQLite 数据库、本地 HTTP 服务器和 MCP。

[构建指南](docs/GUIDE.md#development) · [验证结果与性能](docs/STATUS.md) · [网站与版本发布](docs/PUBLISHING.md) · [更新日志](CHANGELOG.md) · [第三方声明](docs/THIRD_PARTY.txt)

## 许可证

Polka 采用 [MIT 许可证](LICENSE)。分发软件副本或软件的实质性部分时，请保留版权声明和许可声明。第三方组件各自适用其原有许可证。
