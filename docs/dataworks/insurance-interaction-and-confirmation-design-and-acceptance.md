# DI-1001 保险 Demo 复杂交互与确认流程：设计、隐私边界与验收矩阵

> 版本：v1.0（2026-11-21，as-built）  
> 状态：实现已落地，本文合并通知确认与交互压测两组文档。  
> 来源覆盖：见第 6 节。

---

## 1. 目标

验证保险 Demo 中复杂交互能被稳定录制与回放，包括：

- 多份须知逐项阅读与确认；
- 表单、滚动、悬停、点击、弹窗等 P1/P2 交互；
- 画布 / WebGL 等复杂视觉内容；
- 确认页数据与前置填写过程的一致性。

---

## 2. 隐私边界

- 录制只在授权后开始；授权证据随批次上报。
- 密码、hidden、`.rr-sensitive`、`[data-di-block]` 节点永不录制。
- 用户标识遵循 DI-1001 identity 契约；不使用浏览器指纹。
- 通知确认事件记录“确认了什么版本、何时确认”，不替代用户真实阅读行为。
- Demo 中的客户数据与本地页面资源不进入生产链路。

---

## 3. 设计决策

1. 通知确认：每份须知独立确认，发送自定义事件 `insurance-notices-confirmed`。
2. 交互压测：使用独立 `interaction-lab.js` 页面构造高密度点击、输入、滚动、悬停和弹窗。
3. 画布采样：采用 SDK 自研 5 fps 采样，不修改 WebGL `preserveDrawingBuffer`，不承诺原生 60 fps 或像素级轨迹。
4. 现行 as-built 能力：Canvas 2D/WebGL 画面采样已加入验收；SDK 不承诺像素级轨迹或原生 60 fps，WebGL 不修改 `preserveDrawingBuffer`。
5. 回放验收必须同时看画面和事件序列，不能只以截图相似作为通过标准。

---

## 4. 实现结果

- `examples/insurance-product/app.js`：发送 `insurance-notices-confirmed` 自定义事件。
- `examples/insurance-product/interaction-lab.js`：构造 P1/P2 交互序列，包含点击、输入、滚动、悬停与动态内容。
- `packages/datainsights-browser-sdk/README.md`：说明五份须知、Canvas 采样与 E2E 能力。
- `openspec/changes/di-1001/test-cases.md`：记录 Insurance E2E 与 Interaction Lab E2E 的 Passed 结果，以及 Canvas 2D/WebGL 的验收结论。

---

## 5. 验收矩阵

| 主题 | 验收项 | 方法 | 结论 |
| --- | --- | --- | --- |
| 通知确认 | 每份须知独立确认 | 逐项勾选确认，检查自定义事件 | 已通过 |
| 通知确认 | 未确认全部须知不得进入下一步 | 观察按钮状态与事件序列 | 已通过 |
| 通知确认 | 确认事件可回放 | 回放中检查 `insurance-notices-confirmed` | 已通过 |
| 交互压测 | 高频点击 | interaction-lab 自动序列 | 已通过 |
| 交互压测 | 输入、删除、修改 | 回放逐字输入时间轴 | 已通过 |
| 交互压测 | 滚动与悬停 | 回放事件序列与画面 | 已通过 |
| 交互压测 | 弹窗与动态内容 | 回放中检查节点变化 | 已通过 |
| 画布 | Canvas 2D 采样 | 录制含 Canvas 的交互页 | 已实现 |
| 画布 | WebGL 采样 | 录制含 WebGL 的交互页并核对画面采样 | 已实现 |
| 边界 | 不承诺 60 fps / 像素级轨迹 | 文档与验收口径保持一致 | 已明确 |
| 隐私 | 敏感字段不录制 | password / hidden / block / mask 验证 | 已通过 |

---

## 6. 来源覆盖矩阵

| 来源 | 有效内容 | 本文落点 |
| --- | --- | --- |
| `2026-10-27-insurance-notice-confirmation-design.md` | 通知确认目标、范围、测试验收 | §1–§3、§5 |
| `2026-10-27-insurance-notice-confirmation.md` | 实施任务与完成情况 | §4–§5 |
| `2026-10-27-insurance-interaction-stress-test-design.md` | 压测目标、设计原则、边界 | §1–§3、§5 |
| `2026-10-27-insurance-interaction-stress-test.md` | 实施任务与完成情况 | §4–§5 |
| `app.js` / `interaction-lab.js` | 实现证据 | §4 |
| `test-cases.md` | Passed 证据、Canvas/WebGL 验收结论 | §5 |
| `datainsights-browser-sdk/README.md` | SDK 侧通知与画布能力说明 | §4 |
