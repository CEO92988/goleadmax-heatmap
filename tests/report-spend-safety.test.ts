import assert from "node:assert/strict";
import { test } from "node:test";
import { memoryDb } from "./d1.mjs";
import { createReport } from "../lib/server/leads";
import { putSetting } from "../lib/server/settings";
import { queuedScan, runScheduler } from "../lib/server/scheduler";
import { readBudget, spendSummary } from "../lib/server/spend";
import { leadInput } from "../lib/lead-input";
import { mockProvider } from "../tools/geogrid/providers/mock-provider";
import type { AgentCtx } from "../lib/server/mcp/tool";
import type { RankQueue } from "../tools/geogrid/providers/dataforseo";
import type { D1Statement } from "../lib/server/d1";

const NOW = Date.UTC(2026, 11, 15, 20);
const ORG = "legacy";
const input = leadInput.parse({
  business: "Synthetic Drain Service",
  name: "Synthetic Audit",
  city: "Austin",
  state: "TX",
  email: "goleadmax-audit@example.test",
  keyword: "plumber",
  phone: "202-555-0100",
  consent: true,
});

const originalSearch = mockProvider.searchBusinesses;

function context(db: ReturnType<typeof memoryDb>): AgentCtx {
  return {
    db,
    org: ORG,
    demo: false,
    payer: { id: ORG, plan: "selfhost", creds: { source: "own" } },
    // The lookup uses built-in samples; fake keys only make the scan queue-shaped.
    creds: { source: "demo" },
    keys: { demo: false, own: { login: "fixture", password: "fixture" } },
    origin: "https://example.test",
  };
}

function queueFixture() {
  let posted = 0;
  const ids: string[] = [];
  const queue: RankQueue = {
    async post(points) {
      return points.map((p) => {
        const id = "synthetic-task-" + posted++;
        ids.push(id);
        return { tag: p.tag, id, cost: 0.0006 };
      });
    },
    async ready() { return ids.map((id) => ({ id })); },
    async get() { return { state: "failed", error: "Synthetic retryable provider failure", resubmit: true }; },
  };
  return { queue, posted: () => posted };
}

test("a public report queued before its cap is reduced cannot post new paid work", async (t) => {
  t.mock.method(Date, "now", () => NOW);
  t.mock.method(globalThis, "fetch", async () => assert.fail("No external calls are allowed"));
  t.mock.method(mockProvider, "searchBusinesses", async (...args: Parameters<typeof originalSearch>) => {
    const [query, near, onCharge] = args;
    onCharge?.(0.002);
    return originalSearch(query, near);
  });
  const db = memoryDb();
  await putSetting(db, ORG, "gridSize", "3").run();
  await putSetting(db, ORG, "spend_cap_usd", "0.0074").run();
  const lead = await createReport(context(db), input, "synthetic-ip");
  assert.equal(lead?.status, "running");
  await putSetting(db, ORG, "spend_cap_usd", "0").run();
  const fixture = queueFixture();
  await runScheduler({ DB: db, SCHEDULER_SUBREQUESTS: "1000" }, NOW, fixture.queue);
  assert.equal(fixture.posted(), 0, "A zero cap must block not-yet-posted paid grid points");
});

test("public report retries cannot spend beyond the monthly cap", async (t) => {
  let now = NOW;
  t.mock.method(Date, "now", () => now);
  t.mock.method(globalThis, "fetch", async () => assert.fail("No external calls are allowed"));
  t.mock.method(mockProvider, "searchBusinesses", async (...args: Parameters<typeof originalSearch>) => {
    const [query, near, onCharge] = args;
    onCharge?.(0.002);
    return originalSearch(query, near);
  });
  const db = memoryDb();
  await putSetting(db, ORG, "gridSize", "3").run();
  await putSetting(db, ORG, "spend_cap_usd", "0.0074").run();
  const lead = await createReport(context(db), input, "synthetic-ip");
  assert.equal(lead?.status, "running");
  const fixture = queueFixture();
  const env = { DB: db, SCHEDULER_SUBREQUESTS: "1000" };
  await runScheduler(env, now, fixture.queue);
  assert.equal(fixture.posted(), 9);
  assert.equal(+(await spendSummary(db, ORG, now)).monthUsd.toFixed(4), 0.0074);
  now += 60_000;
  await runScheduler(env, now, fixture.queue);
  assert.equal(+(await readBudget(db, context(db).payer, now)).pendingUsd.toFixed(4), 0.0054,
    "A retry reserves its next purchase before either the scheduler or a public request can spend");
  now += 60_000;
  await runScheduler(env, now, fixture.queue);
  const spent = (await spendSummary(db, ORG, now)).monthUsd;
  assert.ok(spent <= 0.0074 + 1e-9, `Simulated spend ${spent.toFixed(4)} exceeded the 0.0074 cap`);
  assert.equal(fixture.posted(), 9, "No additional paid attempt fits the remaining budget");
});

