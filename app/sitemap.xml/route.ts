import { siteOrigin, publicPaths } from "@/lib/server/public-site";
export async function GET(req: Request) {
  const origin = siteOrigin(req.headers, req.url);
  return new Response(
    '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
      (await publicPaths()).map((path) => "<url><loc>" + origin + path + "</loc></url>").join("") +
      "</urlset>",
    { headers: { "Content-Type": "application/xml", "Cache-Control": "no-store" } },
  );
}
