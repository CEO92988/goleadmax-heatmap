/**
 * Client portals in D1 (migrations 0013, 0017). The link is the business's row in
 * business_shares; the switches are its row in client_portals (none = defaults).
 * Plain functions over a D1 handle, with no Next.js imports, so the routes, the
 * share page and the tests share them. Every read is scoped by workspace and
 * business: a portal only ever loads its own client's results.
 */
import { applyPortalPatch, buildPortal, DEFAULT_PORTAL, type PortalData, type PortalSettings } from "../clients/portal";
import type { AiRun } from "../../tools/ai-visibility/types";
import type { CitationRun } from "../../tools/citations/types";
import type { Audit } from "../../tools/gbp-audit/types";
import type { ReviewRun } from "../../tools/reviews/types";
import type { Business, Scan } from "../../tools/geogrid/types";
import type { D1 } from "./d1";

interface Row {
  enabled: number;
  show_heatmaps: number;
  show_trend: number;
  show_audit: number;
  show_reviews: number;
  show_citations: number;
  show_ai: number;
  show_rivals: number;
  past_scans: number;
  pdf: number;
  hidden_keywords: string;
}

function toSettings(r: Row): PortalSettings {
  const hidden: unknown = JSON.parse(r.hidden_keywords);
  if (!Array.isArray(hidden) || !hidden.every((k) => typeof k === "string"))
    throw new Error("Invalid portal hidden_keywords");
  return {
    on: !!r.enabled,
    sections: { heatmaps: !!r.show_heatmaps, trend: !!r.show_trend, audit: !!r.show_audit, reviews: !!r.show_reviews, citations: !!r.show_citations, ai: !!r.show_ai, rivals: !!r.show_rivals },
    hiddenKeywords: hidden,
    past: !!r.past_scans,
    pdf: !!r.pdf,
  };
}

/** Defaults apply only to a successful lookup with no saved switches. */
export async function readPortal(db: D1, orgId: string, businessKey: string): Promise<PortalSettings> {
  const row = await db.prepare("SELECT * FROM client_portals WHERE org_id = ?1 AND business_key = ?2").bind(orgId, businessKey).first<Row>();
  return row ? toSettings(row) : DEFAULT_PORTAL;
}

export async function savePortal(db: D1, orgId: string, businessKey: string, s: PortalSettings, now = new Date().toISOString()) {
  const b = (v: boolean) => (v ? 1 : 0);
  await db
    .prepare(
      `INSERT INTO client_portals (org_id, business_key, enabled, show_heatmaps, show_trend, show_audit, show_reviews, show_citations, show_ai, show_rivals, past_scans, pdf, hidden_keywords, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
       ON CONFLICT(org_id, business_key) DO UPDATE SET enabled = ?3, show_heatmaps = ?4, show_trend = ?5, show_audit = ?6, show_reviews = ?7, show_citations = ?8, show_ai = ?9, show_rivals = ?10, past_scans = ?11, pdf = ?12, hidden_keywords = ?13, updated_at = ?14`,
    )
    .bind(orgId, businessKey, b(s.on), b(s.sections.heatmaps), b(s.sections.trend), b(s.sections.audit), b(s.sections.reviews), b(s.sections.citations), b(s.sections.ai), b(s.sections.rivals), b(s.past), b(s.pdf), JSON.stringify(s.hiddenKeywords), now)
    .run();
}

/** The portal's link token, or null when it has none. */
export async function portalToken(db: D1, orgId: string, businessKey: string): Promise<string | null> {
  return (await db.prepare("SELECT share_token FROM business_shares WHERE org_id = ?1 AND business_key = ?2").bind(orgId, businessKey).first<{ share_token: string }>())?.share_token ?? null;
}

/** Make sure the portal has a link. An existing one is kept, so the address stays the same. `token` is used only for a new one. */
export async function ensureToken(db: D1, orgId: string, businessKey: string, token: string, now = new Date().toISOString()): Promise<string> {
  await db.prepare("INSERT OR IGNORE INTO business_shares (org_id, business_key, share_token, created_at) VALUES (?1, ?2, ?3, ?4)").bind(orgId, businessKey, token, now).run();
  return (await portalToken(db, orgId, businessKey))!;
}

/** "Make a new link": a new token at once. The old link stops working. */
export async function rotateToken(db: D1, orgId: string, businessKey: string, token: string, now = new Date().toISOString()): Promise<string> {
  await db.prepare("INSERT INTO business_shares (org_id, business_key, share_token, created_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(org_id, business_key) DO UPDATE SET share_token = ?3, created_at = ?4").bind(orgId, businessKey, token, now).run();
  return token;
}

/** The link and the switches go. Scans and the rest stay. */
export async function removePortal(db: D1, orgId: string, businessKey: string) {
  await db.batch([db.prepare("DELETE FROM business_shares WHERE org_id = ?1 AND business_key = ?2").bind(orgId, businessKey), db.prepare("DELETE FROM client_portals WHERE org_id = ?1 AND business_key = ?2").bind(orgId, businessKey)]);
}

/** The business's keywords that have scans, A to Z. */
export async function businessKeywords(db: D1, orgId: string, businessKey: string): Promise<string[]> {
  const { results } = await db.prepare("SELECT DISTINCT keyword FROM scans WHERE org_id = ?1 AND business_key = ?2 ORDER BY keyword").bind(orgId, businessKey).all<{ keyword: string }>();
  return results.map((r) => r.keyword);
}

export interface PortalState {
  /** On: it has a link and isn't switched off. */
  on: boolean;
  token: string | null;
  settings: PortalSettings;
  keywords: string[];
}

