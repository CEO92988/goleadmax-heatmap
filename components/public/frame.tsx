import { mapBreakdown } from "./coverage";
import { SourceLink } from "./source-link";
import Link from "next/link";
import { bookingUrl } from "@/lib/branding/qr";
import { envOnly } from "@/tools/geogrid/providers";
import { ranksOf } from "@/tools/geogrid/grid";
import { insights } from "@/tools/geogrid/insights";
import type { Scan } from "@/tools/geogrid/types";
import "./public.css";

export function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div className="gl-public">
      <header>
        <Link href="/local-rank-heatmap" className="gl-brand">
          <svg aria-hidden width="28" height="28" viewBox="0 0 28 28">
            {Array.from({ length: 9 }, (_, i) => (
              <circle
                key={i}
                cx={5 + (i % 3) * 9}
                cy={5 + Math.floor(i / 3) * 9}
                r={i === 4 ? 4 : 2.6}
                fill="#2bff6b"
                opacity={i === 4 ? 1 : 0.45}
              />
            ))}
          </svg>
          GoLeadMax
        </Link>
        <a href={bookingUrl(envOnly("BOOKING_URL"))}>Book a review</a>
      </header>
      <main>{children}</main>
      <footer>
        <span>GoLeadMax by CEO929 Business Solutions</span>
        <a href="https://ceo929.com">ceo929.com</a>
        <SourceLink />
      </footer>
    </div>
  );
}
export function MapFigure({ scan, example = false }: { scan: Scan; example?: boolean }) {
  const ranks = ranksOf(scan, scan.targetIdx),
    size = scan.grid.size,
    summary = mapBreakdown(ranks, size),
    step = 420 / size,
    r = step * 0.324;
  return (
    <figure className="gl-map">
      <figcaption>
        <strong>{scan.keyword}</strong>
        <span>{example ? "Example on demo data" : scan.provider === "mock" ? "Demo data" : "Google Maps"}</span>
      </figcaption>
      <svg viewBox="0 0 480 436" role="img" aria-label={scan.keyword + " rank grid. " + insights(scan).headline + ". North is up."}>
        <defs>
          <pattern id="streets" width="96" height="85" patternUnits="userSpaceOnUse" patternTransform="rotate(-23)">
            <path stroke="#24252d" strokeWidth="2" d="M0 1H96M0 28H96M0 55H96M2 0V85M57 0V55M39 55V85" />
          </pattern>
        </defs>
        <rect width="480" height="436" fill="url(#streets)" />
        <path
          d="M-5 332L122 278Q161 262 199 270L274 284Q310 290 340 258L490 98M89 -10L156 153Q162 169 180 185L266 263Q288 283 293 309L318 449"
          stroke="#34353e"
          fill="none"
          strokeWidth="5"
        />
        {Array.from({ length: size * size }, (_, i) => {
          const rank = ranks.get(i),
            dx = (i % size) - (size - 1) / 2,
            dy = Math.floor(i / size) - (size - 1) / 2;
          const color = rank === undefined ? "#78787f" : !rank ? "#e5484d" : rank <= 3 ? "#2bff6b" : rank <= 10 ? "#f0c52b" : "#ff7a45";
          return (
            <g key={i} transform={`translate(${240 + dx * step} ${218 + dy * step})`}>
              <g className="gl-dot" style={{ animationDelay: (Math.hypot(dx, dy) * 700) / (size * 0.707) + "ms", color }}>
                <title>{rank === undefined ? "Unavailable" : rank ? "Rank " + rank : "Not found"}</title>
                <circle r={r} stroke={color} strokeWidth={rank ? 0 : 2} fill={rank ? color : "#111116"} />
                <text textAnchor="middle" y={r * 0.32} fontSize={r * 0.94} fill={rank ? "#04130a" : "#ddd"}>
                  {rank === undefined ? "?" : rank}
                </text>
              </g>
            </g>
          );
        })}
      </svg>
      <div className="gl-legend">
        {["Top 3", "4–10", "11+", "Not found"].map((label, i) => (
          <span key={label}>
            <i style={{ background: ["#2bff6b", "#f0c52b", "#ff7a45", "transparent"][i] }} />
            {label}
          </span>
        ))}
      </div>
      {!example && (
        <div style={{ padding: "1rem", lineHeight: 1.6 }}>
          <strong>Where to look first</strong>
          <p>{summary.checked} locations checked · {summary.skipped} unavailable</p>
          <p>Top three: {summary.top} · Positions 4–10: {summary.near} · Below tenth: {summary.deep} · Not found: {summary.absent}</p>
          {summary.peak > 0 && !summary.skipped && (
            <p>Check these areas first — {summary.areas.join(", ")}. Each has {summary.peak} {summary.peak === 1 ? "point" : "points"} in positions 4–10. Directions refer to the map center. Counts do not measure search volume.</p>
          )}
          <p>{summary.next}</p>
        </div>
      )}
      {example && <p>{insights(scan).headline}</p>}
    </figure>
  );
}
