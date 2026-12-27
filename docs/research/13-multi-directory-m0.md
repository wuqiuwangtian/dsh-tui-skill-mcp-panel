# 多目录工作区 M0 验证

**结论**　可以进入 M1 只读适配。工作区目录顺序、会话工作目录、当前技能清单需要分开表示。调整工作区主目录后，已有会话仍可能在原目录运行。将所有目录的技能合并标为“已加载”会误导用户，也可能让用户改错同名技能。

本轮只验证本地 DSH 后端，使用 dsh-tui 0.22.0、DSH 0.4.0-rc.1 和 Node 26.13.1。未修改产品行为。参见[基线审查](12-host-022-review.md)、[结构化观测](evidence/multi-directory-m0.json)。

## 实验和结果

在独立的临时 HOME、DSH_HOME 和 profile 中启动真实 CLI 和 inline TUI。A、B 为两个独立 Git 项目，分别在 `.dsh/skills` 和 `.agents/skills` 放置带来源标记的技能。A、B 的 `mzero-same` 名称相同，描述不同。回退组去掉 A 的同名技能并在 DSH 全局目录加入 G 版本。模型端只连接本机回环地址，返回固定 SSE。测试核对发给模型的清单和 agent 作用域的技能快照，不推断模型是否会调用某项技能。

| 新会话 | 工作区目录顺序 | TUI 列表显示 | 首次请求提及的附加目录 | 首次请求中的测试技能 |
| --- | --- | --- | --- | --- |
| A 单目录 | A | A | 无 | A 两项独有技能、A 同名版 |
| A 起步 | A、B | A | B | A 两项独有技能、A 同名版 |
| B 起步 | B、A | B | A | B 两项独有技能、B 同名版 |
| A 缺同名技能 | A、B | A | B | A 两项独有技能、全局 G 同名版 |

各组发送前后，agent 快照与首轮请求中的测试技能一致。附加目录出现在上下文中，未自动贡献测试技能。回退组尤其说明，在这组目录结构下，不能把 B 当作 A 的下一层技能来源。

**同一会话的变化**　从 A 起步，依次将目录设为 `[A,B] → [B,A] → [B] → [A]`，每步发送一轮并重新打开面板。列表主目录依次为 A、B、B、A。会话 ID 和工作区 ID 保持一致，面板与 agent 的 cwd 始终为 A，四次快照都保留 A 的三项技能。即使目录列表只剩 B，也不能自动把原会话的操作目标改成 B。后续请求包含历史消息，因此只用首轮请求判断首次注入。移除目录后的文件访问权限未测试。

## 接口与限制

- `tuiWorkspaces.listRegistry()` 的行 ID 与本次工作区 ID 一致，路径仅体现主目录。现有 [src/host/workspaces.ts](../../src/host/workspaces.ts) 按规范化路径去重，丢失工作区 ID。不同工作区可能共用主目录，按路径反推归属会有歧义。
- 用 `channel.sessionRef.sessionId` 调用 `workspaceRegistry.resolveBySession(sid)`，再由 `registry.environments.get(workspace.defaultEnvironmentId)` 读取有序的 `resources`，保留 `kind === 'dir'`。这条路径验证的是**工作区默认环境**。观测脚本中的 `create` 和 `setResources` 只负责建立及调整临时测试数据。
- 新会话首轮前未观察到 `environment/change`，首轮后观察到的环境 ID 与默认环境一致。`sessionProjections.getProjections` 返回了环境元数据，但本次未从 `values.environment.id` 确认绑定。事件监听无法补齐启动前已发生的事件，不建议为此扫描聊天记录。
- 以 `workingDirectory.ensure(agent, signal)` 和 agent 对应的 `skills.snapshot({ scope: agent, cwd, signal })` 交叉核对当前清单。相关安装包入口为 `@deepseek-ai/dsh-workspace/lib/types/{index,types}.d.ts`、`@deepseek-ai/dsh-session-environment/lib/index.js` 和 `@deepseek-ai/dsh-skill-filesystem/lib/index.js`。
- 未验证恢复旧会话、切换到另一环境 ID、嵌套 Git 项目、相同主目录的多个工作区、远程目录、Codex 或 Antigravity。上述结论限于本次版本及样本。

## M1 建议

1. 在宿主读取层保留工作区 ID 与环境 ID，界面分别标出“会话目录”“工作区主目录”“附加目录”。会话目录已被移除时仍显示它并提示差异。绑定无法确认时仅展示默认环境信息。
2. 附加目录按需只读浏览，展示来源路径。同名项按来源区分，只有当前 agent 清单能确认的项目才显示已加载。服务缺失、超时或 ID 不匹配时沿用现有单目录路径。
3. 优先覆盖恢复旧会话、重复路径和列表刷新，不扩大写入范围，不变更技能分组持久化或 MCP profile 隔离。跨目录写入另行评审。

## 复现

在 Linux 仓库根目录使用 Python 3.9+、Git、Node 和上述已安装的 CLI/TUI。需要已构建的 `lib/types`。若当前仓库被真实安装软链接引用，可在独立副本安装依赖、运行 `pnpm build` 后测试。

```sh
host="$HOME/.dsh/profiles/dsh-tui/node_modules/@deepseek-harness-tui/dsh-tui"
for scenario in A AB BA fallback; do
  python3 scripts/research/probe-workspace.py "$host" "$scenario" || break
done
```

[PTY 脚本](../../scripts/research/probe-workspace.py)只给临时面板副本插入[观测模块](../../scripts/research/workspace-observer.mjs)。每个场景输出一份 JSON，按场景名汇总为上述证据。`initial` 是首次发送前的状态，`turns` 是每轮之后的状态，`firstRequest` 仅保留首轮测试标记及附加目录代号。断言失败时先核对安装版本、构建产物及插入位置，再检查终端启动时间与宿主行为。
