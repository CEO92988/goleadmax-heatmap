/**
 * The spend guard: one ledger of what providers billed, and an optional monthly
 * cap checked before every paid run, wherever it starts (the browser, a
 * schedule, an agent over MCP).
 *
 * Every workspace has its own ledger and cap. Any tool that spends money does two things:
 *
 *   await assertBudget(db, ws, upTo)                 before the paid call; throws SpendCapError
 *   await charge(db, ws.id, toolId, runId, billedUsd) after it, with what the provider reported
 *
 * `ws` carries the workspace id and its plan: a free workspace runs on the
 * platform's key under a hidden monthly ceiling (lib/server/entitlements.ts).
 *
 * A month is a calendar month in UTC. The cap is compared against what is in
 * the ledger plus the queued grid points that have not been sent yet, so
 * several scans queued at once can't slip past it together. Calls already in
 * flight when the cap is reached still finish and are billed.
 *
 * No Next.js imports: the cron scheduler uses this too.
 */
import { fmtUsd, USD_PER_SERP_QUEUED } from "../../tools/geogrid/grid";
import { parseBusinessInput } from "../../tools/geogrid/parse";
import { BUSINESS_INFO_USD, MAPS_LOOKUP_USD } from "../../tools/geogrid/providers/provider";
import { isShortMapsLink } from "./maps-query";
import type { D1, D1Statement } from "./d1";
import { effectiveCap, PRO_PRICE, rulesFor, type Plan } from "./entitlements";
import { CAP_ROW, CEILING_ROW, parseCap } from "./settings";

/** Ledger id for business searches, which belong to no scan. */
export const LOOKUP_TOOL = "lookup";
export const MAX_LOOKUP_USD = BUSINESS_INFO_USD + MAPS_LOOKUP_USD;

/** Upper bound only. An empty Business Info response falls back to Maps. */
export function lookupUsd(query: string) {
  if (isShortMapsLink(query)) return MAX_LOOKUP_USD;
  const input = parseBusinessInput(query);
  if (input.kind === "coords") return 0;
  return input.placeId || input.cid ? MAX_LOOKUP_USD : MAPS_LOOKUP_USD;
}

/** UTC epoch seconds of the first moment of `now`'s month. */
export function monthStart(now = Date.now()) {
  const d = new Date(now);
  return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000);
}

/** "2026-11": the ledger row business lookups share for a month. */
export const monthKey = (now = Date.now()) => new Date(now).toISOString().slice(0, 7);

export interface Budget {
  /** Monthly cap in USD, or null for none. */
  capUsd: number | null;
  /** Billed so far this month. */
  spentUsd: number;
  /** Queued purchases and unconfirmed dispatches, including retries, at their source/depth price. */
  pendingUsd: number;
  /** False when the ledger tables are missing (migration 0005 not applied): nothing is recorded or capped. */
  ledger: boolean;
  /** The cap is the plan's platform ceiling, not one the workspace set. */
  ceiling?: boolean;
  /** Whose ceiling, for its message. */
  plan?: Plan;
}

const NO_LEDGER: Budget = { capUsd: null, spentUsd: 0, pendingUsd: 0, ledger: false };

/** Whose budget: the workspace and its plan (the plan can lower the cap). */
export interface Payer {
  id: string;
  plan: Plan;
  /**
   * Which key its tools run on. On the platform's, the plan's ceiling applies to everything in the
   * ledger. On its own, only its own cap applies, and included scans on the platform's key
   * (ledger tool ids ending INCLUDED, tasks of scans with key "platform") don't count toward it.
   * Assumed the platform's when missing.
   */
  creds?: { source: string };
}

/** Suffix on the ledger tool id of scans run on the platform's key: "geogrid:ours". */
export const INCLUDED = ":ours";

/** The ledger tool id for a scan's charges. */
export const scanTool = (key: "platform" | "own" | undefined) => (key === "platform" ? `geogrid${INCLUDED}` : "geogrid");

const holdCutoff = (now: number) => Math.floor(now / 1000) - 15 * 60;

export function leadHoldExpired(start: number, now: number) {
  return Math.floor(start / 1000) <= holdCutoff(now) || start / 1000 < monthStart(now);
}

