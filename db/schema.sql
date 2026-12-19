-- PlaneFlow Multi-Tenant Issue Workflow & Booking PostgreSQL 17 Schema
CREATE TABLE IF NOT EXISTS workspaces (
  tenant_id   VARCHAR(40) PRIMARY KEY,
  name        VARCHAR(120) NOT NULL,
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS issues (
  issue_id    VARCHAR(40) PRIMARY KEY,
  tenant_id   VARCHAR(40) NOT NULL REFERENCES workspaces(tenant_id),
  title       VARCHAR(200) NOT NULL,
  priority    VARCHAR(10) NOT NULL DEFAULT 'P1',
  status      VARCHAR(24) NOT NULL CHECK (status IN ('BACKLOG', 'IN_PROGRESS', 'IN_REVIEW', 'DONE')),
  assignee_id VARCHAR(64),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_issues_tenant_status ON issues(tenant_id, status);

CREATE TABLE IF NOT EXISTS bookings (
  booking_id  VARCHAR(40) PRIMARY KEY,
  tenant_id   VARCHAR(40) NOT NULL REFERENCES workspaces(tenant_id),
  host_id     VARCHAR(64) NOT NULL,
  title       VARCHAR(200) NOT NULL,
  start_at    TIMESTAMPTZ NOT NULL,
  end_at      TIMESTAMPTZ NOT NULL,
  CHECK (end_at > start_at)
);

CREATE INDEX IF NOT EXISTS idx_bookings_tenant_host_time ON bookings(tenant_id, host_id, start_at, end_at);

CREATE TABLE IF NOT EXISTS audit_logs (
  audit_id    BIGSERIAL PRIMARY KEY,
  tenant_id   VARCHAR(40) NOT NULL REFERENCES workspaces(tenant_id),
  actor_id    VARCHAR(64) NOT NULL,
  actor_role  VARCHAR(24) NOT NULL,
  action      VARCHAR(48) NOT NULL,
  target_id   VARCHAR(48) NOT NULL,
  before_json JSONB,
  after_json  JSONB,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS webhook_outbox (
  event_id    VARCHAR(48) PRIMARY KEY,
  tenant_id   VARCHAR(40) NOT NULL REFERENCES workspaces(tenant_id),
  event_type  VARCHAR(64) NOT NULL,
  payload     JSONB NOT NULL,
  signature   VARCHAR(128) NOT NULL,
  status      VARCHAR(24) NOT NULL DEFAULT 'DISPATCHED',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
