# 更新、兼容与 DSH 接入维护说明

适用项目：[`dsh-open-code-review`](https://github.com/mocilukalbj/dsh-open-code-review)。
记录日期：2026-12-29。本说明区分**已经验证的行为**和**未来版本的适配方案**；不承诺未经测试的新版本兼容。

## 1. 当前版本基线

| 层 | 当前基线 | 更新关系 |
| --- | --- | --- |
| 本插件 | `0.2.2` | 在 `0.2.1` 能力集上新增 DSH `0.4.0-rc.2` 准入；发布后同版本 npm 包与 GitHub Release 均可作为更新来源。 |
| Open Code Review | `@alibaba-group/open-code-review@1.15.2` | 精确固定的运行依赖，随插件版本升级。 |
| OCR 委托协议 | `schema_version: "1"` | `delegate preview` / `delegate rule` 的 JSON 契约。 |
| DSH | `0.3.0-rc.1` / `0.3.0-rc.2` / `0.3.0-rc.4` / `0.3.0-rc.5` / `0.4.0-rc.1` / `0.4.0-rc.2` | DSH 服务 peers（含可选的 `dsh-commands`、`dsh-working-directory` 与仅供 Web 设置卡动态加载的 `dsh-typert-protocol`）声明滚动准入窗口 `>=0.3.0-rc.1 <0.3.1-0 || >=0.4.0-rc.1 <0.4.1-0`（单一数据源 `scripts/hosts.js`）；窗口内已验证内核仍为上列六个，窗口内未验证内核可加载但不作承诺，`0.4.0-alpha.*`、`0.4.1-alpha.1` 等 alpha 以及 `0.3.1`/`0.4.1`/`0.5.0` 线不准入。默认开发内核为 `0.4.0-rc.2`（Cordis `4.3.0`、Schemastery `3.21.0`、Loader `1.3.0`）。插件 `0.1.9` 起不再准入 `0.3.0-rc.1` 之前的 host（`0.1.x`/`0.2.x`），继续使用插件 `0.1.8` 或更早版本。 |
| Node.js | 22+ | 已验证 Node 22（CI）与 Node 24（本机）；其他主版本仍需验证。 |
| 接入方式 | 本地 Host Cordis bundle + 原生工具 + 可选 Slash Command + Skill + Web 设置卡（可选，下一版） | 默认仍使用当前会话模型完成审查；设置卡只在用户确认后经宿主设置服务写入 `ocrPath` + `enableManagedReview`，重载后才暴露托管工具。 |

Linux、macOS、Windows 的确定性测试已通过，见 [VALIDATION.md](VALIDATION.md)。完整 DSH CLI 安装、调用、卸载验证在 Linux 完成。独立 OCR 模型的在线连通性和审查质量不属于这些测试的验证范围。

**三个版本独立变化：**更新 DSH 不会自动升级本插件；更新全局 OCR 不会改变本插件默认调用的 OCR；更新插件才会带入它固定的新 OCR 依赖。设置 `ocrPath` 后调用的是指定程序，例外情况需要另行管理版本。

## 2. 当前是怎样接入 DSH 的

```text
profile/package.json 的 dsh.profile.bundles
  → 插件 package.json 的 dsh.bundle.patch
  → cordis.patch.yml 注册 open-code-review
  → lib/index.js 注入 Host 服务
      ├─ tools：ocr_health / ocr_preview / ocr_rules（可选 ocr_review / ocr_scan / ocr_llm_test）
      ├─ commands（可选注入）：/ocr-health / /ocr-preview（可选 /ocr-review / /ocr-scan）
      ├─ skills：open-code-review 审查流程
      └─ workingDirectory（可选）→ sandboxPolicy → sandbox → subprocess → OCR 原生程序
```

默认模式：OCR 提供健康检查、文件筛选和规则，DSH 当前 agent 读取代码并完成审查。可选的 `enableManagedReview` 才注册 `ocr_review`、`ocr_scan`、`ocr_llm_test` 以及 `/ocr-review`、`/ocr-scan`，使用 OCR 独立配置的模型。两种模式不能当成同一条执行流程。

- `dsh.bundle` 负责安装和加载，单独声明 `dsh.client` 不够。Host 工具与 Skill 不依赖浏览器界面；Web profile 额外挂载设置卡时，浏览器端（`client/client.js`，由 `client-src/client.js` 构建）只负责检测与确认展示，持久化全部在 Host 端 `lib/card.js` 经设置服务完成，卡不可用不影响默认工具。
- Host 服务通过 `peerDependencies` 使用运行中 DSH 的实现；`devDependencies` 供开发和独立测试使用。
- 工具与 Skill 注册在 Host 层。Agent 的工具过滤、preset、Skill 消费插件仍会影响实际可见性；只看到安装记录不等于会话已经能调用。
- `repo` 默认来自调用会话的工作目录，不是 DSH 服务进程的启动目录。
- 沙箱、审批、取消、超时和卸载由当前 Host 接口协同处理。升级时不能只验证命令能运行，还要验证这些行为仍然成立。
- DSH `0.2.2` 起，工具注册与工具派发分离：`ctx.tools` 只做注册表，实际执行由组合挂载的 **executor** 承担（`dsh-base` 在 `0.2.2` 线默认挂载 `@deepseek-ai/dsh-tool-executor-native`，在 `0.3.0` 线改为挂载根注册表提供者 `@deepseek-ai/dsh-tool-registry-native`，PTC executor 默认关闭）。本插件仍然只注册工具，不需要自己挂 executor 或根注册表；但独立测试组合必须显式挂载对应的派发提供者，否则派发不可用。

### Web 设置卡与托管模式启用（下一版，未发布）

- **构成。** 浏览器端 `client-src/client.js`（构建产物 `client/client.js`）注册到 `plugins.bundle.config` 槽位（key = 包名 `dsh-open-code-review`）；Host 端 `lib/card.js` 通过 `installCardRemote` 注册 Remote 服务（命名空间 `openCodeReview`，方法 `probe` / `validate` / `providerStatus` / `llmTest` / `apply` / `disable`）。两者均为可选：`lib/card.js` 经动态导入加载（缺少 `@deepseek-ai/dsh-typert-protocol` 时仅卡不可用），`lib/index.js` 对卡后端的安装整体 try/catch，宿主组合缺少设置或远程服务时，卡显示具名错误、保存被拒（提示手写 `cordis.patch.yml`），已注册的默认工具与 Skill 不受影响。
- **检测优先级（`lib/detect.js` 的 `enumerateOcrCandidates`）。** 只做文件系统枚举、不启动进程：先按顺序搜索 `PATH` 目录，再搜索回退目录（`NPM_CONFIG_PREFIX`、`NVM_BIN`、`~/.nvm/versions/node/*/bin`、Homebrew 前缀 `/opt/homebrew`、`/usr/local`、`/home/linuxbrew/.linuxbrew`；Windows 上另有 `NPM_CONFIG_PREFIX` 与 `%APPDATA%\npm`），最后是显式 npm 全局布局（`@alibaba-group/ocr-<platform>-<arch>/bin/opencodereview[.exe]`）。`ocr` / `ocr.cmd` / `ocr.ps1` / `ocr.exe` 垫片只被跟随到其指向的原生二进制；候选按字面路径去重，卡端最多探测 8 个，每个候选的版本探测走沙箱化 runner。
- **路径校验（`validateOcrPath`，探测、手动测试与保存三处共用）。** 必须是绝对、无 NUL、文件名恰好为 `opencodereview`（Windows 上不区分大小写地为 `opencodereview.exe`）、已存在的普通文件，POSIX 上须可执行。它比运行时 `packagedBinary` 的 `ocrPath` 分支更严：`.cmd` / `.bat` / `.ps1` / `.js` 垫片、裸 `ocr`、相对路径一律拒绝并给出原因。注意运行时优先级另算：保存后 `ocrPath` 非空即成为全部工具的 OCR（`ocr_health` 报 `custom`），留空则使用包内固定版本——检测本身不改变运行时。
- **持久化与披露。** `apply` 经宿主设置服务 `settings.update('open-code-review', { ocrPath, enableManagedReview: true })` 写入 profile 的 patch 文件；`disable` 只写 `enableManagedReview: false`，保留 `ocrPath`。两个字段均为 volatile、运行时经 `liveConfigView` 实时读取：`ocrPath` 保存后立即影响全部工具的二进制选择，托管工具则只在插件加载时按 `enableManagedReview` 注册（斜杠命令与工具同用加载时快照，避免命令/工具不一致），因此两端都返回 `reloadRequired` / `restartRequired: true`，启用状态的变化必须重载/重启（必要时新建会话）才生效。卡端启用为两步确认，确认面板明示：托管工具运行时代码发往所配置 OCR 提供商端点、由提供商单独计费、不使用 DSH 凭据。`llmTest` 是独立的显式按钮，发出真实模型请求（同样单独计费）。
- **不变的边界。** 卡端与 Host 端都不写 API 密钥、都不改写 `~/.opencodereview/config.json`；`providerStatus` 只读有效 OCR Home（`ocrHome` 有值时用它，否则 `~/.opencodereview`）下的 `config.json`，只返回提供商与模型名和配置文件路径，卡端再把路径缩为最后两段展示。配置提供商仍须用上游 OCR CLI 在插件之外完成。
- **回退。** 卡端**禁用托管评审**或手写 `enableManagedReview: false` 只关托管模式（保留路径）；再把 `ocrPath` 清空为 `''` 才回到包内固定二进制。两种变更均需重载。手动等价写法与卡端写出的字段完全相同，只是落点在 profile 的 `cordis.patch.yml`。
- **验证状态。** 单元与无头卡片测试已覆盖检测/校验/脱敏/确认后保存/禁用/冲突等行为（见各测试文件）；但真实 Web 网关端到端（挂载、检测、确认保存、重载后工具出现、禁用回退）与设置修订号冲突往返尚未在真实 `0.3.0`/`0.4.0` Web profile 上手工验证，发布前不得宣称已在真实宿主验证。已验证宿主名单仍只以 `scripts/hosts.js` 的 `VERIFIED_HOSTS` 六个为准，滚动窗口内其他内核只准入、不作验证宣称。

参考：[DSH bundle 发布](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/publish.md)、[工具服务](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/core/tools/README.md)。链接跟随上游主分支，具体实现应与目标内核版本一起核对。

## 3. 用户如何升级插件

### 先确认实际运行的环境

查看 DSH 界面中的内核版本、当前 profile 和插件列表，并在终端检查：

```sh
dsh --version
dsh --profile web --dump-config
```

将 `web` 替换为实际 profile。`--dump-config` 可能包含配置内容，只在本机查看，不把完整输出贴到公开 issue。

CLI、桌面应用和系统服务可能使用不同的内核、`DSH_HOME` 或 profile。不要仅凭终端的版本号认定桌面内核相同，也不要只在另一个 profile 中完成安装。检查应用/服务的实际启动方式；桌面应用拥有专属 profile 时，优先使用应用自身的插件管理入口。

升级前备份实际 profile 的 `package.json`、`pnpm-lock.yaml`、`pnpm-workspace.yaml` 和 `cordis.patch.yml`，以及自己配置过的 OCR 配置文件。备份留在本机，不提交凭据、会话数据或用户配置到插件仓库。

### 安装指定版本

选择已经发布、兼容当前 DSH 的版本。本次 DSH `0.4.0-rc.2` 适配使用 **0.2.2**；以后升级时替换为实际目标版本。推荐通过 npm 包安装：

```sh
dsh plugin --profile web add dsh-open-code-review@0.2.2 --save-exact --ignore-scripts
```

也可从 [Releases](https://github.com/mocilukalbj/dsh-open-code-review/releases) 安装同版本的打包产物：

```sh
dsh plugin --profile web add https://github.com/mocilukalbj/dsh-open-code-review/releases/download/v0.2.2/dsh-open-code-review.tgz --ignore-scripts
```

手动使用 Release 升级时推荐带版本的 URL。`releases/latest/download/dsh-open-code-review.tgz` 便于首次安装和市场展示，但固定 URL 的缓存及解析行为不适合作为“这次一定更新了”的证据。安装后核对插件版本、OCR 依赖版本及运行状态。

本插件自身无构建/安装脚本，但上游 OCR 依赖带有 `postinstall`。本插件直接使用 optional dependencies 提供的平台二进制，无需运行该脚本；安装时使用 `--ignore-scripts`，不必全局允许构建。不要使用 `--omit=optional` / `--no-optional`。

热重载启用时，Host 可以应用配置变更；若界面要求重启、profile 为启动时加载、或现有 agent 未刷新能力，应在当前任务结束后重载/重启，并新建会话验证。不要在审查进程尚未结束时更换其运行环境。

验证：插件处于启用且 active 状态；新会话能加载 `/open-code-review`；对小型临时 Git 仓库调用预览和规则，结果范围正确。已有自定义 preset 若隐藏工具，需要在该 preset 的正常配置入口中调整可见性。

### npm 404 历史与安装来源（2026-09-30；2026-10-20 更新）

`0.1.1` 刚发布 GitHub Release 时，同名 npm 包尚未发布，所以市场的按包名更新曾报 `E404`。该问题已在 2026-09-30 通过发布同版本 npm 包解决；`0.1.2` 继续把同一份已验证的 Release 包同步到 npm。

已核对的 dsh-market `1.66.6` 会对 Release tarball 安装查询 npm 的 `latest`。现有 Release 安装若与 npm `latest` 同版本，不会触发“有新版本”，也不会自动改写 profile 的安装来源。需要立即改用 npm 更新链时，先等运行中的 Agent 结束，再在**实际使用的 profile**执行：

```sh
dsh plugin --profile web add dsh-open-code-review@0.1.9 --save-exact --ignore-scripts
```

随后检查 profile `package.json` 的 `dependencies.dsh-open-code-review` 已从 GitHub URL 切换为 npm 版本，并核对锁文件、已安装版本及工具状态；按 Host 提示重载或重启，新建会话验证。未来 npm `latest` 高于已装版本时，市场才能提示更新；实际安装仍取决于 Host 的包脚本策略。Market Update API v1 复用同一更新流程，不能靠插件元数据让 Release URL 按 GitHub Release 自动跟踪。

以后按第 7 节的工作流，将 GitHub Release 的**同一份已验证包**同步到 npm；检查 `npm view dsh-open-code-review@<版本> version dist.integrity`、实际安装和 Host 兼容性。稳定版使用 npm `latest`，预发布版使用 `next`。npm 已发布版本不可覆盖。目录会自动发现符合映射规则的 npm 包；不要在市场条目手写 `npm:` 字段，当前目录校验不接受该字段。稳定的 `tarball` 地址可作为备选安装源保留。

参考：[npm 发布公开包](https://docs.npmjs.com/creating-and-publishing-unscoped-public-packages/)、[市场目录 npm 说明](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/contributing.md#npm-package--npm-包optional--可选)。

## 4. Open Code Review 升级的维护流程

上游：[仓库](https://github.com/alibaba/open-code-review)、[发布记录](https://github.com/alibaba/open-code-review/releases)。先选定目标版本，不在用户的一次审查任务中自动安装最新版。

### 需要检查的变化

| 上游变化 | 本仓库需要核查的位置 |
| --- | --- |
| 命令、参数、默认值或退出码变化 | `lib/arguments.js`、`lib/runner.js`；特别是 `--from` / `--to` / `--commit`、路径分隔 `--`。 |
| 委托 JSON schema 或字段变化 | `parseResult()` 与工具输出；不兼容版本应明确失败，不能把解析失败解释为无问题。 |
| 文件筛选、重命名、删除、排除规则变化 | 集成测试与 Skill 的完整覆盖清单。包括 staged / unstaged / untracked 和未产生首个提交的仓库。 |
| 规则来源或历史提交语义变化 | `ocr_rules` 的参数传递、规则分组，以及 README / Skill 的说明。当前规则文件来自当前检出版本。 |
| npm 平台包名、二进制路径或平台支持变化 | `packagedBinary()`、optional dependencies；确认仍可直接调用原生程序。 |
| 独立模型配置、环境变量、会话目录变化 | 可选完整模式、`forwardEnv`、沙箱写权限及超时。不要自动复制 DSH 模型凭据。 |
| 自动更新、下载或遥测行为变化 | 核对新版本原生程序实际行为；不能仅假设绕过 npm 启动器就排除了未来新增的副作用。 |

### 修改与验证步骤

1. 在开发分支选择一个具体 OCR 版本，保持精确依赖。例如在 Bash 中设置实际目标后运行：

   ```sh
   OCR_TARGET=填入已核对的版本号
   npm install --save-exact "@alibaba-group/open-code-review@$OCR_TARGET" --ignore-scripts
   ```

2. 同步更新 `package-lock.json`。当前 `scripts/check-package.js` 也硬编码了 OCR `1.15.2` 的断言，必须同步更新或改为统一的版本基线；不能删掉检查来掩盖版本差异。
3. 按上表调整适配代码及有意义的行为测试。若 schema 变化，先决定是否明确迁移到新协议；不要盲目接受任意 JSON。
4. 更新 `NOTICE` 中的上游版本/来源，以及 README、本文的兼容表和验证报告。
5. 运行检查及跨平台 CI，并在隔离的 DSH profile 中安装新 tarball、实际调用、卸载。独立模型相关变化另行进行经授权的小范围在线验证，报告其模型/配置与限制，不在日志中记录密钥。
6. 发布新的插件版本，保留旧 Release，最后才更新生产环境。

`ocrPath` 只适合明确指定、单独验证的原生程序，不是永久绕过依赖锁定的升级通道。必须知道它的版本；不能填 shell 命令、JS 启动器或 `.cmd` 文件。

## 5. DSH 升级的维护流程

上游：[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)、[插件开发文档](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/index.md)。

**先验证新内核，再更新日常环境。**当前 DSH 服务 peers 与 `engines.dsh` 同为滚动准入窗口 `>=0.3.0-rc.1 <0.3.1-0 || >=0.4.0-rc.1 <0.4.1-0`（插件 `0.1.9` 起不再准入 `0.3.0-rc.1` 之前的 host，这些 host 继续使用插件 `0.1.8` 或更早版本；窗口内已验证宿主仍只以 `scripts/hosts.js` 的六个名单为准）。窗口内未验证内核只准入、不作验证宣称；DSH 的插件准入检查会读取对应服务的 peer 声明，`optional` peer 也不代表可以忽略 Host 的版本准入检查。

| 接口边界 | 必须验证的契约 |
| --- | --- |
| Bundle / Cordis Loader | `dsh.bundle.patch`、patch 合成顺序、插件 named exports、服务注入与 Config 默认值。 |
| 工具 | `defineTool`、参数/输出 schema、`execute(args, exec)`、错误结果及并发调度约定。 |
| 会话、preset、工具呈现 | `exec.agent.session.header.cwd`、工具继承/过滤、native / PTC 呈现和现有 agent 的刷新行为。 |
| Skill | `ctx.skills.register()` 的目录、作用域、可调用性，以及会话是否提供 Skill 加载工具。 |
| 进程 | `spawn()`、`done`、输出读取、截断判断、`terminate()`、`waitForExit()` 与子进程退出范围。 |
| 沙箱与审批 | `sandboxPolicy.resolve()`、`sandbox.confine()`、单次审批及拒绝/runner 故障的识别。 |
| 生命周期 | `ctx.effect()` 释放顺序；卸载先取消并等待在途调用，再撤销工具和 Skill。 |
| 包解析 | Host 共享依赖与开发依赖的解析，避免安装出第二套 Cordis/工具服务实例。 |

适配步骤：

1. 记录旧内核版本和安装方式，保留可恢复的内核、profile 与必要的应用数据备份。
2. 另行安装/选择目标内核，使用隔离的 `DSH_HOME` 测试；仅创建新 profile 并不能保证与日常环境的凭据/数据完全隔离。不要修改 `HOME` 来实现隔离。
3. 根据目标内核实际发布的包更新所有相关 DSH peers 和开发测试依赖；独立版本的 Cordis、Schemastery、Loader 需要分别核对，不能机械改成 DSH 版本号。
4. 预发布版本遵循 SemVer 的专门匹配规则。若要兼容多个 prerelease 系列，按已验证版本声明明确范围或 `||` 分支；不要认为一个很宽的版本区间一定包含未来所有 `-rc`。
5. 按上表调整代码和必要的测试，再做完整 Host 启动、会话可见性、预览/规则、取消、超时、卸载、沙箱拒绝和旧版本回归验证。
6. 只把实际验证过的组合写入兼容表并发布新插件。跨 DSH 大版本的破坏性适配，应保留旧版本可安装，而不是覆盖原 Release 资产。

插件 `0.2.2` 已针对 DSH `0.4.0-rc.2` 适配，并保留 `0.3.0-rc.1` / `0.3.0-rc.2` / `0.3.0-rc.4` / `0.3.0-rc.5` / `0.4.0-rc.1` 支持。自 `0.1.9` 起不再准入 `0.3.0-rc.1` 之前的 host（`0.1.7-rc.2` 至 `0.2.2-rc.5`，继续使用插件 `0.1.8` 或更早版本）。窗口内的后续 rc 只准入、不作验证宣称；`0.4.0-alpha.*`、`0.2.3-alpha.*`、`0.3.0-alpha.*` 以及 `0.3.1`/`0.4.1`/`0.5.0` 线均不在准入窗口内。不要把 `allow-version`、强制安装或关闭沙箱当作兼容性修复；它们不能改变真实的接口契约。

### 0.2.0-rc.2 兼容更新记录（2026-09-30）

- 实际 web 内核与 CLI 均为 `0.2.0-rc.2`。旧插件 `0.1.0` 在运行中返回 `incompatible-version`，五项 DSH 服务 peer 仅允许 `0.1.7-rc.2`，因此未加载。
- 核对目标内核发布产物后，`dsh-tools`、`dsh-skill`、`dsh-subprocess`、`dsh-sandbox`、`dsh-sandbox-policy` 的 `lib` 与旧内核完全一致；Cordis `4.0.4`、Schemastery `3.18.4` 保持一致。本次保留原生 bundle + tools + Skill 接入及执行实现。
- `0.1.1` 将 DSH peers 和 `engines.dsh` 改为明确的双版本 `||` 声明，将默认开发依赖与锁文件更新到 `0.2.0-rc.2`，OCR 仍固定为 `1.12.10`。
- CI 增加两个 DSH 内核 × Linux / macOS / Windows 的六种组合。集成测试校验实际加载的服务版本，防止只修改测试标签却仍测到旧依赖。
- DSH 的版本 guard 根据 `@deepseek-ai/dsh-*` peers 判断准入；`optional` 或只放宽 `engines.dsh` 不会解决拒绝加载。本次不需要版本豁免。

验证结果与范围见 [VALIDATION.md](VALIDATION.md)。旧 `v0.1.0` 仅用于匹配的旧内核；`0.2.0-rc.2` 应安装 `v0.1.1` 或后续明确支持该内核的版本。

### 0.2.1-rc.1 / 0.2.1-rc.2 兼容更新记录（2026-10-20）

- 目标为 npm `latest` 的 `0.2.1-rc.2`，同时验证本机运行中的 `0.2.1-rc.1`。旧插件 `0.1.1` 在这两个内核下都会因 `engines.dsh` 仅允许 `0.1.7-rc.2 || 0.2.0-rc.2` 而返回 `incompatible-version`。
- 核对发布产物：`dsh-tools`、`dsh-skill`、`dsh-subprocess`、`dsh-sandbox`、`dsh-sandbox-policy` 的 `lib` 在 `0.2.0-rc.2` 与 `0.2.1-rc.2` 间保持兼容；`defineTool`、`execute(args, exec)` 上下文、Skill 注册、subprocess 句柄与 sandbox/审批函数均未改变。`dsh-tools` 的差异集中在 PTC `run_code` 内部，本插件不经过该路径；`dsh-subprocess-local` 的变化是 Linux 原生 containment 探测，不改变 `spawn()` 契约。
- Cordis `4.0.4 → 4.0.5`、Schemastery `3.18.4 → 3.18.5` 只改版本号；peer 范围 `~4.0.4` / `~3.18.4` 同时覆盖旧、新内核。
- `0.1.2` 将 DSH peers 和 `engines.dsh` 扩展为四版本 `||` 声明，默认开发依赖与锁文件更新到 `0.2.1-rc.2`，OCR 仍固定为 `1.12.10`；运行代码与 Skill 未改。
- CI 矩阵扩展到四个 DSH 内核 × Linux / macOS / Windows 的十二种组合；`check-package.js` 现在校验 `engines.dsh` 只含精确版本、与所有 DSH peer 范围一致，并包含默认开发内核。

### 0.2.1-rc.5 兼容更新记录（2026-11-02，插件 0.1.3）

- `engines.dsh` 与五项 DSH peer 增加 `0.2.1-rc.5`，`scripts/select-test-host.js` 白名单同步；运行代码与 Skill 未改。
- 默认开发依赖仍是 `0.2.1-rc.2`，在带该内核的辅助 checkout 中验证集成测试通过。
- `v0.1.3` 的 GitHub Release 至今是**未发布的草稿**，npm 上没有 `0.1.3`；因此 `0.1.3` 不是可安装版本，本次 `0.1.4` 直接沿用并扩展它的版本声明。

### 0.2.2-rc.1 兼容更新记录（2026-11-11，插件 0.1.4）

- 本机运行内核与 npm `latest` / `next` 同为 `0.2.2-rc.1`。旧插件按 `evaluatePluginCompatibility()` 实测被拒绝：`engines.dsh` 单独决定准入时返回 `{"engines.dsh": "…|| 0.2.1-rc.5"}` 不满足；去掉 `engines.dsh` 改由 peer 判定，五项 `@deepseek-ai/dsh-*` 同样不满足。
- 逐项核对 `0.2.1-rc.2` 与 `0.2.2-rc.1` 两棵内核产物：`dsh-skill`、`dsh-subprocess`（含 `-local`）的 `lib` 逐字节相同；`dsh-sandbox` 的 `escalation` 与 `diagnostics` 头文件逐字节相同，`confine(argv, policy, signal?)` 签名不变，新增的是**可选** `additionalWritableRoots` 和 `SandboxUnsupportedPolicyError`；`dsh-sandbox-policy.resolve()` 不变；`defineTool` / `DefineToolOptions` / `register(definition, options?)` / `exec` 字段保持兼容。因此 `lib/`、`skills/`、`cordis.patch.yml` 未改。
- 真实重构在派发侧：`dsh-tools` 把执行交给组合挂载的 executor，`ctx.tools.execute()` 改为批次契约（入参 `{ calls: ToolCallBlock[], signal, agent?, toolSet?, maxParallelToolCalls? }`，返回 `{ results: [{ callId, result }], additionalContexts, concluded }`）。官方 `dsh-base` 默认挂 `@deepseek-ai/dsh-tool-executor-native`，所以对插件使用者没有行为变化；但插件的独立测试组合必须自己挂载 executor，否则得到 `TOOL_EXECUTOR_UNAVAILABLE`。集成测试按 `dsh-tools` 版本选择派发形态，新旧内核共用同一份用例。
- Cordis `4.0.5 → 4.1.0`、Schemastery `3.18.5 → 3.19.0`、Loader `1.0.6 → 1.1.0` 跨了 minor：peer 放宽为 `~4.0.4 || ~4.1.0` 与 `~3.18.4 || ~3.19.0`；`scripts/select-test-host.js` 改为按内核世代锁定这三项，并在 `0.2.2` 之前的内核移除 `@deepseek-ai/dsh-tool-executor-native` 依赖（该包从 `0.2.2-alpha.2` 起才发布），避免装出第二套 Cordis 实例。
- `0.1.4` 把 `engines.dsh` 与 DSH peers 扩为六个已验证版本，默认开发内核与锁文件升到 `0.2.2-rc.1`，OCR 仍固定为 `1.12.10`；CI 为六个 DSH 内核 × Linux / macOS / Windows 的十八种组合，`npm ci` 的默认内核改为 `0.2.2-rc.1`。
- 本地 Linux x64 实测：`0.2.2-rc.1`、`0.2.1-rc.5`、`0.2.1-rc.2`、`0.1.7-rc.2` 四个内核下 `npm run check` 通过、单元 20/20、集成 3/3（真实 bwrap 沙箱、打包的原生 OCR、错误结果语义、卸载时终止并 join 子进程）。范围与限制见 [VALIDATION.md](VALIDATION.md)。
- 发布：npm Trusted Publishing / OIDC 仍受 [npm/cli#9969](https://github.com/npm/cli/issues/9969) 阻塞（2026-07-15 之后创建的仓库其 OIDC subject 无法被 registry 匹配），本次用**同一份经验证的 Release tgz** 手动 `npm publish`，并核对 npm `dist.integrity` 与 GitHub 资产一致；不覆盖任何已用版本号，`v0.1.3` 草稿保持原样。

### 0.2.2-rc.3 / 0.2.2-rc.5 兼容更新记录（2026-11-23，插件 0.1.5）

- 本机安装内核与 CLI 为 `0.2.2-rc.3`，npm `latest` / `next` 为 `0.2.2-rc.5`（`alpha` 线的 `0.2.3-alpha.2` 已升至 Cordis `4.2.0-alpha.1` / Schemastery `3.20.0-alpha.1`，暂不纳入准入）。用本机 `0.2.2-rc.3` 的 `dsh-app-boot` `evaluatePluginCompatibility()` 实测，旧插件 `0.1.4` 在 `0.2.2-rc.3` 与 `0.2.2-rc.5` 上均因 `engines.dsh` 不匹配被拒绝。
- 逐包比对产物：`dsh-tools`、`dsh-tool-executor-native`、`dsh-skill`、`dsh-subprocess`（含 `-local`）、`dsh-sandbox`（含 `-local`）、`dsh-sandbox-policy` 在 `0.2.2-rc.2`、`0.2.2-rc.3`、`0.2.2-rc.4`、`0.2.2-rc.5` 四个版本间除 source map 外的 `lib/` 逐字节一致。对比 `0.2.2-rc.1 → 0.2.2-rc.5`：`dsh-skill` 与 `dsh-tool-executor-native` 完全未变；`dsh-tools` / `dsh-subprocess` / `dsh-sandbox` 引入来自 `@deepseek-ai/dsh-error` 的结构化 `HarnessError` 子类（`ToolContextUnavailableError`、`SubprocessError`、`SandboxEscalationError`、`SandboxPreparationError`）；`dsh-sandbox-policy` 新增会话级 `registerWritableRoot()`；`dsh-subprocess-local` 将内部探针参数由 `linuxProcessGroupHasLiveMembers` 调整为 `linuxProcessGroupLiveMember`；`dsh-base@0.2.2-rc.5` 的 `cordis.patch.yml` 仍默认挂载 `tools`、`tool-executor-native`、`skill`、`subprocess`、`sandbox`、`sandbox-policy` 与 `approval`。Cordis `4.1.0`、Schemastery `3.19.0`、Loader `1.1.0` 版本号保持不变，因此 `lib/`、`skills/`、`cordis.patch.yml` 与 `test/integration/loader.test.js` 均无需改动。
- `0.1.5` 将 `engines.dsh`、五项 DSH peers 与 `scripts/select-test-host.js` 扩展至八个版本，默认开发依赖与 `package-lock.json` 升至 `0.2.2-rc.5`（同时保留全部 6 个跨平台 OCR 可选依赖），OCR 仍固定为 `1.12.10`；CI 矩阵扩展为八个 DSH 内核 × Linux / macOS / Windows 的二十四种组合，`npm ci` 默认内核改为 `0.2.2-rc.5`。
- 本地 Linux x64（Node `v24.21.0`，Landlock `enforcement: full`）实测：`0.2.2-rc.5`（`npm ci` 默认线）与辅助隔离目录中的 `0.2.2-rc.3`、`0.2.2-rc.1`、`0.2.1-rc.5` 均通过 `npm run check`、单元 20/20 与集成 3/3；`evaluatePluginCompatibility()` 对八个已声明版本全部放行，拒绝 `0.2.3-alpha.2`；在隔离 `DSH_HOME` 中用本机 `dsh 0.2.2-rc.3` CLI 完成安装打包产物、`--dump-config` 合成与卸载验证。范围与限制见 [VALIDATION.md](VALIDATION.md)。

### 0.3.0-rc.1 兼容更新记录（2026-12-12，插件 0.1.6）

- 本机运行内核已更新到 `0.3.0-rc.1`（npm `next`；`latest` 仍为 `0.2.2-rc.5`）。旧插件 `0.1.5` 在真实 `0.3.0-rc.1` 服务启动时被拒绝（日志跳过 `dsh-open-code-review` bundle）：`engines.dsh` 止于 `0.2.2-rc.5`。用 `0.3.0-rc.1` 的 `evaluatePluginCompatibility()` 复测，`0.1.6` 清单对九个已声明版本全部放行，对 `0.3.0-alpha.1` 与 `0.2.3-alpha.2` 以未满足的 `engines.dsh` 拒绝。
- 逐项核对插件实际使用的接口在 `0.2.2-rc.5` 与 `0.3.0-rc.1` 间：`defineTool` / `DefineToolOptions`（含 per-property `required: true`、输出 `render`、`isConcurrencySafe`）、`execute(args, exec)` 的 `exec.agent`（含 `session.header.cwd`）、`callId`、`name`、`signal`，`approveEscalation` / `validateEscalationArgs` / `classifyRunnerFailure` / `matchesSignature`、`sandbox.confine(argv, policy, signal?)` 及其结果字段、`sandboxPolicy.resolve({ session })`、`subprocess.spawn` 的 spec 与 handle（`done`、`collected` 读取的 `lossy`、`terminate()`、`waitForExit()`）、`ctx.skills.register()` 注册形状（`source: 'bundled'` 仍有效）、Schemastery `Schema` 构造均兼容，因此 `lib/`、`skills/`、`cordis.patch.yml` 未改。
- 真实变化在派发与服务依赖侧：`dsh-tool-executor-native` 不再为 `0.3.0-rc.1` 发布（npm 止于 `0.2.3-alpha.2`），`dsh-base` 改挂根注册表提供者 `@deepseek-ai/dsh-tool-registry-native`；`ctx.tools.schemas()` 被移除，改用 `get()` / `getAll()`；`dsh-session-projection` 新注入 `sessionData`，由 `dsh-base` 挂载的 `@deepseek-ai/dsh-session-data-persisted` 提供（plain `dsh-session-data` 没有 loader 可挂载的默认导出），`dsh-system-prompt` / `dsh-tools` / `dsh-sandbox-policy` 也新增 `sessionProjections` / `systemPrompt` 注入链。插件本身仍只注册工具，但独立测试组合必须按代际挂载：集成测试按 `dsh-tools` 版本在根注册表与 executor 间分支、工具列表按 `schemas()` 与 `getAll()` 分支；`scripts/select-test-host.js` 新增 `0.3.0-rc.1` 世代并让三个挂载开发依赖按世代互斥。
- Cordis `4.1.0 → 4.2.0`、Schemastery `3.19.0 → 3.20.0`、Loader `1.1.0 → 1.2.0`：peer 放宽为 `~4.0.4 || ~4.1.0 || ~4.2.0` 与 `~3.18.4 || ~3.19.0 || ~3.20.0`。
- `0.1.6` 将 `engines.dsh`、五项 DSH peers 与 `scripts/select-test-host.js` 扩展至九个版本，默认开发依赖与 `package-lock.json` 升至 `0.3.0-rc.1`（OCR 仍固定为 `1.12.10`）；CI 矩阵扩展为九个 DSH 内核 × Linux / macOS / Windows 的二十七种组合，`npm ci` 默认内核改为 `0.3.0-rc.1`。
- 本地 Linux x64（Node `v24.24.0`）实测：`0.3.0-rc.1`（默认开发线，锁文件全新安装）与隔离目录中的 `0.2.2-rc.5` 均通过 `npm run check`、单元 20/20 与集成 3/3（真实沙箱子进程、打包的原生 OCR、错误结果语义、卸载时终止并 join 子进程）；在隔离 `DSH_HOME` 中用真实 `0.3.0-rc.1` CLI 安装打包产物、`--dump-config` 合成 bundle 行并卸载，行为与此前一致。范围与限制见 [VALIDATION.md](VALIDATION.md)。发布状态：`0.1.6` 尚未发布到 npm/GitHub Release。

### 0.3.0-rc.2 兼容更新记录（2026-12-14，插件 0.1.7）

- 本机运行内核已更新到 `0.3.0-rc.2`（npm `next`；`latest` 现为 `0.3.0-rc.1`）。`0.3.0-rc.2` 与 `0.3.0-rc.1` 同属 `0.3.0` 线，Node 要求不变（`^24.22.3 || >=26.13.1`）。用 `0.3.0-rc.2` 的 `evaluatePluginCompatibility()` 复测，`0.1.7` 清单对十个已声明版本全部放行，对 `0.3.0-alpha.1` 与 `0.2.3-alpha.2` 以未满足的 `engines.dsh` 拒绝；`0.1.6` 清单因精确列表未声明 `0.3.0-rc.2` 会被新内核跳过，这正是需要 `0.1.7` 的原因。
- 插件实际使用的接口逐项对比 `0.3.0-rc.1` 与 `0.3.0-rc.2` 的 npm 包类型声明：`defineTool` 选项（per-property `required: true`、输出 `render`、`isConcurrencySafe`）、`execute(args, exec)` 字段，沙箱 escalation 与 `confine` 结果字段，`subprocess.spawn` 的 spec 与 handle（`done`、`collected` 的 `lossy`、`terminate()`、`waitForExit()`），`ctx.skills.register()` 与 `source: 'bundled'`，`sandboxPolicy.resolve({ session })`，Schemastery `Schema` 均保持一致；`0.3.0-rc.2` 的基础库仍是 Schemastery `~3.20.0`、Cordis `~4.2.0`，Loader 仍为 `1.2.0`。因此 `lib/`、`skills/`、`cordis.patch.yml` 未改，Cordis / Schemastery peer 范围也不需要再放宽。
- `0.1.7` 将 `engines.dsh`、五项 DSH peers 与 `scripts/select-test-host.js` 扩展至十个版本，新增 `0.3.0-rc.2` 世代（基础库三件套与挂载依赖与 `0.3.0-rc.1` 世代相同，仅版本号不同），默认开发依赖与 `package-lock.json` 升至 `0.3.0-rc.2`（OCR 仍固定为 `1.12.10`）；CI 矩阵扩展为十个 DSH 内核 × Linux / macOS / Windows 的三十种组合，`npm ci` 默认内核改为 `0.3.0-rc.2`。
- 本地 Linux x64（Node `v24.24.0`）实测：`0.3.0-rc.2`（默认开发线，锁文件全新安装）与隔离目录中的 `0.3.0-rc.1` 均通过 `npm run check`、单元 20/20 与集成 3/3（真实沙箱子进程、打包的原生 OCR、错误结果语义、卸载时终止并 join 子进程）；在隔离 `DSH_HOME` 中用真实 `0.3.0-rc.2` CLI 安装打包产物、`--dump-config` 合成 bundle 行并卸载，行为与此前一致。范围与限制见 [VALIDATION.md](VALIDATION.md)。发布状态：本记录写入时 `0.1.7` 尚未发布到 npm/GitHub Release。

### 0.3.0-rc.4 兼容更新记录（2026-12-18，插件 0.1.8）

- 本机运行内核已更新到 `0.3.0-rc.4`（npm `next`，`@deepseek-ai/dsh` 的 `latest` 同为 `0.3.0-rc.4`）。`0.3.0-rc.4` 与 `0.3.0-rc.2` 同属 `0.3.0` 线，Node 要求不变（`^24.22.3 || >=26.13.1`）。用 `0.3.0-rc.4` 的 `evaluatePluginCompatibility()` 复测，`0.1.8` 清单对十一个已声明版本全部放行，对 `0.3.0-alpha.1` 与 `0.2.3-alpha.2` 以未满足的 `engines.dsh` 拒绝；`0.1.7` 清单因精确列表未声明 `0.3.0-rc.4`，且未纳入同线发布的 `0.3.0-rc.3`，会被新内核跳过，这正是需要 `0.1.8` 的原因。
- 插件实际使用的接口逐项对比 `0.3.0-rc.2` 与 `0.3.0-rc.4` 的 npm 包类型声明与实现：`defineTool` 选项（per-property `required: true`、输出 `render`、`isConcurrencySafe`）、`execute(args, exec)` 字段，沙箱 escalation 与 `confine` 结果字段，`subprocess.spawn` 的 spec 与 handle（`done`、`collected` 的 `lossy`、`terminate()`、`waitForExit()`），`ctx.skills.register()` 与 `source: 'bundled'`，`sandboxPolicy.resolve({ session })`，Schemastery `Schema` 均保持一致（五包的 `lib/`、`src/` 与类型声明逐文件一致，仅 `package.json` 的版本与依赖范围变化）；`0.3.0-rc.4` 的基础库为 Schemastery `~3.20.1`、Cordis `~4.2.1`、Loader `1.2.1`，较 `0.3.0-rc.2` 仅 patch 级提升。因此 `lib/`、`skills/`、`cordis.patch.yml` 未改，Cordis / Schemastery peer 范围 `~4.2.0` 与 `~3.20.0` 的 tilde 范围已覆盖 `4.2.1` / `3.20.1`，也不需要再放宽。
- `0.1.8` 将 `engines.dsh`、五项 DSH peers 与 `scripts/select-test-host.js` 扩展至十一个版本，新增 `0.3.0-rc.4` 世代（基础库三件套升至 Cordis `4.2.1`、Schemastery `3.20.1`、Loader `1.2.1`，挂载依赖与 `0.3.0-rc.1` / `0.3.0-rc.2` 世代相同），默认开发依赖与 `package-lock.json` 升至 `0.3.0-rc.4`（OCR 仍固定为 `1.12.10`）；CI 矩阵扩展为十一个 DSH 内核 × Linux / macOS / Windows 的三十三种组合，`npm ci` 默认内核改为 `0.3.0-rc.4`。
- 本地 Linux x64（Node `v24.24.0`）实测：`0.3.0-rc.4`（默认开发线，锁文件全新安装）与隔离目录中的 `0.3.0-rc.2` 均通过 `npm run check`、单元 20/20 与集成 3/3（真实沙箱子进程、打包的原生 OCR、错误结果语义、卸载时终止并 join 子进程）；在隔离 `DSH_HOME` 中用真实 `0.3.0-rc.4` CLI 安装打包产物、`--dump-config` 合成 bundle 行并卸载，行为与此前一致。范围与限制见 [VALIDATION.md](VALIDATION.md)。发布状态：本记录写入时 `0.1.8` 尚未发布到 npm/GitHub Release。

### 0.4.0-rc.2 兼容更新记录（2026-12-29，插件 0.2.2）

- DeepSeek Harness 于 2026-12-29 发布 `0.4.0-rc.2`（npm `@deepseek-ai/dsh` 的 `next` 与 `latest` 均为该版本）。`0.4.0-rc.1` 与 `0.4.0-rc.2` 的 `engines.node` 同为 `^24.22.3 || >=26.13.1`。本插件自身仍声明 Node `>=22`，CI 继续用 Node 22 跑插件测试。
- 已发布插件 `0.2.1` 的 `engines.dsh` 与七项 `@deepseek-ai/dsh-*` peers 止于 `0.4.0-rc.1`，因此 `0.4.0-rc.2` 会拒绝加载。Cordis / Schemastery peers 已覆盖 `0.4.0-rc.2` 使用的 Cordis `~4.3.0`、Schemastery `~3.21.0`。
- 逐包比对插件 peers 与集成测试挂载的 `@deepseek-ai/dsh-*` 包：`0.4.0-rc.1` 与 `0.4.0-rc.2` 的 tarball 除 `package.json` 的版本与依赖钉扎外其余文件一致。基础库仍为 Cordis `4.3.0`、Schemastery `3.21.0`、Loader `1.3.0`。上游 `0.4.0-rc.2` 的运行时差异是 POSIX 上 `write` / `apply_patch` / `ctx.fs.writeText` 新建文本文件默认权限改为 `0644`（`writeBytes` 仍为 `0600`）；本插件不调用这些写文件接口，集成测试也不依赖该权限，因此无需改 `lib/`、`skills/`、`cordis.patch.yml`。从 `0.4.0-rc.1` 升到 `0.4.0-rc.2` 不触发存储 v3 迁移。
- 本次将 `engines.dsh`、七项 DSH peers 与 `scripts/select-test-host.js` 扩展至六个版本，新增 `0.4.0-rc.2` 世代（基础库三件套与 `0.4.0-rc.1` 相同）；默认开发依赖与 `package-lock.json` 升至 `0.4.0-rc.2`（OCR 仍固定为 `1.15.2`）；CI 矩阵扩展为六个 DSH 内核 × Linux / macOS / Windows 的十八种组合，`npm ci` 默认内核改为 `0.4.0-rc.2`。插件版本号升至 `0.2.2`。

### 0.4.0-rc.1 兼容更新记录（2026-12-27，插件 0.2.1）

- DeepSeek Harness 于 2026-12-26 发布 `0.4.0-rc.1`（npm `@deepseek-ai/dsh` 的 `next`；`latest` 仍为 `0.3.0-rc.5`）。同线还发布了 `0.4.0-alpha.1` / `0.4.0-alpha.2` / `0.4.0-alpha.3`，本插件历来不纳入 alpha 线。`0.3.0-rc.5` 与 `0.4.0-rc.1` 的 `engines.node` 同为 `^24.22.3 || >=26.13.1`；Node 最低要求并非本次 `0.4.0-rc.1` 新抬高。本插件自身仍声明 Node `>=22`，CI 继续用 Node 22 跑插件测试。
- 旧插件 `0.2.0` 的 `engines.dsh` 与七项 `@deepseek-ai/dsh-*` peers 止于 `0.3.0-rc.5`，因此 `0.4.0-rc.1` 会拒绝加载。Cordis / Schemastery peers 原先分别止于 `~4.2.0` / `~3.20.0`，也不覆盖 `0.4.0-rc.1` 使用的 Cordis `~4.3.0`、Schemastery `~3.21.0`。
- 逐项核对插件实际使用的接口在 `0.3.0-rc.5` 与 `0.4.0-rc.1` 间：`defineTool` / `DefineToolOptions`（含 per-property `required: true`、输出 `render`、`isConcurrencySafe`）、`execute(args, exec)` 的 `exec.agent` / `callId` / `name` / `signal`、`ctx.tools.register()` / `get()` / `getAll()`、批次 `execute({ calls, signal })`、`approveEscalation` / `validateEscalationArgs` / `classifyRunnerFailure` / `matchesSignature`、`sandbox.confine(argv, policy, signal?)`、`sandboxPolicy.resolve({ session })`、`subprocess.spawn` 的 spec 与 handle（`done`、`collected` 的 `lossy`、`terminate()`、`waitForExit()`）、`ctx.skills.register()`（`source: 'bundled'`）、`ctx.commands.register()` / `list()` / `find()`、`workingDirectory.ensure(agent, signal)`、Schemastery `Schema` 构造均保持兼容。`0.4.0` 的 Cordis `4.3.0` 将 `ctx.on()` / `ctx.once()` 收窄为只接受 `EventOptions` 对象，本插件不调用这些接口。`dsh-base` 仍挂载 `@deepseek-ai/dsh-tool-registry-native` 与 `@deepseek-ai/dsh-session-data-persisted`。因此 `lib/`、`skills/`、`cordis.patch.yml` 未改。
- 选择双兼容而不是把最低内核抬到 `0.4.0-rc.1`：插件用到的 Host 契约未破坏，npm `latest` 仍是 `0.3.0-rc.5`，仓库既有做法是在接口仍兼容时保留已验证 host。`0.4.0-rc.1` 成为默认开发/锁文件内核。
- `0.2.1` 将 `engines.dsh`、七项 DSH peers 与 `scripts/select-test-host.js` 扩展至五个版本，新增 `0.4.0-rc.1` 世代（Cordis `4.3.0`、Schemastery `3.21.0`、Loader `1.3.0`）；Cordis / Schemastery peer 范围分别增加 `~4.3.0` / `~3.21.0`；默认开发依赖与 `package-lock.json` 升至 `0.4.0-rc.1`（OCR 仍固定为 `1.15.2`）；CI 矩阵扩展为五个 DSH 内核 × Linux / macOS / Windows 的十五种组合，`npm ci` 默认内核改为 `0.4.0-rc.1`。

### OCR `1.12.10` → `1.15.2` 升级与能力扩展记录（2026-12-25，插件 0.2.0）

- 固定依赖 `@alibaba-group/open-code-review` 由 `1.12.10` 升级至 **`1.15.2`**（同步更新全部 6 个跨平台原生 optionalDependencies 与 `scripts/check-package.js` 断言）。`delegate` 委托协议保持 `schema_version: "1"` 兼容。
- 遥测与存储控制：`lib/runner.js` 默认注入 `OTEL_METRICS_EXPORTER=none`（OCR `1.15.1` `#2121`），新增可选配置 `ocrHome` 透传 `OCR_HOME`（OCR `1.14.5` `#2090`）。
- 委托模式与 Skill 同步：`ocr_preview` / `ocr_rules` 新增 `background_file`；新增默认健康检查工具 `ocr_health`；`skills/open-code-review/SKILL.md` 同步上游 `v1.15.2` 委托流程（行为与影响分析、`deleted` 上下文、`git --no-pager --no-ext-diff --no-textconv --no-color`、大 diff 落盘分块读、GitHub PR range 流程、`background_file` 超限恢复）。
- 托管模式增强：`ocr_review` 新增 `background_file`、`analysis`（`1.14.0`/`1.14.12` 支持工作区快照、commit、range）、`effort`、`plan`、`preview`、`resume`、`max_tokens_budget`、`analysis_max_tokens_budget`、`provider`、`model`；新增 `ocr_scan` 全文件扫描工具；适配 OCR `1.13.12+` 部分运行失败时非零退出但输出有效 JSON 报告的行为（保留 findings / manifest / analysis，同时显式标记 `failed: true` 并禁止以 clean 状态呈现）。注意：自 OCR `1.14.13` 起，工作区模式的 `ocr_review`（含 `preview: true`）会创建临时工作区快照目录，在 `read-only` 沙箱下会失败关闭，只读预览应使用 `ocr_preview` / `/ocr-preview`，或按需通过 `sandbox_permissions` + `justification` 申请单次审批。
- 吸收上游官方 DSH 插件设计（[#1692](https://github.com/alibaba/open-code-review/issues/1692) / [#2218](https://github.com/alibaba/open-code-review/pull/2218) / [#2466](https://github.com/alibaba/open-code-review/pull/2466)）：通过 `ctx.inject(['commands'], ...)` 在宿主挂载 `@deepseek-ai/dsh-commands` 时自动注册 `/ocr-health`、`/ocr-preview`（及托管模式下的 `/ocr-review`、`/ocr-scan`），未挂载时零影响；工作目录优先调用 `ctx.workingDirectory.ensure(agent, signal)`，未挂载时回退至 `session.header.cwd` 或显式绝对 `repo`。

### 0.3.0-rc.5 兼容更新记录（2026-12-23，插件 0.1.9）

- DeepSeek Harness 于 2026-12-23 发布 `0.3.0-rc.5`（npm `@deepseek-ai/dsh` 的 `next`；`latest` 仍为 `0.3.0-rc.4`）。同日 GitHub 另发布预发布 `dsh-v0.4.0-alpha.1`，但 npm 上尚无任何 `0.4.0` 包，且本插件历来不纳入 alpha 线，故本次不声明 `0.4.0-alpha.1`。`0.3.0-rc.5` 与 `0.3.0-rc.4` 同属 `0.3.0` 线，发布说明只涉及 pwsh 工具省略 `description` 参数与前台命令转后台的状态显示。用 `0.3.0-rc.5` 的 `evaluatePluginCompatibility()` 复测，`0.1.8` 清单因精确列表未声明 `0.3.0-rc.5` 而被拒绝；真实 `0.3.0-rc.5` CLI 安装 `dsh-open-code-review@0.1.8` 同样被拒绝（“installation rejected … nothing was installed”），这正是需要 `0.1.9` 的原因。`0.1.9` 清单对四个已声明的 `0.3.0` 版本全部放行，对 `0.3.0-rc.3`、`0.3.0-alpha.1`、`0.2.3-alpha.2`、`0.4.0-alpha.1` 与已不再准入的 pre-`0.3.0` host（如 `0.2.2-rc.5`）以未满足的 `engines.dsh` 拒绝。
- 逐包比对 `0.3.0-rc.4` 与 `0.3.0-rc.5` 的 npm 产物：插件使用的 `dsh-tools`、`dsh-skill`、`dsh-subprocess`、`dsh-sandbox`、`dsh-sandbox-policy` 只有 `package.json` 的版本与依赖范围变化，其余文件逐字节一致；上游仓库中 `dsh-subprocess-local`、`dsh-sandbox-local`、`dsh-tool-registry-native`、`dsh-session-data-persisted`、`dsh-system-prompt`、`dsh-session-projection` 在两个 tag 之间也只有 `package.json` 变化。基础库仍为 Cordis `4.2.1`、Schemastery `3.20.1`、Loader `1.2.1`。因此 `lib/`、`skills/`、`cordis.patch.yml` 未改。
- `0.1.9` 新增 `0.3.0-rc.5` 世代（基础库与挂载依赖同 `0.3.0-rc.4` 世代），并自此将 `engines.dsh`、五项 DSH peers 与 `scripts/select-test-host.js` 收窄至四个 `0.3.0` 版本（`0.3.0-rc.1` / `0.3.0-rc.2` / `0.3.0-rc.4` / `0.3.0-rc.5`），不再准入 `0.3.0-rc.1` 之前的 host（`0.1.x`/`0.2.x` 继续使用插件 `0.1.8` 或更早版本）；默认开发依赖与 `package-lock.json` 升至 `0.3.0-rc.5`（OCR 仍固定为 `1.12.10`）；CI 矩阵收窄为四个 DSH 内核 × Linux / macOS / Windows 的十二种组合，`npm ci` 默认内核改为 `0.3.0-rc.5`。
- 本地 Linux x64（Node `v24.24.0`）实测：`0.3.0-rc.5`（默认开发线，锁文件全新安装）与隔离目录中的 `0.3.0-rc.4` 均通过 `npm run check`、单元 20/20 与集成 3/3；在隔离 `DSH_HOME` 中用真实 `0.3.0-rc.5` CLI 安装打包产物、`--dump-config` 合成 bundle 行并卸载，行为与此前一致。范围与限制见 [VALIDATION.md](VALIDATION.md)。发布状态：本记录写入时 `0.1.9` 尚未发布到 npm/GitHub Release。

## 6. 如果 DSH 的接入方式发生变化

以下是维护时的选择标准，**不是当前已经实现的其他适配器**：

| 情况 | 建议处理 |
| --- | --- |
| 仍支持原生 bundle，只变更服务 API | 继续原生接入，修改 `lib/index.js` / `lib/runner.js`，保留用户侧工具名和 Skill 名。 |
| Host 注册迁移到 agent/preset 作用域 | 按新文档移动注册位置，验证每个 preset 的继承和卸载，防止重复工具及跨会话状态泄漏；不要覆盖用户整个 preset。 |
| Skill API 改变、工具 API 仍稳定 | 单独迁移 Skill 的发现/注册和调用方式，保留确定性工具能力，并同步更新调用示例。 |
| 官方提供适合该场景的 MCP 接入，或需同时支持其他 agent | 可新建 MCP 适配层复用参数构建/结果解析逻辑。另行设计进程管理、沙箱、审批、凭据和部署；当前插件并不是 MCP server。 |
| 只能通过 Skill + Shell 调用 CLI | 可设计独立的降级接入，但需说明依赖安装、命令执行审批和能力差异；不能声称保留了原生工具的生命周期保证。 |
| DSH 切换到远程/容器执行 | 必须在实际执行环境部署对应 OS/架构的 OCR，并按远程服务契约处理仓库路径、凭据和输出；本机绝对二进制路径不能直接沿用。 |

迁移前写明支持/失去的能力、旧配置迁移方法和回滚入口。用户 profile 的后置覆盖优先级可能高于 bundle；排查时同时看最终合成配置，避免插件升级后仍被旧覆盖遮蔽。

## 7. 验证、发布与市场维护

在插件源码目录执行：

```sh
npm ci --ignore-scripts
npm run check
npm test
npm run test:integration
npm pack --ignore-scripts
```

CI 必须覆盖目标平台。沙箱不可用应明确报错，不能为让测试通过而绕过沙箱。再用目标 DSH 内核在隔离环境安装打包产物，确认从包内依赖解析到 OCR，而非碰巧调用了全局安装。

### GitHub Release 自动同步 npm

仓库的 [`.github/workflows/publish-npm.yml`](.github/workflows/publish-npm.yml) 在 GitHub Release **published** 时运行；普通 push 只运行 CI，不发布 npm。先更新插件版本、锁文件、兼容说明及验证报告，创建同版本 `v<版本>` tag。准备 Release 时上传同一份经验证的 **`dsh-open-code-review.tgz`** 和 **`SHA256SUMS`**，确认资产已齐全后再发布 Release；不要复用已发布的版本号。源码包可由 GitHub Release 一并提供。

工作流检查 Release/tag/包版本及预发布标记、SHA-256、tag 源码重新打包后的内容和 npm 既有版本，然后对 DSH `0.1.7-rc.2` / `0.2.0-rc.2` / `0.2.1-rc.1` / `0.2.1-rc.2` / `0.2.1-rc.5` / `0.2.2-rc.1` / `0.2.2-rc.3` / `0.2.2-rc.5` / `0.3.0-rc.1` / `0.3.0-rc.2` / `0.3.0-rc.4` / `0.3.0-rc.5` 十二个内核分别在 Linux、macOS、Windows 运行检查与测试。通过后用仓库 secret `NPM_TOKEN`（granular access token，含 Bypass 2FA）发布**该 Release 的原始 tgz**，稳定版标记为 `latest`、预发布版标记为 `next`，并核对 npm `dist.integrity`。若同版本在 npm 已存在且包字节相同，跳过发布；字节不同则失败，必须使用新版本号，不能覆盖。发布后再实际下载核对两个渠道和安装入口。不要覆盖历史 Release 的 tarball 来偷偷升级 OCR。

**为什么不用 OIDC**：本仓库创建于 2026-07-15 之后，GitHub 签发的 subject 带 immutable 标签，npm registry 无法匹配，令牌交换返回 404（[npm/cli#9969](https://github.com/npm/cli/issues/9969)）。因此 `publish` 作业改用仓库 secret `NPM_TOKEN`；该 secret 缺失时任务会以明确错误失败，不会静默跳过。人工兜底通道仍然有效：确认 `verify` 与 `test` 两个作业在十一个内核上全绿、Release 资产与 `verify-release.js` 结论一致后，由具备该包写权限并已 `npm login`（含 2FA）的环境对**同一个 tgz** 执行 `npm publish ./dsh-open-code-review.tgz --ignore-scripts --access public --tag latest`，再核对 npm `dist.integrity` 与 Release 资产字节一致。npm 在 2027 年初移除 bypass-2FA 发布能力，届时必须重新评估；上游 OIDC 修复后应改回 OIDC，不要长期依赖 token。

手动运行 `workflow_dispatch` 时填写一个**已发布**的 Release tag；`publish` 默认 `false`，仅验证。需要同步发布时明确选择 `publish: true`，仍须通过相同的校验与测试。Release 事件本身会尝试发布。工作流已加入仓库，但 **`NPM_TOKEN` 未配置时发布步骤会失败**；单纯合并工作流或创建 Release 不能代替凭据配置。

通过 GitHub 网页或维护者的 `gh` 登录发布 Release 会触发此流程。若另一条 Actions 工作流使用默认 `GITHUB_TOKEN` 创建 Release，GitHub 通常不会继续触发新的 Release 工作流；这种情况需显式调用本流程的 `workflow_dispatch`，并设置 `publish: true`。

包所有者需提供发布凭据：在 [npm 访问令牌页](https://www.npmjs.com/settings/mociataraxia/tokens) 生成 **Granular Access Token**，名称如 `dsh-open-code-review-ci`，Packages and scopes 选择 `dsh-open-code-review` 的 **Read and write**，勾选 **Bypass 2FA**（自动发布必需），并设置到期时间（建议不超过一年，到期前轮换）；然后写入仓库 secret：

```sh
printf '%s' '<token>' | gh secret set NPM_TOKEN --repo mocilukalbj/dsh-open-code-review
```

轮换 token 时重新生成并覆盖 secret 即可，不需要改动工作流。OIDC / Trusted Publishing 目前因 [npm/cli#9969](https://github.com/npm/cli/issues/9969) 不可用，**不要**按 Trusted Publisher 配置；上游修复后应改回 OIDC。凭据配置完成后等待一次工作流验证结果，再以 npm 包名安装新版本核对实际 DSH 能力。

市场条目的稳定地址是 `releases/latest/download/dsh-open-code-review.tgz`。保持固定资产名，避免下一次发版后下载 404。URL、仓库、分类或功能描述发生变化时，向 [awesome-dsh-plugin 目录](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) 更新本插件对应的一份 YAML；不手改其生成的 README。dsh-market 是展示/管理入口，目录合并与插件发布是不同步骤。核对市场实际刷新和安装结果；不会因为创建了 Release 或 npm 版本就保证所有本机安装已自动更新。此前按 Release URL 安装的 profile 若需立即转为 npm 来源，按第 3 节执行一次同版本按包名安装。

只补充本文等仓库文档，不改变运行代码和安装包时，可直接提交文档，不必覆盖已有 Release。本文件从 GitHub 仓库阅读；历史 Release 安装包不会因仓库文档更新而改变。

## 8. 回滚与常见问题

回滚插件可重新安装一个与目标内核匹配的已验证 npm 版本或带 tag 的 Release URL，例如旧内核可使用历史 `v0.1.0` Release，再按 Host 提示重载。如果同时升级了 DSH，需要先恢复与旧插件匹配的内核；旧插件不一定能在新内核上运行。

内核升级可能涉及应用数据格式迁移。回退前遵循该版本的官方迁移说明，必要时恢复升级前的数据备份；仅恢复插件 manifest 不能回退整个 DSH 环境。不要在服务仍写入配置时用旧备份覆盖整个 profile。

| 现象 | 检查方向 |
| --- | --- |
| 已安装但插件未启用 | 实际 `DSH_HOME` / profile、bundle 选择、最终合成配置。 |
| 插件 active，但会话里找不到能力 | 新建会话，检查 preset/工具过滤、Skill 消费插件；PTC 模式下工具可能通过 `run_code` 呈现。 |
| DSH 升级后拒绝加载 | peer 版本准入与真实 API 兼容性，选择匹配的插件版本。 |
| Missing OCR native dependency | 可选依赖是否被跳过、OS/架构与原生包路径是否匹配。 |
| OCR JSON / schema 错误 | 上游版本和协议是否变化、输出是否混入日志或被截断。 |
| 沙箱拒绝、审批不可用 | 文件位置、会话权限和 Host 的审批服务；通过正常审批解决，不改成无沙箱执行。 |
| 切换 OCR 版本后行为没变 | 是否配置了 `ocrPath`；是否仍在旧 profile / 旧 agent；是否实际上只更新了全局 OCR。 |
| latest URL 安装后版本没变 | 改用明确的 npm 版本或目标 Release 的带 tag URL，再核对实际安装版本和服务加载状态。 |
| Web 设置卡不可用 / 保存被拒 | 宿主未挂载设置或远程（Web 网关）服务时卡会具名报错，默认委派不受影响；改用 `cordis.patch.yml` 手写 `ocrPath` + `enableManagedReview: true` 后重载。设置修订冲突时按卡片提示重新检测后重试。 |
| 卡片检测不到全局 OCR / 显示提供商未配置 | 先全局安装 OCR 并用上游 CLI 配置提供商，再重新检测；手动路径须为原生 `opencodereview[.exe]` 绝对路径，Windows 上不要填 `ocr.cmd` / `ocr.ps1` 垫片本身（检测会跟随垫片找到原生二进制，直填垫片会被拒）。 |
| 已启用托管模式但会话里没有 `ocr_review` / `ocr_scan` | 启用在重载/重启后才生效，托管工具只在加载时按 `enableManagedReview` 注册；重载并新建会话，再检查 preset 工具过滤与最终合成配置。 |
| 想关掉托管模式并回到包内 OCR | 卡片点击**禁用托管评审**（只写 `enableManagedReview: false`，保留 `ocrPath`），或在 YAML 中设 `false`；同时把 `ocrPath` 清空为 `''` 才回到包内固定二进制。两种变更都需重载后生效。 |

提交问题时提供插件/DSH/OCR/Node 版本、平台、安装来源、最小复现及经脱敏的错误。不要上传 API Key、登录 URL、Cookie、完整用户配置或私有代码。
