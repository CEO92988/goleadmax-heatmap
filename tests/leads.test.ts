import { test } from "node:test";
import assert from "node:assert/strict";
import { memoryDb } from "./d1.mjs";
import { canReadLeads, leadWorkspace, createReport, listLeads, leadReport, ipHash } from "../lib/server/leads";
import { putSetting } from "../lib/server/settings";
import { leadInput } from "../lib/lead-input";
import { emailSnippet } from "../lib/branding/report-links";
import type { AgentCtx } from "../lib/server/mcp/tool";
const input = leadInput.parse({
  business: "Demo Drain",
  name: "Sample",
  city: "Austin",
  state: "TX",
  email: "Test@EXAMPLE.COM",
  keyword: "plumber",
  phone: "512-555-0100",
  consent: true,
  utm_source: "test",
});
const context = (): AgentCtx => ({
  db: memoryDb(),
  org: "o",
  demo: true,
  payer: { id: "o", plan: "selfhost" },
  creds: { source: "demo" },
  origin: "https://example.test",
});
test("form validation, consent, honeypot and private IP hashing", async () => {
  for (const invalid of [
    { email: "bad" },
    { phone: "123" },
    { state: "" },
    { consent: false },
    { website: "spam" },
    { name: " " },
    { keyword: "" },
  ])
    assert.ok(!leadInput.safeParse({ ...input, ...invalid }).success);
  assert.equal(input.email, "test@example.com");
  const ip = "192.0.2.1";
  assert.notEqual(await ipHash(ip, "a"), await ipHash(ip, "b"));
  assert.ok(!(await ipHash(ip, "a")).includes(ip));
  assert.ok(canReadLeads("owner", false) && canReadLeads("member", true) && !canReadLeads("member", false));
});
test("D1 enforces email, IP and total limits independently", async () => {
  const ctx = context();
  const make = (i: number, hash = "hash") => createReport(ctx, { ...input, email: i + "@example.test" }, hash);
  assert.ok(await make(0));
  assert.equal(await make(0, "other"), null);
  assert.ok(await make(1));
  assert.ok(await make(2));
  assert.equal(await make(3), null);
  await putSetting(ctx.db, "o", "dailyCap", "3").run();
  assert.equal(await make(3, "new"), null);
});
test("demo scan, snippet, token isolation, revocation, configured grid and status synchronization", async () => {
  const ctx = context(),
    { db, org, origin } = ctx;
  const lead = await createReport(ctx, input, "hash");
  assert.ok(lead && "shareUrl" in lead);
  const report = await leadReport(db, lead.leadToken);
  assert.equal(JSON.parse(report!.data!).points.length, 49);
  assert.equal(await leadReport(db, report!.share_token!), null);
  assert.deepEqual(await listLeads(db, "another", origin), []);
  const links = (await listLeads(db, org, origin))[0].links!;
  const snippet = emailSnippet(links);
  assert.ok(snippet.html.includes(links.emailPreviewUrl) && snippet.text.includes(links.shareUrl));
  await db.prepare("UPDATE scans SET share_token=NULL,status='running'").run();
  await db.prepare("UPDATE scans SET status='partial'").run();
  assert.deepEqual({ ...(await leadReport(db, lead.leadToken)) }, { status: "partial", share_token: null, data: null });
  assert.equal((await listLeads(db, org, origin))[0].links, null);
  await putSetting(db, org, "gridSize", "3").run();
  const next = await createReport(ctx, { ...input, email: "other@example.test" }, "hash");
  assert.equal(JSON.parse((await leadReport(db, next!.leadToken))!.data!).points.length, 9);
});
test("a zero spend cap retains a pending lead before a paid lookup", async () => {
  const ctx = context();
  await putSetting(ctx.db, ctx.org, "spend_cap_usd", "0").run();
  const lead = await createReport({ ...ctx, demo: false }, input, "hash");
  assert.equal(lead?.status, "pending_budget");
  assert.deepEqual(lead?.scanIds, []);
});
test("fallback requires a verified configured administrator", async () => {
  const db = memoryDb();
  assert.equal(await leadWorkspace(db, "explicit"), "explicit");
  db.raw.exec(`INSERT INTO organization(id,name,slug,createdAt) VALUES('o','o','o',1);
 INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES('u','u','test@example.test',1,1,1);
 INSERT INTO member VALUES('m','o','u','owner',1)`);
  assert.equal(await leadWorkspace(db), undefined);
  assert.equal(await leadWorkspace(db, undefined, "TEST@example.test"), "o");
});

