# PlaneFlow 多租户协同平台上线与合规运维手册

## 1. 多租户隔离与 Webhook 密钥轮换
- 生产环境启用 PostgreSQL Row-Level Security (RLS) 作为应用层 `assertTenantAccess` 的纵深防御；Webhook 签名密钥支持双密钥平滑轮换。

## 2. 审计日志归档与合规留存
- `audit_logs` 表禁止应用账号拥有 `UPDATE / DELETE` 权限，按月分区归档至对象存储，满足企业 SOC2 / 等保审计合规要求。

## 3. 零停机灰度发布与快速回滚
- CI 必须通过 RBAC 越权测试、15 并发防冲突排班与 12 组安全门禁；切流前校验 `/api/health` 连续 3 次返回 200，异常时秒级回退至上一不可变镜像标签。
