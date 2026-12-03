# 巴别塔阅读 · Babel Tower Reader

> 为读英文原版书而做的本地优先阅读器：AI 双语对照、逐句讲解、生词本与 Anki 导出、多端同步。
> Windows（Electron）+ Android（Capacitor），无账号，AI 用你自己的 API Key。

[![CI](https://github.com/ItooAlex/babel-tower-reader/actions/workflows/ci.yml/badge.svg)](https://github.com/ItooAlex/babel-tower-reader/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Latest release](https://img.shields.io/github/v/release/ItooAlex/babel-tower-reader)](https://github.com/ItooAlex/babel-tower-reader/releases)

> 状态：v1.1.1。Windows 便携版可直接运行；Android 目前提供 debug/beta APK。两者都未做商业代码签名，安装时系统可能提示未知开发者。
>
> 名称说明：本项目与任何其他名为 “Babel Reader” 的产品或组织无关联。仓库名使用 `babel-tower-reader` 以降低混淆；正式商用或上架应用商店前请自行完成商标检索。

---

## 它解决什么问题

读英文原版书的阻力不在“不认识单词”，而在三件事：

1. **读不下去**——一页查十次词，节奏全断。
2. **查了记不住**——查词结果散落在浏览器标签里，从不复习。
3. **换设备就丢**——手机上读到第 7 章，回到电脑还得翻。

巴别塔阅读把这三件事收进一个本地应用：句级双语对照让你不打断地读完一段；双击查词 + 一键入库；生词按 FSRS 排期复习，可导出 Anki；进度、生词、摘录通过 WebDAV 或同步文件夹在 Windows 与 Android 之间流动。

## 功能

**阅读**

- 支持 EPUB / TXT / Markdown / HTML / FB2
- 自研分栏分页引擎：CSS 多栏 + 栏宽可调，翻页无整页重排；跨设备用“章节 + 段落”定位，不依赖页码
- 排版面板：字体（衬线/无衬线/等宽）、字号、行高、字距、段距、页宽、两端对齐、连字符，五种纸色（纸白/米黄/护眼绿/灰/夜间）
- 目录抽屉、章节跳转、阅读进度、键盘翻页（←/→、PgUp/PgDn）、点击左右区域翻页、触屏滑动
- PDF 已停止支持：新导入会被拒绝；旧书架记录保留并标注，可移除，但不再进入阅读器

**AI 辅助（自带 Key）**

- 双语对照：整段译文附在段后，或逐句对照（句下小字），随翻页自动预取，已翻译内容永久缓存
- 单句精读：点句子 → 右侧面板给出通顺译文、直译、句法骨架、语法点、关键词、语气提示
- 双击查词：词形还原、音标、词性、语境释义、英文释义、例句、搭配、CEFR 难度、词源提示
- 支持 DeepSeek / OpenAI / Anthropic Claude / Google Gemini / Xiaomi MiMo / Moonshot / 智谱 GLM / 阿里通义 / SiliconFlow / OpenRouter / Ollama / 任意 OpenAI 兼容接口
- 结果按“原文哈希”缓存，重读同一页不重复计费；并发可调

**生词与复习**

- 生词释义由 AI 生成，可手动修改、补充笔记
- FSRS-6 间隔重复：根据每次评级的记忆稳定度/难度调度，支持目标记忆率、最大间隔、每轮复习与新词上限
- 复习界面：先看词与挖空例句回忆，翻面看释义，四档按钮显示 FSRS 预测的下次间隔，支持 1–4 快捷键
- 每次评级写入本地复习日志，供统计与后续参数优化；旧 SM-2 生词首次复习时自动迁移，不丢到期时间
- 摘录：句子 + 译文 + 自己的笔记，四种颜色，可导出 Markdown，可跳回原文

**Anki 导出**

- 生成标准 `.apkg`（schema 11，`collection.anki2` + `media`），双击即可导入 Anki，自带卡片模板与 CSS
- 4 套预设：语境记忆（挖空）/ 极简词卡 / 反向回忆 / 自定义
- 自定义模板可用 14 个字段任意拼装，实时预览
- 另提供 `.txt`（TSV）导出，适合已有自己的笔记类型

**同步与备份**

- WebDAV（坚果云 / Nextcloud / 群晖 / 通用 DAV）或任意同步文件夹（OneDrive、Syncthing、局域网共享）
- 单向全量 + 字段级合并：进度按书取新，生词/摘录按 id 与 `updatedAt` 取新，复习日志按 id 追加合并，删除用墓碑标记
- 书籍文件可选一并上传（`books/<id>.<ext>`），换设备可直接下载
- 本地备份 `.babelbak`：清单 + 阅读数据 + 复习日志 + 原书文件打成一个 zip；恢复为合并语义，不会清空现有数据

## 安全与隐私

- **没有账号、没有服务端**。书籍、笔记和复习记录默认只在本机 IndexedDB。
- **AI Key 不进设置、备份或同步文件**。Electron 使用系统凭据库 `safeStorage` 加密；Android 使用 Android Keystore 加密保存。
- **Electron 渲染进程不再读取 Key**。AI 请求由主进程构建 URL 与鉴权头；WebDAV 请求由主进程附加 Basic Auth。渲染进程只有 `secretHas` 布尔查询和写入入口，没有 `secretGet`，也没有通用 HTTP 代理。
- **新服务地址需要用户确认**。自定义 Base URL 或 WebDAV 主机首次使用时，主进程会弹窗确认；公网明文 HTTP 默认拒绝。
- **无遥测**。项目不收集使用数据。AI 请求会把你选中的书页文本发给你自己配置的模型服务商；同步会把数据发给你自己配置的 WebDAV。
- **Android 仍是 beta**：Android Keystore 负责静态加密，但 WebView 发起请求时仍会在 JS 层持有明文 Key；完整的 Android 原生网络 broker 尚未完成。详见 [SECURITY.md](SECURITY.md)。

## 截图

| | |
| --- | --- |
| ![书架](docs/screenshots/01-书架.png) | ![阅读器](docs/screenshots/02-阅读器-逐句双语.png) |
| 书架：生成式封面、继续阅读、进度 | 逐句双语：句下小字译文，随翻页预取 |
| ![AI 精读](docs/screenshots/03-AI精读.png) | ![查词](docs/screenshots/04-查词卡片.png) |
| 点句：译文、直译、句法、语法点、词汇 | 双击：音标、词性、语境义、例句、搭配 |
| ![生词本](docs/screenshots/05-生词本.png) | ![Anki](docs/screenshots/06-Anki导出.png) |
| 生词本：来源、复习状态、标签 | Anki 导出：四套模板 + 自定义字段 + 实时预览 |
| ![目录](docs/screenshots/08-目录.png) | ![排版](docs/screenshots/09-排版.png) |
| 目录抽屉 | 排版面板：字号、行距、版心、主题、双语模式 |

手机端（390×844）：

| | | |
| --- | --- | --- |
| ![手机书架](docs/screenshots/10-手机-书架.png) | ![手机阅读](docs/screenshots/11-手机-阅读.png) | ![手机生词](docs/screenshots/12-手机-生词本.png) |

## 下载

从 [GitHub Releases](https://github.com/ItooAlex/babel-tower-reader/releases/latest) 下载：

- Windows：`BabelReader-<version>-portable.exe`（免安装）或 NSIS 安装包
- Android：`BabelReader-<version>-android.apk`（当前为 debug/beta，未签名）
- 每个 Release 附带 `SHA256SUMS.txt`，下载后请校验

`release/` 目录是本地构建输出，不进入 Git 仓库；仓库只保存源码和可在 CI 重现的构建脚本。

## 快速开始

要求 Node.js 24+、npm 10+；Windows 构建还需要 Windows 10/11，Android 构建需要 JDK 21 与 Android SDK 35。

```powershell
npm ci
npm run dev          # 浏览器模式：http://localhost:5173
npm run build        # 类型检查 + Vite 构建
npm test             # 单元测试（Vitest）
```

### Windows

```powershell
npm run electron:dev       # 开发：Vite + Electron 热更新
npm run electron:portable  # 便携版 → release/
npm run electron:build     # portable + NSIS 安装包
```

### Android

```powershell
npm run build
npx cap sync android
cd android
./gradlew assembleDebug    # → android/app/build/outputs/apk/debug/app-debug.apk
```

用 Android Studio 打开 `android/` 也可以。发布签名 APK 需要自己的 keystore，并通过环境变量或 GitHub Secrets 注入；不要把 keystore 提交到仓库。

### 只在浏览器里试

```powershell
npm run dev
```

浏览器模式下没有原生文件对话框和系统凭据库；AI Key 只保存在内存，刷新后需要重新输入。浏览器模式无法防御 XSS，不建议用来看不可信来源的书。

## 配置 AI

设置 → AI 服务 → 选服务商 → 填 API Key。默认 DeepSeek（性价比高，中英互译稳定）；长句语法分析可换 Claude；Gemini 有免费额度；Xiaomi MiMo 走 OpenAI 兼容接口（Token Plan 需换成专属 Base URL）；Ollama 可完全离线。

也可以选“自定义 OpenAI 兼容接口”，填任意 `baseUrl`（如 `https://api.moonshot.cn/v1`、自建的 one-api / new-api 网关）。首次使用新主机会由主进程弹窗确认；公网 `http://` 默认拒绝，请使用 HTTPS。

## 配置同步

设置 → 多端同步 → 选 WebDAV 或文件夹：

- **坚果云**：`https://dav.jianguoyun.com/dav/你的目录`，用户名是邮箱，密码用“应用密码”
- **Nextcloud**：`https://your.host/remote.php/dav/files/用户名/Books`
- **文件夹**：仅 Windows 支持，选一个 OneDrive/Syncthing 目录；Android 没有桌面文件桥，只能用 WebDAV

两台设备填同一个目录，打开“在此设备启用同步”，点“立即同步”即可。开启“启动时自动同步”后，每次启动最多触发一次，且距上次同步不足 30 分钟会跳过。冲突策略是字段级“新者胜”，不会整包覆盖。

> Android 默认只允许 HTTPS，明文 HTTP 只放行 `localhost`/`127.0.0.1`。如果 WebDAV 或 Ollama 在局域网用 HTTP，Android 会被系统拦截；请改用 HTTPS 域名或反向代理。Windows 对局域网明文地址会弹确认框后放行。

## 键盘快捷键

| 键 | 作用 |
| --- | --- |
| ← / →、PgUp / PgDn | 翻页 |
| Esc | 关闭面板/弹层 |
| 双击单词 | 查词 |
| 单击句子 | AI 精读 |
| 1 / 2 / 3 / 4 | 复习评级（再来/困难/良好/简单） |
| 空格 | 复习翻面 |

## 技术栈

React 19 + TypeScript + Vite 7 + zustand；Electron 37（Windows）；Capacitor 7（Android）；IndexedDB 存储；sql.js 生成 Anki 数据库；JSZip 处理 EPUB / 备份 / apkg；ts-fsrs 提供 FSRS-6 调度。

没有原生模块，没有服务端，`npm ci` 之后即可构建两端。

## 目录结构

```text
babel-tower-reader/
├─ electron/            Electron 主进程、preload、AI/WebDAV broker
├─ src/
│  ├─ core/             与 UI 无关的内核
│  │  ├─ import/        EPUB / TXT / MD / HTML / FB2 解析
│  │  ├─ text/          断句、分词、HTML → Block
│  │  ├─ ai/            协议适配、流式、缓存、prompt、任务
│  │  ├─ anki/          apkg 生成与模板
│  │  ├─ sync/          WebDAV / 文件夹、合并策略
│  │  ├─ storage.ts     IndexedDB 读写
│  │  ├─ secrets.ts     凭据边界
│  │  ├─ srs.ts         FSRS-6 调度与旧卡迁移
│  │  └─ backup.ts      .babelbak 导入导出
│  ├─ ui/
│  │  ├─ views/         书架、阅读器、生词本、复习、摘录、设置
│  │  ├─ reader/        分页引擎、AI 面板
│  │  ├─ anki/          Anki 导出弹窗
│  │  └─ components/    图标、基础控件
│  └─ styles.css        全部样式（纸·墨·朱砂）
├─ android/             Capacitor 工程（生成物不入库）
├─ build/               应用图标源资产
├─ test/                单元测试、样例 EPUB、手动 E2E
├─ docs/                架构、使用指南、截图
└─ .github/             CI、Release、Issue/PR 模板
```

## 测试

```powershell
npm test                       # Vitest 单元测试
node test/make-sample-epub.mjs # 生成样例书
npm run build
npx vite preview --port 4173   # 另开一个终端
node test/mock-ai.mjs          # 假 AI 服务（另开一个终端）
node test/smoke.mjs            # 界面冒烟 + 截图
node test/fsrs-check.mjs       # 旧 SM-2 迁移、FSRS 评级、复习日志
node test/backup-fsrs-check.mjs
node test/pdf-removal-check.mjs
node test/ai-test.mjs
node test/verify-apkg.mjs
node test/mobile-shots.mjs
```

桌面端真实运行验证（需要先启动打包后的 exe 并带调试端口）：

```powershell
.\release\win-unpacked\BabelReader.exe --remote-debugging-port=9222
node test/electron-check2.mjs      # broker、safeStorage、AI、WebDAV 路径拒绝
node test/electron-secrets-check.mjs
node test/electron-ui.mjs          # 导入、双语、查词、入库
```

`test/shots/` 下会生成各页面截图。

## 已知限制

- EPUB 只保留文字与图片，不执行书内脚本与自定义 CSS（避免版式被书里样式破坏）
- 暂不支持 DRM（无法支持）、MOBI/AZW3（可用 Calibre 转 EPUB）
- PDF 已停止支持；旧 PDF 书架记录会保留提示，但无法打开，请先转换为 EPUB/TXT 后重新导入
- 整章提要、语法深挖、长句简化尚未接入界面；当前只提供双语、单句精读、查词
- 同步是“手动/启动时”触发，最多每 30 分钟一次；没有后台常驻或退出时同步
- FSRS 目前使用官方 FSRS-6 默认权重；复习日志已经落库，但还没有做基于个人历史的最小化参数训练
- v1.1.0 把 IndexedDB 升到版本 3；1.0.4 及更早版本不能直接打开同一份数据，降级前请先导出备份
- Android 端 AI 请求由 WebView 直接发起，无流式输出（首字延迟略高，结果一致）
- Android 默认只允许 HTTPS；局域网明文 HTTP 仅放行回环地址，Ollama/WebDAV 请用 HTTPS 或反向代理
- Android 端尚未完成原生网络 broker；Key 在 Android Keystore 中静态加密，但 WebView 发起请求时仍会在 JS 层持有明文
- Windows 与 Android 构建均未做商业代码签名；正式分发前请自行签名

## 贡献

- 开发环境、提交规范、测试要求见 [CONTRIBUTING.md](CONTRIBUTING.md)
- 安全问题请不要开公开 Issue，按 [SECURITY.md](SECURITY.md) 私密报告
- 参与本项目即表示同意遵守 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)

## 许可证

代码使用 [MIT License](LICENSE)。第三方依赖与 Electron/Chromium 许可见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

项目名称、图标和 “巴别塔阅读 / Babel Reader” 字样不随 MIT 授予商标权；详见 [NOTICE](NOTICE)。本项目与任何其他同名产品无关联。
