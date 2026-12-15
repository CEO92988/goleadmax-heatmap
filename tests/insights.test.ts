import { test } from "node:test";
import assert from "node:assert/strict";
import { insights, gapOrder, leaderboard } from "../tools/geogrid/insights";
import type { Scan } from "../tools/geogrid/types";

const scan = {
  depth: 20,
  grid: { size: 3 },
  targetIdx: 0,
  places: [{ name: "You" }, { name: "Ace" }],
  points: [
    { i: 0, ranked: [1] },
    { i: 2, ranked: [1] },
    { i: 8, ranked: [0, 1] },
    { i: 7, ranked: [], error: "failed" },
  ],
} as unknown as Scan;
test("only checked spots count, including absence when a rival appears", () => {
  assert.deepEqual(insights(scan), {
    missing: 2,
    headline: "Invisible at 67% of checked spots",
    lines: [
      "You appeared in the top 20 at 33% of checked spots (1 of 3).",
      "Ace ranked ahead of you at 2 of 3 spots.",
      "On the north side, you were missing at 2 of 2 checked spots.",
    ],
  });
  assert.deepEqual(
    leaderboard(scan).map((x) => x.name),
    ["Ace"],
  );
});
test("empty, missing everywhere and full coverage have distinct narratives", () => {
  const empty = { ...scan, points: [] },
    all = { ...scan, points: scan.points.slice(2) },
    none = { ...scan, points: scan.points.slice(0, 2) };
  assert.deepEqual(insights(empty).lines, []);
  assert.match(insights(none).lines[2], /absent from every/);
  assert.match(insights(all).headline, /Top 3 at 100%/);
  assert.deepEqual([empty, all, none, scan].sort(gapOrder), [none, scan, all, empty]);
  assert.match(insights({ ...scan, points: [{ ...scan.points[0], ranked: [] }] }).lines[1], /No competing/);
});
