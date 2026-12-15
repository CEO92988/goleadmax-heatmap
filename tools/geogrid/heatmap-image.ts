/**
 * The heatmap image of a scan: the business's rank at every grid point, drawn as the app's pins on a plain
 * map-coloured ground, with a header (business, keyword, date, grid) and a footer (average rank, top-3 share,
 * found share and the colour key). lib/server/heatmap-png.ts renders it to PNG for share links, the API and
 * MCP clients.
 *
 * This file only lays it out. `heatmapLayout` is the plain numbers, tested on their own, and `heatmapTree`
 * turns them into the element tree satori draws (no JSX, so Node can run the tests). No Next.js or server imports.
 */
import { createElement, type CSSProperties, type ReactElement, type ReactNode } from "react";
import { bookingUrl, qrGraphic } from "../../lib/branding/qr";
import { insights, leaderboard } from "./insights";
import { activePoints, fmtNum, ranksOf, scanMetrics } from "./grid";
import { DEVICE_LABEL, deviceOf, SOURCE_LABEL, sourceOf } from "./scan";
import type { Scan } from "./types";

/** Bump when the picture changes, so images cached under the old look are drawn again. */
export const HEATMAP_RENDER_VERSION = 2;

export const IMAGE_WIDTH = 1200;
const HEAD = 168;
const MAP = 960;
const FOOT = 152;
export const IMAGE_HEIGHT = HEAD + MAP + FOOT;
/** Room between the outermost pins and the edge of the map. */
const MAP_PAD = 40;

/**
 * The rank scale of the app's pins (app/globals.css, --rank-s1 … --rank-s8 in the light theme): stops at
 * ranks 1, 3, 5, 7, 10, 15, 20 and 50, and a rank between two stops mixes them in OKLab, as the CSS does.
 */
export const RANK_SCALE: readonly { rank: number; bg: string; fg: string }[] = [
  { rank: 1, bg: "#0d9353", fg: "#ffffff" },
  { rank: 3, bg: "#4fb548", fg: "#06270d" },
  { rank: 5, bg: "#b5cc3c", fg: "#1f2a04" },
  { rank: 7, bg: "#f0c22e", fg: "#3a2a00" },
  { rank: 10, bg: "#f39130", fg: "#3b1a00" },
  { rank: 15, bg: "#e85a3a", fg: "#ffffff" },
  { rank: 20, bg: "#d2333f", fg: "#ffffff" },
  { rank: 50, bg: "#8f1f33", fg: "#ffffff" },
];

/** The light theme's ink and lines (app/globals.css). */
const INK = {
  strong: "#232323",
  fg: "#3d3d3d",
  muted: "#5c5c5c",
  subtle: "#7f7f7f",
  border: "rgba(61,61,61,0.13)",
  borderStrong: "#d1d5db",
  line: "rgba(61,61,61,0.07)",
  land: "#f3f2ee",
  bad: "#d2333f",
  none: "#5e5e58",
  warnBg: "#fdf3d8",
  warn: "#9a6400",
};

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

