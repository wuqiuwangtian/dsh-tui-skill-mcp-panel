# 发布准备与人工验收

面向维护者与发布前测试者。项目阶段以[需求文档 §14](需求文档.md#14-项目现状与下一步维护)为准；这里维护准入 A–G 的证据、复核入口和发布前测试步骤。历史开发包为 `0.1.0-dev.0`，不声明官方认证或 Verified claim。

**0.1.0 发布决定（2026-11-20）。** 原 AC-15 的实测偏差继续登记。用户接受按 D-17 的本地 TUI 支持范围发布，D-18 确认保留撤销所需备份。公开页面需要说明三版 web 共享分组的旧快照覆盖、部分 YAML 拒写、2.3.7 卡片消失和冷启动 stdio 的按键恢复办法。用户已授权完成候选包、发布页与项目独立复核后执行 AC-19。下文各批次的阻塞状态反映当时的决定。

## 1. 可复核的检查

在仓库根目录、安装开发依赖后运行，本轮使用 Node 26.13.1、pnpm 12.6.0、npm 和 `tar`。DSH CLI 0.4.0-rc.1 要求 Node `^24.22.3 || >=26.13.1`：

```sh
pnpm install --frozen-lockfile
pnpm check:manifest    # 官方 parser + 宿主语义检查 + 示例 descriptor 协商
pnpm check:tarball     # 清理构建 → npm dry-run → 临时实际打包/解包 → 入口导入
pnpm check:release     # 类型、域层/发布检查、打包、全部现有 UI/runtime smoke
```

`check:release` 只做本地检查，实际 tgz 放在临时目录，结束后删除，不上传或安装到用户 profile。`prepack` 先清理构建，再检查 manifest，因此从源码执行 `npm pack` 不会带入已删除源码的旧产物。构建会重建 `lib/types`，真实 TUI 验证期间先退出测试进程再构建。

打包文件清单由 `src/**/*.ts(x)` 推导：每个源文件对应 `.js` / `.d.ts` / `.d.ts.map`，另含 package.json、manifest、patch、README、LICENSE；多出旧探针、少了入口、混入私有文件或依赖未声明，均失败。实际 archive 逐文件核对字节并导入 `name/Config/apply`，依赖从当前锁定 checkout 解析；**这不等于全新 registry 安装验证**。

首次 M5 准备基线（de3b27d）的环境与结果见[结构化证据](research/evidence/m5-readiness.json)；后续共享分组写入修正见下方 §6，布局与当前包检查见 §7。自动化通过不替代下方人工验收，也不会自动启动发布。

## 2. 固定的准入基线

唯一机器配置为 [`scripts/release/admission-pin.json`](../scripts/release/admission-pin.json)。宿主开发依赖精确为 0.22.0（首次 M5 为 0.19.0）；使用其携带的官方 `@dsh-std/manifest` parser，核对 parser/core 的 SHA-256、宿主的 `DSH_STD_REVISION`、registry 摘要及契约文件摘要，再运行官方语义验证与协商。没有联网获取 schema，也不依赖维护者机器上的另一个源码 checkout。

本机对照 `/home/wqwt/code/dsh-TUI/vendor/dsh-std` 的干净 revision `614dfa1ac168db79fcf4577cf0ebb34e2e3b944b`，parser/core 构建产物与宿主所带文件逐字节相同。规范来源为该 checkout 的 `tui-profile/docs/plugin-admission-and-development.md` A–G 与已装 0.19.0 的实际实现；二者有差异时以实际实现核对并记录。

本轮纠正早期调研建议：`Scene` 通过 `contributes.x-dsh-tui` 声明；它是 extension，当前 Host Descriptor 不把它作为可协商的 runtime protocol 发布，不能塞进 `requires.contracts` 当必需能力。相关回归会证明这种写法被拒绝。`Command` 列为必需契约；slash 命令在 Cordis 运行时注册，`contributes.commands: []`，继续保持用户确认的 `permissions: []`。插件没有调用受 grant 控制的标准 Command client。

`check:manifest` 的 `compatible` 来自上游**示例 descriptor**，只证明该声明可以与示例协商。实际宿主能力、远程 attach、布局、用户数据都需单独验证；不把这个结果宣传成运行时已准入或安全隔离。

## 3. A–G 自查

| 项 | 本项目适用性、证据与剩余项 |
| --- | --- |
| A 包与身份 / TUI-PKG-001 | 根唯一 manifest；固定 parser 接受 0.15；稳定 ID `com.dsh-tui.skill-mcp-panel`；版本、入口、license、来源与 package 一致；早期 98 文件 archive 验证见 §40，当前开发版见 §49。ID 的整个生态唯一性未做全网保证；不提交 Verified claim。 |
| B 声明完整性 / TUI-PKG-002 | Command 契约、Scene 贡献、空 permissions/subscriptions/panels；无 provides / requires.services。官方 parser、profile 定义验证、声明漂移拒绝测试通过。命令名不使用内置 `/skills` / `/mcp`。可配置命令/场景名是本插件配置能力，manifest 描述默认值。 |
| C TUI 兼容 / TUI-HOST-001、TUI-RUN-001 | 示例 descriptor 协商通过；实际 0.19.0 真实 TTY 打开/关闭/重开场景通过。TUI-only，不依赖 GUI/浏览器、不声明 remote attach 或 Backend 贡献；无场景服务时命令返回可读错误，全部接缝缺失时等待注入，服务缺失不阻塞宿主。所有布局与远程环境未全面验收。 |
| D 运行时 / TUI-OBS-001 | `ctx.inject` 等待服务；注册清理归属注入作用域，服务移除立即撤销，恢复/重复 activation 只保留一份注册。真实 Cordis lifecycle 测试覆盖场景/命令服务分别移除、恢复、停用/再启用；runtime 的 timer/listener 随面板 dispose。实际宿主 HMR 见 §39～41，生命周期注册、取消和重装见 §42。 |
| E 清理恢复 / TUI-OBS-002 | 插件停用释放自己的运行期资源；卸载包不删除技能、MCP 配置、共享分组或私有备份/回收站；不提供 purge。停用管理器不会自动停用已保存的 MCP，也不会恢复被用户停用的技能。实际 tgz 的 CLI 安装、TUI 停用/再启用/卸载与卸载后两次启动已验证，9 个数据文件逐字节保留；见 §8，用户完整验收仍待执行。 |
| F 信任 / TUI-RUN-002、TUI-DEP-001、TUI-CLAIM-001 | README 安装前披露 trusted-in-process、非沙箱；安装/启用确认由宿主负责；真实 TTY 的 `/plugin install` 与 enable 信任提示及安装取消已验证（§8），完整人工复核仍待执行。依赖在 pnpm-lock.yaml，artifact SHA-256 随检查输出；未证明跨环境可重现或 provenance，不声明 Reproducible/Attested/Verified。UI/dump 脱敏测试通过，备份仍含原值并有私有权限。 |
| G 展示 | README 分列能力、兼容范围、权限、限制与开发状态；无“官方认证”“安全插件”等宣称。未来生态收录提交需作者本人操作与发布包版本/来源核对，目前未提交。 |

以上是自查记录，不表示 A–G 的全部人工/生态要求均已通过。

## 4. 发布前完整测试表

**当前分工以 D-14 为准（2026-11-16）。** 固定流程由 agent 执行并记录，优先复用能对应当前代码/运行环境的既有证据；尚缺的由 agent 补齐。用户只需正常使用，反馈真实终端/工作区组合、顺手程度、长期/偶发异常及 agent 无法覆盖的现场情况，不要求重复跑整表或填写 JSON。用户表示已试部分未发现问题，范围未逐项列举，记作部分使用反馈，不扩大成所有项目通过。

本表保留完整验收标准，但不再是一张派给用户的任务单。0.20.1 / rc.3 的完整安装生命周期、数据保留及信任提示，以及本地 HTTP/表达式固定流程已由 agent 补齐，结果与剩余边界见 §25。技能目录与 MCP 工具的模型请求证据见 §30～31；实际 web 共存仍有缺口。需要私有账号、远端服务或模型费用时，先列具体条件与有限请求范围，再沿用或取得必要授权；不要求用户交出秘密，也不将整套重复流程推回用户。涉及真实配置仍遵循既有授权边界，优先使用隔离目录。

| 状态 | 项目 / 最短操作与预期 |
| --- | --- |
| 当前版本隔离完整周期已补，见 §25；旧证据见 §8 | AC-9 安装/卸载：从构建源码或明确版本 tgz 安装 → `/skill-mcp` 打开 → 宿主停用管理器 → 命令/场景消失 → 再启用恢复 → 卸载 → TUI 正常启动；用户配置与数据保留。记录实际安装 spec 与包版本。 |
| agent 负责；目录/菜单证据见 §10/§24，请求目录见 §30，新版启停请求见 §40，新增/删除及同名回退菜单与请求见 §42 | AC-10 技能与模型同步：工作区/全局同名技能切换作用域；空格停用/启用，`/skills` 与下一步模型技能列表同步；非法 frontmatter 有原因，bundled 不可写。 |
| 新版实际包五轮 stdio 请求见 §40，早期验证见 §31 | AC-11 MCP：新增本地 stdio、修改参数、停用/启用/删除；观察热加载中→已生效、`/mcp` 工具出现/消失，模型侧同步；服务异常给出失败或超时。 |
| 新版本地 HTTP 及冷启动见 §41，旧版见 §25；stdio 两次启用及输出脱敏见 §32、§42 | AC-12 表达式/脱敏：stdio env 与 HTTP headers 用测试 `${ENV}`；重开/重载仍是表达式，其他字段不丢；UI、诊断、dump 不出现测试密钥明文。HTTP 若连接远端，使用自己控制的测试端点。 |
| 同会话逐字节恢复见 §36，新版冷启动及冲突分支见 §41、§43，旧版见 §25，外部变化单行合并见 §27 | AC-13 撤销：技能、受管 MCP 各删除后撤销；重开后仍能撤销；删除后外部修改目标文件，撤销拒绝覆盖。原始 profile MCP 行仅启停，home/表达式行不可编辑删除。 |
| 新版双 profile 隔离见 §43，早期分组持久化见调研 10，异常恢复见 §27～28，共享读写见 §32，loader 暂缺见 §35 | FR-8/9 分组/过滤：技能分组与 web 一致；MCP `g/f/ /x`、分组页 `t/a/r/d/Enter`；搜索与状态/组取交集；不同 profile 同名服务器不串组，重开保留成员，改名/删除/撤销归属正确。 |
| 0.20.2 六组合见 §40，0.20.1 见 §32，组件边界见 §22 | AC-14 布局：标题显示的场景宽 <64、64–89、≥90 列，inline/fullscreen；键盘/鼠标完成列表→详情→表单→确认→取消，无溢出/错位。包含长列表、CJK/emoji、空列表/过滤空结果；底部按钮可点击且与键盘范围一致。 |
| 隔离组合复验已补；仍未通过，见 §11.3 | AC-15 共存：技能双向刷新、受管块保留与 D-12 已验证；剩余 web/TTY 问题已定位，内核/web 候选已在隔离原宿主复验，真实环境尚未集成修复。共享技能分组并发边界另见 §6，剩余固定流程由 agent 负责，用户补充实际使用反馈。 |
| 新版文字、信任提示及取消路径见 §42，旧版见 §25、§32 | AC-16/18 限制与信任：MCP 顶部“无工作区级”、home 只读、帮助/README 一致；宿主装/启用前显示进程内全信任/非沙箱。错误/备份路径可找到，关闭面板后宿主键盘正常。 |

记录格式：包版本/提交、宿主/内核/Node、终端尺寸与模式、操作、实际结果、必要的脱敏截图/日志。失败保留最短复现，证据对应实际代码/环境与行为，不把局部通过扩大成整项验收。

**域层与发布项复核（2026-11-19）。** AC-1～4 对应技能发现、启停、添加、软删除和恢复测试，跨设备、冲突和清理的实际操作见 §13～16。AC-5 对应技能与 MCP 分组测试，共享格式及并发限制见 §6、§28、§32。AC-6/8 对应 MCP 写入、启停、迁移、冲突和撤销测试，含保留非目标字节与外部修改保护。AC-7 已覆盖保存、观察到生效、加载失败、超时和 home 只读；保存后才发生覆盖及明确需要重启的原始复现见 §37，D-16 实施及复验见 §39。AC-17 的固定 parser、dry-run 与真实解包均有自动检查。AC-18 的 A–G 自查见 §3，宿主信任提示见 §25。AC-19 尚未执行，当前版本与发布阻塞见 §5 和 §11.5。

### 4.1 可重建的验收与复现工具包

此包供 agent 执行固定回归或按具体故障生成复现环境，不要求用户例行执行。用户需要复现某个问题时，再给最小步骤和直接地址。关闭测试 TUI 后，在仓库执行：

```sh
pnpm check:release
pnpm prepare:acceptance ~/.dsh/profiles/dsh-tui/node_modules/@deepseek-harness-tui/dsh-tui
```

第二条命令只构建/打包自己的插件并准备 `/tmp` 夹具，不启动 UI、不安装 tgz、不请求模型、不写真实用户配置。输出 `instructions` 指向 `START.txt`，`results` 指向结果模板；四个互相独立的临时环境分别用于 fullscreen、inline、实际 tgz 安装/生命周期、真实 agent 技能目录同步。每次重新生成都会记录当前 commit、工作区是否未提交、实际 host/kernel/Node、tgz 摘要及全部初始为 `pending` 的用例。生成成功不自动改变任何 AC 状态。

执行者先阅读 `START.txt`，按其中的绝对路径启动单个夹具，输入 `/skill-mcp`，对照上表及 §8/§10/§22 填写 `results.json` 的 `status`、`actual`、脱敏证据路径；可使用 `pass` / `fail` / `blocked` / `pending`，未执行不要填 `pass`。两种布局夹具均含 60 分组、同名工作区/全局来源及停用技能。按标题的**场景宽**调整终端，不能把终端列数直接当场景列数。聊天显示模式先打开面板，再 Esc 关闭回到普通聊天页，读取对应临时 `terminal-mode.json`：`observedOutput:true` 后，fullscreen 的 `alternateScreenActive:true`、inline 为 false。inline 的宿主落地页和全屏场景也会临时进入备用屏幕，不能用落地页或面板打开时的备用屏幕状态区分聊天模式。保持 TUI 运行，在另一终端读取记录；退出后备用屏幕会关闭，不能再据此判断。普通启动不保证生成 `restart.log`，不以缺少它判断启动失败。

真实 tgz 安装先使用包内提供的临时 `manage.sh add <archive>`；停用/再启用/卸载同样只针对该临时 profile，细节见 §8。模型回合、不同 profile MCP 分组隔离及 web 共存仍需补对应测试条件；本地 HTTP 已有 §25 的独立夹具与证据，不能由本地 `ping` 或目录观察代替。KI-01～03、FR-17 MCP 强制覆盖及元数据/共享分组并发边界继续按需求 §14.1 保留；AC-15 未通过。代码或依赖升级后重新生成，不复用旧的 `/tmp` launcher。

## 5. 发布执行前提

1. 处理需求 §14 的剩余发布缺口，按 D-14 完成对应固定流程验证、记录剩余用户现场反馈条件；本轮检查通过不会消除共享技能分组并发等已知限制。
2. 用户确认要发布的版本与范围，再同步 package/manifest/version/tag；目前不创建 tag。
3. 对最终提交重跑 `pnpm check:release`，重新生成最终 tgz 与摘要；当前开发包摘要不是未来发布包摘要。
4. 获得打 tag / npm 发布 / Release 上传的对应授权后，才执行 AC-19；provenance 与生态投稿依据当时实际渠道处理。未发布前不写成已完成。

## 6. 共享技能分组写入保护

2026-11-09，依据 FR-17 / Q11 补齐面板侧保护，schema 仍为 web 兼容的 `{ version: 1, groups }`。加载时记录原始字节指纹；保存取得 `groups.json.panel.lock` 后重读，任何外部变化（包括其他组或格式变化）都会拒写，不自动合并过期 UI 意图。按大写 `R` 全局刷新后重试。多个 TUI 写者共享该锁，一个旧快照成功后另一个必须刷新；UI 不误报两者均成功。

已有文件写前必须保存精确原文到私有 `backups/skill-groups/<UUID>/groups.json`（0600，新目录 0700），失败则停止。未编辑的顶层/分组字段、其他作用域、无效外来记录保留；重命名不顺手修复异常 scopes 容器。提交前再比对，提交后读回核对；诊断页显示源文件、写入状态、备份路径，状态条显示冲突/只读警告。

损坏 JSON/非 UTF-8 读取时在锁内重读后复制 `.corrupt-<fingerprint>` 精确备份，重复刷新不重复备份，**不移动共享源文件**。备份成功才允许之后用同一快照恢复写入；备份失败只读。未知版本、非法顶层结构、符号链接只读，读取错误不伪装成“空配置”。这些规则避免读取损坏文件时误移动刚被 web 修复的新内容。

自动化涵盖新建/改名/删除/成员变更的旧快照拒写、双进程互斥与刷新重试、提交前无锁替换、备份失败、权限保留、原始损坏字节与未知字段保留；真实 UI/runtime smoke 增补冲突提示与刷新流程。实际 web 2.3.7 API 在临时 home 上验证两端互读与顺序修改；同时明确复现了 web 后提交旧状态仍可覆盖 TUI 的限制。证据见 [`skill-groups-concurrency.json`](research/evidence/skill-groups-concurrency.json)。

复核：

```sh
pnpm test:ui:interaction
node scripts/skill-groups-interop.mjs ~/.dsh/profiles/web/node_modules/dsh-skill-mcp-panel
```

后者需要本机已装 web 2.3.7，只从安装目录读代码，所有数据写入临时目录并清理，不纳入要求独立可运行的 `check:release`。其他环境可使用域层/界面回归，无需安装 web 插件。

**未解决的边界**：web 2.3.7 的组 API 不遵守此锁，也没有快照比较；它在 TUI 保存后提交旧内容仍会丢掉 TUI 的新成员。最终检查与 rename 之间也存在不遵守锁的写入竞争窗口。因此完整 web/TUI 并发安全仍需要上游协作，当前使用时避免同时编辑同一个共享分组文件；这不是“自动化已通过”的项目。备份自动清理未接入，发布前完整人工验收继续保持待执行。


## 7. 布局与异常交互回归

2026-11-09 补齐 M5 局部回归，证据为 [m5-layout-verification.json](research/evidence/m5-layout-verification.json)。`pnpm check:release` 完整通过：82 项域层/发布测试，原有全部 UI/runtime smoke，以及新增 8 种场景尺寸下的 176 项断言。可单独运行 `pnpm test:ui:layout`；若需逐屏文本，使用 `LAYOUT_SMOKE_DUMP=/tmp/panel-layout pnpm test:ui:layout`。构建前先退出正在运行的测试 TUI，避免 HMR 干扰。

场景尺寸为 40×16、58×20、64×24、72×24、92×24、93×24、110×30、160×40，每种含缩小到 20×8 后恢复。夹具使用 60 项技能、分组及 MCP、长 CJK/🧭 字段、多页正文/帮助/确认框、空结果、只读行与扫描/读取错误。检查包括标题与动作可见、首尾可达、过度翻页不空白、错误替换长详情时偏移收敛、输入末尾和 Unicode 退格、错误 args 不提交、过小区域阻止隐藏操作且恢复草稿、密钥不出现在终端帧。该脚本是内存 runtime + 真实宿主 React/ui 渲染，不声称替代真实文件写入或宿主服务测试。

本轮修复：帮助/确认/信息框按 cell 折行并分页；所有页签动作条按实际行数分配高度；技能/分组首尾及诊断滚动边界统一收敛；长输入显示末尾；MCP `i` 可分页查看已知字段的脱敏详情（未知键仍不展示）；窄屏组名分配更多宽度；技能正文超过 400 行显示预览限制。可用区域小于 40×16 时保留草稿，暂停隐藏操作，只允许关闭。终端最后一行需留给渲染器换行，避免整个标题被推出屏幕。

测试终端使用开发依赖 `@xterm/headless` 与精确固定的 `@xterm/addon-unicode11@0.9.0`，按[官方用法](https://github.com/xtermjs/xterm.js/blob/master/addons/addon-unicode11/README.md)启用 Unicode 11 宽度表，避免旧宽度表把 🧭 当成一个 cell 后生成假的残影。该依赖不进入运行时 dependencies；不据此保证所有组合 emoji/字体宽度一致。

真实 TTY 另用本机 0.19.0 / 内核 0.2.2-rc.1，全部数据在 `/tmp` 的独立 home/profile：fullscreen 终端 44×18（场景 40×16），inline 终端 62×24（场景 58×22）。两种模式实按键盘打开场景、技能详情 End 到第 99 行、帮助 End 到限制段、MCP `i` + End 到第 79 个 env 键；标题、翻页/关闭入口均可见，env 仅显示键与“值已隐藏”。宿主 `restart.log` 分别记录 `fullscreen:true/false`，没有仅凭修改配置推断模式。宿主会把显示偏好导入临时 `user/.dsh-tui/settings.json`，inline 复验需在该临时文件设 `values.fullscreen:false` 并重启；仅修改 patch 不足以覆盖已导入偏好。探针未请求模型、未改真实 `~/.dsh`，退出码均为 0。

复核时先按 AGENT.md §7 准备隔离探针：调整窗口，使场景显示目标可用尺寸；`?` → `End` 应看见限制段与关闭提示；技能 `Enter` → `End` 应显示正文末尾；MCP `i` → `End` 应显示脱敏末页；编辑长字段应能看到末尾，缩小窗口后操作暂停，放大恢复草稿。输入和确认都用 `Esc` 取消即可。

**仍待完整验收**：不同终端渲染器与连续 resize、模型侧同步、web/TUI 完整 UI 共存；鼠标已补 §9 的隔离 agent 证据，完整用户交互验收仍待执行；安装/卸载的隔离 agent 证据已补于 §8，用户完整验收仍待执行。当前布局为 <72 单栏、72–109 双栏、≥110 三栏，与需求 §6.1 的初始分档/可选帮助栏有差异；原设计与 AC-14 不改为“已通过”，由发布前完整验收核对。


## 8. 实际 tgz 安装、停用与卸载

以下为 0.19.0 / rc.1 历史证据；0.20.1 / rc.3 完整周期复验见 §25.1。

2026-11-09，产品源码基线 `1b53ccf`，开发包 `0.1.0-dev.0`；[结构化证据](research/evidence/m5-install-lifecycle.json)记录 artifact SHA-256、独立安装依赖、宿主注册变化、各阶段数据哈希与信任确认文本。实际 archive 为 62 文件，SHA-256 为 `94acdd05f582ccc6a5f3f71460624d1b5f1415d568cb956db8f8eb4499a1551c`，与 §7 的产物相同；本轮只增加开发验证脚本/文档，不改运行时代码。

安装经真正的 `dsh plugin --profile panel-verification add <tgz> --ignore-scripts`，包在临时 profile 的 `.pnpm` 中解包；面板及其运行时依赖都不链接源码 checkout。实际解析为 schemastery 3.19.0、get-east-asian-width 1.7.0、yaml 2.9.1。宿主 0.19.0、Cordis 4.1.0 和内核 0.2.2-rc.1 复用本机安装，仅以 `link:` 引用；pnpm 12.6.0 对这些 link peer 报未满足，实际解析版本满足面板声明。该警告保留在证据中，不据此声称全新宿主 registry 安装通过。该 tgz 及新装的纯 JS 依赖无需安装脚本；CLI 首次安装使用 `--ignore-scripts`，随后实际 `/plugin install` 重装使用宿主默认安装流程，也成功打开面板。

真实 TTY 操作与结果：

1. CLI 安装后 `/skill-mcp` 打开；实际将技能加入既有组、删除进回收站、启用本地 MCP、创建 MCP 分组，产生可核对的私有配置、两类备份、回收站。另有预置停用技能作为保留对象。
2. `/plugin disable dsh-tui-skill-mcp-panel` 后，观察探针记录全局命令不存在、场景注册 0 个、对应 loader 行 0 个；依赖仍安装。该宿主的 bundle 停用是从 composition 的 bundles 列表撤下，不能只找 `disabled:true` 的行来判断。
3. `/plugin enable dsh-tui-skill-mcp-panel` 的确认框出现“本进程内运行、无沙箱”“授权是行为约束，不是安全隔离”；确认前未启用，确认后命令与场景各恢复一份，重新打开正常。随后再停用，数据完全一致。
4. `/plugin remove dsh-tui-skill-mcp-panel` 显示卸载确认；执行后 package 依赖、bundles 项和顶层安装链接均移除。停用技能、共享技能组、私有 MCP 组、备份、回收站、profile/home patch 共 9 文件哈希不变。完全退出再启动正常；`/mcp` 仍报告 `mcp-probe（1 个工具）: ping`，说明卸载管理器没有自动停用保存的 MCP。
5. 在卸载后的 TUI 中 `/plugin install <tgz>`，安装前显示进程内全信任/无沙箱/不会自动更新，并提示安装前尚不能判定声明；此时服务显示包名未知，不伪称已验证来源。Esc 取消后包仍不存在、9 文件不变。再次确认安装后面板恢复，重新打开可读到原分组、停用技能和回收站。最后再卸载、重启，9 文件仍不变。三个 TTY 进程均正常退出；没有模型请求或真实 `~/.dsh` 写入。

复核需要本机已装 CLI、宿主 0.19.0、npm/pnpm；脚本只准备 `/tmp` 数据，不自动安装或启动：

```sh
node scripts/prepare-install-probe.mjs ~/.dsh/profiles/dsh-tui/node_modules/@deepseek-harness-tui/dsh-tui
# 将输出 root 填到下面；每次运行都会生成新的隔离目录。
probe_root=/tmp/skill-mcp-real-tui-REPLACE
"$probe_root/manage.sh" add "$probe_root/dsh-tui-skill-mcp-panel-0.1.0-dev.0.tgz" --ignore-scripts
"$probe_root/run.sh"
```

TUI 中先 `g` 将 `probe-skill` 加入 Retained group、`d/y` 删除它；MCP 页选 `mcp-probe` 启用，`g` 新建分组。生成这些真实数据后，在另一个终端执行下列基线检查。然后回到 TUI，关闭面板，依次运行上述 enable/disable/remove 操作；每次完成后再执行对应检查：

```sh
# 启用时记录基线（TUI 必须仍在运行，观察探针服务须就绪）。
node scripts/install-probe-state.mjs "$probe_root" baseline on
# 停用后：
node scripts/install-probe-state.mjs "$probe_root" disabled off baseline
# 再启用后：
node scripts/install-probe-state.mjs "$probe_root" enabled on baseline
# 卸载后，以及退出并重新启动 run.sh 后：
node scripts/install-probe-state.mjs "$probe_root" removed removed baseline
```

预期命令输出 `OK`、保留文件哈希一致；违反期望、服务未就绪或旧宿主进程已退出均失败。探针从宿主内部只读查看全局命令和场景注册；不执行面板 handler、不请求模型、不进入发布包。真实 TUI 操作仍须人工/TTY 驱动，该检查脚本不会代替用户点击确认。脚本不纳入 `check:release`，以免要求所有开发机预装 CLI/完整宿主或自动下载依赖。

**边界**：这是隔离目录中的 agent 验证，§4 的用户完整验收仍待执行；没有全新宿主/内核 registry 安装、跨平台、安装失败回滚、生态准入或发布验证。CLI 的 add 命令本身未展示宿主 TUI 的信任确认；上述安装信任证据来自真实 `/plugin install`，与 CLI 安装结果分别记录。


## 9. 鼠标交互与选中项保持

2026-11-09，基于 `752d992` 继续 M5。真实 TTY 的 SGR 鼠标报告复现并修复三项问题；[结构化证据](research/evidence/m5-mouse-verification.json)保留修复前/后屏幕文本、事件坐标、文件结果及自动化断言。

- 窄屏点击技能行后，外层卡片的 click 冒泡会把详情焦点改回列表。宿主 0.19.0 的这条路径只检查 `stopImmediatePropagation()`；技能行现在明确阻止后续祖先处理，并在窄屏详情提供 `[←返回]`。点击进入、返回均不需要键盘导航。
- 技能启停会把 `SKILL.md` 改名为 `SKILL.md.disabled`，扫盘 ID 随物理路径变化；旧选择丢失后会退到第一行。现在优先匹配精确 ID，只有旧 ID 消失时才尝试同来源的启停对应路径，保持当前技能选中。若两种路径同时存在，原精确 ID 优先，不把不同实例合并。删除当前项后仍正常转到剩余列表。
- 选择框原先只显示 Esc 提示，没有鼠标取消入口。现在选择框提供 `[Esc 取消]`，MCP 字段选择、分组选择均可点击取消；输入文字仍使用键盘。

`pnpm check:release` 完整通过：82 项域层/发布测试、176 项布局断言，以及新增 **61 项鼠标断言**（场景 40×16、58×22、116×33）。`pnpm test:ui:mouse` 可单独复验；可加 `MOUSE_SMOKE_REPORT=/tmp/mouse-results.json` 保存断言列表。脚本通过宿主 `AlternateScreen` / React / ui 渲染，把 SGR 按下、释放、滚轮送入 stdin，按终端 cell 定位可见文本；不直接调用组件的 onClick/onWheel。内存 runtime 记录动作，测试保留选中技能、确认/取消、撤销、分组、帮助/详情分页、MCP 字段提交/取消及脱敏；不将它写成真实文件/HMR 的验证。

另用本机宿主 0.19.0 / 内核 0.2.2-rc.1 的真实 TTY，在临时 home/profile 验证终端 62×24（场景 58×22）与 120×35（场景 116×33）：点击技能详情与返回、列表/正文滚轮、作用域与页签、分组行选择/滚轮、帮助与 MCP 信息末页、输入提交/取消、选择框取消、诊断滚轮；鼠标启停 `mouse-002` 两个方向后仍选中它。删除取消保留文件，确认后正确文件进回收站、第一项未删，撤销恢复停用文件；选择分组后共享 JSON 确有目标成员。对表达式控制的只读 MCP 点击编辑没有进入表单；取消新增表单后整个 profile patch 哈希不变。MCP env 80 个键可滚到末尾，值未出现在屏幕中。四个探针 TTY 进程均正常退出，没有模型请求或真实配置写入。

复核前提：已装 CLI 与宿主 0.19.0，终端能路由鼠标。先退出正在运行的开发 TUI 再构建；下面只生成 `/tmp` 夹具，不自动启动或改用户 profile：

```sh
pnpm build
node scripts/prepare-mouse-probe.mjs ~/.dsh/profiles/dsh-tui/node_modules/@deepseek-harness-tui/dsh-tui
# 在真实终端运行输出的 run.sh，输入 /skill-mcp。
```

夹具有 42 项技能、40 个技能分组、33 行初始停用 MCP，正文 100 行、测试 env 80 键。先用约 62×24 的终端：点击 `mouse-002` 应进入详情，点击启停后仍显示它，点击删除 → 取消应保留，确认后应减少一项，撤销恢复；点击 `[←返回]` 回到列表。点击分组选择与 `[Esc 取消]`，应关闭选择框；MCP 新增中点击字段、键入测试文字，再点击提交/取消与选择框取消，应回到相应上一层，未保存时 patch 不变。点击帮助/详情的 `[末]` 应显示末页；滚轮只作用于指针所在列表或详情。放大到约 120×35，作用域/列表/详情分别可点击和滚动。

**验收边界**：SGR 序列证明当前宿主命中检测与路由，不保证所有终端模拟器、物理鼠标驱动、快速滚轮/拖拽/复制或 inline 的鼠标行为；用户 AC-14 完整验收仍待执行。原始布局断点设计差异继续保留；本轮不修改 profile MCP 的写入边界，也不据鼠标检查宣称模型同步/双端共存或发布通过。


## 10. 技能启停与实际 agent 目录同步

2026-11-11，产品基线 `02b7c7c`，本轮没有修改运行时代码或依赖。[结构化证据](research/evidence/m5-skill-sync-verification.json)记录 10 个阶段的实际 scoped 目录、面板有效集合、可调用策略、正文来源和真实 `/skills` 菜单文本；测试没有请求模型生成。

观察器运行在真实宿主 0.19.0 / 内核 0.2.2-rc.1 中，使用与 TUI 相同的 `serviceForAgent` 取得实际已挂载 preset 的技能注册表，再调用 `snapshot({ scope: agent, cwd })`。同时记录宿主层快照：其 complete 为 true、数量为 0，而当前真实 agent 有 7 项 `sync-*` 技能；二者作用域不同，不能把 host 空目录当作 agent 无技能。

为避免观察器干预缓存，只有在 snapshot 自己报告名称/路径等目录变化后才读取当前赢家正文，不反复 `get()` 已消失的旧文件；后者可能主动使缓存失效，掩盖 watcher 问题。观察器没有调用面板刷新、provider invalidate、agent dispatch 或 model generate。记录脚本等待正常变更传播，最多 8 秒；这不是精确的 watcher 延迟测量。

| 阶段 | 真实面板操作与检查结果 |
| --- | --- |
| initial | 7 项 `sync-*` 有效技能与 agent 中立目录逐项同路径/来源；非法 frontmatter 明确标无效，`.system` 子树不进入目录。 |
| local-off / local-on | 从面板停用/恢复工作区目录束 `sync-local`；物理文件改名、agent 目录与已注册 slash 命令移除/恢复，正文加载变为缺失/LOCAL-BODY；重开 `/skills` 同步为 6/7 项。 |
| shared-off / shared-on | 停用/恢复**工作区**的 `sync-shared`；数量仍是 7，但当前赢家与正文从 Workspace winner/WORKSPACE-WINNER 切到 Global fallback/GLOBAL-FALLBACK，再切回；`/skills` 来源与简述同步。不能只以“名称是否消失”判断停用成功。 |
| flat-off / flat-on | 平铺 `sync-flat.md` 改名为 `.md.disabled` 再恢复；菜单、agent 与命令集合移除/恢复，正文加载相符。 |
| global-off / global-on | 全局目录束 `sync-global` 停用/恢复；同一 agent 与 `/skills` 菜单同步变化。 |
| bundled-ro | 对受控 bundled 夹具尝试启停，面板提示只读；文件、agent 目录和菜单保持不变。这里使用显式测试 bundled 根，不代表已核对所有用户启动器的随包路径。 |

调用策略需要分开核对：`disable-model-invocation:true` 的 sync-human-only 保留在菜单和用户命令中，却不进入 model-eligible 集合；`user-invocable:false` 的 sync-model-only 保留在中立目录/菜单中，但菜单不带 `/`、不注册直调命令，仍可进入 model-eligible 集合。每个阶段都比较了面板对应策略，未把菜单出现与可直调或模型可调用画等号。

复验前提：已装 CLI 与宿主 0.19.0；先退出正在开发的 TUI 再构建。脚本只生成临时 home/profile，不启动、不修改真实配置：

```sh
pnpm build
node scripts/prepare-skill-sync-probe.mjs ~/.dsh/profiles/dsh-tui/node_modules/@deepseek-harness-tui/dsh-tui
# 在真实终端运行输出的 run.sh，然后 /skill-mcp。
```

在第二个终端，将输出 root 赋给 `probe_root`。面板首次打开后执行 `node scripts/record-skill-sync.mjs "$probe_root" initial`。在面板用 `/` 搜索目标 → Enter 结束搜索 → 空格启停 → 执行对应阶段检查，再退出面板打开 `/skills` 对照菜单。每对 off/on 阶段完成后再测下一对；对同名技能，确认选中的来源为工作区，恢复时工作区停用行可能排在全局赢家之后，需选中正确行。

```sh
probe_root=/tmp/skill-mcp-real-tui-REPLACE
node scripts/record-skill-sync.mjs "$probe_root" local-off
node scripts/record-skill-sync.mjs "$probe_root" local-on
# 同理依次 shared-off/on、flat-off/on、global-off/on、bundled-ro。
```

预期每次输出 `OK`，snapshot complete、同一 idle agent 的目录与面板赢家一致，物理文件和策略、slash 注册一致。脚本不会替你启停或刷新；旧宿主已退出时会拒绝读取留存快照。此探针需要本机实际 CLI/宿主及 TTY 驱动，不纳入通用 `check:release`。10 个阶段始终为同一 PID/agent，实际 TUI 正常退出；另验证退出后快照被拒绝。

**尚未验证**：本轮证明的是注册表、正文加载、用户菜单及模型可调用目录源的同步，没有执行 `agent/pre-step`、生成模型请求或检查实际请求消息中的 catalog 更新。因此 AC-10 的真实模型请求与行为仍待完整人工验收；没有据此将整个 AC-10 标记通过。自定义根、运行期注册技能、普通启动器 bundled 路径和跨 profile 会话不在本轮覆盖范围。

## 11. web/TUI 完整 UI 顺序共存

2026-11-11，产品源码基线 `c99651d`，web 面板 **2.3.7**、官方 web app/内核 **0.2.2-rc.1**、TUI 宿主 **0.19.0**。通过 Playwright 驱动真实 Chromium 网页和同一 Cordis 宿主的真实 TTY，交替操作同一个临时 profile。测试专用启动插件只提供回环地址、随机端口和本地认证链接；网页组件、RPC、loader、TUI 均为实际安装的实现。两个面板 bundle 默认使用相同 entry id，因此夹具为 TUI 单独插入 `tui-panel-interop`，保留实际 web bundle。没有修改第三方已安装包或真实用户配置。

[结构化证据](research/evidence/m5-web-tui-interop.json)记录 8 个观察项：5 项符合预期、3 项复现兼容失败。**AC-15 未通过，属于发布阻塞**；不能用“共享文件未损坏”代替“双端状态一致”。

| 实际 UI 操作 | 结果 |
| --- | --- |
| web 停用全局 `interop-skill`，TUI 刷新 | `.disabled` 文件与 TUI 停用显示一致 |
| TUI 恢复技能，web 完整刷新后重新打开面板 | 文件恢复 `SKILL.md`，web 开关显示启用；未验证自动刷新 |
| TUI 启用原有 `mcp-probe`，web 点击 Refresh | loader 为 active，web 能看到 1 个工具，开关仍显示 Disabled |
| web 对该 MCP 先启用再停用 | 原行恢复停用，但 TUI 的 `disabled: false` 覆盖仍使服务 active；完整刷新也不一致 |
| web 新增 `interop-web`，TUI 刷新 | 本地 stdio 服务器可见且 active |
| TUI 新增 `interop-tui`，web 刷新 | 同样 active/1 个工具；创建前全部字节原样保留，两种受管块共存 |
| web 停用 TUI 新增行（此时尚无该行覆盖） | TUI 刷新显示停用、fiber disposed；web 自己的受管块字节未变 |
| TUI 恢复自己新增行，web 完整刷新 | 服务 active，web 开关仍 Disabled；web 受管块字节未变 |

修复前（`c99651d`）的根因已由安装源码与 UI 交叉确认：本插件 `saveMcpToggle` / `upsertManagedToggle` 对原始行和受管行都写独立的 `id + disabled` 覆盖；web `listMcpPatchRows` 只列有 `name` 的 MCP 行，其开关从原行取值，忽略后续覆盖。这也说明该问题不限于原始行。共同使用文件锁只能串行保存，不能保证双方理解配置的方式一致。

另观察到 web 2.3.7 三次开关操作后 `serverCard` 抛出 `TypeError: Cannot read properties of null (reading 'ok')`，导致主面板消失；完整刷新可恢复。未改该第三方问题，不把其他版本的表现推定相同。一次自动输入多发 Esc 退出 TUI 表单，误触发聊天；隔离环境无 API key，回合本地失败后已中断，未完成模型调用，不计入模型验收。后续驱动逐步核对当前模态状态。

复验需要本机已安装上述 CLI/宿主/web 包、已构建仓库和浏览器。准备脚本只写新建的 `/tmp` 目录，不启动服务、不下载依赖：

```sh
pnpm build
node scripts/prepare-web-interop-probe.mjs \
  ~/.dsh/profiles/dsh-tui/node_modules/@deepseek-harness-tui/dsh-tui \
  ~/.dsh/profiles/web/node_modules/dsh-skill-mcp-panel
# 在终端执行输出的 run.sh；初次后端选择选 DSH，完成临时欢迎界面。
```

服务启动后，用浏览器打开输出 root 中 `web-auth-url.txt` 的本地链接，接受官方预览说明，进入 **Skill / MCP**。该文件权限 0600，内容是临时认证凭据，勿提交或贴入报告。TUI 输入 `/skill-mcp`。先按上表交替启停 `interop-skill`，再 TUI `2` → 选择 `mcp-probe` → 空格启用 → 等待已生效 → web **MCP → Refresh**；当前会复现“Disabled + 1 tools”。TUI 大写 `R` 刷新后可用 `<root>/dump.json` 核对 `enabled:true, phase:active`；dump 仅在扫描/显式刷新时更新，旧 dump 不代表当前状态。新增 MCP 复用 `test/fixtures/mcp-stdio-server.mjs` 与当前 Node 绝对路径；TUI 的 args 填 JSON 数组，web 每行一个参数。不要连续发送多个 Esc 后继续输入，先确认仍在面板内。测试结束关闭浏览器、Esc 退出场景并退出隔离宿主。

**历史决策节点**：上述问题最初受“原始 YAML 零改动”约束阻塞。用户随后明确允许精确修改已有 MCP 的 `disabled` 并处理本插件旧覆盖，已采纳为 D-12 / [ADR-0002](decisions/0002-mcp-disabled-in-place.md)，实现与验证见下节。原始行 CRUD、home/表达式只读边界继续有效。`e6979ea` 的旧包为 62 文件、85,939 字节，SHA-256 `237f4f22d3508b0024eca29c98b70d3c3bab545f2ccb60a86a322da5be59396c`，仅作历史基线。

### 11.1 D-12：精确启停与旧覆盖迁移

2026-11-11，在用户授权后修复覆盖语义冲突。新模块 `src/domain/mcp/toggle.ts` 按 id + serverName 定位唯一定义，只修改/插入普通布尔 `disabled`，启用时可移除无注释的独立字段；其他文本不重新序列化。已有 profile 行的配置编辑/删除未开放。保存沿用两层快照、共享锁、完整原文私有备份与原子写入；表达式、非布尔值、别名、重复身份、外来同 id 覆盖及无法安全定位的格式拒写。

旧条目有两种明确处理方式：目标下次启停时只清理对应旧覆盖；MCP 页 `m` 或鼠标按钮打开保存状态预览，确认后整批迁移。混合启用/停用状态保持不变，任何目标不能安全处理则整批停止。确认绑定预览时的路径与内容快照，runtime 在弹窗期间刷新也不能扩大提交范围。打开/刷新面板不自动写。围栏内有外来行时保留围栏和外来字节，不能以 marker 还存在判断迁移失败。

[结构化证据](research/evidence/m5-mcp-precise-toggle.json)记录三种来源的 12 个启停观察、一个网页实际表单新增条目的 2 个双向观察，以及整批/单条迁移、鼠标取消、首轮 9 份私有备份。7 次 TUI 启停的完整候选文本与实际文件逐字节核对；整批和单条迁移同样匹配候选，保留外来行。工具数与 loader active/disposed、网页开关在记录的稳定阶段一致。

验证入口：

```sh
pnpm check:release
node scripts/mcp-web-interop.mjs ~/.dsh/profiles/web/node_modules/dsh-skill-mcp-panel
```

本轮 `pnpm check:release` 最终以退出码 0 完成。前者覆盖类型、96 项域层/发布测试、176 项布局、61 项鼠标及既有 runtime/UI smoke；MCP CRUD 的 120/58 列还验证迁移确认/取消、预览过期拒写及迁移后旧撤销记录拒绝覆盖。后者仅使用临时文件，调用实际 web 2.3.7 编辑器/模型与 TUI 保存路径，检查三种来源的 18 个交替读写/迁移观察；这是模块级补充，不代替完整 UI。

人工复验沿用本节的隔离组合宿主。可在夹具中预置旧覆盖，启动后 `/skill-mcp` → `2`：先按 `m` 查看目标并取消，文件应不变；再次确认后旧受管覆盖数量归零，保存的启停状态不变。再从两端交替启停，网页点击 Refresh，TUI 刷新，核对工具出现/消失。修改原始行时仅 `disabled` 发生变化；`Enter`/`d` 仍不能编辑或删除原始行。普通格式可复现该修复，但下述边界不能忽略。

**仍未闭环，AC-15 与发布仍不标为通过**：

- web 2.3.7 在 7 次成功开关后出现独立的 `serverCard` 空值崩溃，记录的网页核对是在完整刷新恢复后完成。未修改第三方包，不能宣称不需要恢复的完整 UI 交互已通过。
- 手写多行 flow 配置中，web 在启用后再次补入 `disabled` 会生成非法候选并拒写，原文件保持完整；表单 Edit 也复现片段定位错误。通过 web Add server 重生成它自己的受管块为普通格式后，受影响的最后两个观察才通过。该失败和恢复路径均保留在证据中，不算 flow 格式兼容已修复；TUI 不擅自重排 config 来规避它。
- 隔离 PTY 两次变为 canonical/echo 输入；一次手动恢复、一次有日志的恢复后继续核对，受影响的旧 dump 被丢弃并重新获取。追加旧式覆盖停用的单次对照未复现，原因和归属仍未定位，不能排除宿主、夹具或交互回归；产品未新增接管 stdin/raw mode 的代码。最终确认快照保护另用新启动的真实 TTY 复验迁移，正常退出。
- 用户完整验收、真实模型请求同步、技能组的无锁 web 后提交覆盖仍按原边界保留。降级旧 TUI 会重新生成覆盖，需要再次迁移。

### 11.2 剩余互操作问题溯源与候选修复（2026-11-11）

本节更新 §11.1 当时“原因未定位”的结论，保留历史测试记录。产品源码基线仍为 `c581d2b`，**本轮没有改动 `src/`、真实 profile 或已安装第三方包**。新增隔离复现脚本与[脱敏结构化证据](research/evidence/m5-interop-root-causes.json)，另提供[针对官方 web 2.3.12 的 flow 候选补丁](research/evidence/web-2.3.12-flow-span.patch)，尚未提交上游或安装。**AC-15 仍未通过，不能发布。**

**问题一：web 开关后卡片崩溃。**【已验证事实】web 2.3.7 点击 MCP 开关后，卡片可能消失并抛出 `Cannot read properties of null (reading 'ok')`；刷新能恢复。原因是 `lib/mcp/gateway.js:230` 返回 `{ server, reconciled }`，`lib/client.js:4759` 的 adapter 原样透传，而 `applyToggle`（4080 起）把整个返回值当服务器卡片保存。错误卡片没有 `serverName`，与空 `oauthNotice` 的可选属性比较成为 `undefined === undefined`，进而访问空值的 `.ok`。单纯给 `.ok` 加判空只能隐藏后果，不能纠正卡片数据。

具体修复位置是 web 返回值到卡片的边界。2.3.7 临时候选在 adapter 解包并校验 `result.server`；实际浏览器完成 6 次 web、4 次 TUI 交替启停（普通和 flow 行），无需整页重载，另完成 flow 表单编辑/删除及外部字节核对。正常 **Refresh** 用于读取热加载后的工具数，不把这算作自动刷新能力。

【已验证事实】从 npm 下载的[官方 2.3.12 包](https://registry.npmjs.org/dsh-skill-mcp-panel/-/dsh-skill-mcp-panel-2.3.12.tgz)已在 `lib/client.js:4215` 起的 `applyToggle` 解包 `result.server`，并以 `usableCard` 防止坏卡片入状态。其未改动副本完成普通 MCP 的 4 次 web、2 次 TUI 交替启停，无整页重载或该空值错误。**因此后续优先评估官方升级，不维护旧 adapter 补丁；不能把 2.3.7 的 adapter 补丁再次叠加到 2.3.12。** 升级影响整包和协议依赖；本次通过只读链接本机内核依赖运行，并未验证全新 registry 依赖安装或真实环境升级。

**问题二：部分多行 flow YAML 无法启停、编辑或删除。**【已验证事实】`lib/patch-editor.js:484` 的 `nodeContentEndOf()` 递归到最后一个内部值，漏掉 flow 集合的 `]` / `}`。`pairContentEndOf()` 在错误位置插入 `disabled`；`itemSpan()` 编辑/删除时又会遗留闭合符。写后校验通常拒写，界面表现为操作失败。官方 2.3.12 与已装 2.3.7 的该编辑器逐字节一致，升级本身不解决此项。

具体改动是在 `nodeContentEndOf()` 进入递归前，仅对 flow map/seq 返回 `node.range[1]`。它包含闭合符；不使用 `range[2]`，以保留集合外尾注释。块式集合继续走原逻辑。候选会同时影响启停、编辑、删除的定位，故实际编辑器覆盖 stdio flow、HTTP 嵌套 flow、普通 block × LF/CRLF，各 18 项操作；两个版本均复现 4 个原 flow 失败、候选全部通过，外部哨兵、未知键、env/headers 和 `!!js` 保留。旧版候选另有完整浏览器操作；**最新版 flow 候选只验证首个网页停用成功，随后触发问题三，不能记作最新版完整 UI 通过。** 补丁只放在仓库作为可审阅提案，未部署。

**问题三：停止 MCP 后 TUI 按键失效或开始回显。**【已验证事实】TTY 从 raw 切回 canonical/echo：输入按行缓存，快捷键无法及时到达。系统调用已经把修改对应到真实 MCP 子进程，排除了“必须先打开本面板才触发”的假设：同一隔离宿主从未打开 `/skill-mcp`，冷启动已启用的 Node MCP fixture 后，通过真实网页停用它，仍复现。

完整链路如下：

1. 内核 `@deepseek-ai/dsh-mcp-client/lib/index.js:38` 的 `createTransport()` 未指定 stdio stderr 策略；实际 `@modelcontextprotocol/client/dist/stdio.mjs:79–82` 默认 `inherit`。
2. 子进程启动在宿主开启 raw 之前，stderr fd 2 指向同一 PTY，记录了 canonical/echo。停止时，子进程通过 fd 2 发出 `TCSETS2` 恢复该状态，覆盖宿主之后设置的 raw。脱敏证据保留 PID、时间与相关 ioctl；未收录完整 exec 环境或认证链接。
3. 宿主 `lib/types/ink/components/App.js:626` 的 `reassertRawMode()` 定期调用 `stdin.setRawMode(true)`；但 Node v26.3.0 / libuv 1.52.1 的缓存仍认为 raw 已开启，重复 true 不会恢复实际终端状态。独立 PTY 中 false→true 能恢复，单独重复 true 不能。

真实 SDK 对照使用三套自建 PTY、真实 fixture 的 MCP 握手与 `listTools()`：冷启动继承 stderr 的关闭后 canonical/echo 均为 true；先开 raw 再启动、冷启动但 stderr 管道隔离，关闭后均保持 false。三例工具均为 `ping`。这证明预防路径有效，**不表示所有 Node 版本、MCP 程序或平台都已验证**。

需要修改的具体位置与影响：

| 位置 | 建议与依据 | 影响和验证要求 |
| --- | --- | --- |
| 内核 `createTransport()` 的 stdio 分支及其连接/日志生命周期 | 显式 `stderr: 'pipe'`，启动前订阅并持续消费，接入有界诊断日志；避免 MCP 子进程持有用户终端 | 不能只改 pipe 后不读，否则缓冲堆积可能阻塞子进程；需要保留启动错误、处理日志量和 dispose 清理。实验只消费并计数字节，没有实现生产日志策略。HTTP transport 不受此候选影响。 |
| 宿主 `App.reassertRawMode()` | 处理 Node 缓存与实际 termios 不一致；false→true 是已验证的恢复原理 | 仍须限定 ownsStdin、rawModeEnabledCount 和退出状态，验证焦点切换、其他输入所有者、恢复与正常退出；不能直接把实验当作宿主补丁已经通过。 |
| 本项目面板 | 保持通过配置驱动 MCP 生命周期 | 不接管 stdin、不增加定时抢 raw；这样不会掩盖内核/宿主问题，也不扩大插件权限与职责。 |

**可复核入口。** Linux、Python 3、当前 Node；SDK 对照还需 `dsh` 可从 PATH 解析及本机内核依赖。命令创建自己的 PTY/临时文件并清理，不连接真实 MCP 或写真实配置：

```sh
node scripts/tty-raw-recovery-probe.mjs
node scripts/mcp-stdio-tty-probe.mjs
```

第一个命令在当前基线预期 `repeatedTrueRecovered: false`、`forcedTransition` 的 canonical/echo 均为 false；第二个输出上述三组对照。更换 Node/libuv 后以实际输出判断，不把当前现象强加给新版本。stderr 管道示例只用于隔离实验，不能作为丢弃生产诊断日志的建议。

web 复核先沿 §11 的 CLI host 准备前提构建；`WEB_RELEASE` 指已核对版本的官方 2.3.12 解包目录。下载与解包应核对归档路径，不执行安装脚本。以下输出新的隔离 root，真实安装目录只读；不传 `--flow-candidate` 则比较官方原包：

```sh
HOST_DIR=~/.dsh/profiles/dsh-tui/node_modules/@deepseek-harness-tui/dsh-tui
WEB_DIR=~/.dsh/profiles/web/node_modules/dsh-skill-mcp-panel
# WEB_RELEASE 需先设为已解包的官方 2.3.12 目录
node scripts/prepare-web-release-probe.mjs "$HOST_DIR" "$WEB_DIR" "$WEB_RELEASE"
node scripts/prepare-web-release-probe.mjs "$HOST_DIR" "$WEB_DIR" "$WEB_RELEASE" --flow-candidate
node scripts/check-web-compat-candidate.mjs "<第一个 root>/web-official-2.3.12" "<第二个 root>/web-official-2.3.12"
```

上例两个准备器分别产生带只读依赖链接的原包副本和候选副本，模块检查直接使用这两个目录，无需改动官方原解包目录。启动输出 launcher 后，沿 §11 使用真实浏览器与 TTY；从冷启动已启用的本地 fixture 开始停用才能覆盖问题三，不能只测试运行中后启用的服务器。新版候选脚本不改变初始测试行的状态，需要在启动前仅修改新临时 profile。认证链接保持私有，禁止提交。

**交付边界与下一步。** 五个新增脚本均为开发期工具，不随 npm `files` 发布；没有新增运行时依赖或修改产品写入边界。真实浏览器/SDK/系统调用证据已经定位三个问题，但内核日志策略与宿主恢复方案尚未集成；web flow 也尚未发布修复。下一步按需求 §14「下一步」第 1 项，先形成内核与宿主的可审阅候选，使用隔离副本验证冷启动关闭、反复重连、日志与退出，再组合官方 web 更新/flow 候选完成无需恢复的全 UI 复验。真实安装更新、上游提交和正式发布沿各自授权处理。§6 的共享技能分组并发边界及用户完整人工验收仍独立存在。

本轮实际检查：五个脚本语法、两个版本编辑器、最终脚本的两套 PTY 实验、新版 flow 准备器和 `git diff --check` 均通过。`pnpm check:tarball` 退出 0，65 文件、89,602 字节，SHA-256 `3bf6abf4d2d34ef28c34e98299dcf2c66468c38bc3e1283a61387f7004ddaa91`；新增工具/证据没有混入 npm 包。README 限制说明改变使包摘要变化，产品源码仍与 `c581d2b` 相同。本轮未重跑完整 `check:release`；§11.1 的 96/176/61 项属于前次运行时基线，不冒充本轮结果。

### 11.3 内核 stderr 候选与真实双端复验（2026-11-11）

本节承接 §11.2，产品运行时仍为 `c581d2b`；本轮仅新增开发工具、[内核候选补丁](research/evidence/dsh-mcp-client-0.2.2-rc.1-stderr.patch)、[宿主实验补丁](research/evidence/dsh-tui-0.19-raw-reassert-experimental.patch)和[脱敏证据](research/evidence/m5-runtime-candidates.json)。**真实安装未更新，AC-15 与用户完整验收仍未通过。** 补丁针对所列已安装包的构建文件布局，尚未移植到上游 TypeScript 源码、提交上游或发布。

**内核候选的改动与影响。** 在 `@deepseek-ai/dsh-mcp-client@0.2.2-rc.1/lib/index.js` 的 `createTransport()` stdio 分支显式指定 `stderr: 'pipe'`，在 `connectGeneration()` 调用 `connect()` 前接入消费器；通过现有 `ctx.logger.warn` 输出有限诊断。`scripts/candidates/mcp-stderr.mjs` 是该消费器的可审阅源文件，准备器把它复制到新临时包中，不进入本项目运行时代码。

- 每行最多暂存 4 KiB；超长行整行替换为提示，避免保留截断的敏感片段。每次连接的日志正文最多 16 KiB、32 行，超过后继续读取，仅在结束时追加一次抑制提示。宿主 logger 添加的前缀不计入正文预算。
- 支持跨 chunk 的 UTF-8、无换行尾部和早期启动错误；过滤终端控制符，并精确遮盖当前 `config.env` 的已知字符串值。**这不是任意密钥识别器**；生产日志级别、预算及脱敏策略仍需维护者评审。
- 在 stderr end/close/error 或显式 transport close 时刷新尾部、撤销监听并销毁流；日志输出失败不让 MCP 连接崩溃。HTTP 分支不改动。
- 代价是高流量 stderr 超额内容不再完整落日志；收益是子进程不再持有用户终端，也不会因无人读取 stderr 而堵住。限量日志策略是候选方案，不宣称已成为上游契约。

【已验证事实】实际候选 `startConnection()`、真实 SDK 和本地 fixture 在自建 PTY 完成 3 轮连接、异常退出后的自动重连、工具重新注册及 dispose 清理。每次启动先输出 2 MiB stderr，再进行握手，均未堵住；已知环境变量值被遮盖，启动失败的无换行诊断被保留。消费器另验证跨 chunk 字符、控制符、超限、尾部、幂等清理及 logger 抛错。工具 registry/logger 在此项使用最小替身；完整宿主证据在下文，不能把模块替身叫作完整宿主。

**宿主恢复候选的结论。** `App.reassertRawMode()` 在现有 ownsStdin、shutdown、raw 引用计数和 TTY 检查之后，改为 false→true。实际 App 方法通过四项禁止操作的守卫检查；在真实候选宿主的自有 PTY 人工注入 canonical/echo 后，6.5 秒检查时已由原有周期任务恢复，退出码 0，最后一次 raw 请求为 false。

但该方案要经过两次独立的模式切换，期间会短暂进入非 raw 状态。候选宿主运行中观察到终端查询回复 `^[[?1049;0$y` 的回显，原宿主对照未见同类回显；尚未把该观察提升为覆盖所有终端的因果结论。**不推荐现在集成周期性的 false→true；保留为实验补丁。** 它能恢复状态，不等于恢复动作没有输入副作用。当前推荐优先修复内核的 stderr 继承来源，宿主防御方案单独评审；不是让本面板接管 stdin。

**组合验证结果。** 使用原始宿主 0.19.0、内核 stderr 候选、官方 web 2.3.12 + §11.2 flow 补丁，启动时启用一个多行 flow MCP。实际浏览器与同一宿主 `/skill-mcp` 操作后：

| 核对项 | 实际结果 |
| --- | --- |
| 冷启动服务器首次由 web 停用 | web 停用、0 工具；TUI 为 disabled/disposed，termios 仍为 raw；未手工恢复 |
| 普通行与 flow 行交替启停 | 保留 8 组完整双端快照：网页开关/工具数、TUI 启停/目标 loader phase 和实际终端模式一致 |
| web flow 表单编辑 | 保存后仍 active/1 工具；args 新增测试标记，目标之外字节和 env 表达式保持 |
| web 原始 flow 行删除 | 网页确认后删除成功；结果精确等于候选编辑器删除目标的结果，其他字节保留 |
| 输入与退出 | 活动期记录 107 次 raw 请求，没有 false 请求；无需整页重载或手动恢复，退出码 0，最后 raw 请求为 false |

第一次采集错误地把项目 `profileFingerprint` 当成文件的直接 SHA-256，导致验证辅助断言失败；后续按大写 `R` 获取新快照并核对目标实际状态。一次过早 Refresh 仍读到 HMR 中的旧工具数，后续轮询普通 Refresh 等待收敛；未整页重载。删除测试行首次准备缺少 insert 容器，已纠正夹具后再执行删除断言。未启动过的停用行可能没有 loader phase，不能一概断言 disposed；实际操作目标需收敛到 active/disposed。证据保留这些测试过程修正，不把它们隐去后声称“一次全过”。

**复核步骤。** Linux/Python 3、当前 Node、CLI 安装的 host 0.19.0 / 内核 0.2.2-rc.1、已装 web 2.3.7，以及经核对的官方 web 2.3.12 解包目录；先构建本项目，运行真实 TUI 时不重建。准备器只写新临时目录，复用原安装的依赖解析（包括可选和隐式 backend 导入），**不是全新安装证明**。

```sh
node scripts/prepare-runtime-candidates.mjs "$HOST_DIR" "$WEB_DIR" "$WEB_RELEASE"
node scripts/check-runtime-candidates.mjs "<输出 root>/runtime-candidates.json"
# 仅比较实验宿主时，给准备命令追加 --with-raw-recovery
```

变量路径沿 §11.2。默认 launcher 使用原宿主 + 内核 stderr/新版 web flow 候选，冷启动启用 `mcp-flow`；模块检查仍会检查已生成的宿主实验方法，但不会把它接入默认 launcher。预期输出 3 个 `autoReconnect: true`、关闭后 canonical/echo 均为 false、正常退出模式均为 true，四项所有权守卫通过，诊断限量与已知值遮盖通过。再沿 §11 启动 launcher、浏览器接受 Preview Notice、打开 MCP 和 TUI `/skill-mcp`，先 web 停用冷启动 flow 行，再交替启停并等待工具数收敛，按 `R` 核对 TUI。全过程不应需要 `stty` 或整页重载。模块检查可能短暂添加/删除临时 MCP 包内的测试导出，不能对真实安装目录运行该检查。

**当前边界与下一项。** 本轮没有新增产品功能、改变 D-10/D-12 边界或修改真实安装。已验证的是隔离候选组合与当前 Linux/Node/本地 stdio fixture，未验证 Windows、真实 HTTP/OAuth、全新 registry 依赖安装或用户完整验收。下一项按需求 §14「下一步」第 1 项审阅内核诊断策略与 web 修复的集成方式；真实安装更新仍沿 AGENT.md §2 的授权边界，宿主实验不默认随之采用。共享技能分组并发限制和发布前完整人工清单继续保留。

本轮最终检查：3 个脚本语法、带临时路径守卫的候选生命周期检查、默认/实验两种准备器链接、真实安装路径误入时拒写的反例均通过；两个补丁在独立原文件副本上 `git apply --check`/应用后，与实测候选逐字节一致。已装 MCP/宿主入口哈希保持不变。`pnpm check:tarball` 退出 0，仍为 65 文件、89,602 字节、SHA-256 `3bf6abf4d2d34ef28c34e98299dcf2c66468c38bc3e1283a61387f7004ddaa91`；新增候选/工具/证据均未进入发布包。产品源码、README、manifest 和依赖均未变，本轮未重跑完整 `check:release`。

补丁数据的合法上下文前缀（空格后接原文件 tab）会被普通源码空白规则误判；`.gitattributes` 仅对证据目录的 `.patch` 关闭这一项，保留其他空白检查，源码检查不变。最终 `git diff --check` 与提交检查通过；补充 `npm pack --dry-run`（含 prepack 构建/manifest）仍为 65 文件，未包含该属性文件、工具或证据。

### 11.4 真实环境变更与恢复清单（提案，2026-11-11）

**状态：历史提案，已在隔离目录演练；用户于 2026-11-12 决定保持现状，不实施。** 后续排障入口见 §11.5。 本节形成需求 §14 的下一项准备结果；§11.2/§11.3 的候选验证不等于用户已经选择部署方式。私有评审包由准备命令输出，包含原文件、候选文件、逐文件哈希/权限、计划及演练报告；脱敏结果见 [m5-compat-rollout.json](research/evidence/m5-compat-rollout.json)。本轮推荐的临时方案编号为 `9a27a2a35acd4248`，后续批准针对这个内容快照，执行前仍须重读状态。

**原始现象与根因沿 §11.2。** web 空值卡片来自返回 envelope 解包错误，多行 flow 操作失败来自编辑区间漏掉闭合符，冷启动 MCP 关闭后输入异常来自继承的终端 stderr；三项不能靠改本面板配置或反复刷新一并解决。本节仅选择部署边界，不增加产品运行时补丁。

**两种集成路径及取舍（均未采纳为产品决定）。**

| 路径 | 修改与已验证依据 | 代价/缺口 |
| --- | --- | --- |
| 官方 web 2.3.12 + flow 候选，配合局部 MCP 候选 | 官方包的卡片修复与原宿主组合测试见 §11.3；本机两个 web 包各 30 文件，24 相同、6 改变（含 gateway/wire、client、manifest 和两份 README） | 协议包从 dependency 移到 peer。本机 `0.2.2-rc.1` 按默认 semver 不满足其 `>=0.2.0-rc.1 <0.3.0-0` 范围；这不等于每种安装都会失败，但不能把链接依赖运行成功当成干净安装通过。flow 与内核仍需本地补丁。 |
| **建议作为本机临时验证选项：web 2.3.7 两项回移 + 局部 MCP 候选** | 仅回移已测的 adapter 解包和 flow 区间修复；[两文件补丁](research/evidence/web-2.3.7-compat-backport.patch)只适用于本轮哈希匹配的 2.3.7。配合 MCP vendor 的新组合 pilot 已验证冷启动 web 停用、TUI 重新启用，双方 loader/工具/终端一致，退出码 0 | 版本号仍显示 2.3.7，需要私有回执区分本地补丁。包管理器可能覆盖两个文件或清理未声明的局部链接；每次维护后需重验。它不是可发布的上游修复，不替代 AC-15 或完整人工验收。 |

不再把“优先评估官方升级”理解为立即执行整包更新；当前有 peer 安装缺口，先把两条路径交给用户选择。**2.3.7 的 adapter 补丁不能应用到 2.3.12。** 宿主 false→true 恢复实验不纳入任一路径。

**建议临时方案的具体写入范围（尚未执行）。** 只读检查确认两个 profile 的 MCP 局部入口均不存在，当前回退到 CLI 内核原包；两层模块父目录均为真实目录，无目录链接扩大写入范围。

| 位置 | 原状态 → 候选状态 | 影响 |
| --- | --- | --- |
| `~/.dsh/profiles/dsh-tui/node_modules/@deepseek-ai/dsh-mcp-client` | 不存在 → 指向私有 vendor 的新链接 | 该 profile 下新启动的 stdio MCP 使用 stderr 隔离和限量诊断 |
| `~/.dsh/profiles/web/node_modules/@deepseek-ai/dsh-mcp-client` | 不存在 → 同一 vendor 的新链接 | web profile 同样生效；不能只修一个 profile |
| `~/.dsh/profiles/web/node_modules/dsh-skill-mcp-panel/lib/client.js` | 原 2.3.7 → adapter 校验并返回 `result.server` | 修复启停后的卡片状态；网页需重新打开以加载更新后的客户端 |
| 同包 `lib/patch-editor.js` | 原实现 → flow 集合使用 `range[1]` | 影响 flow 启停/编辑/删除定位，保留集合外注释 |
| `~/.local/share/dsh-panel-compat/9a27a2a35acd4248/` | 不存在 → vendor、私有备份和回执 | vendor 是内核 MCP 包的副本，含 stderr helper；复用当前内核依赖，不能当独立 npm 安装包 |

全局 CLI MCP 原包和宿主代码不修改；profile package.json、lockfile、profile/home YAML、技能、分组及本面板源码不修改。局部链接的作用范围已有 Node 对照演练；DSH profile 局部链接的实际运行由本轮独立 pilot 补充，**并未启动/更新真实用户 profile**。

**诊断策略需确认。** 临时沿用已测候选：`warn`、每行 4 KiB、每连接正文 16 KiB/32 行、超额继续消费并抑制日志、仅精确遮盖 `config.env` 已知值。普通 stderr 被记为 warn 不表示服务器失败；未知格式的敏感输出不能承诺自动识别。限量会丢弃超额诊断，因此这组值先作为本机验证提案，不替上游决定生产默认值。

**实施前提与步骤，供后续授权后使用。**

1. 用户退出受影响的 dsh-tui/web 实例、停止包管理器和对相关包文件的编辑；不主动杀掉正在使用的会话。模块解析会缓存旧路径，局部覆盖不承诺 HMR 切换。更新后重新打开网页加载新客户端；验收期间不靠整页刷新恢复错误。
2. 重读 Node/内核/host/web 版本，核对原 MCP 与两份 web 文件的哈希、父目录类型及两条目标仍不存在。核对计划中保留文件的哈希；任一漂移先停止并重制方案，不把旧计划强行套到新安装。
3. 在私有存储中完整准备 vendor 和备份：目录 0700、回执/备份至少限制为当前用户可读；保存原 web 字节、权限、哈希，记录链接原本不存在。校验备份后才允许写入。`/tmp` 评审包不能充当唯一持久备份。
4. vendor 完整复制并校验后，再建立两条局部链接；对新链接直接创建并让 `EEXIST` 失败，避免覆盖外来入口。web 两文件分别在原目录写临时文件、保留权限并原子替换，逐项记录状态。**跨目录的四项变更不是一个原子事务**；中途失败按已完成项补偿回退。
5. 重新核对目标哈希和两个 profile 的解析路径；原 CLI 包与 host 仍须保持原哈希。先用独立 fixture/profile 验证实际加载的 vendor、冷启动关闭与重新连接，再由用户运行真实配置的完整验收。不自动改真实 YAML 来添加测试服务器。
6. 验收完成前保留备份与回执；不得把本机临时补丁、哈希核对或本轮 pilot 标成上游版本发布/用户完整验收。真实 profile 的新旧版本替换、并发写和断电恢复没有在本轮证明。

**恢复步骤与停止条件。**

1. 先退出两个受影响实例。读取回执，确认需要回退的完整集合；先检查每个现存链接仍指向本次 vendor、每个 web 文件仍为候选哈希，且备份仍匹配原哈希。
2. 若任一目标被外部修改或备份损坏，**整批停止自动恢复**，保留文件并人工比较；不能用旧备份覆盖新的用户/包管理器改动。
3. 对已替换的 web 文件恢复原字节与权限，只删除本次创建且仍指向本次 vendor 的两个链接。重启后解析应回退到 CLI 原包；第三个 profile 不应改变。回退恢复的是原版本，也会恢复原先已知问题。
4. 核对恢复后的哈希、权限和原解析路径。确认无进程或链接仍引用 vendor 后，才考虑清理该目录；备份和回执不自动删除。进程中断时以回执和每项目标的原/候选哈希辨认完成状态，不猜测整批是否成功。

**演练与复核。** 以下命令只准备评审包和新沙箱，不提供真实安装的 apply 入口，要求本机已装 web 2.3.7、host 0.19.0、内核 0.2.2-rc.1，且源码哈希匹配本轮基线：

```sh
node scripts/prepare-compat-rollout.mjs ~/.dsh/profiles/web/node_modules/dsh-skill-mcp-panel
node scripts/rehearse-compat-rollout.mjs "<输出 root>/review-plan.json"
```

预期报告：两 profile 的新解析、第三 profile 不变、成功应用/恢复、第三步注入失败后的恢复、源文件漂移/已有入口/回退冲突/损坏备份拒绝、字节和权限恢复全部为 true。检查器拒绝真实目录、越界 relative 元数据和 MCP payload 哈希漂移。解析检查使用新 Node 子进程模拟重启，避免进程内解析缓存误判；这是文件系统/Node 解析演练，不是包管理器或真实安装回退测试。

本轮另将同一 payload 链入新隔离 DSH profile，用实际 2.3.7 网页与原宿主验证冷启动 flow 停用（0 工具、disposed、raw）和 TUI 启用（1 工具、active、raw），无整页重载或手动恢复，正常退出 0。此前 §11.2/§11.3 的编辑/删除、自动重连与日志证据继续有效，当前 pilot 不冒充用户真实 MCP 全测。两个脚本语法、路径拒绝反例、原安装/保留数据未变和 npm dry-run 均核对通过；dry-run 为 65 文件，不包含工具/文档，本轮未重跑构建或 `check:release`。

**2026-11-12 决定：保持真实安装现状，不实施本提案。** 本节保留作为未来排障时的候选与恢复资料，不再是待批准、待执行的部署任务。根因及证据继续保留，未来按 §11.5 从现象和版本重新确认；不擅自发送上游消息。开发版本仍为 `0.1.0-dev.0`，AC-15、完整人工验收与发布继续待完成。

### 11.5 已知问题速查与处理入口（2026-11-12）

2026-11-20 的真实浏览器、flow 写入及共享技能分组三版本对照见[§46](#46-ac-15-的三个-web-版本对照2026-11-20)。rc.5 终端对照和 web 2.3.7 分组旧快照复验见[发布准备 §42](#42-新版-p0-集中复核2026-11-20)。


**当前决定：用户已选择保持真实安装现状，不实施 §11.4 的临时兼容方案。** 以下问题继续登记为“已定位、真实环境未修复”；该决定不表示问题已关闭、AC-15 通过或发布条件放宽。补丁、源文件摘要和验证脚本保留在仓库，未来处理不依赖会被清理的 `/tmp` 评审目录。只有实际遇到问题、评估上游修复或用户明确改变决定时，才重新核对方案；临时补丁不再是默认待执行项。

以下版本是 **2026-11-11 的实测快照**：web 2.3.7、宿主 0.19.0、内核 0.2.2-rc.1、Node v26.3.0 / libuv 1.52.1，Linux/WSL2。未来版本须重新确认，不能照版本号相近直接套旧补丁。

| 编号 / 搜索词 | 已知现象与确认线索 | 临时处理与长期入口 |
| --- | --- | --- |
| **KI-01：web 卡片消失 / `reading 'ok'` / `serverCard`** | MCP 开关后网页卡片或主面板消失，错误可能为 `Cannot read properties of null (reading 'ok')`。2.3.7 把 `{ server, reconciled }` 整体当卡片保存；后台启停可能已经成功。 | 停止连点开关；可整页刷新恢复页面，再等待 HMR 收敛，用 TUI 大写 `R` 和 loader/工具状态核对真实结果。刷新不等于修复。根因/位置见 §11.2；已检查的官方 2.3.12 在 `applyToggle` 解包并校验卡片，但不能据此保证整包安装兼容。2.3.7 回移补丁见下表，不能叠加到 2.3.12。 |
| **KI-02：flow / `]`、`}` / YAML 拒写** | 部分手写多行 flow map/seq 在 web 启停、编辑或删除时失败；`nodeContentEndOf()` 漏算闭合符，导致候选 YAML 错误。已检查的 2.3.12 编辑器仍有此问题。 | 暂避 web 对该行的写操作，先保留原文和备份。确需手工处理时只定点修改并验证 YAML，保留注释与 `!!js`；不要整份重输出、批量转换格式或反复重试。原始行在本面板仍仅提供允许的启停，编辑/删除边界不扩大。源码 `lib/patch-editor.js:484`，修复原理为 flow 使用 `range[1]`，详见 §11.2。 |
| **KI-03：停用 MCP 后按键失效 / 回显 / canonical / raw mode** | 重点确认：Node stdio MCP 是否在宿主进入 raw 前已启用，退出时 stderr 是否继承同一终端。已捕获其 fd 2 的 `TCSETS2` 恢复 canonical/echo；宿主重复 `setRawMode(true)` 又因缓存而失效。其他原因也可能产生相似症状。 | 先停止连续输入，避免缓冲按键在恢复后误触发命令。可从另一终端只读检查受影响进程的 TTY，按下文记录线索。恢复会话优先正常退出并重新启动；确认已经回到 shell 后，终端仍异常才执行 `stty sane`。这不会修复继承来源。内核 stderr 隔离/有界诊断候选见 §11.3；宿主 false→true 周期实验有回显观察，不推荐直接部署。 |

**KI-03 的只读确认与临时恢复。** 在另一终端先将 `DSH_PID` 设为受影响 DSH 进程的真实 PID，再查看其 stdin 指向；不要猜 PID，也不要把新终端自身的模式当成故障终端的模式：

```sh
readlink "/proc/${DSH_PID}/fd/0"
# 核对输出确为受影响的 /dev/pts/N，再将该路径赋给 PANEL_AFFECTED_TTY：
stty -F "$PANEL_AFFECTED_TTY" -a
```

这两条命令只读。TUI 活动期间出现 `icanon echo` 与症状相符，可作为线索；正常 shell 本来就可能具有这些标志。`stdin.isRaw === true` 也不能证明内核终端模式正确。不要在仍运行的 TUI 上盲目执行 `stty sane` 或切换其他终端的 raw 模式；退出宿主并确认当前窗口回到 shell 提示符后，才可在**该窗口**运行：

```sh
stty sane
```

退出可能中断正在进行的工具调用，应先保存可保存的工作；无法正常退出时先保留现场，再针对明确的进程处理，不批量结束 Node/DSH 进程。以上恢复步骤是故障发生后的操作指引，本轮没有对真实终端执行它们，也未验证每种终端模拟器的恢复效果。

**快速定位所需的最少信息。** 记录日期、Node/宿主/内核/web 版本、`serverName + entryId`、操作方向（启用/停用/编辑/删除）、是否冷启动已启用、脱敏报错和实际 loader/工具状态。KI-03 再记录目标 TTY 的 `icanon/echo` 标志；KI-02 保留能复现的最小配置结构。不要把 env/header 值、完整进程环境或网页认证链接贴入日志或提交仓库。

| 要查什么 | 仓库内的稳定入口 |
| --- | --- |
| 三项根因、源码位置、系统调用证据与版本差异 | §11.2；[m5-interop-root-causes.json](research/evidence/m5-interop-root-causes.json) |
| 内核候选、原宿主组合验证与宿主实验副作用 | §11.3；[m5-runtime-candidates.json](research/evidence/m5-runtime-candidates.json) |
| 未来确需局部部署时的备份、执行前核验、回退和停止条件 | §11.4；[m5-compat-rollout.json](research/evidence/m5-compat-rollout.json)，属于历史提案，必须按届时版本重新生成 |
| 2.3.7 的卡片与 flow 回移补丁 | [web-2.3.7-compat-backport.patch](research/evidence/web-2.3.7-compat-backport.patch)；仅适用哈希匹配的原 2.3.7 |
| 已检查的 2.3.12 flow 补丁 | [web-2.3.12-flow-span.patch](research/evidence/web-2.3.12-flow-span.patch)；不包含旧 adapter 修复 |
| 内核 stderr 预防候选 | [dsh-mcp-client-0.2.2-rc.1-stderr.patch](research/evidence/dsh-mcp-client-0.2.2-rc.1-stderr.patch)；需重新核对版本和诊断策略 |
| 在自建 PTY 复核 raw 缓存与 stderr 继承链路 | `node scripts/tty-raw-recovery-probe.mjs`、`node scripts/mcp-stdio-tty-probe.mjs`；只操作临时文件和自建 PTY，需要 Python 3，后者还需本机 DSH SDK |

**再次处理时的顺序。** 先按 KI 编号匹配现象并确认版本 → 在隔离夹具重现 → 比对上游实现与现有候选 → 选最小修复并重验 → 明确真实环境变更范围后再按届时用户指令实施。旧补丁锚点、版本或哈希不匹配时停止，保留证据；不强行套用，也不自动安装候选。共享技能分组并发限制仍独立见 §6。

## 12. 首版范围核对与技能删除安全补强（2026-11-12）

用户已确认 D-13：首版 P1 延后，集中补齐 P0、修复缺陷并完成验收；这不取消原 P0。唯一范围与差异清单见[需求 §14.1](需求文档.md#141-首版范围与-p0-差异清单2026-11-12)，后续按该清单逐项推进。KI-01～03 继续遵守保持真实安装现状的决定，本轮没有实施第三方兼容补丁、改真实 profile/YAML 或调用模型。

核对发现此前“M2 P0 已落地”的描述过满：主要流程和自动化覆盖已经存在，但部分 FR 细项未实现。当前不能仅安排用户全测就认为剩余都是人工验收；先补实现缺口，再执行 §4 完整清单。本轮先处理删除/撤销的三项数据安全问题，其余页签记忆、全文/路径、跨设备和清理生命周期等仍按需求 §14.1 保留待办。

**已复现的现象、来源与修改。**

| 问题 | 修改前的临时夹具结果 / 溯源 | 本轮具体修复与影响 |
| --- | --- | --- |
| 技能清理误清 MCP 撤销清单 | `cleanupTrash()` 把 `trash` 所有子项都计作技能批次，按目录 mtime/数量直接删除；过期 `trash/mcp` 被整目录移除。技能删除入口在执行前调用它，因此可能让先前 MCP 的撤销入口消失；patch 备份仍可能存在，不能把它描述成 MCP 配置必然永久丢失。 | `src/domain/skills/write.ts` 的 `isOwnedSkillTrashBatch()`/`cleanupTrash()` 仅处理符合命名与 v1 清单身份、条目结构的真实技能批次。MCP、未知/损坏、身份不匹配和链接数据不计入数量，也不清理；根为符号链接时直接跳过。清理失败不再计为已移除。保留策略和启动触发没有顺便改动。 |
| 旧技能选择删除外部替换实体 | 扫描 alpha 后将原文件改为 name=beta，旧 `deleteSkills()` 仍移走了新文件；`moveToTrash()` 没有重读 frontmatter，与 FR-17/既有工作约定不符。 | 移动前重读文件：原有效条目需仍有效且名称一致；原无效条目若已修复则拒绝旧操作，仍无效时继续允许删除。发生变化提示刷新，避免误删替换对象。它是名称/有效性检查，不承诺对同时发生的全部外部改写提供事务隔离。 |
| 技能已移动但清单写入失败，正常撤销入口缺失 | 原代码先 rename，再一次性写 manifest；注入 manifest 写入失败后出现 deleted=1、源不存在、可读撤销批次=0。 | `writeTrashManifest()` 在移动前用私有临时文件 + rename 原子写清单，成功后才移动；批次目录独占创建，拒绝已有批次。后续清单更新失败时保留写前日志，不覆盖已经可恢复的记录。仍逐项报告成功/失败，不改成隐式覆盖或整批强制回滚。 |

**恢复日志的边界。** 清单为 0600、新批次为 0700；正常删除后清单只包含成功项。若移动失败且后续清单更新也失败，写前日志可能包含尚未移动的条目；撤销仍检查原位置，发现占用则保留并报冲突，不覆盖现存文件。该设计保护已移动数据的恢复入口，未据此宣称断电恢复、跨设备复制或所有进程竞争已经完成。未知/损坏的回收站内容保留供人工恢复，可能使磁盘占用超过正常技能批次的保留预算。

**针对性验证。** 新增 7 个回归用例，修复后技能写入/MCP CRUD 两文件共 27 项通过：

- 真实域层创建/删除 MCP → 技能按过期和数量清理 → MCP 清单逐字节保留 → MCP 撤销恢复原 patch。
- 技能清理只淘汰应淘汰的技能批次，不误计 MCP、未知目录、损坏/伪造清单和符号链接；根链接的外部数据保留。
- 有效名称替换、有效变无效、无效变有效均拒绝旧选择；仍无效技能可正常删除。
- 验证 rename 源文件前恢复清单已可读取且权限正确；注入 ENOSPC 时源保留，后续日志更新失败时先前已移走技能仍可撤销；同名批次占用时原数据保留。

复核入口，测试只使用临时夹具，不操作真实技能或 profile：

```sh
pnpm build
node --test test/domain/write.test.js test/domain/mcp-crud.test.js
pnpm check:release
```

构建前退出真实 TUI 验证进程，避免源码 link 的 HMR 干扰；本轮构建开始前未发现活动的真实 TUI 测试进程。源码 link 的开发安装下，下一次加载会使用本项目的新构建，不代表执行了第三方包升级或临时兼容部署。用户真实操作验收仍待后续一轮执行。

**完整验证结果。** 最终稳定源码上的 `pnpm check:release` 退出码 0：103 项域层/发布测试、176 项布局断言、61 项鼠标断言，以及渲染、交互、MCP、120/58 列 CRUD 与分组冒烟全部通过；manifest/实际打包检查通过。开发包仍为 `0.1.0-dev.0`，65 个文件、90,448 bytes，SHA256 `82e5cae6dfc4380a661ce59dd33d2bbc5262593620d942eb5a42dd74ce8c43b0`，未发布。复现前后、未补齐 P0 与验证边界的机器可读记录见 [m5-p0-scope-audit.json](research/evidence/m5-p0-scope-audit.json)。该结果不是用户完整验收通过。

**当时的下一项（后续完成见 §13）。** 按需求 §14.1 先补删除确认的所有目标、作用域和完整路径，再落实其余 P0 细项。P1 不再作为首版待选项反复询问；发布、AC-15、模型请求级同步和完整人工验收均不因此标为通过。

## 13. 技能删除确认的完整身份与路径（2026-11-12）

**问题与来源。** FR-5 要求删除前显示技能名、作用域、完整路径和影响。原 `src/ui/ManagerScene.tsx` 的 `askDelete()` 只生成前 8 个名称/来源，其余合并成数量；同名跨作用域、目录与平铺技能都不能逐项核对实际移动位置。确认框本身已有换行、翻页和滚轮，因此保留既有模态框与删除事务，只补生成内容；没有增加新依赖或改变删除范围。

**修改与影响。** `askDelete()` 为每个选定目标生成序号、名称、来源、作用域，以及实际要移动的目录（`locatorDir`）或文件（`skillFile`）；目录额外展示技能文件完整路径，包括 `.disabled` 后缀。全部目标进入既有按 terminal cell 换行的正文，使用 ↑/↓、PgUp/PgDn、Home/End 或滚轮查看，确认/取消按钮保持可见。窄屏 `textPager()` 改用“当前行/总行数”，避免 40 列长内容把总行数截成省略号；它也作用于帮助和只读详情的共用分页栏，导航和宽屏范围显示保持原有行为。长清单需要更多翻页，不强制用户逐页查看后才允许确认。

**已执行的局部验证。**

- 扩展 `scripts/ui-layout-smoke.mjs`：超过 8 项、跨作用域同名、目录/停用平铺文件、中文/emoji 长路径、逐页恢复完整路径、Home/End、取消无删除调用、重新打开回到顶部。
- 扩展 `scripts/ui-mouse-smoke.mjs`：确认框滚轮边界、末页文件路径与取消/确认；扩展 `scripts/ui-interaction-smoke.mjs`：真实临时文件的作用域/目录显示、取消后内容不变且无回收站批次，之后确认/撤销仍通过。
- 用 `prepare-tui-probe.mjs` 创建独立 `/tmp` home/profile/技能夹具，真实 DSH 0.2.2-rc.1 + TUI 0.19.0，终端 58×22、场景可用区 54×20。11 个已标记目标包含全局/工作区同名、目录、停用平铺文件和中文空格长路径；通过实际 stdin 翻页、Home/End 核对所有完整路径。取消后 12 个夹具文件 SHA256 全部不变且无回收站；重新确认只移动选定 11 项，未选择的 probe 技能保留，按 u 后 12 个文件哈希全部恢复。没有模型请求、没有修改日常 profile/技能或应用第三方兼容补丁。探针已退出，之后才运行发布构建。

**完整检查结果。** 最终 `pnpm check:release` 退出码 0：103 项域层/发布测试、224 项布局断言（8 种尺寸）、67 项鼠标断言（3 种尺寸），以及渲染、交互、MCP、120/58 列 CRUD 与分组冒烟全部通过。manifest 和实际打包/解包/导入通过；开发包 `0.1.0-dev.0` 共 65 个文件、90,564 bytes，SHA256 `d829a499a337b52ee0a6b38b39fc03b41dcba9d09b018704ce644efe5744b8b7`。原始范围复核记录中的 `deleteConfirmationFollowup` 保存本轮步骤、脱敏真实屏幕和验证结果，见 [m5-p0-scope-audit.json](research/evidence/m5-p0-scope-audit.json)。未打 tag、未发布，完整人工验收未因此标为通过。

**复核入口。** 自动化只操作临时夹具；构建前先退出真实 TUI 验证进程，避免源码 link 的 HMR 干扰：

```sh
pnpm test:ui:layout
pnpm test:ui:mouse
pnpm test:ui:interaction
# 或一次运行全部检查：
pnpm check:release
```

人工复核请使用独立探针：准备至少 10 个测试技能，含全局/工作区同名与 `.md.disabled`；`/skill-mcp` → v 标记多项 → d，逐页核对作用域、来源及目录/文件完整路径。Esc/n 取消应保留全部源文件且不创建新删除批次；再次 d/y 后仅选定目标移入回收站，u 恢复。用户发布前完整验收仍未执行；本轮不关闭跨设备/恢复冲突、清理生命周期或 AC-15。当时的下一项为跨设备删除/撤销，后续实现与仍缺的冲突选择见 §14。

## 14. 跨设备技能移动与撤销保护（2026-11-12）

**现象、溯源与修改。**

| 问题 | 来源与复现 | 修改与影响 |
| --- | --- | --- |
| 技能与回收站不在同一设备时无法删除/撤销 | 原 `moveToTrash()` / `undoTrash()` 仅 rename，`/dev/shm` 与 `/tmp` 的实际夹具返回 EXDEV。源文件保留，安全但不满足 FR-5 的回退要求。 | 新增 `src/domain/skills/move.ts`，两方向共用 `moveEntity()`；rename 成功仍走快路径，EXDEV/EACCES/EPERM 才回退复制；其他错误直接报告。权限错误不会通过放宽源权限或提权绕过。 |
| 源删除或回滚失败后，完整副本可能被当作失败批次清掉 | 跨设备 rm 可能已删去部分子项才失败，单纯 catch 后删回收站会失去完整数据。 | 暂存目录下再嵌套 entity，避免恢复暂存被内核的一层扫描提前识别为技能；SHA256/结构/普通权限/链接目标校验及源重读一致后发布，再移除源。失败仅补回缺失项，已有不同内容拒绝覆盖。无法回滚或副本清理失败时保留日志和数据，显示实际位置。 |
| 部分撤销成功误删同作用域的冲突数据 | 在旧提交 `12cd947` 的实际域层夹具中，alpha 原位置占用、gamma 目录恢复成功后，清单仍有 alpha 一项，alpha 的回收站文件却消失。根因是把 `dirname(directoryEntry.trashPath)`（整个作用域目录）递归清理。 | `undoTrash()` 不再删除已恢复条目的父目录；仅全批恢复成功时清理整个批次。部分成功只原子更新剩余清单，冲突兄弟数据保留。占用检测改 lstat，悬空链接同样视为占用。 |
| 恢复日志写入失败或进程中断后被自动清理 | 旧恢复阶段直接写清单，写失败只静默忽略；跨设备恢复异常时更需要明确的数据保留状态。 | 删除/撤销先原子写入带 `recoveryPending: true` 的 v1 可选字段，正常提交清单才清除标记，并记录 delete/restore 方向。此前撤销中断的实体可能不完整，若恢复位置已不存在也拒绝盲目重试，提示检查原位置与回收站。无法完成的批次保留标记，读取保真，自动清理跳过；日志写入失败则不开始恢复，后续日志失败在结果中报告。 |

**恢复与行为边界。** 同一批次仍逐实体报告成功/失败，回滚针对失败的实体，不自动撤回其他已成功项。普通文件逐流计算 SHA256，保留常规权限（含执行位）、空目录和符号链接的字面目标，不遍历链接目标；特殊文件拒绝跨设备复制。跨设备需要额外空间和多次顺序读取，会比 rename 慢；本轮不是性能验收，也不宣称保留 ACL/xattr、属主、时间戳或硬链接拓扑。复制/回读检查能发现已观测到的源变化，不能提供任意外部写入的事务隔离或 fsync/断电保证。失败恢复记录可能长时间保留、超出普通批次保留预算；含此类记录时旧清理实现不识别标记，不应依赖降级旧版来恢复。原位置冲突仍默认不覆盖，备份覆盖和其他作用域选择尚未提供。

**已执行验证。**

- 新增 `test/domain/skill-move.test.js` 的 18 项回归，与技能写入/MCP CRUD 共 45 项通过，零跳过。本机使用真实 `/dev/shm` 与 `tmpdir` 的不同设备；其他环境若无两个可写设备，相关用例会明确 skip，不能据此声称完成真实跨设备验证。
- 正常两方向移动校验目录、128 KiB 二进制、执行权限、空目录、相对/绝对链接和停用平铺文件；根链接只移动链接本身，不删除或复制外部目标。
- 注入 ENOSPC、复制损坏、源变化、部分 rm、回滚失败、目标出现新内容、恢复位置变化、日志初始/最终写失败、副本清理部分失败；验证源完整回滚或恢复数据/标记保留、未知变化不覆盖、清理不误删，以及恢复暂存不会被发现为技能。最终补充撤销方向标记的故障用例，防止完整副本被另存后，下一次 u 反而恢复可能不完整的回收站实体；该保护由最终域层回归验证，前述正常真实 TUI 流程未受其分支影响。
- 隔离真实 DSH 0.2.2-rc.1 + TUI 0.19.0，58×22 终端（54×20 场景），project 位于 `/dev/shm`、panel 位于 `/tmp`。实际 v/d/y 删除 alpha/gamma 目录与 beta.md.disabled 三项，核对二进制/权限/空目录/链接；未选中的 probe 保留。制造 alpha 占用后 u 恢复 beta/gamma，alpha 的副本与占位文件均保留；把占位夹具另存到发现根外后再 u，13 个树条目的类型、哈希、权限和链接全部恢复，删除清单清空。仅使用临时夹具，没有模型请求或日常配置变更；探针已退出，后续才构建发布检查。

复核入口：

```sh
pnpm build
node --test test/domain/skill-move.test.js test/domain/write.test.js test/domain/mcp-crud.test.js
pnpm check:release
```

**最终完整检查。** 稳定源码（含撤销方向保护）的 `pnpm check:release` 退出码 0：121 项域层/发布测试、224 项布局断言、67 项鼠标断言、全部渲染/交互/MCP/120 与 58 列 CRUD/分组冒烟通过，零失败、零跳过；manifest、实际打包/解包/导入检查通过。开发包 `0.1.0-dev.0` 共 68 个文件、93,031 bytes，SHA256 `99eff4fbb5fc41fb5afbb35a84dfdea3c760069efa8e0d277d5a1f9e0ddd4f07`，未发布。旧版复现、18 项故障/恢复回归、实际两设备 TUI 步骤及限制见 [m5-skill-cross-device.json](research/evidence/m5-skill-cross-device.json)。

当时的下一项为撤销冲突选择，后续实现与验证见 §15。本轮只关闭跨设备移动和相关撤销保护的实现缺口，冲突选择、清理生命周期、其他 P0、用户完整验收与 AC-15 均未因此完成；真实安装继续保持此前决定，不应用第三方兼容补丁。

## 15. 技能撤销冲突选择与备份恢复（2026-11-12）

**现象与溯源。** 旧 `undoTrash()` 只返回冲突字符串，`ManagerRuntime.undoLastDelete()` 将结果变成状态条后丢弃，场景里的键盘/鼠标 u 都只调用该方法。因此原位置被占用时，用户只能看到冲突，无法完成 FR-5 要求的备份替换或另作用域恢复；保留数据的默认拒绝仍需保留。

**具体改动。**

| 位置 | 行为与保护 |
| --- | --- |
| `src/domain/skills/recovery.ts`（新增） | `openSkillRecovery()` 只读准备会话与确定的目的地/备份路径；`commitSkillRecovery()` 持批次清单锁重新校验快照。源树、占位实体（含 inode/时间戳）与清单变化会拒写；另一作用域目标占用或目标根出现同名技能也拒写。拒绝损坏/未知版本/重复身份或实体的清单（不跳过损坏兄弟项后重写），保留未知清单字段；拒绝 `.system`、只读/越界清单、经过目录符号链接的恢复或备份路径，以及尚未完成的恢复记录。 |
| `src/domain/skills/move.ts` | 复用原有按树校验与嵌套暂存，新增 `copyEntityVerified()` 和实体指纹；备份只复制，不删除源。符号链接保留字面目标，不复制或删除其外部目标。 |
| `src/domain/skills/write.ts` | 默认撤销继续逐项恢复，附带结构化冲突条目；普通撤销与冲突提交使用同一批次锁。恢复备份路径/目的地作为 v1 可选字段保留在中断记录中，不覆盖或清理同批未处理的条目。 |
| `src/host/manager-runtime.ts` | 返回撤销结果，为当前全局/工作区计算另一作用域的目标根；保存时再次检查当前根，错误与备份位置进入状态反馈，成功/失败后刷新。 |
| `src/ui/ManagerScene.tsx` | u 先恢复无冲突项，再为首个冲突显示三项选择，默认取消。选择后展示名称、作用域、完整回收站/目标/计划备份路径，支持既有换行、滚动、键盘与鼠标；n 返回选择，Esc 关闭。成功结果列实际备份位置，失败列目的地与保留位置；其他冲突关闭后再按 u 处理。 |

**提交与失败恢复。** 用户确认前不创建备份、不移动实体。备份替换先把占位对象复制到私有 `backups/skills/restore-<time>-<uuid>/entity` 并校验，写 0600 清单（批次目录 0700）；再次核对源、目标、清单，写恢复意图后再重查实体和备份。随后将占位对象移到同备份批次的 displaced，才恢复技能；成功且验证备份一致后清理额外 displaced，完整备份保留。恢复失败会在原位置为空时将占位对象移回，不强行覆盖新出现的数据。回滚或记录更新失败时保留备份、暂存、回收站和恢复意图，报告实际位置；此前中断记录继续拒绝盲目重试。原子清单或最终清理失败会报告“文件已恢复、清单待检查”，不把已恢复数据再次移走。

取消不会移动冲突实体或创建备份；按 u 时已经完成的无冲突项不回滚。另作用域只使用当前全局根/工作区根，保留原实体文件名与 `.disabled` 状态，不改现存占位对象，不改分组元数据。来源目录链或目标/备份目录链含符号链接时拒绝自动处理；实体本身可为链接，只备份/移动链接。新备份不自动清理，替换过程需要额外空间；大目录备份/多次指纹读取可能较慢。本轮不承诺 ACL/xattr/属主/硬链接拓扑、任意外部写入事务或断电保证，原有复制/清单边界仍见 §14。MCP 配置冲突策略、用户真实安装与 KI-01～03 决定均未改变。

**实际验证与复核。**

- 新增 `test/domain/skill-recovery.test.js`：目录/停用平铺文件、双向作用域恢复、取消不写数据、三类过期快照、新占用/同名、备份/日志失败、备份或意图后外部变化、恢复失败回滚、回滚失败保留、中断标记、最终清理失败、链接/路径边界、竞争会话及同批兄弟条目，并补损坏/重复清单拒写与未知元数据保留。与移动/写入现有测试一起验证，零跳过，含真实不同设备的备份替换。
- 扩展实际 runtime 的 UI 交互、8 种尺寸布局与 3 种尺寸 SGR 鼠标回归：默认取消、确认返回、过期预览、备份替换/路径结果与另一作用域恢复。鼠标独立重复点击按宿主 500ms 多击选择阈值分开，不直接调用 UI handler。
- 隔离真实 DSH 0.2.2-rc.1 + TUI 0.19.0，58×22 终端（54×20 场景），工作区在 `/dev/shm`，回收站/备份在 `/tmp`；使用实际 stdin 与 ANSI 屏幕回放核对三项选择、默认取消、完整确认路径、n 返回、过期预览拒绝、备份结果和另一作用域结果。确认页打开后改占位内容，y 拒写且无备份；重新预览后覆盖恢复成功，技能文件/执行权限/空目录/链接恢复，变化后的占位内容与额外文件精确保存在备份中。再删除/制造冲突并恢复到全局，工作区占位内容不变、原技能树在全局恢复、未新建覆盖备份。探针已退出，无模型请求或真实用户配置变更。

复核时构建前退出真实 TUI 验证进程，避免源码 link 的 HMR 干扰：

```sh
pnpm build
node --test test/domain/skill-recovery.test.js test/domain/skill-move.test.js test/domain/write.test.js
pnpm test:ui:interaction
pnpm test:ui:layout
pnpm test:ui:mouse
# 或完整检查：
pnpm check:release
```

人工使用独立测试技能：d/y 删除后在原位置创建占位文件，再 u；Enter 默认取消，文件与回收站应保留、没有新备份。u → ↓ → Enter 查看备份替换确认，n 返回，y 执行并显示实际备份路径；新预览后外部修改目标应拒绝保存。另一次冲突选择“恢复到全局/工作区”，确认完整路径后应恢复到另一根而保留原占位对象。其他冲突逐项再按 u；中断记录先按报错检查保留位置，不修改清单强行重试。

**最终完整检查。** 最终源码（含严格清单读取与未知元数据保留）上的 `pnpm check:release` 退出码 0：156 项域层/发布测试、280 项布局断言、82 项鼠标断言，以及渲染/交互/MCP/120 与 58 列 CRUD/分组冒烟全部通过，零失败、零跳过。新增恢复测试共 22 个顶层组、35 项（含子项），与移动/写入共 67 项；manifest 和实际打包/解包/导入通过。开发包 `0.1.0-dev.0` 共 71 个文件、99,404 bytes，SHA256 `1d2e7a3cd28786b089e921a106b116c909fc0e3ced188883558e551768230c6a`，未发布。完整变更清单、断言边界与脱敏真实屏幕见 [m5-skill-conflict-recovery.json](research/evidence/m5-skill-conflict-recovery.json)。

当时的下一项（后续完成见 §16）为技能回收站清理生命周期：启动触发、清理前可见性、按删除时间计算的 7 天/100 批边界，以及待恢复记录/其他命名空间保护。用户完整验收、性能/布局最终核对与 AC-15 仍未通过，不打 tag、不发布、不实施真实环境临时兼容补丁。

## 16. 回收站清理生命周期与诊断快照（2026-11-13）

**现象与溯源。** 旧版只在再次删除前清理，启动不处理；删除前清理完再新增一批可能长期保持 101 批。年龄取批次目录 mtime，撤销清单的原子更新或外部复制会改变它。在 `a3ab5c8` 的隔离实际域层复现中，删除 8 天但 mtime 新的批次被保留，刚删除但 mtime 老的批次被删除；它们分别违反到期与最短保留边界。旧错误只返回移除数量，没有执行前快照或可核对的失败结果。

**位置与最终行为。**

| 位置 | 修改与影响 |
| --- | --- |
| `src/domain/skills/trash-manifest.ts` | 从 write.ts 提取共享 v1 类型、严格读/原子写与历史列表；旧导入路径兼容导出，未知元数据保留。严格读同时检查外置清理中断标记，普通撤销及冲突恢复均拒绝盲用残缺实体。 |
| `src/domain/skills/trash-lock.ts` | 共享根锁与普通目录链检查。所有协作写入按全局回收站锁→批次清单锁排序；新删除、撤销、恢复和清理不在同一份回收站上交错执行。不自动删除活进程持有的锁，超时报告。 |
| `src/domain/skills/retention.ts` | 新增只读计划、审计与执行。以 manifest.createdAt 排序/计龄，恰好到达期限即到期；数量默认保留最新 100 个可确认归属的正常技能批次，毫秒时间优先于随机后缀。确认批次/清单身份、普通命名空间、实体路径及类型，拒绝未登记兄弟内容；仅移除已计划且执行前再次核验的批次，不把新出现数据加进计划。使用全局扫描加逐批复核，避免每删一批都重扫整个回收站。 |
| `src/host/manager-runtime.ts` | 初始化等待扫描/配置后自动清理；写操作等待初始化，卸载后取消尚未开始的移除。面板删除完成后再清理，正常路径结束时回到 100 批预算。策略/配置版本不可信时不使用默认 7 天破坏性回退；配置指纹变化停止后续移除。只刷新回收站状态，不顺便刷新共享技能分组快照。 |
| `src/ui/ManagerScene.tsx` | 诊断摘要与 `c 清理记录` 只读入口，按既有 cell 换行/滚动展示执行前计划、删除时间、原因、实际移除/跳过/失败、保护记录和路径。重启无新任务时继续展示最近一次实际执行快照；查看不触发清理。 |

**执行前可见的含义。** 依照 FR-5，启动检查后自动执行，不增加人工确认关卡。第一次破坏性操作前先以 0600 临时文件 + rename 保存 `trash-cleanup.json` 的 planned 快照，再向诊断状态发布；因此已挂载的观察者可在移除前读取，随后用户也可在诊断页核对保留的执行前计划。它不表示启动时暂停等人看完。没有清理任务时不覆盖最近一次实际执行记录；异常/未知版本记录保留原文并阻止自动清理，不打印损坏 JSON 内容。

**中断与保护边界。** 每批实际 rm 前，在批次之外的 `trash-cleanup-pending/<batchId>.json` 独占写意图，成功后才移除此意图；rm 部分失败、写意图部分失败或进程中断时，即使批次 manifest 已缺失仍保留标记。以后清理、普通撤销及冲突恢复都保留/拒绝该项，诊断显示待检查位置。不自动删除标记，也不尝试把可能残缺的数据当作完整技能恢复。清理已成功但最终审计写失败时如实报告移除数量，原 planned 快照保留供核对。

待恢复、清理中断、未知/损坏/未来时间、删除时间与 ID 不符、链接批次/根及未登记数据不计普通预算，也不清理；因此总磁盘占用和目录数可能超过 100。MCP 命名空间、已有备份和本轮新增清理意图不采用新的自动删除政策。正常实体内部的链接只移除链接本身，不跟随其外部目标。故障、配置变化或锁超时时保留数据并报告，不能承诺这些异常下也强行达到数量上限。锁保护使用相同约定的协作者；不声称任意外部写入事务或 fsync/断电保证。清理到期/超额数据是永久删除，无法再用 u 撤销。

**已执行验证。**

- 新增 `test/domain/retention.test.js`，28 项（含子项）通过：7 天精确边界、mtime 不参与计龄、同秒不同毫秒的最新 100 排序、受保护命名空间/数据、计划后变化、审计/意图/部分 rm/最终记录失败、取消/配置变化、全局锁阻止新删除混进计划、实体链接不跟随、启动前快照、删除后 101→100、重启旧记录、坏配置拒清理及卸载取消。既有 80 项相关域层回归先行通过。
- UI 使用实际 runtime 的交互回归新增过期技能夹具：启动自动清理、诊断 c 展示原计划与结果、只读查看不改记录；共享技能分组的过期快照检查仍保留。8 种尺寸布局与 3 种尺寸 SGR 鼠标覆盖记录页的进入、翻页、关闭和无写入调用。
- 隔离真实 DSH 0.2.2-rc.1 + TUI 0.19.0，58×22 终端（54×20 场景）：预置 101 个正常批次（1 个删除 8 天、100 个未过期），加待恢复/清理中断批次、MCP/foreign 命名空间共 4 项保护数据及备份。启动仅移除过期 1 批，保留 100 正常与 4 保护；实际 d/y 删除 probe-skill 后，仅移除最旧的超额正常批次，仍为 100 正常/4 保护。诊断 c 的原计划/结果与重启后的历史均核对；记录、MCP、备份、配置 sentinel 字节保持相应预期，查看不写记录。真实 TUI 验证使用保留快照，移除前状态与磁盘顺序由 runtime 专项观察者验证。两次探针均已退出，无模型请求或真实用户配置变更。

复核入口（构建前退出真实 TUI 验证进程）：

```sh
pnpm build
node --test test/domain/retention.test.js
pnpm test:ui:interaction
pnpm test:ui:layout
pnpm test:ui:mouse
pnpm check:release
```

人工请用隔离 home/profile 及测试回收站，启动后 `/skill-mcp` → 4 → c；核对删除时间、到期/超额理由、执行前快照及结果，重启后无新任务时上次记录应仍在。正常批次 100 个时再 d/y 删除一个测试技能，结束后应仍为 100 个正常批次。只读查看不能触发移除。遇到配置/审计损坏或中断记录，应保留数据并按诊断路径检查；不要删除标记以强行清理或恢复。

**最终完整检查。** 最终源码上的 `pnpm check:release` 退出码 0：184 项域层/发布测试、296 项布局断言、88 项鼠标断言，以及渲染/交互/MCP/120 与 58 列 CRUD/分组冒烟全部通过，零失败、零跳过；manifest 和实际打包/解包/导入检查通过。开发包 `0.1.0-dev.0` 共 80 个文件、105,646 bytes，SHA256 `9af99871c39cfae2e058a9228c0ab96789bdc413def5bdb869fa7891e3db1230`，未发布。完整变更清单、旧 mtime 复现、28 项专项边界和脱敏真实屏幕见 [m5-trash-retention.json](research/evidence/m5-trash-retention.json)。

本批完成时的下一项为 FR-2 页签记忆与其他工作区入口（后续已在 §17 补齐）；当前下一项以需求 §14.1 为准。其余 P0、性能/布局最终核对、用户完整验收及 AC-15 均未因此完成；仍不打 tag、不发布、不实施真实环境第三方兼容补丁。

## 17. 页签记忆与已知工作区入口（2026-11-13）

**对应需求：FR-2，按 D-13 补齐首版 P0。** 最后页签持久化到本插件 `config.json.lastTab`，重新打开/冷启动恢复；技能页 `o` 或鼠标入口选择公开服务返回的已知本地工作区。选择只改变面板管理目标，不改变聊天会话、宿主进程 cwd 或 MCP profile。工作区目标不跨进程持久化，避免重启后默认写到另一个项目。增强设置界面仍为 P1；没有增加依赖、删除文件或移除功能。

### 17.1 原有现象、溯源与修改位置

| 现象 | 溯源 | 修改位置与结果 |
| --- | --- | --- |
| 每次打开都是技能页，离开 MCP/分组/诊断后无法记住位置 | 场景 `useState('skills')` 固定初值；私有配置无最后页签 | `src/domain/store.ts` 的页签类型、`loadPanelDocument`/`updateLastTab`；`ManagerRuntime.rememberTab`；场景直接使用 runtime 的 activeTab。只在真实切页时保存，初始化默认页不覆盖磁盘。 |
| 可按全局/当前工作区筛选，但没有其他已知项目入口 | `tuiWorkspaces` 只探测能力，扫描始终使用 process.cwd | 新增 `src/host/workspaces.ts`：读取公开 `listRegistry()`，旧服务仅有 `list()` 时只接受 kind=local；超时/拒绝/坏数据降级。运行时选择已知路径后重扫，UI 增加 o/鼠标入口、完整路径确认与当前目标栏。 |
| 聊天会话已在其他目录时，进程 cwd 可能误作会话根 | 原运行时只知道启动目录；没有读取 scene.channel.cwd | 场景 mount 读取公开 `channel.cwd`，运行时 `syncSessionCwd` 同步本地会话目录；仍按已有 `findProjectRoot` 找最近 `.git`，无 `.git` 则 cwd。全程不调用 process.chdir。 |
| 切换工作区后旧批量标记可能指向旧目录；技能分组可能误挂新根 | 列表标记与 runtime 的 scan 根原本从不切换；作用域键依赖当前扫描 | 根变化时清除标记/选中/详情位置；启停、删除、建组和成员写入重查实例仍在当前扫描中，旧项目实例拒写。技能分组继续使用实际 projectRoot 作为 scope key。 |
| 初始化扫描与紧随其后的手动刷新竞争，可能跳过启动清理 | 新加入扫描代次保护后，早期扫描可被后续刷新取消，而 initialize 仍继续 | 普通 refresh 等待 startupPromise，再开启新扫描；扫描代次阻止迟到结果覆盖更新视图。实际 runtime 启动清理回归继续保留，未以删测试规避。 |

涉及文件：新增 `src/host/workspaces.ts`、`test/domain/view-state.test.js`、`scripts/prepare-view-state-probe.mjs` 与证据 `docs/research/evidence/m5-view-state.json`；修改 store、manager-runtime、ManagerScene，四个 UI 冒烟脚本及 README/AGENT/需求/研究索引/范围审计。文件删除：无；功能移除：无。原 `w` dump 快捷键保留；新增工作区快捷键为 `o`。

### 17.2 写入、兼容与影响边界

- 页签是全局私有偏好，和当前私有配置位置一致；MCP 分组继续按 profile 隔离。配置 schema 仍为 v1 的可选字段扩展，缺失/无效 lastTab 回退技能页。未知字段、原始 MCP 分组（包括无法解析的记录）和其他 profile 数据按原始 JSON 数据保留；不承诺空白格式逐字节不变。
- 页签保存串行化，并与 MCP 分组共用 config.json 锁：锁内重新读取/合并，临时文件与指纹重查后原子 rename。新配置 0600，已有普通文件权限保留；损坏/未来版本/不合法分组容器/链接配置拒写，场景仍可切页并显示未保存原因。最后保存覆盖前次页签是偏好的预期行为；不支持不遵守锁的外部任意写入事务或断电持久性保证。
- 使用宿主 0.19.0 的插件侧公开方法，未访问 `getHostWorkspaceRuntime`、未读写宿主账本文件、未注册 provider。公共 registry 读取需要正常插件 activation，真实 TUI 已验证。旧版 `list()` 回退不把远程 provider cwd 当本机路径。
- 选择器列出目录已不存在的登记项但拒绝选择；提交前再次检查目录存在且来自可用列表。服务不可用、抛错、超时（1500ms）或返回坏数据时保留当前本地能力，并能从选择器“查看当前完整路径与服务状态”查看原因。服务回调超时后未必能被取消，迟到返回不发布结果。
- 启停/添加/删除会作用于选中的实际发现根；确认框明确这一点，其他工作区启停只提示“已保存”，不声称当前会话已加载。全局技能仍会显示在“全部/全局”，切换项目不自动隐藏全局；操作前仍需选中目标行。
- 选择其他工作区不调用聊天路由，不改 profile/home MCP，不迁移共享技能组 schema。面板重新打开同一 runtime 保留当前浏览目标；进程重启回到会话工作区。远程会话或不可访问的会话目录明确提示原本地目标仍在，未宣称支持远程技能文件。
- 切页会写私有配置，可能让同时进行的清理指纹检查保守停止；清理保留数据并显示记录，下次生命周期再检查。工作区列表在刷新/o 时重读，不新增常驻文件监听；外部任意文件替换仍沿用既有技能写入安全边界。

### 17.3 验证与复核

专项覆盖：默认/无效页签；未知数据、原始 MCP 行和文件权限；与 MCP 分组并发合并；损坏/未来版本/链接拒写；已知目录、缺失目录、无效条目、去重、子目录到 Git 根；本地目标回退、远程排除、服务不存在/拒绝/超时；快速连续切页顺序、冷启动恢复；其他工作区启停/分组作用域、旧实例拒写、process.cwd 与 MCP 边界；channel.cwd 和 process.cwd 不同时的根选择。8 项专项全部通过，且原启动/清理回归继续通过。

复核入口（构建前退出真实 TUI 验证进程）：

```sh
pnpm build
node --test test/domain/view-state.test.js
pnpm test:ui:layout
pnpm test:ui:mouse
pnpm test:ui:interaction
pnpm check:release
node scripts/prepare-view-state-probe.mjs ~/.dsh/profiles/dsh-tui/node_modules/@deepseek-harness-tui/dsh-tui
```

人工使用脚本输出的独立 run.sh：

1. `/skill-mcp` 打开，夹具预置 diagnostics，应落在诊断页。按 1 → o，选择 Other workspace → Enter，确认框应完整显示 subdirectory 和其上级实际 Git 根；n 取消仍为原目录。
2. 重选并 y 确认，技能页目标栏应标“其他工作区”，列表出现 other-only。选中它按空格，只改变隔离的 other-project 下技能文件，原 project 的 probe-skill 保持；这不改变聊天会话。
3. o 选择当前会话工作区返回；2 查看 MCP，仍为原 profile，home 仍只读。3 停在分组页，关闭面板并重新打开应仍为分组；退出隔离 CLI 后重启、再打开应仍恢复分组，但技能管理目标回到当前会话。
4. 选择器最后一项查看完整当前路径及服务状态；鼠标可完成入口、行选择、确认/取消，窄屏支持分页。请只对隔离夹具操作，不拿真实技能做破坏性验收。

最终完整检查（192 项测试、320 项布局断言/8 尺寸、100 项鼠标断言/3 尺寸，以及全部渲染/交互/MCP/120 与 58 列 CRUD/分组冒烟）退出码 0，零失败、零跳过；manifest 和实际打包/解包/导入通过。README 使用说明更新后再次执行 check:tarball 退出码 0，最终开发包 83 个文件、109,697 bytes，SHA256 `901422eba07ac3e1b04c46abd7abddd96fcf952c0db778b01c86eac5f4eb7cc5`。两次真实 TUI（DSH 0.2.2-rc.1 / host 0.19.0，PTY 58×24、场景 54×22）均退出码 0；公开服务实际列出登记目录，取消/确认、子目录→Git 根、其他工作区启停、返回当前根、profile 边界、原目录保留、未知配置保留、冷启动分组页和同 runtime 重新打开均核对通过。最终构建的其他工作区保存提示已复验；8 项真实 ANSI 帧回放断言通过。没有模型回合、真实用户配置或第三方安装变更，自己的源码链接插件编译产物按预期更新。完整文件清单与脱敏屏幕见 [m5-view-state.json](research/evidence/m5-view-state.json)。它们不替代用户完整人工验收；版本仍 0.1.0-dev.0，未打 tag、未发布。

本批完成时的下一项为 **FR-3 技能详情完整路径与正文**（后续已在 §18 补齐；当前下一项以需求 §14.1 为准）：折行和分页读取完整内容，保留窄屏与大内容保护，再落实 FR-18 诊断版本。布局/性能最终核对、AC-15 和用户完整验收仍待完成；KI-01～03 与真实第三方安装保持原决定。

## 18. 技能完整路径与分页全文（2026-11-13）

**对应 FR-3、§6.1，按 D-13 补齐 P0。** 技能页 `i`／全文按钮打开原技能文件（含 frontmatter），支持折行、滚动、翻页和 Home/End；`p`／路径按钮提供完整扫描路径、实际路径、所在目录和发现根的可滚动文本。常用详情保留受限预览，不把所有正文行一次性交给 React。两种入口均只读，不编辑技能，不调用文件管理器或系统剪贴板。

### 18.1 现象、溯源与修改位置

| 原有现象 | 原因 | 修改位置与行为 |
| --- | --- | --- |
| 路径尾部、长行尾部和第 400 行之后无法在面板读到 | `ManagerScene.skillDetailLines` 按宽度截断，每行直接丢尾，只取 400 行并要求用户离开面板看文件 | 详情路径/预览按 cell 折行；新增全文 reader 模态与路径 info 模态，键盘和鼠标入口一致。全文末尾不受 400 行限制，控制字符清理、tab 转空格，CRLF/CR 规范为换行。 |
| 预览表面受限，后台却先读入整个文件；浏览更多技能后内存继续增加 | `ManagerRuntime.loadDetail` 用 readFile 读取全文，并保存在没有容量/失效策略的 Map | 新增 `src/domain/skills/text-reader.ts`：预览最多 16 KiB，关闭句柄后仅存当前预览；移除无界全文缓存。超长 frontmatter 未在预览内闭合时提示 i，不误当正文。 |
| 手动刷新或文件外部变化后，同 ID 的正文仍可能显示旧缓存；迟到读取可覆盖新选择 | 缓存按 ID 永久复用，refresh 不失效；异步读取没有选择代次 | 刷新清空当前预览，并重新触发选中项读取；请求代次拒绝迟到结果。全文在建立索引和每次分页前后校验路径与句柄的 dev/ino/size/mtime/ctime，变化后停旧视图，r 显式重读。 |
| 从文件末尾切到错误状态时，错误前缀可能被滚动位置遮住 | 长错误现在也折行，单纯把旧位置夹到末尾无法保证先看到原因 | 预览错误单独从首屏展示；读取状态变化时复位详情滚动。完整路径仍通过 p 查看。 |

涉及文件：新增 `src/domain/skills/text-reader.ts`、`test/domain/text-reader.test.js`、`scripts/prepare-skill-text-probe.mjs` 和证据 `docs/research/evidence/m5-skill-text.json`；修改运行时、ManagerScene、布局/鼠标/真实 runtime 交互冒烟脚本及 README、AGENT、需求、研究索引、范围审计。文件删除：无；功能移除：无。内部全文缓存被有界预览与磁盘分页替代。

### 18.2 读取方式与影响边界

- 全文按 32 KiB 块顺序扫描建立稀疏折行位置索引；不保存完整文件字符串或每个折行。检查点间隔按文件字节数调整，最多约 4096 个检查点加起点。跳转时二分查找最近位置，再读出当前页；页面只保留窗口行，不向 React 传全部正文。每块让出事件循环，进度更新节流，Esc 关闭可取消。
- 初次打开与改变窗口宽度会重建索引，耗时随文件大小线性增加；重建期间显示进度，调整宽度后从首屏开始。关闭、换文件和卸载取消旧任务并关闭文件句柄；迟到结果不回填新视图。
- 预览最多读 16 KiB，再取前 400 逻辑行；description/whenToUse 和 metadata keys 有单独预览预算，提示 i 查看原文件完整内容。路径不以省略号丢尾；p 中提供终端选择复制文本。手工折行不等同于剪贴板自动拼接，复制长路径时需合并续行。
- 只读普通 UTF-8 文件，允许与发现规则一致的普通文件链接；目录/设备等拒读。打开前后检查普通文件身份，使用非阻塞打开防止被替换成 FIFO 后卡住。UTF-8 分块续字节严格解码，非法编码在全文中明确报错，不伪装成完整展示。
- 文件变化检测是元数据与身份检查，不是跨进程事务或不可变快照；不承诺任意恶意并发、保留元数据的改写或断电一致性。变化后不自动接受新内容，r 才重新读取；删除或改名后应关闭并刷新列表。查看本身不写源文件，文件系统仍可能正常更新访问时间。
- 本轮保护的是详情/全文读取与渲染；既有技能发现扫描仍按内核规则读取和解析技能，不将此结果冒充整个扫描流程的超大文件或 1000 技能性能证明。专项性能、全尺寸/模式对齐和用户完整验收仍按原计划执行。

### 18.3 复核入口与验收

```sh
pnpm build
node --test test/domain/text-reader.test.js
pnpm test:ui:interaction
pnpm test:ui:layout
pnpm test:ui:mouse
pnpm check:release
node scripts/prepare-skill-text-probe.mjs ~/.dsh/profiles/dsh-tui/node_modules/@deepseek-harness-tui/dsh-tui
```

在脚本输出的独立 run.sh 中 `/skill-mcp` → 1，选 probe-skill：

1. p 打开完整路径，Home/End/PgDown 读取带中文、空格的文件/所在目录和发现根，最后有复制提示；鼠标按钮及滚轮同样可用。关闭不改文件。
2. i 打开全文，Home 可看到 frontmatter，End 可看到超过 400 行的 `FULL-FILE-END`；长单行折成多个终端行，翻页不丢尾部。窗口变窄后重建索引，仍能到末尾。
3. 保持全文打开，由另一个终端只修改该隔离夹具文件；再翻页应显示文件变化错误，按 r 后才能读到新尾部。关闭后恢复夹具原始字节、r 刷新列表，预览应更新。
4. 关闭/快速重开/改变宽度和卸载不应让旧读取结果覆盖新文件；全文模态内 d/空格不触发技能写入。请勿使用真实用户技能做外部变更试验。

最终 `pnpm check:release` 退出码 0：202 项域层/发布测试、360 项布局断言/8 尺寸、109 项鼠标断言/3 尺寸，以及渲染/真实 runtime 交互/MCP/120 与 58 列 CRUD/分组冒烟全部通过，零失败、零跳过；manifest 与实际打包/解包/导入通过。开发包 86 文件、114,476 bytes，SHA256 `418cfdcc77c405baf14cebfd2d2da5dda43c9d7c2bbedbe07cc3678468bf5bfb`。

隔离真实 TUI（host 0.19.0、DSH 0.2.2-rc.1）两次均退出码 0；203,489 bytes 夹具包含 180,013 bytes 单行、随后 900 行和文件末尾标记。58×24 终端/54×22 场景完成完整路径首尾、全文 End、真实鼠标首屏、变化拒读和 r 重读；缩到 44×20/40×18、44×18/40×16，再恢复 58×24，重建后均能到尾部。全文内 d/空格不创建回收站数据；查看前后与恢复后的源 SHA256 按预期核对。最终构建再次验证同 ID 刷新后的新预览与全文；13 项 ANSI 帧回放断言通过。无模型回合、真实用户配置或第三方安装变更，自己的源码链接插件构建产物按预期更新。完整文件清单、专项覆盖、测试定位修正和脱敏屏幕见 [m5-skill-text.json](research/evidence/m5-skill-text.json)。版本仍 0.1.0-dev.0；本轮实现与局部验证不等同于用户完整验收、AC-15 通过或正式发布。

本批完成时的下一项为 **FR-18 诊断版本**（后续已在 §19 补齐；当前下一项以需求 §14.1 为准），展示可验证的插件/宿主/内核/Node 实际版本；不可读时显示 unavailable。之后仍需核对布局/模式和性能，再交由用户完整验收；P1、KI-01～03 和真实第三方安装的既有决定不变。

## 19. 诊断运行版本与来源（2026-11-13）

**对应 FR-18，按 D-13 补齐 P0。** 诊断页顶部汇总插件、宿主、DSH 内核与 Node 版本；按 v 或点击版本来源，查看完整来源及 unavailable 原因，支持窄屏分页/首尾/滚轮。r 刷新重新采集，启动与宿主接缝延迟就绪时也采集。不修改配置或安装，不请求新权限、不增加依赖。

### 19.1 现象、溯源与具体修改

原有诊断只有服务能力、路径、统计和警告；dump 顶层虽然有 Node，但 UI 无四项版本汇总。`package.json.peerDependencies`、manifest.compat 和开发机装着的版本都无法证明当前加载的是哪一个宿主/内核，尤其插件采用源码链接、profile 可能使用另一个安装时，直接从插件依赖解析会误报。

- 新增 `src/host/versions.ts`：采集四项值、来源和不可读原因；版本字段只接受精确 SemVer，拒绝范围/控制字符/unknown。读取 JSON 有 64 KiB 上限，限制查找深度并在第一个包边界停止；普通文件/非阻塞打开，错误不回显原文或服务异常细节。
- `src/host/manager-runtime.ts`：启动/手动刷新/延迟能力探测更新内存快照；代次与 dispose 防止旧任务回填，服务消失后不保留旧宿主版本。dump 增加 versions 来源字段；不持久化到 config.json。
- `src/ui/ManagerScene.tsx`：版本汇总按 cell 折行，v 提供完整来源和原因的只读 info 页面；缺失明确 unavailable。原技能页 v 标记功能保留，版本快捷键仅在诊断页生效。
- `scripts/release/tarball.mjs`：实际解包后运行版本采集，断言插件来源是解包目录的 package.json；Node 等于进程值，无真实宿主/确认 CLI 时必须 unavailable。证明不回退到 checkout，同时仍不冒充全新 registry 安装。
- 新增 `test/domain/versions.test.js` 和 `docs/research/evidence/m5-diagnostic-versions.json`；修改布局、鼠标、真实 runtime 交互回归及 README/AGENT/需求/研究索引/范围审计。文件删除：无；功能移除：无。

### 19.2 来源与影响边界

| 项 | 采用的来源 | 不可用时的行为 |
| --- | --- | --- |
| 插件 | 当前加载模块对应的插件包根 package.json；核对 name/version | unavailable；不引用硬编码或仓库外的同名包 |
| 宿主 | 软探测公开 `tuiPluginHost.hostDescriptor().hostVersion`，核对 hostId=dsh-tui | 服务缺失/拒绝/格式或版本无效均 unavailable；0.19 的 readOwnPackageVersion 失败会返回 0.0.0，该占位值也拒绝 |
| DSH 内核 | 验证当前 process.argv[1] 的真实入口，首个包必须是 @deepseek-ai/dsh，且与该包 bin.dsh 一致；只解析该入口的 @deepseek-ai/dsh-app-boot 包并读取其 package.json | 不是已确认 CLI、入口/包不可读、身份或精确版本无效时 unavailable；不搜索 PATH 或插件开发依赖，不导入/执行 app-boot 代码 |
| Node | 当前进程 `process.versions.node` | 值无效时 unavailable，不用 engines 范围替代 |

【本机已验证事实】CLI 的 bin.js 从 app-boot 导入 getDshRuntimeVersion；该函数读取自己包根的 version，因此此版本来源采用 app-boot 而非 CLI package.version。单测特意让两者不同，以避免误用。宿主的公共 descriptor 与实际进程均在隔离 TUI 核对。

这些是当前采样时可验证的服务报告/包元数据和 Node 进程值，不是运行时代码完整性或不可变二进制证明；运行中外部直接修改包元数据时，r 会读到该元数据，不能据此声称已经热加载新代码。嵌入运行或其他启动器没有可确认 CLI 时，内核 unavailable 属于诚实降级；不会为补齐数字而调用外部命令、升级安装或引入内核硬依赖。来源读取失败只影响诊断，不阻断技能/MCP 操作。未增加常驻监听，版本随现有刷新时机更新；没有承诺跨进程同时改包的原子快照。

### 19.3 验证与验收入口

8 项专项覆盖：精确版本/范围/控制字符；包身份与真实 descriptor 优先；缺失/拒绝/格式异常/异步返回/0.0.0 占位；损坏/超长/目录元数据不泄露且不写源；错误 bin/非 CLI/相对入口不回退其他安装；入口符号链接和元数据刷新；正常 headless 环境的真实插件/Node 与 host/kernel unavailable；runtime 中服务消失、dump 来源、配置字节保留和卸载后的迟到结果保护。

```sh
pnpm build
node --test test/domain/versions.test.js
pnpm test:ui:layout
pnpm test:ui:mouse
pnpm test:ui:interaction
pnpm check:release
node scripts/prepare-tui-probe.mjs ~/.dsh/profiles/dsh-tui/node_modules/@deepseek-harness-tui/dsh-tui
```

请先退出真实 TUI 验证进程再构建。运行最后命令输出的独立 run.sh，`/skill-mcp` → 4：顶部应列四项版本；v 依次查看来源，Home/End/PgUp/PgDown 和鼠标入口均可用；关闭后 r 应重新采集。该隔离基线实际为插件 0.1.0-dev.0、宿主 0.19.0、app-boot 0.2.2-rc.1、Node 26.3.0，Node 应以运行探针的当前进程为准，不要求用户机器硬匹配该数字。headless 单测/无法确认的启动器应明确 unavailable，不能显示兼容范围。查看来源不改 profile/home patch、技能或插件配置，用户完整人工验收仍待执行。

最终 `pnpm check:release` 退出码 0：210 项域层/发布测试、392 项布局断言/8 尺寸、115 项鼠标断言/3 尺寸，以及渲染、真实 runtime 交互、MCP、120/58 列 CRUD 与分组冒烟全部通过，零失败、零跳过。实际打包/解包/入口导入及解包版本来源断言通过；开发包 89 文件、117,044 bytes，SHA256 `fc254e56edb064eb4f9276eb0590207f2a1fa481248635c983383a68ff3978c0`。

隔离真实 TUI 的公开 host descriptor 和当前 CLI app-boot 来源均读取成功，四项分别为 0.1.0-dev.0 / 0.19.0 / 0.2.2-rc.1 / 26.3.0。58×24 终端/54×22 场景完成键盘与真实 SGR 鼠标来源入口、滚轮、首尾；缩到 44×18/40×16 后关闭入口仍可用，恢复尺寸并 r 重读后值一致。profile/home patch、技能、诊断页切换完成后的私有配置共 4 文件哈希保持；探针退出码 0，10 项 ANSI 帧回放断言通过。无模型回合、真实用户配置或第三方安装变更；自己的源码链接插件构建产物按预期更新。完整文件清单、实际解包结果、只读哈希和脱敏屏幕见 [m5-diagnostic-versions.json](research/evidence/m5-diagnostic-versions.json)。版本仍 0.1.0-dev.0；未打 tag、未发布，KI-01～03、AC-15 和用户完整验收的既有状态不变。

**本批复核发现的后续 P0（后续已在 §20 补齐）。** FR-2 明确要求技能按状态筛选，但当时 `filterInstances` 只有 scope + 名称/描述 query，后续叠加分组；SKILL_ACTIONS 没有状态选择入口，状态标记/统计不能代替筛选。这是此前差异清单漏列的原需求，不是新增 P1。本轮只登记并修正 §14.1/范围审计，不把诊断完成说成 P0 全部闭环。下一项先补技能启用/停用/无效筛选及与搜索/分组组合的验证，再核对布局/模式、1000 技能/逐键搜索性能和用户完整验收。

## 20. 技能状态筛选与可见项批量边界（2026-11-14）

**对应 FR-2，按 D-13 补齐原 P0。** 技能页按 `f` 或点击状态按钮，选择全部/启用/停用/无效；四种计数均在当前作用域、搜索和分组条件内计算。启用包含文件已启用但被同名优先项遮蔽的实例，不把“文件启用”误作“内核生效”，也不因筛选重算发现优先级。状态只存于当前场景，切页保留，重新打开默认全部；不新增配置键，与 MCP 筛选独立。

### 20.1 现象、溯源与修改位置

| 原有现象或新增筛选需处理的边界 | 原因 | 修改位置与行为 |
| --- | --- | --- |
| 无法只看停用或无效技能；列表标记及顶部统计不能完成 FR-2 | `ManagerScene.filterInstances` 只接受 scope/query，分组另行过滤；技能动作栏没有状态入口 | 新增 `src/domain/skills/filter.ts`，统一 scope/status/query/group 交集和原排序；`ManagerScene` 的 memo、状态选择器、动态按钮、列表标题、空结果提示共用该结果。键盘和鼠标入口调用同一动作。 |
| 引入筛选后，旧批量标记可能让用户误判本次操作范围 | 标记按实例 ID 保留，改变显示条件会隐藏旧标记；这属于新增能力必须覆盖的交互边界，不声称原版本已有误删事故 | 选择不同状态时清标记、选择和详情偏移；取消或重复选择同一状态保留标记。沿用 `targetInstances` 的可见集合交集，外部刷新后隐藏的旧标记不参与操作，且无可见标记时不回退到当前行。 |
| 只清一个条件会让列表仍空，用户难以恢复全量查看 | 旧 `x` 先清分组、否则清标记，搜索由单独入口修改；增加状态后恢复路径更难理解 | 技能页 `x` 一次清搜索/状态/分组/标记，保留作用域。帮助及 README 同步说明；其他页原清除行为保留。 |
| 启停后的行消失可能被误认为文件被删；无效项可能被误认为可启用 | 当前显示集合取决于扫描状态，而写入校验由原运行层负责 | UI 提示当前筛选及清除入口；成功启停后重新扫描，已不匹配的行离开列表。无效项仍可定位/查看，启停沿用原拒绝校验，不放宽写权限。 |

完整文件清单见 [m5-skill-status-filter.json](research/evidence/m5-skill-status-filter.json)：新增 selector、5 项单测、120/58 列真实 runtime 冒烟、隔离真实终端夹具及本次证据；修改 `ManagerScene`、布局/鼠标回归、package scripts 和现有说明/范围记录；无文件删除、无用户功能删除，原私有筛选/排序 helper 移入 domain。未改发现器、技能写入事务、MCP 写入、分组 schema、配置 schema、依赖和版本。

### 20.2 影响与限制

- 默认全部保留原列表范围及排序。筛选仅影响显示和可见操作目标，不改变磁盘状态、内核 catalog 或生效优先级；同名全局和工作区成员仍按实际作用域独立归组。
- 用户选新状态后需重新标记批量目标，这是避免隐藏选择误操作的交互代价。搜索、作用域、分组变化仍遵循既有可见交集边界；本轮没有重做整套选择模型。
- 技能页 `x` 的行为扩大为统一清除；若只想改搜索或保留其他条件，使用 `/`、`f` 和分组入口分别调整。启停后行从当前筛选消失是预期，可 `x` 找回；启用不保证生效，仍需看遮蔽标记。
- 动作条增加按钮，窄屏可能多占一行；40×16 场景的入口、取消、清除及无效项已回归。现有 §6.1 布局分档与 AC-14 模式差异仍待核对，不能用本轮回归替代完整布局验收。
- selector 不做文件 I/O；本轮没有测量 1000 技能打开和逐键搜索延迟，§8 性能仍未验证。运行层原写入/备份/撤销保护继续适用，不据此宣称并发操作模型全部重新审计。

### 20.3 可复现验收与验证证据

```sh
pnpm test:skills:filters
pnpm check:release
node scripts/prepare-skill-filter-probe.mjs ~/.dsh/profiles/dsh-tui/node_modules/@deepseek-harness-tui/dsh-tui
```

脚本仅在 `/tmp` 准备独立 home/profile/project/panel，执行输出的 `run.sh` 才启动。先退出正在验证的源码链接 TUI 再构建。使用本夹具操作，勿拿真实技能做删除验收：

1. `/skill-mcp` → `1` → `f`：全部 5、启用 3、停用 1、无效 1。选启用应保留两份同名 filter-enabled，其中全局项标被遮蔽。
2. `3` → 选择 Filter fixture → Enter：只剩工作区同名实例；`/` 搜索 `filter-`，应保留分组。`v` 标记后用鼠标打开 `f` 并选停用，预期只有 filter-disabled 且标记清零。取消选择器应保留当前条件。
3. 空格启用该停用夹具，应从停用列表消失；此时 `d`/空格没有可操作目标。`x` 恢复全部且清搜索/分组；再找到该夹具并停用，可恢复初始文件名。`f` 选无效，空格应报告 0/1 与原校验错误，文件不改名。
4. 缩到宿主提供的 40×16 场景（本次 PTY 44×18），`f` 的四种状态、Esc 取消和 `x` 清除仍可用。切到 MCP 不沿用技能状态；回技能页仍保留本场景状态，关闭重开回全部。

最终 `pnpm check:release` 全部阶段通过：215 项域层/发布测试，零失败、零跳过；432 项布局断言/8 尺寸、133 项鼠标断言/3 尺寸、52 项筛选专项断言/120 与 58 列，以及渲染、原交互、MCP、两尺寸 CRUD/分组冒烟均通过。manifest 和实际打包/解包/入口导入通过；开发包 92 文件、118,147 bytes，SHA256 `2adbb79647a676009fb19980372a1f172545c584ed865feb8cfa81a0cad6122b`。隔离真实 TUI 退出码 0，12 项 ANSI 回放断言通过；筛选阶段 8 文件哈希保持，显式启停只改目标夹具，反向切回后 8 文件哈希全部恢复，未留下技能回收站批次。全部清单、哈希与脱敏屏幕见链接证据；局部验证不替代用户发布前完整人工验收。版本仍 `0.1.0-dev.0`，未打 tag、未发布；KI-01～03、真实第三方安装保持现状、AC-15 未通过的决定不变。自己的源码链接插件编译产物按预期更新。

按需求 §14.1，当时下一项为核对 AC-14 的布局/inline/fullscreen 和 §8 性能（后续见 §21）：记录原要求、实际行为、可复现计时口径及待决差异，先不擅自修改断点或放宽指标。P1 继续延后。

## 21. 布局模式与性能核对（2026-11-14）

**本批是原 P0 的核对与测量，不调整产品布局和验收指标。** 依据需求 §6.1、§8、AC-14 和 §14.1，补齐原设计与现状的逐项差异、两个真实运行模式和可重跑的性能基线。完整文件清单、逐键数据及脱敏屏幕见 [m5-layout-performance-audit.json](research/evidence/m5-layout-performance-audit.json)。AC-14、目标 SSD 条件下的完整性能验收和用户完整人工验收仍未关闭。

### 21.1 现象、溯源与布局取舍

| 场景内容宽度 | 原 §6.1 | 当前实现和已观察现象 |
| --- | --- | --- |
| <64 | 单栏，列表→详情→返回，显示当前作用域/分组 | 单栏；Enter/详情标题/Esc 或返回按钮完成导航，顶部显示作用域/已选分组。未提供字面形式的完整面包屑。 |
| 64–71 | 列表/详情双栏 | 仍为单栏，查看详情会替换列表；需要返回后再选另一条。64 列真实双模式及 71 列回归已复现。 |
| 72–89 | 列表/详情双栏，顶部作用域/分组 chip | 双栏；作用域为顶部入口，分组依旧通过分组页管理/选择，已选组显示在摘要。80 列真实双模式及 89 列回归已复现。 |
| 90–109 | 左侧作用域+分组树、列表、详情三栏 | 仍为双栏，没有左侧树；90 列真实双模式及 109 列回归已复现。 |
| ≥110 | 作用域/分组、列表、详情，帮助栏可选 | 三栏，其中左侧只有作用域；分组用独立页签，帮助用模态。**帮助明确可选，不能把三栏本身判成少一栏的硬缺陷**；左侧分组入口与原设计仍有差异。110 列真实双模式已复现。 |

根因在 `src/ui/ManagerScene.tsx`：`wide = columns >= 110` 决定是否渲染 scopeCard，`twoPane = columns >= 72` 决定列表/详情并排；`scopeCard` 只遍历 SCOPE_FILTERS，`skillsBody` 只组合 scope/list/detail，分组另由 groupsCard 呈现。`?` 打开独立帮助模态，没有常驻第四栏。上述代码分别约在 538、1795、1812 行；后续以符号名查找，避免行号随改动漂移。

原 AC-14 的 <64 / 64–92 / ≥93 是**验收覆盖分组**，§6.1 的 64/90/110 是**设计断点**，两者不需要使用同一组边界。本次补测 63/71/89/90/109，结合原有 64/72/92/93/110 尺寸回归，覆盖临界点；测试通过只说明当前流程可用，不能将设计差异自动判为符合。

实施前可选处理方案（历史记录；后续决定见下）：

**后续决定（2026-11-14）：用户确认按原设计补齐，采纳下表方案 A；方案 B 未采纳。实施与最终验证见 §22。** 本节保留作实施前审计，下面的“当前”对应审计基线 a4b8f68 之前的产品源码。

| 方案 | 具体改动位置与结果 | 影响与代价 |
| --- | --- | --- |
| A：按原设计补齐（推荐） | ManagerScene 改为 64 列开始双栏、90 列开始左侧作用域/分组入口；保留分组管理页，左栏提供快速筛选。帮助继续用模态，暂不做可选第四栏。同步布局、鼠标、组合过滤与焦点回归。 | 对齐原 P0，减少 64–71 列反复返回和 90–109 列切页筛选；窄双栏详情更窄、折行更多，左栏增加焦点/滚动与鼠标命中复杂度，必须覆盖 resize、取消、空组与隐藏标记边界。无需改变文件/配置写入语义。 |
| B：明确采用现行布局 | 产品保留 <72 单栏、72–109 双栏、≥110 三栏及独立分组页；经用户明确同意后，更新 §6.1 的设计目标并保留历史原因。 | 避免改动现有焦点/命中区域；继续承担窄屏切换详情、宽度 90–109 无左栏和分组切页成本。这是调整原需求，不能靠“回归通过”代为批准；用户完整验收仍需执行。 |

保持当前状态不会因为本次核对而改变技能或 MCP 数据。实际问题是操作路径较长、设计目标未对齐；若不作明确决定就发布，会留下“实现已通过但原 P0 未满足”的验收歧义。本批先交付证据和方案，未修改断点、分组 UI 或 FR/AC 原文。

### 21.2 性能计时口径与本机结果

新增 `scripts/skill-performance-probe.mjs`，使用实际 ManagerRuntime、宿主 React/UI、真实 stdin 输入和 ANSI 输出；xterm + Unicode11 解码后，核对精确 query、期望列表数量及屏幕搜索光标才结束计时。采用包含终端仿真处理的 observedMs，避免只计纯过滤函数或把 React 提交当作已显示。报告保存全部样本；当前未加入通用 check:release，硬件/负载差异不适合作为固定 CI 时间门槛，命令自身会在本机超出目标时返回失败。

夹具在项目 `node_modules/.cache` 下新建独立目录，位于 WSL2 `/dev/sdd` ext4；本机 `/tmp` 为 tmpfs，故不用它测磁盘扫描。CPU Intel Core Ultra X7 358H，Node 26.3.0，宿主 0.19.0。底层物理介质无法从虚拟块设备确认，**不声称已认证本地 SSD**；系统缓存未清空，文件刚写入且后续重复使用，fresh runtime 不等于磁盘冷缓存。

1000 个技能共 9,027,890 bytes，500 目录束 + 500 平铺、600 工作区 + 400 全局、800 启用 + 200 停用，跨 4 个根；每篇正文 8,960 bytes，20 个分组各 50 成员。58/120 列各 3 次新 runtime，共 6 次首次打开与重新打开；168 次单 Unicode 字符搜索覆盖大结果集、单项、空结果及中文描述搜索。

| 口径 | 本机观察值 | 范围与结论 |
| --- | --- | --- |
| 创建新 runtime → 1000 项列表实际显示 | 中位 321.77 ms；最慢 624.39 ms | 包含扫描和首次渲染，排除 CLI/宿主启动、夹具创建及后续元数据/清理完成；本机全部 <1s。 |
| 新 runtime 的 ensureFresh 返回 | 最慢 679.71 ms | 在列表已显示后等待元数据、版本及启动清理；6 次均 <1s，不将后台仍忙的状态混作完全就绪。 |
| 同 runtime 关闭再打开 | 中位 17.70 ms；最慢 20.87 ms | 使用新的输出/仿真器，避免沿用旧屏幕而误把旧帧算成重开；包含卸载开销。 |
| 每键输入 → 正确结果实际显示 | 中位 14.19 ms；P95 23.94 ms；最慢 24.77 ms | 168 次全部 <100ms；每次等待前一键完成，不代表粘贴/突发积压或物理显示器延迟已测。 |

静态核对：ManagerScene 渲染过程没有文件系统 import 或直接大文件读取；loadDetail 在 effect 中触发，运行层用有界异步预览。discovery.createInstance 在**异步扫描**时仍 readFile 全文并串行处理候选；本次约 9 MB 夹具已测，不等于任意数量/大小文件都满足 1s。渲染仍会构造全部 verificationRows 并遍历分组，不据“只显示当前页”声称所有计算均已虚拟化；当前测量没有证明需要优化，因此不顺手重构。这些是未来变慢时可优先定位的位置。

### 21.3 双模式实测、复现与边界

`prepare-tui-probe.mjs` 增加可选 `--mode=fullscreen|--mode=inline`（默认 fullscreen），只在新建的 `/tmp` home/profile 写入匹配的 patch、settings.json 和宿主一次性 migration marker。**只有 patch 或 settings 值不足以证明实际模式**：旧偏好可覆盖 patch，而 0.19 的 fullscreen-factory-default 首次迁移会清除旧 inline 偏好。marker 模拟隔离测试 home 中迁移后的明确选择，不改用户真实偏好；已有探针调用保持默认模式。验证启用宿主现有诊断日志，读取 boot: UI mounted 的 fullscreen 值。

宿主日志分别确认为 `fullscreen:false`（inline）和 `fullscreen:true`（fullscreen）。两种模式各在场景宽 58/64/80/90/110、高 26（PTY 宽分别多 4、高 28）操作：列表、Enter 详情/End 到 BODY-099、Esc 返回、删除确认/n 取消、MCP 新增表单、中文/🧭 字段输入、Esc 退回/取消、回到技能页。90 项 ANSI 帧回放断言通过；5 个补充边界尺寸各 54 项布局断言通过，共 270 项。两个 CLI 都在后续构建前退出码 0；6 个技能/profile/home patch 基线哈希保持，未创建技能回收站批次。没有模型回合、真实用户配置或第三方安装修改，自己的源码链接插件编译产物会随正常构建更新。

```sh
# 无真实 TUI 进程时构建；报告路径可自行指定
pnpm audit:performance /tmp/skill-performance.json
# 若仅核对现有布局边界，不必改产品代码
pnpm build
node scripts/ui-layout-smoke.mjs 90x30
# 分别创建两个全新隔离环境，执行各自输出的 run.sh
node scripts/prepare-tui-probe.mjs ~/.dsh/profiles/dsh-tui/node_modules/@deepseek-harness-tui/dsh-tui --mode=inline
node scripts/prepare-tui-probe.mjs ~/.dsh/profiles/dsh-tui/node_modules/@deepseek-harness-tui/dsh-tui --mode=fullscreen
```

若要核对实际模式，启动输出的 launcher 时加 `DSH_TUI_RESTART_CHILD=1`，查看该 root 的 `user/.dsh-tui/restart.log` 中 boot: UI mounted；这是使用已有日志开关，并未真的执行 /restart。真实流程可按 §21.3 第一段操作，表单输入与删除都取消；检查目标文件不变。默认基础夹具正文较短，本次将其替换为 100 行 BODY-000～BODY-099 才核对详情末页，需测同一条件时在该临时项目中准备对应文本。

本批没有重跑整个产品回归：src 和原 check:release 流程未改，§20 的 215 测试/432 布局/133 鼠标及全部 runtime 回归继续作为该产品源码的既有证据；本批新增边界、性能、双模式交互及探针准备检查分别单独记录。package scripts 改变后重新打包检查，结果见链接证据。仍未验证不同物理终端、目标 SSD 冷缓存、突发输入、完整鼠标/HTTP 表单矩阵和用户完整人工验收；不把本机局部通过标成 AC-14 已通过。KI-01～03 和 AC-15 状态不变，版本仍 0.1.0-dev.0，未打 tag、未发布。

## 22. 按原设计补齐技能布局与分组导航（2026-11-14）

**用户已确认方案 A，落实 §6.1 原设计，不调整原 FR/AC。** 场景宽度 <64 使用单栏及“列表 › 详情”面包屑；64–89 使用列表/详情双栏；≥90 使用作用域/分组树、列表、详情三栏。≥110 的帮助第四栏原本可选，本轮继续使用 `?` 帮助模态；分组管理页保留。原审计与取舍见 §21，完整文件清单、最终检查和脱敏屏幕见 [m5-layout-restoration.json](research/evidence/m5-layout-restoration.json)。

### 22.1 原有现象、原因与修改位置

| 现象或需处理的边界 | 原因 | 本轮修改 |
| --- | --- | --- |
| 64–71 查看详情会失去列表；90–109 没有左栏 | ManagerScene 用 72/110 控制单/双/三栏 | 改为 64/90；动作条详细标签仍从 110 起，页签详细标签仍从 72 起，避免把所有密度阈值一起下调后挤掉搜索。三栏左侧 22 cell，其他宽度按剩余空间分配。 |
| 左栏只能选作用域，分组筛选必须切页 | scopeCard 只遍历 SCOPE_FILTERS | 新增导航行类型、scope/group 区块与折叠状态、独立导航指针及可见窗口；方向键/翻页/首尾移动指针，Enter 应用或折叠，→ 到列表。✓ 表示已应用条件，指针只表示正在浏览的位置；折叠不清除已应用条件。 |
| 非左栏布局缺少分组快速入口；单栏没有明确返回路径 | 原来只有作用域 chip，详情靠 Esc 返回 | 增加顶部 b 分组按钮/选择器及可点击面包屑。顶部筛选多占一行，相应扣减内容区高度；40×16 最小区域保留。b 只筛选，g 继续修改成员，3 管理分组。 |
| 分组树的新指针可能被误当作技能目标；缩小窗口后同一焦点不能突然获得写入目标 | 原技能快捷键默认在所有焦点直接使用选中技能；新增分组指针后语义容易混淆 | 筛选区域焦点的启停/删除/标记/成员修改由同一 guard 提示先 → 到列表，键盘与动作按钮一致，且不依赖当前是否显示左栏；缩小到顶部筛选区也保持保护。新增/撤销等不依赖该指针的既有独立流程不在此 guard 范围内。 |
| 切组后隐藏标记可能造成操作范围误判 | 旧分组页直接设置 groupFilter，没有统一处理选择状态 | 左栏、b 选择器及分组管理页共用 applySkillGroupFilter：选择不同分组清标记、选中项与详情偏移；同组或取消保留标记。作用域/查询仍沿用既有可见交集规则，不将隐藏标记回退为当前行。 |
| 窄列中 skill-000/001 被静默截成相似前缀；标记统计会挤掉“技能列表”标题 | nameWidth 最小 8、padToWidth 无省略号，card 标题与副标题同时收缩 | 名称最小预算提高到 10 cell，并显式省略；标题独立保留空间，统计副标题按剩余空间截断。完整技能名和路径可用 p，原文可用 i；不以列表短名定位写入目标。 |

主要修改集中在 `src/ui/ManagerScene.tsx` 的 layout metrics、skillNavigation、activateSkillNavigation、openSkillGroupFilters、applySkillGroupFilter、blockNavigationTarget、scopeCard/skillsBody 和 card 标题。没有修改发现优先级、分组 schema、私有配置 schema、技能/MCP 写入事务或版本；无文件删除、无原有功能删除。组指针/折叠状态只存在当前场景，不新增落盘字段。

### 22.2 验证方法与结果边界

新增 `scripts/skill-navigation-smoke.mjs`，使用真实 ManagerRuntime、宿主 UI/命中检测和临时文件：64/90/110 列，60 个含长中文/emoji 名称的分组、同名工作区/全局实例与停用项。覆盖显式 Enter 应用、指针移动不筛选、折叠不丢条件、末组可达、鼠标命中、四条件组合、40→64→90 缩放、筛选区写入保护、切组清旧标记、精确删除/撤销、外部删除活动分组、未知配置保留和无元数据写入。专项纳入 `check:release`，可单独运行 `pnpm test:skills:navigation`。

布局回归扩展到 13 尺寸：40×16、58×20、63/64/71/72/89/90/92/93/109×24、110×30、160×40；直接断言原设计栏数、分组入口、名称末位、标记后标题、单栏面包屑及 b 选择器取消。SGR 鼠标回归扩展到 40/58/64/90/116 列，覆盖 chip 与折叠树，保留原写入/取消/脱敏检查。新面包屑也含“详情”，滚轮测试改为定位卡片标题而非首个同名字样；MCP 脱敏提示可跨行，连接可见文字后仍断言完整键名和“值已隐藏”，不放松泄密检查。宿主同坐标 500ms 内点击会进入多击选择，因此重复点击折叠按钮的自动化留出该间隔，不能据单击测试保证所有终端的快速双击行为。

真实 CLI 继续用独立 home/profile/project，新增 `prepare-skill-layout-probe.mjs` 准备可复用的 60 分组、同名来源与停用成员。inline 与 fullscreen 的实际值由宿主 boot: UI mounted 日志确认；真实键盘、SGR、滚轮、详情末页、分组折叠/末组、组合过滤、表单中文输入/取消和小屏返回均核对。inline 显式启停只改 beta，并反向恢复；fullscreen 分组内删除只移动 beta，撤销后恢复。两端筛选阶段及最终技能/分组/私有配置/profile/home patch 的 7 文件哈希均核对，其他来源未被写入；未遗留技能回收站清单。标题空间修正后另核对最终源代码的双模式画面；最终版本还复验筛选焦点从左栏缩为顶部入口时继续拒绝技能操作。

本机性能按 §21 同样口径复测：1000 技能约 9 MB、20 组，58/120 列各 3 次，168 次逐键搜索，临时数据位于项目 ext4，OS 缓存未清空；最终样本见链接证据。不把旧实现性能直接移用到新布局，不声称已验证物理 SSD、磁盘冷缓存或所有用户机器。

本机最终复测：首次列表显示中位 334.74 ms、最慢 463.88 ms；完整初始化最慢 506.31 ms；同 runtime 重开最慢 22.49 ms；逐键搜索中位 13.99 ms、P95 24.28 ms、最慢 26.54 ms。6 次新 runtime、6 次重开和 168 次搜索均低于对应本机目标，最终源码与逐键样本已记录。最终 `pnpm check:release` 退出码 0：215 项域层/发布测试，零失败、零跳过；793 项布局断言/13 尺寸、239 项鼠标断言/5 尺寸、107 项导航专项、52 项筛选专项，以及原渲染、交互和 MCP/两尺寸 CRUD/分组冒烟全部通过。真实终端分段回放 65 项断言通过，其中 19 项针对最终源码的标题、布局与缩放目标保护；两个最终源码进程均退出码 0。README 当前状态表校正后，`pnpm check:tarball` 再次退出码 0，最终开发包 92 文件、119,936 bytes，SHA256 `9e79ff0ccbf4bee916a01fe570834e25bf73322c8e0d31cd1def5f5f258477cc`；实际解包与入口导入通过。另核对两端默认 probe-skill 仍与夹具模板字节一致；本轮局部通过不替代用户完整人工验收，AC-14 和 AC-15 不自动勾选完成。没有模型回合、真实用户配置或第三方安装变更，自己的源码链接插件编译产物按正常构建更新。

### 22.3 用户复现与下一步

```sh
# 构建会更新源码链接插件，请先退出正在运行的测试 TUI
pnpm build
pnpm test:skills:navigation
node scripts/prepare-skill-layout-probe.mjs ~/.dsh/profiles/dsh-tui/node_modules/@deepseek-harness-tui/dsh-tui --mode=fullscreen
# 需要 inline 时，最后一个参数改为 --mode=inline；执行各自 JSON 中的 launcher
```

打开 `/skill-mcp`，以场景右上角列数为准调整窗口（本机 PTY 比场景宽 4、高 2）：

1. 64 列应同时显示技能列表/详情；90 列出现作用域/分组树；110 列继续三栏。缩到 <64 后，Enter 详情显示“列表 › 详情”，点击面包屑或返回按钮回列表；保留原有 Esc 层级：有标记先清标记，再按一次返回。
2. 技能列表按 ← 进入左栏，再用 ↑↓/Home/End 浏览；按 Enter 选 Group 00，只显示工作区 layout-alpha，同名全局项不进入该组。切换 Group 01 应只显示停用 layout-beta。在 section 标题 Enter 或点击可折叠；折叠后筛选仍有效。b 可在任意技能布局选组，取消保留当前条件；3 仍能管理组。
3. v 标记后切换不同组应清零标记；/ 搜索、f 状态与作用域可交集，x 一次清其他条件并保留作用域。焦点仍在筛选区域时，空格/d/v/g 及对应动作按钮应提示先到列表；缩小窗口后也如此。
4. 若验收删除/启停/撤销，只操作此隔离夹具；核对未选择的同名全局来源保留。MCP 表单输入、取消及分组管理流程也需在最终用户人工验收中记录，不以当前专项代替整个矩阵。

按需求 §14.1，下一项整理发布准备 §4 的最终用户验收包：明确入口、预期结果和未关闭项后交给用户执行。继续延后 P1；KI-01～03 的真实第三方安装保持既定现状，AC-15、目标存储环境和完整用户验收未完成前不发布。版本仍 0.1.0-dev.0，未打 tag、未发布。


## 23. 宿主 0.20.0 / DSH rc.2 更新检查与基线对齐（2026-11-14）

用户先更新本机并要求检查，随后确认“对齐新版，验证后保留 0.19 兼容”。本节承接该决定，不变更 D-10～13，也不推行 §11.4 已被用户否决的第三方临时补丁。结构化环境、文件摘要及验证证据见 [host-020-update.json](research/evidence/host-020-update.json)。

### 23.1 实际更新与影响

`dst version` 显示全局 launcher 与实际 profile payload 均为 **0.20.0**；`dsh --version` 为 **0.2.2-rc.2**，实际 app-boot / mcp-client / skill-filesystem 同为 rc.2；Node **26.3.0**。web 面板仍是 **2.3.7**。更新前本仓库开发依赖与准入 pin 固定 0.19.0，peer/manifest 范围 `<0.20.0`，所以仅重跑旧开发依赖的检查不能证明新版兼容；部分旧探针还硬编码 0.19.0 / rc.1，会直接拒绝或在 profile 元数据中错误标记版本。

[官方 v0.20.0 发布说明](https://github.com/ccch1mneyyy/dsh-TUI/releases/tag/v0.20.0)将 DSH 主适配线移至 rc.2，并修复窄终端、inline resize/重绘，增加等待状态通知和单栏 diff 展示。与本面板直接相关的是运行组合及渲染；没有据此新增本面板功能。官方另提醒 rc.2 会话数据格式升级，旧内核不应直接复用新版写过的共享会话库；本次不降级真实内核，旧线仅在隔离/历史证据中核对。

逐文件比较实际安装包与旧开发宿主：准入 core/parser、registry 的 SHA256、标准 revision，以及场景声明、JSX runtime、UI 声明、scene/workspaces/presets 实现一致。安装生命周期 observer 的 `getHostSceneRuntime` 与技能同步 observer 的 `serviceForAgent` 也保留。独立副本显式解析已安装 0.20.0，而不是通过仓库旧依赖运行；其实际包缺开发类型，最初编译的 React 类型错误通过仅在副本中指定既有 `@types/react` 解决。最初渲染冒烟漏复制忽略的项目技能夹具，补齐 `.dsh/.agents` 和独立 Git 根后通过；这两个准备错误未改产品源码，也未掩盖为产品修复。

兼容声明是本项目支持边界，不能当作强制运行闸门：旧声明下，本地 source-linked bundle 仍能注册/打开，官方示例 descriptor 的协商也返回 compatible。这不等于已承诺 0.20 支持，更不能替代真实运行/安装测试。

### 23.2 本轮修改与验证边界

- `package.json` / `pnpm-lock.yaml`：开发宿主精确更新为 0.20.0；peer 与 `dsh-plugin.json` 同步为 `>=0.19.0 <0.21.0`，没有承诺 0.21。
- `scripts/release/admission-pin.json` / `manifest.mjs`：pin 更新为 0.20.0，原 revision 与三个摘要保留；固定摘要和范围一致性断言继续启用。独立候选首次校验旧 pin 的 version-drift 拒绝是预期保护，随后才在仓库显式更新 pin。
- `prepare-tui-probe.mjs`：读取并记录实际 host/kernel/Node，profile 元数据使用实际宿主版本；新版本必须先审查。明确拒绝宿主 0.19.0 / 内核 rc.2 混用，不把旧支持线解释成任意交叉组合。
- 安装、技能同步、web 共存准备脚本：扩展已审查的版本白名单，保留其他边界；旧 rc.1 补丁候选和 rollout 脚本仍按历史固定版本拒绝新版，禁止删除校验后套旧补丁。
- 新增 `prepare-acceptance.mjs` 和 `pnpm prepare:acceptance`：生成 §4.1 的四类夹具、实际 tgz 和 `START.txt` / `results.json`；不替用户执行完整人工验收。
- 产品 `src/` 无修改、无功能删除；管理器行为、受管行边界和备份策略不变。README、AGENT 与需求当前状态同步。

独立副本：208 项域层测试、全部现有 UI/runtime/MCP 冒烟通过；布局 793 项/13 尺寸、鼠标 239 项/5 尺寸、导航 107 项。切回 0.19.0 后重新运行渲染与导航也通过；同一产品源码的旧线完整回归见 §22。本轮未重跑旧 rc.1 整套真机，不声称旧宿主能与新 rc.2 混用。

隔离实际 0.20.0 / rc.2 TUI：场景成功打开，诊断版本及来源正确；76×22 双栏、110×28 三栏、58×22 单栏及详情返回可用。技能工作区 alpha 停用/启用后同名全局回退与恢复正常；MCP 从初始停用启动后 active、再停用 disposed，状态条均已生效，退出后宿主键盘仍正常，进程退出码 0。8 个基线数据文件中 7 个字节一致；profile patch 仅目标 MCP 的 `disabled` 行位置变化（启用时移除、停用时重插），其他字节不变，不能误报“8 个文件全部哈希恢复”。

对齐开发依赖后另开真实 agent 同步夹具：实际目录含 `sync-local` → 面板停用后移除 → 启用后恢复；observer 未报错，场景无注册错误并正常退出。该证据仍是实际目录/命令源，不派发模型回合。

仓库 `pnpm check:release` 退出码 0：215 项域层/发布测试、793 布局/239 鼠标/107 导航/52 状态筛选断言及全部 MCP CRUD/分组和原交互冒烟通过。最终 `pnpm check:tarball` 再次通过实际打包、解包与入口/版本来源检查：92 文件、120,037 bytes，SHA256 `6ec5f00e6f1b1bb01e22c041fe443a1134f9904a140256f7661e7e75c4671dae`；与验收夹具中的实际 tgz 一致。

验收包准备成功，四个 launcher 的 shell 语法、实际 profile 版本、11 项全部 pending 的模板及 0600 权限已核对。临时 profile 经真实 CLI 安装该 tgz 后，observer 记录命令与场景各一份，解包插件实际路径位于临时 profile 内，成功打开并正常退出；没有把 checkout 误算为打包安装。inline 夹具也成功打开，日志确认 `fullscreen:false`，退出码 0。本轮未重做整套启用/停用/卸载及信任提示人工流程，旧证据仍见 §8。测试用包已被 agent 操作，交用户前另行重新生成对应最终提交的干净验收包。

完整回归、最终 tgz 与用户验收包的本次结果见链接 JSON；完整人工 AC 状态继续使用 §4，不能从生成包或局部通过推导。依赖安装存在 Cordis / React peer 警告（旧内核间接依赖要求 `~4.0.4`，working-activity 要求 React 18），未添加强制覆盖；headless 与实际 CLI 分别验证，开发宿主的旧 kernel peers 不作为实际 rc.2 来源。

### 23.3 仍未解决的问题与下一步

**KI-03 仍可复现其底层触发条件。** rc.2 `dsh-mcp-client/lib/index.js` 的 stdio transport 仍未显式隔离 stderr。用当前 CLI 解析的 SDK 在三个自建 PTY 中验证：cold-inherit 在 MCP 关闭后 canonical/echo 均变 true，Node cachedRaw 仍 true；warm-inherit / cold-pipe 保持 false。这里只复现 SDK/终端链路，未把它写成“新版完整宿主所有场景都失效”。常规热启停通过不覆盖冷启动已启用条件；用户选择保持第三方安装现状，仍不补丁。

**KI-01/02 与 AC-15 不关闭。** web 面板未升级，已知前端空卡片与 flow YAML 问题没有因此得到修复；本轮未重跑完整 web UI，旧原始证据继续有效。共享分组无锁写入、FR-17 MCP 强制覆盖、元数据保留边界仍见需求 §14.1，不将这些 P0 差异改列为 P1。

当前下一项按 2026-11-16 的 D-14 / 需求 §14.1 / 本文 §4：由 agent 复用现有证据并补齐固定流程，用户提供实际使用反馈；先确认安装/模式和本地交互，再补模型请求、HTTP、自有测试 profile 的隔离与共存验证。用户验收失败先保存最短复现；满足原 AC 与剩余 P0 后才进入 §5 发布准备。版本仍 `0.1.0-dev.0`，未打 tag、未发布；本轮没有修改真实 `~/.dsh` 配置或第三方安装，但仓库源码链接插件的编译产物会随构建更新。


## 24. 宿主 0.20.1 / DSH rc.3 更新检查（2026-11-15）

承接用户已确认的“对齐新版并保留已验证旧线”。本机 `dst version` 的 launcher/profile 均为 **0.20.1**，`dsh --version` 与实际 app-boot / mcp-client / skill-filesystem 为 **0.2.2-rc.3**；web 面板仍 **2.3.7**，Node **26.3.0**。0.20.1 已在 `>=0.19.0 <0.21.0` 范围内，本次不扩大支持范围；开发依赖与准入 pin 前移到精确 0.20.1，旧线证据继续保留在 §22/§23。环境及验证记录见 [host-0201-update.json](research/evidence/host-0201-update.json)。

### 24.1 更新内容与问题边界

[官方 TUI v0.20.1 说明](https://github.com/ccch1mneyyy/dsh-TUI/releases/tag/v0.20.1)主要涉及 rc.3 适配、实验性插件 `@` 补全、迁移及 Claude 检测修复，以及 reporter 销毁后的迟到 stderr 通知；[DSH rc.3 说明](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.2.2-rc.3)另包含 web 会话导入和 Windows 桌面更新修复。面板不消费新补全接缝，本轮没有借更新增加 P1 功能。

**退出崩溃修复与 KI-03 不是同一问题。** 旧 reporter 在 `dispose()` 后收到 `push()`，仍可重建计时器并调用已经失效的 Channel；新版在入口检查终态并清理私有冷却状态。用官方 0.20.0 归档与当前实际 0.20.1 模块做局部对照：销毁后通知次数从 1 变为 0，销毁前排队项两版均取消，活动期通知两版均正常。本次验证通知回调边界，没有把它写成完整 `/update` / Channel exit-7 故障重放。

KI-03 涉及 MCP 子进程启动时继承 TTY、退出后改变 canonical/echo。rc.3 stdio transport 仍未在内核侧显式设置 stderr；当前 CLI SDK 的三个自建 PTY 实验中，cold-inherit 关闭后 canonical/echo 仍变 true，而 cachedRaw 仍 true；warm-inherit / cold-pipe 保持 false。因此 KI-03 继续开放，不部署旧临时补丁。新版 reporter 修复不能作为关闭 KI-03 的证据。KI-01/02 及共享分组无锁并发也没有随之关闭，AC-15 仍未通过。

### 24.2 具体修改、影响与验证

本轮产品 `src/` 无修改，未删除功能；变更集中于依赖/准入、探针版本保护、文档入口和证据：

- 开发依赖精确 0.20.1；准入 core/parser/registry 摘要及 revision 与 0.20.0 一致，保留摘要漂移拒绝；原 peer/manifest 范围不变。
- pnpm 自动为明确安装的、发布未满本机 24 小时等待期的 0.20.1 生成单版本例外。移除它会使后续脚本出现依赖预检失败；本轮保留 `pnpm-workspace.yaml` 中仅 `@deepseek-harness-tui/dsh-tui@0.20.1` 一项，不关闭其他版本/依赖的检查。恢复后 frozen-lockfile 预检、类型与准入检查通过；锁文件仍固定完整性摘要。
- 实际安装包的 scenes / workspaces / presets、UI 声明、JSX runtime 等接缝摘要一致；childStderr 实现变化已单独核对。
- 安装、技能同步、web 共存准备脚本接受已审查的 0.20.1 / rc.3；仍明确拒绝 0.19 / 新内核、0.20.0 / rc.3 的探针混用，未知版本继续先审查，不删除版本保护。
- `prepare-acceptance.mjs` 继续提供四类隔离夹具，补充文档用途、绝对路径和实际行号，避免让用户自行检索。用户阅读偏好记入 AGENT.md。
- 普通启动不保证写重启诊断日志，探针改为旁观终端 DEC 1049 控制序列，写私有 `terminal-mode.json`，不记录终端正文、不模拟重启。stdout 字节、Buffer、跨块序列和回调透明性已核对。必须在聊天页打开面板前/关闭后判读：inline 的落地页及全屏场景临时进入备用屏幕属于正常行为；不能把落地页/打开面板后的状态误报为聊天模式故障。探针保持原落地页初始化；先打开面板再关闭回到普通聊天页，核对当前备用屏幕状态，不以启动时的场景状态判断。这个核对时机已由源码及两种真实终端关闭场景后的差异证实。

`pnpm check:release` 退出码 0，215 项域层/发布测试、793 项布局/239 项鼠标/107 项导航/52 项状态筛选断言及全部 MCP 冒烟通过，完整回归日志无发布年龄预检失败。恢复单版本例外后的 frozen-lockfile 预检、类型和准入检查通过；最终 `check:tarball` 干净通过，92 文件、120,037 bytes，SHA256 `5a195a3afaa71b650fdaf59c797aecb566f7fad6e8bac1783cf0f5d9b41b7adf`。

实际 rc.3 agent 目录中 `sync-local` 随启停移除/恢复；本地 MCP 从停用到 active，再到 disposed，场景与诊断正常。fullscreen / inline 均打开真实面板，关闭后仍运行的聊天页备用屏幕状态分别为 true / false，随后均正常退出。实际 tgz 在临时 profile 安装后打开成功，版本来源指向临时解包目录，命令/场景各一份并正常退出；未重做整套信任/启停/卸载人工流程。验收包四类夹具、11 项全部 pending 的模板、生成 JS/shell 语法及四条文档实际行号均已核对；交付用户前再按最终提交生成未启动、未安装的干净夹具。

完整结果见链接 JSON；未做的项目继续列为未验证，不沿用 §23 的旧内核结果冒充 rc.3。常规功能和回归通过不等于完整人工验收，模型请求、HTTP、web/TUI 共存以及目标终端/存储仍按 §4 执行。

### 24.3 需要用户阅读的地址与下一步

**此处原用户整套验收安排已由 2026-11-16 的 D-14 替代，当前分工见 §4；不要求用户阅读 START.txt 或填写 results.json。** agent 可使用验收包复现：脚本会列出四个 launcher、对应临时 profile、实际包版本/摘要及本文具体章节行号。不复用上轮 `/tmp/skill-mcp-acceptance-s6W2uo`：其中虽保留旧提交/模板，但链接的本机宿主与 CLI 已更新，不能当成固定的 0.20.0 / rc.2 环境。

持久文档地址如下，交付回复同时给出可点击链接及当前新包的完整地址：

| 用途 | 文档绝对路径 / 章节 |
| --- | --- |
| 完整验收步骤与预期 | `/home/wqwt/code/dsh-tui-skill-mcp-panel/docs/release-readiness.md` §4 / §4.1 |
| 本轮升级核对、影响与限制 | `/home/wqwt/code/dsh-tui-skill-mcp-panel/docs/release-readiness.md` §24 |
| 遇到已知问题时快速定位 | `/home/wqwt/code/dsh-tui-skill-mcp-panel/docs/release-readiness.md` §11.5 |
| 项目剩余 P0 与推进顺序（参考） | `/home/wqwt/code/dsh-tui-skill-mcp-panel/docs/需求文档.md` §14.1 |

按需求 §14.1，当前版本完整生命周期与本地 HTTP 后续已在 §25 补齐；下一项依 D-14 由 agent 收敛剩余 P0，结合用户实际使用反馈，P1 延后；不把新版本适配当成消除 FR-17 MCP 强制覆盖、元数据或共享分组并发缺口。版本仍 `0.1.0-dev.0`，未打 tag、未发布。本轮只改本仓库及隔离夹具，不改真实用户配置或第三方安装；构建会更新自己的源码链接插件产物。

## 25. 当前版本安装生命周期与真实 HTTP（2026-11-16）

依据 D-14 / 需求 §14.1，由 agent 执行固定流程。宿主 **0.20.1**、DSH **0.2.2-rc.3**、Node **26.3.0**；两个独立临时 home/profile，未改真实用户配置或第三方安装，未发出模型请求。功能移除与文件删除均无；本轮新增 HTTP 夹具/协议探针和两份结构化证据，修改 runtime 的热重载失败判定、CRUD 冒烟及状态文档。

### 25.1 实际 tgz 生命周期与数据保留

[结构化证据](research/evidence/m5-current-install-lifecycle.json)保存实际安装位置、12 个阶段、9 个文件哈希、信任提示和三个正常退出的 TTY。复用 §8 的 `prepare-install-probe.mjs` / `install-probe-state.mjs`，但执行的是当前实际宿主。CLI 真正安装 tgz 到临时 profile，面板及依赖不链接源码；宿主/内核仍复用本机安装，不代表全新 registry 宿主安装。

| 操作 | 实际结果 |
| --- | --- |
| 安装并打开面板 | 真实创建技能分组/备份、删除进回收站、启用本地 MCP、新建 MCP 分组；命令与场景各一份。 |
| 停用 → 再启用 | 停用后命令/场景/loader 注册消失；启用信任确认前仍停用，确认后各恢复一份，保留数据不变。宿主没有独立 CLI enable/disable，使用原生 `/plugin`。 |
| 卸载预览 → 取消 → 确认 | 预览/取消不移除包；确认后 dependency、bundle 与顶层安装链接消失，9 文件逐字节不变。 |
| 卸载后冷启动 | 宿主正常启动，面板命令/场景不存在，`/mcp` 仍有 `mcp-probe（1 个工具）: ping`；卸载管理器不等于停用保存的 MCP。 |
| 重装预览 → 取消 → 确认 | 显示进程内全信任、无沙箱、不会自动更新；安装前来源/包名未知，不能当 Verified。取消后包仍不存在、9 文件不变；确认后各恢复一份注册。 |
| 重装后冷启动与撤销 | 原分组和停用技能仍在；按 u 恢复先前删除的技能，SHA256 与源一致。撤销之后源/清单/视图配置会主动变化，不计入前面的 9 文件不变结论。 |

安装周期的 archive 为 **92 文件 / 120,037 bytes / SHA256 `5a195a3afaa71b650fdaf59c797aecb566f7fad6e8bac1783cf0f5d9b41b7adf`**，是本轮 HTTP 缺陷修复前构建的包；修复不涉及安装/注册/数据保留路径，最终修复包另经 `check:release` 打包/导入校验，不声称整套生命周期已在新摘要上重复。启用取消实际操作过，但没有独立的取消后哈希快照；卸载/安装取消有对应快照。TTY 输出只留必要脱敏摘要，部分普通退出画面被工具截断，结论以观察器/文件检查/退出码为准。自己的 MCP 子进程确认已退出。

### 25.2 真实 HTTP、表达式与冷启动撤销

[结构化证据](research/evidence/m5-current-http-verification.json)将实际 TUI 路径和直接 SDK 协议路径分开。新增 `test/fixtures/mcp-http-server.mjs` 只监听 `127.0.0.1` 随机端口；测试认证头使用公开假值，日志只存匹配布尔值、方法和状态，不存头值/正文。新增 `scripts/mcp-http-probe.mjs` 通过当前 CLI 安装解析实际 MCP SDK，验证缺认证头 401、初始化、工具列表和实际 `ping` 调用；有界超时，结束后关闭自己的服务并清除临时目录。需要已装 dsh，因此不纳入通用 `check:release`。

真实 TUI 在独立 launcher 中设置测试 `PANEL_HTTP_TOKEN`，通过面板 a 新建 `streamable-http`、填回环 URL 和 `X-Panel-Test-Token=${PANEL_HTTP_TOKEN}`，服务实际收到匹配头并返回工具。Enter 修改 URL 的 query 后，新地址重新初始化并列出工具；未修改的 headers 仍是原 `!!js`。d/y 删除后退出整个 TUI，重启再按 u，恢复 YAML 与删除前**逐字节一致**，并重新完成认证连接。patch、屏幕/渲染记录和 dump 均没有解析后的测试值。此路径面板为源码链接编译产物，不能替代 §25.1 的 tgz 安装证据。

### 25.3 新发现的失败恢复误报与修复

**现象。** 将 HTTP URL 改为本机不存在的路径、设置 `failOnStartupError: true` 后，面板正确提示加载失败；随后修正地址，服务已收到新 initialize/tools-list，真实 `/mcp` 已列出 `http-live（1 个工具）: ping`，但面板仍显示旧地址/failed 和“修改失败”。手动刷新可纠正；不能将这种误报当成连接恢复成功的验收。

**溯源与具体位置。** `src/host/manager-runtime.ts` 的 `runMcpMutation` 每 400ms 轮询，宿主 HMR 通常约 2 秒才替换条目；原代码无条件以当前 failed 抛错，读取到了旧失败 fiber，停止轮询。因此问题在观察时序，不在 HTTP 认证或持久写入。同一判断也会让删除失败条目提前报错。

**修改。** 失败判断复用原有 options/fiber/config signature 版本观察：只有观察到条目变更才接受新 failed；删除则等待条目消失。已有 10s 上限、真实新失败提示、写入/备份和权限边界不变。新增 `scripts/mcp-crud-smoke.mjs` 回归先在旧代码复现 `error !== saved`，修复后覆盖旧失败等待、新条目成功、新条目仍失败、失败条目删除与撤销。

**影响与局限。** 修正错误配置时会持续显示“已保存，热加载中”，直到新结果；可减少无谓重试/重启。无法观察版本变化的宿主会在 10s 后提示尚未生效，不能保证所有未来宿主；不通过重试调用去改变 MCP 的连接逻辑。真实 TUI 修复后重复错误地址→failed→正确地址→active/已生效，最后失败条目删除→已生效，均通过。三个 HTTP TTY 退出码 0，HTTP 服务进程已关闭。

可独立复核协议（agent 已执行，用户无需重复）：

```sh
node scripts/mcp-http-probe.mjs
```

预期 JSON `ok:true`、`tools:["ping"]`、`missingHeaderStatus:401`。复核 UI 异常可使用 `prepare-tui-probe.mjs` 新建隔离环境，在其临时 launcher 设置同名假环境变量，另启 `node test/fixtures/mcp-http-server.mjs <自己的临时输出目录>`，按上面的 a/Enter/d/y/u 路径操作；不要把本次已经停止的端口当作永久服务。固定回归由 agent 执行。

最终 `pnpm check:release` 退出码 **0**：215 项域层/发布测试、793 项布局、239 项鼠标、107 项导航、52 项技能状态筛选断言，以及全部交互/MCP 冒烟通过；新失败恢复回归在 120/58 列均通过。实际 CLI HTTP 协议探针退出码 0。最终修复包为 **92 文件 / 120,106 bytes / SHA256 `dc1fae197c149716a53d620c62dc83a3a6e8b914dbca21270744cc7ade2048ec`**；未上传或发布。

### 25.4 当前验收边界与下一项

安装和本地 HTTP 的上述固定流程已补齐，不自动关闭 AC-10/11 的模型请求级同步或整个 AC-12/13/16/18。HTTP 仅覆盖本机 stateless Streamable HTTP 与受控认证头；TLS、OAuth、SSE、代理、断网重连和私有远端未验证，直接 SDK 工具调用不是模型调用。0.19 保留原兼容证据，本轮未伪称旧版本执行过新流程。KI-01～03、共享技能分组并发及 AC-15 按既定决定保留。

本批完成时的下一项为 FR-17 外部变化冲突选择，后续实现与验证见 §26；当前下一项以需求 §14.1 为准。真实模型请求先列有限请求范围与费用/账号条件。P1 延后，不发布、不打 tag，不推动第三方临时补丁。

## 26. MCP 外部修改冲突选择（2026-11-17）

依据需求 FR-17 / §14.1 补齐目标操作的冲突处理，承接 D-10/D-12 的写入边界；不是 P1 连接测试。新增/编辑/启停/受管行删除在遇到外部变化时，提供默认「重新加载（放弃本次操作/草稿）」、「覆盖前备份，重试本次操作」和「取消」；选择重试后必须再次确认。撤销/旧覆盖迁移不复用这条重试路径，原有拒写保护保留。[结构化证据](research/evidence/m5-mcp-conflict-verification.json)记录域层/运行期检查、组件交互和隔离真实 TTY。

### 26.1 原有现象、溯源与具体改动

**现象。** 在面板打开编辑表单后，用另一个编辑器或 web 修改同一 patch；原先确认保存只返回「配置文件已变化，请按 r 重新加载」，草稿没有可选的备份后重试路径。已有行启停和删除也会拒写。安全拒写已经避免静默覆盖，但没有实现 FR-17 要求的选择。

**溯源。** `write.ts` / `crud.ts` 的双层指纹比较会抛 `PatchConflictError`；`ManagerRuntime` 原先只将它变为状态条，没有保留操作意图，也没有准备新预览和交给用户确认的接口。直接取消指纹校验、把旧 YAML 整份写回，都会破坏其他行保真；只刷新后再次调用 toggle 则可能反转最初希望的状态。

| 文件 | 修改及作用 |
| --- | --- |
| 新增 `src/domain/mcp/conflict.ts` | 只读准备最新快照；验证身份/层级/受管边界；把本次修改应用到最新配置。保留真实 `!!js` 标记及普通同形映射，不执行表达式。 |
| 修改 `src/host/manager-runtime.ts` | 冲突操作和草稿只存私有内存，公开状态仅有目标与 token；预览绑定两层指纹、请求和一次确认。重试继续调用原有 CRUD/启停写入器，不增加跳过锁/备份/校验的 force 参数。 |
| 修改 `src/ui/ManagerScene.tsx` | 自绘选择、确认和结果；展示操作方向、serverName/entryId、profile/home 完整路径、字段与备份目录，成功后给具体备份文件路径；关闭场景清除待重试操作，晚到的预览不重新弹出。 |
| 新增两份 `test/domain/mcp-conflict*.test.js` | 合并、保真、备份、再次变化、身份边界、确认复用、跨 profile、刷新/销毁、私有草稿脱敏与最新删除撤销。 |
| 修改 `scripts/mcp-crud-smoke.mjs` | 真实组件执行取消/重新加载/预览取消/再次变化/备份重试与关闭场景后的旧确认拒写。旧 failed 回归用可控制的重载屏障，避免机器繁忙时把已完成重载误当失败。 |
| 修改 README / 需求 / AGENT；新增本文及证据 | 同步使用入口、实际能力和剩余边界。无文件或功能移除，无第三方安装修改。 |

### 26.2 覆盖范围、备份和影响

- 重试始终从最新 profile/home 快照准备，**不恢复整份旧文档**。新增保留最新已有行；删除只删除当前身份一致的受管行，并为其最新内容生成删除清单；启停沿用最初请求的启用/停用状态，只精确编辑 disabled。
- 编辑只应用草稿相对原表单改动的字段，其他字段采用磁盘最新值；env/headers 对普通对象逐键合并，保留外部新加且本次未编辑的键。`!` 在冲突重试中清除的是原草稿明确删除的已知键，不自动删除预览前外部新增的键；确认框明确说明按改动键合并。容器变为不可合并的表达式时拒绝，不求值猜测其内容。
- 冲突预览不写盘、不创建备份。真正提交仍在锁内核对两层指纹、创建并校验最新原文备份，再原子写入；备份失败或确认期间再次变化就停止。结果显示完整备份路径；备份含原始配置，沿用私有目录/0600 文件权限。
- 目标改名/消失、重复 id、非受管编辑/删除、home 控制、disabled 表达式、非法 YAML/标记、其他歧义格式仍不能覆盖。取消/刷新、新操作、重新预览、切换 profile、关闭场景、runtime dispose 都不能沿用旧确认。草稿/准备后的配置不进入公开状态或诊断 dump。
- 保留已有极短的非协作写者竞争窗口：最后比对与 rename 之间无法用单边锁阻止完全不遵守锁的程序。重试也会重启相关 MCP 连接，仍需等待 HMR；不承诺跨文件原子事务。

### 26.3 验证与最短复核入口

新增 **12 项域层/运行期测试**已验证：只覆盖改动字段/键、真实 `!!js` 与普通映射区分、备份精确原文及权限、备份失败不写、profile/home 再变化拒写、身份/只读拒写、同名新增仍拒绝、删除/撤销恢复最新文件、旧确认失效和私有草稿不泄漏。组件回归在 120/58 列执行实际选择与确认，不直接调用组件事件 handler 代替按键。

真实 TTY 使用独立 `/tmp` home/profile，宿主 0.20.1 / DSH 0.2.2-rc.3 / Node 26.3.0，终端 80×24（场景 76×22），实际连接本机 HTTP 夹具：

1. 编辑 URL 前后从另一进程加入字段/注释；确认保存后出现冲突选择，重新加载保留外部原文、放弃草稿。
2. 进入备份预览后再修改文件，旧确认被拒绝；取消确认/重新预览均没有写盘。
3. 重新预览并确认，URL 生效、真实服务收到认证后的 tools/list；最新原文备份逐字节一致，外部新增的 `toolCallTimeoutMs: 7777` 保留。
4. 启停冲突重试后真实行变为停用/disposed；删除冲突重试移除目标，撤销恢复删除前的最新文件原文。两次实际操作都有精确备份。
5. 最终确认框补充 entryId/操作方向后再次打开并取消，显示「操作：启用」及完整目标/路径，文件不变。两个 TTY 正常退出，自己的 HTTP 服务已停止。关闭场景后旧确认失效由最终组件回归覆盖。

以上不请求模型，不写真实用户配置；构建会更新自己的源码链接插件产物。UI/诊断/dump 没有出现测试认证头或草稿敏感值的明文。真实 TTY 的增量输出摘录用于核对操作和文案，不当作完整布局截图；宽窄屏布局由组件回归另行核对。

固定流程已由 agent 执行，用户无需重复。维护者可在仓库执行 `pnpm test:mcp:crud`；需要域层复核时先 `pnpm build`，再 `node --test test/domain/mcp-conflict*.test.js`。预期全部通过。真实复核先运行 `prepare-tui-probe.mjs` 生成隔离环境；打开 `/skill-mcp` → MCP 编辑表单，另一终端只修改该临时 profile patch 的注释 → 保存 → 冲突选择。默认重新加载应不写文件；选择备份后确认应仅应用本次目标操作，结果能定位具体备份。不要对真实用户配置制造测试冲突。

最终 `pnpm check:release` 退出码 **0**：227 项域层/发布测试（含新增 12 项）、793 项布局、239 项鼠标、107 项导航、52 项状态筛选断言及全部 UI/MCP 冒烟通过；120/58 列均通过冲突取消/重新加载/备份/再次变化/关闭场景检查。最终 tarball **95 文件 / 124,301 bytes / SHA256 `f1d9a5496dae838ff385de911909d466519b94de7855139889a1cb992525889a`**，实际打包/解包/导入通过。版本仍 `0.1.0-dev.0`，未打 tag、未发布。

### 26.4 剩余边界与下一项

本批不宣称全部 FR-17、AC-15 或 P0 完成。MCP 撤销不能借目标重试整份还原；后续单行合并与分组异常核对见 §27。旧覆盖迁移仍须重新读取目标并重新确认；当前下一项以需求 §14.1 为准。模型请求级同步及既定 KI-01～03 / web 共存问题保留，P1 延后，不发布、不打 tag。

## 27. MCP 撤销合并与分组边界（2026-11-17）

按 FR-13 / FR-17 / 需求 §14.1，补齐删除后外部变化时的「合并/取消」，并核对分组元数据。新增一份域层测试与[结构化证据](research/evidence/m5-mcp-restore-verification.json)，修改现有 CRUD/受管块 helper、runtime/UI、相关回归和使用/状态文档；无文件或功能删除。版本保持 `0.1.0-dev.0`，不修改真实用户配置或第三方安装。

### 27.1 现象、溯源和具体修改

**撤销现象。** MCP 删除后，只要再追加注释或添加另一台 MCP，u 就会因文件指纹变化而拒绝；原需求要求的合并/取消尚无入口。原 `restoreMcpEntry` 读取整份删除前备份，只有 afterFingerprint/homeFingerprint 一致时才还原，所以拒写是正确保护，直接放开会丢掉删除后的新增内容。

**实现位置。** `src/domain/mcp/managed.ts` 新增单行恢复 helper：在当前受管块中加入一个独立 insert，再用原行文本替换占位行，保留原 `!!js`、未知键、行内注释和 flags。`src/domain/mcp/crud.ts` 新增只读准备/提交计划：先核对清单的身份、removed、offset 和删除后指纹是否与原备份吻合；计划只含路径/摘要/状态，不含配置正文。提交沿用锁、普通文件检查、当前双层指纹、写前备份、原子写，并再次校验撤销清单和源备份。未变化的普通撤销仍精确恢复原文件和原位置；合并是显式独立路径。

`src/host/manager-runtime.ts` 保存一次请求/预览的私有计划，绑定 profile、home 和场景生命周期，并检查 loader 中的同 id/同名冲突。`src/ui/ManagerScene.tsx` 提供默认取消、合并预览、二次确认与结果；确认页显示完整身份、路径、原配置来源、合并前备份目录、恢复后的启用状态及位置可能不同，成功后给具体备份路径。取消、刷新、重新预览、换 profile、关闭场景或销毁 runtime 后，旧确认不能写入。

**分组现象。** 表单打开后 `config.json` 损坏，再改服务器名，原代码会把 `loadPanelDocument` 的空分组回退当成“没有成员需要迁移”，跳过同步却只报成功。新增回归先复现了空 detail 与预期警告不符。修改 `saveMcpForm` 的改名分支：先检查 writable，再判断成员；不可写时保留损坏原文并报告分组同步失败，其他解析警告也不吞掉。服务器配置已经保存，不反向回滚它去覆盖可能存在的后续改动。

另修正恢复成功后记录清理失败的误报：配置已写入时，回收站清理失败返回“配置已恢复”的警告，保留原备份，不把它包装成配置未恢复。尚存记录再次撤销仍受身份/指纹保护，不能重复覆盖。

### 27.2 合并边界与影响

- 只恢复删除记录中那一行的原文，不恢复其他旧行或旧覆盖块。恢复位置是当前受管块中的独立行，可能不同于旧位置，确认页明确告知；若恢复后启用，会重新连接/注册工具。
- 当前 profile/home/运行时已有同 id 或 serverName 时拒绝。原目标另有旧启停/配置覆盖、原行含 YAML 锚点/别名、disabled 不是普通布尔值、YAML/标记损坏、备份或清单不一致时也拒绝；保留当前文件、撤销记录和原备份供手工处理。不会求值表达式猜测别名或配置含义。
- 合并前备份的是**当前最新文件**，原配置来源备份另行保留；文件为 0600，目录沿用私有权限。准备和取消不创建备份，不写当前文件。确认期间 profile/home、清单或源备份变化会停止；最后检查与 rename 间对非协作写者的极短竞争窗口仍保留。
- 分组只按 profile + serverName/entryId 双键匹配。外部改名后不能仅凭 entryId 推断它还是同一台服务器，因此保留旧引用，不自动迁移或清理。删除后合并恢复原身份可自然恢复原分组；删除分组本身或外部手工变更元数据不在撤销范围内。
- patch 与私有分组文件仍是两次写入。有效旧引用在瞬时写失败或进程中断后，不会被自动迁移；当前提供警告/保留数据，不宣称已有持久修复队列或跨文件事务。这一剩余边界单独登记，不因本批完成自动关闭。

### 27.3 验证和复核入口

新增 `test/domain/mcp-restore.test.js`，扩展 `mcp-conflict-runtime.test.js`、`mcp-crud-smoke.mjs` 和 `mcp-groups-smoke.mjs`。相关域层 30 项先行回归全部通过、无跳过，包含原有 CRUD 回归；本批新增 14 项域层/运行期检查。覆盖原行/当前字节保真、CRLF 与空根、权限、同身份/同名/home 冲突、旧覆盖、锚点/别名、非法 YAML/清单、确认后两层/备份/清单变化、备份失败、记录清理失败、确认失效与私有配置损坏。真实组件在 120/58 列验证默认取消、预览取消、再次变化拒写、合并恢复、原分组成员保留和关闭场景后的旧确认拒写。

实际宿主 0.20.1 / DSH 0.2.2-rc.3 / Node 26.3.0，80×24 TTY（场景 76×22），独立 `/tmp` home/profile：

1. 真实面板给 HTTP `restore-live` 建组后删除，组引用保留；退出 TUI。
2. 外部新增另一台停用的 HTTP MCP 与注释，再冷启动同一夹具。
3. u 出现合并/取消，默认取消和取消预览均不写文件；预览后再追加注释，旧确认拒写。
4. 重新预览并确认，被删行逐字节恢复，当前新增 MCP/注释逐字节保留；合并前备份与最新文件一致，权限 0600。分组文件与删除前逐字节一致，g 显示原组「已在组内」。
5. 本机 HTTP 服务重新完成带认证头的初始化和 tools/list，真实 `/mcp` 显示 `restore-live（1 个工具）: ping`。原环境变量表达式与未知字段保持原文；UI/render/dump 未出现解析后的测试认证值。两个 TTY 均正常退出，自己的 HTTP 服务已停止。

固定流程已由 agent 执行，用户无需重复。可选维护复核：仓库内 `pnpm test:mcp:crud` 与 `pnpm test:mcp:groups`；独立域层先 `pnpm build`，再 `node --test test/domain/mcp-restore.test.js test/domain/mcp-conflict-runtime.test.js`，预期全部通过。若要复现 UI，用 `prepare-tui-probe.mjs` 新建隔离环境，删除受管 MCP 后只向该临时 profile patch 追加注释，再按 u；默认取消应不写，合并确认应保留注释并只恢复被删行。不要对真实配置制造测试冲突。

最终 `pnpm check:release` 退出码 **0**：241 项域层/发布测试（新增 14 项，无跳过）、793 项布局、239 项鼠标、107 项导航、52 项筛选断言及全部 UI/MCP 冒烟通过；120/58 列均覆盖合并取消/再次变化/备份/成员保留及关闭场景旧确认。最终 README 更新后另跑 `node scripts/check-tarball.mjs`，实际打包/解包/导入通过：**95 文件 / 127,914 bytes / SHA256 `6c8376931b3d23aeaf44e7d996c4463ccb8f6c991bd5d90d90f5f823547714fc`**。版本仍为 `0.1.0-dev.0`，未上传或发布。

### 27.4 下一项与验收限制

本节登记的分组显式恢复与未匹配查看后续已补齐，现行实现与验证见 §28；当前下一项以需求 §14.1 和 §28.4 为准。以下保留本批交接时的顺序与边界。

按需求 §14.1，下一项核对分组同步中断后的显式恢复、未匹配引用的可见性/保留策略与旧迁移剩余入口，先区分原要求与可选增强，再给出可审阅方案；不自动按 id 猜测迁组或清除旧引用。模型请求级同步、完整 web 共存、KI-01～03 及发布条件仍保留。0.19 保留既有兼容证据，本轮新流程仅在 0.20.1 / rc.3 实测。当前没有跨平台、任意远端凭据/费用、断电原子恢复或全部 FR-17 完成的结论；P1 延后，不打 tag、不发布。

## 28. MCP 分组未匹配引用与显式修复（2026-11-17）

本节承接 §27 的有效旧引用恢复缺口，按需求 §14.1 / D-11 / D-14 补实现与固定验证。证据：[m5-mcp-group-repair-verification.json](research/evidence/m5-mcp-group-repair-verification.json)。仅修复显示元数据；D-10/D-12 的 MCP 写入边界不变，没有新增持久修复队列或自动迁组。

### 28.1 现象、溯源与修改位置

服务器改名保存后，profile patch 和私有 `config.json` 是两次独立提交。如果第二次遇到锁超时、权限故障或进程中断，服务器以新名字运行，分组仍保存旧的 `serverName + entryId`。旧引用没有丢失，但原界面只显示成员数量和当前匹配行，用户难以找到缺失成员，也缺少保留组归属的修复入口。重启后没有持久改名日志；entryId 可能被复用，不能据此证明身份连续或自动迁组。

- `src/domain/mcp/groups.ts`：汇总当前 profile 未匹配双键及所属组；显式修复要求同 entryId、不同名称、旧引用未匹配且目标唯一，替换这些组的引用并去重，不删除其他未匹配引用。
- 新增 `src/domain/mcp/group-repair.ts`：只读检查两层 patch 和私有配置，生成无配置值的预览，提交前重复校验三份文件指纹和组归属。直接检查磁盘定义，独立于 loader 就绪状态；旧身份仍存在于磁盘定义时保守拒绝迁移。
- `src/domain/store.ts`：私有配置锁内重读、完整原文备份与提交前复核；延续保留未知键、异常隐藏记录和其他 profile 数据的写法。备份失败即停，普通元数据操作维持原行为。
- `src/host/manager-runtime.ts`：私有计划和一次性确认，绑定当前 profile/home 路径；重新预览、刷新、其他 MCP/分组写操作、关闭场景或卸载使旧确认失效。公开预览只投影身份和组名，防止整行中的认证配置进入 dump；返回修复前备份路径供结果与诊断查看。
- `src/ui/ManagerScene.tsx`：MCP 分组页 `i` 查看完整成员及匹配状态；当前零行仍可查看。MCP 页 `g` 在有同 entryId 旧引用时增加「修复旧引用…」，旧引用选择默认取消，选定后再次确认。帮助/诊断/底栏同步补入口。

### 28.2 行为、影响与保留边界

1. 先选当前服务器，再选旧名称并确认是同一台改名服务器。确认页列新旧名称、entryId、受影响组、两层只读路径、实际写入的 config.json 和备份目录，明确同 id 仅为候选。已有当前双键会去重；其他旧双键仍保留。
2. 只改当前 profile 的分组元数据，不改两层 YAML、不调用 MCP 热重载、不重连。允许明确归属的已有 profile 服务器作为目标，但其 MCP 编辑/删除能力仍不放宽。home 覆盖、同 id 重复/外来覆盖、同名或缺失目标、非法 YAML/配置、未知配置版本、符号链接 config 等拒绝修复。
3. 提交前完整备份当时的 config.json 原始字节，路径为 `<panelHome>/backups/mcp-group-repair/<time>-<uuid>/config.json`，备份文件 0600、批次目录 0700；目标配置原权限保留。其他 profile 和未知字段作为数据保留，JSON 格式可能被正常重排。备份含整份私有配置，应按私有文件保存；不自动清理。
4. 预览/取消不写配置、不创建备份。确认期间 profile/home/config 任一内容变化即拒绝；旧确认不能重复使用。非协作外部写者在最后检查与 rename 之间仍存在极短竞争窗口，不宣称跨文件事务或断电保证。
5. 未匹配只是“当前列表未匹配”，不能据此断言服务器已经删除；loader 未就绪也可能影响可见匹配。列表查看不触发清理。修复还要求磁盘旧身份不存在；可能被覆盖的旧定义宁可保留供人工处理。
6. 人工确认错误仍可能把分组归属交给复用 id 的另一台服务器，这是需要确认身份的原因。已迁移的组引用不会在以后恢复旧身份时自动归回；可重新手工调整成员，或核对备份后恢复所需元数据。不要用整份旧 config 覆盖后续其他设置。不存在自动身份推断、删除旧引用、持久队列或原子双文件提交的承诺。

### 28.3 验证与使用入口

新增 `test/domain/mcp-group-repair.test.js`，扩展 `mcp-conflict-runtime.test.js`、`mcp-groups-smoke.mjs`；本批新增 9 项域层/运行时测试。先行相关 15 项均通过，无跳过。覆盖双键去重/多组归属/profile 隔离、原文备份与私有权限、未知/异常数据保留、取消无写入、三份文件变化、重复/覆盖/缺失目标、非法 YAML/JSON/UTF-8/版本/链接、备份失败/不可写目录、请求替换/场景关闭/刷新/切换 profile/处置失效、公开视图与私有计划隔离及敏感值不入 dump。120/58 列真实组件验证了旧引用查看、默认取消、二次取消、过期拒绝、备份修复和零当前行查看。

实际宿主 0.20.1 / DSH 0.2.2-rc.3 / Node 26.3.0，80×24 TTY（场景 76×22），独立 `/tmp` home/profile：

1. 初始 HTTP `repair-old` 已连接、已有 `Repair Tools` 归属；在私有 config 写锁上制造竞争，真实表单将服务器改为 `repair-current`。
2. 服务器保存并完成热加载；分组等待约 5s 超时，面板明确报告“服务器配置已保存，但分组更名同步失败”，旧双键保持。移除自己的测试锁后正常退出。
3. 冷启动同一环境：新名字已连接但未归组。分组页 i 显示旧名称、entryId 和“未匹配（已保留）”，未自动迁组。
4. g 的旧引用选择默认取消；二次预览取消后，profile/home/config 三份文件字节不变。预览后向私有配置追加空白，旧确认拒绝且外部改动保持。
5. 再次预览确认，只将 Tools 归属迁到当前双键；完整备份与修复前 config 字节一致，0600。两层 YAML 字节不变，HTTP initialize 次数在修复前后均为 3，证明本次元数据修复没有触发连接重建。
6. g 显示“已在组内”，分组 i 显示未匹配 0；原生 `/mcp` 显示 `repair-current（1 个工具）: ping`。两个 TTY 均退出码 0，自建 HTTP 服务已停止。

这些固定测试由 agent 完成，无需用户重走清单。日常使用遇到成员异常时，`/skill-mcp` → 分组页 → `t` 切换 MCP → 选组按 `i` 查看；若确认是同 id 改名，再到 MCP 页选当前服务器 → `g` → 修复旧引用 → 选择旧名称 → 查看确认并按 y。预期只更新归属并显示具体备份路径；不能确认身份时取消保留。维护复核命令：`pnpm test:mcp:groups`；域层先 `pnpm build`，再 `node --test test/domain/mcp-group-repair.test.js test/domain/mcp-conflict-runtime.test.js`。

最终 `pnpm check:release` 退出码 **0**：250 项域层/发布测试（本批新增 9 项，无跳过）、793 项布局、239 项鼠标、107 项导航、52 项筛选断言，以及全部 UI/runtime/MCP 冒烟通过。README 更新后另跑实际打包/解包/入口导入：**98 文件 / 132,654 bytes / SHA256 `0cc59f1a209ed3dfe3ba95204811f9d10e7b8c0030f8f3ab2ccc1db487c4227f`**。新模块的编译输出纳入包；源码测试、探针、临时配置和日志不入包。未上传或发布。

### 28.4 下一项与验收限制

本节登记的旧启停迁移冲突交互后续已补齐，见 §29；当前下一项以需求 §14.1 / §29.4 为准。以下保留本批交接记录。

下一项按需求 §14.1 / FR-17 核对旧启停覆盖迁移剩余的外部变化交互，补重新加载/取消与快照保护回归；不把安全拒绝写入等同于原要求全部完成。模型请求级同步、完整 web 共存、KI-01～03 与发布前提仍保留。0.19 保留既有兼容证据，本批新流程只在 0.20.1 / rc.3 实测；不声称任意远端认证/TLS、跨平台、模型请求或断电恢复已覆盖。P1 延后，开发版本仍为 `0.1.0-dev.0`，未打 tag、未发布。

## 29. 旧 MCP 启停迁移的冲突交互（2026-11-17）

本节承接 §28.4 / 需求 §14.1 的下一项，补 FR-10/D-12 旧覆盖迁移在 FR-17 下的冲突选择；不扩大现有行配置编辑、home 写入或 P1 范围。证据：[m5-mcp-migration-conflict-verification.json](research/evidence/m5-mcp-migration-conflict-verification.json)。

### 29.1 现象、溯源与修改位置

MCP 页 `m` 确认后若 profile/home 文件已变化，原 `migrateMcpToggles` 会安全拒写，但只在底部显示失败，没有与其他 MCP 操作一致的「重新加载 / 覆盖前备份 / 取消」入口。用户需要自行猜测刷新、重新检查并再按 m。若简单把旧快照换成最新哈希直接重试，期间新增的旧覆盖可能被自动纳入整批，保存的启停状态或目标名称也可能变化；旧确认便会处理用户没有审阅的内容。

本批修改位置：

- `src/domain/mcp/write.ts`：新增迁移目标元数据类型及 `buildMcpMigration`；先复用原定点 disabled 编辑/旧块清理的整批校验，再比对原批次的 entryId、serverName 和保存的 disabled。写操作继续共享 profile 锁、备份和两层快照保护；没有绕过校验的 force 开关。
- `src/domain/mcp/conflict.ts`：把迁移纳入现有冲突意图/只读预览，重新读取文件但保持已审阅的目标集合与状态；仅更新快照基线。预览不包含 MCP 配置值、完整 YAML 或认证信息。
- `src/host/manager-runtime.ts`：捕获正常确认的路径/指纹/精简目标列表，冲突后复用一次性请求及预览 token；重试仍经过普通迁移写入口。新增独立的 `lastMigration`（saved/conflict/error、数量、备份路径），不冒用单台服务器的“已生效”结果。
- `src/ui/ManagerScene.tsx`：m 确认页显示逐项名称、entryId、保存状态及两层路径。冲突默认重新加载，另可取消或备份重试；重试页明确原批次和变化时的限制。正常迁移/重试结果与诊断显示具体备份路径，并说明保存不代表连接就绪、热加载可能重建连接。
- 新增 `test/domain/mcp-migration-conflict.test.js`；扩展 `mcp-conflict-runtime.test.js` 与 `scripts/mcp-crud-smoke.mjs`，覆盖批次语义保护、备份、生命周期及实际组件流程。未删除文件或移除已有功能。

### 29.2 行为、影响与拒写边界

1. 确认期间文件变化时默认「重新加载」：只刷新显示与快照，放弃原请求，不自动迁移。取消也保留磁盘原文和旧覆盖。重新按 m 时展示当前整批内容，需要重新确认。
2. 「覆盖前备份」只允许重试原批次：entryId、serverName、保存的 disabled 全部相同才可预览。其他字段或无关行/注释可以变化，重试时保留这些最新内容；仍只写目标定义的普通布尔 disabled 并移除本插件对应旧覆盖，不还原旧文件。
3. 新增/移除旧覆盖、目标改名或保存状态变化时，拒绝原批次重试，提示重新加载、重新确认整批；不会猜测新目标或替用户选择新状态。目标定义缺失/重复、外来覆盖、home 控制、表达式/别名或不支持的 YAML 格式继续整批拒写；任一目标有问题，其他目标也不先写入。
4. 备份是最新完整 profile 原文，0600；原配置权限保持。预览和取消不写文件、不创建备份。备份失败或确认期间两层文件再次变化时停止；再次变化可出现新的冲突请求，旧确认不可重复提交。
5. 请求仍绑定当前 profile/home、操作和最新预览；取消、刷新、换 profile、替换请求、关闭场景或处置后，原冲突确认无效。公开预览中的目标列表与私有意图分离，修改显示对象不能改变实际迁移状态。
6. 不修改 home 或分组元数据。迁移保留已保存的有效启停状态，但宿主热加载可能重建连接；结果只说配置已保存，连接是否就绪需观察实际运行时。诊断中的最近迁移与备份路径只保留在当前运行期，实际备份文件继续保留。
7. 原有非协作写者在最终校验与 rename 之间的极短竞争窗口仍存在。没有跨进程、断电或多个文件原子事务保证；原文件备份也不会自动清理。

### 29.3 验证与使用入口

完整回归首轮在技能导航的删除后撤销断言失败（64 列），独立复核在 90 列出现同类失败。原测试只等文件消失就发 u，而运行时还可能在清理/更新清单/刷新；`withBusy` 会拒绝此时的新操作。`scripts/skill-navigation-smoke.mjs` 改为同时等待文件结果和 `busy=false` 后再执行后续动作，撤销后也等操作结束；保留原有恢复内容断言，不增加任意延时、不修改技能产品逻辑。首轮失败没有记作通过，最终完整复跑另行记录。

本批新增 8 项域层/运行期测试（5 项迁移冲突域层、3 项运行期）；相关 28 项先行回归全部通过，无跳过。覆盖原批次双状态、未知字段/`!!js` 保留、精确备份/权限、批次增减、状态变化、改名、重复/缺失/home/外来覆盖、非法 YAML/表达式、确认后两层变化、备份失败、原批次已消费后的拒绝、预览替换/取消/刷新/profile 切换/卸载失效、公开预览与私有意图隔离、敏感配置不入 dump。120/58 列真实组件覆盖初次取消、冲突取消、默认重新加载、二次预览取消、再次变化拒写、最新备份重试以及实际场景关闭后拒绝旧确认。

实际宿主 0.20.1 / DSH 0.2.2-rc.3 / Node 26.3.0，80×24 TTY（场景 76×22），独立 `/tmp` home/profile 和本地 HTTP MCP：

1. 原定义与旧覆盖状态相反：`migration-active` 定义停用/旧覆盖启用，`migration-off` 定义启用/旧覆盖停用。面板实际观察 1 启用、1 停用，启用行 active；已有两个分组成员。
2. m 确认页打开后外部追加注释，确认出现三项冲突选择；取消和默认重新加载均不改文件，也不移除旧覆盖。
3. 备份重试预览列出原两项身份与保存状态；取消后文件不变。外部改变一项旧覆盖的保存状态，重试明确拒绝并要求重新确认整批，保留外部文件。为继续测试，仅将自己的临时夹具恢复到前一状态。
4. 再次预览后追加注释，旧确认拒写并出现新的冲突请求。重新预览确认后，旧覆盖全部移除；定义分别为启用/停用。文件等于对最新原文执行定点迁移的结果，未知字段、原 `!!js` 与外部注释均保留；备份与迁移前最新原文逐字节一致，0600。home 和私有 config.json 字节不变。
5. 刷新后原生 `/mcp` 只列 `migration-active（1 个工具）: ping`。正常退出、冷启动：仍为 1 启用/1 停用、旧覆盖 0，按 m 提示无待迁移配置；原生 `/mcp` 仍只有启用行的 ping。冷启动未改 profile 文件；两个 TTY 均退出码 0，自建 HTTP 服务已停止。未发出模型请求。

固定回归由 agent 完成，用户无需重走。日常遇到该情况时：`/skill-mcp` → MCP 页 → `m` 查看整批 → 确认；若提示文件变化，直接 Enter 默认重新加载后再次 m 检查，或在确认原目标/状态应保留时选择备份重试。预期不会自动加入新目标，成功显示具体备份路径；不能确认当前整批状态时取消。不要在真实配置中制造测试冲突。

维护命令：`pnpm test:mcp:crud`（120/58 列实际组件）；独立域层先 `pnpm build`，再 `node --test test/domain/mcp-migration-conflict.test.js test/domain/mcp-conflict-runtime.test.js test/domain/mcp-write.test.js`。构建前先退出真实 TUI 探针。

最终串行 `pnpm check:release` 退出码 **0**：258 项域层/发布测试（本批新增 8 项、无跳过）、793 项布局、239 项鼠标、107 项导航、52 项筛选断言以及全部 UI/runtime/MCP 冒烟通过，120/58 列包含普通迁移结果、冲突重试与关闭场景保护。另有一次并行独立补测在既有 fake HMR 的 7s 删除等待中超时，原因未单独定论；最终串行完整复跑未复现，未放宽超时，原失败记录保留在证据中。真实 TTY 结果另列，不以 fake loader 代替实际连接证据。

实际打包/解包/入口导入通过：**98 文件 / 134,387 bytes / SHA256 `c13a4158bde06a6ac28fd08e929697568efc32c0cc29bde4a68e6bc32041234c`**。README 已纳入本次产物，测试、探针及临时配置不入包。未上传或发布。

### 29.4 下一项与验收限制

下一项按需求 §14.1 / D-14 核对模型请求级技能同步：先检查能否用隔离的本地模型端点观察实际请求，验证启停后的 catalog 更新、同名回退及下一回合生效，避免依赖用户私有凭据或费用。实际请求管线证据与远端模型效果须分开；尚未验证前不把 AC-9～13 等剩余验收标为完成。完整 web 共存、KI-01～03 和发布条件继续保留。0.19 保留既有兼容线，本批新交互只在 0.20.1 / rc.3 实测；不推送第三方补丁、不打 tag、不发布 npm，版本仍为 `0.1.0-dev.0`。

## 30 技能目录进入下一轮模型请求（2026-11-18）

§10 已验证实际 agent 的技能目录和原生菜单。本次进一步观察 DSH 实际发出的 Messages 请求。宿主 0.20.1、内核 rc.3、Node 26.3.0，使用独立临时 profile、home 和 Git 工作区。同一 TTY 会话连续发送五个不同的测试提示。模型端点绑定 127.0.0.1 随机端口，启动器使用白名单环境及夹具 API key，服务端返回固定的流式文本。验证期间没有使用付费模型。

| 回合 | 回合之间的夹具操作 | 当轮发出的最新技能目录 |
| --- | --- | --- |
| 1 | 初始 | 有 sync-flat，sync-shared 为 Workspace winner |
| 2 | 通过面板实际使用的 toggleSkill 停用工作区的平铺技能和同名技能 | sync-flat 消失，sync-shared 为 Global fallback |
| 3 | 用相同写入口重新启用两项 | sync-flat 恢复，sync-shared 恢复为 Workspace winner |
| 4 | 在工作区技能目录写入新的平铺文件 | 新增 sync-added |
| 5 | 把这个夹具文件移出发现目录 | sync-added 消失，其他夹具项保持 |

逐轮核对最后一条用户消息内的完整 available_skills、回合标识、之前的固定回复和请求中的 skill 工具。每轮均包含允许模型调用的 sync-model-only，人类专用、非法和隐藏技能均未进入目录。第二轮起请求仍携带先前对话；搜索整个请求会把历史目录误认为当前列表。共收到六次 POST，其中一次没有 skill 工具且没有目录，未计作技能验收回合。TTY 正常退出，临时端点已停止。逐轮目录及请求指纹见[脱敏证据](research/evidence/m5-skill-model-request-sync.json)。

本次覆盖 AC-10 的下一轮请求目录。启停通过产品写入口执行，新增与移除直接操作夹具文件；这里观察的是两次操作之间已经生效的 watcher 更新，未测最短传播时间。固定响应未执行 skill 工具，也无法评价远端模型是否会主动选择技能。本轮只更新验收记录，沿用 §29 的产品构建。下一项沿用隔离本地端点验证 AC-11，检查同一会话中启停 MCP 后，实际请求的 tools 是否出现和移除对应工具。KI-01～03、完整 web 共存及发布条件仍按原记录。

## 31 MCP 工具进入下一轮模型请求（2026-11-19）

0.20.1 / rc.3 / Node 26.3.0，同一隔离 fullscreen TTY，四轮请求均发往本地 Messages 流式端点。初始请求没有目标工具。在临时 profile 热新增使用仓库 stdio 夹具的 ac11-stdio 后，下一轮顶层 tools 出现 mcp__ac11-stdio__ping。用产品 saveMcpToggle 写入口停用、重新启用后，后两轮分别移除、恢复该工具。两次写入均生成备份，无需重启。未执行工具调用，未测试冷启动，KI-03 继续保留。

[逐轮请求证据](research/evidence/m5-mcp-model-request-sync.json)保留轮次、工具计数、目标名称和请求摘要。实际五次 POST 中排除一次无 tools 的辅助请求。初检错误假设最后一条消息一定是 user；实际 MCP 变化会追加 system 消息。改为按最后一条 user 及累计用户回合数匹配，再对同一份原始请求核对顶层 tools，四轮断言通过。

## 32 当前版本固定验收矩阵（2026-11-19）

环境为 TUI 0.20.1、DSH rc.3、Node 26.3.0。下列真机操作均使用独立临时 profile、home 和项目。[脱敏结果](research/evidence/m5-p0-fixed-matrix.json)

| 项目 | 本次实测及证据 |
| --- | --- |
| AC-12 stdio | 在真实面板启用、停用、再次启用、再次停用。env 里的 JS 表达式引用临时环境变量，子进程对自己实际收到的值计算摘要。两次启用期间共启动四个子进程，全部匹配。忽略目标 disabled 行后，最终配置与初始文件逐字节相同。原始终端输出、render.txt、dump.json 和宿主 restart.log 均未出现测试值。HTTP 表单保存、认证以及冷启动另见 §25。 |
| AC-14 三种宽度 × 两种聊天模式 | 六个独立 TTY 在 60、82、116 列终端启动，场景宽分别为 56、78、112。每次核对单栏/双栏/三栏，进入详情、返回列表、打开添加表单并取消、打开删除确认并取消，三份技能文件与共享分组文件哈希保持一致；关闭面板后核对聊天模式，六个进程退出码均为 0。临界列、SGR 鼠标、中文与 emoji 折行及空态的组件验证另见 §22。本矩阵没有测试物理终端字体。 |
| FR-8、FR-17 共享分组 | 用已装 web 2.3.7 API 复验顺序修改、拒绝 TUI 过期写入、刷新重试和逐字节备份。在独立夹具也再次复现逆序风险：web 最后写回旧快照可覆盖 TUI 刚加入的成员。AC-15 仍未通过。 |
| AC-16、AC-18 声明与准入 | 对照 MCP 宽/窄页作用域提示、帮助的 MCP 只读与无工作区说明、README 限制表，语义一致。A–G 自查见 §3；实际安装、启用前的宿主信任提示和停用/卸载见 §25。 |

校正了两处测量假设。首次 inline 探针用“曾进入备用屏幕”判断聊天模式，面板本身也会切换屏幕，导致误判。最终六组都在返回聊天页后采样。stdio 首轮假设一次启用只会启动一个子进程，随后又假设往返后 disabled 行位置固定；实测均不成立。最终检查每个子进程的值、两轮终态和所有非目标字节，不要求子进程数量或 YAML 键顺序固定。

### 32.1 新发现的 FR-15 批量启停缺口

116 列 fullscreen 临时夹具，列表按 v、↓、v 标记两个技能，然后按空格。面板直接报告“已切换 2 个技能”，写入期间没有确认帧。ManagerScene.runToggle 直接调用 runtime.toggleSkills 并清除标记，运行时逐项修改，成功只显示总数，失败只显示前三项。现有冒烟中名为 batch toggle 的用例只标记了一个技能，未覆盖两个实际目标。影响是误按空格可同时改变多个实例，部分失败时也难以逐项核对。下一步按 FR-15 补多目标预览与取消、逐项结果和进度，复验键盘/鼠标与部分失败；单项操作保留原快捷路径。批量删除已有确认，仍需核对逐项进度和结果。P1 整组操作继续延期。

## 33 多目标技能启停与删除结果（2026-11-19）

§32.1 的两个目标可以在同一临时工作区稳定复现问题。原先 ManagerScene 的键盘与鼠标启停入口直接调用 toggleSkills，只有删除使用确认页。运行时只报告成功数量、最多三条启停错误，删除结果只展开首条失败。用户既无法在写入前核对整批启停方向，也可能看不到后面的失败项。

本次改动集中于三个位置。

- `src/ui/ManagerScene.tsx` 按过滤后的实际目标数量决定是否弹出批量启停确认。每项列出名称、预期方向或不可切换原因类别及完整文件路径。取消保留标记。批量删除沿用逐项目标确认；两种操作完成后均可在可滚动结果页核对每项的状态和路径。
- `src/host/manager-runtime.ts` 在开始处理每项时报告序号、总数和名称，完成后返回逐项结果。一个文件发生变化或不可写时，保留其他项已成功的结果。单项启停仍用空格直接操作；忙碌或旧工作区拒写时保留已有状态提示。
- `src/domain/skills/write.ts` 的删除循环提供可选进度回调，各项仍在同一回收站批次内处理；清单更新与清理的警告随逐项结果显示。确认后关闭面板不会中止已开始的批次。整组动作和中途停止按原计划留在 P1。

116 列真实 TUI，选中工作区和全局两个同名 layout-alpha，取消启停后两个来源及对照文件的字节摘要不变、两项仍标记。再次确认后两项均停用，结果页可见，退出码 0。独立组件回归用不同名的两项，在确认框打开期间外部更换第二项的 frontmatter 名称；启停和删除均分别报告首项成功、第二项失败，外部文件保持原文，删除后撤销恢复首项。真实运行时订阅捕获到两个进度序号。鼠标冒烟覆盖点击启停、取消与再确认。固定回归入口为 `pnpm test:ui:interaction` 和 `pnpm test:ui:mouse`。

### 33.1 已有会话中的命令审计

FR-1 要求打开场景不产生会话事件。隔离 TUI 先向本地模型端点发送一个测试回合，在会话文件出现固定回复后记录其内容。在同一已有会话连续两次打开面板、查看帮助、切换页签并关闭，分别对照解压后的 session.v4.jsonl.zstd 及收到的模型请求。原有记录完整保留，随后新增四行，依次为 command/run、command/done、command/run、command/done；没有新增用户/助手消息或模型请求。

根因在 DSH rc.3 的 dsh-commands/src/index.ts：命令服务在运行插件 handler 前写 run，在 handler 结束后写 done。公开 CommandDefinition.recordInput 只控制 run 的参数记录。插件成功返回空文本仍会留下这两条事件。用户可见的聊天消息与底层命令审计有不同的验收结果；当前原文的“零会话事件”未通过。未改动真实宿主或清理会话记录。

§33 修改后完整 `pnpm check:release` 退出 0，258 项域层/发布测试、793 项布局、242 项鼠标、107 项导航和 52 项筛选断言及全部交互/MCP 冒烟通过。实际打包检查为 98 文件、135011 字节，SHA256 `4fc76512d2f61b168b27f67c172005d6f4825ef3d5d3d1679ad6b9106b886605`。在独立 profile 安装同一摘要的 tgz，沿用 dst 的 NODE_ENV=production，实际打开和关闭面板，CLI 卸载后重启无面板命令或场景，两次正常退出。

补测直接运行 dsh CLI 并清空 NODE_ENV：安装该包时出现空白屏，命令和场景已注册、宿主日志为 UI mounted，但未进入备用屏幕；移除测试观察插件后仍复现。同一夹具卸载面板后清空 NODE_ENV 可正常显示。dst 自身启动器会设置 production。需继续核对面板入口静态加载宿主 JSX runtime 的时序，在独立包内验证修复再判定。当前未修改宿主。

## 34 打包后的直接启动与命令审计（2026-11-19）

**空白屏。** 在隔离 profile 中安装 §33 的 tgz，清空 NODE_ENV 后直接运行 DSH CLI，命令和场景注册成功，屏幕却始终空白。移除观察插件仍复现；卸载面板或在相同条件下设置 NODE_ENV=production 均可正常进入聊天。平时使用的 dst 入口会先选择 React 模式，因此只跑 dst 容易漏检。

原产物在发现 Cordis 插件时就从 ManagerScene.js 导入宿主 JSX runtime；宿主的该入口转导出 react/jsx-runtime，会触发 React 模块初始化。宿主需要在首次加载 React 前选择运行模式。修复只改变 ManagerScene.tsx 的 JSX 编译方式，生成的元素直接调用场景参数中的宿主 React.createElement，保持同一 React 实例，消除发现阶段的导入。真实安装包在无 NODE_ENV 下直接启动、进入面板、关闭、重开均通过。解包导入检查现在也拦截发现阶段对 React、reconciler 或宿主 JSX runtime 的意外加载。

**FR-1 决策 D-15。** 用户接受已有会话中每次打开面板产生的一对宿主 command/run 与 command/done。注册无参数命令时设置 recordInput=false。用同一最终 tgz 在独立 home/profile 启动并向本地端点发一轮测试消息，再连续两次进入面板，分别使用普通命令和带夹具标记参数的命令。解压会话记录后验证旧字节完整保留，新增四个事件按调用编号配对，两次均成功，无 args 字段、无夹具参数、无新增聊天消息。模型端点请求记录逐字节不变。宿主自身输入历史中仍出现完整夹具命令；关闭审计参数不会删除历史，也不会清除过去的记录。

最终测试 tgz 用 production 环境冷启动同样能打开面板；CLI 卸载后再次冷启动，命令与场景均已消失，两次退出码均为 0。包为 98 文件、135261 字节；未发布。[版本、包摘要、会话前缀指纹及安装状态](research/evidence/m5-command-audit-and-boot.json)

**下一处验收差异。** FR-9 要求解析磁盘定义并与 loader 交叉检查。用一条合法的 profile MCP 定义、空 home 和空 loader 输入 buildMcpRows，可解析定义 1 条，实际显示 0 条。目前列表只遍历 loaderRows，故 HMR 未出现条目或服务不可读时会漏掉已保存的行。后续需核对磁盘与运行状态的展示、覆盖与重复身份、loader 不可读时的删除完成判定，再作回归。AC-15 和 KI-01～03 保持原处置。

## 35 MCP 磁盘定义与运行状态（2026-11-19）

启动或热重载期间，配置已写入而 loader 尚未返回该条目时，旧列表会漏行，持久分组也会暂时显示成员未匹配。删除后若此时读取 loader 失败，原先还有机会误报已生效。最小复现是一个带 id 的合法 profile 定义、空 home 和空 loader，解析得到一条，旧列表得到零条。

`src/domain/mcp/patch.ts` 现在按 id 合并两层磁盘定义和运行条目。磁盘中的明确布尔值显示为“配置启用（未观察）”或“配置停用（未观察）”。表达式、无法识别的值及身份歧义可显示“状态未知”，保留只读保护。无 id 的定义无法可靠关联，会在诊断中提示。只有同一 id 同时出现在两层才提示 home 覆盖。宿主返回条目后同一行显示运行状态。分组和筛选沿用这一行的身份。

`src/host/manager-runtime.ts` 区分读取到了空列表和未能读取列表。后者可以展示已有配置，却无法确认删除或重载成功。新回归让 loader 在删除后不可读，经过实际十秒等待仍只报告已保存；恢复读取并确认条目消失后才报告已生效。

隔离真实 TUI 0.20.1 / rc.3 在同一进程内搜索一个尚不存在的测试名称，随后从外部向临时 profile 写入停用的 stdio 定义并立即刷新。112×30 场景先显示唯一一条“配置停用（未观察）”，热重载后同一条变为“停用”，正常退出。域层覆盖重复身份、表达式、非法值和 home 层；组件覆盖窄/宽屏的加载前后去重、分组匹配和真正没有配置时的未匹配引用。


**同一包跨版本复验。** 此次打包 98 文件、136164 字节，SHA256 为 `3fb9206c296c1259240e3ef8366e34c204bcd98d768163a58f4a7a9825111974`。在 TUI 0.20.1 / DSH rc.3 及 TUI 0.19.0 / DSH rc.1 两个隔离 profile 内各用 CLI 安装，真实终端确认命令/场景注册、打开技能页、关闭并正常退出。各自卸载后冷启动，命令和场景均已消失，两次卸载后启动均正常退出。旧线使用临时下载的精确版本；其 npm 安装缺失 peer 依赖，补入对应公开包后才完成本次验证。旧线本轮覆盖包生命周期；命令审计逐事件证据对应 §34 的 rc.3。

同一工作树复测 1000 个技能，58/120 列各三次。首次显示最慢 979.4 ms，重开最慢 43.3 ms，168 次逐键搜索最慢 30.5 ms。测量沿用 §22 的宿主组件、临时 ext4 目录和系统缓存口径；测试期间另有冒烟进程运行。首次显示已接近本机 1 秒门槛。[两条宿主线的包摘要、冷启动结果及性能样本摘要](research/evidence/m5-mcp-disk-rows.json)

**AC-7 的剩余差异。** 在 rc.3 的 dsh-plugin-manager 中，setPluginEnabled 在重载前调用 writePluginEnabled。后者读取并序列化整份 YAML，遇到 insert 内定义可能追加顶层覆盖。这个入口涉及持久写入，并且普通 Promise 超时无法撤销后台写入。FR-10 原文的可选加速与 D-12 的精确字段写入在这里存在冲突。当前产品只执行面板的精确写入；loader 观察到生效或失败时已有对应提示，超时仍保留不确定性。后续应单独验证写入后收到明确覆盖或重启信号时的反馈。

最终串行 `pnpm check:release` 退出 0。260 项域层/发布测试全部通过，另通过 793 项布局、242 项鼠标、107 项导航、52 项技能筛选断言及 120/58 列的 MCP 编辑和分组冒烟。真实 TTY 与安装包验证另见上文。

## 36 技能空列表与目录读取错误（2026-11-19）

FR-18 要求用户能从空列表判断下一步。原先发现根不存在、没有目录读取权限和可读目录中没有技能都会显示“没有任何技能”。尤其在根的上级目录缺少访问权限时，扫描前的 stat 失败还会把该根标成“缺失”。按添加操作不能解决这个问题。

`src/domain/skills/discovery.ts` 改为直接枚举每个根。ENOENT 表示路径缺失，EACCES / EPERM 记录为权限问题，其他读取失败（如路径被普通文件占用）保留原因和路径。其他可读根照常扫描。`ManagerScene.tsx` 按当前作用域提示目录缺失、无权限或读取失败，并指向诊断页与刷新键。可读空目录仍提示添加；当前作用域已有技能而过滤后列表为空时，仍显示对应筛选提示。

隔离 TUI 0.20.1 / DSH rc.3，普通 Linux 用户，60 列终端、56×30 场景。在同一工作区先把技能根权限改为 000，按 r 实际终端显示“无权限读取”；恢复权限并移走目录，显示“技能根目录不存在”；新建空目录后显示“没有任何技能”；移回原目录后恢复显示 probe-skill，技能文件 SHA256 与操作前相同。进程正常退出。域层另覆盖根被普通文件占用、一个根不可读时仍能发现其他来源。权限实验只用了临时目录。

**AC-13 同会话复验。** 在第二个隔离 profile 中用同一版真实 TUI 删除工作区技能，确认源文件消失，按 u 后逐字节比对原文件。再切到 MCP 页搜索一条停用的受管 stdio 定义，确认删除后 YAML 中目标已消失且面板观察到生效；按 u 后整个 profile YAML 逐字节恢复，条目回到列表并观察到生效。home YAML 始终与原始内容一致，进程正常退出。跨重启及恢复连接另见 §25，外部变化后的恢复见 §27。[两次终端验证与 SHA256](research/evidence/m5-skill-empty-and-undo.json)

### 36.1 MCP 配置解析错误的定位入口

在同一窄屏夹具中，用含测试标记的不完整 YAML 替换临时 profile 文件。修复前，MCP 页已能显示解析错误；但诊断页将长路径截断，找不到完整原文地址，也没有常设的 MCP 备份目录。两层都未读到行时，页面还会建议新增。用户难以区分配置损坏和真正的空列表。

现在 MCP 错误行标明按 4 查看路径。当前没有可显示的行且读取报错时，页面提示检查文件、修复后刷新。诊断页按终端宽度折行显示 profile、home 原文件及写前备份目录，同时保留解析器的错误类别。技能发现根的完整路径也可在同页查看。这里仅显示备份存放位置，文件是否已有备份取决于此前是否发生过写入。

分别破坏临时 profile、home 后，在真实 TUI 中刷新、切换诊断页、修复并再次刷新。两次都保留损坏文件原文，面板诊断中没有测试标记；恢复后均重新显示三条已知 MCP 行并正常退出。另在 home 损坏且 profile 自身合法时，实际按空格启用 profile 行，面板提示 YAML 非法，两层原文件字节都未变化。对 profile 实验的实际终端输出逐页回放，确认三条完整路径在 56×30 场景中均能读全。这里仅核对面板界面，宿主自身的错误日志另有记录策略。

**从干净检出复验。** 在无本地技能夹具的独立检出中，旧 `ui-render-smoke.mjs` 扫描运行者的工作区和全局目录，缺少 alpha、beta 就报错，还硬编码了一个本机安装的全局技能名。现在冒烟自行创建临时工作区、全局和 bundled 路径，生成两项工作区技能与一项全局技能，用相同断言验证来源和宽窄屏，退出时清理。干净检出与日常工作树均通过该冒烟。运行者原有技能不会进入测试输出。

**安装包复核。** 在 0.19.0 / rc.1 与 0.20.1 / rc.3 分别用 CLI 安装最终产品代码的 tgz，打开/关闭面板、卸载、重新冷启动，命令/场景均按预期消失。两个包的 98 个文件内容逐一相同；独立检出的四个顶层文件模式为 0644，日常工作树为 0600，因此这次的两个归档摘要不同。1000 技能夹具本机复测最慢首次显示 975 ms，重开 42 ms，168 次逐键搜索最慢 45 ms。口径与限制见 §22，两个摘要及性能摘要见本节证据。

最终在独立检出以同一产品代码和三份更新后的冒烟脚本串行运行 `pnpm check:release`，退出码 0。261 项域层/发布测试无失败或跳过，833 项布局、242 项鼠标、107 项导航、52 项技能筛选断言及宽窄屏 MCP 冒烟全部通过。此前一次并行补测在 90×24 未观察到非法参数输入框；同尺寸单独复跑和最终串行整套均通过，未放宽断言，偶发原因未确定。

## 37 MCP 启停结果的两个超时场景（2026-11-19）

在 TUI 0.20.1 / DSH rc.3 的隔离环境中实际复现了 AC-7 的两个不同结果。两例均使用已停用的本地 stdio 测试行，按空格要求启用，按现有逻辑精确写入 profile。两者都显示同一条十秒超时提示“可能被更高层覆盖或需要重启”。

| 实际条件 | 面板和运行状态 | 定位依据 |
| --- | --- | --- |
| profile 写入后，外部在临时 home 增加目标 id 的 `disabled: true` | 列表正确变为 home 层、停用；本次操作最终只报告超时 | home 的布尔覆盖与目标相反，loader 也观察到停用。另起夹具重做并冷启动，目标仍显示 home 层、停用。 |
| 在独立 profile 启动前明确停用宿主 hmr 插件 | 写入成功，当前进程十秒后仍显示停用；正常退出并用同一 profile 冷启动，条目已启用且 phase 为 active | 同一已保存配置能在重启后启动。普通超时本身无法证明 hmr 缺席。 |

两组基线加上覆盖后的冷启动复验共五次 TUI 进程，均正常退出。这两项是缺口的实测基线。当时 AC-7 缺少针对明确覆盖及明确需要重启的不同反馈，后续处理见 §39；FR-10 可选官方写入入口与 D-12 的冲突见 §35。

[宿主启停、覆盖和冷启动的实际观察](research/evidence/m5-mcp-application-outcomes.json)

## 38 MCP 连接与工具数（2026-11-19）

MCP 插件可以完成加载，但因服务进程启动失败而没有连接。此前面板只显示 loader 的 active/failed；一行显示 active 时，用户仍需去其他界面确定工具是否可用。

在 `src/host/manager-runtime.ts` 中，通过 loader 条目已加载的 MCP 模块调用 `connectionStatusOf(fiber).current()`。每次按 r 刷新和启停轮询均按实例读取。仅取状态与非负整数工具数，避免把含配置或凭据的底层异常文本写入界面和 dump。工具数为零时照常显示零。读取不到时保留“未观察”。列表和详情显示连接状态；“失败”筛选也包括 MCP 客户端已报告连接失败的行。若连接已经明确失败，启用操作会提示配置已保存、连接失败。

0.19.0 / rc.1 缺少实例接口。有全局工具注册表时，仅对活跃、名称明确且没有命名空间歧义的行显示同名前缀的工具数；这个计数不能证明连接成功。同名服务器显示标记，详情保留完整 entryId。工具注册表不可读时保留原有列表与加载阶段。

**AC-11。** 在 0.20.1 / rc.3 的隔离 profile 安装实际 tgz，经真实键盘在面板启用、停用、重新启用同一个 stdio 服务器。同一聊天会话四次请求发往回环模型端点；目标工具依次缺席、出现、缺席、出现。两次启用均观察到“已连接 · 1 个工具”，停用后计数清除。新增定义后的请求另见 §31。失败对照使用立即退出的进程并禁用重连，loader 显示 active，客户端报告连接失败；在面板按 f 筛选“失败”后只剩该目标，按 i 打开的详情也显示连接失败。旧线用同一 tgz 启停，注册表显示 1、无计数、1。均未调用工具或外部模型服务。[逐轮请求摘要与包指纹](research/evidence/m5-mcp-connection-and-request.json)

另外使用全新的 profile 安装同一份 tgz。在这个会话中，直接通过面板新增表单填写 serverName、command 和 args，按 y 确认，再用面板停用、启用、确认删除。新增前和四次操作后各发起一次聊天请求；五轮的目标工具数顺序为 0、1、0、1、0。新增与再次启用时，面板均显示“已连接 · 1 个工具”。删除后磁盘行和列表行消失，下一轮请求也已移除目标工具。这条完整路径没有从编辑器或脚本写入 MCP 定义或启停字段。

最终串行 `pnpm check:release` 退出 0。263 项域层/发布测试全部通过；833 项布局、242 项鼠标、107 项导航、52 项技能筛选断言及全部 MCP 冒烟通过。实际开发包 98 文件、138212 字节；上述两条宿主线使用同一摘要。

## 39 MCP 精确启停与结果判定（2026-11-20）

用户选择方案 A，记为 D-16。启停继续走 `saveMcpToggle`，精确修改当前 profile 中目标的布尔字段，同时处理该目标的旧覆盖，保留其他内容。取消原 FR-10 的可选宿主写入加速。读 home 与 loader、轮询和打开诊断均不会触发第二次配置写入。

- **被覆盖**：profile 指纹与本次保存结果一致，home 对同一目标有明确相反的布尔值，且 loader 成功读取并观察到相反的运行状态时，提示 home 文件路径和目标 id。重启继续沿用覆盖。
- **需要重启**：等待后两层文件仍匹配本次操作，目标运行状态仍相反，宿主热重载插件明确停用且没有活动实例或可用服务。常规 profile 给出 `dsh --profile <名称>`；自定义位置提示使用原启动命令。重启由使用者按需执行。
- **尚未确认**：loader 不可读、服务缺失而原因不明确、文件再次变化等情况提示按 r 刷新、按 4 看诊断。已观察到的正常生效与加载/连接失败继续使用各自反馈。诊断页对本次操作说明按宽度折行，长路径和命令可以读全。

隔离 TUI 逐次按空格写入，另从临时 home 加入反向覆盖；第一次启动显示“被 home 层覆盖”，冷启动仍停用。另一夹具在启动前明确停用 hmr，写入后显示“需要重启”和当前 profile 启动命令，退出重开后原目标已启用且 active。没有向用户安装补丁或重启用户会话。当前本机 TUI 0.20.2 / DSH rc.5 为这次专项观察；正式开发基线和整版兼容性另行核对。

两种场景分别在 TUI 0.19.0 / rc.1、0.20.1 / rc.3、0.20.2 / rc.5 逐项复验，共十二次 TUI 进程正常退出。0.20.1 开发基线通过实际 tgz 安装后测试，两组验证包 SHA256 相同。其他两组使用隔离 profile 的项目构建。域层回归另覆盖 loader 缺失时保留超时，以及明确覆盖优先于热重载停用。真实配置未改动。[逐版本前后对照](research/evidence/m5-mcp-application-outcomes.json)

用同一基线 tgz 另起新会话，实际走面板完整新增、停用、再启用、删除流程。五轮发往回环端点的真实模型请求中，目标工具数分别为 0、1、0、1、0，确认 D-16 的新判定保留了正常热加载与 AC-11 的请求级行为。

`pnpm check:release` 完整通过，含 833 项布局、242 项鼠标、107 项导航、52 项技能筛选及所有 MCP 冒烟。补入明确停用 hmr 的持久回归后，最终 265 项域层/发布测试单独全量复跑，零失败、零跳过。AC-7 在 D-16 的验收范围内通过；AC-15 保留原发布阻塞。

## 40. 新版宿主兼容验证（2026-11-20）

开发目录的 pnpm peer 检查提示部分 0.1.7-rc.2 传递依赖要求 Cordis ~4.0.4，仓库解析为 4.1.0。真实 TUI 试验从已装 CLI 加载内核。开发宿主与准入检查对齐 TUI 0.20.2，实际 DSH 内核为 0.2.2-rc.5，Node 为 26.3.0。核对了标准版本、core、manifest 与 registry 的 SHA256，三份摘要与 §24 的准入基线一致。旧版 0.19.0 / rc.1 证据仍见 §39。

| P0 验收 | 0.20.2 / rc.5 的实测结果 |
| --- | --- |
| AC-9 安装、卸载 | 两个独立临时 profile 经 DSH CLI 从实际 tgz 安装，均可打开面板。一个 profile 经 CLI 卸载后冷启动成功，面板命令与 loader 行消失，profile/home patch、两个技能文件和共享分组共五个文件摘要保持一致。交互式信任提示和九文件完整周期另见旧基线 §25。 |
| AC-10 技能 | inline 同一会话，从列表打开详情，返回列表按空格停用、重新启用。三轮真实请求的最新技能目录依次包含、移除、恢复 `probe-skill`。旧基线的同名回退、新增/删除及菜单覆盖分别见 §10、§30。 |
| AC-11 MCP | fullscreen 同一会话，在面板表单新增受管 stdio，随后停用、重新启用、删除。面板观察到连接和一个工具；五轮真实请求中目标工具依次为 0、1、0、1、0。两组请求均由回环端点应答。 |
| AC-14 布局 | 源码链接的真实 TTY 在两种模式各跑 60、82、116 列，覆盖列表、详情、表单与取消、删除确认与取消。六个进程正常退出，四份夹具摘要逐次保持，退出面板后聊天页的备用屏幕状态与实际模式一致。物理终端体验沿用 D-14。 |
| AC-15 共存 | 本轮运行环境限于 TUI。web 写回旧分组、KI-01～03 及发布阻塞继续见 §6、§11.5。 |

两组实际安装使用同一个 98 文件归档，SHA256 为 `c93e609bc11c492a6722565c0dcd92077a946a8a645c6f336c9a408fd49686c5`。复核入口为 §1 的完整回归及 §4.1 的 `pnpm prepare:acceptance`。从验收包的临时管理脚本安装实际 tgz，再按上表操作；有模型回合时使用本地固定响应端点。[逐轮请求摘要与六组布局结果](research/evidence/host-0202-update.json)

新版基线运行 `pnpm check:release` 退出码 0。265 项域层及发布测试全部通过，零跳过。布局 833 项、鼠标 242 项、导航 107 项、筛选 52 项断言，以及 MCP 两尺寸的增删改与分组冒烟均通过。验收包生成成功，技能观察器在隔离宿主读到工作区及全局技能。

本项后续验证见 §41，按 §4 补新版 AC-12 的本地 HTTP 认证头表达式、重载与脱敏，并核对 AC-13 冷启动撤销。旧版证据与外部共存问题继续按原版本保留。

## 41. HTTP 认证头与冷启动撤销（2026-11-20）

0.20.2 / rc.5、Node 26.3.0，使用 §40 相同的实际 tgz，经 DSH CLI 装入新的临时 profile。服务仅监听回环地址，每次请求只记录认证头是否匹配。先运行 `node scripts/mcp-http-probe.mjs`：缺少认证头得到 401，CLI 自带 SDK 携带测试值后能列出并调用 ping。

| 同一临时 profile 的启动顺序 | 面板操作与外部观察 |
| --- | --- |
| 第一次 | 从新增表单保存 streamable-http 服务，headers 填 `X-Panel-Test-Token=${PANEL_HTTP_TEST_TOKEN}`。实际端点收到带正确认证头的 initialize 和 tools/list，面板显示已连接、1 个工具。记录整个 profile patch 和工作区技能文件的 SHA256。 |
| 第二次 | 冷启动后自动重新认证并取得工具，整个 patch 仍与第一次保存后逐字节一致。在 MCP 页删除受管服务并确认生效，在技能页删除目标工作区技能。核对 YAML 目标和技能文件都消失，再退出。 |
| 第三次 | 先确认两项仍被删除，再分别在技能页、MCP 页按 u。技能文件与整个 profile patch 恢复到删除前的字节，home patch 全程相同。端点再次收到认证通过的 initialize 和 tools/list，面板重新显示已连接、1 个工具。 |

三个进程均正常退出。每次都打开诊断页，检查原始终端输出、面板 render/dump、profile patch 和请求日志，另查宿主 restart.log 和插件安装 pnpm.log，均未检出解析后的测试值。恢复的 YAML 仍以 `!!js` 引用环境变量。无远端账号或模型请求。TLS、代理和网络故障不在本轮覆盖内；并发修改后的撤销合并另见 §27。[各次启动的文件摘要、认证和输出检查](research/evidence/m5-rc5-http-cold-undo.json)

后续 §42 已复核 AC-10 的新增、删除及同名作用域回退在新版宿主中的可见性。按 §4 同时核对 /skills 菜单和下一轮本地请求，并复用 §40 已有的启停证据。AC-15 继续按 §11.5 登记。

## 42. 新版 P0 集中复核（2026-11-20）

TUI 0.20.2 / DSH rc.5 / Node 26.3.0。技能、插件生命周期和范围声明均在隔离 profile 中使用 §40 同一实际归档。stdio 专项使用源码链接的独立测试 profile。性能、分组与终端实验各自使用临时目录。[逐阶段结果和测量数据](research/evidence/m5-rc5-batch.json)

| 验收项 | 如何复核与实际结果 |
| --- | --- |
| AC-10 新增、删除、同名回退 | 在工作区和全局各放一个同名技能，简述各异。通过面板导入另一技能，再删除工作区同名项、撤销、删除导入项。初始及每次操作后均打开宿主原生 /skills 菜单，核对名称和简述，再关闭菜单发送一轮请求到本地固定响应服务。五轮均与菜单一致。删除工作区项后两端显示全局简述，撤销后恢复工作区简述，恢复文件与原文件逐字节一致。完整会话内没有重启。 |
| AC-9 / AC-18 插件生命周期与信任 | 在面板删除一个测试技能，退出面板后执行 /plugin disable、enable、remove、install。确认与取消分别检查实际包是否存在、命令/场景及 loader 行是否注册。启用与安装都显示无沙箱提示。七个检查点的七份配置、技能及回收站文件摘要均保持；重装后能打开面板并撤销重装前的删除。初次连续发送卸载和安装命令时未捕获到安装确认页；冷启动重试成功，另一次等待上个命令完成界面更新后，同进程全流程也成功。快速连续输入的原因未确定。 |
| AC-12 stdio 表达式 | 通过面板对已有 profile 行启停两次。四次子进程启动均对实际取得的随机测试值计算出预期摘要。恢复停用后核对目标行以外字节，并检查原始终端输出、render、dump 和宿主 restart.log 均无该值。HTTP 冷启动与撤销另见 §41。 |
| AC-16 范围与写入限制 | 用实际终端查看 MCP 顶部的无工作区级、profile 可写和 home 只读提示，在帮助末页核对作用域；与 README 说明一致。搜索 home 行，分别尝试空格、编辑、删除，未打开写入模态，profile 与 home YAML 均逐字节保持。版本诊断显示 0.20.2。 |
| 本机性能 | 1,000 个技能、20 个组，六次新 runtime 打开列表的中位数 395.4 ms、最慢 540.4 ms；六次重开的最慢值 22.4 ms；168 次逐键搜索最慢 26.2 ms。技能和分组数据保持。测试使用 WSL2、文件系统热缓存与终端模拟器，未测物理 SSD 冷缓存或密集输入积压。 |
| AC-15 共享技能分组 | 使用已安装 web 2.3.7 的真实分组 API 在临时目录顺序写入，双向读回、TUI 拒绝过期写入、刷新重试和备份均通过。反向复现了 web 写回旧快照覆盖刚写入的 TUI 成员。 |
| KI-03 终端输入 | rc.5 的 stdio transport 构造仍未指定 stderr。当前 CLI SDK 的三个自建 PTY 中，冷启动并继承 stderr 时，关闭 MCP 后系统 canonical/echo 变为 true，Node 缓存仍报 raw；热启动继承和冷启动 pipe 两个对照均保持 canonical/echo 为 false。这是 SDK 与终端层的证据，未修改真实安装。 |

性能、分组和终端实验的仓库复现入口分别为 `node scripts/skill-performance-probe.mjs`、`node scripts/skill-groups-interop.mjs <已安装的 web 面板包目录>`、`node scripts/mcp-stdio-tty-probe.mjs`。AC-15 仍阻塞发布，KI-01/02 的 web 界面与 flow YAML 证据见 §11.5。本批只补验收证据，沿用 §40 同一构建及完整回归结果。

## 43. 跨 profile 分组、恢复与清理（2026-11-20）

0.20.2 / rc.5、Node 26.3.0，使用 §40 同一实际 tgz 和独立测试目录。[逐项结果与安装时序样本](research/evidence/m5-rc5-recovery.json)

| 验收点 | 实际操作与结果 |
| --- | --- |
| D-11、FR-8/9 双 profile | 两个 profile 使用同一个插件私有配置目录，在各自 YAML 内放入相同的 serverName 和 entryId。先后用两个 profile 启动，在 MCP 页按 g 各建一个不同名称的组。第二个 profile 初次看到零个组；回到第一个只见自己的组；磁盘中两组引用同一个成员双键，各自记录对应的 profile patch 路径。建组过程两份 YAML 字节均保持。 |
| AC-8/13 MCP 撤销冲突 | 从第一个 profile 删除受管行、退出、追加另一条 MCP 和注释后冷启动。默认取消保留现文件；合并预览期间再追加注释，确认被拒，两次均未创建额外备份。重新预览后确认，旧受管行与全部外部内容逐字节保留；新增备份与合并前文件完全一致且权限为 0600。两个 profile 的分组成员、另一份 profile YAML 与 home YAML 均保持。 |
| FR-15、AC-4/13 技能批量与恢复冲突 | 用 v 标记两个工作区技能。取消批量启停后文件保持，确认停用再启用后两份内容均与原文件一致。批量删除、退出，在一个原路径放入新文件后冷启动按 u。无冲突项立即恢复；默认取消保留占位文件。备份替换预览期间修改占位文件，旧确认被拒；重新确认才替换且备份保留了最新占位字节。再次删除并制造占位后选择恢复到全局，工作区占位文件保留，全局文件与原技能一致。 |
| AC-4 启动清理 | 准备 103 个正常技能批次，其中 1 个超过 7 天。打开面板后清除过期 1 个、超出数量预算的最旧 2 个，正常批次余 100。待恢复批次、损坏清单、MCP 回收记录与备份样本均保留，逐文件核对其余内容。两次启动均通过诊断页 c 打开清理记录，第二次启动保留上一次实际执行记录的完整字节。 |

**卸载后立即输入安装命令。** 在临时 profile 的同一 TUI 内反复执行 /plugin remove、/plugin install，每轮卸载前均有正常注册。以 loader 注销且安装路径消失为信号立即发送下一条命令，两次中有一次在 5 秒内未见信任提示，屏幕只显示卸载完成与空输入框；重输后正常。另两次等待实际屏幕出现“已卸载”再发安装命令，两次都出现信任提示。两个成功对照中，观察到该屏幕的时刻比观察到注销晚 227、313 ms，含探针取帧开销。提示到达是可观察的输入时机；四次采样无法确定吞键的宿主代码位置或故障概率。已将该步骤加入验收包，重新生成并核对了 START.txt 和实际包摘要。

与本批直接相关的五个测试文件（retention、skill-recovery、mcp-restore、mcp-groups、mcp-conflict-runtime）共 97 项通过，零失败、零跳过。整套产品回归沿用 §40。AC-15 继续按 §11.5、§42 登记。需求 §7 另有 MCP 删除清单、技能分组备份、MCP 备份的保留策略待收口：现行技能清理明确保护这些数据，MCP 撤销清单会引用原 YAML 备份。后续核对策略时须保留这一引用关系。

## 44. MCP 撤销所需的备份（2026-11-20）

**删除清单和备份如何配对。** 一次受管 MCP 删除先写入整份 profile YAML 的副本，再写 `trash/mcp/<UUID>/manifest.json`，其中有 profile 路径、目标身份、原片段及偏移、变更前后指纹、源备份路径。普通撤销与合并预览都从这个路径读取整份副本，核对指纹，再从副本重演删除，核对原片段、偏移和结果指纹。合并提交还会复查之前预览的来源。成功恢复时先备份即将被改动的当前文件，最后才清除对应批次；清理失败会报告配置已恢复、记录仍待处理。MCP 列表展示的是当前 profile 最新的删除批次，较早批次或其他 profile 的记录仍可能需要各自的源备份。[删除、撤销与合并实现](../src/domain/mcp/crud.ts)

**同名目标、相同文件内容、不同引用。** 在两个共享同一插件目录的临时 profile 中安装 §40 的实际 tgz，分别从界面删除同一受管目标。两份删除前 YAML 字节完全相同，两个清单指向不同路径。以下四次 TUI 均正常退出。[隔离验证数据](research/evidence/m5-mcp-backup-dependencies.json)

| 对其中一个 profile 的操作 | 在面板按 u 后的结果 |
| --- | --- |
| 暂时移走被引用的备份，另一 profile 的等内容备份仍在 | 出现 ENOENT；两份 YAML 和两个清单均保持，未新建备份。 |
| 将带额外注释的副本放回被引用路径 | 提示“备份内容已变化”；两份 YAML 和两个清单仍保持。 |
| 将确切原文放回原路径 | 第一个 profile 逐字节恢复，只清除它的删除清单。另一个 profile 随后也能独立恢复。 |
| 核对两次成功恢复的结果 | 清单由两份减为零；副本由两份增为四份，分别来自两次删除前备份和两次撤销前备份。 |

**对保留策略的影响。** 备份目录内的项目有不同用途。下表按当前写入者和读取者说明，供维护者评估空间占用及恢复影响。

| 数据 | 写入位置与恢复依赖 |
| --- | --- |
| MCP YAML 副本 | 启停、旧覆盖迁移和受管 CRUD 在 `backups/<时间戳>-<UUID>/cordis.patch.yml` 写副本。删除清单直接引用其中一份。副本目录名未记录 profile；仅按目录名、年龄或内容相同来裁剪，均无法判断其他 profile 是否仍需这一路径。 |
| 技能分组副本 | 共享分组修改备份在 `backups/skill-groups/<UUID>/groups.json`；损坏的共享文件还可能有相邻的 `.corrupt-<fingerprint>` 副本。这些不是 MCP 撤销的 YAML 来源。[共享分组写入](../src/domain/groups.ts) |
| 私有配置与技能冲突恢复备份 | MCP 分组引用修复可备份私有 config.json；技能覆盖恢复会创建包含 entity 与清单的独立备份，中断处理还可能引用它。两者均应单独核对。[分组引用修复](../src/domain/mcp/group-repair.ts) · [技能冲突恢复](../src/domain/skills/recovery.ts) |

原需求 §7 提出 MCP 备份按数量或天数保留，尚无已选阈值。当前只有普通技能回收批次执行 7 天/100 批策略。若未来实施自动清理，应先考虑所有 profile 的所有未撤销记录，以及损坏、不可读清单造成的未知引用；删除与撤销过程中也可能在盘点之后产生新引用。即使确认没有活动清单引用，删除仍会缩短手工回滚历史。本次未实施自动清理。

复核入口为 `node --test test/domain/mcp-restore.test.js`。新增用例覆盖普通撤销、合并预览、已预览的合并提交在指定路径缺失时全部拒绝，以及恢复源文件后普通撤销可继续。全量域层与发布测试 266 项通过，零跳过；产品运行时代码及实际包沿用 §40。

## 45. 只读盘点 MCP 备份（2026-11-20）

在仓库内运行以下命令，参数填写待检查的面板数据目录（含 backups、trash 或 config.json）的物理绝对路径。可对隔离副本执行；若直接复制整棵目录导致清单中的绝对 backupPath 指向原位置，工具会报告未知引用，不会改写或访问该原位置。需要稳定对照时，在插件没有写入的时段运行。

```sh
node scripts/audit-mcp-backups.mjs /absolute/path/to/panel
```

工具仅盘点 MCP YAML 备份与 v1 撤销清单引用，输出 JSON。yamlBytes 为标准位置普通 YAML 文件的逻辑字节总和，其他备份类型和文件系统开销不计入。matchingSourceRecords 是指定路径的内容指纹与清单相符的记录数；distinctReferencedPaths 对相同路径去重，profilesWithReadableReferences 统计可读取引用涉及的 profile 数。工具只核对引用字段和源文件指纹，完整撤销还需宿主核对清单原片段、两层配置和运行状态。盘点无写锁，数据会在并发写入期间变化。

withoutKnownReference 表示当前可读清单里没有找到该路径。即使该数值大于零，文件仍可能用于手工回滚；遇到损坏或不可读记录时还可能有遗漏的引用。issues 使用批次 UUID 或标准备份目录名定位，不输出 profile 路径、YAML 正文、清单内的原始配置片段或令牌。

| 退出码 | 含义及定位方法 |
| --- | --- |
| 0 | 本次识别范围内盘点完成，无引用异常。 |
| 1 | 无法完成目录级盘点。检查参数、目录类型及读取权限。 |
| 2 | 已输出部分统计及异常。按 issues 中 batch 找 trash/mcp/<批次>/manifest.json；missing-source 或 changed-source 表示指定副本缺失或指纹变化。unknown-journal 表示未能解释该批次的引用。标准备份目录的预期文件缺失时，同一缺失还会留下目录侧 unreadable-backup。已知的技能分组、技能恢复和 MCP 分组修复目录跳过；未知备份入口会列为异常。 |

两个临时 profile 用 §40 的实际插件包产生删除清单。最初 4 份 YAML 无清单引用，两次删除后共有 6 份、6,868 字节，其中 2 份各自被一条清单引用。暂时移走一个源副本后，盘点只匹配到 1 条且返回 2；归还后重新匹配 2 条并返回 0。四次调用前后均比对两份 profile 和面板目录中全部普通文件的内容摘要。[四阶段结果](research/evidence/m5-mcp-backup-inventory.json)

该命令随仓库提供。专项测试入口为 `node --test test/release/backup-inventory.test.js`，另覆盖同一路径的多个引用、内容变化、坏清单、未知格式、符号链接和缺少显式参数。首版保留策略仍见 §44。

## 46. AC-15 的三个 web 版本对照（2026-11-20）

在 TUI 0.20.2 / DSH rc.5 环境为每个 web 版本准备独立临时 profile，使用实际 Chromium 页面、TUI 键盘和本地 MCP。三个版本来自本机安装的 2.3.7、npm 官方 tarball 2.3.12（校验 SHA-512）、上游 Git 标签 v2.3.16 随库构建文件。当天查询 npm 时 latest 为 2.3.12。新版复用本机已有依赖。真实安装保留原状。[上游 v2.3.16](https://github.com/Fishquito7/dsh-skill-mcp-panel/tree/8797c338e4d41acce6d097a5ba26f1a2f0bbf5f5) · [逐版本结果](research/evidence/m5-web-rc5-versions.json)

| 核对项 | 2.3.7 | 2.3.12 | Git v2.3.16 |
| --- | --- | --- | --- |
| 普通技能：web 停用 → TUI 观察并启用 → web 重载 | 同步，技能文件字节恢复 | 同左 | 同左 |
| 普通 MCP：web 启用 → TUI 观察并停用 → web 重载 | 同步 | 同步 | 同步 |
| KI-01：分别用 web 启用、停用，等 13 秒再看原页面 | 两次目标卡片均消失，捕获 null / ok 错误；重载后开关与磁盘一致 | 两次卡片均保留、状态正确 | 两次卡片均保留、状态正确 |
| KI-02：多行 flow 映射包含多行 args 数组，LF 与 CRLF | 停用候选 YAML 无效；文件入口两次拒写，原文件字节保留。编辑、删除该行也被拒 | 同左 | 同左 |
| 普通 block，LF 与 CRLF | 开关、编辑、删除候选均通过解析与目标检查，相邻条目字节保留 | 同左 | 同左 |
| 共享技能分组：web 持旧快照，在 TUI 新增成员后写回 | 顺序互读和 TUI 拒绝过期写入通过；反向写回覆盖新成员 | 同左 | 同左 |

2.3.7 会先乐观更新；点击后约 1.3 秒看到卡片已启用，不足以确认该问题已解决。应观察原页面，再刷新与磁盘对照。整个 profile 哈希变化也有多个来源：独立 v2.3.16 对照只点宿主首次 Preview Notice 的 Continue，宿主便保存 ui-settings-general 并改变已有 MCP 数组的换行。三版实验的最终文件与仅确认通知的对照按夹具路径归一比较，解析到的行、MCP 参数和表达式一致；目标的 disabled 字段位置可以变化。

Git v2.3.16 的 MCP 分组另存于 mcp-groups.json，以 serverName 记录成员。本面板继续按 D-11 使用 profile 路径及 serverName + entryId。共享技能分组的过期写回是独立问题。[上游 MCP 分组实现](https://github.com/Fishquito7/dsh-skill-mcp-panel/blob/8797c338e4d41acce6d097a5ba26f1a2f0bbf5f5/lib/mcp/groups.js)

复核入口为 scripts/prepare-web-interop-probe.mjs，依次传入 CLI 已装 TUI 目录和对应 web 包目录，依赖须能从该包解析。启动临时 launcher 后分别在浏览器和 TUI 操作表中目标，认证链接仅在本地使用。共享技能分组可用 `node scripts/skill-groups-interop.mjs <web包目录>` 独立复验。本轮未施加兼容补丁，AC-15 仍阻塞发布；KI-03 的 rc.5 终端证据见 §42。

## 47. 首版候选复核与发布条件

0.1.0 采用需求 D-17 / D-18。维护者在 GitHub 和 npm 展示的支持范围、安装命令、升级提示与故障处理见[首版说明](releases/v0.1.0.md)。既有验收证据按 §4 的版本和操作路径复用。

- 独立审查发现，旧编码 YAML 注释中的单字节 `e9` 经 UTF-8 宽松解码后，在切换另一行 MCP 时变为 `ef bf bd`。修正 profile/home 快照、撤销清单及备份的读取入口，在写盘前拒绝无效 UTF-8。合法 BOM 和字面 U+FFFD 继续保留，写入与撤销专项 54 项通过。
- 开发包的 Cordis 加载行与 web 同为 `skill-mcp-panel`；§11 的临时夹具给 TUI 插入了不同的行。正式包使用包名 `dsh-tui-skill-mcp-panel` 作为加载行 ID。0.20.2 / rc.5 的隔离宿主实际组合两个原装 bundle 后，真实 TTY 的 `/skill-mcp` 和 Chromium 中 web 2.3.12 的 MCP 页面均可读取同一条 profile 记录。场景 ID 和命令保持原值。升级前有手写覆盖的用户须按包名确认归属。
- 单独在全新的临时目录安装候选 tgz 与 0.20.2，核对两个 manifest 均为 0.1.0、包内 98 个文件，导入入口提供 Cordis 的 name、Config、apply。另以 Chromium 在 390 和 1280 像素宽预览 README 和 Release 正文，核对安装代码与帮助链接。
- 发布流程固定主线提交，在 GitHub runner 完成整套检查后保存实际检验过的归档。发布任务向 npm 提交该归档，回读公开包核对 provenance 和全部字节，再上传相同的 GitHub Release 附件并核对 tag。公共 registry 和 Release 均可读且验证通过后才算 AC-19 完成。

## 48. dsh-TUI 0.21.1

2026-12-14，面板 0.1.1 候选。测试使用 Linux、Node 26.13.1、隔离 HOME 和 profile，模型端点指向本机未开放端口。复用已安装宿主，由 DSH CLI 安装本地 tgz。未向真实模型或远程 MCP 发送请求。

### 启动前报错的排查顺序

在本机执行 `dst` 时，加载 agent-loop 出现 `$.agents` 的 nullable 校验错误。移除面板的隔离对照仍能复现。全局启动器和 profile 包都标为 0.21.1，但全局目录残留旧版文件，旧 `cordis.patch.yml` 中的 `agents: []` 与 DSH 0.3.0-rc.1 冲突。仅把旧 agent-loop 配置放回干净的测试安装即可复现。

1. 用 `node -v`、`readlink -f "$(command -v dst)"`、`npm root -g` 定位实际运行环境。核对宿主和 DSH 的 Node 要求。
2. 对比全局启动器、profile 下的 `@deepseek-harness-tui/dsh-tui` 与相同版本的 npm 原包，重点检查启动器所用的 `cordis.patch.yml`。只比版本号会漏掉混装。
3. 备份后以干净目录替换确认混装的全局宿主，在隔离 profile 验证启动，再加载面板。保留用户自己的 profile、技能、MCP 配置和备份。本次同时升级了 Node，旧配置导致的错误已通过单独复现确认。

### 兼容性与验证边界

- `0.21.1` / `0.3.0-rc.1` 使用真实 `dst` 打开本地 tgz，另用 DSH CLI 全屏运行源码链接版。两条路径均完成技能停用与恢复、缩窄至 58 列、stdio 启停、退出重开。诊断通过 `profileContext.installAnchor` 核对 DSH 包身份并解析当前 app-boot，避免把 PATH 中另一份安装当成运行内核。
- 新版未向这些 MCP 行公开 `connectionStatusOf`。面板显示“未观察”，按注册名统计到 1 个工具，宿主 `/mcp` 同时列出 `ping`。注册表为空时保留 0，重名和前缀歧义不归属，读取异常不伪造连接。未增加探测连接。
- `0.20.2` / `0.2.2-rc.5` 隔离全屏 tgz 回归相同步骤，诊断识别旧内核，面板显示“已连接 · 1 个工具”。两版技能恢复后文件逐字节一致。首次重新停用 MCP 时目标行 `disabled: true` 从 `name` 后移到其前，启停往返不保证 YAML 键序一致。
- `0.19.0` 延用既有证据。本轮未重跑其完整矩阵，未验证 0.21.0、跨版本混搭、私有远端或模型请求。Web 与 TUI 共装仅做隔离启动和 TUI 操作，§46 的并发写入限制继续适用。
- 开发工具通过 `scripts/release/host-modules.mjs` 选择宿主内置模块。0.21.1 的打包文件名随构建变化，升级时须一并复核准入 pin、渲染器和测试观察器。插件运行时不导入这些文件。

### 候选包复核

`node scripts/check-tarball.mjs` 校验 98 个文件，SHA-256 为 `97030a2be91ad52879319722b2d908f6f6d15dc4ac8c358d910704eb9a2e6559`。另一次打包得到相同字节，用新版 DSH CLI 在 inline 配置下安装并复测，工具计数、关闭再打开、正常退出均通过。隔离夹具的 pnpm 对两个 `link:` peer 报警，实际解析为 Cordis 4.2.0 和 TUI 0.21.1，均在声明范围内。尚未覆盖从 npm 全新安装整套宿主。

真实 `dst` 第二轮启停后 YAML 与该轮开始前逐字节一致。1000 个技能的本地模拟终端性能复核中，冷开最长 355 ms，热开最长 20 ms，单键搜索最长 17 ms。计时不含 CLI 启动，未清除系统缓存。

完整 `pnpm check:release` 通过。领域与发布测试 271 项，布局 13 种尺寸 833 项，鼠标 5 种尺寸 242 项，技能导航 107 项。58 列和 120 列下的技能筛选、MCP 编辑与分组回归均通过。


## 49. dsh-TUI 0.22.0 与 DSH 0.4.0-rc.1

2026-12-27，开发基线升级，未发布。正式版 0.1.1 的安装说明及声明范围保持原样。开发版宿主范围为 `>=0.19.0 <0.23.0`。详见[升级前的现场审查](research/12-host-022-review.md)。

- 依赖锁采用 Cordis 4.3.0 和 DSH 0.4.0-rc.1 的 atomic-write、error。pnpm 12 工作区显式关闭同伴依赖自动安装，开发依赖声明所需的内核辅助包，避免旧版可选内核包混入。仅对本次核验的五个精确版本设置发布时间例外。干净安装与 `pnpm peers check` 通过。
- 准入使用 0.22.0 的解析器、定义和合约，标准修订及三项摘要保持不变。测试用的宿主模块路径及允许的宿主与内核组合集中在 `scripts/release/host-modules.mjs`，不进入运行时。新增组合测试覆盖错配拒绝。插件版本保持 0.1.1，不能仅凭版本号区分开发包与已发布包。
- 隔离副本按发布检查的各子项运行，类型检查、331 项领域与发布测试、清单、140 文件打包与导入、833 项布局、242 项鼠标、107 项技能导航，以及宽窄屏筛选、MCP、交互检查均通过。真实 CLI 在临时 profile 安装开发包，inline 和 fullscreen 均验证技能启停、stdio MCP 热加载和重开。宿主和 Cordis 使用本机链接，安装时仍会提示 link 同伴依赖警告。启停后的字段顺序差异见审查记录。
- 技能同步观察器记录测试技能在实际 agent 目录中出现、消失和重新出现。Codex、Antigravity 隔离终端验证了共享技能启停和 MCP 声明显示。Web 面板 2.4.2 与 TUI 在隔离环境共启，未测并发写入。未发起模型请求。
- 旧宿主 0.19.0、0.20.2、0.21.1 分别使用对应渲染器复测宽窄屏和界面交互。此次没有用旧版 DSH 重新执行完整安装与模型请求。
- 多目录工作区按用户决定留待讨论。没有改变扫描、分组或写入逻辑。

## 50. 多目录工作区 M1 只读浏览

- 在 §49 的基线上，本地 DSH 会话可用 `o` 查看默认环境的目录角色，按需查看其他目录的项目技能。只读入口不会切换管理目标或合并技能，保留原有确认切换工作区的入口。见 [M0 实验](research/13-multi-directory-m0.md)、[M1 行为和复现](research/14-multi-directory-m1.md)、[M1 终端证据](research/evidence/multi-directory-m1.json)。
- 在隔离副本完成类型检查、333 项领域与发布测试、清单、140 文件打包与导入、宽窄渲染、键盘交互、13 种尺寸的 833 项布局断言、5 种尺寸的 252 项鼠标断言和 107 项导航断言。40 列终端曾截断角色标签，已缩短会话行并在窄屏省略行尾路径，单独复测 40×16，完整路径可从详情读取。
- 四组真实 CLI / inline TUI 探针使用临时 profile 和本地固定响应服务，覆盖单目录、两种启动顺序、同名回退，以及会话内调整目录顺序和移除目录。未验证恢复旧会话的实际环境绑定，不扩展其他内核的多目录支持。未发布或变更用户安装。

## 51. 多目录工作区 M2 分组展示

- 同项目根同名技能继续共享分组。增加成员数与文件匹配行数、同名联动提示、整组操作影响范围，以及按预览根查询的只读分组信息。沿用 v1，不迁移数据。参见[实施记录](research/16-multi-directory-m2-implementation.md)及[终端证据](research/evidence/multi-directory-m2-implementation.json)。
- 隔离副本构建通过。337 项领域与发布测试、13 种尺寸共 846 项布局断言、252 项鼠标断言、107 项导航断言、键盘交互、宽窄渲染、清单和 140 文件打包导入通过。真实 TUI 复核同名筛选与移出、跨项目提示、不同项目归属和共用根预览。未更改用户安装，未发布。

## 52. 多目录工作区 M3 写入安全基线

- [19 个隔离场景](research/17-multi-directory-m3-write-safety.md)重复两轮，结果一致。现有管理入口可复现登记过期、项目根变化、同名文件替换、链接目标和撤销父路径变化风险。普通回归 337 项通过，未覆盖这些风险的拒写要求。
- 本轮没有新增写入入口。建议先加固已有操作，再决定是否开放附加目录单项启停。[原始观测](research/evidence/multi-directory-m3-write-baseline.json)仅针对当前开发树，未验证已发布版本。

## 53. M3.1 现有管理入口写入保护

- [实施及恢复说明](research/18-multi-directory-m31.md)与[19 个专项场景结果](research/evidence/multi-directory-m31-write-guards.json)。附加目录仍只读。旧回收站无父目录身份时需显式核对路径，取消保留记录。
- 隔离副本类型检查、构建、344 项领域与发布测试、13 种尺寸 846 项布局断言、252 项鼠标断言、107 项导航断言、键盘交互、渲染、清单和 143 文件打包导入通过。真实 TUI 回归 AB 目录切换与 groups 分组探针。未修改用户安装，未发布。
- 文件系统检查和改名仍有竞争窗口，批量仍按项报告结果。未验证远程挂载、多端并发修改和所有平台。

## 54. M3.1 推送前审查

- 新增回归用例，在工作区复核期间改写目录型技能的附件。修复前会把更新后的目录移入回收站。现在先复核工作区，再比对目录指纹，变化时拒绝删除并保留原目录。最终检查与文件移动之间仍有竞争窗口。
- 40×16 布局在并行测试中有一次未读到详情错误提示，单独重跑三次均通过。测试在直接通知界面后增加了最长约 200 ms 的新输出等待，保留原断言。重跑 13 种尺寸共 846 项断言通过。
- 隔离安装、类型检查、构建、345 项领域与发布测试、交互和 MCP 检查、清单与打包导入均通过。19 个写入场景与已记录结果一致，真实 dsh-TUI 0.22.0 的 AB 目录选择和 groups 分组探针通过。附加目录继续只读。

## 55. 0.2.0 候选包验收

- 范围及安装见 [0.2.0 发布说明](releases/v0.2.0.md)。DSH 附加目录只读。Codex 和 Antigravity 为 Beta，其余五个目标只读预览。独立审查覆盖代码、发布流程、安装及发布说明。
- 两个 Beta 目标的技能恢复曾允许写入同路径重建的父目录。两个新增测试均先复现，修复后验证替换父目录、刷新、恢复原父目录后重试。新记录保存父目录身份，未记录身份的早期开发版只能在确认期间核对目录。
- 隔离环境运行 `pnpm check:release` 通过。347 项领域及发布测试、846 项布局、252 项鼠标、107 项导航断言通过。复核 8 个内核的适配范围、19 个写入保护场景及真实 TUI 的 AB 和 groups 探针。最终包经干净检出重新打包，共 143 文件，发布说明记录其 SHA-256。
- Linux / Node 26.13.1，临时 profile 通过 DSH CLI 安装面板 tarball，宿主和内核通过本地链接复用。dsh-TUI 0.19.0 / DSH 0.2.2-rc.1、0.20.2 / 0.2.2-rc.5、0.22.0 / 0.4.0-rc.1 实测 inline 终端打开面板、技能切换及本地 stdio MCP 启停。
- 0.21.1 / 0.3.0-rc.1 使用 npm 的 0.1.1 包建立测试数据。升级、卸载、重装后分别对比 9 份文件，技能与 MCP 分组、备份、停用技能、回收站、home 和 profile 配置逐字节一致。旧受管 MCP 仍可进入编辑，旧回收记录核对原路径后恢复的技能与原文摘要一致。随后补充 README 保留周期说明，复核包内其他文件内容一致，并用最终包验证旧记录恢复。
- 以上未使用真实模型账号，也未验证所有宿主补丁版本、跨平台或多端并发写入。
