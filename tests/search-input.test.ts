import { test } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { hasPaidBusinessSearchOperator, hasPaidSearchOperator, SEARCH_OPERATOR_MESSAGE } from "../lib/search-input";
import { leadInput } from "../lib/lead-input";
import { createReport } from "../lib/server/leads";
import { leadTools } from "../lib/server/mcp/leads";
import type { AgentCtx } from "../lib/server/mcp/tool";
import { POST } from "../app/api/public/leads/route";
import { memoryDb } from "./d1.mjs";
import { mockProvider } from "../tools/geogrid/providers/mock-provider";
import { putSetting } from "../lib/server/settings";
import { readBudget } from "../lib/server/spend";

const input = {
  business: "Synthetic Heating",
  name: "Synthetic Audit",
  city: "Austin",
  state: "TX",
  email: "synthetic@example.test",
  phone: "512-555-0100",
  keyword: "water heater repair",
  consent: true as const,
};

test("premium Maps operators and unsupported cache syntax cannot hide in encoded text", () => {
  const operators = ["allinanchor", "allintext", "allintitle", "allinurl", "define", "filetype", "id", "inanchor", "info", "intext", "intitle", "inurl", "link", "site", "cache"];
  for (const operator of operators) {
    const query = `plumber ${operator}:example.test`;
    for (const value of [query, query.toUpperCase(), encodeURIComponent(query), encodeURIComponent(encodeURIComponent(query))]) {
      assert.equal(hasPaidSearchOperator(value), true, value);
    }
  }
  for (const value of [
    "site%3Aexample.test%ZZ",
    "bad%ZZ site%253Aexample.test",
    "%73%69%74%65%3Aexample.test%GG",
    "%FF%73%69%74%65%3Aexample.test",
    "plumber+SITE%253Aexample.test",
    "ｓｉｔｅ：example.test",
  ]) assert.equal(hasPaidSearchOperator(value), true, value);
  for (const value of ["water heater repair", "onsite plumbing", "Austin, TX", "place_id:ChIJfixture", "cid:1234567890123456789"])
    assert.equal(hasPaidSearchOperator(value), false, value);
});

test("business validation permits identifiers and coordinates but checks Maps fallback names", () => {
  for (const value of [
    "Synthetic Heating", "place_id:ChIJfixture", "cid:1234567890123456789", "38.9000,-77.0000",
    "https://www.google.com/maps?query=place_id%3AChIJfixture",
    "https://www.google.com/maps?cid=1234567890123456789",
  ]) assert.equal(hasPaidBusinessSearchOperator(value), false, value);
  for (const value of [
    "site:example.test",
    "place_id:abc site:example.test",
    "place_id:abc%20site%253Aexample.test",
    "https://www.google.com/maps/place/site%253Aexample.test",
    "https://www.google.com/maps/search/?api=1&query=INTITLE%253Aplumber",
    "https://www.google.com/maps/place/inurl%3Aplumber?query_place_id=ChIJfixture",
  ]) assert.equal(hasPaidBusinessSearchOperator(value), true, value);
});

test("public and MCP free-report schemas reject operator injection in every search field", () => {
  const createTool = leadTools.find((tool) => tool.name === "create_free_report");
  assert.ok(createTool);
  const mcpInput = z.object(createTool.shape);
  for (const field of ["business", "keyword", "city", "state"]) {
    const bad = { ...input, [field]: "SITE%253Aexample.test" };
    for (const result of [leadInput.safeParse(bad), mcpInput.safeParse(bad)]) {
      assert.equal(result.success, false, field);
      if (!result.success) assert.ok(result.error.issues.some((issue) => issue.path[0] === field && issue.message === SEARCH_OPERATOR_MESSAGE));
    }
  }
  assert.equal(leadInput.safeParse({ ...input, name: "Owner site: notes" }).success, true, "contact names never become paid search terms");
  assert.equal(mcpInput.safeParse({ ...input, business: "place_id:ChIJfixture" }).success, true);
});

const context = (): AgentCtx => ({
  db: memoryDb(), org: "operator-audit", demo: false,
  payer: { id: "operator-audit", plan: "selfhost" },
  creds: { source: "demo" },
  keys: { demo: false, own: { login: "fixture", password: "fixture" } },
  origin: "https://audit.example.test",
});

test("direct callers cannot bypass validation to reach a lookup or consume a report slot", async (t) => {
  const search = t.mock.method(mockProvider, "searchBusinesses", async () => { throw new Error("Lookup must not run"); });
  const network = t.mock.method(globalThis, "fetch", async () => { throw new Error("Network must not run"); });
  for (const field of ["business", "keyword", "city", "state"]) {
    const ctx = context();
    await assert.rejects(createReport(ctx, { ...input, [field]: "intext%253Aplumber" }), /without operators/);
    assert.equal((await ctx.db.prepare("SELECT COUNT(*) AS n FROM leads").first<{ n: number }>())?.n, 0);
    assert.equal((await readBudget(ctx.db, ctx.payer)).spentUsd, 0);
  }
  assert.equal(search.mock.callCount(), 0);
  assert.equal(network.mock.callCount(), 0);
});

test("a short Google link resolving to an operator is rejected before provider billing and releases its hold", async (t) => {
  let destination = "";
  const network = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 302, headers: { location: destination } }));
  const search = t.mock.method(mockProvider, "searchBusinesses", async () => { throw new Error("Paid lookup must not run"); });
  for (destination of [
    "https://www.google.com/maps/place/site%253Aexample.test",
    "https://www.google.com/search?q=intitle%253Aplumber%25ZZ",
  ]) {
    const ctx = context();
    await putSetting(ctx.db, ctx.org, "spend_cap_usd", "1").run();
    const result = await createReport(ctx, { ...input, business: "https://maps.app.goo.gl/synthetic" }, "synthetic-ip");
    assert.ok(result && "error" in result);
    assert.equal(result.status, "unsupported_query");
    assert.equal(result.error, SEARCH_OPERATOR_MESSAGE);
    assert.deepEqual(result.scanIds, []);
    const budget = await readBudget(ctx.db, ctx.payer);
    assert.equal(budget.spentUsd, 0);
    assert.equal(budget.pendingUsd, 0);
    assert.equal((await ctx.db.prepare("SELECT COUNT(*) AS n FROM scan_tasks").first<{ n: number }>())?.n, 0);
  }
  assert.equal(search.mock.callCount(), 0);
  assert.equal(network.mock.callCount(), 2, "only the two stubbed, unpaid short-link resolutions occur");
});

test("public API returns field errors for encoded operators without accessing a provider", async (t) => {
  const network = t.mock.method(globalThis, "fetch", async () => { throw new Error("Network must not run"); });
  for (const field of ["business", "keyword", "city", "state"]) {
    const response = await POST(new Request("https://audit.example.test/api/public/leads", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://audit.example.test" },
      body: JSON.stringify({ ...input, [field]: "site%253Aexample.test%ZZ" }),
    }));
    assert.equal(response.status, 400);
    const body = await response.json() as { fields: Record<string, string[]> };
    assert.deepEqual(body.fields[field], [SEARCH_OPERATOR_MESSAGE]);
  }
  assert.equal(network.mock.callCount(), 0);
});
