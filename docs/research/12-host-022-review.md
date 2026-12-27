# dsh-TUI 0.22.0 与 DSH 0.4.0-rc.1 兼容性审查

2026-12-27，Linux、Node 26.13.1、Cordis 4.3.0。审查对象为开发提交 `df76def` 和 npm 已发布包 `0.1.1`。两者的 package 版本号相同，跨内核功能仅存在于开发版。

> 以下为升级前快照。后续已完成[开发基线升级](../release-readiness.md#49-dsh-tui-0220-与-dsh-040-rc1)，[多目录工作区已推进至 M3.1](18-multi-directory-m31.md)。

## 结论

在复用本机宿主与内核的隔离测试中，未发现阻断日常使用的回归。发布前仍需更新宿主版本范围、测试基线和工具脚本。没有修改实际安装、真实配置、依赖锁、发布版本或兼容声明。

[宿主 0.22.0 发布说明](https://github.com/ccch1mneyyy/dsh-TUI/releases/tag/v0.22.0) 涉及渲染器、中文换行、工作区切换和内核升级。[DSH 0.4.0-rc.1 发布说明](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.0-rc.1) 新增多目录工作区。宿主清单仍有 DSH、Codex、Antigravity、Claude、OpenCode、Gemini CLI、Qwen Code、Pi 八个目标。

## 发现与处理建议

1. **安装和版本范围**。仓库与正式包的 `package.json` 中 `peerDependencies` 和 `dsh-plugin.json` 中 `compat.hosts` 均为 `>=0.19.0 <0.22.0`。新宿主超出上限。隔离 profile 通过 CLI 安装 tgz 成功，pnpm 报同伴依赖警告。该夹具使用 link 复用 Cordis 与宿主，连满足范围的 Cordis 也出现警告，不能据此断定普通安装必然报错。严格版本解析仍有拒装风险。建议下次发布前同步评估扩至 `<0.23.0`，同时复查旧版下限与 `scripts/release/manifest.mjs` 的范围断言。
2. **测试工具**。仓库默认依赖仍是宿主 0.21.1、原子写入库 0.3.0-rc.1。直接换宿主后两项准入测试因版本锁定失败。隔离副本对齐新宿主后，核心解析器、manifest、registry 摘要和标准修订号均未变。示例描述符协商通过，不能代替真实安装。下一次升级需同步检查 `scripts/release/admission-pin.json`、`host-modules.mjs`、`host-ui.mjs`、`manifest.mjs` 与 `scripts/prepare-*-probe.mjs` 的版本白名单。0.22.0 现场 UI、标准定义、合约模块的分块标识分别为 `SFLJYAEC`、`ISO6RL6O`、`RM6H46ES`，只适用于该构建。
3. **鼠标回归误报**。`scripts/ui-mouse-smoke.mjs` 的 `navigation pointer applies group` 在 116×33 要求连续出现“没有技能”。新渲染器在“技”和“能”之间换行。截图缓冲显示目标分组、0 项和清除提示均正确。已修正鼠标测试，按技能列表栏拼接可见文本，检查完整的分组名和空态提示。忽略折行产生的空白，兼容 0.21.1 在 90 列拆分英文组名的情况。左栏同名分组不会误触发通过。修正后在 0.21.1 和 0.22.0 分别按五种尺寸复测，各通过 242 项断言。未改动面板渲染。
4. **多目录工作区**。`src/host/workspaces.ts` 使用 `tuiWorkspaces.listRegistry()` 的单个 `path`。0.22.0 的 `listRegistryWorkspaces` 优先取旧版路径，缺失时取默认环境的 `mainDirectory`。面板仍按当前或明确选择的目录扫描，不保证列出全部附加目录。尚未验证真实多目录会话。若出现技能缺失，先对照面板顶部路径与技能实际所在目录，避免盲目扩展写入范围。

## 验证边界

- 临时副本链接本机 0.22.0、0.4.0-rc.1 和对应 Cordis，显式指定项目 React 类型解析路径。类型检查通过，编译产物与原基线逐文件一致。调整测试专用版本锁与模块路径后，领域和发布测试 329/329、布局 833/833、导航 107/107、鼠标 242/242 通过。另通过宽窄屏渲染、交互、技能筛选、MCP 启停、受管增删改和分组检查。仓库原样运行的默认测试不会自动切换到本机新宿主。
- 使用 `dsh plugin --profile panel-verification add <tgz> --ignore-scripts` 分别安装两份归档，检查运行时注册的命令和场景。正式 tgz 的 SHA-256 与[发布记录](../releases/v0.1.1.md)一致。使用独立 HOME、DSH_HOME、profile、工作区和本地 stdio 测试服务器，验证 DSH 命令、技能停用后恢复、MCP 热加载和面板重开。启停两次后 `disabled: true` 位置从 `name` 后移至其前，符合 `src/domain/mcp/toggle.ts` 的删除和重新插入逻辑。原始备份保留，反向切换不等同于逐字节撤销。正式版用 `/skill-mcp` 重新打开，开发版另测了 `Alt+J`。
- 开发版在 Codex、Antigravity 隔离终端用 `Alt+J` 进入面板，验证共享技能启停后复原、显示本地停用的 MCP 声明。未登录真实账号，未调用模型，未验证远程 MCP、其他五个 CLI 的实际加载、Web 并发写入或全部从空环境安装的组合。
