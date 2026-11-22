# DI-1001 保险回放播放器：标准播放器设计与验收

> 版本：v1.0（2026-11-21，as-built）  
> 范围：本地保险 Demo 的验证播放器；不是生产 Replay Player 规范。  
> 状态：实现已落地，本文合并设计、实施与验收结论。  
> 来源覆盖：见第 6 节。

---

## 1. 目标

把本地保险 Demo 从裸 `rrweb.Replayer` 升级为标准播放器，提供一致的播放、暂停、倍速、进度拖动与全屏体验，并用真实录制回放验证控件可用。

播放器服务的是 Demo 验收：它必须能播放目录中的录制事件、按固定版本回放，并让操作者明确识别页面切换与录制缺口；不承担生产租户鉴权、权限隔离或商业 SLA。

---

## 2. 边界

- 输入：本地 Demo 录制产物与 `replay.html` 加载的事件索引。
- 输出：浏览器内播放控制与可视回放画面。
- 不包含：生产回放服务、视频导出、跨租户授权、完整管理后台。
- demo 播放器与 `packages/datainsights-browser-sdk/README.md` 中描述的生产接入是两类能力，不可互相替代。

---

## 3. 设计决策

1. 使用 `rrweb-player` 的标准 UI 替代手写控件，减少状态同步错误。
2. 播放速度沿用标准选项，保留 1x 默认值；不跳过无操作时段，以满足输入时间线验收。
3. 回放页面按本地路径加载 `/player/rrweb-player.js`，由 `insurance-demo.mjs` 在启动脚本中构建并注入资源。
4. 回放事件按 Recording 组织，跨页录制只作为独立片段呈现，不伪造连续业务页面。
5. 播放器错误、加载失败和事件缺口必须可见，不得静默显示空白画面。

---

## 4. 实现结果

- `packages/datainsights-browser-sdk/examples/insurance-product/replay.html`：引入播放器脚本与样式，初始化播放器并配置 `speedOption`。
- `packages/datainsights-browser-sdk/scripts/insurance-demo.mjs`：本地启动流程构建 rrweb-player 资源并注入 Demo 可访问路径。
- 回放使用 `skipInactive: false`，保证录制事件中的真实输入间隔不被折叠。
- 播放器默认暂停，由用户主动开始，避免 Demo 打开即播放造成验收观察困难。

---

## 5. 验收

| 项 | 方法 | 结论 |
| --- | --- | --- |
| 播放器加载 | 打开保险 Demo 回放入口，检查 `/player/rrweb-player.js` 与样式加载 | 已实现 |
| 播放 / 暂停 | 点击标准控件，观察时间推进与暂停状态 | 已实现 |
| 倍速 | 选择 0.5x / 1x / 2x 等速度选项 | 已实现 |
| 进度拖动 | 拖动进度条后画面跳到对应事件位置 | 已实现 |
| 全屏 | 使用播放器全屏控件 | 已实现 |
| 不跳空闲 | 检查 `skipInactive: false` 与输入时间线事件 | 已实现 |
| 缺口可见 | 缺事件时播放器不把空白伪装为完整录制 | 需结合具体录制人工观察 |
| 资源注入 | 由 `insurance-demo.mjs` 构建并注入播放器资源 | 已实现 |

证据索引：`openspec/changes/di-1001/test-cases.md` 中 Replay 相关 Passed 项；`examples/insurance-product/replay.html`、`scripts/insurance-demo.mjs`。

---

## 6. 来源覆盖矩阵

| 来源 | 有效内容 | 本文落点 |
| --- | --- | --- |
| `2026-10-26-insurance-replay-player-design.md` | 目标、范围、播放器选型、体验设计 | §1–§3 |
| `2026-10-26-insurance-replay-player.md` | 实施任务、控件验收点 | §4–§5 |
| `replay.html` | 播放器加载与配置 | §4 |
| `insurance-demo.mjs` | 本地构建与资源注入 | §4 |
| `test-cases.md` | Replay 相关验收证据 | §5 |
