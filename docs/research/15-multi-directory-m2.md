# 多目录工作区 M2 专项验证

当前开发版已完成 M2，界面行为和新版探针见[实施记录](16-multi-directory-m2-implementation.md)。下文保留实施前的复现结果。

**建议保留共享 groups.json v1，以项目根路径和技能名确定成员。** 同一项目的同名文件继续共享分组，界面分别显示文件来源和实际命中行数。若要求同一项目内逐文件独立分组，v1 不能直接表达，需要另行讨论与 Web 端的兼容方案。本轮仅做验证，以下界面建议尚未实现。

## 真实终端复现

本地 dsh-tui 0.22.0、DSH 0.4.0-rc.1、Node 26.13.1。A、B 为独立 Git 项目，A/sub 为 A 内的子目录。A 的 .dsh、.agents，B 的 .dsh 及 DSH 全局各放一份名为 `mzero-same` 的技能，描述各不相同。真实 CLI、临时 profile 和本机固定响应服务沿用 [M0](13-multi-directory-m0.md)。分组准备及跨项目切换调用临时面板副本的运行时，界面验证通过 PTY 输入按键。

1. 只将 A 的 .dsh 版本加入 A fixture。磁盘保存一个 A 根下的名字，agent 快照和首轮模型请求的同名项均为 A 的 .dsh 版本。
2. 按 `3`，看到“当前可见 1”。按 `1` → `b` → `j` → Enter 选中 A fixture。面板渲染记录包含 **2 行**，来源分别为 project/.dsh、project/.agents。全局同名项未混入。
3. 按 `j` → `g` → Enter 从第二行移出。筛选结果变为 **0 行**。四份技能文件内容均未变化，变更只涉及分组归属。这里的 1、2、0 分别来自成员计数、筛选行数、移出后的行数。

### 其他对照

| 场景 | 结果 | 对界面的影响 |
| --- | --- | --- |
| 不同 Git 根 A、B | 加入 A 后 B 命中 0 行，给 B 单独加入后只命中 B 的项目项 | 预览 B 时必须用 B 的发现根 |
| A 与 A/sub | 发现根与实例 ID 相同，在子目录移出后回到 A 也已移出 | 标注共用项目根，避免重复统计 |
| 两个工作区 ID 共用 A | 直接重复创建会复用 ID。修改另一个临时工作区的默认环境后，列表保留两个 ID，成员键仍只含 A 根和名称 | 按 ID 识别工作区，按项目根读取成员 |
| 同一组包含 A、B、global | 从 B 重命名后 A 也看到新名称，整组删除清除三处归属，另一个组保留 | 整组操作要说明跨项目影响 |
| 停用或外部移除文件 | 一启一停仍可命中两行，状态筛选各一行。文件全部移除后仍有一个成员引用，命中零行 | 成员数不宜标为“当前可见” |
| 子目录新增 .git | 子目录独立发现同名技能，不再继承父项目成员 | 刷新时重新计算发现根 |
| 直接扫描符号链接别名 | 文件真实路径相同，实例 ID 和分组根路径不同 | 保留原路径键，不自动迁移历史记录 |

后三项为隔离的扫描与筛选测试。符号链接结果仅针对直接扫描，宿主可能先将路径规范化。两个 ID 共用 A 的实验验证了真实注册表和面板读取，未在两个并行聊天中执行写入。未运行 Web 端或其他内核。

## 原因与建议修改位置

- [技能发现](../../src/domain/skills/discovery.ts) 的 `createInstance` 用来源和文件路径标识行，`scanSkills` 对启用项按名称、来源优先级和发现顺序判断遮蔽。分组不参与优先级裁决。
- [分组读写](../../src/domain/groups.ts) 的 `setGroupMembership` 对同一作用域的名称去重。[筛选](../../src/domain/skills/filter.ts) 的 `filterSkills` 对每个文件逐行匹配。保留这两个行为，明确同项目同名项共享归属。
- [管理运行时](../../src/host/manager-runtime.ts) 的 `scopeKeyFor` 取当前管理目标的项目根。M1 预览尚未显示分组。后续应在 `previewDirectory` 用预览扫描的 `projectRoot` 查询分组，避免把 A 的归属套到 B。复用根的判断也应基于发现根。保留只读返回字段，不引入写入入口。
- [管理界面](../../src/ui/ManagerScene.tsx) 的 `groupListEntries` 目前把当前项目和全局引用数量相加，未检查文件是否存在。建议分开显示“成员 1 · 当前匹配 2 行”，按当前管理视图的扫描结果计算命中行，覆盖零行和窄屏。分组选择器遇到同名多行时提示联动，重命名和删除整组时显示涉及的作用域数。只读预览显示来源、共用根和分组，不宣称已经加载。

## 复验与证据

在已安装依赖的独立 Linux 工作副本运行以下命令。探针只在自动创建的临时环境内建立工作区、改写测试分组和读取终端记录。

```sh
pnpm build
node --test test/domain/multi-directory-groups.test.js
host="$HOME/.dsh/profiles/dsh-tui/node_modules/@deepseek-harness-tui/dsh-tui"
python3 scripts/research/probe-workspace.py "$host" groups
```

[真实终端记录](evidence/multi-directory-m2.json)的 `initial` 与 `turns[0].listed` 取自附加测试工作区创建前，`turns[0].groupProbe` 记录随后验证的结果。两轮输出一致。该探针记录 M2 修改前的现象，界面调整后需同步更新计数文案断言。[运行时观测脚本](../../scripts/research/groups-observer.mjs)与[扫描边界测试](../../test/domain/multi-directory-groups.test.js)可单独查看。
