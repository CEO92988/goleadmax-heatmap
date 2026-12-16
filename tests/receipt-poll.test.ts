import { test } from "node:test";
import assert from "node:assert/strict";
import { startReceiptChecks } from "../components/public/receipt-poll";

test("an unresolved receipt stops automatic checks after five minutes", (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const refresh = t.mock.fn(), pause = t.mock.fn();
  startReceiptChecks(refresh, pause);
  t.mock.timers.tick(4 * 60_000);
  assert.equal(refresh.mock.callCount(), 24);
  assert.equal(pause.mock.callCount(), 0);
  t.mock.timers.tick(60_000);
  assert.equal(refresh.mock.callCount(), 30);
  assert.equal(pause.mock.callCount(), 1);
  t.mock.timers.tick(60 * 60_000);
  assert.equal(refresh.mock.callCount(), 30);
  assert.equal(pause.mock.callCount(), 1);
});

test("leaving a receipt cancels checks without a delayed status update", (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const refresh = t.mock.fn(), pause = t.mock.fn();
  const stop = startReceiptChecks(refresh, pause);
  t.mock.timers.tick(15_000);
  assert.equal(refresh.mock.callCount(), 1);
  stop();
  t.mock.timers.tick(10 * 60_000);
  assert.equal(refresh.mock.callCount(), 1);
  assert.equal(pause.mock.callCount(), 0);
});
