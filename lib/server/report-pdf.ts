import { bookingUrl, qrMatrix } from "../branding/qr";
import { heatColor, heatmapLayout, type ImageBrand } from "../../tools/geogrid/heatmap-image";
import { insights } from "../../tools/geogrid/insights";
import { scanMetrics } from "../../tools/geogrid/grid";
import type { Scan } from "../../tools/geogrid/types";

export interface ReportData {
  name: string;
  date: string;
  scans: Scan[];
  demo: boolean;
  rivals?: { name: string; avg: number }[][];
  summary?: string;
}

// All serialized objects are ASCII. WinAnsi characters are octal escapes so
// stream lengths and cross-reference offsets are exact byte counts.
function literal(value: string) {
  return (
    "(" +
    Array.from(value.replace(/[–—]/g, "-").replace(/[’‘]/g, "'"))
      .map((c) => {
        const code = c.charCodeAt(0);
        if (code > 255) return "?";
        if (code > 126 || code < 32) return "\\" + code.toString(8).padStart(3, "0");
        return "()\\".includes(c) ? "\\" + c : c;
      })
      .join("") +
    ")"
  );
}
function rgb(hex: string) {
  return (
    hex
      .slice(1)
      .match(/../g)!
      .map((v) => (parseInt(v, 16) / 255).toFixed(3))
      .join(" ") + " rg"
  );
}
function serialize(objects: string[]) {
  let out = "%PDF-1.4\n";
  const offsets = ["0000000000 65535 f "];
  objects.forEach((obj, i) => {
    offsets.push(String(out.length).padStart(10, "0") + " 00000 n ");
    out += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const start = out.length;
  return new TextEncoder().encode(
    out + `xref\n0 ${offsets.length}\n${offsets.join("\n")}\ntrailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`,
  );
}

export function actions(scan?: Scan) {
  const m = scan && scanMetrics(scan);
  if (!m?.n)
    return [
      "Check the business location and service radius.",
      "Scan a core service keyword across that area.",
      "Review the first results before changing your listing.",
    ];
  return [
    m.found < m.n
      ? "Check that your profile lists the service searched in the missing spots."
      : "Keep the services on your profile current across the measured area.",
    m.top3 < m.n
      ? "Compare your categories with top listings where you missed the top three."
      : "Track the same keyword to see if your top-three positions hold.",
    "Repeat the scan on the same grid after edits and compare coverage.",
  ];
}

export const MAX_KEYWORD_PAGES = 12;
const MAX_COMPETITORS = 3;

export function reportPdf(data: ReportData, brand: ImageBrand, logoHex?: string) {
  const url = bookingUrl(brand.bookingUrl);
  const accent = brand.color || "#2bff6b",
    white = "#f5f5f5",
    muted = "#afb0ba",
    bg = "#0a0a0c",
    panel = "#17171e";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
  ];
  const pages: number[] = [];
  let stream = "";
  const draw = (s: string) => {
    stream += s + "\n";
  };
  const rect = (x: number, y: number, w: number, h: number, c: string) => draw(`${rgb(c)} ${x} ${y} ${w} ${h} re f`);
  const text = (x: number, y: number, value: string, size = 14, color = white, width = 520) => {
    // Compress long labels horizontally to fit the available column.
    const scale = Math.min(100, Math.floor((width * 100) / Math.max(1, value.length * size * 0.6)));
    draw(`BT /F${size >= 17 ? 2 : 1} ${size} Tf ${scale} Tz ${rgb(color)} ${x} ${y} Td ${literal(value)} Tj ET`);
  };
  function start(label: string) {
    stream = "";
    rect(0, 0, 612, 792, bg);
    rect(44, 753, 32, 4, accent);
    text(44, 727, label, 12, muted, 340);
    if (data.demo) text(468, 727, "DEMO DATA", 11, muted);
    text(44, 32, brand.footer || brand.name || "", 10, muted, 355);
    if (brand.credit) text(415, 32, "Made with HeatmapSEO", 9, muted);
    text(552, 32, String(pages.length + 1), 10, muted);
  }
  function end(link = false) {
    const id = objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}endstream`);
    const annotation = link
      ? `/Annots [<< /Type /Annot /Subtype /Link /Rect [40 100 574 630] /Border [0 0 0] /A << /S /URI /URI ${literal(url)} >> >>]`
      : "";
    pages.push(
      objects.push(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${id} 0 R ${annotation} >>`,
      ),
    );
  }
  const lead = data.scans[0];
  const story = lead ? insights(lead) : null;
  start("LOCAL SEARCH    /    " + data.date.slice(0, 10));
  if (logoHex) draw(`q 160 0 0 48 44 603 cm BI /W 320 /H 96 /CS /RGB /BPC 8 /F /AHx ID\n${logoHex}>\nEI Q`);
  text(44, 560, brand.name || (brand.hideBranding ? "" : "GoLeadMax by CEO929 Business Solutions"), 21, accent);
  text(44, 435, "Local Rank Report", 52);
  text(44, 365, "Prepared for", 16, muted);
  text(44, 316, data.name, 32);
  rect(44, 96, 524, 2, accent);
  end();
  start("EXECUTIVE SUMMARY");
  text(44, 637, story?.headline ?? data.summary ?? "No map results available", 32);
  if (lead) text(44, 593, lead.keyword + "   /   " + lead.createdAt.slice(0, 10), 18, accent);
  story?.lines.forEach((s, i) => {
    if (i !== 1 || !lead.lite) text(44, 536 - i * 38, s, 15);
  });
  rect(36, 112, 540, 252, panel);
  text(54, 317, "Recommended actions", 22);
  actions(lead).forEach((s, i) => {
    text(54, 259 - 50 * i, String(i + 1), 16, accent);
    text(82, 259 - 50 * i, s, 13, white, 462);
  });
  end();
  data.scans.slice(0, MAX_KEYWORD_PAGES).forEach((scan, index) => {
    const l = heatmapLayout(scan);
    start("KEYWORD   /   " + l.details.join("   /   "));
    text(44, 680, scan.keyword, 28);
    text(44, 647, l.headline, 18, accent);
    rect(44, 275, 524, 352, panel);
    for (const p of l.pins) {
      const step = 334 / l.size,
        x = 306 + ((p.i % l.size) - (l.size - 1) / 2) * step,
        y = 451 - (Math.floor(p.i / l.size) - (l.size - 1) / 2) * step;
      const r = Math.min(31, step * 0.39),
        k = r * 0.552285;
      draw(rgb(heatColor(p)));
      draw(
        `${x + r} ${y} m ${x + r} ${y + k} ${x + k} ${y + r} ${x} ${y + r} c ${x - k} ${y + r} ${x - r} ${y + k} ${x - r} ${y} c ${x - r} ${y - k} ${x - k} ${y - r} ${x} ${y - r} c ${x + k} ${y - r} ${x + r} ${y - k} ${x + r} ${y} c f`.replace(
          /\d+\.\d+/g,
          (n) => Number(n).toFixed(2),
        ),
      );
      text(x - r * 0.24 * p.label.length, y - r * 0.28, p.label, r * 0.84, bg);
    }
    text(44, 251, `Found   ${l.stats[2].value}      /      Top 3   ${l.stats[1].value}      /      Dash = outside the top ${scan.depth}`, 13, muted);
    const rivals = data.rivals?.[index] ?? l.rivals.map((r) => ({ name: r.name, avg: r.avgRank }));
    text(44, 208, "Business", 14, muted);
    text(470, 208, "Average rank", 14, muted);
    [{ name: data.name, avg: l.stats[0].value }, ...rivals.slice(0, MAX_COMPETITORS)].forEach((row, i) => {
      text(44, 181 - 25 * i, row.name, 14, i ? white : accent, 400);
      text(500, 181 - 25 * i, typeof row.avg === "number" ? row.avg.toFixed(1) : row.avg, 14, i ? white : accent);
    });
    text(44, 71, `Not found counts as ${scan.depth + 1} in averages. Failed and pending checks are excluded.`, 11, muted);
    end();
  });
  start("NEXT STEPS");
  text(44, 635, "Free strategy call", 42);
  text(44, 587, "Scan or click to choose a time.", 18, accent);
  const qr = qrMatrix(url),
    unit = 258 / (qr.length + 8);
  rect(177, 258, 258, 258, "#ffffff");
  draw("0 g");
  qr.forEach((row, y) =>
    row.forEach((v, x) => {
      if (v) draw(`${(177 + (x + 4) * unit).toFixed(2)} ${(516 - (y + 5) * unit).toFixed(2)} ${unit + 0.02} ${unit + 0.02} re`);
    }),
  );
  draw("f");
  url.match(/.{1,65}/g)?.forEach((s, i) => text(44, 204 - i * 17, s, 14));
  end(true);
  objects[1] = `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((id) => id + " 0 R").join(" ")}] >>`;
  return serialize(objects);
}
