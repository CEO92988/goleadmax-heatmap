import { reportAsset } from "@/lib/server/report-assets";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: RouteContext<"/share/[token]/heatmap-story.png">) {
  return reportAsset(req, (await ctx.params).token, "story");
}
