import {reportAsset} from "@/lib/server/report-assets";
export async function GET(request: Request, ctx: RouteContext<"/share/[token]/preview.gif">) {
  return reportAsset(request, (await ctx.params).token, "gif");
}