test("accepted grid work without a quoted cost keeps its estimated budget charge", async (t) => {
  t.mock.method(Date, "now", () => NOW);
  t.mock.method(globalThis, "fetch", async () => assert.fail("No external calls are allowed"));
  const db = memoryDb();
  await putSetting(db, ORG, "gridSize", "3").run();
  await putSetting(db, ORG, "spend_cap_usd", "0.0054").run();
  // A coordinate-only lookup costs nothing and still yields a queued public report.
  const ctx = context(db);
  const lead = await createReport(ctx, { ...input, business: "30.27, -97.74" }, "synthetic-ip");
  assert.equal(lead?.status, "running");
  const queue: RankQueue = {
    async post(points) { return points.map((p, n) => ({ tag: p.tag, id: "synthetic-accepted-" + n })); },
    async ready() { return []; },
    async get() { return { state: "pending" }; },
  };
  await runScheduler({ DB: db, SCHEDULER_SUBREQUESTS: "1000" }, NOW, queue);
  assert.equal(+(await spendSummary(db, ORG, NOW)).monthUsd.toFixed(4), 0.0054,
    "Missing provider cost must not turn accepted work into zero-cost capacity");
  const scan = await db.prepare("SELECT json_extract(data, '$.costSource') AS source FROM scans WHERE id = ?1").bind(lead!.scanIds[0]).first<{ source: string }>();
  assert.equal(scan?.source, "estimate", "An unknown provider charge is not presented as an actual invoice");
});

test("an unconfirmed task post retains its estimated charge and is not automatically purchased again", async (t) => {
  let now = NOW;
  t.mock.method(Date, "now", () => now);
  t.mock.method(globalThis, "fetch", async () => assert.fail("No external calls are allowed"));
  const db = memoryDb();
  await putSetting(db, ORG, "gridSize", "3").run();
  await putSetting(db, ORG, "spend_cap_usd", "0.0054").run();
  const lead = await createReport(context(db), { ...input, business: "30.27, -97.74" }, "synthetic-ip");
  assert.equal(lead?.status, "running");
  let calls = 0;
  const queue: RankQueue = {
    async post() { calls++; throw Error("Connection dropped after the request was sent"); },
    async ready() { return []; },
    async get() { return { state: "pending" }; },
  };
  const env = { DB: db, SCHEDULER_SUBREQUESTS: "1000" };
  await runScheduler(env, now, queue);
  now += 60_000;
  await runScheduler(env, now, queue);
  assert.equal(calls, 1, "An unknown purchase must be reviewed rather than repeated automatically");
  assert.equal(+(await spendSummary(db, ORG, now)).monthUsd.toFixed(4), 0.0054);
});

test("an unreadable ledger blocks new paid posts", async (t) => {
  t.mock.method(Date, "now", () => NOW);
  t.mock.method(globalThis, "fetch", async () => assert.fail("No external calls are allowed"));
  const db = memoryDb();
  await putSetting(db, ORG, "gridSize", "3").run();
  const lead = await createReport(context(db), { ...input, business: "30.27, -97.74" }, "synthetic-ip");
  assert.equal(lead?.status, "running");
  db.raw.exec("DROP TABLE spend");
  const fixture = queueFixture();
  const result = await runScheduler({ DB: db, SCHEDULER_SUBREQUESTS: "1000" }, NOW, fixture.queue);
  assert.equal(fixture.posted(), 0);
  assert.match(result.errors.join(" "), /spending budget could not be verified/);
});

test("a zero cap still permits collection of already-paid report results", async (t) => {
  let now = NOW;
  t.mock.method(Date, "now", () => now);
  t.mock.method(globalThis, "fetch", async () => assert.fail("No external calls are allowed"));
  const db = memoryDb();
  await putSetting(db, ORG, "gridSize", "3").run();
  await putSetting(db, ORG, "spend_cap_usd", "0.0054").run();
  const lead = await createReport(context(db), { ...input, business: "30.27, -97.74" }, "synthetic-ip");
  assert.equal(lead?.status, "running");
  const fixture = queueFixture();
  fixture.queue.get = async () => ({ state: "done", places: [] });
  const env = { DB: db, SCHEDULER_SUBREQUESTS: "1000" };
  await runScheduler(env, now, fixture.queue);
  await putSetting(db, ORG, "spend_cap_usd", "0").run();
  now += 60_000;
  const result = await runScheduler(env, now, fixture.queue);
  assert.equal(fixture.posted(), 9);
  assert.equal(result.collected, 9);
  assert.deepEqual(result.finished, lead!.scanIds);
  assert.equal(+(await spendSummary(db, ORG, now)).monthUsd.toFixed(4), 0.0054);
});

