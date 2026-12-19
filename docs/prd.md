# PlaneFlow 企业级敏捷项目协作、审批状态机与防冲突排班平台 PRD

## 1. 多租户工作空间与 RBAC 权限矩阵
面向多团队并存的 B 端 SaaS 协同平台（对标 `Plane` 与 `Cal.com`），系统以 **workspace / Tenant（`tenantId`）** 作为绝对数据隔离边界（如 `acme` 与 `beta` 租户彼此完全不可见，跨租户读写必须返回 `403 TENANT_FORBIDDEN`）。
- `OWNER`：空间管理员，拥有工单创建、全阶段流转、`IN_REVIEW -> DONE` 最终审批验收、排班调度及审计日志查看权限。
- `MEMBER`：研发成员，可创建工单并推进 `BACKLOG -> IN_PROGRESS -> IN_REVIEW` 及预约评审排班，但无权自审 `IN_REVIEW -> DONE`（拦截 `403 ROLE_FORBIDDEN`）。
- `GUEST`：只读访客，仅允许查看当前租户的看板与排班，禁止任何写操作（拦截 `403 ROLE_FORBIDDEN`）。

## 2. 可配置工单审批状态机
工单流转严格受有限状态机约束，禁止跨级跳跃与绕过审批：
- 合法路径：`BACKLOG -> IN_PROGRESS`、`IN_PROGRESS -> IN_REVIEW`、`IN_REVIEW -> IN_PROGRESS`（驳回修改）、`IN_REVIEW -> DONE`（需 `OWNER` / `APPROVER` 审批）。
- 非法跃迁（例如直接 `BACKLOG -> DONE`）必须立即返回 `409 INVALID_TRANSITION`。

## 3. 半开区间防冲突排班、审计日志与 Outbox Webhook
- **防冲突排班**：每个评审人/会议室的排班时段采用半开区间 `[start, end)` 判定重叠（`a.start < b.end && b.start < a.end`）；重叠返回 `409 SLOT_CONFLICT`，紧邻时段（如 `14:00-15:00` 与 `15:00-16:00`）允许无缝预约。15 并发争抢同一时段仅 1 人成功、14 人返回 `409 SLOT_CONFLICT`。
- **不可变审计日志（AuditLog）**：每次合法创建、流转与排班都必须追加记录 `actorId / tenantId / action / before -> after`，禁止覆盖修改历史日志。
- **HMAC Outbox Webhook**：关键状态变更写入 `webhook_outbox` 并使用 HMAC-SHA256 签名投递给下游通知系统。
