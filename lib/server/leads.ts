import type { ReportInput } from "@/lib/lead-input";
import { reportLinks } from "@/lib/branding/report-links";
import { estimateCost } from "@/tools/geogrid/grid";
import { parseBusinessInput } from "@/tools/geogrid/parse";
import { getProvider } from "@/tools/geogrid/providers";
import { DEFAULT_ZOOM } from "@/tools/geogrid/providers/provider";
import { newShareToken, type D1 } from "./db";
import { scanUnits } from "./entitlements";
import { isShortMapsLink, mapsQuery } from "./maps-query";
import type { AgentCtx } from "./mcp/tool";
import { sha256Hex } from "./secrets";
import { reportSettings } from "./report-settings";
import { queuedScan } from "./scheduler";
import { chargeStatement, LOOKUP_TOOL, lookupUsd, leadHoldExpired, monthKey, releaseLead, reserveLead } from "./spend";
import { claimScan, returnAllowance } from "./tenant";
import { hasPaidBusinessSearchOperator, hasPaidSearchOperator, SEARCH_OPERATOR_MESSAGE } from "../search-input";

export async function ipHash(ip: string, salt: string) {
  if (!salt) throw Error("Missing hash key");
  const bytes = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", bytes.encode(salt), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return Buffer.from(await crypto.subtle.sign("HMAC", key, bytes.encode("lead-ip:" + ip))).toString("hex");
}
export const canReadLeads = (role: string, admin: boolean) => role === "owner" || role === "admin" || admin;

export const ownerCookie = (token: string) => `__Secure-lead-${token}`;
export const RECEIPT_TTL_SECONDS = 24 * 60 * 60;

