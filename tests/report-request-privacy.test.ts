import { test } from "node:test";
import assert from "node:assert/strict";
import { memoryDb } from "./d1.mjs";
import { createReport, leadReport } from "../lib/server/leads";
import { leadInput } from "../lib/lead-input";
import type { AgentCtx } from "../lib/server/mcp/tool";

const input = leadInput.parse({
  business: "Synthetic Demo Drain", name: "Synthetic Audit", city: "Austin", state: "TX",
  email: "privacy-audit@example.test", phone: "202-555-0100", keyword: "plumber", consent: true,
});
const context = (): AgentCtx => ({
  db: memoryDb(), org: "audit", demo: true, payer: { id: "audit", plan: "selfhost" },
  creds: { source: "demo" }, origin: "https://example.test",
});

test("public receipts never reveal whether an unverified email already requested a report", async (t) => {
  const network = t.mock.method(globalThis, "fetch", async () => { throw Error("Network disabled in privacy audit"); });
  const ctx = context();
  const first = await createReport(ctx, input, "first-browser");
  const repeat = await createReport(ctx, input, "second-browser");
  const fresh = await createReport(ctx, { ...input, email: "new-address@example.test" }, "third-browser");
  for (const receipt of [first, repeat, fresh]) {
    assert.ok(receipt);
    assert.equal(receipt.status, "complete");
    assert.ok((await leadReport(ctx.db, receipt.leadToken, receipt.ownerSecret))?.data);
    assert.equal(await leadReport(ctx.db, receipt.leadToken), null);
  }
  assert.notEqual(first!.leadToken, repeat!.leadToken);
  assert.equal(await leadReport(ctx.db, first!.leadToken, repeat!.ownerSecret), null);
  assert.equal(network.mock.callCount(), 0);
});

test("repeat-email public requests consume the same per-IP allowance as fresh addresses", async () => {
  const ctx = context();
  for (let i = 0; i < 3; i++) assert.equal((await createReport(ctx, input, "one-ip"))?.status, "complete");
  assert.equal(await createReport(ctx, input, "one-ip"), null);
  assert.equal(await createReport(ctx, { ...input, email: "fresh@example.test" }, "one-ip"), null);
});

test("trusted MCP requests retain email deduplication", async () => {
  const ctx = context();
  const operatorInput = { business: input.business, city: input.city, keyword: input.keyword, email: input.email };
  assert.ok(await createReport(ctx, operatorInput));
  assert.equal(await createReport(ctx, operatorInput), null);
});

test("receipt ownership expires on the server after 24 hours even if a cookie is replayed", async (t) => {
  let now = Date.UTC(2026, 11, 15, 12);
  t.mock.method(Date, "now", () => now);
  const ctx = context();
  const receipt = await createReport(ctx, input, "one-browser");
  assert.ok(receipt);
  assert.ok((await leadReport(ctx.db, receipt.leadToken, receipt.ownerSecret))?.data);
  now += 24 * 60 * 60 * 1000;
  assert.equal(await leadReport(ctx.db, receipt.leadToken, receipt.ownerSecret), null);
});
