import { siteOrigin } from "@/lib/server/public-site";
export function GET(req: Request) {
  const origin = siteOrigin(req.headers, req.url);
  return new Response(`# GoLeadMax

> Google Maps visibility reports for home service businesses from [CEO929 Business Solutions](https://ceo929.com), an implementation practice.

- [Local rank heatmap](${origin}/local-rank-heatmap) — How to read the map and a labeled demo.
- [Free local rank report](${origin}/free-report) — Request a report for your business.
`);
}
