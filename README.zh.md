<div align="center">

# Open Code Review for DeepSeek Harness

**用你正在对话的模型审查代码。**
阿里 Open Code Review 负责挑选变更文件、解析审查规则；DSH Agent 负责读代码、给结论。无需额外 API Key，也不用手动配置第二个模型。

[![npm](https://img.shields.io/npm/v/dsh-open-code-review?color=2f6fed&label=npm)](https://www.npmjs.com/package/dsh-open-code-review)
[![GitHub release](https://img.shields.io/github/v/tag/mocilukalbj/dsh-open-code-review?label=release)](https://github.com/mocilukalbj/dsh-open-code-review/releases)
[![CI](https://img.shields.io/github/actions/workflow/status/mocilukalbj/dsh-open-code-review/test.yml?branch=v0.2.1&label=CI)](https://github.com/mocilukalbj/dsh-open-code-review/actions)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)
[![DSH](https://img.shields.io/static/v1?label=DSH&message=0.3.0-rc.1%20%E2%86%92%200.4.0-rc.2&color=6f42c1)](#兼容性)
[![Node](https://img.shields.io/badge/Node-%E2%89%A522-339933?logo=node.js&logoColor=white)](#环境要求)

**[English](README.md)** · 简体中文

```sh
dsh plugin --profile web add dsh-open-code-review@0.2.3 --save-exact --ignore-scripts
```

</div>

> **社区适配插件**，不是阿里或 DeepSeek 官方插件。默认模式下由当前 DSH 会话模型完成审查；
> OCR 独立审查模型作为可选模式提供。委托模式不运行 OCR 完整的独立 Agent、评论定位与反思流程。

## 为什么需要它

代码审查最需要的是证据，而不是感觉。直接对模型说"帮我 review 一下改动"，常见结果是：
文件范围靠猜、项目审查规则被忘掉，甚至没真正检查就给出"没有问题"。

这个插件把工作拆成三段：

- **确定性的部分交给 [阿里 Open Code Review](https://github.com/alibaba/open-code-review)**（`ocr`）：计算工作区、分支区间或单个提交的变更文件，应用排除规则，并按路径解析适用的审查规则。不调用模型。
- **审查本身留在 DSH**：当前 Agent 读取选中的代码，用会话模型给出问题、位置和严重程度。默认模式不需要第二个 Key，看到代码的仍然只是你当前 DSH 会话背后的模型。
- **执行交给宿主**：原生工具、DSH 沙箱、审批、取消和进程生命周期统一管理，而不是一条不受控的 shell 命令。

想用 OCR 自己的审查模型？开启可选的完整模式，代码会发送到你在 OCR 中配置的端点。

## 你会得到什么

- ✅ **无需额外 API Key** —— 默认模式直接复用当前 DSH 会话模型。
- ✅ **确定性的审查范围** —— 未提交改动、`from..to` 分支区间或单个提交；规则请求支持 1–200 个路径。
- ✅ **尊重项目规则** —— 按路径解析 OCR 的 `rule.json`，不靠提示词猜。
- ✅ **原生工具 + 技能** —— `ocr_preview`、`ocr_rules`、`ocr_health` 和 `/open-code-review`。
- ✅ **默认沙箱化** —— 走 DSH 托管子进程；只有单次审批才能获得更宽权限，拒绝即失败关闭。
- ✅ **干净的生命周期** —— 取消、超时、插件卸载都会停止并等待所属进程退出。
- ✅ **版本固定、离线可用** —— 内置 OCR 1.15.2，审查期间不下载、不检查更新。
- ✅ **可选 Web 设置卡** —— 默认收在托管审查开关之后；打开后可在浏览器里检测已全局安装的 OCR（或手动填路径）、确认并启用托管模式；卡片不要求 API 密钥、不编辑 OCR 配置文件，默认仍是委派模式（真实 Web 宿主端到端验证待补，见升级说明）。
- ✅ **六个已验证内核** —— DSH 0.3.0-rc.1、rc.2、rc.4、rc.5、0.4.0-rc.1 与 0.4.0-rc.2，由加载真实 DSH 服务的集成测试覆盖。

## 工作原理

```mermaid
flowchart LR
  U["/open-code-review<br/>或自然语言"] --> P["ocr_preview<br/>变更文件 · 范围 · 排除"]
  P --> R["ocr_rules<br/>按路径解析规则"]
  R --> A["当前 DSH Agent<br/>用你的模型读代码"]
  A --> O["审查结论<br/>证据 · 位置 · 严重程度"]
  S["DSH 沙箱 · 审批 · 子进程"] -.-> P
  S -.-> R
```

OCR 提供确定性的文件筛选和规则解析，Agent 负责审查。改动较大时应分批审查并维护覆盖清单，
避免悄悄漏掉文件。

## 快速开始

**1. 安装**到实际使用的 profile：

```sh
dsh plugin --profile web add dsh-open-code-review@0.2.3 --save-exact --ignore-scripts
```

也可安装同版本的 GitHub Release 包：

```sh
dsh plugin --profile web add https://github.com/mocilukalbj/dsh-open-code-review/releases/download/v0.2.3/dsh-open-code-review.tgz --ignore-scripts
```

本地项目目录同样可以：

```sh
dsh plugin --profile web add /绝对路径/dsh-open-code-review --ignore-scripts
```

**2. 启用并重载。** 如果 `dsh-open-code-review` 尚未启用，在宿主的插件管理里启用它，
再按提示重载/重启。当前会话没有刷新工具和技能列表时，开启新会话。

**3. 开始审查。**

```text
/open-code-review 审查当前未提交的修改，用中文报告，重点检查逻辑错误和安全缺陷。
```

也可以直接说"相对 main 审查当前分支"或"审查 commit `abc1234`"。默认只审查、不改代码；
只有明确要求"审查并修复"时，Agent 才会修改。

直接按包名或 Release 地址安装不依赖社区目录；市场提交细节见
[marketplace/README.md](marketplace/README.md)。

## 环境要求

- **DSH**：准入窗口（`>=0.3.0-rc.1 <0.3.1-0 || >=0.4.0-rc.1 <0.4.1-0`）内的内核；已验证的六个内核见[兼容性表](#兼容性)。窗口内但未经验证的内核可加载，但不作验证承诺。可选 peer `@deepseek-ai/dsh-typert-protocol` 只用于启用 Web 设置卡，缺失时委托模式不受影响。
- **Node.js 22+**、Git 2.41+，以及一个本地 Git 工作区。
- **标准 DSH 服务**：`tools`、`skills`、`subprocess`、`sandboxPolicy`、`sandbox`。官方 base/web 配置已包含；自定义组合还需加入技能消费插件（`@deepseek-ai/dsh-tool-skill`），用于展示和调用技能。自 0.2.2-rc.1 起，工具 dispatch 由组合挂载的 executor（`@deepseek-ai/dsh-tool-executor-native`）承担，`dsh-base` 默认已挂载。
- **OCR 随插件固定**：`@alibaba-group/open-code-review@1.15.2`。可选原生包覆盖 Linux、macOS、Windows 的 x64/arm64；请保留 npm/pnpm 的可选依赖。上游带 `postinstall`，但本插件直接调用原生二进制，无需该脚本，安装时使用 `--ignore-scripts`。审查期间不会下载或更新任何包。

## 使用方式

| 范围 | 怎么问 |
| --- | --- |
| 未提交的工作区改动 | `/open-code-review` 或"审查当前改动" |
| 分支区间 | "相对 `main` 审查 `feature/x`" |
| 单个提交 | "审查 commit `abc1234`" |
| 指定规则 | 传入 OCR 的 `rule` 文件，或使用仓库里的 `.opencodereview/rule.json` |
| 审查并修复 | "审查并修复这些问题" —— 只有这时 Agent 才改代码 |

`repo` 默认取**当前会话的工作目录**，不是 DSH 进程目录。解析优先使用已挂载的 DSH
`workingDirectory` 服务，回退到 `session.header.cwd`；无 Agent 的调用必须提供绝对路径。
分支区间用 `from` + `to`（`to` 默认 `HEAD`）；`commit` 与 `from`/`to` 互斥。

工具输出保留上游 JSON 字段，不把问题压缩成猜测的 schema。委托协议要求
`schema_version: "1"`；无效 JSON、非零退出、取消调用和输出截断都按失败处理，
绝不冒充"审查通过"。例外是完整模式（非预览）`ocr_review`/`ocr_scan` 的部分失败：
OCR 可能以非零码退出却仍写出完整 JSON 报告，此时报告会被保留并标记为失败（见下文），
不会被丢弃，也不会当作通过。

## 工具与模式

| 工具 | 默认 | 用途 |
| --- | --- | --- |
| `ocr_health` | 开启 | 检查内置或自定义 OCR 二进制能否运行并报告其版本。不调用模型、不测试凭据。 |
| `ocr_preview` | 开启 | 工作区/分支/提交的文件筛选、排除原因和范围信息。不调用模型。 |
| `ocr_rules` | 开启 | 为 1–200 个路径按内容分组返回规则。不调用模型。 |
| `ocr_review` | 可选 | OCR 用自己配置的模型执行完整独立审查，支持工作区、提交与分支区间模式。 |
| `ocr_scan` | 可选 | 无需 Git diff 的整文件扫描，由 OCR 用自己配置的模型执行。 |
| `ocr_llm_test` | 可选 | 检查 OCR 独立模型端点的连通性。 |

默认只暴露三个确定性工具和审查技能；完整模式需显式设置 `enableManagedReview: true`，会再增加其余三个工具。

### Web 设置卡（托管模式可选启用）

在 Web profile 中，插件设置页会显示一张 **Open Code Review — 托管模式** 卡片，
面向已在本插件之外全局安装 OCR 并配置好 OCR 提供商的用户。它本身不改变任何
设置：未经你确认，默认仍是委派模式（`enableManagedReview: false`，只有
`ocr_health` / `ocr_preview` / `ocr_rules` 和 `/open-code-review` 技能）。卡片默认收在**托管审查**开关之后——打开开关后（或托管已在保存的配置中启用时）才展示 OCR 检测与配置界面。

1. **检测。** 打开开关时自动检测（也可用**重新检测**）。每个候选会显示路径、
   版本、安装渠道和解析后路径；第一个通过的候选默认选中，也可改选其他。只读的
   提供商框显示已配置的提供商/模型名和 OCR 配置文件名。
2. **或手动填路径。** 未找到候选、或想使用指定二进制时，填写原生
   `opencodereview` 可执行文件的绝对路径，点击**测试此路径**。
3. **可选：测试 LLM 连接。** **测试 LLM 连接**是独立的显式动作：会向所配置的
   OCR 端点发出真实模型请求（单独计费）并报告结果。
4. **确认并启用。** **启用托管评审**会打开确认面板；只有点击**确认并启用**才
   保存。保存通过宿主设置服务只写入 `ocrPath` + `enableManagedReview: true`
   两个字段，且在重新加载/重启 DSH 后才生效（工具列表未刷新时请新建会话验证）。

确认面板的披露与卡片的保证：

- **端点外发与单独计费。** 托管工具运行时，你的代码会被发送到 OCR 中配置的
  提供商端点，并由该提供商单独计费。OCR 模型调用不使用你的 DSH 凭据。
- **不写密钥、不改 OCR 配置。** 卡片没有任何凭据输入框，不写入 API 密钥，
  也绝不改写 `~/.opencodereview/config.json`。提供商状态只读：只显示提供商与
  模型名，配置文件只显示最后两段路径（一般为 `.opencodereview/config.json`）。
- **重载后生效。** 托管工具在重载/重启后才出现；所选 `ocrPath` 保存后立即对委托工具生效。

**检测顺序。** 候选只在文件系统层面枚举——查找过程不启动任何进程；候选的版本
探测随后走沙箱化 runner。先按顺序搜索 `PATH` 中的目录，再搜索已知回退目录
（`NPM_CONFIG_PREFIX`、`NVM_BIN` 与 `~/.nvm/versions/node/*/bin`、Homebrew 前缀
`/opt/homebrew`、`/usr/local`、`/home/linuxbrew/.linuxbrew`；Windows 上还有
`%APPDATA%\npm`），最后搜索 `@alibaba-group/ocr-<platform>-<arch>/bin` 下的
npm 全局布局。`ocr` / `ocr.cmd` / `ocr.ps1` / `ocr.exe` 只是路标，只会跟随它指向的原生
二进制。候选按字面路径去重，最多探测 8 个。校验要求绝对、无 NUL、文件名恰好
为 `opencodereview`（Windows 上为 `opencodereview.exe`）、指向已存在的普通
可执行文件；保存时宿主端会再校验一次。仅检测不会改变任何设置。

**运行时优先级另算。** 保存后，`ocrPath` 非空的二进制会成为本插件所有工具使用
的 OCR（`ocr_health` 此时报告 `source: custom`）；`ocrPath` 留空则继续使用
包内固定的 OCR 1.15.2。

**手动 YAML 等价写法。** 任何 profile 都可以在 `cordis.patch.yml` 里手写同样的
设置（卡片需要带宿主设置与远程服务的 Web profile；缺失时卡片显示明确错误，
委派模式照常工作）：

```yaml
- id: open-code-review
  config:
    ocrPath: /绝对路径/opencodereview
    enableManagedReview: true
```

编辑后重载/重启，托管工具才会注册。

**禁用 / 回退。** 在卡片中点击**禁用托管评审**（或在 YAML 中设
`enableManagedReview: false`）只关闭托管模式，已保存的 `ocrPath` 会保留，
委派工具照常可用。如需完全回到包内二进制，再把 `ocrPath` 清空为 `''`。
两种变更都需重载后生效。

| 现象 | 检查方向 |
| --- | --- |
| 未找到可用的 OCR 二进制 | 先全局安装 OCR（如 `npm install -g @alibaba-group/open-code-review`），用上游 OCR CLI 配置提供商，再**重新检测**——或手动填写原生二进制的绝对路径。卡片的检测说明会列出每个候选的探测失败原因（含 `sandbox-denied`）。 |
| 手动路径被拒 | 路径必须为绝对路径、文件名恰好是 `opencodereview` / `opencodereview.exe`、是已存在的普通文件、且可执行（POSIX）。相对路径、`.cmd`/`.ps1` 垫片、JS 启动器和裸 `ocr` 都会被拒，卡片会显示宿主给出的原因。 |
| 提供商显示“未配置” | 有效 OCR 配置（配置了 `ocrHome` 时用它，否则是 `~/.opencodereview/config.json`）中没有设置提供商。请用上游 OCR CLI 配置——卡片只读取它、从不显示密钥。委派模式不受影响。 |
| Windows 上只有 `ocr.cmd` / `ocr.ps1` | 属正常情况——垫片只是路标。检测会跟随它找到原生 `opencodereview.exe`；手动填路径时请填这个 `.exe`，不要填垫片。 |
| 卡片不可用、或保存被拒 | 当前 profile 可能没有挂载宿主设置或远程（Web 网关）服务。请使用上面的手动 YAML 并重载。设置冲突时，卡片会提示重新检测后重试。 |

斜杠命令 `/ocr-health` 与 `/ocr-preview` 对应默认工具，`/ocr-review` 与 `/ocr-scan` 对应完整模式工具。宿主 profile 挂载 `@deepseek-ai/dsh-commands` 时四者会自动注册；未挂载时只是没有这些命令，工具照常可用。

`ocr_preview`、`ocr_rules`、`ocr_review` 支持 `background_file` Markdown 背景文件（与内联 `background` 互斥；原始上限 1 MiB / 清洗后 8000 字符）。

增强的 `ocr_review` 选项包括：`analysis`（附带行为与影响分析报告）、`effort`（`low`/`medium`/`high`）、`plan`、`resume`、`preview`（只看范围、不调模型）、token 预算（`max_tokens_budget`、`analysis_max_tokens_budget`）和单次调用的 `provider`/`model` 覆盖。部分运行失败时，OCR 可能以非零码退出却仍写出完整 JSON 报告；该报告会被保留并附带明确的 `failed` 元数据，绝不冒充审查通过。自 OCR 1.14.13+ 起，工作区模式的审查会快照工作区，因此在只读沙箱下需要单次扩权（`sandbox_permissions` + `justification`）。

## 兼容性

| DSH 内核 | 状态 |
| --- | --- |
| `0.3.0-rc.1` | ✅ 已验证 —— 真实 Linux 集成测试（上一默认锁文件内核，0.1.7 在辅助 checkout 中复验）；CI 矩阵覆盖 macOS/Windows |
| `0.3.0-rc.2` | ✅ 已验证 —— 真实 Linux 集成测试（上一默认锁文件内核，0.1.8 在辅助 checkout 中复验）；CI 矩阵覆盖 macOS/Windows |
| `0.3.0-rc.4` | ✅ 已验证 —— 真实 Linux 集成测试（上一默认锁文件内核，0.1.9 在辅助 checkout 中复验）；CI 矩阵覆盖 macOS/Windows |
| `0.3.0-rc.5` | ✅ 已验证 —— 真实 Linux 集成测试（上一默认锁文件内核，dispatch 经由原生根注册表）与真实 `0.3.0-rc.5` CLI 安装/卸载冒烟验证；CI 矩阵覆盖 macOS/Windows |
| `0.4.0-rc.1` | ✅ 已验证 —— 真实 Linux 集成测试（上一默认锁文件内核，Cordis 4.3.0 / Schemastery 3.21.0 / Loader 1.3.0，dispatch 经由原生根注册表）；CI 矩阵覆盖 macOS/Windows |
| `0.4.0-rc.2` | ✅ 已验证 —— 真实 Linux 集成测试（默认锁文件内核，Cordis 4.3.0 / Schemastery 3.21.0 / Loader 1.3.0，dispatch 经由原生根注册表）；CI 矩阵覆盖 macOS/Windows |
| 窗口内其他内核 | 准入但未经验证，不作集成承诺，使用前请自行验证。窗口外版本（`0.3.0-rc.1` 之前的 host、`0.4.0-alpha.*` 及 `0.3.1`/`0.4.1`/`0.5.0` 线）被 `engines.dsh` 拒绝；`0.3.0-rc.1` 之前的 host 继续使用插件 `0.1.8` 或更早版本。 |

插件 **0.1.3**（GitHub 草稿 Release，从未发布到 npm）加入了对 0.2.1-rc.5 的版本准入，**0.1.4** 加入 0.2.2-rc.1（该内核把工具 dispatch 拆给由组合挂载的 executor），**0.1.5** 新增支持 0.2.2-rc.3 与 0.2.2-rc.5，**0.1.6** 新增支持 0.3.0-rc.1（该内核由 `dsh-base` 挂载根注册表提供者替代 executor），**0.1.7** 新增支持 0.3.0-rc.2，**0.1.8** 新增支持 0.3.0-rc.4，**0.1.9** 新增支持 0.3.0-rc.5，并自此不再准入 0.3.0-rc.1 之前的 host（继续使用插件 0.1.8 或更早版本）。插件自身使用的 API 没有变化，且真实宿主 `dsh-base` 默认已挂载对应提供者，对用户暴露的工具照旧。**0.2.0** 将内置 OCR 升级到 1.15.2，并新增 `ocr_health`、斜杠命令、`background_file` 支持和可选的 `ocr_scan`；上述已验证内核不变。**0.2.1** 新增准入 DSH `0.4.0-rc.1`，并保留四个已验证的 `0.3.0` 内核。**0.2.2** 新增准入 DSH `0.4.0-rc.2`，并保留上述已验证内核。**0.2.3** 将把 `engines.dsh` 从精确验证名单改为上述滚动准入窗口，已验证内核名单不变。逐版本 API 说明见 [UPGRADE.zh.md](UPGRADE.zh.md)，实际验证范围与边界见
[VALIDATION.md](VALIDATION.md)。

## 安全与执行模型

所有 OCR 调用都经过 DSH 的托管子进程和会话沙箱：

- **失败关闭**：沙箱不可用、扩权被拒或审批通道缺失都会报错，绝不降级为无沙箱执行。
- **单次扩权**：传 `sandbox_permissions` 必须同时给 `justification`，并走宿主审批通道。
- **进程归属**：取消、超时和插件卸载会终止并等待所属子进程（含后代）退出。
- **不泄露环境密钥**：DSH 会清理凭据形态的环境变量；`forwardEnv` 只列变量**名称**，不存值；诊断信息会脱敏。
- **无隐藏更新器与遥测**：直接调用 OCR 原生二进制并设置 `OCR_NO_UPDATE=1`，不启动 npm 启动器的后台更新检查；`OTEL_METRICS_EXPORTER=none` 同时关闭 OCR 指标导出。
- **本机执行**：这是本地 DSH 插件，不负责把二进制部署到远程容器。

## 配置

在相应 profile 的 `cordis.patch.yml` 覆盖该行（支持配置界面的宿主也可用生成表单）：

```yaml
- id: open-code-review
  config:
    enableManagedReview: false
    delegateTimeoutMs: 60000
    reviewTimeoutMs: 900000
    maxOutputBytes: 8388608
    ocrPath: ''
    ocrHome: ''
    forwardEnv: []
```

| 配置项 | 说明 |
| --- | --- |
| `enableManagedReview` | 是否提供 `ocr_review`、`ocr_scan`、`ocr_llm_test`（挂载 `@deepseek-ai/dsh-commands` 时同时提供 `/ocr-review` 与 `/ocr-scan`），默认关闭。 |
| `ocrPath` | 可选的 OCR **原生可执行文件绝对路径**，不能是 shell 命令、JS 文件或 `.cmd`；留空使用包内固定版本。自定义版本需支持委托 JSON schema 1。 |
| `ocrHome` | 可选的 OCR 持久化 CLI 存储绝对目录（`OCR_HOME`，OCR 1.14.5+ 支持）；留空使用 OCR 默认位置。 |
| `delegateTimeoutMs` | 委托命令超时，1,000–300,000 ms，默认 60,000。 |
| `reviewTimeoutMs` | 完整审查超时，1,000–3,600,000 ms，默认 900,000。 |
| `maxOutputBytes` | 输出上限，4 KiB–64 MiB，默认 8 MiB；超限明确报错。 |
| `forwardEnv` | 明确允许传给 OCR 的环境变量**名称**，如 `[DEEPSEEK_API_KEY]`，不是密钥值。 |

完整模式需先用上游 CLI 配置好 OCR 模型，再开启 `enableManagedReview`。插件沿用已有的
`~/.opencodereview/config.json`，不会复制 DSH 凭据或覆盖 OCR 配置。该模式会向 OCR 端点
发送代码并写入 OCR 会话记录，可能需要一次更宽文件权限的审批；默认委托模式不需要这些配置。

在 Web profile 中，[Web 设置卡](#web-设置卡托管模式可选启用)通过宿主设置服务写入的正是
`ocrPath` + `enableManagedReview` 这两个字段——与此处手写完全等价。它不写入 API 密钥、
不改写 `~/.opencodereview/config.json`，且变更在重载/重启后才生效。

## 常见问题

**默认模式会把代码发给阿里吗？**
不会。默认模式下 OCR 只在本地做文件筛选和规则解析，代码由当前 DSH 会话模型审查。
只有你主动开启完整模式，才会访问 OCR 配置的端点。

**需要单独申请 API Key 吗？**
默认模式不需要；完整模式使用你在 OCR 里配置的模型。

**已启用托管模式却看不到 `ocr_review` / `ocr_scan`？**
托管工具只在加载时且 `enableManagedReview` 为 true 时注册。启用后请重载/重启 DSH
（工具列表未刷新时新建会话）；仍不可见时检查最终合成配置与 preset 的工具过滤。

**怎样关掉托管模式、或回到包内 OCR？**
在设置卡中点击**禁用托管评审**，或把 `enableManagedReview` 设为 `false`——两者都会
保留已保存的 `ocrPath`。如需回到包内固定二进制，再把 `ocrPath` 清空为 `''` 并重载。

**为什么工具名是 `ocr_*`？**
上游 Open Code Review 缩写为 `ocr`，插件沿用了这套命名。

**支持哪些平台？**
通过 OCR 的可选原生包支持 Linux、macOS、Windows，并在三平台 CI 中验证。

**大 PR 能审吗？**
可以，但建议分批审查并维护覆盖清单。默认输出上限 8 MiB，超限会明确报错，而不是给出残缺的"审查通过"。

**沙箱拦截了怎么办？**
按正常流程修复原因，或带 `justification` 申请一次更宽的 `sandbox_permissions`。
插件不会绕过沙箱。

## 更新与卸载

```sh
dsh plugin --profile web add dsh-open-code-review@<版本> --save-exact --ignore-scripts
dsh plugin --profile web remove dsh-open-code-review
```

dsh-market 能发现 npm 上的新版本，实际应用仍受宿主的包脚本策略约束。升级插件会一起升级它固定的
OCR 依赖，不影响另外安装的全局 OCR。禁用/卸载会移除工具与技能，但不会删除已有的 OCR 配置和
审查历史。升级、回滚与发布流程见 [UPGRADE.zh.md](UPGRADE.zh.md)。

## 开发与验证

```sh
npm ci --ignore-scripts
npm run check
npm test
npm run test:integration
npm pack --ignore-scripts
```

集成测试通过真实 Cordis Loader 加载 DSH 服务和本插件，然后在真实 DSH 沙箱中、于临时 Git 仓库里
运行打包的 OCR 二进制。自 0.2.2-rc.1 起，测试套件会挂载组合提供的工具 executor 并使用其批量
结果格式，借助代际检测让同一套测试继续运行于旧内核。平台沙箱不可用时测试会失败，不会悄悄绕过隔离。测试不需要模型密钥；
模型审查质量和在线 API 连通性不在这些确定性测试的范围内。

包内直接提供 JavaScript，源码安装不需要 `prepare` 构建；Web 卡 bundle 为预构建并随包提交（`npm run build` 从 `client-src/` 重新生成 `client/client.js`）。原生 OCR 来自阿里的可选平台包，
保留这些依赖并用 `--ignore-scripts` 跳过生命周期脚本即可。

## 来源与许可

Apache-2.0，上游来源见 [NOTICE](NOTICE)。审查工作流改编自阿里 Open Code Review 的委托技能，
OCR 实现直接使用其官方 npm 包。参考：
[委托文档](https://github.com/alibaba/open-code-review/blob/main/pages/src/content/docs/en/integrations/delegate.md) ·
[DSH bundle 文档](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/publish.md)。

---

如果这个插件让你的审查更有据可依，点个 ⭐ 能让下一个人更容易找到它。