test("provider acceptance followed by a database failure leaves a durable reservation and never repurchases", async (t) => {
  let now = NOW;
  t.mock.method(Date, "now", () => now);
  t.mock.method(globalThis, "fetch", async () => assert.fail("No external calls are allowed"));
  const db = memoryDb();
  await putSetting(db, ORG, "gridSize", "3").run();
  await putSetting(db, ORG, "spend_cap_usd", "0.0054").run();
  const ctx = context(db);
  const lead = await createReport(ctx, { ...input, business: "30.27, -97.74" }, "synthetic-ip");
  assert.equal(lead?.status, "running");
  const fixture = queueFixture();
  const batch = db.batch.bind(db);
  let failSettlement = true;
  t.mock.method(db, "batch", async (...args: Parameters<typeof batch>) => {
    if (fixture.posted() && failSettlement) {
      failSettlement = false;
      throw Error("Synthetic D1 write failure after provider acceptance");
    }
    return batch(...args);
  });
  const env = { DB: db, SCHEDULER_SUBREQUESTS: "1000" };
  const first = await runScheduler(env, now, fixture.queue);
  assert.match(first.errors.join(" "), /Synthetic D1 write failure/);
  assert.equal(fixture.posted(), 9);
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM scan_tasks WHERE state = 'dispatching'").first<{ n: number }>())?.n, 9);
  assert.equal(+(await readBudget(db, ctx.payer, now)).pendingUsd.toFixed(4), 0.0054);
  now += 16 * 60_000;
  const second = await runScheduler(env, now, fixture.queue);
  assert.equal(fixture.posted(), 9, "A failed database settlement cannot become a second paid purchase");
  assert.match(second.errors.join(" "), /need manual reconciliation/);
  assert.equal(+(await readBudget(db, ctx.payer, now)).pendingUsd.toFixed(4), 0.0054,
    "Unconfirmed purchases must not expire with the fifteen-minute lead hold");
  now = Date.UTC(2027, 0, 1, 0, 1);
  await runScheduler(env, now, fixture.queue);
  assert.equal(fixture.posted(), 9);
  assert.equal(+(await readBudget(db, ctx.payer, now)).pendingUsd.toFixed(4), 0.0054,
    "A new calendar month cannot release an unreconciled purchase reservation");
  const other = await createReport(ctx, { ...input, email: "another-audit@example.test", business: "30.27, -97.74" }, "another-synthetic-ip");
  assert.equal(other?.status, "pending_budget", "A new public request cannot reuse an unconfirmed purchase's budget");
});

test("a cap reduction immediately before durable dispatch fails closed atomically", async (t) => {
  t.mock.method(Date, "now", () => NOW);
  t.mock.method(globalThis, "fetch", async () => assert.fail("No external calls are allowed"));
  const db = memoryDb();
  await putSetting(db, ORG, "gridSize", "3").run();
  await putSetting(db, ORG, "spend_cap_usd", "0.0054").run();
  const lead = await createReport(context(db), { ...input, business: "30.27, -97.74" }, "synthetic-ip");
  assert.equal(lead?.status, "running");
  const prepare = db.prepare.bind(db);
  let reduced = false;
  t.mock.method(db, "prepare", (sql: string) => {
    const statement = prepare(sql);
    if (!sql.includes("SET state = 'dispatching'")) return statement;
    const racing = (original: D1Statement): D1Statement => ({
      ...original,
      bind(...values: unknown[]) { return racing(original.bind(...values)); },
      async run() {
        if (!reduced) {
          reduced = true;
          db.raw.exec("UPDATE settings SET value = '0' WHERE org_id = 'legacy' AND key = 'spend_cap_usd'");
        }
        return original.run();
      },
    });
    return racing(statement);
  });
  const fixture = queueFixture();
  const result = await runScheduler({ DB: db, SCHEDULER_SUBREQUESTS: "1000" }, NOW, fixture.queue);
  assert.equal(reduced, true, "The cap changed after the budget read and before the reservation write");
  assert.equal(fixture.posted(), 0);
  assert.match(result.errors.join(" "), /budget or queued grid changed before dispatch/);
  assert.equal((await spendSummary(db, ORG, NOW)).monthUsd, 0);
});

test("older queued search-operator keywords are refused without buying their surcharge", async (t) => {
  t.mock.method(Date, "now", () => NOW);
  t.mock.method(globalThis, "fetch", async () => assert.fail("No external calls are allowed"));
  for (const keyword of ["site:example.test plumber", "PLUMBER INTITLE:example", "plumber site%3Aexample.test", "plumber site%253Aexample.test"]) {
    const db = memoryDb();
    const business = { id: "synthetic", name: "Synthetic Drain", address: "Austin", lat: 30.27, lng: -97.74 };
    await putSetting(db, ORG, "spend_cap_usd", "0.0054").run();
    // Seed an existing queue entry directly: new public submissions now reject operators earlier.
    await db.batch(queuedScan(db, ORG, {
      id: "synthetic-old-queue", business, keyword, depth: 20, zoom: 14, mock: false, now: NOW,
      grid: { shape: "square", size: 3, spacing: 1, unit: "mi", center: business, disabled: [] },
    }).statements);
    const fixture = queueFixture();
    const result = await runScheduler({ DB: db, SCHEDULER_SUBREQUESTS: "1000" }, NOW, fixture.queue);
    assert.equal(fixture.posted(), 0, keyword);
    assert.match(result.errors.join(" "), /Search operators are not supported/);
    assert.equal((await spendSummary(db, ORG, NOW)).monthUsd, 0);
  }
});
