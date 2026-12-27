# 多目录工作区 M1 · 只读浏览

## 入口和行为

在本地 DSH 会话打开 `/skill-mcp`，进入技能页按 `o`，也可点击工作区入口。第一行显示当前会话目录在工作区默认环境中的位置。其他目录的只读入口排在会话行之后，保持宿主顺序。选择一项后按 Enter 查看项目技能清单，再选技能查看来源、文件、磁盘状态和描述或无效原因。Esc 逐层返回。窄屏省略行尾长路径，可在目录详情查看完整路径和实际 Git 发现根。

假设会话从 A 启动，目录是两个独立 Git 项目。下表给出同一会话重新打开列表时的变化。

| 默认环境中的目录 | 会话行 | 可以只读预览 |
| --- | --- | --- |
| A、B | 当前会话 · 主目录 | B 的项目技能 |
| B、A | 当前会话 · 附加目录 | B 的项目技能 |
| B | 当前会话 · 不在默认目录中 | B 的项目技能 |
| A | 当前会话 · 主目录 | 无其他目录 |

附加目录的磁盘清单不能证明当前会话加载了这些技能，详见 [M0 对照实验](13-multi-directory-m0.md)。目录预览仅扫描项目的 `.dsh/skills` 和 `.agents/skills`，沿用最近 Git 根的规则。两个子目录若共享同一个 Git 根，可能显示同一组技能。详情中的发现根可帮助判断。

## 读写边界

- [工作区读取](../../src/host/workspaces.ts)通过会话 ID 找到工作区，按 ID 与 TUI 列表关联，并核对默认环境 ID 和主目录路径。相同路径的不同工作区不会相互覆盖。相同环境内重复的规范化路径只显示一次。默认环境不代表已确认的历史会话绑定。
- 服务缺失、超时、没有有效的 DSH 会话 ID、归属有歧义或目录数据不可信时，保留原有管理入口。打开预览前重新检查工作区、环境、目录和主次角色。被移除、已改换角色或不可访问的目标不能沿用旧入口。预览为读取时的快照，重新打开可刷新。
- [运行时](../../src/host/manager-runtime.ts)按需生成独立清单，仅向界面返回显示字段。[预览界面](../../src/ui/ManagerScene.tsx)不切换管理目标，不触发启停、导入、删除、撤销或分组操作。MCP 仍按 profile 隔离。
- 若某个目录同时也是宿主原先已登记的可管理工作区，可从独立的管理入口确认切换目标。只读限制针对本次新增的浏览入口，原有管理权限不变。
- 本轮仅验证本地 DSH。没有为其他内核增加目录枚举，没有做跨目录合并、分组迁移或批量写入。未测试恢复历史会话、远程文件系统及扫描期间文件被替换的情形。

## 验证与复现

真实 CLI 使用 dsh-tui 0.22.0、DSH 0.4.0-rc.1 和 Node 26.13.1。临时 profile、独立 HOME、两个 Git 项目与本地固定响应服务沿用 M0。增加 `--check-picker` 后在每次打开面板时经 PTY 按键进入工作区入口，核对会话角色、其他目录的技能标记和详情提示，再逐层退出。四组场景共 11 次打开，包含 8 次其他目录预览。[结构化证据](evidence/multi-directory-m1.json)中的 `pickerRole` 和 `previewed` 分别记录角色和实际预览目录。

在装有目标 CLI、TUI 和 Python 3.9+ 的 Linux 上，从已安装依赖的独立工作副本根目录运行。若本地插件软链接到开发仓库，应在副本构建以保持运行中的版本不变。

```sh
pnpm build
node --test test/domain/view-state.test.js
node scripts/ui-interaction-smoke.mjs
node scripts/ui-mouse-smoke.mjs
host="$HOME/.dsh/profiles/dsh-tui/node_modules/@deepseek-harness-tui/dsh-tui"
for scenario in A AB BA fallback; do
  python3 scripts/research/probe-workspace.py "$host" "$scenario" --check-picker || break
done
```

[运行时测试](../../test/domain/view-state.test.js)覆盖 ID 冲突、默认环境错配、重复或无效目录、移除与重新排序、不可访问目录、全局技能排除和原管理目标保持。[交互测试](../../scripts/ui-interaction-smoke.mjs)核对只读列表中使用删除键、空格、退出后的文件与目标。[鼠标测试](../../scripts/ui-mouse-smoke.mjs)核对点击进入详情、返回和原管理入口确认流程。
