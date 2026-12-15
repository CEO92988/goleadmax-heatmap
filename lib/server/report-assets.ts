import { cachedRender, renderKey } from "./render-cache";
import { preview } from "./preview";
import { createElement } from "react";
import { ImageResponse } from "next/og";
import { getDb, SHARE_TOKEN, type D1 } from "./db";
import { PORTAL_HOST_HEADER } from "./gate";
import { heatmapPngResponse, imageBrand, heatmapFonts } from "./heatmap-png";
import { orgPlan } from "./tenant";
import { reportPdf } from "./report-pdf";
import { sharedReport, reportDescription } from "./shared-report";
import { rasterReportLogo, reportLogo } from "../branding/report-logo";
import { decodePng } from "./png";

const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" };
export function iconSvg(logo: string | null, color: string | null) {
  const mark = reportLogo(logo)
    ? `<image href="${logo}" width="64" height="64"/>`
    : `<circle cx="32" cy="32" r="22" fill="${color || "#2bff6b"}" opacity=".2"/><circle cx="32" cy="32" r="13" fill="${color || "#2bff6b"}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#0a0a0c"/>${mark}</svg>`;
}

async function coverLogo(src: string | null) {
  if (!rasterReportLogo(src)) return;
  try {
    const image = new ImageResponse(
      createElement(
        "div",
        { style: { display: "flex", background: "#0a0a0c" } },
        createElement("img", { src, width: 320, height: 96, style: { objectFit: "contain" } }),
      ),
      { width: 320, height: 96 },
    );
    const decoded = await decodePng(new Uint8Array(await image.arrayBuffer()));
    if (!decoded) return;
    let hex = "";
    decoded.rgba.forEach((v, i) => {
      if (i % 4 !== 3) hex += v.toString(16).padStart(2, "0");
    });
    return hex;
  } catch {
    return;
  }
}

export async function reportAsset(req: Request, token: string, format: string, database: () => Promise<D1 | null> = getDb) {
  const gone = () => new Response("Report unavailable", { status: 404, headers });
  const query = new URL(req.url).searchParams;
  const mini = format === "email-preview" || format === "gif";
  if (!mini && format !== "icon" && format !== "story" && format !== "pdf" && format !== "og") return gone();
  if (query.size && (query.size !== 1 || query.get("format") !== format)) return gone();
  const db = SHARE_TOKEN.test(token) ? await database() : null;
  if (!db) return gone();
  const host = req.headers.get(PORTAL_HOST_HEADER);
  const result = await sharedReport(db, token, host, mini ? "story" : format);
  if (!result || result.off) return gone();
  const { report, found } = result;
  const brand = await imageBrand(db, found.orgId, await orgPlan(db, found.orgId).catch(() => "free" as const), host);
  if (format === "icon")
    return new Response(iconSvg(brand.logo, brand.color), {
      headers: { ...headers, "Content-Type": "image/svg+xml", "Content-Security-Policy": "default-src 'none'; img-src data:; sandbox" },
    });
  if (!report) return gone();
  const origin = new URL(req.url).origin;
  return cachedRender(renderKey(origin, token, format, report, brand), async () => {
    if (format === "pdf") {
      return new Response(reportPdf(report, brand, await coverLogo(brand.logo)), {
        headers: { ...headers, "Content-Type": "application/pdf", "Content-Disposition": 'attachment; filename="local-rank-report.pdf"' },
      });
    }
    const scan = report.scans[0];
    if (format === "og" && !scan) {
      const fonts = await heatmapFonts(origin);
      return new ImageResponse(
        createElement(
          "div",
          {
            style: {
              display: "flex",
              flexDirection: "column",
              padding: 80,
              background: "#0a0a0c",
              color: "#f5f5f5",
              width: 1200,
              height: 630,
              fontSize: 54,
            },
          },
          createElement(
            "div",
            { style: { color: brand.color || "#2bff6b", fontSize: 32 } },
            brand.name || (brand.hideBranding ? "Local Rank Report" : "GoLeadMax"),
          ),
          createElement("div", { style: { marginTop: 70 } }, report.name),
          createElement("div", { style: { fontSize: 32, marginTop: 40 } }, reportDescription(report)),
        ),
        { width: 1200, height: 630, headers, ...(fonts.length ? { fonts } : {}) },
      );
    }
    if (!scan) return gone();
    if (mini)
      return new Response(await preview(scan, origin, format === "gif"), {
        headers: { ...headers, "Content-Type": format === "gif" ? "image/gif" : "image/png" },
      });
    return heatmapPngResponse(scan, found.orgId, brand, { format, origin, audience: "public", headers });
  });
}