import { POST } from "../app/api/public/leads/route";
import { GET as sitemap } from "../app/sitemap.xml/route";
import { GET as robotsFile } from "../app/robots.txt/route";
import { GET as llms } from "../app/llms.txt/route";
import { setIndexing } from "../lib/server/indexing";
test("public POST redirects with an independent token, hashes the IP and publishes only opted-in share paths", async () => {
  const db = memoryDb(),
    key = Symbol.for("__cloudflare-context__");
  db.raw.exec("INSERT INTO organization(id,name,slug,createdAt) VALUES('o','o','o',1)");
  const env = {
    DB: db,
    LEAD_WORKSPACE_ID: "o",
    HEATMAPSEO_PROVIDER: "mock",
    HEATMAPSEO_SECRET: crypto.randomUUID(),
    PUBLIC_SITE_URL: "https://site.example",
  };
  const previous = process.env;
  process.env = {
    ...previous,
    HEATMAPSEO_PROVIDER: "mock",
    LEAD_WORKSPACE_ID: "o",
    PUBLIC_SITE_URL: env.PUBLIC_SITE_URL,
    HEATMAPSEO_SECRET: env.HEATMAPSEO_SECRET,
  };
  Reflect.set(globalThis, key, { env });
  try {
    const make = (data: object, origin = "https://test.example") =>
      new Request("https://test.example/api/public/leads", {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": "192.0.2.2", origin },
        body: JSON.stringify(data),
      });
    assert.equal((await POST(make(input, "https://other.example"))).status, 403);
    assert.equal((await POST(make({ ...input, website: "spam" }))).status, 400);
    const response = await POST(make(input));
    assert.equal(response.status, 303);
    assert.match(response.headers.get("location")!, /^\/free-report\/r\/[\w-]{32}$/);
    assert.equal((await POST(make(input))).status, 429);
    const row = await db
      .prepare("SELECT * FROM leads")
      .first<{ lead_token: string; share_token: string; ip_hash: string; utm_source: string; consent: number }>();
    assert.equal(row?.ip_hash, await ipHash("192.0.2.2", env.HEATMAPSEO_SECRET));
    assert.equal(row?.utm_source, "test");
    assert.equal(row?.consent, 1);
    assert.notEqual(row?.share_token, row?.lead_token);
    for (const enabled of [false, true]) {
      await setIndexing(db, "o", enabled);
      for (const route of [sitemap, robotsFile]) {
        const text = await (await route(make(input))).text();
        assert.equal(text.includes(row!.share_token), enabled);
        assert.ok(!text.includes(row!.lead_token));
        assert.ok(text.includes("/local-rank-heatmap") && text.includes("/free-report"));
      }
    }
    assert.match(await llms(make(input)).text(), /https:\/\/site.example\/free-report/);
  } finally {
    Reflect.deleteProperty(globalThis, key);
    process.env = previous;
  }
});

test("a live-shaped scan queues tasks with a local stand-in and makes no external calls", async () => {
  const ctx = context();
  const result = await createReport(
    { ...ctx, demo: false, keys: { demo: false, own: { login: "fixture", password: "fixture" } } },
    input,
    "hash",
  );
  assert.ok(result);
  assert.equal(result.status, "running");
  const count = await ctx.db
    .prepare("SELECT COUNT(*) AS n FROM scan_tasks WHERE org_id=?1 AND scan_id=?2")
    .bind(ctx.org, result.scanIds[0])
    .first<{ n: number }>();
  assert.equal(count?.n, 49);
});
