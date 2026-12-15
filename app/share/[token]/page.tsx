import { publicScan } from "@/lib/server/share";
import { indexShares } from "@/lib/server/indexing";
import { siteOrigin } from "@/lib/server/public-site";
import { envOnly } from "@/tools/geogrid/providers";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { BrandingProvider } from "@/components/branding/brand";
import { MadeWithBadge } from "@/components/branding/made-with";
import { ShareView } from "@/components/geogrid/share-view";
import { ClientPortal } from "@/components/portal/client-portal";
import { PortalOff } from "@/components/portal/portal-off";
import { SharedProspect } from "@/components/prospects/shared-prospect";
import { EMPTY_BRANDING } from "@/lib/branding/types";
import { readBranding } from "@/lib/server/branding";
import { getDb, SHARE_TOKEN } from "@/lib/server/db";
import { can, rulesFor } from "@/lib/server/entitlements";
import { cache } from "react";
import { shareAsset } from "@/lib/branding/assets";
import { sharedReport, reportDescription } from "@/lib/server/shared-report";
import { PORTAL_HOST_HEADER } from "@/lib/server/gate";
import { orgPlan } from "@/lib/server/tenant";

export const dynamic = "force-dynamic";

// A shared scan or audit is for whoever holds the link. Keep it out of search engines.
const PRIVATE: Metadata = {
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: "no-referrer",
};

/**
 * The record behind the link, its workspace's branding, and whether it carries the free plan's badge.
 * On an agency's own domain (white-label add-on) only that agency's links open, with no HeatmapSEO name.
 */
const load = cache(async (token: string) => {
  const db = await getDb();
  const host = (await headers()).get(PORTAL_HOST_HEADER);
  const result = db && SHARE_TOKEN.test(token) ? await sharedReport(db, token, host) : null;
  if (!db || !result || result.off) return { result, branding: EMPTY_BRANDING, badge: false, whiteLabel: false };
  const id = result.found.orgId;
  const plan = await orgPlan(db, id).catch(() => "free" as const);
  const branding = host || can(plan, "branding") ? await readBranding(db, id) : EMPTY_BRANDING;
  return {
    result,
    indexed: await indexShares(db, id).catch(() => false),
    branding: host ? { ...branding, hideBranding: true } : branding,
    badge: !host && rulesFor(plan).badge,
    whiteLabel: !!host,
  };
});

export async function generateMetadata(props: PageProps<"/share/[token]">): Promise<Metadata> {
  const { token } = await props.params;
  const { result, indexed } = await load(token);
  const origin = siteOrigin(await headers());
  const base: Metadata = {
    ...PRIVATE,
    ...(indexed ? { robots: { index: true, follow: true }, alternates: { canonical: origin + "/share/" + token } } : {}),
    icons: { icon: shareAsset(token, "icon") },
  };
  const report = result?.report;
  const h = await headers();
  const host = h.get("host");
  if (!report || !host) return { ...base, title: "Local SEO report" };
  const title = report.name + ": local rank report";
  const description = reportDescription(report);
  const image = {
    url: origin + shareAsset(token, "og"),
    width: 1200,
    height: 630,
    alt: title,
  };
  return {
    ...base,
    title,
    description,
    openGraph: { title, description, type: "website", images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image.url] },
  };
}

/**
 * Every share link lands here. The workspace's branding (Settings → Whitelabel)
 * is read on the server and handed to the page, so the public view needs no
 * call to anything behind sign-in. Links from a free workspace carry a
 * "Made with HeatmapSEO" badge. A business link is the client portal: rendered
 * here on the server, as the client's Settings tab says (off, sections, keywords).
 */
export default async function SharePage(props: PageProps<"/share/[token]">) {
  const { token } = await props.params;
  const { result, branding, badge, whiteLabel } = await load(token);
  if (!result) notFound();
  if (result.off) return <PortalOff />;
  return (
    <div className="report-theme">
      <BrandingProvider value={{ ...branding, bookingUrl: envOnly("BOOKING_URL") }}>
        {result?.portal ? (
          <ClientPortal token={token} data={result.portal} credit={!whiteLabel && (badge || !branding.hideBranding)} />
        ) : result?.found.kind === "prospect" ? (
          <SharedProspect token={token} />
        ) : (
          <ShareView
            key={token}
            token={token}
            initial={result.found.kind === "scan" && result.report?.scans[0] ? publicScan(result.report.scans[0]) : undefined}
          />
        )}
        {!result?.portal && badge && <MadeWithBadge />}
      </BrandingProvider>
    </div>
  );
}
