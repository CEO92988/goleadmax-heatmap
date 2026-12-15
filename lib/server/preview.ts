import { createElement as h } from "react";
import { ImageResponse } from "next/og";
import { insights } from "@/tools/geogrid/insights";
import { ranksOf } from "@/tools/geogrid/grid";
import type { Scan } from "@/tools/geogrid/types";
import { decodePng } from "./png";
import { heatmapFonts } from "./heatmap-png";
import { encodeGif } from "./gif";

export function previewDots(scan: Scan) {
  const side = scan.grid.size,
    step = 300 / side;
  return [...ranksOf(scan, scan.targetIdx)].map(([i, rank]) => {
    const x = 300 + step * ((i % side) - (side - 1) / 2),
      y = 275 + step * (Math.floor(i / side) - (side - 1) / 2);
    return { x, y, rank, r: step * 0.37, ring: Math.ceil(Math.hypot(x - 300, y - 275) / 36) };
  });
}
export async function preview(scan: Scan, origin: string, animated: boolean) {
  const dots = previewDots(scan);
  const png = new ImageResponse(
    h(
      "div",
      {
        style: {
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          width: 600,
          height: 520,
          padding: 24,
          background: "#111116",
          color: "#f5f5f5",
          fontSize: 24,
          fontWeight: 700,
        },
      },
      h(
        "div",
        { style: { fontSize: 20, color: "#bfc0ca" } },
        (scan.provider === "mock" ? "Demo data · " : "") + scan.business.name.slice(0, 36),
      ),
      h("div", { style: { fontSize: 32, marginTop: 12 } }, insights(scan).headline),
      ...dots.map(({ x, y, r, rank }) =>
        h(
          "div",
          {
            key: x + "-" + y,
            style: {
              display: "flex",
              position: "absolute",
              left: x - r,
              top: y - r,
              width: r * 2,
              height: r * 2,
              borderRadius: "50%",
              background: !rank ? "#111116" : rank <= 3 ? "#2bff6b" : rank <= 10 ? "#f0c52b" : "#ff7a45",
              border: !rank ? "2px solid #e5484d" : "none",
              color: "#04130a",
              fontSize: r,
              alignItems: "center",
              justifyContent: "center",
            },
          },
          rank?.toString(),
        ),
      ),
      h(
        "div",
        { style: { position: "absolute", bottom: 22, padding: "12px 32px", background: "#2bff6b", color: "#04130a", borderRadius: 10 } },
        "See your full report",
      ),
    ),
    { width: 600, height: 520, fonts: await heatmapFonts(origin) },
  );
  const bytes = new Uint8Array(await png.arrayBuffer());
  if (!animated) return bytes;
  const img = await decodePng(bytes);
  if (!img) throw Error("Preview decoding failed");
  const reveal = new Uint8Array(img.width * img.height);
  for (const { x, y, r, ring } of dots)
    for (let row = Math.floor(y - r); row <= y + r; row++) reveal.fill(ring, row * 600 + Math.floor(x - r), row * 600 + Math.ceil(x + r));
  return encodeGif(img, reveal);
}
