import type { GridPoint } from "./types";
import type { PinDatum } from "./scale";

export function staticDots(points: GridPoint[], pins: Map<number, PinDatum>) {
  return points.map(({ i, row, col }) => {
    const d = pins.get(i);
    const empty = !d || d.kind === "off" || d.kind === "pending" || d.kind === "error";
    return {
      i,
      x: col + 0.5,
      y: row + 0.5,
      r: empty ? 0.14 : 0.36,
      fill: d?.bg ?? (empty ? "var(--fg-subtle)" : "var(--rank-none)"),
      ink: d?.fg ?? "var(--rank-none-fg)",
      label: empty ? "" : d.label,
      title: d?.title ?? "No data",
    };
  });
}
