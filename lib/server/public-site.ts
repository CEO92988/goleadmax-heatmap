import { envOnly } from "@/tools/geogrid/providers";
import { getDb } from "./db";
import { visibleTokens } from "./indexing";

export function siteOrigin(h: Headers, fallback?:string) {
  const configured = envOnly("PUBLIC_SITE_URL");
  const url = new URL(configured || fallback || (h.get("x-forwarded-proto") === "http" ? "http" : "https") + "://" + h.get("host"));
  if (!["https:", "http:"].includes(url.protocol)) throw Error("Invalid public site URL");
  return url.origin;
}
export const pages = ["/local-rank-heatmap", "/free-report"];
export async function publicPaths() {
  const db = await getDb();
  return [...pages, ...(db ? await visibleTokens(db) : []).map((token) => "/share/" + token)];
}
export function robots(origin: string, paths: string[]) {
  return [
    "User-agent: *",
    "Disallow: /",
    "Disallow: /api/",
    "Disallow: /share/",
    "Disallow: /free-report/r/",
    "Allow: /_next/static/",
    "Allow: /fonts/",
    "Allow: /llms.txt",
    "Allow: /sitemap.xml",
    ...paths.map((p) => "Allow: " + p),
    "Sitemap: " + origin + "/sitemap.xml",
    "",
  ].join("\n");
}