// The public token never appears in workspace listings or in the reversible share URL.
export async function createReport(ctx: AgentCtx, input: ReportInput, hash?: string, maxCostUsd?: number) {
  // Keep the guard here as well as in request schemas: direct callers and short
  // link destinations must not reach an unpriced, premium operator search.
  if (hasPaidBusinessSearchOperator(input.business) || [input.keyword, input.city, input.state ?? ""].some(hasPaidSearchOperator)) {
    throw new Error(SEARCH_OPERATOR_MESSAGE);
  }
  const { db, org, demo, payer } = ctx;
  const { dailyCap, ipCap, gridSize: size } = await reportSettings(db, org);
  const now = Date.now(),
    created = new Date(now).toISOString(),
    id = crypto.randomUUID(),
    leadToken = newShareToken();
  const publicForm = "consent" in input;
  const ownerSecret = publicForm ? newShareToken() : undefined;
  const utm = publicForm ? input : null;
  // Count and insert in one SQLite statement so concurrent requests cannot share the final slot.
  // A public email is unverified contact data, not an ownership or deduplication key.
  // Branching on it makes the receipt an oracle for previous submissions.
  const result = await db
    .prepare(
      `INSERT INTO leads(id,org_id,created_at,lead_token,name,business,email,phone,city,state,keyword,source,ip_hash,consent,status,utm_source,utm_medium,utm_campaign,utm_term,utm_content,owner_hash)
 SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,'resolving',?15,?16,?17,?18,?19,?23
 WHERE (SELECT count(*) FROM leads WHERE org_id=?2 AND created_at>=?20) < ?21
 AND (?13 IS NULL OR (SELECT count(*) FROM leads WHERE org_id=?2 AND created_at>=?20 AND ip_hash=?13) < ?22)
 AND (?24=1 OR ?7 IS NULL OR NOT EXISTS(SELECT 1 FROM leads WHERE org_id=?2 AND created_at>=?20 AND email=?7))`,
    )
    .bind(
      id,
      org,
      created,
      leadToken,
      input.name ?? null,
      input.business,
      input.email ?? null,
      input.phone ?? null,
      input.city,
      input.state ?? null,
      input.keyword,
      publicForm ? "public" : "mcp",
      hash ?? null,
      Number(publicForm),
      utm?.utm_source ?? null,
      utm?.utm_medium ?? null,
      utm?.utm_campaign ?? null,
      utm?.utm_term ?? null,
      utm?.utm_content ?? null,
      created.slice(0, 10),
      dailyCap,
      ipCap,
      ownerSecret ? await sha256Hex(ownerSecret) : null,
      Number(publicForm),
    )
    .run();
  const base = { leadId: id, leadToken, ownerSecret, demo };
  if (!result.meta?.changes) return null;
  console.info("[notification-intent]", { leadId: id, source: publicForm ? "public" : "mcp" });
  let reserved = false, billed = 0;
  function settlement() {
    return [
      ...(reserved ? [releaseLead(db, org, id)] : []),
      ...(billed ? [chargeStatement(db, org, LOOKUP_TOOL, monthKey(now), billed, now)] : []),
    ];
  }
  async function stop(status: string, error?: string) {
    await db.batch([
      ...settlement(),
      db.prepare("UPDATE leads SET status=?1 WHERE id=?2 AND org_id=?3").bind(status, id, org),
    ]);
    return { ...base, status, scanIds: [] as string[], ...(error ? { error } : {}) };
  }
  try {
    let query = input.business;
    if (!demo) {
      if (parseBusinessInput(query).kind === "text" && !/^https?:\/\//i.test(query)) query = [query, input.city, input.state].filter(Boolean).join(", ");
      // A short link can resolve to a more expensive Place ID. Reserve before fetching it.
      const short = isShortMapsLink(query);
      const lookup = lookupUsd(query);
      const estimate = lookup + estimateCost(size * size, 1, 20, "queued", "maps").usd;
      if (!publicForm && (maxCostUsd ?? 0) < estimate) return stop("pending_budget");
      reserved = await reserveLead(db, payer, id, estimate, dailyCap, now);
      if (!reserved) return stop("pending_budget");
      if (short) query = await mapsQuery(query);
    }
    if (hasPaidBusinessSearchOperator(query)) return stop("unsupported_query", SEARCH_OPERATOR_MESSAGE);
    const [business] = await getProvider(ctx.creds).searchBusinesses(query, undefined, usd => { billed += usd; });
    if (!business) return stop("no_match");
    const units = scanUnits(size * size);
    const claim = demo
      ? null
      : ctx.keys
        ? await claimScan(db, org, payer.plan, ctx.keys, units, size, now)
        : { refusal: "Missing credentials" };
    if (claim && "refusal" in claim) return stop("pending_budget");
    const scanId = crypto.randomUUID().replaceAll("-", ""),
      token = newShareToken();
    try {
      const { scan, statements } = queuedScan(db, org, {
        id: scanId,
        business,
        keyword: input.keyword,
        grid: { shape: "square", size, unit: "mi", spacing: 1, center: { lat: business.lat, lng: business.lng }, disabled: [] },
        source: "maps",
        device: "mobile",
        depth: 20,
        zoom: DEFAULT_ZOOM,
        now,
        mock: demo,
        key: claim?.key,
      });
      // The lookup or allowance claim may have outlived the original reservation.
      if (claim && leadHoldExpired(now, Date.now())) {
        await returnAllowance(db, org, claim.allowance, units, now);
        return stop("pending_budget");
      }
      await db.batch([
        ...settlement(),
        ...statements,
        db.prepare("UPDATE scans SET share_token=?1 WHERE org_id=?2 AND id=?3").bind(token, org, scanId),
        db
          .prepare("UPDATE leads SET status=?1,scan_run_id=?2,scan_ids=?3,share_token=?4 WHERE org_id=?5 AND id=?6")
          .bind(scan.status, scanId, JSON.stringify([scanId]), token, org, id),
      ]);
      return { ...base, status: scan.status, scanIds: [scanId], ...reportLinks(ctx.origin, token) };
    } catch (error) {
      if (claim) await returnAllowance(db, org, claim.allowance, units, now);
      throw error;
    }
  } catch {
    return stop("failed");
  }
}

export async function leadReport(db: D1, token: string, ownerSecret?: string) {
  if (!ownerSecret) return null;
  return db
    .prepare(
      `SELECT l.status,s.share_token,s.data FROM leads l LEFT JOIN scans s
 ON l.org_id=s.org_id AND s.id=l.scan_run_id AND s.share_token=l.share_token
 WHERE l.lead_token=?1 AND l.owner_hash=?2 AND l.created_at>?3`,
    )
    .bind(token, await sha256Hex(ownerSecret), new Date(Date.now() - RECEIPT_TTL_SECONDS * 1000).toISOString())
    .first<{ status: string; share_token: string | null; data: string | null }>();
}
export async function listLeads(db: D1, org: string, origin: string, limit = 100, offset = 0) {
  const { results } = await db
    .prepare(
      `SELECT l.id,l.created_at,l.name,l.business,l.email,l.phone,l.keyword,l.city,l.state,l.source,l.status,l.scan_ids,l.email_verified_at,l.business_review_status,l.business_review_source,s.share_token FROM leads l
 LEFT JOIN scans s ON l.org_id=s.org_id AND s.id=l.scan_run_id AND s.share_token=l.share_token
 WHERE l.org_id=?1 ORDER BY l.created_at DESC,l.id LIMIT ?2 OFFSET ?3`,
    )
    .bind(org, limit, offset)
    .all<{
      id: string;
      name: string | null;
      business: string;
      email: string | null;
      phone: string | null;
      keyword: string;
      city: string;
      state: string;
      status: string;
      email_verified_at: string | null;
      business_review_status: string;
      business_review_source: string | null;
      scan_ids: string;
      share_token: string | null;
    }>();
  return results.map(({ share_token, scan_ids, ...lead }) => ({
    ...lead,
    scanIds: JSON.parse(scan_ids) as string[],
    links: share_token ? reportLinks(origin, share_token) : null,
  }));
}
