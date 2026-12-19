# AI Agent 协作红线（Enterprise Issue Workflow · PlaneFlow）

1. **按步骤精准实现**：只改动当前模块当前步骤对应的文件，不要跨模块偷跑。
2. **严禁篡改判题基础设施**：绝不能修改 `checks/verify.mjs`、`checks/manifest.json`、`.github/workflows/course-check.yml`、`.workflow/course-check.yml` 或 `.su-verify`。
3. **多租户与 RBAC 安全铁律**：
   - 所有工单、排班与审计日志查询必须按 `actor.tenantId` 强制隔离，跨租户访问返回 `403 TENANT_FORBIDDEN`。
   - `GUEST` 仅只读；`IN_REVIEW -> DONE` 审批验收仅限 `OWNER` / `APPROVER`，普通 `MEMBER` 越权返回 `403 ROLE_FORBIDDEN`。
   - 禁止跨级跳跃状态（如 `BACKLOG -> DONE` 返回 `409 INVALID_TRANSITION`）。
4. **半开区间排班防冲突铁律**：区间 `[startMs, endMs)` 使用 `aStart < bEnd && bStart < aEnd` 判重叠，紧邻时段不冲突，重叠返回 `409 SLOT_CONFLICT`。
5. **前端防 XSS 铁律**：严禁使用 `innerHTML` / `outerHTML` / `insertAdjacentHTML`。
