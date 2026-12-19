# 前端交互架构与浅色 SaaS 协同工作台设计规范

## 1. 视觉定位：清爽浅色现代 SaaS 协同工作台（Light Linear / Plane Style）
- 顶部导航栏内置 **多租户工作空间切换**（`acme` / `beta`）、**RBAC 角色切换**（`OWNER` / `MEMBER` / `GUEST`）与三视图导航（`敏捷看板 Kanban` / `防冲突排班 Booking` / `RBAC 审计日志 Audit`）。
- **视图 1：4 列敏捷看板（`data-view="board"`）**：横向排列 `BACKLOG` / `IN_PROGRESS` / `IN_REVIEW` / `DONE` 四列工单卡片，卡片提供合规推进按钮与「测试跨级直达 DONE」演示入口，直连状态机守卫与角色校验。
- **视图 2：防冲突排班日程（`data-view="booking"`）**：按评审主持人展示半开区间预约列表、快捷预约表单以及 **「15 并发争抢同一时段」压测可视化卡片**（证明 1 成功 + 14 拦截 `409 SLOT_CONFLICT`）。
- **视图 3：RBAC 审计日志与 Webhook（`data-view="audit"`）**：实时呈现 `before -> after` 字段 diff 时间线、签名 Outbox 投递状态，以及「模拟跨租户越权读写」一键演练。

## 2. 防 XSS 安全渲染红线
- 严禁在 `web/` 中使用 `innerHTML`、`outerHTML` 或 `insertAdjacentHTML`；全部工单标题、排班名称与审计 Diff 必须通过 `document.createElement` 与 `textContent` 安全渲染。
