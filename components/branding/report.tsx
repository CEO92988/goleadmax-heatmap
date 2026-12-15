"use client";

import { shareAsset } from "@/lib/branding/assets";
import { bookingUrl, qrGraphic } from "@/lib/branding/qr";
import { insights } from "@/tools/geogrid/insights";
import type { Scan } from "@/tools/geogrid/types";
import { useBranding } from "./brand";

export function PdfLink({ token }: { token: string }) {
  return (
    <a
      className="inline-flex min-h-11 items-center rounded-xl border border-border-strong bg-surface px-4 text-small font-semibold hover:bg-hover print:hidden"
      href={shareAsset(token, "pdf")}
      download="local-rank-report.pdf"
    >
      Download PDF
    </a>
  );
}

export function Booking() {
  const url = bookingUrl(useBranding().bookingUrl);
  const { size, path } = qrGraphic(url);
  return (
    <section className="report-panel mt-8 flex flex-wrap items-center justify-between gap-5 break-inside-avoid">
      <div className="min-w-0 flex-1 basis-52">
        <h2 className="text-h2 font-semibold tracking-tight">Review your coverage with us</h2>
        <a
          href={url}
          rel="noreferrer"
          target="_blank"
          className="mt-4 inline-flex min-h-12 items-center rounded-xl bg-accent px-5 font-semibold text-accent-fg"
        >
          Free strategy call ↗
        </a>
        <p className="mt-3 text-small text-fg-muted">{url}</p>
      </div>
      <svg
        role="img"
        aria-label="Scan to book a free strategy call"
        shapeRendering="crispEdges"
        className="size-36 rounded-lg bg-white text-black"
        viewBox={`0 0 ${size} ${size}`}
      >
        <path fill="currentColor" d={path} />
      </svg>
    </section>
  );
}

export function Visibility({ scan }: { scan: Scan }) {
  const { headline, lines, missing } = insights(scan);
  return (
    <section className="report-panel">
      <p className="text-small font-semibold text-fg-muted">
        {scan.keyword} {scan.provider === "mock" && " · Demo data"} {scan.status === "running" && " · Scan in progress"}
      </p>
      <h2 className="mt-2 text-[clamp(1.75rem,4vw,3.25rem)] leading-[1.08] font-semibold tracking-[-.035em]">{headline}</h2>
      {lines.length > 0 && (
        <ul className="mt-5 grid gap-4 text-[15px] leading-snug md:grid-cols-3">
          {lines.map((line, i) => (
            <li key={line} className={`border-l-2 pl-3 ${i === 2 && missing ? "border-rank-none" : "border-accent"}`}>
              {line}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
