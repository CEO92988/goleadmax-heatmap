CREATE TABLE leads (
 id TEXT PRIMARY KEY, org_id TEXT NOT NULL, created_at TEXT NOT NULL,
 lead_token TEXT NOT NULL UNIQUE, name TEXT, business TEXT NOT NULL,
 email TEXT, phone TEXT, city TEXT NOT NULL, state TEXT, keyword TEXT NOT NULL,
 ip_hash TEXT, user_agent_hash TEXT, status TEXT NOT NULL,
 scan_run_id TEXT, scan_ids TEXT NOT NULL DEFAULT '[]', share_token TEXT,
 source TEXT NOT NULL, utm_source TEXT, utm_medium TEXT, utm_campaign TEXT,
 utm_content TEXT, utm_term TEXT, consent INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX leads_by_workspace ON leads(org_id,created_at DESC);
CREATE INDEX leads_by_run ON leads(org_id,scan_run_id);
CREATE TRIGGER lead_scan_finished AFTER UPDATE OF status ON scans
WHEN NEW.status <> 'running' AND OLD.status = 'running'
BEGIN
 UPDATE leads SET status=NEW.status WHERE org_id=NEW.org_id AND scan_run_id=NEW.run_id;
END;
