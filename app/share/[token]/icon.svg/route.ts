import { reportAsset } from "@/lib/server/report-assets";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: RouteContext<"/share/[token]/icon.svg">) {
  return reportAsset(req, (await ctx.params).token, "icon");
}
