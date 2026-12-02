# CodeTint（码彩）

中文 | [English](README.en.md)

粘贴一段代码，按它**是什么**上色，而不是按字符长相上色：这是定义、调用、类型引用，还是一个导入。旁边给出文件的结构大纲和值得留意的代码异味，需要时可以一键格式化。

**在线使用：<https://iphsiibl.github.io/CodeTint/>**

[![CI](https://github.com/Iphsiibl/CodeTint/actions/workflows/ci.yml/badge.svg)](https://github.com/Iphsiibl/CodeTint/actions/workflows/ci.yml)

![CodeTint 截图：深色主题下，TypeScript 代码按语义角色着色，右侧是结构大纲、问题清单与统计](docs/assets/codetint-dark.png)

全部在浏览器里运行：没有后端，没有账号，代码不离开本机。

## 它能做什么

- 支持 TypeScript、TSX/JSX、JavaScript、JSON、Python 和 CSS；语言默认自动检测，也可以手动指定。
- 用 17 种语义角色给每个片段上色，定义、调用、类型引用、导入互不相同。
- 从语法树读出文件结构：导入、导出、函数、类、类型、接口、枚举和顶层常量，以及样式表里的规则，按真实包含关系嵌套，并标注行号与行数。
- 报告九类代码异味（嵌套过深、超长行、超长函数、参数过多、宽松相等、控制台输出、TODO 标记、空 catch、`var` 声明），阈值用 1,882 个真实文件校准，每条都带严重级别和解释。
- 深色、浅色、高对比度三套配色；高对比度在模拟色觉缺陷下校验。界面中英双语，默认跟随浏览器语言。
- 颜色之外还有别的线索：悬停标出角色名，点击高亮同名符号，纯文本视图随时可用。
- 复制代码、生成不经过服务器的分享链接；用过的语言在断网后仍能分析。
- 输入过大或语言无法识别时明确降级并说明原因，而不是默默失败。

## 准确性

角色映射与 TypeScript 编译器 API 逐 token 对照，统计对象是真实项目文件：

| 语言       | 文件数 | 角色一致率 |
| ---------- | -----: | ---------: |
| TypeScript |     40 |     98.95% |
| TSX        |     40 |     99.57% |
| JavaScript |     54 |     99.28% |

测量方法、失败样本与取舍记录在[证据报告](docs/specs/0001-codetint-v1-evidence.md)，完整的产品范围见[设计文档](docs/specs/0001-codetint-v1.md)。

## 怎么做的

- **纯前端 + Worker**：tree-sitter 的 wasm 语法在 Web Worker 里解析，分析不阻塞输入。
- **三套独立的 query**：着色、大纲、异味各读各的 query stack，分析核心对具体语言一无所知；语言相关的节点名只出现在 `src/core/queries/authored/*.scm` 与 `src/languages/` 里。
- **格式化和着色分开**：格式化器的包按需加载，只在点击「格式化」时付出代价。TypeScript、TSX/JSX、JavaScript 与 JSON 由 Prettier 格式化，Python 由与 Black 兼容的 Ruff 格式化。
- **资产可缓存**：语法、query 文件与格式化器的包进 Cache API，服务 worker 预缓存应用外壳，断网可用。
- 配色是数据（`src/palette/`），界面文案集中在 `src/i18n/`；领域词汇见 [GLOSSARY.md](GLOSSARY.md)，评审规则见 [CODING_STANDARDS.md](CODING_STANDARDS.md)。

## 本地运行

```sh
npm ci
npm run dev        # http://localhost:5173/CodeTint/
npm test           # 单元测试
npm run e2e:fresh  # 浏览器测试（首次先运行 npm run e2e:install）
npm run typecheck
npm run format
```

开发服务器和线上一样挂在 `/CodeTint/` 子路径下，本地能打开的链接线上同样能打开。提交前 husky 会格式化暂存文件、跑类型检查和单元测试；CI 再跑一遍完整套件，包括浏览器测试。

## 部署

推送到 `main` 并通过检查后，CI 用官方 Pages actions 把 `dist/` 发布到 <https://iphsiibl.github.io/CodeTint/>；pull request 只跑检查、不发布。部署路径由 `config/site.ts` 里的 `/CodeTint/` 决定。

在自己 fork 里部署时，需要在仓库 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**。

## 文档

| 文档                                                   | 内容                              |
| ------------------------------------------------------ | --------------------------------- |
| [设计文档](docs/specs/0001-codetint-v1.md)             | v1 的产品范围、技术决策与验收标准 |
| [证据报告](docs/specs/0001-codetint-v1-evidence.md)    | 每个决策怎么测的、数字是多少      |
| [v2 设计文档](docs/specs/0002-codetint-v2.md)          | 下一章：Python、CSS、HTML、YAML   |
| [v2 证据报告](docs/specs/0002-codetint-v2-evidence.md) | v2 的新增测量                     |
| [实现计划](docs/plans/)                                | 每张票对应的落地计划              |
| [原型](prototypes/)                                    | 支撑证据报告的可运行测量          |
| [GLOSSARY.md](GLOSSARY.md)                             | 领域词汇                          |
| [CODING_STANDARDS.md](CODING_STANDARDS.md)             | 评审执行的五条规则                |
| [AGENTS.md](AGENTS.md)                                 | 本仓库的 agent 技能配置           |

## 许可证

[MIT](LICENSE) © 2026 Iphsiibl