export async function portalState(db: D1, orgId: string, businessKey: string): Promise<PortalState> {
  const [token, settings, keywords] = await Promise.all([portalToken(db, orgId, businessKey), readPortal(db, orgId, businessKey), businessKeywords(db, orgId, businessKey)]);
  return { on: !!token && settings.on, token, settings, keywords };
}

/** Change the switches. Turning the portal on makes its link (with `newToken`) if it has none. Throws PortalInputError. */
export async function updatePortal(db: D1, orgId: string, businessKey: string, patch: unknown, newToken: () => string): Promise<PortalState> {
  const state = await portalState(db, orgId, businessKey);
  const next = applyPortalPatch(state.settings, patch, state.keywords);
  await savePortal(db, orgId, businessKey, next);
  const token = next.on && (patch as { on?: unknown }).on === true ? await ensureToken(db, orgId, businessKey, newToken()) : state.token;
  return { on: !!token && next.on, token, settings: next, keywords: state.keywords };
}

const rows = async <T>(db: D1, sql: string, ...args: unknown[]): Promise<T[]> => {
  try {
    const { results } = await db.prepare(sql).bind(...args).all<{ data: string }>();
    return results.map((r) => JSON.parse(r.data) as T);
  } catch {
    return []; // Table missing (migration not applied): that section has nothing to show.
  }
};

// Exports need only the latest visible scan per keyword, from the same source
// and history window as buildPortal. Keep full scan JSON out of the window sort.
async function exportScans(db: D1, orgId: string, key: string, hidden: string[], limit: number) {
  const { results } = await db.prepare(`
    WITH recent AS (
      SELECT id, keyword, created_at, json_extract(summary, '$.r') AS ranks,
        CASE json_extract(summary, '$.source') WHEN 'pack' THEN 'pack' ELSE 'maps' END AS source
      FROM scans WHERE org_id = ?1 AND business_key = ?2 AND status != 'running'
      ORDER BY created_at DESC LIMIT 600
    ), visible AS (
      SELECT id, keyword, row_number() OVER (PARTITION BY keyword ORDER BY created_at DESC) AS position
      FROM recent WHERE source = (SELECT source FROM recent ORDER BY created_at DESC LIMIT 1)
        -- toSummary encodes failures as -1. A null rank is an answered point.
        AND EXISTS (SELECT 1 FROM json_each(recent.ranks) WHERE value IS NOT -1)
        AND keyword NOT IN (SELECT value FROM json_each(?3))
    )
    SELECT data FROM scans WHERE org_id = ?1 AND id IN (
      SELECT id FROM visible WHERE position = 1 ORDER BY keyword COLLATE NOCASE LIMIT ?4
    ) ORDER BY created_at DESC
  `).bind(orgId, key, JSON.stringify(hidden), limit).all<{ data: string }>();
  return results.map((row) => JSON.parse(row.data) as Scan);
}

/** Everything the portal shows for one business of one workspace, filtered by its switches. */
export async function loadPortal(db: D1, orgId: string, business: Business | null, businessKey: string, settings: PortalSettings, now = Date.now(), exportLimit?: number): Promise<PortalData> {
  const on = settings.sections;
  const rank = on.heatmaps || on.trend;
  if (exportLimit) {
    const scans = rank ? await exportScans(db, orgId, businessKey, settings.hiddenKeywords, exportLimit) : [];
    const client = business ?? scans[0]?.business ?? { id: businessKey, name: "Your business", address: "", lat: 0, lng: 0 };
    return buildPortal({ business: client, settings, scans, audits: [], reviews: null, citations: null, ai: [], schedules: [], now });
  }
  const [scans, audits, reviews, citations, ai, schedules] = await Promise.all([
    rank ? rows<Scan>(db, "SELECT data FROM scans WHERE org_id = ?1 AND business_key = ?2 AND status != 'running' ORDER BY created_at DESC LIMIT 600", orgId, businessKey) : [],
    on.audit ? rows<Audit>(db, "SELECT data FROM gbp_audits WHERE org_id = ?1 AND business_key = ?2 ORDER BY created_at DESC LIMIT 2", orgId, businessKey) : [],
    on.reviews ? rows<ReviewRun>(db, "SELECT data FROM review_runs WHERE org_id = ?1 AND business_key = ?2 AND status = 'done' ORDER BY created_at DESC LIMIT 1", orgId, businessKey) : [],
    on.citations ? rows<CitationRun>(db, "SELECT data FROM citation_runs WHERE org_id = ?1 AND business_key = ?2 AND status = 'done' ORDER BY created_at DESC LIMIT 1", orgId, businessKey) : [],
    on.ai ? rows<AiRun>(db, "SELECT data FROM ai_runs WHERE org_id = ?1 AND business_key = ?2 AND status != 'running' ORDER BY created_at DESC LIMIT 10", orgId, businessKey) : [],
    rank
      ? db
          .prepare("SELECT keyword, next_run_at, active FROM schedules WHERE org_id = ?1 AND business_key = ?2")
          .bind(orgId, businessKey)
          .all<{ keyword: string; next_run_at: number; active: number }>()
          .then((r) => r.results.map((x) => ({ keyword: x.keyword, nextRunAt: new Date(x.next_run_at * 1000).toISOString(), active: !!x.active })))
          .catch(() => [])
      : [],
  ]);
  const b = business ?? scans[0]?.business ?? audits[0]?.business ?? reviews[0]?.business ?? citations[0]?.business ?? ai[0]?.business ?? { id: businessKey, name: "Your business", address: "", lat: 0, lng: 0 };
  return buildPortal({ business: b, settings, scans, audits, reviews: reviews[0] ?? null, citations: citations[0] ?? null, ai, schedules, now });
}