const budgetSql = `SELECT (SELECT value FROM settings WHERE org_id = ?1 AND key = ?2) AS cap,
                (SELECT value FROM settings WHERE org_id = ?1 AND key = ?4) AS ceiling,
                (SELECT COALESCE(SUM(usd), 0) FROM spend WHERE org_id = ?1 AND at >= ?3 AND (tool <> 'lead_hold' OR at > ?7) AND (?5 = 0 OR tool NOT LIKE '%' || ?6)) AS spent,
                (SELECT COALESCE(SUM(CASE WHEN json_extract(s.data, '$.source') = 'pack'
                     THEN (CAST(MAX(1, COALESCE(json_extract(s.data, '$.depth'), 10)) AS INTEGER) + 9) / 10
                     ELSE (CAST(MAX(1, COALESCE(json_extract(s.data, '$.depth'), 20)) AS INTEGER) + 99) / 100 END), 0)
                 FROM scan_tasks t JOIN scans s ON s.id = t.scan_id AND s.org_id = t.org_id
                 WHERE t.org_id = ?1 AND t.state IN ('todo', 'dispatching')
                   AND (?5 = 0 OR COALESCE(json_extract(s.data, '$.key'), 'own') <> 'platform')) AS waiting`;
const budgetArgs = (payer: Payer, now: number) =>
  [payer.id, CAP_ROW, monthStart(now), CEILING_ROW, payer.creds?.source === "own" ? 1 : 0, INCLUDED, holdCutoff(now)];

type Limits = { cap: string | null; ceiling: string | null };

function budgetLimits(payer: Payer, row: Limits) {
  const own = parseCap(row.cap);
  // An admin can raise or lift the free plan's platform ceiling for one workspace ("none" lifts it).
  const ceilingUsd = row.ceiling === "none" ? Infinity : parseCap(row.ceiling);
  const capUsd = effectiveCap(payer.plan, own, ceilingUsd, (payer.creds?.source ?? "platform") === "platform");
  return { capUsd, ceiling: capUsd !== own };
}

// Keep the hold visible to every budget reader until queued tasks and lookup charges replace it.
export async function reserveLead(db: D1, payer: Payer, id: string, usd: number, dailyCap: number, now: number) {
  const limits = await db.prepare(
    `SELECT (SELECT value FROM settings WHERE org_id=?1 AND key=?2) AS cap,
            (SELECT value FROM settings WHERE org_id=?1 AND key=?3) AS ceiling`,
  ).bind(payer.id, CAP_ROW, CEILING_ROW).first<Limits>();
  if (!limits) return false;
  const { capUsd } = budgetLimits(payer, limits);
  // Recheck both settings in the write so a concurrent change fails closed.
  const result = await db.prepare(
    `INSERT INTO spend(org_id,tool,ref,at,usd)
     SELECT ?1,'lead_hold',?8,?9,?10 FROM (${budgetSql})
     WHERE cap IS ?11 AND ceiling IS ?12
       AND (?13 IS NULL OR spent + waiting * ?14 + ?10 <= ?13 + 1e-9)
       AND (SELECT count(*) FROM leads WHERE org_id=?1 AND created_at>=?15
            AND (scan_run_id IS NOT NULL OR id IN
              (SELECT ref FROM spend WHERE org_id=?1 AND tool='lead_hold' AND at > ?7))) < ?16`,
  ).bind(...budgetArgs(payer, now), id, Math.floor(now / 1000), usd, limits.cap, limits.ceiling,
    capUsd, USD_PER_SERP_QUEUED, new Date(now).toISOString().slice(0, 10), dailyCap).run();
  return !!result.meta?.changes;
}

export function releaseLead(db: D1, org: string, id: string) {
  return db.prepare("DELETE FROM spend WHERE org_id=?1 AND tool='lead_hold' AND ref=?2").bind(org, id);
}

