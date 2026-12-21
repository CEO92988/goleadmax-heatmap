import { headers } from "next/headers";
import type { Metadata } from "next";
import { answers, copy, exampleScan, faq, schema } from "@/lib/marketing";
import { siteOrigin } from "@/lib/server/public-site";
import { Frame, MapFigure } from "./frame";
import { ReportForm } from "./form";
import { getDb } from "@/lib/server/db";
import { appEnv } from "@/lib/server/workspace";
import { loadOrg, workspaceCreds, isDemo } from "@/lib/server/tenant";
import { envOnly } from "@/tools/geogrid/providers";
import { bookingUrl } from "@/lib/branding/qr";
import { verificationConfig } from "@/lib/server/report-verification";

export async function metadataFor(path: keyof typeof copy): Promise<Metadata> {
  const canonical = siteOrigin(await headers()) + path;
  const images = [{ url: canonical + "/og.png", width: 1200, height: 630, alt: "Example Google Maps rank heatmap on demo data" }];
  return {
    ...copy[path],
    robots: { index: true, follow: true },
    alternates: { canonical },
    openGraph: { ...copy[path], url: canonical, type: "website", images },
    twitter: { ...copy[path], card: "summary_large_image", images },
  };
}
async function mode() {
  const db = await getDb(),
    env = appEnv();
  if (!db || !verificationConfig(env, envOnly("PUBLIC_SITE_URL"))) return "offline";
  const id = envOnly("LEAD_WORKSPACE_ID");
  const org = id && (await loadOrg(db, id));
  if (!org) return "offline";
  return isDemo((await workspaceCreds(db, env, org.id, org.plan)).creds) ? "demo" : "live";
}
export async function Marketing({ path, destination = "/free-report" }: { path: keyof typeof copy; destination?: string }) {
  const origin = siteOrigin(await headers()),
    free = path === "/free-report",
    state = free ? await mode().catch(() => "offline") : null;
  const cta = (
    <a className="gl-cta" href={free ? "#request" : destination}>
      Get your free local rank report
    </a>
  );
  return (
    <Frame>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(schema(origin, path)).replace(/</g, "\\u003c") }}
      />
      <div className="gl-hero">
        <div>
          <h1>{free ? "Get your free local rank report" : "See where customers can’t find you on Google Maps"}</h1>
          <p>
            {free
              ? "Enter your listing as it appears on Google. Pick a service to see how your visibility changes across town."
              : "A homeowner across town may see a different plumber first. Check the same search from streets around your business and see where your listing drops out."}
          </p>
          {free ? (
            <>
              {state === "demo" && <p role="status">Demo mode is on. You’ll see sample rankings.</p>}
            </>
          ) : (
            cta
          )}
        </div>
        {free ? <ReportForm available={state !== "offline"} bookingHref={bookingUrl(envOnly("BOOKING_URL"))} /> : <MapFigure scan={exampleScan()} example />}
      </div>
      {answers.map(([question, answer], i) => (
        <section key={question}>
          <h2>{question}</h2>
          <div>
            <p>{answer}</p>
            {!i && (
              <ol>
                <li>Enter your listing and city.</li>
                <li>Choose a service customers search for.</li>
                <li>Compare rankings across the map.</li>
              </ol>
            )}
          </div>
        </section>
      ))}
      <section id="faq">
        <h2>What else should I know?</h2>
        <div>
          <p>
            Use the map as a snapshot of the search you chose. Rankings can change with location and time, and the results for one
            service may look different for another. These answers explain how to choose a phrase, read the dots and keep your report.
          </p>
          {faq.map(([q, a]) => (
            <details key={q}>
              <summary>{q}</summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </section>
      <section>
        <h2>Where should you look first?</h2>
        <div>
          <p>
            Start with a neighborhood where you’d like more work. Check how your business appears for the service you want to sell
            there. If you want help making changes, CEO929 Business Solutions is an implementation practice that can review the map
            with you.
          </p>
          {cta}
        </div>
      </section>
    </Frame>
  );
}
