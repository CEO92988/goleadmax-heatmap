import { siteOrigin, publicPaths, robots } from "@/lib/server/public-site";
export async function GET(req: Request) {
  return new Response(robots(siteOrigin(req.headers, req.url), await publicPaths()), { headers: { "Cache-Control": "no-store" } });
}