function oklab(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => toLinear(c / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function fromOklab([L, a, b]: [number, number, number]): string {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return `#${rgb
    .map((c) =>
      Math.round(Math.min(1, Math.max(0, toGamma(c))) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/** `a` and `b` mixed in OKLab, `t` of the way to `b`: CSS color-mix(in oklab, b t%, a). */
export function mixOklab(a: string, b: string, t: number): string {
  const x = oklab(a);
  const y = oklab(b);
  return fromOklab([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]);
}

/** A rank's pin colours as hex, matching rankColors in tools/geogrid/scale.ts. */
export function pinColors(rank: number): { bg: string; fg: string } {
  const r = Math.max(1, rank);
  const k = Math.max(
    0,
    RANK_SCALE.findIndex((s, n) => n < RANK_SCALE.length - 1 && r <= RANK_SCALE[n + 1].rank),
  );
  const lo = RANK_SCALE[k];
  const hi = RANK_SCALE[k + 1];
  const t = Math.min(1, (r - lo.rank) / (hi.rank - lo.rank));
  if (t <= 0) return { bg: lo.bg, fg: lo.fg };
  if (t >= 1) return { bg: hi.bg, fg: hi.fg };
  return { bg: mixOklab(lo.bg, hi.bg, t), fg: t < 0.5 ? lo.fg : hi.fg };
}

export interface ImagePin {
  /** Lattice index (row * size + col). */
  i: number;
  x: number;
  y: number;
  /** Diameter, px. */
  d: number;
  /** rank: found; none: searched and not found (a dash); error: the point failed; pending: not back yet. */
  kind: "rank" | "none" | "error" | "pending";
  label: string;
  bg: string;
  fg: string;
  /** #1 gets a second ring in its own colour, as in the app. */
  first: boolean;
  /** The grid's centre point: the business's own location. */
  center: boolean;
}

export interface HeatmapLayout {
  headline: string;
  rivals: ReturnType<typeof leaderboard>;
  depth: number;
  width: number;
  height: number;
  pins: ImagePin[];
  shape: "square" | "circle";
  /** Points across. */
  size: number;
  /** Pixels between neighbouring points. */
  step: number;
  title: string;
  keyword: string;
  /** "Dec 14, 2026", "9×9 grid", "1 mi apart", "Google Maps", "Mobile" */
  details: string[];
  /** Still collecting: how many points are in. */
  progress: { done: number; total: number } | null;
  demo: boolean;
  stats: { label: string; value: string }[];
  /** A scale bar one grid step long. */
  scale: { px: number; label: string };
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const dateOf = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** Where everything goes, as plain numbers and strings. */
export function heatmapLayout(scan: Scan): HeatmapLayout {
  const { grid } = scan;
  const half = (grid.size - 1) / 2;
  const step = (MAP - 2 * MAP_PAD) / grid.size;
  const d = Math.min(76, Math.round(step * 0.78));
  const cx = IMAGE_WIDTH / 2;
  const cy = HEAD + MAP / 2;
  const ranks = ranksOf(scan, scan.targetIdx);
  const failed = new Set(scan.points.filter((p) => p.error).map((p) => p.i));
  const pins: ImagePin[] = activePoints(grid).map((p) => {
    const at = { i: p.i, x: cx + (p.col - half) * step, y: cy + (p.row - half) * step, d, first: false, center: p.col === half && p.row === half };
    if (failed.has(p.i)) return { ...at, kind: "error", label: "!", bg: "#ffffff", fg: INK.bad };
    if (!ranks.has(p.i)) return { ...at, kind: "pending", label: "", bg: INK.subtle, fg: INK.subtle };
    const rank = ranks.get(p.i) ?? null;
    if (rank === null) return { ...at, kind: "none", label: "–", bg: "#ffffff", fg: INK.none };
    return { ...at, kind: "rank", label: String(rank), ...pinColors(rank), first: rank === 1 };
  });
  const m = scanMetrics(scan);
  const running = scan.status === "running";
  return {
    headline: insights(scan).headline,
    rivals: leaderboard(scan),
    depth: scan.depth,
    width: IMAGE_WIDTH,
    height: IMAGE_HEIGHT,
    pins,
    shape: grid.shape,
    size: grid.size,
    step,
    title: scan.business.name,
    keyword: scan.keyword,
    details: [
      dateOf(scan.createdAt),
      `${grid.size}×${grid.size} ${grid.shape === "circle" ? "circle" : "grid"}`,
      `${fmtNum(grid.spacing, 2)} ${grid.unit} apart`,
      SOURCE_LABEL[sourceOf(scan)],
      DEVICE_LABEL[deviceOf(scan)],
    ],
    progress: running ? { done: scan.points.length, total: scan.total } : null,
    demo: scan.provider === "mock",
    stats: [
      { label: "Average rank", value: m.n && m.avgRank !== null ? m.avgRank.toFixed(1) : "–" },
      { label: "In the top 3", value: m.n ? pct(m.solv) : "–" },
      { label: "Found", value: m.n ? pct(m.foundPct) : "–" },
    ],
    scale: { px: step, label: `${fmtNum(grid.spacing, 2)} ${grid.unit}` },
  };
}

/** What the image carries of the workspace's white label (Settings → Whitelabel). */
export interface ImageBrand {
  /** The agency's name, shown when there is no logo. */
  name: string | null;
  /** A data URL. Only PNG, JPEG and SVG can be drawn; any other logo is left out and the name shown. */
  logo: string | null;
  /** "#rrggbb": a band across the top. */
  color: string | null;
  footer: string | null;
  footerUrl?: string;
  hideBranding?: boolean;
  /** "Made with HeatmapSEO" in the footer: on the hosted app, unless the link is white-labelled. */
  credit: boolean;
}

export const PLAIN_BRAND: ImageBrand = { name: null, logo: null, color: null, footer: null, credit: false };

const DRAWABLE_LOGO = /^data:image\/(?:png|jpeg|svg\+xml);base64,/;

type Style = CSSProperties & Record<string, unknown>;
const box = (style: Style, ...children: ReactNode[]): ReactElement => createElement("div", { style: { display: "flex", ...style } }, ...children);

export type ImageFormat = "standard" | "story" | "og";
export function imageLayout(scan: Scan, format: ImageFormat = "standard") {
  return { ...heatmapLayout(scan), ...(format === "story" ? { width: 1080, height: 1920 } : format === "og" ? { height: 630 } : {}) };
}

export function heatColor(p: ImagePin) {
  if (p.kind === "none") return "#ff4756";
  if (p.kind !== "rank") return "#64646e";
  const r = Number(p.label);
  return r <= 3 ? "#2bff6b" : r <= 7 ? "#ffda47" : r <= 10 ? "#ff923e" : "#ff6262";
}
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const muted = "#aaaab4";
const white = "#f5f5f5";
const panel = "#111116";
const at = (left: number, top: number): Style => ({ position: "absolute", left, top });
function line(x: number, y: number, text: string, size: number, color = white, width = 1100) {
  return box(
    {
      ...at(x, y),
      width,
      fontSize: size,
      fontWeight: size >= 32 ? 700 : 500,
      color,
      whiteSpace: "nowrap",
      overflow: "hidden",
      textOverflow: "ellipsis",
    },
    text,
  );
}
function mapPanel(l: HeatmapLayout, x: number, y: number, size: number) {
  const scale = size / MAP;
  return box(
    { ...at(x, y), width: size, height: size, background: panel, borderRadius: 30, border: "1px solid #34343c" },
    ...l.pins.map((p) => {
      const d = Math.min(size / 6, l.step * 0.68 * scale);
      const left = size / 2 + (p.x - IMAGE_WIDTH / 2) * scale - d / 2,
        top = size / 2 + (p.y - HEAD - MAP / 2) * scale - d / 2;
      const bg = heatColor(p);
      // Concentric low-opacity halos avoid a blur filter per point in resvg.
      return box(
        {
          ...at(left, top),
          width: d,
          height: d,
          borderRadius: d,
          background: bg,
          alignItems: "center",
          justifyContent: "center",
          fontWeight: 700,
          fontSize: d * 0.44,
          color: "#0a0a0c",
        },
        ...[1.55, 1.32, 1.15].map((f) =>
          box({ ...at(((1 - f) * d) / 2, ((1 - f) * d) / 2), width: d * f, height: d * f, borderRadius: d, background: bg, opacity: 0.09 }),
        ),
        p.label,
      );
    }),
  );
}
export function heatmapTree(l: HeatmapLayout, b: ImageBrand) {
  const story = l.height === 1920,
    og = l.height === 630;
  const accent = b.color || "#2bff6b";
  const logo =
    b.logo && DRAWABLE_LOGO.test(b.logo) ? createElement("img", { src: b.logo, width: 180, height: 54, style: { objectFit: "contain" } }) : null;
  const name = b.name || (b.hideBranding ? "Local Rank Report" : "GoLeadMax by CEO929 Business Solutions");
  const url = bookingUrl(b.footerUrl);
  const qr = qrGraphic(url);
  const side = story ? 984 : 436;
  const x = story ? 48 : 716,
    y = story ? 1280 : 350;
  const qrSize = qr.size * Math.max(2, Math.floor((story ? 196 : 164) / qr.size));
  const cta = story ? 1580 : 1018;
  const rows = l.rivals.length
    ? [{ name: l.title, avg: l.stats[0].value }, ...l.rivals.map((r) => ({ name: r.name, avg: r.avgRank.toFixed(1) }))]
    : [];
  const status = [l.demo ? "DEMO DATA" : "", l.progress ? `Collecting ${l.progress.done}/${l.progress.total}` : ""].filter(Boolean).join("   /   ");
  return box(
    { width: l.width, height: l.height, background: "#0a0a0c", fontFamily: "Inter Tight", color: white },
    box({ ...at(0, 0), width: l.width, height: 8, background: accent }),
    logo ? box(at(48, 36), logo) : line(48, 42, name, 26, accent, og ? 570 : side + 560),
    status && line(og ? 48 : l.width - 385, og ? 96 : 42, status, 21, muted, 330),
    line(48, og ? 155 : 110, "Prepared for " + l.title, og ? 32 : 36, white, og ? 570 : l.width - 96),
    line(48, og ? 218 : 164, l.keyword + "   /   " + l.details[0], 26, muted, og ? 560 : l.width - 96),
    og
      ? box({ ...at(48, 298), width: 560, fontWeight: 700, fontSize: 66, letterSpacing: -2 }, l.headline)
      : line(48, 218, l.headline, story ? 56 : 62, white, l.width - 96),
    mapPanel(l, og ? 650 : 48, og ? 64 : story ? 324 : 350, og ? 504 : story ? 910 : 630),
    !og &&
      box(
        { ...at(x, y), width: side, height: story ? 290 : 630, flexDirection: "column" },
        line(0, 0, l.details.slice(1, story ? 5 : 3).join("   /   "), 23, muted, side),
        line(0, 44, `Top 3   ${l.stats[1].value}   ·   Found   ${l.stats[2].value}`, 32, white, side),
        line(0, story ? 100 : 164, rows.length ? "BUSINESS   ·   AVERAGE RANK" : "AVERAGE RANK    " + l.stats[0].value, 18, muted, side),
        ...rows.map((r, i) =>
          box(
            {
              ...at(0, (story ? 128 : 210) + i * (story ? 34 : 66)),
              width: side,
              justifyContent: "space-between",
              color: i ? white : accent,
              fontSize: story ? 23 : 26,
              fontWeight: 600,
            },
            box({ width: side - 90, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }, clip(r.name, story ? 56 : 23)),
            box({}, r.avg),
          ),
        ),
        line(0, story ? 266 : 495, `Not found (–) counts as ${l.depth + 1} in averages`, 20, muted, side),
        !story && line(0, 560, l.details.slice(3).join("   /   "), 22, muted, side),
      ),
    !og &&
      box(
        { ...at(48, cta), width: l.width - 96, height: story ? 230 : 200, borderRadius: 24, background: panel, border: "1px solid #34343c" },
        line(32, 30, "Free strategy call", 46, accent, 650),
        box({ ...at(32, 100), width: l.width - 400, color: white, fontSize: url.length > 110 ? 16 : 26, wordBreak: "break-all" }, url),
        box(
          { ...at(l.width - 116 - qrSize, ((story ? 230 : 200) - qrSize) / 2), background: "#ffffff", width: qrSize, height: qrSize },
          createElement(
            "svg",
            { width: qrSize, height: qrSize, viewBox: `0 0 ${qr.size} ${qr.size}` },
            createElement("path", { fill: "#000000", d: qr.path }),
          ),
        ),
      ),
    !og &&
      line(48, story ? 1840 : 1235, [b.footer, b.credit ? "Made with HeatmapSEO" : null].filter(Boolean).join("   /   "), 19, muted, l.width - 96),
  );
}
