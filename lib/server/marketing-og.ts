import { exampleScan } from "@/lib/marketing";
import { heatmapPngResponse } from "./heatmap-png";
import { cachedRender, renderKey } from "./render-cache";

export function marketingOg(request: Request) {
  const { origin } = new URL(request.url);
  const scan = exampleScan();
  const brand = { name: "GoLeadMax · Example on demo data", color: "#2bff6b", footer: null, logo: null, credit: false };
  return cachedRender(renderKey(origin, "marketing-example", "og", scan, brand), () =>
    heatmapPngResponse(scan, "example", brand, { format: "og", origin, audience: "public" }),
  );
}
