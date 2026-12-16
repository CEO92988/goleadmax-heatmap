import { cookies, headers } from "next/headers";
import { getDb, SHARE_TOKEN } from "@/lib/server/db";
import { leadReport, ownerCookie } from "@/lib/server/leads";
import { siteOrigin } from "@/lib/server/public-site";
import { bookingUrl, qrGraphic } from "@/lib/branding/qr";
import { reportLinks } from "@/lib/branding/report-links";
import { Frame, MapFigure } from "@/components/public/frame";
import { Copy, Poll } from "@/components/public/actions";
import { insights, leaderboard } from "@/tools/geogrid/insights";
import type { Scan } from "@/tools/geogrid/types";
import { envOnly } from "@/tools/geogrid/providers";
import { SEARCH_OPERATOR_MESSAGE } from "@/lib/search-input";

export const metadata = {
  title: "Your local rank report | GoLeadMax",
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
};
export const dynamic = "force-dynamic";
export default async function Result({ params }: PageProps<"/free-report/r/[leadToken]">) {
  const { leadToken } = await params;
  const db = await getDb();
  const reviewUrl = bookingUrl(envOnly("BOOKING_URL"));
  const secret = db && SHARE_TOKEN.test(leadToken) ? (await cookies()).get(ownerCookie(leadToken))?.value : undefined;
  const lead = db ? await leadReport(db, leadToken, secret) : null;
  if (!lead || ["running", "resolving"].includes(lead.status))
    return (
      <Frame>
        <div className="gl-status">
          <h1>Request received</h1>
          <Poll bookingHref={reviewUrl} />
        </div>
      </Frame>
    );
  if (!lead.data || !lead.share_token)
    return (
      <Frame>
        <div className="gl-status">
          <h1>Thank you for your request</h1>
          <p>
            {lead.status === "pending_budget"
              ? "We saved your request. The scan is on hold."
              : lead.status === "no_match"
                ? "We couldn’t match that name to a Google listing."
                : lead.status === "unsupported_query"
                  ? SEARCH_OPERATOR_MESSAGE
                : "This report is unavailable."}{" "}
            {lead.status === "unsupported_query" && <><a href="/free-report">Update your request.</a>{" "}</>}
            <a href={reviewUrl}>Book a review with CEO929 Business Solutions.</a>
          </p>
        </div>
      </Frame>
    );
  const scan = JSON.parse(lead.data) as Scan;
  const { headline, lines } = insights(scan),
    rivals = leaderboard(scan);
  const links = reportLinks(siteOrigin(await headers()), lead.share_token);
  const qr = qrGraphic(reviewUrl);
  return (
    <Frame>
      <div className="gl-hero">
        <div>
          <h1>{headline}</h1>
          <p>
            {scan.business.name} · {scan.keyword}
            {scan.provider === "mock" ? " · Demo data" : ""}
            {scan.status === "partial" ? " · Partial results" : ""}
          </p>
          <p>
            {lines[0]} {lines[2]}
          </p>
          <div className="gl-actions">
            <a className="gl-cta" href={links.pdfUrl}>
              Download PDF
            </a>
            <a href={links.shareUrl}>Full report</a>
            <Copy value={links.shareUrl} label="Copy share link" />
          </div>
        </div>
        <MapFigure scan={scan} />
      </div>
      <section>
        <h2>Who else appears nearby?</h2>
        <div>
          {rivals.length ? (
            <>
              <p>Share of checked locations in the top three</p>
              <ul className="gl-rivals">
                {rivals.map((r) => (
                  <li key={r.idx}>
                    {r.name}
                    <strong>{Math.round(r.solv * 100)}%</strong>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p>No competing listings were available.</p>
          )}
        </div>
      </section>
      <section>
        <h2>Where can you improve?</h2>
        <div>
          <p>Review the gaps on your map with CEO929 Business Solutions.</p>
          <div className="gl-actions">
            <a href={reviewUrl} className="gl-cta">
              Book a review
            </a>
            <svg className="gl-qr" role="img" aria-label="Scan to book a review" viewBox={`0 0 ${qr.size} ${qr.size}`}>
              <path d={qr.path} fill="black" />
            </svg>
          </div>
        </div>
      </section>
    </Frame>
  );
}
