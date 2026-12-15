import { reportAsset } from "@/lib/server/report-assets";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: RouteContext<"/share/[token]/report.pdf">) {
  return reportAsset(req, (await ctx.params).token, "pdf");
}
