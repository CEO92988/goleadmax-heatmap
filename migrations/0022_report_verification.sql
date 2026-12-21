-- Public requests must prove email ownership before creating a report or spending.
CREATE TABLE report_verifications (
  token_hash TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  email_hash TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  created_ms INTEGER NOT NULL,
  expires_ms INTEGER NOT NULL,
  state TEXT NOT NULL,
  payload TEXT
);
CREATE INDEX report_verifications_org_time ON report_verifications(org_id, created_ms);
CREATE INDEX report_verifications_ip_time ON report_verifications(org_id, ip_hash, created_ms);
CREATE INDEX report_verifications_email_time ON report_verifications(org_id, email_hash, created_ms);
ALTER TABLE leads ADD COLUMN email_verified_at TEXT;
ALTER TABLE leads ADD COLUMN business_review_status TEXT NOT NULL DEFAULT 'unreviewed';
ALTER TABLE leads ADD COLUMN business_review_source TEXT;
ALTER TABLE leads ADD COLUMN business_reviewed_by TEXT;
ALTER TABLE leads ADD COLUMN business_reviewed_at TEXT;
