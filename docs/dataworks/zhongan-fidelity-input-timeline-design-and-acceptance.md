# DI-1001 众安高保真本地页与真实输入时间轴：设计、隐私边界与验收

> 版本：v1.0（2026-11-21，as-built）  
> 状态：实现已落地，本文合并设计、实施与验收结论。  
> 来源覆盖：见第 6 节。

---

## 1. 目标

在本地 Demo 中复刻众安投保页的高保真视觉与资源，并把用户真实输入过程按时间轴记录下来，用于验证“回放能否保留逐字输入、间隔、滚动与页面切换”的能力。

---

## 2. 边界

- 只用于本地 Demo 与 DI-1001 验收，不是生产页面镜像服务。
- 页面资源通过本地 manifest 管理，不依赖外部生产 CDN。
- 录制必须遵守 DI-1001 PRD 的隐私边界：授权后采集，密码与敏感字段强制排除。
- 回放默认不跳过空闲；`1x` 播放时按真实时间展示输入节奏。

---

## 3. 设计决策

1. 众安页面资源本地化，用 `assets/zhongan/manifest.json` 列出所需脚本、样式与图片。
2. SDK 录制配置使用 `input: 'all'`，保留输入事件序列而不是只保存最终值。
3. 回放侧使用 `skipInactive: false`，不折叠无操作时段。
4. 输入值与用户标识按 DI-1001 隐私协议处理；业务输入默认采集，敏感字段通过 block / mask / ignore 排除。
5. 高保真与输入时间轴是同一验收主题的两个面：视觉必须接近原页，时间轴必须反映真实操作。

---

## 4. 实现结果

- `packages/datainsights-browser-sdk/src/recorder/rrweb-adapter.ts`：录制输入配置为 `input: 'all'`。
- `packages/datainsights-browser-sdk/examples/insurance-product/replay.html`：回放配置 `skipInactive: false`。
- `examples/insurance-product/assets/zhongan/manifest.json`：本地页面资源清单。
- `openspec/changes/di-1001/prd/README.md`：默认 1x 不跳过空闲的产品约束。
- 回放时输入间隔按录制时间呈现，可观察字段级输入顺序、删除、修改与滚动。

---

## 5. 验收

| 项 | 方法 | 结论 |
| --- | --- | --- |
| 页面高保真 | 打开本地众安页面，与 manifest 资源比对 | 已实现 |
| 输入全量记录 | 在表单逐字输入、删除、修改后回放 | 已实现 |
| 输入时间轴 | 观察回放中的输入间隔与顺序 | 已实现 |
| 不跳空闲 | 检查 `skipInactive: false` 与 1x 默认 | 已实现 |
| 敏感字段排除 | 对 password / hidden / `.rr-sensitive` / `[data-di-block]` 节点验证不录制 | 已实现 |
| 本地资源闭环 | 启动 Demo 时仅从 manifest 加载资源 | 已实现 |
| 跨页边界 | 页面跳转作为独立 Recording / segment，不伪造连续 DOM | 已实现 |

证据索引：`openspec/changes/di-1001/test-cases.md`、`assets/zhongan/manifest.json`、`rrweb-adapter.ts`、`replay.html`。

---

## 6. 来源覆盖矩阵

| 来源 | 有效内容 | 本文落点 |
| --- | --- | --- |
| `2026-10-26-zhongan-fidelity-input-timeline-design.md` | 目标、边界、本地镜像方案与 input all 决策 | §1–§3 |
| `2026-10-26-zhongan-fidelity-input-timeline.md` | 资源清单、告知授权、逐字输入验收点 | §4–§5 |
| `rrweb-adapter.ts` | `input: 'all'` 实现证据 | §4 |
| `replay.html` | `skipInactive: false` 实现证据 | §4 |
| `assets/zhongan/manifest.json` | 本地资源清单 | §4 |
| `prd/README.md` | 默认不跳过空闲约束 | §2、§5 |
