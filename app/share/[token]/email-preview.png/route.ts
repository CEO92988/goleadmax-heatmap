import {reportAsset} from "@/lib/server/report-assets";
export async function GET(request: Request, ctx: RouteContext<"/share/[token]/email-preview.png">) {
  return reportAsset(request, (await ctx.params).token, "email-preview");
}