/** A durable purchase claim. Settings, remaining budget and all rows are rechecked atomically. */
export async function reserveDispatch(db: D1, payer: Payer, points: { scan_id: string; i: number }[], now: number, includedPlatform = false): Promise<string | null> {
  const unavailable = "The spending budget could not be verified. No new grid work was sent.";
  if (!points.length) return unavailable;
  try {
    const row = await db.prepare(budgetSql).bind(...budgetArgs(payer, now))
      .first<Limits & { spent: number; waiting: number }>();
    if (!row) return unavailable;
    const limits = budgetLimits(payer, row);
    // Preserve the existing included-scan allowance policy, never an own-key bypass.
    const capUsd = includedPlatform && payer.creds?.source === "platform" ? null : limits.capUsd;
    const refused = capMessage({ ...limits, capUsd, plan: payer.plan, spentUsd: row.spent,
      pendingUsd: row.waiting * USD_PER_SERP_QUEUED, ledger: true }, 0);
    if (refused) return refused;
    const selection = `SELECT json_extract(value, '$.scan_id'), json_extract(value, '$.i') FROM json_each(?8)`;
    const result = await db.prepare(
      `UPDATE scan_tasks SET state = 'dispatching', posted_at = ?9, error = ?10
       WHERE org_id = ?1 AND state = 'todo' AND (scan_id, i) IN (${selection})
         AND (SELECT count(*) FROM scan_tasks WHERE org_id = ?1 AND state = 'todo'
              AND (scan_id, i) IN (${selection})) = ?15
         AND EXISTS (SELECT 1 FROM (${budgetSql})
              WHERE cap IS ?11 AND ceiling IS ?12
                AND (?13 IS NULL OR spent + waiting * ?14 <= ?13 + 1e-9))`,
    ).bind(...budgetArgs(payer, now), JSON.stringify(points), Math.floor(now / 1000),
      "Purchase dispatch started. If no provider task is recorded, reconcile the charge before retrying.",
      row.cap, row.ceiling, capUsd, USD_PER_SERP_QUEUED, points.length).run();
    return result.meta?.changes === points.length ? null
      : "The spending budget or queued grid changed before dispatch. No new work was sent.";
  } catch {
    return unavailable;
  }
}

/** One query: the workspace's cap, this month's total and what it has queued. Never throws. */
export async function readBudget(db: D1 | null | undefined, payer: Payer, now = Date.now()): Promise<Budget> {
  if (!db) return NO_LEDGER;
  try {
    const row = await db.prepare(budgetSql).bind(...budgetArgs(payer, now))
      .first<Limits & { spent: number; waiting: number }>();
    if (!row) return NO_LEDGER;
    return { ...budgetLimits(payer, row), plan: payer.plan, spentUsd: row.spent, pendingUsd: row.waiting * USD_PER_SERP_QUEUED, ledger: true };
  } catch {
    return NO_LEDGER;
  }
}

/** Why a run needing up to `needUsd` can't start, or null when it can. */
export function capMessage(budget: Budget, needUsd: number): string | null {
  if (budget.capUsd === null) return null;
  const used = budget.spentUsd + budget.pendingUsd;
  if (used + needUsd <= budget.capUsd + 1e-9) return null;
  if (budget.ceiling) {
    const plan = budget.plan ?? "free";
    if (plan === "free") return `This workspace has reached this month's free usage. Upgrade to Pro for ${PRO_PRICE} for 300 scans a month.`;
    if (rulesFor(plan).ownKey) return "This workspace has reached this month's included usage. Connect your own DataForSEO key in Settings to keep going, unlimited.";
    return `This workspace has reached this month's included usage. Wait for the new month.`;
  }
  return `Monthly spend cap reached: ${fmtUsd(used)} of ${fmtUsd(budget.capUsd)} is used this month and this needs up to ${fmtUsd(needUsd)}. Raise the cap in Settings to run it.`;
}

/**
 * Why a scan on `key` needing up to `needUsd` can't start, or null. On the workspace's own key: its
 * own cap. On the platform's key: the plan's ceiling (and its own cap) when that's all it has; when
 * it also has its own key, included scans are bounded by their count instead, so nothing here.
 */
export async function scanBudgetRefusal(db: D1 | null | undefined, payer: Payer, key: "platform" | "own", hasOwnKey: boolean, needUsd: number, now = Date.now()): Promise<string | null> {
  if (key === "platform" && hasOwnKey) return null;
  return capMessage(await readBudget(db, { id: payer.id, plan: payer.plan, creds: { source: key } }, now), needUsd);
}

