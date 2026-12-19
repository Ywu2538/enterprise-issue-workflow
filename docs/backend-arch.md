# 多租户协同平台四层分层架构与单向依赖边界

1. **HTTP 网关与多租户上下文层（`server/index.mjs` + `server/collab/tenant-rbac.mjs`）**：提取 `X-Tenant-Id` / `X-User-Role` / `X-Actor-Id` 并执行硬隔离校验。
2. **可配置审批状态机与审计层（`server/collab/workflow-engine.mjs`）**：维护工单状态转移白名单、审批角色守卫与不可变 `AuditLog`。
3. **防冲突排班与 Outbox Webhook 引擎层（`server/collab/booking-webhook-engine.mjs`）**：基于半开区间重叠算法拦截 `409 SLOT_CONFLICT`，并以 HMAC-SHA256 签名入箱 Outbox Webhook。
4. **单向依赖红线**：业务引擎不反向依赖 HTTP 框架，保证全部安全矩阵与 15 并发排班压测可直接脱离网络秒级验证。
