import { summarySentence, type PortalData } from "../clients/portal";
import { fromSummary } from "../../tools/geogrid/scan";
import { gapOrder, insights } from "../../tools/geogrid/insights";
import type { Scan } from "../../tools/geogrid/types";
import type { Prospect } from "../../tools/prospects/types";
import { getClient } from "./clients";
import { loadPortal, readPortal } from "./portal";
import { prospectBundle } from "./prospects";
import { sharedRecord } from "./share";
import { domainOwner } from "./portal-domains";
import type { D1 } from "./d1";
import type { ReportData } from "./report-pdf";

export function portalReport(p: PortalData): ReportData {
  const keywords = p.keywords.filter((k) => k.scans.length);
  return {
    name: p.name,
    date: p.updatedAt ?? new Date().toISOString(),
    demo: p.demo,
    summary: p.summary
      ? summarySentence(p.summary)
          .map((s) => s.text)
          .join("")
      : undefined,
    scans: keywords.map((k) => fromSummary(k.scans.at(-1)!)),
    rivals: keywords.map((k) => k.rivals.at(-1)?.top ?? []),
  };
}

export async function sharedReport(db: D1, token: string, host: string | null) {
  const found = await sharedRecord(db, token);
  if (!found || (host && (await domainOwner(db, host)) !== found.orgId)) return null;
  const { orgId, data } = found;
  let report: ReportData | null = null;
  let portal: PortalData | null = null;
  if (found.kind === "business") {
    const settings = await readPortal(db, orgId, data);
    if (!settings.on) return { found, report, portal, off: true };
    const client = await getClient(db, orgId, data).catch(() => null);
    portal = await loadPortal(db, orgId, client?.business ?? null, data, settings);
    report = portalReport(portal);
  } else if (found.kind === "scan") {
    const scan = JSON.parse(data) as Scan;
    report = { name: scan.business.name, date: scan.createdAt, scans: [scan], demo: scan.provider === "mock" };
  } else if (found.kind === "prospect") {
    const { prospect, scans } = await prospectBundle(db, orgId, JSON.parse(data) as Prospect, true);
    report = { name: prospect.business.name, date: prospect.createdAt, scans: scans.sort(gapOrder), demo: prospect.provider === "mock" };
  }
  return { found, report, portal, off: false };
}

export function reportDescription(report: ReportData) {
  const s = report.scans[0];
  return (
    (report.demo ? "Demo data · " : "") + (s ? `${insights(s).headline} for “${s.keyword}”.` : report.summary || "No map results available yet.")
  );
}
