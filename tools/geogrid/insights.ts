import { competitorStats, ranksOf, scanMetrics } from "./grid";
import type { Scan } from "./types";

export function gapOrder(a: Scan, b: Scan) {
  const gap = (s: Scan) => {
    const m = scanMetrics(s);
    return m.n ? 1 - m.foundPct : -1;
  };
  return gap(b) - gap(a);
}

export function leaderboard(scan: Scan) {
  return competitorStats(scan)
    .filter((c) => c.idx !== scan.targetIdx)
    .slice(0, 3)
    .map((c) => ({ ...c, name: scan.places[c.idx].name }));
}

const percent = (part: number, total: number) => {
  const p = Math.round((part * 100) / total);
  return p === 0 && part ? "<1%" : p === 100 && part < total ? ">99%" : p + "%";
};

export function insights(scan: Scan) {
  const m = scanMetrics(scan);
  if (!m.n) return { headline: "No locations measured yet", lines: [], missing: 0 };
  const missing = m.n - m.found;
  const headline = missing ? `Invisible at ${percent(missing, m.n)} of checked spots` : `Top 3 at ${percent(m.top3, m.n)} of checked spots`;
  const target = ranksOf(scan, scan.targetIdx);
  const rival = leaderboard(scan)[0];
  let comparison = "No competing listings were available for comparison.";
  if (rival) {
    let ahead = 0;
    for (const [i, r] of ranksOf(scan, rival.idx)) if (r !== null && r < (target.get(i) ?? Infinity)) ahead++;
    comparison = `${rival.name} ranked ahead of you at ${ahead} of ${m.n} spots.`;
  }
  // Opposite halves exclude their shared centre line. Compare counts, not
  // estimated area or demand, so disabled and incomplete grids remain honest.
  const size = scan.grid.size,
    mid = (size - 1) / 2;
  const sides = ["north", "south", "west", "east"]
    .map((side, j) => {
      const spots = [...target].filter(([i]) => ((j < 2 ? Math.floor(i / size) : i % size) - mid) * (j % 2 ? 1 : -1) > 0);
      return { side, n: spots.length, gaps: spots.filter(([, r]) => r === null).length };
    })
    .sort((a, b) => b.gaps - a.gaps);
  const worst = sides[0];
  const where = !missing
    ? "You appeared at every checked spot."
    : !m.found
      ? "You were absent from every checked spot."
      : !worst.gaps
        ? "The gap is at the center of the grid."
        : `On the ${worst.side} side, you were missing at ${worst.gaps} of ${worst.n} checked spots.`;
  return {
    headline,
    missing,
    lines: [`You appeared in the top ${scan.depth} at ${percent(m.found, m.n)} of checked spots (${m.found} of ${m.n}).`, comparison, where],
  };
}