/** Thrown when the monthly cap would be passed. Routes answer it with 402. */
export class SpendCapError extends Error {
  readonly status = 402;
  constructor(message: string) {
    super(message);
    this.name = "SpendCapError";
  }
}

/** Throws SpendCapError when a run needing up to `needUsd` would pass the workspace's monthly cap. */
export async function assertBudget(db: D1 | null | undefined, payer: Payer, needUsd: number, now = Date.now()): Promise<Budget> {
  const budget = await readBudget(db, payer, now);
  const refused = capMessage(budget, needUsd);
  if (refused) throw new SpendCapError(refused);
  return budget;
}

/** Statement that adds `usd` to a run's ledger row in a workspace, creating it on the first charge. */
export function chargeStatement(db: D1, orgId: string, tool: string, ref: string, usd: number, now = Date.now()): D1Statement {
  return db.prepare("INSERT INTO spend (org_id, tool, ref, at, usd) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(org_id, tool, ref) DO UPDATE SET usd = usd + ?5").bind(orgId, tool, ref, Math.floor(now / 1000), usd);
}

/** The same for several runs of one tool at once, as a single statement. */
export function chargeManyStatement(db: D1, orgId: string, tool: string, rows: { ref: string; usd: number }[], now = Date.now()): D1Statement {
  return db
    .prepare(
      `INSERT INTO spend (org_id, tool, ref, at, usd) SELECT ?1, ?2, json_extract(value, '$.ref'), ?3, json_extract(value, '$.usd') FROM json_each(?4) WHERE true
       ON CONFLICT(org_id, tool, ref) DO UPDATE SET usd = usd + excluded.usd`,
    )
    .bind(orgId, tool, Math.floor(now / 1000), JSON.stringify(rows));
}

/** Record what a provider billed to a workspace. Never throws: losing a ledger line must not lose the result that was paid for. */
export async function charge(db: D1 | null | undefined, orgId: string, tool: string, ref: string, usd: number | undefined, now = Date.now()) {
  if (!db || !usd || !(usd > 0)) return;
  try {
    await chargeStatement(db, orgId, tool, ref, usd, now).run();
  } catch (e) {
    console.warn("[spend] couldn't record a charge (is migration 0005 applied?)", e instanceof Error ? e.message : e);
  }
}

export interface SpendSummary {
  /** Billed this month, every tool. */
  monthUsd: number;
  /** Per ledger tool id, biggest first. `runs` is scans or audits; for lookups it is 1 per month. */
  tools: { tool: string; usd: number; runs: number }[];
}

export async function spendSummary(db: D1 | null | undefined, orgId: string, now = Date.now()): Promise<SpendSummary> {
  if (!db) return { monthUsd: 0, tools: [] };
  try {
    const { results } = await db.prepare("SELECT tool, SUM(usd) AS usd, COUNT(*) AS runs FROM spend WHERE org_id = ?1 AND at >= ?2 AND tool <> 'lead_hold' GROUP BY tool ORDER BY usd DESC").bind(orgId, monthStart(now)).all<{ tool: string; usd: number; runs: number }>();
    return { monthUsd: results.reduce((s, r) => s + r.usd, 0), tools: results };
  } catch {
    return { monthUsd: 0, tools: [] };
  }
}

/** This month's spend per UTC day and tool, for the Overview chart. `day` is 1-based. */
export async function spendByDay(db: D1 | null | undefined, orgId: string, now = Date.now()): Promise<{ tool: string; day: number; usd: number }[]> {
  if (!db) return [];
  const start = monthStart(now);
  try {
    const { results } = await db
      .prepare("SELECT tool, CAST((at - ?2) / 86400 AS INTEGER) + 1 AS day, SUM(usd) AS usd FROM spend WHERE org_id = ?1 AND at >= ?2 AND tool <> 'lead_hold' GROUP BY tool, day")
      .bind(orgId, start)
      .all<{ tool: string; day: number; usd: number }>();
    return results;
  } catch {
    return [];
  }
}
