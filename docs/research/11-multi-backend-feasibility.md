# 跨内核技能与 MCP 管理可行性

> 开发版最新进度见[五个内核的只读预览](#五个内核的只读预览)、[统一交互与内核覆盖检查](#统一交互与内核覆盖检查)、[跨内核技能管理](#跨内核技能管理)和[用户级 MCP 受管写入](#用户级-mcp-受管写入)。下文各阶段的只读限制按实验时间记录，已发布的 0.1.1 不包含这些改动。

2026-12-25 至 26，面板 0.1.1，提交 `8eb5193`。验证环境为 Linux、Node 26.13.1、dsh-TUI 0.21.4、DSH 0.3.0-rc.5、Codex CLI 0.180.0、Antigravity CLI 1.6.4。本报告记录调研和临时原型，正式版尚未提供跨内核入口。

## 结论与范围

可以复用一套面板。建议把打开面板、读取配置、观察当前会话、写入与刷新分别判断。优先交付 DSH 原有管理体验、Codex 会话只读报告和 Antigravity 配置只读视图。避免一次点击同时改变多个工具的配置。

| 观察项 | DSH | Codex | Antigravity |
|---|---|---|---|
| 场景里的 `backendId` | `dsh` | `codex` | `acp-agy` |
| 0.1.1 的命令依赖 `commands` | 有 | 无 | 无 |
| 临时快捷键在聊天界面打开、关闭、重开 | 通过 | 通过 | 通过，未登录界面 |
| `channel.ready` | true | true，无模型凭据 | false，ACP 新会话要求登录 |
| `channel.listSkills()` | 返回测试技能 | 此次无可用列表 | 此次无可用列表 |
| `channel.mcpStatus()` | profile 的 ping | Codex 自有 local-test，1 个工具 | 未就绪时返回不支持提示 |
| `channel.backendMcp()` | 本次无对象，继续走已有 DSH 路径 | 本次无对象 | 本次无对象 |

Codex 的 ready 不代表模型鉴权成功。没有对真实账号发送模型请求，没有使用用户的密钥或修改日常配置。尚未验证登录后的 Antigravity、远端 HTTP、模型实际调用及其他内核。未覆盖的状态应明确标为未知。

## 实验与证据

### 入口与当前会话

1. 在独立 HOME、DSH_HOME、项目和 profile 中使用正式版，分别执行 `dst --backend codex` 与 `dst --backend acp-agy`。两个前端均加载插件并提供 `tuiScenes`、`tuiShortcuts`，但均未提供 `commands`、`skills`、`tools`、`configEditor`、`settings` 和 `profileContext`。宿主的 `tuiPluginHost.registerCommand` 同样依赖 `commands`。Codex 在无凭据时把 `/skill-mcp` 暂存为待发消息。不要在已登录的第三方内核里用这个字符串试探支持情况。
2. 仅在临时副本中通过 `ctx.inject(['tuiShortcuts'], ...)` 注册 `Alt+J`，在回调里调用已有 `runtime.openScene(sceneId)`，退出时释放。快捷键在启动页可能被拦截。用内置 `/mcp` 进入普通聊天界面后，三个环境均能打开。原型里用定时器直接开场景遇到 Cordis 激活上下文错误，生产实现应保留宿主回调上下文。快捷键是实验值，需允许用户改键、禁用和处理冲突。
3. 在场景内用 `channel.backendCapabilities.backendId`、`channel.sessionRef`、`channel.ready` 识别绑定。用 `channel.cwd` 定位工作区。CLI 版本、用户偏好、进程环境变量都不能单独证明当前内核。会话标识缺失或切换时丢弃旧请求和写入确认。
4. 在两个外部内核的原型里，现有面板可以停用并恢复项目的 `.dsh/skills` 文件，但这不证明该内核读取了文件。DSH 的 MCP 条目被识别为只读 bundle，界面仍显示“当前 profile 可写”。必须先修正范围和状态文案，再开放操作。

### Codex

- 用本地 stdio 服务器提供唯一工具 `ping`。只在 DSH profile 启用 `mcp-probe` 时，Codex 的 `thread/start` 没有它，`mcpServerStatus/list` 也未返回它。另在隔离的 Codex 配置中加入 `local-test` 后，同一 TUI 的原生 `/mcp` 和场景都能看到 1 个工具。
- 在同一 Codex 会话里用 `codex mcp remove` 移除测试项，再以 `codex mcp add` 恢复。场景连续读取报告得到下表。宿主的 `mcpReport` 同步返回上次结果，并异步刷新下次结果。两次读取之间留有数秒，不能把固定两次读取当成刷新保证。

| 操作 | 首次读取 | 再次读取 |
|---|---|---|
| 移除 local-test | 仍显示 connected，1 个工具 | 没有配置 |
| 加回 local-test | 仍显示没有配置 | 列出 local-test 和 1 个工具 |

- 另用隔离的 Codex app-server 测试 `skills/list`，项目 `.agents/skills` 与用户 `~/.agents/skills` 的测试项可见，项目 `.dsh/skills` 测试项不可见。将项目测试项的 `SKILL.md` 改为 `SKILL.md.disabled` 后，强制重新扫描不再返回它。独立 app-server 也能查询 MCP 状态和请求重载。插件无法据此认定自己能操作宿主已经打开的线程。测试期间 Codex 对临时目录下的辅助程序别名发出警告，所测清单与 CLI 操作成功。
- Codex 适配器具有 MCP 查询和重连逻辑。0.21.4 的通道要求同时具备 reconnect 和 toggle 才返回控制对象。本次场景没有拿到该对象。只展示带时间的宿主原始报告，避免根据翻译后的文本、工具数或认证状态推导“已连接”。报告默认脱敏，无法可靠脱敏时不展示原始错误或参数。

### Antigravity 与 ACP

- 本机 `agy acp` 完成 initialize。启用 DSH 测试项后，宿主发出的 `session/new` 中 `mcpServers` 仍为空。隔离账号未登录，创建会话返回 `-32000`。此处只能确认宿主发送了什么，不能判断已登录后的工具调用。
- 在独立 HOME 中用 `agy mcp add/list/disable/enable/remove` 完成测试项生命周期，实际写入 `~/.gemini/config/mcp_config.json`。CLI 能更改配置，当前 ACP 会话是否重读仍需验证。Antigravity 文档列出项目 `.agents/skills` 和用户 `~/.gemini/config/skills`、`~/.agents/skills`，优先级需在已登录的 ACP 会话复核。
- 上游 `HostMcpServer` 描述 stdio 启动信息。Codex 适配器转换为线程配置，ACP 适配器在新建、加载或恢复会话时传递服务器列表。当前 ACP 的宿主 inventory 将传入项标为 pending。没有证据表明 DSH profile 的全部行会自动共享，也没有验证带认证头的 HTTP 配置可通过这条路径转发。

## 推荐实施顺序

| 阶段 | 具体落点 | 完成条件 |
|---|---|---|
| 1. 共用入口和只读模式 | `src/host/register.ts`、`src/shared/seams.ts`、`src/ui/ManagerScene.tsx` | DSH 保留原命令。另注册可选快捷键，冲突时给出说明。启动页无入口时提供进入普通聊天的指引。打开和关闭不产生模型输入，重复激活不重复注册 |
| 2. 内核与数据源隔离 | `src/host/manager-runtime.ts`、`src/host/versions.ts`、`src/domain/skills/discovery.ts` | 诊断区分 DSH 运行库和会话内核。分别标明文件存在、配置已启用、会话列出、调用已验证。DSH 原有写入限制不变。未知内核或无路径时禁用写入，隐藏不适用的按钮和“当前 profile 可写” |
| 3. Codex 优先 | 新增 Codex 适配器和相应测试 | 按项目、用户、上级仓库区分素材来源。原生 MCP 列表与会话报告分开显示。先做只读，再考虑用户明确选中的受管项。验证配置覆盖、并发修改、回滚和刷新后才开放写入 |
| 4. Antigravity | 新增 agy 适配器，复用 ACP 能力判断 | 先展示可确认的配置和登录状态。用合成测试项验证已登录会话、新建会话、恢复会话。明确哪些变更需要新会话。原生 CLI 不支持无损操作的条目保持只读 |
| 5. 其他内核 | Claude、OpenCode、Gemini CLI、Qwen Code、Pi、自定义 ACP | 按实际能力逐项验收。未知后端允许打开和诊断，不继承其他内核的配置目录或写权限 |

每个操作绑定内核、实际配置源、工作区、会话代次和文件指纹。持久分组以配置源、内核和 profile/工作区隔离，不用临时会话 ID 作持久键。共享技能按实际路径去重，同名不同来源并列，明确显示可能受影响的其他内核。保留 DSH 已有分组与备份，首阶段不迁移数据。

默认不复制配置，不启动第二个 agent 充当当前会话，不把第三方 MCP 标为 trusted。跨内核共享单独设计为明确选择的导出操作。预览命令、目标作用域、冲突和凭据引用，禁止无提示转发令牌或复制展开的环境变量。不同内核可能各启动一份 stdio 进程。原生命令可能覆盖同名项，写前要核对所有权、备份、检测外部变更，失败后保留可恢复路径。

## 需上游配合的能力

建议向 dsh-TUI 申请三项公共能力。第一，提供启动页和聊天页都可调用的本地插件命令，明确不识别的插件命令是否会进入模型输入。第二，向场景开放绑定当前会话的结构化技能与 MCP 清单，包含刷新时间和不支持原因。第三，分别暴露状态查询、重连、启停能力，避免缺少其中一项时失去其他操作。未取得这些能力前，插件不依赖宿主私有构建文件。

## 证据入口

- [dsh-TUI 0.21.4 发布说明](https://github.com/ccch1mneyyy/dsh-TUI/releases/tag/v0.21.4)、[宿主会话控制源码](https://github.com/ccch1mneyyy/dsh-TUI/blob/v0.21.4/src/dsh-adapter/channel/core/session-controls.ts)、[快捷键实现](https://github.com/ccch1mneyyy/dsh-TUI/blob/v0.21.4/src/dsh-adapter/shortcuts.ts)。
- [Codex app-server](https://developers.openai.com/codex/app-server/)、[Codex 技能发现](https://developers.openai.com/codex/skills/)、[Antigravity 配置发现](https://antigravity.google/docs/customization-discovery/?tab=cli)、[ACP 会话建立](https://agentclientprotocol.com/protocol/session-setup)。
- 本项目 [命令和场景注册](https://github.com/wuqiuwangtian/dsh-tui-skill-mcp-panel/blob/8eb5193065edd6c00670b75cc245f6e5fa8f4c59/src/host/register.ts)、[管理运行时](https://github.com/wuqiuwangtian/dsh-tui-skill-mcp-panel/blob/8eb5193065edd6c00670b75cc245f6e5fa8f4c59/src/host/manager-runtime.ts)、[技能目录](https://github.com/wuqiuwangtian/dsh-tui-skill-mcp-panel/blob/8eb5193065edd6c00670b75cc245f6e5fa8f4c59/src/domain/skills/discovery.ts)。

## 方案 B 开发记录（2026-12-26，未发布）

面板默认跟随当前会话。按 `z` 选择管理目标，按方向键和 Enter 确认，Esc 取消。选择只在本次面板中有效。关闭再打开会回到当前内核。DSH 的 `o` 仍用于选择 DSH 管理工作区，其他内核的预览沿用会话目录。切换内核目标会结束原页的临时搜索和选择。

在普通聊天页按 `Alt+J`。启动页可能拦截快捷键，先进入聊天页。DSH 仍可用 `/skill-mcp`。其他内核可能把未注册的斜杠命令作为聊天输入发送，请使用快捷键。插件配置 `shortcut` 默认值为 `alt+j`，空字符串关闭注册。快捷键被拒绝时保留宿主原绑定，DSH 可通过原命令进入诊断查看错误。

| 当前会话和查看目标 | 当前开发版行为 |
|---|---|
| DSH 查看 DSH | 有命令服务且能定位 profile 时使用原面板。共享来源的单项启停增加确认，批量启停和删除显示跨内核影响提示 |
| 查看 Codex | 只列出会话目录至最近 Git 根目录各层和用户目录的 `.agents/skills/*/SKILL.md`。找不到 Git 根时只检查当前目录和用户目录 |
| 查看 Antigravity | 只列出当前目录和用户目录的 `.agents/skills/*/SKILL.md`，另检查 `~/.gemini/config/skills/*/SKILL.md` |
| 其他会话查看 DSH，或 DSH 缺少服务 | 只预览 DSH 标准技能根目录中的目录式技能，不列平铺文件和停用项 |
| 未识别或内核标识冲突 | 默认只读，允许明确选择已知目标查看。缺少内核字段的旧宿主仅在 DSH 命令和 profile 均可用时回退到 DSH |

只读列表以技能文件真实路径去重，保留同名不同文件。共享标记按来源目录判断，不保证特定内核实际加载，也无法涵盖任意自定义目录和链接别名。预览不解析技能正文，不启动额外 agent，不读取或复制外部 MCP 连接参数。此阶段 MCP 区域只给出检查入口。Codex 后续进展见下文。

### 本轮验证范围

- 在隔离 HOME 和临时 profile 中，用 dsh-TUI 0.21.4 / DSH 0.3.0-rc.5 的 inline 真终端检查了 DSH、Codex 和未登录 Antigravity 的打开、切换、关闭和重开，复验 DSH 原命令。共享样本在三个目标中出现，Antigravity 专属样本只在对应目标中出现。未验证已登录模型调用及旧版真实宿主。
- `node --test test/domain/backends.test.js test/release/lifecycle.test.js` 覆盖身份冲突、绑定变化、目录边界、别名、快捷键冲突、服务移除与重新激活。先用 `pnpm build` 生成编译结果。
- `node scripts/ui-interaction-smoke.mjs` 覆盖 DSH 切到 Codex 再返回、只读页写入键、共享技能取消和确认。新页面沿用宿主传入的 React，需保留 `@jsxRuntime classic`。用 `node scripts/check-tarball.mjs` 检查插件加载阶段没有提前引入 JSX 运行时。

## M3 第一批改动 · Codex 原生配置只读清单（开发版）

在普通聊天页按 `Alt+J`，当前会话为其他内核时按 `z` 选择 Codex。按 `2` 查看 MCP，`↑↓` 选行查看路径，`r` 重新读取文件，`1` 返回技能。也可按 Tab 在两页之间切换。

- [Codex 配置层次](https://developers.openai.com/codex/config-basic/)规定，受信任项目的配置优先于用户配置，项目中离工作目录较近的声明优先。面板从 `$CODEX_HOME/config.toml`（默认 `~/.codex/config.toml`）和会话目录至最近 Git 根各层的 `.codex/config.toml` 读取声明。没有本地目录时仅查用户配置。没有 Git 根时只检查当前目录和用户配置。
- 信任提示取自用户配置中与候选目录路径匹配的 `projects.*.trust_level`，从当前目录向上查找。即使项目未获信任，也可检查磁盘内容。面板不会信任项目、运行命令或连接服务器。尚未合并命令行参数、命名 profile、托管策略、系统配置或自定义项目根规则。
- [MCP 配置](https://developers.openai.com/codex/mcp/)按文件分别列出。相同服务器名标记为“同名”。例如用户层声明 stdio 并设置 `enabled = false`，项目层仅声明 URL，面板分别显示“停用”和“未指定”，不推断最终连接方式或可调用性。活动 Codex 会话支持 `/mcp` 时提示查看宿主报告，报告仍可能滞后。
- [Codex 技能](https://developers.openai.com/codex/skills/)允许同名并列。预览显示目录名和来源，按真实路径去重，不声称已读取技能声明名称、最终启停或实际加载状态。
- 使用 `smol-toml` 解析 TOML。向界面仅返回文件路径、服务器名、来源、启停标志、传输类型、信任提示与固定错误分类。命令、URL、参数、环境变量、请求头和原始解析报错不进入视图。屏幕仍会展示路径和服务器名，分享截图前请检查。超过 2 MiB 的文件和项目层重定向路径会被跳过并提示。
- 验证入口为 `pnpm build` 后执行 `node --test test/domain/codex.test.js test/domain/backends.test.js` 及 `node scripts/ui-interaction-smoke.mjs`。隔离 dsh-TUI 0.21.4 终端中使用 DSH 会话查看 Codex，同名的用户 stdio 和项目 HTTP 分行，捕获的终端输出不含测试命令和 URL 中的标记值。当前 Codex 会话的提示以及切换到 Antigravity 时清空旧行由模拟宿主绑定测试覆盖。

## M3 第二批改动 · Codex 会话报告与写入实验（开发版）

当前会话和面板目标同时为 Codex 时，从技能页或 MCP 配置页按 `3` 打开报告。按 `r` 重新读取，`2` 回到配置，`1` 回到技能。其他会话查看 Codex 只读磁盘，不能查当前 Codex 线程。切换目标和重新绑定会话时清掉旧视图。不会启动另一个 agent 或自动重连。

**读取时间与状态含义**

dsh-TUI 0.21.4 的 `channel.mcpStatus()` 同步返回上次的本地化报告并触发异步刷新。“读取于”指面板读取缓存的时间，宿主没有提供这份数据的生成时间。Codex 适配器可能以认证状态代替运行状态。面板按原样显示允许的状态码和工具数，不推断调用成功、故障原因或唯一配置来源。只展示能与磁盘声明同名的服务器名，其余隐藏名称。无法识别的格式和错误原文整体隐藏。新增语言和格式需单独回归。

在隔离 HOME 中配置一个本地 stdio 服务，提供一个工具。通过 dsh-TUI 0.21.4 的 Codex 会话打开面板，外部只修改临时文件中的 `enabled`，用 `2` 和 `3` 分别查看两个页面。

| 磁盘声明 | 首次查看会话报告 | 稍后按 r 重读 |
|---|---|---|
| 停用 | connected，1 个工具 | unsupported，0 个工具 |
| 恢复启用 | unsupported，0 个工具 | connected，1 个工具 |

这个顺序是观测结果，不能承诺两次读取一定刷新。看到 `unsupported` 时先核对磁盘声明、会话身份和宿主缓存，再检查连接。此次没有向模型发送工具调用。

**写入可行性**
`test/domain/codex-toggle-probe.test.js` 仅在测试创建的私有临时目录运行，不接收真实 profile。模拟一条在创建时记录位置和文件指纹的受管配置，替换一个布尔值，再用 TOML 解析前后完整语义并核对目标。覆盖私有备份、原字节撤销、并发确认、落盘前外部修改、还原前外部修改、损坏备份和链接。测试只证明这组受限条件下的操作可行。

这一轮实验结束时面板仍然只读。用户现有条目没有创建时的所有权记录，不能根据同名或一行注释接管。面板锁只协调遵循该锁的进程，最后一次校验到文件替换之间仍有外部编辑竞争。开放写入前应补齐受管项创建与身份持久化、跨文件中断恢复、文件变更后的重新确认及会话刷新验证。禁止直接覆盖原有用户条目。

## M4 第一批改动 · Antigravity MCP 用户配置（开发版）

按 `z` 选 Antigravity，`2` 或 Tab 查看 `~/.gemini/config/mcp_config.json` 的 `mcpServers`，`r` 重读。命令、参数、URL、请求头和环境变量不传入视图。异常文件仅显示错误类别与路径。当前版本不读取项目级 MCP、不识别登录状态，也不以用户配置推断 ACP 已加载。

使用隔离的 Antigravity CLI 1.6.4 创建 stdio 和 HTTP 两个样本。CLI 写入的 `command` 表示 stdio，`serverUrl` 表示 HTTP。实测 `agy mcp disable` 写入 `disabled: true`，`agy mcp enable` 删除该字段，`agy mcp list` 仍将后者列为 enabled。对可识别的传输，面板将缺省值标为“默认启用”，显式 false 标为“启用”。Codex 的 `enabled` 缺省仍显示“未指定”。本轮仅验证未登录的 Antigravity 会话。

回归入口为 `pnpm build` 后运行 `node --test test/domain/codex*.test.js test/domain/antigravity.test.js` 和 `node scripts/ui-interaction-smoke.mjs`。脚本使用临时文件和模拟绑定，不要求个人账号或模型凭据。

## 用户级 MCP 受管写入

方案 B 允许在已识别的 DSH、Codex、Antigravity 会话中选择不同的管理目标。开发版已接入 Codex 和 Antigravity 的用户配置。项目层、其他工具创建的行以及无法验证来源的行保持只读。切换目标不改变聊天内核。用户配置对多个项目有影响，当前工作区外的覆盖关系没有逐一检查。

### 操作

1. 普通聊天页按 `Alt+J`，按 `z` 选目标，再按 `2` 进入 MCP 配置。
2. 按 `a` 输入服务器名和程序路径或 HTTP(S) 地址。stdio 参数按 JSON 字符串数组填写，例如 `["/path/to/server.js"]`。没有参数直接回车。不要把密码、令牌或其他凭据填进命令行参数或 URL。暂未提供 env、headers 或 OAuth 的写入表单。
3. 核对确认页里的会话、目标内核、配置路径和操作。按 `y` 保存，按 `n` 或 Esc 取消。新行默认停用。面板不会直接运行输入的程序。
4. 选中标为“受管”的行，按空格再确认启停。启用后内核可能启动程序或连接服务器。按 `r` 重新读盘。Codex 当前会话还可按 `3` 查看缓存报告。不能从写入成功推断当前会话已经重载。
5. 选中受管行按 `Enter` 编辑。可修改名称、程序、参数或 HTTP(S) 地址，也可在 stdio 与 HTTP 之间切换。名称和程序或地址留空沿用原值。原 stdio 参数留空保留，输入 `[]` 清空。旧参数不会回显。改换程序时请检查原参数是否仍然适用。确认保存后条目停用，需重新确认启用。若所有字段都没有变化，不会写盘。
6. 选中受管行按 `d` 删除，核对目标名称后按 `y` 确认，按 `n` 或 Esc 取消。删除用户配置不会卸载本地程序，也不保证现有会话立即断开连接。
7. 按 `u` 撤销这个目标最近一次新增、启停、编辑或删除，关闭再打开面板后仍可操作。撤销编辑或删除会恢复原名称、连接参数、受管身份和启停状态，可能重新启动原服务。撤销新增会移除新增项。仅由该次新增创建且仍未变化的文件才恢复为不存在。原本是空文件则恢复为空文件。撤销不会继续回退到更早版本。

### 保存与排查

- Codex 只写 `$CODEX_HOME/config.toml`，默认 `~/.codex/config.toml`。使用独立 TOML 表，原文保留。会话工作目录到 Git 根之间的候选配置中出现同名声明、读取错误时，阻止写入。
- Antigravity 只写 `~/.gemini/config/mcp_config.json`。JSON 语法树提供位置，仅在目标位置插入或替换。拒绝重复键和损坏的 JSON。两种格式都在落盘前重新解析并比对整体语义，确保只有预期对象发生变化。
- 默认私有目录为 `~/.dsh-tui/skill-mcp-panel/native-mcp/<内核>/<配置路径指纹>/`。受 `DSH_TUI_HOME`、`SKILL_MCP_PANEL_HOME` 影响。这里的 `state.json` 存放所有权摘要、一次撤销及未完成事务信息。随机命名的 `.bak` 是原文件完整备份，可能含有原始凭据，权限为 0600。不要上传或放进版本库。备份目前不自动清理。
- 受管身份要求面板记录与文件中的实际内容相符。外部编辑、格式重排或丢失记录可能使条目转为只读。即使名称相同，面板也不会自动接管。整个文件变化会使旧撤销失效。
- 面板锁、写前指纹复核和同目录原子替换可阻止已检测到的冲突。官方 CLI 和其他编辑器不一定遵循同一把锁，最后一次校验与替换之间仍有竞争窗口。避免同时写入。写入中断后，若文件精确匹配事务前或后的指纹，下次读取自动选择相应记录。两边都不匹配时保留文件和备份，停止写入。先核对原始文件和备份，不要手改所有权记录。
- 撤销前根据原始备份重新演算该次修改。只有结果与当前文件逐字节一致时才允许还原。删除最后一个受管条目后，即使列表为空，仍可按 `u` 撤销。外部工具已占用被删除的名称，或更改了文件时，面板不会用备份覆盖新的内容。
- 改名会检查用户层和 Codex 当前项目路径上的新旧名称，撤销时再次检查。Antigravity 基于 JSON 属性位置处理相邻逗号，Codex 只替换或移除面板此前写入的 TOML 表。原生配置及面板备份之外的引用不自动改名。旧版受管记录只有 `added` 字段时，仍能按原方式撤销新增或启停。

### 复验

运行 `pnpm build`，再运行 `node --test test/domain/native-write.test.js` 和 `node scripts/ui-interaction-smoke.mjs`。测试在临时目录操作，验证 HOME 与目标路径隔离。真实终端验证在独立的 dsh-TUI 0.21.4 profile 中完成，覆盖两个内核的新增、启用、撤销及逐字节回读。Antigravity CLI 1.6.4 用 `agy mcp list` 交叉验证。Codex 会话报告曾列出 `unsupported` 和 1 个工具，不能据此判断模型调用成功。未使用真实登录凭据。

编辑和删除复验包括同名拒绝、保留字段、显式清空参数、切换传输方式、首行/中间行/末行/唯一行删除、过期确认、备份损坏及同名复用。在 116×32 和 58×18 两种尺寸的隔离终端中，将停用的 stdio 测试项改名并改为 HTTP，撤销后对比原始字节，再次编辑并删除。退出面板后重开并撤销删除，核对文件及受管身份。Codex 写盘结果使用独立 TOML 解析器核对，Antigravity 使用 `agy mcp list` 核对。改为 HTTP 后保持停用，未验证 HTTP 请求和实际工具调用。

## 跨内核技能管理

开发版中用 `z` 选择 Codex 或 Antigravity，进入技能页后用空格预览启停，`g` 输入组名增减成员，`b` 循环筛选分组，`f` 切换状态，`d` 预览删除，`u` 恢复最近一次删除。文件操作用 `y` 确认，Esc 取消。面板显示磁盘和配置状态，当前会话是否加载需要单独验证。

- Codex 按[官方技能文档](https://developers.openai.com/codex/skills/)使用用户配置的 `[[skills.config]]`。只追加所选 `SKILL.md` 的绝对路径规则。紧接着反向操作时，若移除末尾的面板规则就能恢复原状态，则移除该规则。交错编辑时可能保留多条规则。项目存在技能覆盖或配置无法安全解析时暂停启停。重启 Codex 后确认。技能与 MCP 共用 `config.toml`，改动后先前的 MCP 撤销可能因文件内容变化而被拒绝。原文件备份在面板数据目录的 `native-skills/codex-backups`，可能包含凭据，请勿上传。
- Antigravity 参考[官方发现规则](https://antigravity.google/docs/customization-discovery/?tab=cli)，在当前目录和用户的 `.agents/skills` 之外还检查用户的 `.gemini/config/skills`、`.gemini/antigravity-cli/skills` 和 `.gemini/skills`。面板通过 `SKILL.md` 与 `SKILL.md.disabled` 互相改名来启停。其他工具也可能失去对该文件的发现能力，包括使用相同目录的桌面应用。Codex 面板不能用配置规则恢复已改名文件。
- 删除会将整个技能目录移入面板回收站，包括脚本、资源和其他文件。共享目录的删除会影响所有读取者。确认前后核对目录内容，恢复时拒绝覆盖已有路径，回收内容已改变时暂停恢复。原有按路径配置和分组保留，同路径重新安装可能沿用原设置。
- 分组和回收记录保存在 `native-skills/<内核>/<范围摘要>/`，摘要依据项目根目录、用户目录和配置路径计算。没有 Git 仓库时以当前目录为准。恢复请回到删除时的内核和工作区。回收内容和配置备份未设自动清理。

### 技能复验

运行 `pnpm build`、`node --test test/domain/external-skills.test.js` 和 `node scripts/ui-interaction-smoke.mjs`。隔离 HOME 下的 dsh-TUI 0.21.4 在 58×18 终端分别进入 Codex 和 acp-agy，验证启停、分组、筛选、删除、关闭重开及恢复，并检查落盘内容。

另用 Codex CLI 0.180.0 的 app-server `skills/list` 验证两个同名技能。按名称禁用后两项均停用，面板按路径启用项目项后仅该项启用，再切换后两项均停用。两份技能文件保持不变。此版本实验中最后一条匹配规则生效。未验证模型实际调用或已登录 Antigravity ACP 会话的热加载。

## 统一交互与内核覆盖检查

本节说明开发版 Codex 和 Antigravity 的键盘操作。DSH 保留原界面，三个目标共用详情滚动和翻页逻辑。当前两个新目标尚无 DSH 的批量标记、鼠标分组树和完整技能正文阅读。

| 按键 | 技能 | MCP |
|---|---|---|
| `/` | 搜索名称、说明预览、路径、来源和分组 | 搜索列表显示的名称、来源、状态和传输类型 |
| `f` | 全部状态、停用、未停用、只读、共享 | 全部、停用、启用、受管、同名 |
| `b` | 循环选择分组，可叠加状态和关键词 | 无 |
| `x` | 清除搜索、状态和分组筛选 | 清除搜索和状态筛选 |
| `i` | 查看完整路径、来源、状态、分组、文件操作影响和描述预览 | 查看声明、配置路径和管理权限，不显示命令、地址、认证头 |
| Home / End / PgUp / PgDn | 跳到首尾或翻页 | 同左 |

搜索时 Enter 应用，Esc 放弃本次输入。查看详情时 Esc 或 `q` 返回。启停、删除、恢复的确认页可按 `i` 检查完整操作路径，在路径详情中按 `y` 不会执行写入。列表中“未停用”只代表文件存在且没有识别到停用规则。说明预览截取前 4096 个 UTF-16 代码单元，不搜索正文。MCP 配置错误始终显示，筛选不会解除同名冲突或授予写入权限。

在 58×18 的隔离终端中分别验证 Codex、acp-agy 的描述搜索、详情、筛选空态、分组、共享目录确认、完整路径、删除和重新打开后恢复。另用交互测试验证过滤后启停第二条 MCP 时写入正确、搜索中的操作键不会触发编辑。含方向控制符的技能路径降级为单项只读。

### 内核覆盖检查

以下命令在仓库根目录执行。脚本读取目标包的 `lib/types/dsh-adapter/backends.generated.d.ts` 清单，不启动内核，不枚举用户自定义 ACP 配置。未分类的内核、清单格式变化或条目数不符都会返回非零状态，需检查上游变化。输出中的 `implemented` 表示开发版已实现适配器，无法据此判断登录、工具调用或实际会话加载成功。

```sh
pnpm build
node scripts/check-backend-coverage.mjs
node scripts/check-backend-coverage.mjs "$HOME/.dsh/profiles/dsh-tui/node_modules/@deepseek-harness-tui/dsh-tui"
```

本次仓库依赖 0.21.1 的生成清单包含 Claude、Codex，已安装的 0.21.4 另含五个 ACP 预设。计入独立的 DSH 默认内核，后者共八个目标。

## 五个内核的只读预览

当前开发版的 DSH、Codex、Antigravity 已有管理功能。另五个内核在清单检查中显示为 `skill files only`。从普通聊天页用 `Alt+J` 打开面板，按 `z` 选择预览目标，不需要为浏览本地目录启动对应的 CLI。使用 `/` 搜索路径或来源，`x` 清除搜索，`i` 查看完整路径与检查过的目录，`r` 刷新。即使没有找到文件，仍可按 `i` 查看范围。

下表列出开发版实际检查的目录，链接指向各内核的技能文档。相对路径以宿主传入的当前工作目录为准，缺少本地绝对路径时只检查用户目录。

| 文档 | 当前目录下 | 用户目录下 |
|---|---|---|
| [Claude Code](https://code.claude.com/docs/en/skills) | `.claude/skills` | `~/.claude/skills` |
| [OpenCode](https://opencode.ai/docs/skills/) | `.opencode/skills`、`.claude/skills`、`.agents/skills` | `~/.config/opencode/skills`、`~/.claude/skills`、`~/.agents/skills` |
| [Gemini CLI](https://geminicli.com/docs/cli/using-agent-skills/) | `.gemini/skills`、`.agents/skills` | `~/.gemini/skills`、`~/.agents/skills` |
| [Qwen Code](https://qwenlm.github.io/qwen-code-docs/en/users/features/skills/) | `.qwen/skills`、`.agents/skills` | `~/.qwen/skills`、`~/.agents/skills` |
| [Pi](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/skills.md) | `.pi/skills`、`.agents/skills` | `~/.pi/agent/skills`、`~/.agents/skills` |

每个目录只检查一层非隐藏子目录中的 `SKILL.md`，显示目录名，按实际文件路径去重。未读取技能正文或这五个目标的 MCP 配置。目录存在、同名文件或“可能共享”标记都不能说明当前会话实际加载了哪一份。自定义目录、祖先目录、递归技能、独立 Markdown、扩展包和配置覆盖暂不纳入预览。来自这五种会话的用户切换到其他目标后仍保持只读。

验证使用临时用户目录和工作区。分别构造五种会话，检查各自目录、同名文件、无工作区、只读按键及切换到 Codex 时的权限。另在 dsh-TUI 0.21.4 的 58×18 隔离 Antigravity 终端中用 `z` 逐个预览五种目标，核对列表、路径和文件保留情况。未安装或启动这五个 CLI，未验证实际加载、认证、Pi 桥接或模型调用。
