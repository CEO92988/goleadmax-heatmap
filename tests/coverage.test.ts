import { test } from "node:test";
import assert from "node:assert/strict";
import { mapBreakdown } from "../components/public/coverage";

test("distinguishes deep ranks, missing listings, failures and boundary positions", () => {
  const result = mapBreakdown(new Map([[0,3],[1,4],[2,10],[3,11],[4,null]]),3);
  assert.deepEqual([result.checked,result.top,result.near,result.deep,result.absent,result.skipped],[5,1,2,1,1,4]);
  assert.match(result.next,/failed/);
});
test("counts the highest concentration and keeps ties", () => {
  const grid = new Map(Array.from({length:49},(_,i):[number,number]=>[i,1]));
  for (const i of [0,1,5,6,48]) grid.set(i,5);
  const result = mapBreakdown(grid,7);
  assert.deepEqual(result.areas,["northwest","northeast"]);
  assert.equal(result.peak,2);
  assert.equal(result.top,44);
});
test("never treats an empty grid as full coverage", () => {
  assert.match(mapBreakdown(new Map(),7).next,/No completed/);
  assert.match(mapBreakdown(new Map([[0,1]]),1).next,/booked jobs/);
});
